import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  CompiledConceptBlock,
  CompiledCourse,
  CompiledExam,
  CompiledModule,
  CompiledQuestion,
  Priority,
} from '@schema/index';
import {
  computeBudgetBuckets,
  computeContextUsedPercent,
  computeDualCacheMetrics,
  computeSessionCacheHitRate,
  computeTurnCacheHitRate,
  estimateTextTokens,
  formatCompactTokens,
  formatContextUsedPercent,
  inferModelContextLimit,
} from '@/lib/context-metrics';
import {
  buildDegradedCompactionPayload,
  closeFencesAndMath,
  detectRepeatAskStall,
  runAiCompaction,
} from '@/engine/ai-compaction';
import {
  buildProviderRequest,
  extractFromJsonPayload,
  resetStreamOptionsUnsupportedEndpoints,
  streamAiChat,
  type AiTransportEvent,
} from '@/engine/ai-client';
import {
  createDefaultAiConfig,
  normalizeAiConfig,
  normalizeProfile,
  type AiProfile,
} from '@/engine/ai-config';
import { buildHistoryWindow } from '@/engine/ai-store';
import {
  mergeProgressSnapshots,
  normalizeAiMessageRecord,
  normalizeConceptProgressRecord,
  type AiMemoryRecord,
  type AiMessageRecord,
  type ConceptProgressRecord,
  type DailyStudyStatRecord,
  type ExamAttemptRecord,
  type FsrsReviewLogRecord,
  type ProgressImportSnapshot,
  type ProgressSnapshot,
  type StoredFsrsCard,
  type WrongItemRecord,
} from '@/engine/db';
import {
  aggregateWeakConcepts,
  computeFsrsUrgencyScore,
  sortFsrsQueueByUrgency,
} from '@/lib/weakness-engine';
import {
  buildAnalyticsSnapshot,
  buildDiagnosticsReportPrompt,
  buildLearningDiagnosticsPack,
  estimateCardRetrievability,
  formatDiagnosticsPackMarkdown,
  getLocalDateKey,
} from '@/lib/learning-analytics';

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures & Mock Helpers
// ─────────────────────────────────────────────────────────────────────────────

function makeConcept(
  id: string,
  moduleId: string,
  titleEn: string,
  titleZh: string,
  priority: Priority = 'core',
): CompiledConceptBlock {
  const plainEn = `${titleEn} formal definition and key invariants in ${moduleId}.`;
  const plainZh = `${titleZh}的核心定义、成立条件与常见考点解析。`;
  return {
    type: 'concept',
    id,
    moduleId,
    titleEn,
    titleZh,
    priority,
    prereqs: [],
    enHtml: `<p>${plainEn}</p>`,
    zhHtml: `<p>${plainZh}</p>`,
    plainTextEn: plainEn,
    plainTextZh: plainZh,
    clozeItems: [],
  };
}

function makeCourseFixture(): CompiledCourse {
  const c1 = makeConcept('c-2pl', 'mod-cc', 'Two-Phase Locking', '两阶段锁协议', 'core');
  const c2 = makeConcept('c-mvcc', 'mod-cc', 'MVCC Snapshot', '多版本并发控制', 'core');
  const c3 = makeConcept('c-aries', 'mod-rec', 'ARIES Recovery', 'ARIES 崩溃恢复', 'core');
  const c4 = makeConcept('c-bplus', 'mod-idx', 'B+ Tree Index', 'B+树索引', 'important');

  const modCc: CompiledModule = {
    meta: {
      id: 'mod-cc',
      order: 1,
      week: 3,
      estimatedMinutes: 40,
      title: { en: 'Concurrency Control', zh: '并发控制' },
      summary: { en: 'Locking & MVCC', zh: '锁与多版本并发' },
      objectives: [],
      prerequisites: [],
      sources: [],
    },
    courseId: 'cmt321',
    blocks: [c1, c2],
    toc: [],
    conceptIds: ['c-2pl', 'c-mvcc'],
  };
  const modRec: CompiledModule = {
    meta: {
      id: 'mod-rec',
      order: 2,
      week: 4,
      estimatedMinutes: 40,
      title: { en: 'Recovery', zh: '崩溃恢复' },
      summary: { en: 'ARIES & WAL', zh: 'ARIES 与预写日志' },
      objectives: [],
      prerequisites: [],
      sources: [],
    },
    courseId: 'cmt321',
    blocks: [c3],
    toc: [],
    conceptIds: ['c-aries'],
  };
  const modIdx: CompiledModule = {
    meta: {
      id: 'mod-idx',
      order: 3,
      week: 5,
      estimatedMinutes: 30,
      title: { en: 'Indexing', zh: '索引结构' },
      summary: { en: 'B+ trees', zh: 'B+树索引' },
      objectives: [],
      prerequisites: [],
      sources: [],
    },
    courseId: 'cmt321',
    blocks: [c4],
    toc: [],
    conceptIds: ['c-bplus'],
  };

  const questions: CompiledQuestion[] = [
    {
      id: 'q1',
      examId: 'exam-1',
      courseId: 'cmt321',
      type: 'single_choice',
      marks: 2,
      estimatedSec: 60,
      cognitiveLevel: 'recall',
      conceptIds: ['c-2pl'],
      stemHtml: '<p>What does 2PL stand for?</p>',
      stemPlain: 'What does 2PL stand for?',
      options: [
        { key: 'A', html: '<p>Two-Phase Locking</p>', plainText: 'Two-Phase Locking', rationaleHtml: '<p>ok</p>' },
        { key: 'B', html: '<p>Two-Phase Logging</p>', plainText: 'Two-Phase Logging', rationaleHtml: '<p>no</p>' },
      ],
      answer: ['A'],
      explanationHtml: '<p>2PL = Two-Phase Locking</p>',
      hints: [],
    },
    {
      id: 'q2',
      examId: 'exam-1',
      courseId: 'cmt321',
      type: 'single_choice',
      marks: 3,
      estimatedSec: 90,
      cognitiveLevel: 'analysis',
      conceptIds: ['c-aries'],
      stemHtml: '<p>Why does ARIES repeat history during Redo?</p>',
      stemPlain: 'Why does ARIES repeat history during Redo?',
      options: [
        { key: 'A', html: '<p>Restore crash state</p>', plainText: 'Restore crash state', rationaleHtml: '<p>ok</p>' },
        { key: 'B', html: '<p>Skip undo</p>', plainText: 'Skip undo', rationaleHtml: '<p>no</p>' },
      ],
      answer: ['A'],
      explanationHtml: '<p>Repeats history before undo.</p>',
      hints: [],
    },
  ];

  const exam: CompiledExam = {
    id: 'exam-1',
    courseId: 'cmt321',
    title: '期中测验',
    modeDefault: 'exam',
    timeLimitMinutes: 30,
    passingPercent: 60,
    totalMarks: 5,
    questions,
  };

  const modules = [modCc, modRec, modIdx];
  const concepts: CompiledCourse['concepts'] = {};
  for (const mod of modules) {
    for (const b of mod.blocks) {
      if (b.type === 'concept') {
        concepts[b.id] = {
          concept: b,
          moduleTitle: mod.meta.title,
          relatedComparisons: [],
          relatedQuestionIds: b.id === 'c-2pl' ? ['exam-1:q1'] : b.id === 'c-aries' ? ['exam-1:q2'] : [],
        };
      }
    }
  }

  return {
    meta: {
      id: 'cmt321',
      code: 'CMT321',
      title: { en: 'Database Systems', zh: '数据库系统' },
      description: { en: 'Core DB', zh: '数据库核心' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules,
    exams: [exam],
    concepts,
    glossary: {},
    searchDocs: [],
  };
}

function makeTestProfile(overrides?: Partial<AiProfile>): AiProfile {
  return normalizeProfile(
    {
      id: 'prof-v3',
      name: 'V3 Test Provider',
      provider: 'openai-compatible',
      baseUrl: 'https://api.v3test.example/v1',
      apiKey: 'sk-v3-test-1234567890',
      model: 'deepseek-chat',
      retryCount: 0,
      timeoutSec: 30,
      ...overrides,
    },
    0,
  );
}

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

function makeJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function withMockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response> | Response,
  fn: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
    await handler(input, init)) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function assertNoNaNDeep(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${path}: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoNaNDeep(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoNaNDeep(v, `${path}.${k}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. context-metrics: Anti-Conflict Guards, Precision, Weighted Cache & Budgets
// ─────────────────────────────────────────────────────────────────────────────

test('1. context-metrics: null guards, exact formatting, weighted session cache & budget buckets', () => {
  // Missing / zero-division strictly returns null / '—', never fakes 0%
  assert.equal(computeContextUsedPercent(null, 128_000), null);
  assert.equal(computeContextUsedPercent(1000, 0), null);
  assert.equal(computeContextUsedPercent(1000, -1), null);
  assert.equal(computeContextUsedPercent(undefined, undefined), null);
  assert.equal(formatContextUsedPercent(null), '—');
  assert.equal(formatContextUsedPercent(undefined), '—');
  assert.equal(formatContextUsedPercent(Number.NaN), '—');

  // Precision formatting: 0%, <0.1%, 13.6% (never 14%), 25%
  assert.equal(formatContextUsedPercent(0), '0%');
  assert.equal(formatContextUsedPercent(0.02), '<0.1%');
  assert.equal(formatContextUsedPercent(13.62), '13.6%');
  assert.equal(formatContextUsedPercent(25), '25%');
  assert.equal(formatContextUsedPercent(25.01), '25%');

  // Compact token formatting
  assert.equal(formatCompactTokens(null), '—');
  assert.equal(formatCompactTokens(850), '850');
  assert.equal(formatCompactTokens(23_200), '23.2K');
  assert.equal(formatCompactTokens(128_000), '128K');
  assert.equal(formatCompactTokens(1_200_000), '1.2M');

  // Token estimator (bilingual)
  assert.equal(estimateTextTokens(''), 0);
  // 4 CJK chars * 1.5 = 6, 4 ASCII chars / 3.8 ≈ 1.05 -> 7
  assert.equal(estimateTextTokens('两阶段锁 2PL'), 7);

  // Model context limit inference & explicit override
  assert.equal(inferModelContextLimit('gemini-2.5-flash').limitTokens, 1_000_000);
  assert.equal(inferModelContextLimit('claude-3-7-sonnet').limitTokens, 200_000);
  assert.equal(inferModelContextLimit('gpt-4o-mini').limitTokens, 128_000);
  assert.equal(inferModelContextLimit('deepseek-ai/DeepSeek-V3.2').limitTokens, 128_000);
  assert.equal(inferModelContextLimit('qwen2.5:7b').limitTokens, 128_000);
  assert.equal(inferModelContextLimit('llama-3.3-70b').limitTokens, 32_000);
  const overridden = inferModelContextLimit('gpt-4o-mini', 64_000);
  assert.equal(overridden.limitTokens, 64_000);
  assert.equal(overridden.source, 'manual');
  const measured = inferModelContextLimit('gpt-4o-mini', null, 256_000);
  assert.equal(measured.limitTokens, 256_000);
  assert.equal(measured.source, 'measured');

  // Turn cache hit rate: missing cachedInputTokens -> null (NEVER 0%)
  assert.equal(
    computeTurnCacheHitRate({ promptTokens: 2000, completionTokens: 200 }).hitPct,
    null,
  );
  // Explicit 0 cachedInputTokens -> genuine 0%
  assert.equal(
    computeTurnCacheHitRate({ promptTokens: 2000, cachedInputTokens: 0 }).hitPct,
    0,
  );

  // Session cache hit rate MUST be weighted sum (totalCached / totalInput), NOT arithmetic average!
  // Turn 1: 100 / 1000 = 10%; Turn 2: 9000 / 10000 = 90%
  // Arithmetic mean would be 50%, weighted sum is 9100 / 11000 = 82.727...%
  const now = 1_700_000_000_000;
  const msgs: AiMessageRecord[] = [
    { id: 'u1', role: 'user', content: 'q1', createdAt: now - 120_000 },
    {
      id: 'a1',
      role: 'assistant',
      content: 'a1',
      telemetry: { promptTokens: 1000, cachedInputTokens: 100 },
      createdAt: now - 110_000,
    },
    { id: 'u2', role: 'user', content: 'q2', createdAt: now - 60_000 },
    {
      id: 'a2',
      role: 'assistant',
      content: 'a2',
      telemetry: { promptTokens: 10_000, cachedInputTokens: 9000 },
      createdAt: now - 50_000,
    },
    // Unevaluable assistant turn (no cachedInputTokens) should be skipped without skewing denominator
    {
      id: 'a3',
      role: 'assistant',
      content: 'a3',
      telemetry: { promptTokens: 5000 },
      createdAt: now - 30_000,
    },
  ];
  const sessionCache = computeSessionCacheHitRate(msgs);
  assert.equal(sessionCache.evaluatedTurns, 2);
  assert.equal(sessionCache.totalCachedTokens, 9100);
  assert.equal(sessionCache.totalInputTokens, 11_000);
  assert.ok(sessionCache.hitPct !== null);
  assert.ok(Math.abs(sessionCache.hitPct! - (9100 / 11_000) * 100) < 1e-6);

  // Dual cache metrics & 300s warmth TTL
  const dualWarm = computeDualCacheMetrics(msgs.slice(0, 4), now);
  assert.equal(dualWarm.warmth.isWarm, true);
  assert.equal(dualWarm.warmth.remainingSec, 250);
  assert.equal(dualWarm.summaryText, '本轮缓存 90% · 累计缓存 82.7%');

  const dualCold = computeDualCacheMetrics(msgs.slice(0, 4), now + 400_000);
  assert.equal(dualCold.warmth.isWarm, false);
  assert.equal(dualCold.warmth.remainingSec, 0);

  // Budget buckets thresholds & distToCompactTokens
  const normalB = computeBudgetBuckets({
    used: 50_000,
    budget: 100_000,
    categories: [
      { key: 'sys', label: '系统', tokens: 10_000 },
      { key: 'hist', label: '历史', tokens: 40_000 },
    ],
  });
  assert.equal(normalB.level, 'normal');
  assert.equal(normalB.compactLineTokens, 75_000);
  assert.equal(normalB.distToCompactTokens, 25_000);
  assert.equal(normalB.needsCompactionWarning, false);
  assert.equal(normalB.buckets[0].sharePct, 10);

  const warnB = computeBudgetBuckets({ used: 75_000, budget: 100_000, categories: [] });
  assert.equal(warnB.level, 'warn');
  assert.equal(warnB.distToCompactTokens, 0);
  assert.equal(warnB.needsCompactionWarning, true);

  const critB = computeBudgetBuckets({ used: 92_000, budget: 100_000, categories: [] });
  assert.equal(critB.level, 'critical');

  const overB = computeBudgetBuckets({ used: 105_000, budget: 100_000, categories: [] });
  assert.equal(overB.level, 'overflow');
  assert.equal(overB.usedPct, 100);
  assert.equal(overB.remaining, 0);

  const unknownB = computeBudgetBuckets({ used: 1000, budget: 0, categories: [] });
  assert.equal(unknownB.level, 'unknown');
  assert.equal(unknownB.usedPct, null);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. ai-compaction & ai-store: Fence Closing, Rehydration, Stall Guard & Anchor Window
// ─────────────────────────────────────────────────────────────────────────────

test('2. ai-compaction & ai-store: closeFencesAndMath, degraded/LLM rehydration, stall guard & buildHistoryWindow', async () => {
  // 2a. closeFencesAndMath closes unclosed ```ts and $$ within cap
  const unclosedCode = 'Intro\n```ts\nconst x = 1;\nconst y = 2;\nconst z = 3;\n```';
  const closedCode = closeFencesAndMath(unclosedCode, 30);
  assert.ok(closedCode.length <= 30, `Length ${closedCode.length} exceeded cap 30`);
  const backtickCount = (closedCode.match(/```/g) ?? []).length;
  assert.equal(backtickCount % 2, 0, 'Code fence must be balanced');

  const unclosedMath = 'Formula:\n$$\nR(t) = (1 + t/(9S))^{-1}\n$$';
  const closedMath = closeFencesAndMath(unclosedMath, 28);
  assert.ok(closedMath.length <= 28);
  const dollarFenceCount = (closedMath.match(/\$\$/g) ?? []).length;
  assert.equal(dollarFenceCount % 2, 0, 'Display math $$ must be balanced');

  // 2b. buildDegradedCompactionPayload preserves initialGoal, <=4 compact phaseAnchors, blockers, pointers & Authority notice
  const course = makeCourseFixture();
  const priorAnchors = [1, 2, 3, 4].map((n) => ({
    cpId: `cp-${n}`,
    summary: `前序阶段 ${n} 摘要`,
    conceptIds: ['c-2pl'],
  }));
  const priorAnchorMsg: AiMessageRecord = {
    id: 'anc-prev',
    role: 'assistant',
    kind: 'compaction_anchor',
    content: '已压缩',
    compaction: {
      checkpointId: 'cp-prev',
      mode: 'local_degraded',
      compactedTurnCount: 4,
      savedCharsEstimate: 500,
      initialGoal: '彻底搞懂 2PL 与 ARIES 崩溃恢复考点',
      phaseAnchors: priorAnchors,
      resolvedTakeaways: ['2PL 保证冲突可串行化'],
      unresolvedBlockers: [],
      conceptPointers: [
        {
          conceptId: 'c-2pl',
          titleZh: '两阶段锁协议',
          masteryLabel: '2/5 较弱',
          oneLineAnchor: '先加后解，不防死锁。',
        },
      ],
      rehydratedPromptText: 'prior rehydrated',
      createdAt: 1000,
    },
    createdAt: 1000,
  };

  const threadMessages: AiMessageRecord[] = [
    priorAnchorMsg,
    {
      id: 'u1',
      role: 'user',
      content: '为什么 ARIES 在 Redo 阶段要重复历史？',
      anchorConceptId: 'c-aries',
      createdAt: 2000,
    },
    {
      id: 'a1',
      role: 'assistant',
      content: '核心结论：ARIES 先重做历史将数据库恢复到崩溃瞬间状态，再用 CLR 精准回滚未提交事务。',
      citedConcepts: [
        { conceptId: 'c-aries', titleZh: 'ARIES 崩溃恢复', titleEn: 'ARIES Recovery', moduleId: 'mod-rec' },
      ],
      createdAt: 2100,
    },
  ];

  const wrongItems: WrongItemRecord[] = [
    {
      id: 'cmt321:exam-1:q2',
      courseId: 'cmt321',
      examId: 'exam-1',
      questionId: 'q2',
      conceptIds: ['c-aries'],
      wrongCount: 2,
      lowConfidenceCount: 1,
      lastTriggeredAt: '2026-03-01T00:00:00.000Z',
      resolved: false,
    },
  ];
  const memories: AiMemoryRecord[] = [
    {
      id: 'mem-m1',
      courseId: 'cmt321',
      kind: 'misconception',
      title: '混淆 Redo 与 Undo 顺序',
      content: '容易以为只重做已提交事务',
      conceptIds: ['c-aries'],
      tags: ['ARIES'],
      pinned: false,
      enabled: true,
      useCount: 1,
      createdAt: 100,
      updatedAt: 100,
    },
  ];

  const degraded = buildDegradedCompactionPayload({
    messages: threadMessages,
    course,
    getConceptStatus: (cid) => (cid === 'c-aries' ? 'level_2' : 'level_4'),
    memories,
    wrongItems,
    maxRehydrateChars: 1800,
  });

  assert.equal(degraded.mode, 'local_degraded');
  assert.equal(degraded.initialGoal, '彻底搞懂 2PL 与 ARIES 崩溃恢复考点');
  assert.equal(degraded.phaseAnchors.length, 4); // capped at 4!
  for (const anchor of degraded.phaseAnchors) {
    assert.ok(new TextEncoder().encode(JSON.stringify(anchor)).length <= 300);
  }
  assert.ok(degraded.unresolvedBlockers.some((b) => b.includes('未解决错题')));
  assert.ok(degraded.unresolvedBlockers.some((b) => b.includes('混淆 Redo 与 Undo 顺序')));
  assert.ok(degraded.conceptPointers.some((p) => p.conceptId === 'c-aries'));
  assert.ok(degraded.conceptPointers.some((p) => p.conceptId === 'c-2pl'));
  assert.ok(degraded.rehydratedPromptText.includes('Authority notice'));
  assert.ok(degraded.rehydratedPromptText.length <= 1800);

  // 2c. runAiCompaction degrades gracefully on invalid JSON / network error and succeeds on valid JSON
  await withMockFetch(
    () => makeJsonResponse({ error: { message: 'timeout' } }, 503),
    async () => {
      const fallbackRes = await runAiCompaction({
        messages: threadMessages,
        course,
        profile: makeTestProfile(),
        useCorsProxy: false,
      });
      assert.equal(fallbackRes.mode, 'local_degraded');
      assert.ok(fallbackRes.rehydratedPromptText.includes('Authority notice'));
    },
  );

  await withMockFetch(
    () =>
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"```json\\n{\\"summary\\":\\"完成 ARIES 重做历史辨析\\",\\"resolvedTakeaways\\":[\\"Redo 恢复到崩溃瞬间\\"],\\"unresolvedBlockers\\":[\\"CLR 链接机制待练\\"],\\"conceptAnchors\\":[{\\"conceptId\\":\\"c-aries\\",\\"oneLineAnchor\\":\\"Analysis->Redo->Undo 三阶段恢复\\"}]}\\n```"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    async () => {
      const llmRes = await runAiCompaction({
        messages: threadMessages,
        course,
        profile: makeTestProfile(),
        useCorsProxy: false,
      });
      assert.equal(llmRes.mode, 'llm_summary');
      assert.ok(llmRes.rehydratedPromptText.includes('完成 ARIES 重做历史辨析'));
      assert.ok(llmRes.rehydratedPromptText.includes('Authority notice'));
    },
  );

  // 2d. detectRepeatAskStall counts across compaction_anchor, triggers at >= 3,
  // and (B10) is NEVER polluted by passive assistant.citedConcepts!
  const stallMessages: AiMessageRecord[] = [
    { id: 'u-1', role: 'user', content: '2PL 怎么保证可串行化？', anchorConceptId: 'c-2pl', createdAt: 1 },
    {
      id: 'a-1',
      role: 'assistant',
      content: '按锁点排序',
      citedConcepts: [{ conceptId: 'c-aries', titleZh: 'ARIES', titleEn: 'ARIES', moduleId: 'mod-2' }],
      createdAt: 2,
    },
    { id: 'u-2', role: 'user', content: '那 2PL 为什么会死锁？', anchorConceptId: 'c-2pl', createdAt: 3 },
    {
      id: 'a-2',
      role: 'assistant',
      content: '等待图可能成环',
      citedConcepts: [{ conceptId: 'c-aries', titleZh: 'ARIES', titleEn: 'ARIES', moduleId: 'mod-2' }],
      createdAt: 4,
    },
    {
      id: 'anc-mid',
      role: 'assistant',
      kind: 'compaction_anchor',
      content: '压缩锚点',
      compaction: degraded,
      createdAt: 5,
    },
    { id: 'u-3', role: 'user', content: '还是没太明白 2PL 的锁点', anchorConceptId: 'c-2pl', createdAt: 6 },
    {
      id: 'a-3',
      role: 'assistant',
      content: '换个例子解释',
      citedConcepts: [{ conceptId: 'c-aries', titleZh: 'ARIES', titleEn: 'ARIES', moduleId: 'mod-2' }],
      createdAt: 7,
    },
  ];
  assert.equal(detectRepeatAskStall(stallMessages.slice(0, 4), 'c-2pl').stalled, false);
  const stall = detectRepeatAskStall(stallMessages, 'c-2pl');
  assert.equal(stall.stalled, true);
  assert.equal(stall.count, 3);
  assert.equal(stall.suggestedModeId, 'feynman_intuition');
  // B10 isolation: passive RAG citations on c-aries across 3 turns MUST NOT falsely flag c-aries as stalled
  const passiveStall = detectRepeatAskStall(stallMessages, 'c-aries');
  assert.equal(passiveStall.stalled, false);
  assert.equal(passiveStall.count, 0);

  // 2e. buildHistoryWindow anchors compaction_anchor & adds conceptPointers to deliveredConceptIds
  const win = buildHistoryWindow(stallMessages, 'standard');
  assert.equal(win.activeCompactionAnchorId, 'anc-mid');
  assert.ok(win.compactionChars > 0);
  assert.equal(win.historyMessages[0].role, 'user');
  assert.ok(win.historyMessages[0].content.includes('Authority notice'));
  assert.equal(win.historyMessages[1].role, 'assistant');
  assert.equal(win.historyMessages[2].content, '还是没太明白 2PL 的锁点');
  assert.equal(win.firstKeptMessageId, 'u-3');
  assert.equal(win.historyTurnsKept, 1);
  assert.equal(win.historyTurnsTotalSinceBoundary, 1);
  assert.equal(win.droppedTurnCount, 0);
  assert.ok(win.deliveredConceptIds.includes('c-aries'));
  assert.ok(win.deliveredConceptIds.includes('c-2pl'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. ai-client & ai-config: stream_options, HTTP 400 Auto-Repair, Cache Extraction
// ─────────────────────────────────────────────────────────────────────────────

test('3. ai-client & ai-config: stream_options usage, HTTP 400 auto-repair & 4-protocol cache metrics', async () => {
  resetStreamOptionsUnsupportedEndpoints();

  // 3a. ai-config new fields defaults & normalization
  const defCfg = createDefaultAiConfig();
  assert.equal(defCfg.autoCompactEnabled, false);
  assert.equal(defCfg.autoAddWeaknessFromAi, false);
  assert.equal(defCfg.profiles[0].enableAnthropicPromptCache, false);
  assert.equal(defCfg.profiles[0].contextWindowOverride, null);

  const normCfg = normalizeAiConfig({
    autoCompactEnabled: true,
    autoAddWeaknessFromAi: true,
    profiles: [
      {
        id: 'p1',
        provider: 'anthropic',
        enableAnthropicPromptCache: true,
        contextWindowOverride: 256_000,
      },
    ],
  });
  assert.equal(normCfg.autoCompactEnabled, true);
  assert.equal(normCfg.autoAddWeaknessFromAi, true);
  assert.equal(normCfg.profiles[0].enableAnthropicPromptCache, true);
  assert.equal(normCfg.profiles[0].contextWindowOverride, 256_000);

  // 3b. OpenAI-compatible stream sends stream_options: { include_usage: true } and parses cached_tokens & DeepSeek prompt_cache_hit_tokens
  const builtOai = buildProviderRequest(
    makeTestProfile({ streamEnabled: true }),
    'System prompt',
    [{ role: 'user', content: 'Hello' }],
  );
  assert.deepEqual(builtOai.body.stream_options, { include_usage: true });

  const oaiCached = extractFromJsonPayload('openai-compatible', {
    choices: [],
    usage: {
      prompt_tokens: 1500,
      completion_tokens: 200,
      prompt_tokens_details: { cached_tokens: 1200 },
    },
  });
  assert.deepEqual(oaiCached.usage, {
    promptTokens: 1500,
    completionTokens: 200,
    cachedInputTokens: 1200,
  });

  const deepseekCached = extractFromJsonPayload('openai-compatible', {
    choices: [],
    usage: {
      prompt_tokens: 2000,
      completion_tokens: 300,
      prompt_cache_hit_tokens: 1600,
    },
  });
  assert.deepEqual(deepseekCached.usage, {
    promptTokens: 2000,
    completionTokens: 300,
    cachedInputTokens: 1600,
  });

  // OpenAI Responses & Gemini cache extraction
  const respCached = extractFromJsonPayload('openai-responses', {
    type: 'response.completed',
    response: {
      usage: {
        input_tokens: 1000,
        output_tokens: 120,
        input_tokens_details: { cached_tokens: 800 },
      },
    },
  });
  assert.deepEqual(respCached.usage, {
    promptTokens: 1000,
    completionTokens: 120,
    cachedInputTokens: 800,
  });

  const geminiCached = extractFromJsonPayload('gemini', {
    candidates: [{ content: { parts: [{ text: 'hi' }] } }],
    usageMetadata: {
      promptTokenCount: 3000,
      candidatesTokenCount: 100,
      cachedContentTokenCount: 2400,
    },
  });
  assert.deepEqual(geminiCached.usage, {
    promptTokens: 3000,
    completionTokens: 100,
    cachedInputTokens: 2400,
  });

  // 3c. HTTP 400 rejecting stream_options auto-repairs, retries cleanly, and remembers endpoint for next call
  const capturedBodies: Array<Record<string, unknown>> = [];
  const events: AiTransportEvent[] = [];
  const legacyGatewayProfile = makeTestProfile({
    baseUrl: 'https://legacy-no-stream-opts.example/v1',
  });

  await withMockFetch(
    (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedBodies.push(body);
      if ('stream_options' in body) {
        return makeJsonResponse(
          { error: { message: 'Unknown parameter: stream_options.include_usage' } },
          400,
        );
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Repaired stream_options"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res1 = await streamAiChat({
        profile: legacyGatewayProfile,
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        onToken: () => undefined,
        onTransportEvent: (ev) => events.push(ev),
      });
      assert.equal(res1.content, 'Repaired stream_options');
      assert.equal(capturedBodies.length, 2);
      assert.equal('stream_options' in capturedBodies[0], true);
      assert.equal('stream_options' in capturedBodies[1], false);
      assert.equal(events.filter((e) => e.kind === 'param_repair').length, 1);
      assert.equal(res1.telemetry?.usageSource, 'estimated');

      // Second call to the same endpoint should skip stream_options immediately (1 request only!)
      const res2 = await streamAiChat({
        profile: legacyGatewayProfile,
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi again' }],
        onToken: () => undefined,
      });
      assert.equal(res2.content, 'Repaired stream_options');
      assert.equal(capturedBodies.length, 3);
      assert.equal('stream_options' in capturedBodies[2], false);
    },
  );

  // 3d. Anthropic enableAnthropicPromptCache emits cache_control & normalizes promptTokens + cache_read_input_tokens
  const anthropicProf = makeTestProfile({
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-3-7-sonnet-latest',
    enableAnthropicPromptCache: true,
  });
  const anthReq = buildProviderRequest(anthropicProf, 'Course tutor rules.', [
    { role: 'user', content: 'Explain 2PL' },
  ]);
  assert.deepEqual(anthReq.body.system, [
    {
      type: 'text',
      text: 'Course tutor rules.',
      cache_control: { type: 'ephemeral' },
    },
  ]);

  await withMockFetch(
    () =>
      makeSseResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":200,"cache_read_input_tokens":1500,"cache_creation_input_tokens":300}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude cached answer"}}\n\n',
        'data: {"type":"message_delta","usage":{"output_tokens":42}}\n\n',
      ]),
    async () => {
      const res = await streamAiChat({
        profile: anthropicProf,
        useCorsProxy: false,
        systemPrompt: 'Course tutor rules.',
        messages: [{ role: 'user', content: 'Explain 2PL' }],
        onToken: () => undefined,
      });
      assert.equal(res.content, 'Claude cached answer');
      // promptTokens = 200 + 1500 + 300 = 2000 (normalized total input tokens!)
      assert.equal(res.telemetry?.promptTokens, 2000);
      assert.equal(res.telemetry?.cachedInputTokens, 1500);
      assert.equal(res.telemetry?.cacheWriteTokens, 300);
      assert.equal(res.telemetry?.completionTokens, 42);
      assert.equal(res.telemetry?.usageSource, 'actual');
      assert.equal(computeTurnCacheHitRate(res.telemetry).hitPct, 75);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. weakness-engine: FSRS Urgency Queue & 4-Source Weak Concept Aggregation
// ─────────────────────────────────────────────────────────────────────────────

test('4. weakness-engine: urgency sorting preserves cardJson immutability & aggregates all 4 weak sources', () => {
  const nowMs = Date.UTC(2026, 3, 10, 12, 0, 0);
  const hourMs = 3_600_000;

  const normalOverdue: StoredFsrsCard = {
    id: 'card-normal',
    courseId: 'cmt321',
    cardType: 'concept',
    refId: 'c-bplus',
    conceptId: 'c-bplus',
    title: 'B+ Tree',
    frontHtml: '',
    backHtml: '',
    dueAt: nowMs - 10 * hourMs, // 10h overdue -> score = 10
    reps: 2,
    lapses: 0,
    cardJson: '{"stability":5,"reps":2}',
    updatedAt: '2026-04-10T00:00:00.000Z',
  };
  const boostedOverdue: StoredFsrsCard = {
    ...normalOverdue,
    id: 'card-boosted',
    conceptId: 'c-2pl',
    title: '2PL',
    dueAt: nowMs - 2 * hourMs, // 2h overdue, boost=2 -> 2*(1+0.9) + 48 = 51.8
    priorityBoost: 2,
    cardJson: '{"stability":4,"reps":2}',
  };
  const boostedUpcoming: StoredFsrsCard = {
    ...normalOverdue,
    id: 'card-upcoming-boost',
    conceptId: 'c-aries',
    title: 'ARIES',
    dueAt: nowMs + 6 * hourMs, // due in 6h, boost=1 -> score = 24
    priorityBoost: 1,
    cardJson: '{"stability":3,"reps":1}',
  };

  assert.equal(computeFsrsUrgencyScore(normalOverdue, nowMs), 10);
  assert.ok(Math.abs(computeFsrsUrgencyScore(boostedOverdue, nowMs) - 51.8) < 1e-6);
  assert.equal(computeFsrsUrgencyScore(boostedUpcoming, nowMs), 24);

  const origJsonSnapshot = [normalOverdue.cardJson, boostedOverdue.cardJson, boostedUpcoming.cardJson];
  const sortedAll = sortFsrsQueueByUrgency([normalOverdue, boostedOverdue, boostedUpcoming], nowMs);
  assert.deepEqual(
    sortedAll.map((c) => c.id),
    ['card-boosted', 'card-upcoming-boost', 'card-normal'],
  );
  // Lookahead window includes boosted card due within 12h while filtering far-future cards
  const farFuture: StoredFsrsCard = {
    ...normalOverdue,
    id: 'card-far',
    dueAt: nowMs + 72 * hourMs,
    priorityBoost: 1,
  };
  const filteredSorted = sortFsrsQueueByUrgency(
    [normalOverdue, boostedOverdue, boostedUpcoming, farFuture],
    nowMs,
    { includeBoostedUpcomingHours: 12 },
  );
  assert.deepEqual(
    filteredSorted.map((c) => c.id),
    ['card-boosted', 'card-upcoming-boost', 'card-normal'],
  );
  // Zero mutation of cardJson
  assert.deepEqual(
    [normalOverdue.cardJson, boostedOverdue.cardJson, boostedUpcoming.cardJson],
    origJsonSnapshot,
  );

  // 4-source aggregation
  const course = makeCourseFixture();
  const conceptProgress: Record<string, ConceptProgressRecord> = {
    'cmt321:c-2pl': {
      key: 'cmt321:c-2pl',
      courseId: 'cmt321',
      conceptId: 'c-2pl',
      status: 'level_1', // low_mastery
      note: '',
      aiAskCount: 4, // ai_repeat_ask
      updatedAt: '2026-04-10T00:00:00.000Z',
    },
    'cmt321:c-aries': {
      key: 'cmt321:c-aries',
      courseId: 'cmt321',
      conceptId: 'c-aries',
      status: 'level_3',
      note: '',
      weaknessSignals: [
        {
          id: 'ws-1',
          source: 'ai_misconception',
          reason: '以为 Redo 跳过未提交事务',
          createdAt: '2026-04-10T00:00:00.000Z',
        },
      ],
      updatedAt: '2026-04-10T00:00:00.000Z',
    },
    'cmt321:c-mvcc': {
      key: 'cmt321:c-mvcc',
      courseId: 'cmt321',
      conceptId: 'c-mvcc',
      status: 'level_4',
      note: '',
      updatedAt: '2026-04-10T00:00:00.000Z',
    },
  };
  const wrongItems: WrongItemRecord[] = [
    {
      id: 'cmt321:exam-1:q1',
      courseId: 'cmt321',
      examId: 'exam-1',
      questionId: 'q1',
      conceptIds: ['c-2pl'],
      wrongCount: 2,
      lowConfidenceCount: 0,
      lastTriggeredAt: '2026-04-10T00:00:00.000Z',
      resolved: false,
    },
  ];
  const aiMemories: AiMemoryRecord[] = [
    {
      id: 'mem-mvcc-misc',
      courseId: 'cmt321',
      kind: 'misconception',
      title: 'MVCC 写偏斜误区',
      content: '快照隔离仍可能发生写偏斜',
      conceptIds: ['c-mvcc'],
      tags: ['MVCC'],
      pinned: false,
      enabled: true,
      useCount: 1,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  const agg = aggregateWeakConcepts(course, {
    conceptProgress,
    wrongItems,
    aiMemories,
    fsrsCards: [boostedOverdue, boostedUpcoming, normalOverdue],
  });
  assert.equal(agg.totalCount, 3);
  assert.equal(agg.entries[0].conceptId, 'c-2pl'); // highest severity (low_mastery + ai_repeat_ask + unresolved_wrong + boost)
  assert.deepEqual(
    agg.entries[0].reasons.sort(),
    ['ai_repeat_ask', 'low_mastery', 'unresolved_wrong'],
  );
  assert.equal(agg.countsByReason.ai_misconception, 2); // c-aries (signal) + c-mvcc (memory)
  assert.equal(agg.countsByReason.ai_repeat_ask, 1);
  assert.equal(agg.countsByReason.low_mastery, 1);
  assert.equal(agg.countsByReason.unresolved_wrong, 1);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. learning-analytics & Dexie v5 Snapshot Backward Compatibility
// ─────────────────────────────────────────────────────────────────────────────

test('5. learning-analytics: retrievability formula, zero-cold-start NaN safety, diagnostics pack & v5 snapshot merge', () => {
  const course = makeCourseFixture();
  const nowMs = new Date(2026, 3, 15, 14, 0, 0).getTime(); // local 2026-04-15 14:00

  // 5a. estimateCardRetrievability formula accuracy & unreviewed New card -> null
  const newCardJson = JSON.stringify({ reps: 0, stability: 0, state: 0 });
  assert.equal(estimateCardRetrievability(newCardJson, nowMs), null);

  // Elapsed t = 9 days, stability S = 10 days -> R = (1 + 9 / 90)^-1 = 1 / 1.1 = 0.90909...
  const reviewedCardJson = JSON.stringify({
    reps: 3,
    stability: 10,
    state: 2,
    last_review: new Date(nowMs - 9 * 86_400_000).toISOString(),
  });
  const rVal = estimateCardRetrievability(reviewedCardJson, nowMs);
  assert.ok(rVal !== null);
  assert.ok(Math.abs(rVal! - 1 / 1.1) < 1e-6);

  // 5b. Zero-cold-start test: empty logs/stats/attempts/threads -> valid forecast, stability, mastery, quadrant, estimated retention, ZERO NaN!
  const coldCards: StoredFsrsCard[] = [
    {
      id: 'cmt321:concept:c-2pl',
      courseId: 'cmt321',
      cardType: 'concept',
      refId: 'c-2pl',
      conceptId: 'c-2pl',
      moduleId: 'mod-cc',
      title: '2PL',
      frontHtml: '',
      backHtml: '',
      dueAt: nowMs - 3_600_000,
      reps: 3,
      lapses: 2,
      priorityBoost: 2,
      cardJson: reviewedCardJson,
      updatedAt: new Date(nowMs).toISOString(),
    },
    {
      id: 'cmt321:concept:c-mvcc',
      courseId: 'cmt321',
      cardType: 'concept',
      refId: 'c-mvcc',
      conceptId: 'c-mvcc',
      moduleId: 'mod-cc',
      title: 'MVCC',
      frontHtml: '',
      backHtml: '',
      dueAt: nowMs + 2 * 86_400_000,
      reps: 0,
      lapses: 0,
      cardJson: newCardJson,
      updatedAt: new Date(nowMs).toISOString(),
    },
  ];

  const coldSnap = buildAnalyticsSnapshot(course, {
    conceptProgress: {},
    fsrsCards: coldCards,
    fsrsReviewLogs: [],
    dailyStudyStats: [],
    examAttempts: [],
    wrongItems: [],
    aiThreads: [],
    aiMemories: [],
    nowMs,
  });
  assertNoNaNDeep(coldSnap);
  assert.equal(coldSnap.kpis.trueRetentionPct, null);
  assert.equal(coldSnap.kpis.retentionSource, 'estimated');
  assert.ok(coldSnap.kpis.avgRetrievabilityPct !== null && coldSnap.kpis.avgRetrievabilityPct > 90);
  assert.equal(coldSnap.heatmapDays.length, 365);
  assert.equal(coldSnap.forecast30d.length, 30);
  assert.equal(coldSnap.forecast30d[0].boostedDue, 1);
  assert.equal(coldSnap.forecast30d[2].regularDue, 1);
  assert.equal(coldSnap.stabilityHistogram.length, 6);
  assert.equal(coldSnap.stabilityHistogram[0].count, 1); // 新卡
  assert.equal(coldSnap.highLapseCards.length, 1);
  assert.equal(coldSnap.moduleMastery.length, 3);
  assert.equal(coldSnap.quadrantPoints.length, 4);

  // 5c. Rich populated analytics + diagnostics pack compactness (< 4000 chars) & exact numbers
  const todayKey = getLocalDateKey(nowMs);
  const yesterdayKey = getLocalDateKey(nowMs - 86_400_000);
  const reviewLogs: FsrsReviewLogRecord[] = [
    {
      id: 'log-1',
      courseId: 'cmt321',
      cardId: 'cmt321:concept:c-2pl',
      conceptId: 'c-2pl',
      rating: 'good',
      stateBefore: 2,
      stabilityAfter: 12,
      difficultyAfter: 5,
      elapsedDays: 5,
      scheduledDays: 12,
      durationMs: 4200,
      reviewedAt: nowMs - 3_600_000,
    },
    {
      id: 'log-2',
      courseId: 'cmt321',
      cardId: 'cmt321:concept:c-2pl',
      conceptId: 'c-2pl',
      rating: 'again',
      stateBefore: 2,
      stabilityAfter: 2,
      difficultyAfter: 7,
      elapsedDays: 3,
      scheduledDays: 1,
      durationMs: 6500,
      reviewedAt: nowMs - 86_400_000,
    },
  ];
  const dailyStats: DailyStudyStatRecord[] = [
    {
      key: `cmt321:${yesterdayKey}`,
      courseId: 'cmt321',
      date: yesterdayKey,
      fsrsReviewed: 4,
      fsrsPassed: 3,
      fsrsAgain: 1,
      examQuestions: 2,
      examCorrect: 1,
      aiTurns: 2,
      annotationsAdded: 1,
      conceptsAssessed: 1,
      activeDurationSec: 900,
      updatedAt: new Date(nowMs - 86_400_000).toISOString(),
    },
    {
      key: `cmt321:${todayKey}`,
      courseId: 'cmt321',
      date: todayKey,
      fsrsReviewed: 6,
      fsrsPassed: 5,
      fsrsAgain: 1,
      examQuestions: 2,
      examCorrect: 2,
      aiTurns: 3,
      annotationsAdded: 0,
      conceptsAssessed: 2,
      activeDurationSec: 1200,
      updatedAt: new Date(nowMs).toISOString(),
    },
  ];
  const attempts: ExamAttemptRecord[] = [
    {
      id: 'att-1',
      examId: 'exam-1',
      courseId: 'cmt321',
      mode: 'exam',
      startedAt: new Date(nowMs - 7_200_000).toISOString(),
      finishedAt: new Date(nowMs - 6_600_000).toISOString(),
      elapsedSec: 600,
      earnedMarks: 2,
      totalMarks: 5,
      responses: {
        q1: { questionId: 'q1', selectedKeys: ['A'], confidence: 'sure', submitted: true, isCorrect: true, earnedMarks: 2 },
        q2: { questionId: 'q2', selectedKeys: ['B'], confidence: 'guess', submitted: true, isCorrect: false, earnedMarks: 0 },
      },
    },
  ];
  const richSnap = buildAnalyticsSnapshot(course, {
    conceptProgress: {
      'cmt321:c-2pl': {
        key: 'cmt321:c-2pl',
        courseId: 'cmt321',
        conceptId: 'c-2pl',
        status: 'level_2',
        note: '',
        aiAskCount: 3,
        updatedAt: new Date(nowMs).toISOString(),
      },
      'cmt321:c-bplus': {
        key: 'cmt321:c-bplus',
        courseId: 'cmt321',
        conceptId: 'c-bplus',
        status: 'level_5',
        note: '',
        updatedAt: new Date(nowMs).toISOString(),
      },
    },
    fsrsCards: coldCards,
    fsrsReviewLogs: reviewLogs,
    dailyStudyStats: dailyStats,
    examAttempts: attempts,
    wrongItems: [
      {
        id: 'cmt321:exam-1:q2',
        courseId: 'cmt321',
        examId: 'exam-1',
        questionId: 'q2',
        conceptIds: ['c-aries'],
        wrongCount: 1,
        lowConfidenceCount: 1,
        lastTriggeredAt: new Date(nowMs).toISOString(),
        resolved: false,
      },
    ],
    aiThreads: [],
    aiMemories: [],
    nowMs,
  });
  assertNoNaNDeep(richSnap);
  assert.equal(richSnap.kpis.trueRetentionPct, 50);
  assert.equal(richSnap.kpis.retentionSource, 'actual');
  assert.equal(richSnap.kpis.currentStreakDays, 2);
  assert.equal(richSnap.kpis.activeMinutesLast7d, 35); // (900 + 1200) / 60
  assert.equal(richSnap.examTrend[0].scorePct, 40);
  assert.equal(richSnap.examTrend[0].guessRatioPct, 50);
  assert.equal(richSnap.bloomStats.find((b) => b.level === 'remember')?.accuracyPct, 100);
  assert.equal(richSnap.bloomStats.find((b) => b.level === 'analyze')?.accuracyPct, 0);
  assert.equal(richSnap.quadrantPoints.find((p) => p.conceptId === 'c-2pl')?.quadrant, 'stuck');
  assert.equal(richSnap.quadrantPoints.find((p) => p.conceptId === 'c-bplus')?.quadrant, 'solid');

  const pack = buildLearningDiagnosticsPack(course, richSnap, [], []);
  const packJson = JSON.stringify(pack);
  assert.ok(packJson.length < 4000, `Diagnostics pack too large: ${packJson.length} chars`);
  assert.equal(pack.kpis.trueRetentionPct, 50);
  assert.equal(pack.kpis.currentStreakDays, 2);

  const reportPrompt = buildDiagnosticsReportPrompt(pack, 'exam_sprint');
  assert.ok(reportPrompt.userPrompt.includes('"trueRetentionPct":50'));
  const mdOut = formatDiagnosticsPackMarkdown(pack, 'fsrs_tuning');
  assert.ok(mdOut.includes('记忆曲线与复习节奏调优报告'));

  // 5d. Older snapshot without analytics_logs imports cleanly without wiping local analytics!
  const currentWithAnalytics: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-04-15T00:00:00.000Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    fsrsReviewLogs: reviewLogs,
    dailyStudyStats: dailyStats,
    studyReports: [
      {
        id: 'rep-keep',
        courseId: 'cmt321',
        presetId: 'weekly_review',
        title: '保留报告',
        diagnosticsSnapshotJson: '{}',
        markdownContent: '# Report',
        createdAt: nowMs,
      },
    ],
  };
  const legacyImport: ProgressImportSnapshot = {
    schemaVersion: 1,
    conceptProgress: [],
    fsrsCards: [],
  };
  const { merged, appliedSections } = mergeProgressSnapshots(currentWithAnalytics, legacyImport);
  assert.equal(appliedSections.includes('analytics_logs'), false);
  assert.equal(merged.fsrsReviewLogs?.length, 2);
  assert.equal(merged.dailyStudyStats?.length, 2);
  assert.equal(merged.studyReports?.length, 1);

  // 5e. Normalizers preserve new ConceptProgressRecord & AiMessageRecord fields
  const normProg = normalizeConceptProgressRecord({
    key: 'cmt321:c-2pl',
    courseId: 'cmt321',
    conceptId: 'c-2pl',
    status: 'level_2',
    note: '',
    aiAskCount: 5,
    lastAiAskedAt: '2026-04-15T10:00:00.000Z',
    weaknessSignals: [
      {
        id: 'ws-1',
        source: 'ai_repeat_ask',
        reason: '追问 5 次',
        createdAt: '2026-04-15T10:00:00.000Z',
      },
    ],
    updatedAt: '2026-04-15T10:00:00.000Z',
  });
  assert.equal(normProg.aiAskCount, 5);
  assert.equal(normProg.weaknessSignals?.length, 1);

  const normMsg = normalizeAiMessageRecord({
    id: 'm-comp',
    role: 'assistant',
    kind: 'compaction_anchor',
    content: '已压缩',
    telemetry: {
      promptTokens: 2000,
      cachedInputTokens: 1500,
      cacheWriteTokens: 100,
      usageSource: 'actual',
      streamingTps: 42.5,
      e2eTps: 31.2,
    },
    createdAt: nowMs,
  });
  assert.equal(normMsg?.kind, 'compaction_anchor');
  assert.equal(normMsg?.telemetry?.cachedInputTokens, 1500);
  assert.equal(normMsg?.telemetry?.usageSource, 'actual');
  assert.equal(normMsg?.telemetry?.streamingTps, 42.5);
});
