import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAiMessageRecord,
  type AiMessageRecord,
  type AiQuotedExcerpt,
} from '@/engine/db';
import { buildHistoryWindow } from '@/engine/ai-store';
import {
  MAX_PENDING_QUOTES,
  appendPendingQuote,
  formatUserMessageForModel,
  searchAiThreadMessages,
} from '@/lib/ai-thread-nav';

function makeMsg(
  partial: Partial<AiMessageRecord> & Pick<AiMessageRecord, 'id' | 'role' | 'content'>,
): AiMessageRecord {
  return {
    kind: 'message',
    createdAt: Date.UTC(2026, 2, 20, 9, 0, 0),
    ...partial,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. appendPendingQuote: add, whitespace normalization, dedup & max 6 limit
// ─────────────────────────────────────────────────────────────────────────────

test('1. appendPendingQuote: adds with stable qte- id, deduplicates & enforces MAX_PENDING_QUOTES', () => {
  assert.equal(MAX_PENDING_QUOTES, 6);

  let quotes: AiQuotedExcerpt[] = [];

  // 1a. First addition trims/normalizes whitespace and emits stable qte-... id
  const first = appendPendingQuote(quotes, {
    sourceMessageId: 'a-1',
    sourceRole: 'assistant',
    turnIndex: 1,
    excerpt: '  Strict 2PL\n  holds all exclusive locks\tuntil commit.  ',
  });
  assert.equal(first.status, 'added');
  assert.equal(first.next.length, 1);
  assert.ok(first.next[0].id.startsWith('qte-'));
  assert.equal(first.next[0].sourceMessageId, 'a-1');
  assert.equal(first.next[0].sourceRole, 'assistant');
  assert.equal(first.next[0].turnIndex, 1);
  assert.equal(
    first.next[0].excerpt,
    'Strict 2PL holds all exclusive locks until commit.',
  );

  // Stability check: identical input yields the exact same deterministic id
  const replay = appendPendingQuote([], {
    sourceMessageId: 'a-1',
    sourceRole: 'assistant',
    turnIndex: 1,
    excerpt: 'Strict 2PL holds all exclusive locks until commit.',
  });
  assert.equal(replay.next[0].id, first.next[0].id);

  quotes = first.next;

  // 1b. Duplicate detection (same sourceMessageId + normalized excerpt)
  const dup = appendPendingQuote(quotes, {
    sourceMessageId: 'a-1',
    sourceRole: 'assistant',
    turnIndex: 1,
    excerpt: 'Strict 2PL   holds all exclusive locks until commit.',
  });
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.next.length, 1);

  // Same text from a DIFFERENT sourceMessageId is allowed
  const diffSource = appendPendingQuote(quotes, {
    sourceMessageId: 'a-2',
    sourceRole: 'assistant',
    turnIndex: 2,
    excerpt: 'Strict 2PL holds all exclusive locks until commit.',
  });
  assert.equal(diffSource.status, 'added');
  assert.equal(diffSource.next.length, 2);
  quotes = diffSource.next;

  // 1c. Fill up to MAX_PENDING_QUOTES (6)
  for (let i = 3; i <= MAX_PENDING_QUOTES; i++) {
    const res = appendPendingQuote(quotes, {
      sourceMessageId: `a-${i}`,
      sourceRole: 'assistant',
      turnIndex: i,
      excerpt: `Distinct excerpt number ${i}`,
    });
    assert.equal(res.status, 'added');
    quotes = res.next;
  }
  assert.equal(quotes.length, MAX_PENDING_QUOTES);

  // 1d. 7th distinct quote hits limit
  const seventh = appendPendingQuote(quotes, {
    sourceMessageId: 'a-7',
    sourceRole: 'assistant',
    turnIndex: 7,
    excerpt: 'One excerpt too many',
  });
  assert.equal(seventh.status, 'limit');
  assert.equal(seventh.next.length, MAX_PENDING_QUOTES);

  // Re-quoting an existing excerpt while at capacity reports duplicate rather than limit
  const dupAtCapacity = appendPendingQuote(quotes, {
    sourceMessageId: 'a-3',
    sourceRole: 'assistant',
    turnIndex: 3,
    excerpt: 'Distinct excerpt number 3',
  });
  assert.equal(dupAtCapacity.status, 'duplicate');
  assert.equal(dupAtCapacity.next.length, MAX_PENDING_QUOTES);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. formatUserMessageForModel: passthrough & single/multi quote formatting
// ─────────────────────────────────────────────────────────────────────────────

test('2. formatUserMessageForModel: empty passthrough and structured single/multi-quote formatting', () => {
  // 2a. Empty or undefined quotes pass through unmodified
  assert.equal(formatUserMessageForModel('什么是可串行化？'), '什么是可串行化？');
  assert.equal(formatUserMessageForModel('什么是可串行化？', []), '什么是可串行化？');

  // 2b. Single quote with turnIndex
  const single = formatUserMessageForModel('这里为什么能避免级联回滚？', [
    {
      id: 'qte-1',
      sourceMessageId: 'a-1',
      sourceRole: 'assistant',
      turnIndex: 2,
      excerpt: 'Strict 2PL 在事务提交或中止前不释放任何排他锁。',
    },
  ]);
  assert.equal(
    single,
    [
      '[引用自先前 AI 回复的片段]',
      '1. (引自 Q2) > Strict 2PL 在事务提交或中止前不释放任何排他锁。',
      '',
      '[基于上述引用的追问]',
      '这里为什么能避免级联回滚？',
    ].join('\n'),
  );

  // 2c. Multi-quote mixing valid turnIndex, omitted turnIndex, and turnIndex === 0
  const multi = formatUserMessageForModel('请对比这两点的实现开销。', [
    {
      id: 'qte-1',
      sourceMessageId: 'a-1',
      sourceRole: 'assistant',
      turnIndex: 1,
      excerpt: '悲观并发控制通过锁等待阻塞冲突事务。',
    },
    {
      id: 'qte-2',
      sourceMessageId: 'a-orphan',
      sourceRole: 'assistant',
      excerpt: '乐观并发控制在提交阶段执行验证。',
    },
    {
      id: 'qte-3',
      sourceMessageId: 'a-zero',
      sourceRole: 'assistant',
      turnIndex: 0,
      excerpt: 'MVCC 通过多版本快照减少读写互斥。',
    },
  ]);
  assert.equal(
    multi,
    [
      '[引用自先前 AI 回复的片段]',
      '1. (引自 Q1) > 悲观并发控制通过锁等待阻塞冲突事务。',
      '2. > 乐观并发控制在提交阶段执行验证。',
      '3. > MVCC 通过多版本快照减少读写互斥。',
      '',
      '[基于上述引用的追问]',
      '请对比这两点的实现开销。',
    ].join('\n'),
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. buildHistoryWindow: quotedExcerpts survive across context_divider
// ─────────────────────────────────────────────────────────────────────────────

test('3. buildHistoryWindow: faithfully sends quotedExcerpts on user turns placed after context_divider', () => {
  const preDividerAnswerExcerpt = 'ARIES 的 Redo 阶段严格遵循 Repeating History 原则。';

  const messages: AiMessageRecord[] = [
    makeMsg({
      id: 'u-1',
      role: 'user',
      content: '旧上下文问题：介绍一下 ARIES 恢复协议。',
    }),
    makeMsg({
      id: 'a-1',
      role: 'assistant',
      content: `完整回复：${preDividerAnswerExcerpt} 即使事务最终会回滚也要先重做。`,
    }),
    makeMsg({
      id: 'div-1',
      role: 'assistant',
      kind: 'context_divider',
      content: '',
    }),
    makeMsg({
      id: 'u-2',
      role: 'user',
      content: '既然最终会回滚，为什么还要先重做？',
      quotedExcerpts: [
        {
          id: 'qte-aries-1',
          sourceMessageId: 'a-1',
          sourceRole: 'assistant',
          turnIndex: 1,
          excerpt: preDividerAnswerExcerpt,
        },
      ],
    }),
    makeMsg({
      id: 'a-2',
      role: 'assistant',
      content: '因为先重做可以把数据库恢复到崩溃瞬间的精确状态，随后再用 CLR 顺序撤销。',
    }),
  ];

  const windowResult = buildHistoryWindow(messages, 'standard');

  // Messages before context_divider are sliced out, leaving only u-2 and a-2
  assert.equal(windowResult.historyMessages.length, 2);
  assert.equal(windowResult.historyMessages[0].role, 'user');
  assert.equal(windowResult.historyMessages[1].role, 'assistant');

  // Old u-1 question is NOT in history, yet the quoted excerpt from a-1 IS faithfully transmitted
  assert.ok(!windowResult.historyMessages[0].content.includes('旧上下文问题'));
  assert.ok(windowResult.historyMessages[0].content.includes('[引用自先前 AI 回复的片段]'));
  assert.ok(windowResult.historyMessages[0].content.includes(`1. (引自 Q1) > ${preDividerAnswerExcerpt}`));
  assert.ok(windowResult.historyMessages[0].content.includes('[基于上述引用的追问]'));
  assert.ok(windowResult.historyMessages[0].content.includes('既然最终会回滚，为什么还要先重做？'));

  // Plain user message without quotedExcerpts stays unformatted
  const plainWindow = buildHistoryWindow([
    makeMsg({ id: 'u-plain', role: 'user', content: '普通提问' }),
    makeMsg({ id: 'a-plain', role: 'assistant', content: '普通回答' }),
  ]);
  assert.equal(plainWindow.historyMessages[0].content, '普通提问');
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. searchAiThreadMessages: matches inside quotedExcerpts with matchedIn 'quote'
// ─────────────────────────────────────────────────────────────────────────────

test('4. searchAiThreadMessages: searches quotedExcerpts, tags matchedIn with quote & extracts centered snippet', () => {
  const longPrefix =
    '前导说明文字用于检验当搜索命中用户消息内部的引用摘录时，系统能够自动居中截断摘录内容。'.repeat(2);
  const longSuffix =
    '后置补充说明用于确保摘要不会超出目标长度并且始终把命中关键词包裹在视窗中央。'.repeat(2);

  const messages: AiMessageRecord[] = [
    makeMsg({
      id: 'u-1',
      role: 'user',
      content: '讲讲日志恢复',
    }),
    makeMsg({
      id: 'a-1',
      role: 'assistant',
      content: '基础恢复依赖 WAL 规则。',
    }),
    makeMsg({
      id: 'u-2',
      role: 'user',
      content: '能再展开一下它的恢复保证吗？',
      quotedExcerpts: [
        {
          id: 'qte-1',
          sourceMessageId: 'a-1',
          sourceRole: 'assistant',
          turnIndex: 1,
          excerpt: `${longPrefix} Compensation Log Record (CLR) 避免重复撤销同一更新操作。 ${longSuffix}`,
        },
      ],
    }),
  ];

  // 4a. Match exclusively inside quotedExcerpts
  const quoteOnlyHits = searchAiThreadMessages(messages, 'compensation log record');
  assert.equal(quoteOnlyHits.length, 1);
  assert.equal(quoteOnlyHits[0].messageId, 'u-2');
  assert.equal(quoteOnlyHits[0].role, 'user');
  assert.equal(quoteOnlyHits[0].turnIndex, 2);
  assert.deepEqual(quoteOnlyHits[0].matchedIn, ['quote']);
  assert.equal(quoteOnlyHits[0].matchCount, 3);
  assert.ok(quoteOnlyHits[0].snippet.toLowerCase().includes('compensation log record'));
  assert.ok(quoteOnlyHits[0].snippet.startsWith('…'));

  // 4b. Cross-field multi-token search spanning user question + quotedExcerpt
  const combinedHits = searchAiThreadMessages(messages, '恢复保证 clr');
  assert.equal(combinedHits.length, 1);
  assert.equal(combinedHits[0].messageId, 'u-2');
  assert.deepEqual(combinedHits[0].matchedIn, ['question', 'quote']);
  assert.equal(combinedHits[0].matchCount, 2);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. normalizeAiMessageRecord: preserves, clamps, deduplicates & caps quotedExcerpts
// ─────────────────────────────────────────────────────────────────────────────

test('5. normalizeAiMessageRecord: strips empty, clamps to 1800 chars, deduplicates, caps at 6 & omits when empty', () => {
  const overlong = `  ${'A'.repeat(2400)}  `;

  const normalized = normalizeAiMessageRecord({
    id: 'u-norm-1',
    role: 'user',
    content: '基于这些片段追问',
    createdAt: 1710000000000,
    quotedExcerpts: [
      // Empty excerpt -> stripped
      { id: 'q-empty', sourceMessageId: 'a-1', sourceRole: 'assistant', excerpt: '   ' },
      // Missing sourceMessageId -> stripped
      { id: 'q-nosrc', sourceMessageId: '  ', sourceRole: 'assistant', excerpt: '有效内容但无来源' },
      // Overlong excerpt -> clamped to 1800 chars
      { id: 'q-1', sourceMessageId: 'a-1', sourceRole: 'assistant', turnIndex: 1, excerpt: overlong },
      // Duplicate of q-1 after trim+clamp -> deduplicated
      { id: 'q-1-dup', sourceMessageId: 'a-1', sourceRole: 'assistant', turnIndex: 1, excerpt: 'A'.repeat(1800) },
      // Valid entries #2..#7 (7th must be dropped due to max 6 cap)
      { id: 'q-2', sourceMessageId: 'a-2', sourceRole: 'assistant', turnIndex: 2, excerpt: '片段 2' },
      { id: 'q-3', sourceMessageId: 'a-3', sourceRole: 'user', turnIndex: 0, excerpt: '片段 3' },
      { id: 'q-4', sourceMessageId: 'a-4', sourceRole: 'assistant', excerpt: '片段 4' },
      { id: 'q-5', sourceMessageId: 'a-5', sourceRole: 'assistant', turnIndex: 5.9, excerpt: '片段 5' },
      { id: 'q-6', sourceMessageId: 'a-6', sourceRole: 'assistant', turnIndex: 6, excerpt: '片段 6' },
      { id: 'q-7', sourceMessageId: 'a-7', sourceRole: 'assistant', turnIndex: 7, excerpt: '片段 7 应被截断' },
    ],
  });

  assert.ok(normalized);
  assert.ok(normalized.quotedExcerpts);
  assert.equal(normalized.quotedExcerpts.length, 6);
  assert.equal(normalized.quotedExcerpts[0].id, 'q-1');
  assert.equal(normalized.quotedExcerpts[0].excerpt.length, 1800);
  assert.equal(normalized.quotedExcerpts[0].turnIndex, 1);
  assert.equal(normalized.quotedExcerpts[2].sourceRole, 'user');
  assert.equal('turnIndex' in normalized.quotedExcerpts[2], false);
  assert.equal(normalized.quotedExcerpts[4].turnIndex, 5);
  assert.equal(normalized.quotedExcerpts[5].id, 'q-6');

  // Empty or all-invalid quotedExcerpts omits the key completely
  const emptyNormalized = normalizeAiMessageRecord({
    id: 'u-norm-2',
    role: 'user',
    content: '无有效引用',
    createdAt: 1710000000001,
    quotedExcerpts: [
      { id: 'bad-1', sourceMessageId: 'a-1', sourceRole: 'assistant', excerpt: '   ' },
      null,
    ],
  });
  assert.ok(emptyNormalized);
  assert.equal('quotedExcerpts' in emptyNormalized, false);
});
