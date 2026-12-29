import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiMessageRecord } from '@/engine/db';
import {
  buildAiQaOutline,
  resolveDefaultAnnotationTarget,
  searchAiThreadMessages,
  splitHighlightSegments,
} from '@/lib/ai-thread-nav';

function makeMsg(
  partial: Partial<AiMessageRecord> & Pick<AiMessageRecord, 'id' | 'role' | 'content'>,
): AiMessageRecord {
  return {
    kind: 'message',
    createdAt: Date.UTC(2026, 2, 15, 10, 0, 0),
    ...partial,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. resolveDefaultAnnotationTarget priority order
// ─────────────────────────────────────────────────────────────────────────────

test('1. resolveDefaultAnnotationTarget: activeConceptId beats off-screen cited concept & course[0]', () => {
  const validConceptIds = new Set([
    'w1-er',
    'w2-sql',
    'w4-2pl',
    'w4-mvcc',
    'w5-aries',
  ]);

  // 1a. activeConceptId wins over citedConcepts[0], pinned, threadAnchor, and course[0]
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      activeConceptId: 'w4-mvcc',
      currentModuleConceptIds: ['w4-2pl', 'w4-mvcc'],
      citedConceptIds: ['w1-er', 'w5-aries'],
      threadPinnedConceptIds: ['w2-sql'],
      threadAnchorConceptId: 'w1-er',
      orderedCourseConceptIds: ['w1-er', 'w2-sql', 'w4-2pl', 'w4-mvcc', 'w5-aries'],
    }),
    'w4-mvcc',
  );

  // 1b. Explicit prevUserAnchorConceptId stays #1 highest priority
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      prevUserAnchorConceptId: 'w5-aries',
      seedConceptId: 'w2-sql',
      activeConceptId: 'w4-mvcc',
      currentModuleConceptIds: ['w4-2pl', 'w4-mvcc'],
      citedConceptIds: ['w1-er'],
      orderedCourseConceptIds: ['w1-er'],
    }),
    'w5-aries',
  );

  // 1c. Explicit seedConceptId stays #2 priority (beats activeConceptId)
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      prevUserAnchorConceptId: 'deleted-nonexistent-id',
      seedConceptId: 'w2-sql',
      activeConceptId: 'w4-mvcc',
      currentModuleConceptIds: ['w4-2pl', 'w4-mvcc'],
      citedConceptIds: ['w1-er'],
      orderedCourseConceptIds: ['w1-er'],
    }),
    'w2-sql',
  );

  // 1d. Without activeConceptId, prefers current module concept that also appears in citedConcepts
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      activeConceptId: null,
      currentModuleConceptIds: ['w4-2pl', 'w4-mvcc'],
      citedConceptIds: ['w1-er', 'w4-mvcc'],
      orderedCourseConceptIds: ['w1-er', 'w2-sql', 'w4-2pl'],
    }),
    'w4-mvcc',
  );

  // 1e. Without overlap in current module, falls back to first concept of current open module before off-screen cited
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      currentModuleConceptIds: ['w4-2pl', 'w4-mvcc'],
      citedConceptIds: ['w1-er'],
      orderedCourseConceptIds: ['w1-er', 'w2-sql'],
    }),
    'w4-2pl',
  );

  // 1f. Fallback cascade when not on a module page: cited -> pinned -> threadAnchor -> orderedCourse[0]
  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds: { 'w1-er': true, 'w2-sql': true, 'w5-aries': true },
      citedConceptIds: ['w5-aries'],
      threadPinnedConceptIds: ['w2-sql'],
      threadAnchorConceptId: 'w1-er',
      orderedCourseConceptIds: ['w1-er'],
    }),
    'w5-aries',
  );

  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      threadPinnedConceptIds: ['invalid-id', 'w2-sql'],
      threadAnchorConceptId: 'w1-er',
      orderedCourseConceptIds: ['w1-er'],
    }),
    'w2-sql',
  );

  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      threadAnchorConceptId: 'w4-2pl',
      orderedCourseConceptIds: ['w1-er'],
    }),
    'w4-2pl',
  );

  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
      orderedCourseConceptIds: ['w1-er', 'w2-sql'],
    }),
    'w1-er',
  );

  assert.equal(
    resolveDefaultAnnotationTarget({
      validConceptIds,
    }),
    '',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. buildAiQaOutline multi-turn pairing, context_divider & edge cases
// ─────────────────────────────────────────────────────────────────────────────

test('2. buildAiQaOutline: pairs multi-turn Q&A, tracks context_divider sections & incomplete/error turns', () => {
  const messages: AiMessageRecord[] = [
    makeMsg({
      id: 'u-1',
      role: 'user',
      content: '## 什么是 **Strict 2PL**？\n它和普通 2PL 有何区别？',
      contextLabel: '两阶段锁协议',
      createdAt: Date.UTC(2026, 2, 15, 10, 1, 0),
    }),
    makeMsg({
      id: 'a-1',
      role: 'assistant',
      content: '### 核心结论\n- **Strict 2PL** 要求所有写锁持有到事务提交或中止。',
      reasoning: '先对比 Growing/Shrinking 阶段，再指出 Cascading Abort 问题。',
      modelName: 'deepseek-reasoner',
      createdAt: Date.UTC(2026, 2, 15, 10, 1, 15),
    }),
    // Unanswered user turn right before divider (must NOT pair with assistant after divider)
    makeMsg({
      id: 'u-2',
      role: 'user',
      content: '如果发生死锁怎么检测？',
      createdAt: Date.UTC(2026, 2, 15, 10, 2, 0),
    }),
    makeMsg({
      id: 'div-1',
      role: 'assistant',
      kind: 'context_divider',
      content: '',
      createdAt: Date.UTC(2026, 2, 15, 10, 3, 0),
    }),
    // Orphan assistant right after divider should be ignored rather than corrupting u-2
    makeMsg({
      id: 'a-orphan',
      role: 'assistant',
      content: '孤立消息不应错误绑定到分割线前的问题',
      createdAt: Date.UTC(2026, 2, 15, 10, 3, 5),
    }),
    makeMsg({
      id: 'u-3',
      role: 'user',
      content: '解释 ARIES 恢复协议的三个阶段',
      createdAt: Date.UTC(2026, 2, 15, 10, 4, 0),
    }),
    makeMsg({
      id: 'a-3',
      role: 'assistant',
      content: '',
      modelName: 'gpt-4o',
      errorInfo: {
        category: 'rate_limit',
        title: '请求触发限流（429）',
        detail: 'Too many requests',
      },
      createdAt: Date.UTC(2026, 2, 15, 10, 4, 10),
    }),
  ];

  const outline = buildAiQaOutline(messages);
  assert.equal(outline.length, 3);

  // Q1: complete paired turn with reasoning & stripped markdown
  assert.equal(outline[0].turnIndex, 1);
  assert.equal(outline[0].userMessageId, 'u-1');
  assert.equal(outline[0].assistantMessageId, 'a-1');
  assert.equal(outline[0].sectionIndex, 0);
  assert.equal(outline[0].precededByDivider, false);
  assert.equal(outline[0].hasReasoning, true);
  assert.equal(outline[0].hasError, false);
  assert.equal(outline[0].modelName, 'deepseek-reasoner');
  assert.equal(outline[0].contextLabel, '两阶段锁协议');
  assert.ok(outline[0].questionPreview.includes('Strict 2PL'));
  assert.ok(!outline[0].questionPreview.includes('**'));
  assert.ok(!outline[0].questionPreview.includes('##'));
  assert.ok(outline[0].answerPreview.includes('Strict 2PL'));
  assert.equal(outline[0].createdAt, '2026-03-15T10:01:00.000Z');

  // Q2: incomplete turn before divider (not falsely paired across divider)
  assert.equal(outline[1].turnIndex, 2);
  assert.equal(outline[1].userMessageId, 'u-2');
  assert.equal(outline[1].assistantMessageId, undefined);
  assert.equal(outline[1].answerPreview, '');
  assert.equal(outline[1].sectionIndex, 0);
  assert.equal(outline[1].precededByDivider, false);

  // Q3: after divider with error assistant reply
  assert.equal(outline[2].turnIndex, 3);
  assert.equal(outline[2].userMessageId, 'u-3');
  assert.equal(outline[2].assistantMessageId, 'a-3');
  assert.equal(outline[2].sectionIndex, 1);
  assert.equal(outline[2].precededByDivider, true);
  assert.equal(outline[2].hasError, true);
  assert.equal(outline[2].hasReasoning, false);
  assert.equal(outline[2].modelName, 'gpt-4o');
  assert.ok(outline[2].answerPreview.includes('429'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. searchAiThreadMessages bilingual multi-token search & snippet centering
// ─────────────────────────────────────────────────────────────────────────────

test('3. searchAiThreadMessages: bilingual multi-token search across question, content, reasoning & contextLabel', () => {
  const longPrefix =
    '这是一段较长的前导课程背景讲解，用于测试命中摘录是否能够自动围绕关键词居中截断，而不会只截到最前面看不见命中词。'.repeat(2);
  const longSuffix =
    '后续还会继续讨论检查点机制、脏页表与日志序列号在崩溃恢复中的协同工作方式。'.repeat(2);

  const messages: AiMessageRecord[] = [
    makeMsg({
      id: 'u-1',
      role: 'user',
      content: '为什么 Strict 2PL 可以避免 Cascading Abort？',
      contextLabel: '并发控制 Concurrency',
    }),
    makeMsg({
      id: 'a-1',
      role: 'assistant',
      content: `${longPrefix} 核心原因在于 Strict 2PL 将所有排他锁（X-lock）保持到事务提交，从而彻底杜绝级联回滚（Cascading Abort）。 ${longSuffix}`,
      reasoning: '思考步骤：先分析 Dirty Read 链条，再结合 WAL 与回滚开销给出直观解释。',
      contextLabel: '事务调度',
    }),
    makeMsg({
      id: 'div-1',
      role: 'assistant',
      kind: 'context_divider',
      content: '',
    }),
    makeMsg({
      id: 'a-orphan',
      role: 'assistant',
      content: '孤立恢复消息：WAL 预写日志规则。',
    }),
    makeMsg({
      id: 'u-2',
      role: 'user',
      content: 'ARIES 的 Analysis 阶段做什么？',
      contextLabel: '崩溃恢复 ARIES',
    }),
    makeMsg({
      id: 'a-2',
      role: 'assistant',
      content: 'Analysis 阶段从最近检查点扫描日志，重建 Active Transaction Table 与 Dirty Page Table。',
      reasoning: '注意把 Redo 阶段的 Repeat History 与 Undo 阶段的 CLR 区分开。',
    }),
  ];

  // 3a. Empty / whitespace query returns []
  assert.deepEqual(searchAiThreadMessages(messages, '   '), []);

  // 3b. Case-insensitive bilingual multi-token search across user question & assistant body
  const strictHits = searchAiThreadMessages(messages, 'strict 2pl cascading');
  assert.equal(strictHits.length, 2);
  assert.equal(strictHits[0].messageId, 'u-1');
  assert.equal(strictHits[0].role, 'user');
  assert.equal(strictHits[0].turnIndex, 1);
  assert.deepEqual(strictHits[0].matchedIn, ['question']);
  assert.equal(strictHits[0].matchCount, 3); // strict + 2pl + cascading

  assert.equal(strictHits[1].messageId, 'a-1');
  assert.equal(strictHits[1].role, 'assistant');
  assert.equal(strictHits[1].turnIndex, 1);
  assert.deepEqual(strictHits[1].matchedIn, ['content']);
  assert.ok(strictHits[1].snippet.toLowerCase().includes('strict 2pl'));
  assert.ok(strictHits[1].snippet.length <= 105);
  assert.ok(strictHits[1].snippet.startsWith('…'));

  // 3c. Match inside reasoning only (triggers auto-open reasoning in UI)
  const reasoningHits = searchAiThreadMessages(messages, 'repeat history clr');
  assert.equal(reasoningHits.length, 1);
  assert.equal(reasoningHits[0].messageId, 'a-2');
  assert.equal(reasoningHits[0].turnIndex, 2);
  assert.deepEqual(reasoningHits[0].matchedIn, ['reasoning']);
  assert.ok(reasoningHits[0].snippet.includes('Repeat History'));
  assert.equal(reasoningHits[0].matchCount, 3);

  // 3d. Cross-field multi-token hit (content + reasoning)
  const crossFieldHits = searchAiThreadMessages(messages, '排他锁 dirty read');
  assert.equal(crossFieldHits.length, 1);
  assert.equal(crossFieldHits[0].messageId, 'a-1');
  assert.deepEqual(crossFieldHits[0].matchedIn, ['content', 'reasoning']);

  // 3e. Match in contextLabel
  const contextHits = searchAiThreadMessages(messages, 'concurrency');
  assert.equal(contextHits.length, 1);
  assert.equal(contextHits[0].messageId, 'u-1');
  assert.deepEqual(contextHits[0].matchedIn, ['context']);

  // 3f. Orphan assistant after divider has turnIndex === 0
  const orphanHits = searchAiThreadMessages(messages, '预写日志');
  assert.equal(orphanHits.length, 1);
  assert.equal(orphanHits[0].messageId, 'a-orphan');
  assert.equal(orphanHits[0].turnIndex, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. splitHighlightSegments safe tokenization & regex metacharacter safety
// ─────────────────────────────────────────────────────────────────────────────

test('4. splitHighlightSegments: case-insensitive multi-term, lossless reconstruction & regex metachar safety', () => {
  // 4a. Multi-term case-insensitive highlighting without dropping any text
  const sample = 'Comparing B+Tree and B-Tree with C++ templates in $O(n)$ time.';
  const query = 'c++ $o(n)$ b+tree';
  const segments = splitHighlightSegments(sample, query);

  assert.equal(segments.map((s) => s.text).join(''), sample);
  assert.ok(segments.every((s) => s.text.length > 0));

  const hitTexts = segments.filter((s) => s.hit).map((s) => s.text);
  assert.deepEqual(hitTexts, ['B+Tree', 'C++', '$O(n)$']);

  // 4b. Exact multi-word phrase containing spaces & LaTeX metacharacters highlights contiguously
  const phraseSample = 'Merge sort runs in $O(n log n)$ worst-case time.';
  const phraseSegs = splitHighlightSegments(phraseSample, '$o(n log n)$');
  assert.equal(phraseSegs.map((s) => s.text).join(''), phraseSample);
  assert.deepEqual(
    phraseSegs.filter((s) => s.hit).map((s) => s.text),
    ['$O(n log n)$'],
  );

  // 4c. Tricky regex metacharacters: [], (), \, ?, *, ., ^, $
  const metaSample = 'Array a[0] matches (x|y)* and path C:\\temp\\$1.txt?';
  const metaQuery = 'a[0] (x|y)* C:\\temp\\$1.txt?';
  const metaSegs = splitHighlightSegments(metaSample, metaQuery);
  assert.equal(metaSegs.map((s) => s.text).join(''), metaSample);
  assert.deepEqual(
    metaSegs.filter((s) => s.hit).map((s) => s.text),
    ['a[0]', '(x|y)*', 'C:\\temp\\$1.txt?'],
  );

  // 4d. Empty query returns single non-hit segment; empty text returns []
  assert.deepEqual(splitHighlightSegments('hello world', '   '), [
    { text: 'hello world', hit: false },
  ]);
  assert.deepEqual(splitHighlightSegments('', 'hello'), []);
});
