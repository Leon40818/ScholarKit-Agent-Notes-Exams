import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCourseDir, slicePortableCourse } from '../packages/compiler/index';
import { compileModuleMarkdown } from '../packages/compiler/markdown';
import {
  mergeProgressSnapshots,
  normalizeConceptProgressRecord,
  type ConceptProgressRecord,
  type ProgressSnapshot,
} from '../src/engine/db';
import { createAnchoredThinkingExtractor, streamAiChat } from '../src/engine/ai-client';
import {
  buildDegradedCompactionPayload,
  runAiCompaction,
} from '../src/engine/ai-compaction';
import { buildAiRagContext } from '../src/engine/ai-rag';
import { BilingualSearchEngine } from '../src/engine/search';
import { computeBudgetBuckets } from '../src/lib/context-metrics';
import {
  DEFAULT_APPEARANCE_CONFIG,
  applyAppearanceToDocument,
} from '../src/lib/appearance';
import {
  compareOptionalTimestamps,
  formatShortRelativeDate,
  getDateGroupBucket,
  matchesDateRange,
} from '../src/lib/date-filter';
import { aggregateWeakConcepts } from '../src/lib/weakness-engine';
import { computeAnchorCompensationDelta } from '../src/hooks/useScrollAnchorPin';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SAMPLE_COURSE_DIR = path.resolve(__dirname, '../courses/database-systems');

function makeEmptySnapshot(): ProgressSnapshot {
  return {
    schemaVersion: 1,
    exportedAt: '2026-12-30T00:00:00.000Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    examDrafts: [],
    readingPositions: [],
    collections: [],
    aiMemories: [],
    userSettings: [],
    fsrsReviewLogs: [],
    dailyStudyStats: [],
    studyReports: [],
    aiThreads: [],
  };
}

test('W0-1 (BUG-06): Deleted annotations & weakness signals stay tombstoned across snapshot merges', () => {
  const localRec: ConceptProgressRecord = {
    key: 'c1:acid',
    courseId: 'c1',
    conceptId: 'acid',
    status: 'level_3',
    note: '',
    deletedAnnotationIds: ['ann-deleted'],
    deletedWeaknessSignalIds: ['ws-deleted'],
    updatedAt: '2026-12-30T02:00:00.000Z',
  };
  const incomingRec: ConceptProgressRecord = {
    key: 'c1:acid',
    courseId: 'c1',
    conceptId: 'acid',
    status: 'level_3',
    note: '',
    annotations: [
      { id: 'ann-deleted', answerExcerpt: 'Should NOT resurrect', createdAt: '2026-12-29T00:00:00.000Z' },
      { id: 'ann-keep', answerExcerpt: 'Should survive', createdAt: '2026-12-29T01:00:00.000Z' },
    ],
    weaknessSignals: [
      { id: 'ws-deleted', source: 'manual', reason: 'Old signal', createdAt: '2026-12-29T00:00:00.000Z' },
      { id: 'ws-keep', source: 'wrong_item', reason: 'Keep signal', createdAt: '2026-12-29T01:00:00.000Z' },
    ],
    updatedAt: '2026-12-29T10:00:00.000Z',
  };

  const current = { ...makeEmptySnapshot(), conceptProgress: [localRec] };
  const incoming = {
    ...makeEmptySnapshot(),
    includedSections: ['mastery_notes' as const, 'flags_collections' as const],
    conceptProgress: [incomingRec],
  };

  const { merged } = mergeProgressSnapshots(current, incoming);
  const out = merged.conceptProgress.find((r) => r.key === 'c1:acid');
  assert.ok(out);
  assert.deepEqual(
    (out.annotations ?? []).map((a) => a.id),
    ['ann-keep'],
    'Deleted annotation must not resurrect during merge',
  );
  assert.deepEqual(
    (out.weaknessSignals ?? []).map((s) => s.id),
    ['ws-keep'],
    'Deleted weakness signal must not resurrect during merge',
  );
  assert.ok(out.deletedAnnotationIds?.includes('ann-deleted'));
  assert.ok(out.deletedWeaknessSignalIds?.includes('ws-deleted'));

  // Normalization also filters records with tombstones directly
  const norm = normalizeConceptProgressRecord({
    ...incomingRec,
    deletedAnnotationIds: ['ann-deleted'],
  });
  assert.deepEqual((norm.annotations ?? []).map((a) => a.id), ['ann-keep']);
});

test('W0-2 (BUG-09 & BUG-25): Inline thinking disable preserves buffer, SSE handles split CRLF, HTTP 422 repairs stream_options', async () => {
  const extractor = createAnchoredThinkingExtractor();
  const r1 = extractor.push('<think>step 1 </thi');
  assert.equal(r1.reasoning, 'step 1 ');
  const r2 = extractor.disable();
  assert.equal(r2.reasoning, '</thi', 'disable() must flush buffered partial reasoning instead of dropping it');

  // Mock fetch returning HTTP 422 on first request (unsupported stream_options), then split-CRLF SSE stream
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1) {
      return new Response(
        JSON.stringify({ error: { message: 'Unknown parameter: stream_options.include_usage' } }),
        { status: 422, headers: { 'content-type': 'application/json' } },
      );
    }
    const enc = new TextEncoder();
    const parts = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\r',
      '\n\r',
      '\ndata: {"choices":[{"delta":{"content":"lo"}}]}\r\n\r\n',
      'data: [DONE]\r\n\r\n',
    ];
    let idx = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (idx < parts.length) {
          controller.enqueue(enc.encode(parts[idx++]));
        } else {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  }) as typeof fetch;

  try {
    const tokens: string[] = [];
    const res = await streamAiChat({
      profile: {
        id: 'test-p',
        name: 'Test',
        provider: 'openai-compatible',
        baseUrl: 'https://example.test/v1',
        apiKey: 'sk-test-key',
        apiKeys: [],
        model: 'gpt-4o-mini',
        models: [],
        temperatureEnabled: false,
        temperature: 0.3,
        maxTokens: 256,
        streamEnabled: true,
        thinkingMode: 'auto',
        thinkingBudget: null,
        reasoningEffort: '',
        timeoutSec: 15,
        retryCount: 0,
        fallbackProfileId: null,
        fallbackModel: null,
        customHeadersJson: '',
        extraBodyJson: '',
        systemAddon: '',
      },
      useCorsProxy: false,
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      onToken: (tok) => tokens.push(tok),
    });
    assert.equal(calls, 2, 'HTTP 422 stream_options error should auto-repair and retry once');
    assert.equal(res.content, 'Hello', 'Split CRLF SSE frames must emit all tokens without loss');
    assert.equal(tokens.join(''), 'Hello');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('W0-3 (BUG-12): Anti-spoiler does not trigger on conceptual "why/为什么", live practice draft visible, closing </learner_memory> preserved', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const searchEngine = new BilingualSearchEngine(course.searchDocs);
  const exam = course.exams[0];
  const question = exam.questions[0];

  // Unsubmitted draft + student asking conceptual "为什么" must NOT leak answer/solution
  const ragNoSpoiler = buildAiRagContext({
    course,
    searchEngine,
    userQuery: '为什么这里需要考虑事务隔离级别？',
    seed: { examId: exam.id, questionId: question.id },
    enableNoteRag: true,
    getExamDraft: () => ({
      id: `${course.meta.id}:${exam.id}`,
      courseId: course.meta.id,
      examId: exam.id,
      mode: 'practice',
      currentIndex: 0,
      elapsedSec: 12,
      hideTimer: false,
      scratchpadText: '',
      responses: {
        [question.id]: { questionId: question.id, selectedKeys: ['A'], submitted: false },
      },
      attemptId: 'att-live',
      startedAt: '2026-12-30T00:00:00.000Z',
      updatedAt: '2026-12-30T00:00:12.000Z',
    }),
    examAttempts: [],
    contextDepth: 'compact',
    enablePersonalMemory: true,
    memories: Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      courseId: course.meta.id,
      kind: 'misconception' as const,
      title: `Long memory title ${i}`,
      content: 'X'.repeat(240),
      conceptIds: question.conceptIds,
      tags: ['acid'],
      pinned: false,
      enabled: true,
      createdAt: 1000 + i,
      updatedAt: 1000 + i,
    })),
  });

  assert.ok(
    !ragNoSpoiler.turnContextBlock.includes('核心中文解析'),
    'Asking conceptual "为什么" before submitting must not spoil explanation',
  );
  if (ragNoSpoiler.turnContextBlock.includes('<learner_memory')) {
    assert.ok(
      ragNoSpoiler.turnContextBlock.includes('</learner_memory>'),
      'Truncated learner_memory block must keep closing </learner_memory> tag intact',
    );
  }

  // Submitted in live practice draft (without finished examAttempt yet) must surface user response
  const ragLiveSubmitted = buildAiRagContext({
    course,
    searchEngine,
    userQuery: '帮我分析一下我刚才的作答',
    seed: { examId: exam.id, questionId: question.id },
    enableNoteRag: false,
    getExamDraft: () => ({
      id: `${course.meta.id}:${exam.id}`,
      courseId: course.meta.id,
      examId: exam.id,
      mode: 'practice',
      currentIndex: 0,
      elapsedSec: 30,
      hideTimer: false,
      scratchpadText: '',
      responses: {
        [question.id]: {
          questionId: question.id,
          selectedKeys: ['B'],
          submitted: true,
          isCorrect: false,
        },
      },
      attemptId: 'att-live',
      startedAt: '2026-12-30T00:00:00.000Z',
      updatedAt: '2026-12-30T00:00:30.000Z',
    }),
    examAttempts: [],
  });
  assert.ok(
    ragLiveSubmitted.turnContextBlock.includes('所选: B'),
    'Live submitted practice draft response must be visible to AI tutor',
  );
});

test('W0-4 (BUG-13, BUG-14, BUG-24): Portable slice prunes dead searchDocs & splitRows match data-cloze-id 1:1', async () => {
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const mod0 = course.modules[0];
  const modSlice = slicePortableCourse(course, `module:${mod0.meta.id}`);

  assert.equal(modSlice.course.modules.length, 1);
  assert.ok(
    modSlice.course.searchDocs.every((d) => d.kind !== 'question'),
    'Single-module portable slice must not ship dead exam question searchDocs',
  );
  assert.ok(
    modSlice.course.searchDocs
      .filter((d) => d.kind === 'module')
      .every((d) => d.targetId === mod0.meta.id),
    'Single-module portable slice must not ship other modules in searchDocs',
  );

  // BUG-14 & BUG-24: compile concept with bare EN + :::zh and clozes on both sides
  const md = `---
id: test-mod
order: 1
title:
  en: Test Module
  zh: 测试章节
summary:
  en: Summary
  zh: 摘要
---

:::concept{#c-cloze titleEn="Two-Phase Locking" titleZh="两阶段锁" priority="core"}
Locks are acquired during {{growing phase|hint1}} and released in {{shrinking phase|hint2}}.

:::zh
锁在 {{增长阶段|提示1}} 获取并在 {{缩减阶段|提示2}} 释放。
:::
:::
`;
  const compiled = await compileModuleMarkdown(md, 'test-course', 'test-mod.md');
  const concept = compiled.blocks.find((b) => b.type === 'concept');
  assert.ok(concept && concept.type === 'concept');
  assert.ok(concept.splitRows && concept.splitRows.length === 1);

  const extractClozeIds = (html: string) =>
    Array.from(html.matchAll(/data-cloze-id="([^"]+)"/g)).map((m) => m[1]);

  assert.deepEqual(
    extractClozeIds(concept.splitRows[0].enHtml),
    extractClozeIds(concept.enHtml),
    'Split EN cloze IDs must match single-column enHtml 1:1',
  );
  assert.deepEqual(
    extractClozeIds(concept.splitRows[0].zhHtml),
    extractClozeIds(concept.zhHtml),
    'Split ZH cloze IDs must match single-column zhHtml 1:1',
  );
});

test('W0-5 (BUG-18, BUG-19, BUG-15): Budget bucket sum <= 100%, compaction cpId monotonic & abort propagates', async () => {
  const res = computeBudgetBuckets({
    used: 12000,
    budget: 10000,
    categories: [
      { key: 'a', label: 'A', tokens: 6000 },
      { key: 'b', label: 'B', tokens: 5000 },
      { key: 'c', label: 'C', tokens: 3000 },
    ],
  });
  const totalShare = res.buckets.reduce((s, b) => s + (b.sharePct ?? 0), 0);
  assert.ok(totalShare <= 100.001, `Bucket share sum should be calibrated <= 100%, got ${totalShare}`);

  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const priorAnchor = {
    checkpointId: 'cp-old',
    mode: 'local_degraded' as const,
    compactedTurnCount: 4,
    savedCharsEstimate: 500,
    initialGoal: 'Study transactions',
    phaseAnchors: [
      { cpId: 'cp-2', summary: 's2', conceptIds: [] },
      { cpId: 'cp-3', summary: 's3', conceptIds: [] },
      { cpId: 'cp-4', summary: 's4', conceptIds: [] },
      { cpId: 'cp-5', summary: 's5', conceptIds: [] },
    ],
    resolvedTakeaways: [],
    unresolvedBlockers: [],
    conceptPointers: [],
    rehydratedPromptText: 'rehydrated',
    createdAt: 1000,
  };

  const payload = buildDegradedCompactionPayload({
    course,
    messages: [
      { id: 'old-err', role: 'assistant', content: '', error: 'Old error before boundary', createdAt: 100 },
      { id: 'anchor', role: 'assistant', kind: 'compaction_anchor', content: '', compaction: priorAnchor, createdAt: 500 },
      { id: 'u1', role: 'user', content: 'Explain WAL', createdAt: 600 },
      { id: 'a1', role: 'assistant', content: 'WAL writes log before data pages.', createdAt: 700 },
    ],
  });

  assert.equal(
    payload.phaseAnchors[payload.phaseAnchors.length - 1].cpId,
    'cp-6',
    'cpId must increment monotonically past 4 checkpoints',
  );
  assert.ok(
    !payload.unresolvedBlockers.some((b) => b.includes('Old error')),
    'Compaction must not pull errors from before the previous boundary',
  );

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () =>
      runAiCompaction({
        course,
        messages: [{ id: 'u1', role: 'user', content: 'hi', createdAt: 1 }],
        profile: {
          id: 'p1',
          name: 'P',
          provider: 'openai-compatible',
          baseUrl: 'https://example.test/v1',
          apiKey: 'sk-test',
          apiKeys: [],
          model: 'gpt-4o-mini',
          models: [],
          temperatureEnabled: false,
          temperature: 0.2,
          maxTokens: 512,
          streamEnabled: false,
          thinkingMode: 'disabled',
          thinkingBudget: null,
          reasoningEffort: '',
          timeoutSec: 15,
          retryCount: 0,
          fallbackProfileId: null,
          fallbackModel: null,
          customHeadersJson: '',
          extraBodyJson: '',
          systemAddon: '',
        },
        useCorsProxy: false,
        signal: ac.signal,
      }),
    'Aborted compaction must reject instead of silently returning degraded payload',
  );
});

test('W0-6 (BUG-21, Anchor Pin & Date Filter/Sort): Dark custom seed syncs .dark, anchor delta exact, date range & latestSignalAt work', async () => {
  const attrs: Record<string, string> = {};
  let hasDarkClass = false;
  const mockDoc = {
    documentElement: {
      classList: {
        toggle(_cls: string, force?: boolean) {
          hasDarkClass = Boolean(force);
          return hasDarkClass;
        },
      },
      setAttribute(k: string, v: string) {
        attrs[k] = v;
      },
      style: {
        colorScheme: '',
        setProperty() {},
      },
    },
  } as unknown as Document;

  applyAppearanceToDocument(
    'light',
    {
      ...DEFAULT_APPEARANCE_CONFIG,
      customSeedsLight: { background: '#181C24' },
    },
    mockDoc,
  );
  assert.equal(hasDarkClass, true, 'Dark custom background seed in light mode must toggle .dark for Shiki/Mermaid contrast');
  assert.equal(mockDoc.documentElement.style.colorScheme, 'dark');

  // Anchor compensation delta math
  assert.equal(
    computeAnchorCompensationDelta({
      rectTop: 180,
      rectHeight: 120,
      withinRatio: 0.5,
      readingLineY: 120,
    }),
    120,
  );

  // Date filter presets & reversed custom bounds auto-swap
  const nowMs = new Date(2026, 11, 30, 15, 0, 0).getTime(); // 2026-12-30 15:00 local
  const todayTs = new Date(2026, 11, 30, 9, 20, 0).toISOString();
  const threeDaysAgoTs = new Date(2026, 11, 27, 10, 0, 0).toISOString();
  const fortyDaysAgoTs = new Date(2026, 10, 15, 10, 0, 0).toISOString();

  assert.equal(matchesDateRange(todayTs, { preset: 'today', fromDate: '', toDate: '' }, nowMs), true);
  assert.equal(matchesDateRange(threeDaysAgoTs, { preset: 'today', fromDate: '', toDate: '' }, nowMs), false);
  assert.equal(matchesDateRange(threeDaysAgoTs, { preset: '7d', fromDate: '', toDate: '' }, nowMs), true);
  assert.equal(matchesDateRange(fortyDaysAgoTs, { preset: '30d', fromDate: '', toDate: '' }, nowMs), false);
  assert.equal(
    matchesDateRange(
      threeDaysAgoTs,
      { preset: 'custom', fromDate: '2026-12-29', toDate: '2026-12-25' }, // reversed intentionally
      nowMs,
    ),
    true,
  );

  assert.ok(compareOptionalTimestamps(todayTs, threeDaysAgoTs, 'desc') < 0);
  assert.ok(compareOptionalTimestamps(undefined, todayTs, 'desc') > 0, 'Undated items sort after dated items');
  assert.equal(formatShortRelativeDate(todayTs, 'zh-CN', nowMs)?.short, '今天 09:20');
  assert.equal(getDateGroupBucket(threeDaysAgoTs, 'zh-CN', nowMs).key, '7d');

  // Weakness engine latestSignalAt aggregation
  const { course } = await compileCourseDir(SAMPLE_COURSE_DIR);
  const firstCid = Object.keys(course.concepts)[0];
  const agg = aggregateWeakConcepts(course, {
    conceptProgress: {
      [`${course.meta.id}:${firstCid}`]: {
        key: `${course.meta.id}:${firstCid}`,
        courseId: course.meta.id,
        conceptId: firstCid,
        status: 'level_1',
        note: '',
        lastAiAskedAt: todayTs,
        updatedAt: threeDaysAgoTs,
      },
    },
  });
  const entry = agg.entries.find((e) => e.conceptId === firstCid);
  assert.ok(entry);
  assert.equal(entry.latestSignalAt, todayTs);
});
