import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  CompiledConceptBlock,
  CompiledCourse,
  CompiledQuestion,
  MasteryStatus,
} from '../packages/schema/index';
import type { QuestionResponse, StoredFsrsCard } from '../src/engine/db';
import { normalizeExamAttemptRecord } from '../src/engine/db';
import { PROGRESS_SECTION_LABELS, parseAndValidateProgressSnapshot } from '../src/engine/sync';
import { ALL_BUILT_IN_AGENTS } from '../src/engine/ai-prompts';
import { mountExistingLocalFile, mountNewLocalFile } from '../src/engine/local-file-mount';
import { SHORTCUT_DEFINITIONS } from '../src/lib/shortcuts';
import {
  buildExamCoachPrompt,
  buildExamReportMarkdown,
  buildShareCardSvg,
  buildStandaloneExamReportHtml,
} from '../src/lib/exam-report-export';
import {
  buildAnalyticsSnapshot,
  buildDiagnosticsReportPrompt,
  buildLearningDiagnosticsPack,
  formatDiagnosticsPackMarkdown,
} from '../src/lib/learning-analytics';
import {
  SelfVsExamDumbbellChart,
  getVisibleModuleRows,
} from '../src/components/charts/OlapCharts';
import {
  createVaultKeySession,
  decryptWithVaultKey,
  encryptWithVaultKey,
  isEncryptedSecret,
} from '../src/lib/crypto-vault';
import {
  clearAllVaultSecretsOnly,
  createDefaultAiConfig,
  duplicateProfileSafely,
  enableAiVaultEncryption,
  extractSensitiveHeaderSecrets,
  getSanitizedAiConfigForUi,
  isAiVaultLocked,
  loadAiConfig,
  lockAiVaultInMemory,
  redactCustomHeadersForUi,
  saveAiConfigAsync,
  saveAiConfigWithSecretPatches,
  shouldPromptVaultOnboarding,
  unlockAiVault,
} from '../src/engine/ai-config';
import { resolveWebSearchMediaFlags, testWebSearchConnection } from '../src/engine/ai-search';
import { fetchProviderModels, probeModelContextMetadata } from '../src/engine/ai-client';
import { importanceScoreToTier } from '../packages/schema/index';
import { compileModuleMarkdown } from '../packages/compiler/markdown';
import {
  BUILT_IN_FILTER_PRESETS,
  DEFAULT_CONCEPT_FILTER,
  computeFacetCounts,
  evaluateConceptFilter,
  type ConceptFilterEnv,
} from '../src/lib/concept-filter';
import {
  HIDE_LOW_IMPORTANCE_TIERS,
  computePersonalWeaknessScore,
  formatImportanceEvidenceTooltip,
  getCourseConceptImportanceMap,
} from '../src/lib/concept-importance';
import {
  filterAndSortBubbleRankingItems,
  type BubbleRankedNodeItem,
} from '../src/components/study/SemanticBubbleGraph';
import { inferModelContextLimit } from '../src/lib/context-metrics';
import { checkChatProfileSupportsEmbeddingReuse } from '../src/engine/vector-store';
import {
  buildConceptCardFrontHtml,
  extractConceptRecallCues,
  mergeSeededConceptCardPreservingProgress,
} from '../src/lib/concept-cues';
import { sanitizeStudyHtml } from '../src/lib/html-sanitize';
import { DEFAULT_FSRS_DECK_SETTINGS } from '../src/lib/fsrs-session';
import {
  computeAdaptiveSignalProfile,
  deriveContestedOptionPair,
  inferBehavioralCertainty,
  normalizeQuestionTelemetry,
} from '../src/lib/exam-telemetry';
import {
  aggregateDiagnostics,
  compareAttempts,
  computeConceptLongitudinalHistory,
  computeTypeTimingDrilldown,
  extractQuestionFacts,
  filterQuestionFacts,
  resolveAttemptQuestions,
  type ModuleDiagnosticRow,
} from '../src/lib/exam-diagnostics';

function installMockStorage(protocol: 'https:' | 'file:' = 'https:') {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const makeStorage = (map: Map<string, string>): Storage => ({
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  });
  const localStorage = makeStorage(local);
  const sessionStorage = makeStorage(session);
  const win = {
    localStorage,
    sessionStorage,
    location: { protocol, origin: protocol === 'https:' ? 'https://example.test' : 'null' },
    isSecureContext: protocol === 'https:',
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).localStorage = localStorage;
  (globalThis as Record<string, unknown>).sessionStorage = sessionStorage;
  (globalThis as Record<string, unknown>).CustomEvent = class {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  return { local, session, win };
}

function makeCompiledConcept(
  id: string,
  moduleId: string,
  titleEn: string,
  titleZh: string,
  prereqs: string[] = [],
  enHtml?: string,
): CompiledConceptBlock {
  return {
    type: 'concept',
    id,
    moduleId,
    title: `${titleEn} · ${titleZh}`,
    titleEn,
    titleZh,
    priority: 'core',
    tags: [],
    prereqs,
    enHtml: enHtml ?? `<p>${titleEn} explanation</p>`,
    zhHtml: `<p>${titleZh} 说明</p>`,
    clozeItems: [],
  };
}

function makeCourseFixture(): CompiledCourse {
  const mkEntry = (id: string, moduleId: string, titleEn: string, titleZh: string, prereqs: string[] = []) => ({
    concept: makeCompiledConcept(id, moduleId, titleEn, titleZh, prereqs),
    moduleId,
    moduleTitle: { en: `Module ${moduleId}`, zh: `单元 ${moduleId}` },
    relatedComparisons: [],
    relatedExamples: [],
  });

  const q1: CompiledQuestion = {
    id: 'q1',
    examId: 'exam-1',
    courseId: 'c1',
    type: 'single_choice',
    marks: 2,
    estimatedSec: 60,
    cognitiveLevel: 'understanding',
    difficultyScore: 3,
    assessmentType: 'concept_definition',
    conceptIds: ['c_root', 'c_mid1'],
    stemHtml: '<p>Stem Q1</p>',
    stemPlain: 'Stem Q1',
    options: [
      { key: 'A', html: 'A', plainText: 'A', rationaleHtml: '' },
      { key: 'B', html: 'B', plainText: 'B', rationaleHtml: '' },
    ],
    answer: ['A'],
    explanationHtml: '<p>Exp Q1</p>',
    hints: [],
  };
  const q2: CompiledQuestion = {
    id: 'q2',
    examId: 'exam-1',
    courseId: 'c1',
    type: 'single_choice',
    marks: 2,
    estimatedSec: 60,
    cognitiveLevel: 'application',
    difficultyScore: 6,
    assessmentType: 'boundary_discrimination',
    conceptIds: ['c_mid1', 'c_mid2'],
    stemHtml: '<p>Stem Q2</p>',
    stemPlain: 'Stem Q2',
    options: [
      { key: 'A', html: 'A', plainText: 'A', rationaleHtml: '' },
      { key: 'B', html: 'B', plainText: 'B', rationaleHtml: '' },
    ],
    answer: ['B'],
    explanationHtml: '<p>Exp Q2</p>',
    hints: [],
  };
  const q3: CompiledQuestion = {
    id: 'q3',
    examId: 'exam-1',
    courseId: 'c1',
    type: 'composite',
    marks: 10,
    estimatedSec: 120,
    cognitiveLevel: 'analysis',
    difficultyScore: 9,
    assessmentType: 'diagnosis_and_fix',
    conceptIds: ['c_leaf1', 'c_leaf2'],
    stemHtml: '<p>Composite Q3</p>',
    stemPlain: 'Composite Q3',
    parts: [
      {
        id: 'p1',
        label: '(a)',
        marks: 4,
        kind: 'calculation',
        assessmentType: 'scenario_calculation',
        promptHtml: '<p>Part a</p>',
      },
      {
        id: 'p2',
        label: '(b)',
        marks: 6,
        kind: 'short_answer',
        // Intentionally unannotated: must inherit parent q3.assessmentType ('diagnosis_and_fix')
        promptHtml: '<p>Part b</p>',
      },
    ],
    explanationHtml: '<p>Exp Q3</p>',
    hints: [],
  };

  return {
    meta: {
      id: 'c1',
      code: 'CS101',
      title: { en: 'Test Course', zh: '测试课程' },
      description: { en: 'desc', zh: '说明' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules: [
      {
        meta: {
          id: 'm1',
          order: 1,
          week: 1,
          estimatedMinutes: 30,
          title: { en: 'Unit 1', zh: '第一单元' },
          summary: { en: '', zh: '' },
          objectives: [],
          prerequisites: [],
          sources: [],
        },
        courseId: 'c1',
        blocks: [],
        toc: [],
        conceptIds: ['c_root', 'c_mid1', 'c_mid2'],
      },
      {
        meta: {
          id: 'm2',
          order: 2,
          week: 2,
          estimatedMinutes: 30,
          title: { en: 'Unit 2', zh: '第二单元' },
          summary: { en: '', zh: '' },
          objectives: [],
          prerequisites: [],
          sources: [],
        },
        courseId: 'c1',
        blocks: [],
        toc: [],
        conceptIds: ['c_leaf1', 'c_leaf2'],
      },
    ],
    concepts: {
      // Intentional cycle between c_root <-> c_cycle to verify cycle-safe DAG BFS
      c_root: mkEntry('c_root', 'm1', 'Root Concept', '前置根因', ['c_cycle']),
      c_cycle: mkEntry('c_cycle', 'm1', 'Cycle Concept', '环依赖点', ['c_root']),
      c_mid1: mkEntry('c_mid1', 'm1', 'Mid Concept 1', '中游点1', ['c_root']),
      c_mid2: mkEntry('c_mid2', 'm1', 'Mid Concept 2', '中游点2', ['c_root']),
      c_leaf1: mkEntry('c_leaf1', 'm2', 'Leaf Concept 1', '下游点1', ['c_mid1']),
      c_leaf2: mkEntry('c_leaf2', 'm2', 'Leaf Concept 2', '下游点2', ['c_mid2']),
    },
    exams: [
      {
        id: 'exam-1',
        courseId: 'c1',
        title: 'Mock Exam 1',
        modeDefault: 'exam',
        timeLimitMinutes: 60,
        passingPercent: 60,
        questions: [q1, q2, q3],
      },
    ],
    flashcards: [],
    searchDocs: [],
    glossary: [],
  };
}

test('V22-1: sk_enc_v2 single-derivation vault, 7-slot Write-Only isolation, lock read-only gate & secret-only clear', async () => {
  installMockStorage('https:');

  // Single PBKDF2 key session encrypts/decrypts multiple slots cleanly
  const session = await createVaultKeySession('s3cr3t-pass');
  const ct1 = await encryptWithVaultKey('sk-primary-1234567890', session.key);
  const ct2 = await encryptWithVaultKey('sk-search-abcdefghij', session.key);
  assert.ok(isEncryptedSecret(ct1));
  assert.ok(ct1.startsWith('sk_enc_v2:'));
  assert.equal(await decryptWithVaultKey(ct1, session.key), 'sk-primary-1234567890');
  assert.equal(await decryptWithVaultKey(ct2, session.key), 'sk-search-abcdefghij');

  // Sensitive custom headers extraction & redaction
  const headersRaw = JSON.stringify({
    Authorization: 'Bearer super-secret-token-9999',
    'X-Api-Key': 'key-secret-8888',
    'X-Custom-Tenant': 'public-tenant',
  });
  const extracted = extractSensitiveHeaderSecrets(headersRaw);
  assert.ok(extracted.includes('super-secret-token-9999'));
  assert.ok(extracted.includes('key-secret-8888'));
  const redacted = redactCustomHeadersForUi(headersRaw);
  assert.equal(redacted.hasSensitive, true);
  assert.equal(JSON.parse(redacted.nonSensitiveJson)['X-Custom-Tenant'], 'public-tenant');
  const authEntry = redacted.entries.find((e) => e.key === 'Authorization');
  assert.ok(authEntry?.sensitive);
  assert.equal(authEntry?.value, undefined);
  assert.ok(!JSON.stringify(redacted).includes('super-secret-token-9999'));

  // Persist plaintext config -> verify sanitized UI DTO never leaks any of the 6 secret slots
  const def = createDefaultAiConfig();
  const baseCfg = {
    ...def,
    storageMode: 'local' as const,
    profiles: [
      {
        ...def.profiles[0],
        id: 'p1',
        name: 'Primary Test Channel',
        apiKey: 'sk-main-plain-secret-0001',
        apiKeys: [
          { id: 'k1', label: 'Primary', key: 'sk-main-plain-secret-0001', enabled: true },
          { id: 'k2', label: 'Backup', key: 'sk-pool-secret-0002', enabled: true },
        ],
        customHeadersJson: headersRaw,
      },
    ],
    activeProfileId: 'p1',
    embedding: { ...def.embedding, apiKey: 'sk-emb-secret-0003' },
    rerank: { ...def.rerank, apiKey: 'sk-rerank-secret-0007' },
    imageGen: { ...def.imageGen, apiKey: 'sk-img-secret-0004' },
    webSearch: { ...def.webSearch, apiKey: 'sk-web-secret-0005' },
  };
  await saveAiConfigAsync(baseCfg);
  const uiDto = getSanitizedAiConfigForUi();
  const uiStr = JSON.stringify(uiDto);
  assert.ok(!uiStr.includes('sk-main-plain-secret-0001'));
  assert.ok(!uiStr.includes('sk-pool-secret-0002'));
  assert.ok(!uiStr.includes('sk-emb-secret-0003'));
  assert.ok(!uiStr.includes('sk-rerank-secret-0007'));
  assert.ok(!uiStr.includes('sk-img-secret-0004'));
  assert.ok(!uiStr.includes('sk-web-secret-0005'));
  assert.ok(!uiStr.includes('super-secret-token-9999'));
  assert.equal(uiDto.profiles['p1'].primaryKey.status, 'persisted_locked');
  assert.equal(uiDto.rerankApiKey.status, 'persisted_locked');
  assert.equal(uiDto.config.rerank.apiKey, '');
  assert.equal(uiDto.profiles['p1'].customHeaders.hasSensitive, true);

  // Onboarding prompt checks (local with secret -> true; session -> false)
  const loaded = loadAiConfig();
  assert.equal(shouldPromptVaultOnboarding(def, loaded, true), true);
  assert.equal(
    shouldPromptVaultOnboarding(
      { ...loaded, storageMode: 'session' },
      { ...loaded, storageMode: 'local' },
      false,
    ),
    true,
  );
  assert.equal(
    shouldPromptVaultOnboarding(def, { ...loaded, storageMode: 'session' }, true),
    false,
  );

  // Enable vault encryption & lock it -> hard read-only gate must reject mutations & duplicates
  await enableAiVaultEncryption('my-vault-pass');
  lockAiVaultInMemory();
  assert.equal(isAiVaultLocked(), true);

  const lockedSave = await saveAiConfigWithSecretPatches(getSanitizedAiConfigForUi().config, {
    profiles: { p1: { primaryKey: { action: 'replace', value: 'sk-should-not-write' } } },
  });
  assert.equal(lockedSave.ok, false);
  if (!lockedSave.ok) assert.equal(lockedSave.error, 'vault_locked');

  const dupLocked = await duplicateProfileSafely('p1');
  assert.equal(dupLocked.ok, false);

  // Unlock with wrong password fails; right password restores all 7 slots cleanly
  const badUnlock = await unlockAiVault('wrong-pass');
  assert.equal(badUnlock.ok, false);
  const goodUnlock = await unlockAiVault('my-vault-pass');
  assert.equal(goodUnlock.ok, true);
  assert.equal(isAiVaultLocked(), false);
  const unlocked = loadAiConfig();
  assert.equal(unlocked.profiles[0].apiKey, 'sk-main-plain-secret-0001');
  assert.equal(unlocked.rerank.apiKey, 'sk-rerank-secret-0007');
  assert.equal(unlocked.webSearch.apiKey, 'sk-web-secret-0005');

  // Forgotten-password recovery clears ONLY the 7 secret slots, keeping profile names & public headers intact
  lockAiVaultInMemory();
  const cleared = clearAllVaultSecretsOnly();
  assert.equal(cleared.vaultEncrypted, false);
  assert.equal(cleared.profiles[0].apiKey, '');
  assert.equal(cleared.profiles[0].apiKeys.length, 0);
  assert.equal(cleared.embedding.apiKey, '');
  assert.equal(cleared.rerank.apiKey, '');
  assert.equal(cleared.imageGen.apiKey, '');
  assert.equal(cleared.webSearch.apiKey, '');
  assert.equal(cleared.profiles[0].name, 'Primary Test Channel');
  // Encrypted customHeadersJson cannot be decrypted without forgotten passphrase, so it is safely cleared
  assert.equal(cleared.profiles[0].customHeadersJson, '');
});

test('V22-2: On-demand web search routing & strict boolean payloads (zero redundant billing or HTTP 422)', async () => {
  // Plain text and bare nouns must NOT trigger image/video search in 'auto' mode
  assert.deepEqual(
    resolveWebSearchMediaFlags({
      rawUserPrompt: 'Explain ER diagram cardinality and YouTube recommendation architecture',
      includeImages: 'auto',
      includeVideos: 'auto',
    }),
    { wantImages: false, wantVideos: false },
  );

  // Explicit retrieval verb + media noun triggers only the requested channel
  assert.deepEqual(
    resolveWebSearchMediaFlags({
      rawUserPrompt: '帮我找张 B+ 树分裂示意图',
      includeImages: 'auto',
      includeVideos: 'auto',
    }),
    { wantImages: true, wantVideos: false },
  );
  assert.deepEqual(
    resolveWebSearchMediaFlags({
      rawUserPrompt: 'Find a tutorial video explaining MVCC snapshot isolation',
      includeImages: 'auto',
      includeVideos: 'auto',
    }),
    { wantImages: false, wantVideos: true },
  );

  // Negation short-circuits even when media nouns are present
  assert.deepEqual(
    resolveWebSearchMediaFlags({
      rawUserPrompt: '给我找一张 B+ 树结构图，不要图，纯文字就行',
      includeImages: 'auto',
      includeVideos: 'auto',
    }),
    { wantImages: false, wantVideos: false },
  );

  // Explicit 'always' and 'off' policies override auto detection
  assert.deepEqual(
    resolveWebSearchMediaFlags({
      rawUserPrompt: 'hello world',
      includeImages: 'always',
      includeVideos: 'off',
    }),
    { wantImages: true, wantVideos: false },
  );

  // testWebSearchConnection makes strictly 1 request with boolean include_images=false (never string 'auto')
  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  let capturedBody: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    fetchCalls++;
    capturedBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({ results: [{ title: 'ok', url: 'https://example.com', content: 'ok' }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
  try {
    const def = createDefaultAiConfig();
    const res = await testWebSearchConnection({
      ...def,
      webSearch: {
        ...def.webSearch,
        enabled: true,
        provider: 'tavily',
        apiKey: 'tvly-test-key',
        includeImages: 'auto',
        includeVideos: 'auto',
      },
    });
    assert.equal(res.ok, true);
    assert.equal(fetchCalls, 1);
    assert.equal(typeof capturedBody?.include_images, 'boolean');
    assert.equal(capturedBody?.include_images, false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('V22-3: Real context window priority, SiliconFlow embedding 400 fallback & reuse warning', async () => {
  // Priority: manual override > measured contextWindow > inferred
  const m1 = inferModelContextLimit('unknown-custom-model', undefined, 262_144);
  assert.equal(m1.source, 'measured');
  assert.equal(m1.limitTokens, 262_144);

  const m2 = inferModelContextLimit('gpt-4o', 64_000, 262_144);
  assert.equal(m2.source, 'manual');
  assert.equal(m2.limitTokens, 64_000);

  const m3 = inferModelContextLimit('gpt-4o', undefined, undefined);
  assert.equal(m3.source, 'inferred');
  assert.ok(m3.limitTokens >= 100_000);

  // SiliconFlow embedding query falls back from HTTP 400 on ?sub_type=embedding to /models regex filter
  const prevFetch = globalThis.fetch;
  const calledUrls: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    const u = String(url);
    calledUrls.push(u);
    if (u.includes('sub_type=embedding')) {
      return new Response('Bad Request', { status: 400 });
    }
    return new Response(
      JSON.stringify({
        data: [
          { id: 'BAAI/bge-m3', context_length: 8192 },
          { id: 'deepseek-ai/DeepSeek-V3', context_length: 131072 },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
  try {
    const def = createDefaultAiConfig();
    const res = await fetchProviderModels({
      profile: {
        ...def.profiles[0],
        provider: 'openai-compatible',
        baseUrl: 'https://api.siliconflow.com/v1',
        apiKey: 'sk-sf-test',
      },
      kind: 'embedding',
    });
    assert.equal(res.ok, true);
    assert.equal(calledUrls.length, 2);
    assert.equal(res.models.length, 1);
    assert.equal(res.models[0].id, 'BAAI/bge-m3');
    assert.equal(res.models[0].contextWindow, 8192);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // Unsupported chat provider embedding reuse check
  const warnAnthropic = checkChatProfileSupportsEmbeddingReuse({
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
  });
  assert.equal(warnAnthropic.supported, false);
  const okOpenAi = checkChatProfileSupportsEmbeddingReuse({
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
  });
  assert.equal(okOpenAi.supported, true);
});

test('V22-4: Concept card non-spoiler cues (pure string, KaTeX single-count, FSRS progress preservation)', () => {
  const html = `
    <p>ACID guarantees transactional integrity via secret definition answer.</p>
    <ul><li>Atomicity</li><li>Consistency</li><li>Isolation</li><li>Durability</li></ul>
    <span class="katex"><span class="katex-html"><span class="katex-mathml">x=1</span></span></span>
  `;
  const concept = makeCompiledConcept('acid', 'm1', 'ACID Properties', '事务特性', [], html);
  const cues = extractConceptRecallCues(concept);
  assert.equal(cues.bulletCount, 4);
  assert.equal(cues.formulaCount, 1); // single-counts outer .katex, ignores .katex-html / .katex-mathml

  const frontHtml = buildConceptCardFrontHtml(concept);
  assert.ok(frontHtml.includes('data-sk-recall-cues'));
  assert.ok(frontHtml.includes('4 条'));
  assert.ok(!frontHtml.includes('secret definition answer'));

  // Minimal body (<2 structures) must not fabricate misleading counts
  const smallConcept = makeCompiledConcept(
    'tiny',
    'm1',
    'Tiny Concept',
    '短概念',
    [],
    '<p>One short paragraph.</p><ul><li>Only one</li></ul>',
  );
  const smallCues = extractConceptRecallCues(smallConcept);
  assert.equal(smallCues.structureHints.length, 0);

  // Hot refresh updates frontHtml while strictly preserving user's FSRS schedule
  const existing: StoredFsrsCard = {
    id: 'concept:acid',
    courseId: 'c1',
    conceptId: 'acid',
    moduleId: 'm1',
    cardType: 'concept',
    title: 'ACID Properties',
    frontHtml: '<div>Old stale front</div>',
    backHtml: '<div>Old back</div>',
    cardJson: '{"due":"2099-01-01","stability":42}',
    dueAt: 999999999999,
    lapses: 2,
    reps: 7,
    priorityBoost: 2,
    boostReasons: ['Exam diagnostic'],
    consecutivePassCount: 1,
    updatedAt: 1000,
  };
  const merged = mergeSeededConceptCardPreservingProgress(existing, {
    ...existing,
    frontHtml,
    backHtml: '<div>New back</div>',
    reps: 0,
    lapses: 0,
    dueAt: 0,
  });
  assert.equal(merged.frontHtml, frontHtml);
  assert.equal(merged.reps, 7);
  assert.equal(merged.lapses, 2);
  assert.equal(merged.cardJson, existing.cardJson);
  assert.equal(merged.priorityBoost, 2);
  assert.equal(merged.consecutivePassCount, 1);
});

test('V22-5: High-SNR telemetry bounds, correctness-blind MECE certainty & 3-persona adaptive profiles', () => {
  const normalized = normalizeQuestionTelemetry({
    activeTimeSec: 48.6,
    idleTimeSec: 12,
    visitCount: 2,
    timeToFirstActionSec: 9,
    eliminatedCount: 2,
    eliminatedCorrectKey: true,
    eliminationSequence: ['A', 'C', 'A', 'D', 'E', 'F', 'G', 'H'],
    inputModality: 'mouse',
    zoneDwellMs: {
      stem: 12450,
      'opt:B': 14620,
      'opt:D': 12810,
      __proto__: 9999,
      'bad:key': 5000,
    },
    optionHoverAlternations: 5,
    contestedPair: ['B', 'D'],
  });
  assert.ok(normalized);
  assert.equal(normalized!.activeTimeSec, 49);
  assert.equal(normalized!.eliminationSequence!.length, 6);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized!.zoneDwellMs!, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized!.zoneDwellMs!, 'bad:key'), false);
  assert.deepEqual(deriveContestedOptionPair(normalized!.zoneDwellMs, 5), ['B', 'D']);
  // Typical question telemetry (4 signals, common fields) stays strictly compact <= 220B
  const typicalTelemetry = normalizeQuestionTelemetry({
    activeTimeSec: 42,
    timeToFirstActionSec: 8,
    eliminatedCount: 2,
    inputModality: 'mouse',
    zoneDwellMs: { stem: 12000, 'opt:A': 9000, 'opt:B': 11000 },
    optionHoverAlternations: 3,
    contestedPair: ['B', 'A'],
  });
  assert.ok(typicalTelemetry);
  assert.ok(
    JSON.stringify(typicalTelemetry).length <= 220,
    `Expected <= 220B typical telemetry, got ${JSON.stringify(typicalTelemetry).length}B`,
  );

  // Correctness-blind MECE certainty checks
  assert.equal(
    inferBehavioralCertainty({
      questionType: 'true_false',
      isObjective: true,
      answered: true,
      activeTimeSec: 3,
      budgetSec: 30,
      inputModality: 'keyboard',
    }),
    'decisive',
  );
  assert.equal(
    inferBehavioralCertainty({
      questionType: 'single_choice',
      isObjective: true,
      answered: true,
      activeTimeSec: 3,
      budgetSec: 60,
      inputModality: 'mouse',
    }),
    'rapid_guess',
  );
  assert.equal(
    inferBehavioralCertainty({
      questionType: 'short_answer',
      isObjective: false,
      answered: true,
      answerTextLength: 24,
      activeTimeSec: 4,
      budgetSec: 90,
    }),
    'decisive',
  );
  assert.equal(
    inferBehavioralCertainty({
      questionType: 'single_choice',
      isObjective: true,
      answered: true,
      activeTimeSec: 110,
      budgetSec: 60,
    }),
    'stalled',
  );
  assert.equal(
    inferBehavioralCertainty({
      questionType: 'single_choice',
      isObjective: true,
      answered: true,
      activeTimeSec: 50,
      budgetSec: 60,
      optionHoverAlternations: 4,
    }),
    'hesitant',
  );

  // 3-persona AdaptiveSignalProfile verification
  const touchZeroTag = computeAdaptiveSignalProfile({
    items: Array.from({ length: 10 }, () => ({
      isObjective: true,
      answered: true,
      hasExplicitConfidence: false,
      hasMouseDwell: false,
      usedElimination: false,
    })),
    masteryRatedCount: 0,
    masteryTotalCount: 6,
  });
  assert.equal(touchZeroTag.explicitConfidenceTier, 'degraded');
  assert.equal(touchZeroTag.mouseDwellTier, 'degraded');
  assert.equal(touchZeroTag.eliminationBlockEnabled, false);
  assert.equal(touchZeroTag.masteryRatingTier, 'degraded');

  const desktopFull = computeAdaptiveSignalProfile({
    items: Array.from({ length: 10 }, () => ({
      isObjective: true,
      answered: true,
      hasExplicitConfidence: true,
      hasMouseDwell: true,
      usedElimination: true,
    })),
    masteryRatedCount: 5,
    masteryTotalCount: 6,
  });
  assert.equal(desktopFull.explicitConfidenceTier, 'full');
  assert.equal(desktopFull.mouseDwellTier, 'full');
  assert.equal(desktopFull.eliminationBlockEnabled, true);
  assert.equal(desktopFull.masteryRatingTier, 'full');
});

test('V22-6: Single-source exam-diagnostics Kimball additivity, composite time conservation, anti-Fan-Trap & cycle-safe DAG root cause', () => {
  const course = makeCourseFixture();
  const questions = course.exams[0].questions;
  const responses: Record<string, QuestionResponse> = {
    q1: {
      questionId: 'q1',
      selectedKeys: ['B'],
      earnedMarks: 0,
      isCorrect: false,
      submitted: true,
      timeSpentSec: 50,
      telemetry: { activeTimeSec: 40, eliminatedCount: 1, eliminatedCorrectKey: true, eliminationSequence: ['A'] },
    },
    q2: {
      questionId: 'q2',
      selectedKeys: ['A'],
      earnedMarks: 0,
      isCorrect: false,
      submitted: true,
      timeSpentSec: 70,
      telemetry: { activeTimeSec: 60 },
    },
    q3: {
      questionId: 'q3',
      earnedMarks: 4,
      isCorrect: false,
      submitted: true,
      timeSpentSec: 120,
      partEarnedMarks: { p1: 4, p2: 0 },
      telemetry: { activeTimeSec: 100 },
    },
  };
  const getStatus = (_cid: string): MasteryStatus => 'unassessed';

  const { facts, adaptiveProfile } = extractQuestionFacts({
    attemptId: 'att-1',
    examId: 'exam-1',
    course,
    questions,
    responses,
    getConceptStatus: getStatus,
  });

  // 1) Composite Q3 proportional active time conservation & unannotated sub-part inheritance
  const q3Fact = facts.find((f) => f.questionId === 'q3')!;
  assert.equal(q3Fact.assessmentTypeSlices.length, 2);
  assert.equal(q3Fact.assessmentTypeSlices[0].type, 'scenario_calculation');
  assert.equal(q3Fact.assessmentTypeSlices[0].activeTimeSec, 40);
  assert.equal(q3Fact.assessmentTypeSlices[1].type, 'diagnosis_and_fix');
  assert.equal(q3Fact.assessmentTypeSlices[1].activeTimeSec, 60);
  const totalSliceSec = q3Fact.assessmentTypeSlices.reduce((s, sl) => s + sl.activeTimeSec, 0);
  assert.equal(totalSliceSec, q3Fact.activeTimeSec);

  const report = aggregateDiagnostics({
    examId: 'exam-1',
    currentAttemptId: 'att-1',
    title: 'Mock Exam 1',
    course,
    facts,
    adaptiveProfile,
    elapsedSec: 240,
    passingPercent: 60,
    getConceptStatus: getStatus,
    fsrsCards: [],
  });

  const sumTypeSec = report.assessmentTypes.reduce((s, t) => s + t.totalActiveSec, 0);
  assert.equal(sumTypeSec, report.totalActiveSec);
  assert.equal(sumTypeSec, 200);

  // 2) Anti-Fan-Trap: m1 has 2 distinct questions (4 total marks), NOT 4 inflated hits
  const m1Row = report.moduleRollup.find((m) => m.moduleId === 'm1')!;
  assert.equal(m1Row.questionCount, 2);
  assert.equal(m1Row.totalMarks, 4);

  // 3) Empty cross-matrix cells are strictly null (NEVER 0%)
  assert.equal(report.crossMatrices.unitByType.cells['m1']['diagnosis_and_fix'], null);
  assert.notEqual(report.crossMatrices.unitByType.cells['m2']['diagnosis_and_fix'], null);

  // 4) Cycle-safe DAG root-cause finds c_root unlocking >= 2 downstream missed concepts
  assert.ok(report.rootCauseCandidates.some((rc) => rc.conceptId === 'c_root'));
  assert.ok(report.rootCauseCandidates.find((rc) => rc.conceptId === 'c_root')!.downstreamMissedCount >= 2);

  // 5) Kimball slice additivity
  const slicedFacts = filterQuestionFacts(facts, { assessmentTypes: ['scenario_calculation'] });
  assert.equal(slicedFacts.length, 1);
  const slicedReport = aggregateDiagnostics({
    examId: 'exam-1',
    currentAttemptId: 'att-1',
    title: 'Mock Exam 1',
    course,
    facts: slicedFacts,
    adaptiveProfile,
    elapsedSec: 240,
    passingPercent: 60,
    getConceptStatus: getStatus,
    fsrsCards: [],
  });
  assert.equal(slicedReport.totalMarks, 10);
  assert.equal(slicedReport.earnedMarks, 4);
  assert.equal(slicedReport.scorePct, 40);

  // 6) TypeTimingDrilldown N < 6 guard -> typicalRange must be null; N >= 6 computes quartiles
  const smallDrill = computeTypeTimingDrilldown(facts, 'concept_definition');
  assert.equal(smallDrill.typicalRange, null);
  const sixFacts = Array.from({ length: 6 }, (_, i) => ({
    ...facts[0],
    questionId: `qx-${i}`,
    index: i,
    activeTimeSec: (i + 1) * 15,
    assessmentTypeSlices: [
      {
        type: 'concept_definition' as const,
        earnedMarks: 2,
        totalMarks: 2,
        activeTimeSec: (i + 1) * 15,
        missed: false,
      },
    ],
  }));
  const largeDrill = computeTypeTimingDrilldown(sixFacts, 'concept_definition');
  assert.ok(largeDrill.typicalRange !== null);
  assert.ok(largeDrill.typicalRange!.q3Sec >= largeDrill.typicalRange!.q1Sec);

  // 7) resolveAttemptQuestions, compareAttempts & computeConceptLongitudinalHistory
  const attemptA = normalizeExamAttemptRecord({
    id: 'att-a',
    examId: 'custom-drill',
    courseId: 'c1',
    title: 'Custom Drill A',
    isCustomDrill: true,
    passingPercent: 60,
    questionRefs: [
      { examId: 'exam-1', questionId: 'q1' },
      { examId: 'exam-1', questionId: 'q2' },
    ],
    mode: 'practice',
    startedAt: '2026-01-01T10:00:00Z',
    finishedAt: '2026-01-01T10:10:00Z',
    elapsedSec: 120,
    responses: {
      q1: { questionId: 'q1', earnedMarks: 0, isCorrect: false, submitted: true, timeSpentSec: 60 },
      q2: { questionId: 'q2', earnedMarks: 0, isCorrect: false, submitted: true, timeSpentSec: 60 },
    },
    earnedMarks: 0,
    totalMarks: 4,
  });
  const attemptB = normalizeExamAttemptRecord({
    ...attemptA,
    id: 'att-b',
    title: 'Custom Drill B',
    startedAt: '2026-01-03T10:00:00Z',
    finishedAt: '2026-01-03T10:08:00Z',
    responses: {
      q1: { questionId: 'q1', earnedMarks: 2, isCorrect: true, submitted: true, timeSpentSec: 40 },
      q2: { questionId: 'q2', earnedMarks: 0, isCorrect: false, submitted: true, timeSpentSec: 50 },
    },
    earnedMarks: 2,
    totalMarks: 4,
  });

  assert.equal(resolveAttemptQuestions(attemptA, course).length, 2);
  const cmp = compareAttempts({
    attemptA,
    attemptB,
    course,
    getConceptStatus: getStatus,
    fsrsCards: [],
  });
  assert.equal(cmp.scoreDeltaPct, 50);
  assert.deepEqual(cmp.newlyMasteredQuestionIds, ['q1']);
  assert.deepEqual(cmp.persistentMissedQuestionIds, ['q2']);

  const history = computeConceptLongitudinalHistory('c_mid1', [attemptA, attemptB], course);
  assert.equal(history.length, 2);
  assert.equal(history[0].scorePct, 0);
  assert.equal(history[1].scorePct, 50);
});

test('V22-7: Default alignment & architectural source guards (ExamReport deleted, zero pointermove)', () => {
  const def = createDefaultAiConfig();
  assert.equal(def.autoDistillEnabled, false);
  assert.equal(def.webSearch.includeImages, 'auto');
  assert.equal(def.webSearch.includeVideos, 'auto');
  assert.equal(def.examTelemetryEnabled, true);
  assert.equal(DEFAULT_FSRS_DECK_SETTINGS.buryRelatedClozeSiblings, true);

  const rootDir = path.resolve(process.cwd());
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src', 'components', 'exam', 'ExamReport.tsx')),
    false,
    'Legacy ExamReport.tsx must be physically deleted',
  );

  const qCardSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'exam', 'QuestionCard.tsx'),
    'utf8',
  );
  const workbenchSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'exam', 'ExamWorkbench.tsx'),
    'utf8',
  );
  const pointerMoveListenerRe = /addEventListener\s*\(\s*['"]pointermove['"]|onPointerMove\s*=/i;
  assert.equal(pointerMoveListenerRe.test(qCardSrc), false, 'QuestionCard must have zero pointermove listeners');
  assert.equal(pointerMoveListenerRe.test(workbenchSrc), false, 'ExamWorkbench must have zero pointermove listeners');
  assert.ok(qCardSrc.includes('data-telemetry-zone'));
});

test('V22-8: Hardening regressions (composite unit×type sum, locked storageMode guard, Local-File-Only import sanitization, zero fire-and-forget & jargon guards)', async () => {
  // 1. Unit x AssessmentType cross-matrix MUST accumulate ALL composite sub-parts sharing the same type
  const course = makeCourseFixture();
  const compositeSameTypeQ: CompiledQuestion = {
    id: 'q_comp_same',
    examId: 'exam-1',
    order: 1,
    type: 'composite',
    marks: 10,
    estimatedSec: 120,
    cognitiveLevel: 'application',
    assessmentType: 'scenario_calculation',
    difficultyScore: 6,
    stemHtml: '<p>Two-part calculation</p>',
    stemPlain: 'Two-part calculation',
    explanationHtml: '<p>Exp</p>',
    conceptIds: ['c_mid1'],
    parts: [
      { id: 'p1', label: '(a)', kind: 'calculation', marks: 4, assessmentType: 'scenario_calculation', promptHtml: '<p>A</p>' },
      { id: 'p2', label: '(b)', kind: 'calculation', marks: 6, assessmentType: 'scenario_calculation', promptHtml: '<p>B</p>' },
    ],
  };
  const compResponses: Record<string, QuestionResponse> = {
    q_comp_same: {
      questionId: 'q_comp_same',
      earnedMarks: 7,
      isCorrect: false,
      submitted: true,
      timeSpentSec: 100,
      partEarnedMarks: { p1: 4, p2: 3 },
      telemetry: { activeTimeSec: 100 },
    },
  };
  const { facts, adaptiveProfile } = extractQuestionFacts({
    examId: 'exam-1',
    course,
    questions: [compositeSameTypeQ],
    responses: compResponses,
    getConceptStatus: () => 'unassessed',
  });
  const rep = aggregateDiagnostics({
    examId: 'exam-1',
    title: 'Composite Unit×Type Test',
    course,
    facts,
    adaptiveProfile,
    elapsedSec: 100,
    passingPercent: 60,
    getConceptStatus: () => 'unassessed',
    fsrsCards: [],
  });
  const targetMid = course.concepts['c_mid1'].concept.moduleId;
  const cell = rep.crossMatrices.unitByType.cells[targetMid]?.['scenario_calculation'];
  assert.ok(cell, 'Unit×Type cell must exist');
  assert.equal(cell!.questionCount, 1, 'Distinct question count remains 1');
  assert.equal(cell!.totalMarks, 10, 'Both composite sub-parts total marks must sum to 10 (never drop part 2)');
  assert.equal(cell!.earnedMarks, 7, 'Both composite sub-parts earned marks must sum to 7');
  assert.equal(cell!.avgActiveSec, 100, 'Proportional active time across both sub-parts must sum to 100s');

  // 2. Locked vault MUST block storageMode downgrade from local -> session
  const storage = installMockStorage('https:');
  const base = createDefaultAiConfig();
  base.profiles[0].apiKey = 'sk-locked-guard-secret-5555';
  base.profiles[0].apiKeys = [{ id: 'k1', key: 'sk-locked-guard-secret-5555', label: 'Primary', enabled: true }];
  await enableAiVaultEncryption('guard-pass-2026', base);
  lockAiVaultInMemory();
  assert.equal(isAiVaultLocked(), true);
  const lockedSnap = getSanitizedAiConfigForUi();
  const attemptDowngrade = await saveAiConfigWithSecretPatches({
    ...lockedSnap.config,
    storageMode: 'session',
  });
  assert.equal(attemptDowngrade.ok, true);
  assert.equal(
    storage.local.has('scholarkit:ai-config:v1'),
    true,
    'Locked vault MUST stay in localStorage and never move to sessionStorage',
  );
  assert.equal(
    storage.session.has('scholarkit:ai-config:v1'),
    false,
    'sessionStorage must remain empty when locked vault downgrade is blocked',
  );
  clearAllVaultSecretsOnly();

  // 3. Progress JSON import boundary MUST sanitize malicious/oversized telemetry for Local-File-Only & Dexie
  const maliciousPayload = JSON.stringify({
    schemaVersion: 1,
    exportedAt: '2026-01-01T00:00:00Z',
    includedSections: ['wrong_exams'],
    examAttempts: [
      {
        id: 'att-evil',
        examId: 'exam-1',
        courseId: 'c1',
        mode: 'exam',
        startedAt: '2026-01-01T00:00:00Z',
        elapsedSec: 60,
        earnedMarks: 1,
        totalMarks: 2,
        responses: {
          q1: {
            questionId: 'q1',
            telemetry: {
              activeTimeSec: -999,
              visitCount: 50000,
              eliminationSequence: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
              zoneDwellMs: {
                __proto__: 9999,
                constructor: 9999,
                evil_zone: 5000,
                'opt:A': 4321,
              },
            },
          },
        },
      },
    ],
  });
  const parsed = parseAndValidateProgressSnapshot(maliciousPayload);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    const cleanTel = parsed.snapshot.examAttempts?.[0]?.responses?.q1?.telemetry;
    assert.ok(cleanTel);
    assert.equal(cleanTel!.activeTimeSec, 0);
    assert.equal(cleanTel!.visitCount, 999);
    assert.equal(cleanTel!.eliminationSequence?.length, 6);
    assert.deepEqual(Object.keys(cleanTel!.zoneDwellMs ?? {}), ['opt:A']);
    assert.equal(cleanTel!.zoneDwellMs?.['opt:A'], 4300);
  }

  // 4. Source regression guards: hover dwell preserved across snapshots, zero sync saveAiConfig in tutor/diagrams, no student Bloom/FSRS jargon in SvgCharts
  const rootDir = path.resolve(process.cwd());
  const workbenchSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'exam', 'ExamWorkbench.tsx'),
    'utf8',
  );
  assert.ok(
    workbenchSrc.includes('flushActiveZoneDwell(true, !finalize)'),
    'ExamWorkbench must keep active hover zone session alive during periodic draft snapshots',
  );

  const tutorCtrlSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'tutor', 'useAiTutorController.ts'),
    'utf8',
  );
  assert.equal(/\bsaveAiConfig\s*\(/.test(tutorCtrlSrc), false, 'useAiTutorController must not call fire-and-forget saveAiConfig()');
  assert.ok(tutorCtrlSrc.includes('if (isAiVaultLocked())'), 'useAiTutorController must intercept locked vault before missing-key error');

  const diagramSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'AiDiagramBlocks.tsx'),
    'utf8',
  );
  assert.equal(/\bsaveAiConfig\s*\(/.test(diagramSrc), false, 'AiDiagramBlocks must use saveAiConfigAsync()');

  const svgChartsSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'charts', 'SvgCharts.tsx'),
    'utf8',
  );
  assert.equal(svgChartsSrc.includes('Bloom 认知层级'), false, 'SvgCharts must not leak Bloom jargon to students');
  assert.equal(svgChartsSrc.includes('FSRS 到期负荷'), false, 'SvgCharts must not leak FSRS jargon to students');
  assert.equal(svgChartsSrc.includes('True Retention'), false, 'SvgCharts must not leak True Retention jargon to students');
});

test('V22-9: SelfVsExamDumbbellChart supports expanding >8 modules without silent truncation (C5)', () => {
  const makeModules = (count: number): ModuleDiagnosticRow[] =>
    Array.from({ length: count }, (_, idx) => ({
      moduleId: `m${idx + 1}`,
      week: idx + 1,
      titleZh: `第${idx + 1}章模块`,
      titleEn: `Module ${idx + 1}`,
      questionCount: 4,
      wrongCount: idx % 3,
      earnedMarks: 6,
      totalMarks: 10,
      scorePct: 60 + (idx % 5) * 8,
      gapScore: 40 - (idx % 5) * 8,
      avgActiveSec: 45 + idx * 5,
      masteryScore: 80,
      masteryRatedCount: 3,
      conceptCount: 4,
      conceptIds: [`c${idx + 1}`],
    }));

  // 1. Pure row-slicing logic across boundary counts (0, 8, 9, 13)
  const mods13 = makeModules(13);
  const collapsed13 = getVisibleModuleRows(mods13, false, 8);
  assert.equal(collapsed13.rows.length, 8);
  assert.equal(collapsed13.hasHidden, true);
  assert.equal(collapsed13.hiddenCount, 5);

  const expanded13 = getVisibleModuleRows(mods13, true, 8);
  assert.equal(expanded13.rows.length, 13);
  assert.equal(expanded13.hasHidden, true);
  assert.equal(expanded13.hiddenCount, 0);
  assert.equal(expanded13.rows[12].moduleId, 'm13');

  const mods9 = makeModules(9);
  assert.equal(getVisibleModuleRows(mods9, false, 8).hasHidden, true);
  assert.equal(getVisibleModuleRows(mods9, true, 8).rows.length, 9);

  const mods8 = makeModules(8);
  const collapsed8 = getVisibleModuleRows(mods8, false, 8);
  assert.equal(collapsed8.rows.length, 8);
  assert.equal(collapsed8.hasHidden, false);
  assert.equal(collapsed8.hiddenCount, 0);

  const empty = getVisibleModuleRows([], false, 8);
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.hasHidden, false);

  // 1b. Cross-filter selection of a hidden module (e.g. m11) keeps it visible even while collapsed
  const pinnedCollapsed = getVisibleModuleRows(mods13, false, 8, (m) => m.moduleId === 'm11');
  assert.equal(pinnedCollapsed.rows.length, 9);
  assert.equal(pinnedCollapsed.hasHidden, true);
  assert.equal(pinnedCollapsed.hiddenCount, 4);
  assert.ok(pinnedCollapsed.rows.some((r) => r.moduleId === 'm11'));

  // 2. Real SSR rendering via React in ZH and EN locales (collapsed, expanded, pinned, degraded)
  const profile = computeAdaptiveSignalProfile({
    items: Array.from({ length: 10 }, () => ({
      isObjective: true,
      answered: true,
      hasExplicitConfidence: true,
      hasMouseDwell: true,
      usedElimination: false,
    })),
    masteryRatedCount: 10,
    masteryTotalCount: 13,
  });

  const degradedProfile = computeAdaptiveSignalProfile({
    items: Array.from({ length: 10 }, () => ({
      isObjective: true,
      answered: true,
      hasExplicitConfidence: false,
      hasMouseDwell: false,
      usedElimination: false,
    })),
    masteryRatedCount: 0,
    masteryTotalCount: 13,
  });

  const storage = installMockStorage('https:');
  storage.local.set('scholarkit:locale:v1', 'zh-CN');
  const html13Zh = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
    }),
  );
  assert.ok(html13Zh.includes('data-testid="self-vs-exam-toggle-all"'), 'Must render explicit expand toggle when modules > 8');
  assert.ok(html13Zh.includes('aria-expanded="false"'), 'Toggle must start collapsed with aria-expanded=false');
  assert.ok(html13Zh.includes('展开全部 (13)'), 'ZH toggle must display total module count (13)');
  assert.equal(html13Zh.includes('self-vs-exam-row-m13'), false, 'Collapsed view must hide m13 until expanded');

  const html13ZhExpanded = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
      defaultShowAll: true,
    }),
  );
  assert.ok(html13ZhExpanded.includes('aria-expanded="true"'), 'Expanded toggle must set aria-expanded=true');
  assert.ok(html13ZhExpanded.includes('收起'), 'ZH expanded toggle must display 收起');
  assert.ok(html13ZhExpanded.includes('self-vs-exam-row-m13'), 'Expanded view must render 13th module row');

  const html13Pinned = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: profile,
      selectedModuleIds: ['m11'],
      onSelectModule: () => {},
    }),
  );
  assert.ok(html13Pinned.includes('self-vs-exam-row-m11'), 'Cross-filtered hidden module m11 must remain visible');
  assert.ok(html13Pinned.includes('self-vs-exam-toggle-all'), 'Toggle remains available while other modules are hidden');

  const html13Degraded = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: degradedProfile,
      selectedModuleIds: [],
      onSelectModule: () => {},
    }),
  );
  assert.ok(html13Degraded.includes('self-vs-exam-toggle-all'), 'Degraded mode must still expose expand toggle');

  storage.local.set('scholarkit:locale:v1', 'en');
  const html13En = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
    }),
  );
  assert.ok(html13En.includes('Show all (13)'), 'EN toggle must display Show all (13)');

  const html13EnExpanded = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods13,
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
      defaultShowAll: true,
    }),
  );
  assert.ok(html13EnExpanded.includes('Collapse'), 'EN expanded toggle must display Collapse');
  assert.ok(html13EnExpanded.includes('self-vs-exam-row-m13'), 'EN expanded view must render all 13 modules');

  const html8 = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: mods8,
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
    }),
  );
  assert.equal(html8.includes('self-vs-exam-toggle-all'), false, 'Toggle must not render when modules <= 8');

  const htmlEmpty = renderToStaticMarkup(
    React.createElement(SelfVsExamDumbbellChart, {
      modules: [],
      adaptiveProfile: profile,
      selectedModuleIds: [],
      onSelectModule: () => {},
    }),
  );
  assert.ok(htmlEmpty.includes('No module comparison data yet.'));

  // 3. Source guard: SelfVsExamDumbbellChart must never silently slice without showAll toggle & Collapse branch
  const rootDir = path.resolve(process.cwd());
  const olapSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'charts', 'OlapCharts.tsx'),
    'utf8',
  );
  const startIdx = olapSrc.indexOf('export function SelfVsExamDumbbellChart');
  const endIdx = olapSrc.indexOf('export function PacingPulseChart');
  assert.ok(startIdx > 0 && endIdx > startIdx);
  const dumbbellBody = olapSrc.slice(startIdx, endIdx);
  assert.equal(/const\s+rows\s*=\s*modules\.slice\(0,\s*8\)/.test(dumbbellBody), false);
  assert.ok(dumbbellBody.includes('setShowAll'));
  assert.ok(dumbbellBody.includes("'Collapse'") && dumbbellBody.includes("'收起'"));
});

test('V22-10: Static & runtime rendered-copy hygiene guard (C6 zero engineering/algorithm jargon leaks in student UI)', async () => {
  const rootDir = path.resolve(process.cwd());
  const componentsDir = path.join(rootDir, 'src', 'components');

  const walkTsFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsFiles(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  /**
   * Stateful comment stripper preserving newlines, string literals, and multi-line template
   * literals (never strips `https://...` or interior `// ...` lines inside template literals,
   * and resets single/double quotes at newline so JSX apostrophes like `Don't` cannot bleed).
   */
  const stripCommentsAndImports = (src: string): string => {
    let out = '';
    let state: 'code' | 'sq' | 'dq' | 'bt' | 'regex' | 'line' | 'block' | 'jsx_block' = 'code';
    let regexInClass = false;
    let lastNonSpace = '';
    const n = src.length;
    for (let i = 0; i < n; i++) {
      const ch = src[i];
      const next = i + 1 < n ? src[i + 1] : '';
      const next2 = i + 2 < n ? src[i + 2] : '';

      if (state === 'code') {
        if (ch === '{' && next === '/' && next2 === '*') {
          state = 'jsx_block';
          i += 2;
          continue;
        }
        if (ch === '/' && next === '*') {
          state = 'block';
          i += 1;
          continue;
        }
        if (ch === '/' && next === '/' && (i === 0 || /\s|[;{(,[]/.test(src[i - 1]))) {
          state = 'line';
          i += 1;
          continue;
        }
        if (ch === '/' && next !== '/' && next !== '*' && /[\(=,:\[!&|?;{}]/.test(lastNonSpace)) {
          state = 'regex';
          regexInClass = false;
          out += ch;
          continue;
        }
        if (ch === "'") state = 'sq';
        else if (ch === '"') state = 'dq';
        else if (ch === '`') state = 'bt';
        if (!/\s/.test(ch)) lastNonSpace = ch;
        out += ch;
      } else if (state === 'regex') {
        if (ch === '\\' && i + 1 < n) {
          out += ch + next;
          i += 1;
          continue;
        }
        out += ch;
        if (ch === '[') regexInClass = true;
        else if (ch === ']') regexInClass = false;
        else if ((ch === '/' && !regexInClass) || ch === '\n') {
          state = 'code';
          lastNonSpace = '/';
        }
      } else if (state === 'line') {
        if (ch === '\n') {
          state = 'code';
          out += '\n';
        }
      } else if (state === 'block') {
        if (ch === '*' && next === '/') {
          state = 'code';
          i += 1;
        } else if (ch === '\n') {
          out += '\n';
        }
      } else if (state === 'jsx_block') {
        if (ch === '*' && next === '/' && next2 === '}') {
          state = 'code';
          i += 2;
        } else if (ch === '\n') {
          out += '\n';
        }
      } else if (state === 'sq' || state === 'dq') {
        const q = state === 'sq' ? "'" : '"';
        if (ch === '\\' && i + 1 < n) {
          out += ch + next;
          i += 1;
          continue;
        }
        out += ch;
        if (ch === q || ch === '\n') {
          state = 'code';
          lastNonSpace = q;
        }
      } else if (state === 'bt') {
        if (ch === '\\' && i + 1 < n) {
          out += ch + next;
          i += 1;
          continue;
        }
        out += ch;
        if (ch === '`') {
          state = 'code';
          lastNonSpace = '`';
        }
      }
    }

    return out
      .split(/\r?\n/)
      .map((line) => {
        if (/^\s*import\s/.test(line) || /^\s*from\s+['"]/.test(line)) return '';
        return line
          .replace(/\bdata-testid=["'][^"']*["']/g, '')
          .replace(/\bdata-testid=\{`[^`]*`\}/g, '');
      })
      .join('\n');
  };

  // Self-check the stripper so it cannot silently mask leaks (including multi-line template literals & regex backticks)
  const probe = stripCommentsAndImports(
    "import { WriteOnlySecretInput } from '@/components/ui/write-only-secret-input';\nif (/^\\s*```/.test(line)) {}\n<p>Don't worry</p>\n// BYOK comment\n{/* IndexedDB comment */}\nconst s = 'https://example.com BYOK leak'; // FSRS trailing comment\nconst tpl = `line1\n  // GMAT inside template literal\nline3`;",
  );
  assert.equal(/\bwrite-only\b/i.test(probe), false, 'Import path should be ignored');
  assert.equal(/\bIndexedDB\b/i.test(probe), false, 'JSX block comment after regex with backticks should be ignored');
  assert.equal(/\bFSRS\b/.test(probe), false, 'Trailing comment after string should be ignored');
  assert.equal(/\bBYOK\b/.test(probe), true, 'BYOK inside string after https:// must still be caught');
  assert.equal(/\bGMAT\b/.test(probe), true, 'GMAT inside multi-line template literal after // must still be caught');

  const targetFiles = [
    ...walkTsFiles(componentsDir),
    path.join(rootDir, 'src', 'lib', 'i18n.ts'),
  ];

  // Ensure the guard genuinely scans all key student-facing UI files
  const relSet = new Set(targetFiles.map((f) => path.relative(rootDir, f).replace(/\\/g, '/')));
  const mustInclude = [
    'src/components/retention/AnalyticsDashboard.tsx',
    'src/components/shell/ExportCenterDialog.tsx',
    'src/components/ui/write-only-secret-input.tsx',
    'src/components/retention/FlashcardSession.tsx',
    'src/components/retention/CollectionsView.tsx',
    'src/components/retention/ErrorNotebook.tsx',
    'src/components/retention/MasteryDashboard.tsx',
    'src/components/exam/QuestionCard.tsx',
    'src/components/ai/AiMemoryDrawer.tsx',
    'src/components/ai/AiSettingsDialog.tsx',
    'src/components/ai/SelectionAskBar.tsx',
    'src/components/ai/tutor/AiComposer.tsx',
    'src/components/ai/tutor/AiMessageCard.tsx',
    'src/components/ai/tutor/useAiTutorController.ts',
    'src/components/study/ConceptFilterBar.tsx',
    'src/components/study/KnowledgeCard.tsx',
    'src/lib/i18n.ts',
  ];
  for (const rel of mustInclude) {
    assert.ok(relSet.has(rel), `Hygiene guard must cover ${rel}`);
  }

  const forbiddenPatterns: ReadonlyArray<{ label: string; re: RegExp }> = [
    { label: 'BYOK', re: /\bBYOK\b/i },
    { label: 'IndexedDB', re: /\bIndexedDB\b/i },
    { label: 'File System Access API', re: /File System Access(?:\s+API)?/i },
    { label: 'write-only', re: /\bwrite-only\b/i },
    { label: 'GMAT', re: /\bGMAT\b/i },
    { label: 'GRE', re: /\bGRE\b/ },
    { label: 'OLAP', re: /\bOLAP\b/i },
    { label: 'PBKDF2', re: /\bPBKDF2\b/i },
    { label: 'sk_enc_v2', re: /\bsk_enc_v2\b/i },
    { label: 'FSRS', re: /\bFSRS\b/ },
    { label: 'ts-fsrs', re: /\bts-fsrs\b/i },
    { label: 'true retention', re: /\btrue\s+retention\b/i },
  ];

  const violations: string[] = [];
  const checkText = (source: string, text: string) => {
    for (const { label, re } of forbiddenPatterns) {
      if (re.test(text)) {
        violations.push(`${source} [${label}] ${text.replace(/\s+/g, ' ').trim().slice(0, 140)}`);
      }
    }
  };

  for (const filePath of targetFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const cleaned = stripCommentsAndImports(raw);
    const lines = cleaned.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      for (const { label, re } of forbiddenPatterns) {
        if (re.test(line)) {
          violations.push(`${rel}:${idx + 1} [${label}] ${line.trim().slice(0, 140)}`);
        }
      }
      // Prevent any component from calling formatUxTerm('fsrs'|'indexeddb', non-'standard')
      for (const m of line.matchAll(
        /formatUxTerm\s*\(\s*['"](?:fsrs|indexeddb)['"]\s*,\s*([^,)]+)/g,
      )) {
        const modeArg = m[1].trim();
        if (modeArg !== "'standard'" && modeArg !== '"standard"') {
          violations.push(
            `${rel}:${idx + 1} [ux-mode dynamic leak] ${line.trim().slice(0, 140)}`,
          );
        }
      }
    }
  }

  // Runtime student-facing copy checks for data/export modules rendered directly by components
  for (const [key, label] of Object.entries(PROGRESS_SECTION_LABELS)) {
    checkText(`src/engine/sync.ts#PROGRESS_SECTION_LABELS.${key}`, label);
  }
  for (const def of SHORTCUT_DEFINITIONS) {
    checkText(`src/lib/shortcuts.ts#${def.id}.label`, def.label);
    checkText(`src/lib/shortcuts.ts#${def.id}.description`, def.description);
  }
  for (const agent of ALL_BUILT_IN_AGENTS) {
    checkText(`src/engine/ai-prompts.ts#${agent.id}.label`, agent.label);
    checkText(`src/engine/ai-prompts.ts#${agent.id}.shortLabel`, agent.shortLabel);
    checkText(`src/engine/ai-prompts.ts#${agent.id}.description`, agent.description);
    checkText(`src/engine/ai-prompts.ts#${agent.id}.systemInstruction`, agent.systemInstruction);
    if (agent.starterPrompt) {
      checkText(`src/engine/ai-prompts.ts#${agent.id}.starterPrompt`, agent.starterPrompt);
    }
  }

  // Local-file-mount unsupported-browser user error strings
  installMockStorage('https:');
  const mountOpenRes = await mountExistingLocalFile();
  checkText('src/engine/local-file-mount.ts#mountExistingLocalFile', mountOpenRes.message);
  const mountNewRes = await mountNewLocalFile();
  checkText('src/engine/local-file-mount.ts#mountNewLocalFile', mountNewRes.message);

  // Exam report share SVG, HTML, Markdown & AI coach prompt outputs (ZH & EN)
  const course = makeCourseFixture();
  const { facts, adaptiveProfile } = extractQuestionFacts({
    attemptId: 'att-hygiene',
    examId: 'exam-1',
    course,
    questions: course.exams[0].questions,
    responses: {
      q1: { questionId: 'q1', selectedKeys: ['A'], earnedMarks: 2, isCorrect: true, submitted: true, timeSpentSec: 30 },
    },
    getConceptStatus: () => 'unassessed',
  });
  const report = aggregateDiagnostics({
    examId: 'exam-1',
    currentAttemptId: 'att-hygiene',
    title: 'Mock Exam 1',
    course,
    facts,
    adaptiveProfile,
    elapsedSec: 30,
    passingPercent: 60,
    getConceptStatus: () => 'unassessed',
    fsrsCards: [],
  });
  for (const loc of ['zh-CN', 'en'] as const) {
    const svgOut = buildShareCardSvg(report, {
      layout: 'scroll',
      skin: 'paper',
      redactSensitive: false,
      locale: loc,
      courseCode: 'CS101',
    }).svg;
    checkText(`src/lib/exam-report-export.ts#buildShareCardSvg(${loc})`, svgOut);
    checkText(
      `src/lib/exam-report-export.ts#buildExamReportMarkdown(${loc})`,
      buildExamReportMarkdown(report, { redactSensitive: false, locale: loc, courseCode: 'CS101' }),
    );
    checkText(
      `src/lib/exam-report-export.ts#buildStandaloneExamReportHtml(${loc})`,
      buildStandaloneExamReportHtml(report, {
        layout: 'card_4_5',
        skin: 'paper',
        redactSensitive: false,
        locale: loc,
        courseCode: 'CS101',
      }),
    );
    checkText(
      `src/lib/exam-report-export.ts#buildExamCoachPrompt(${loc})`,
      buildExamCoachPrompt(report, course, { locale: loc, dueFsrsCount: 5, daysUntilExam: 7 }),
    );
  }

  // Learning analytics AI report presets (titles, prompts & markdown pack)
  const snap = buildAnalyticsSnapshot(course, {
    conceptProgress: [],
    fsrsCards: [],
    fsrsReviewLogs: [],
    dailyStudyStats: [],
    examAttempts: [],
    wrongItems: [],
    aiThreads: [],
    aiMemories: [],
  });
  const pack = buildLearningDiagnosticsPack(course, snap, [], []);
  for (const presetId of ['exam_sprint', 'weekly_review', 'fsrs_tuning'] as const) {
    const p = buildDiagnosticsReportPrompt(pack, presetId);
    checkText(`src/lib/learning-analytics.ts#${presetId}.title`, p.title);
    checkText(`src/lib/learning-analytics.ts#${presetId}.systemPrompt`, p.systemPrompt);
    // Strip JSON snapshot block before checking human-readable prompt text (JSON field keys like fsrsLapses are internal schema keys)
    const userProse = p.userPrompt.replace(/```json[\s\S]*?```/g, '');
    checkText(`src/lib/learning-analytics.ts#${presetId}.userPrompt`, userProse);
    const mdProse = formatDiagnosticsPackMarkdown(pack, presetId).replace(/```json[\s\S]*?```/g, '');
    checkText(`src/lib/learning-analytics.ts#${presetId}.markdown`, mdProse);
  }

  assert.deepEqual(
    violations,
    [],
    `Found student-facing engineering/algorithm jargon leaks:\n${violations.join('\n')}`,
  );
});

test('V22-11: Transparent 0–100 Quantified Concept Importance Engine (4-dim breakdown, 0-exam normalization, cross-paper recurrence, explicit override & compiler parsing)', async () => {
  // 1. Tier boundary mapping S/A/B/C/D
  assert.equal(importanceScoreToTier(100), 'S');
  assert.equal(importanceScoreToTier(85), 'S');
  assert.equal(importanceScoreToTier(84), 'A');
  assert.equal(importanceScoreToTier(70), 'A');
  assert.equal(importanceScoreToTier(69), 'B');
  assert.equal(importanceScoreToTier(55), 'B');
  assert.equal(importanceScoreToTier(54), 'C');
  assert.equal(importanceScoreToTier(40), 'C');
  assert.equal(importanceScoreToTier(39), 'D');
  assert.equal(importanceScoreToTier(0), 'D');

  // 2. Multi-paper exam fixture verifying 4-dim breakdown, cross-paper recurrence, explicit importance & zero personal leakage
  const baseCourse = makeCourseFixture();
  const exam2 = {
    ...baseCourse.exams[0],
    id: 'exam-2',
    title: 'Mock Exam 2',
    questions: [
      {
        ...baseCourse.exams[0].questions[0],
        id: 'q2-1',
        examId: 'exam-2',
        marks: 6,
        conceptIds: ['c_mid1'],
      },
      {
        ...baseCourse.exams[0].questions[1],
        id: 'q2-2',
        examId: 'exam-2',
        marks: 4,
        conceptIds: ['c_mid1', 'c_root'],
      },
    ],
  };
  const richCourse: CompiledCourse = {
    ...baseCourse,
    concepts: {
      ...baseCourse.concepts,
      c_mid1: {
        ...baseCourse.concepts.c_mid1,
        concept: {
          ...baseCourse.concepts.c_mid1.concept,
          priority: 'core',
          reason: 'Core exam must-know topic',
          memoryAnchor: 'Remember mid1 boundary',
          enHtml: '<p>Mid1</p><span class="katex">x</span><table><tr><td>a</td></tr></table>',
          clozeItems: [
            { id: 'cl1', answer: 'a', lang: 'en', contextSnippet: 'a' },
            { id: 'cl2', answer: 'b', lang: 'en', contextSnippet: 'b' },
            { id: 'cl3', answer: 'c', lang: 'en', contextSnippet: 'c' },
          ],
        },
      },
      c_leaf2: {
        ...baseCourse.concepts.c_leaf2,
        concept: {
          ...baseCourse.concepts.c_leaf2.concept,
          priority: 'background',
          importance: 10,
        },
      },
    },
    exams: [baseCourse.exams[0], exam2],
  };

  const map = getCourseConceptImportanceMap(richCourse);
  const mid1 = map.get('c_mid1')!;
  const leaf2 = map.get('c_leaf2')!;

  assert.equal(mid1.hasExams, true);
  assert.equal(mid1.examQuestionCount, 4); // q1, q2 in exam-1 + q2-1, q2-2 in exam-2
  assert.equal(mid1.examPaperCount, 2);
  assert.equal(mid1.examTotalPapers, 2);
  assert.equal(mid1.breakdown.maxBasePts + mid1.breakdown.maxExamPts + mid1.breakdown.maxTopologyPts + mid1.breakdown.maxDepthPts, 100);
  assert.equal(
    mid1.score,
    mid1.breakdown.basePts + mid1.breakdown.examPts + mid1.breakdown.topologyPts + mid1.breakdown.depthPts,
  );
  assert.ok(mid1.score >= 70, `Expected high-yield c_mid1 score >= 70, got ${mid1.score}`);
  assert.ok(mid1.score > leaf2.score, 'Cross-paper core concept must outrank low explicit-importance background concept');
  assert.equal(leaf2.explicitImportance, 10);
  assert.equal(leaf2.breakdown.basePts, 3); // round(10 * 0.30) = 3

  // Tooltip exposes exact mock-exam evidence
  const tipZh = formatImportanceEvidenceTooltip(mid1, 'zh-CN');
  assert.ok(tipZh.includes('命中 4 题') && tipZh.includes('2/2 套卷'));
  const tipEn = formatImportanceEvidenceTooltip(mid1, 'en');
  assert.ok(tipEn.includes('4 Qs across 2/2 papers'));

  // 3. Zero-exam KB gracefully re-normalizes remaining 3 dimensions to 100 (46 + 31 + 23 = 100)
  const noExamCourse: CompiledCourse = { ...richCourse, exams: [] };
  const noExamMap = getCourseConceptImportanceMap(noExamCourse);
  const noExamMid1 = noExamMap.get('c_mid1')!;
  assert.equal(noExamMid1.hasExams, false);
  assert.equal(noExamMid1.breakdown.examPts, 0);
  assert.equal(noExamMid1.breakdown.maxExamPts, 0);
  assert.equal(
    noExamMid1.breakdown.maxBasePts + noExamMid1.breakdown.maxTopologyPts + noExamMid1.breakdown.maxDepthPts,
    100,
  );
  assert.ok(noExamMid1.score >= 50 && noExamMid1.score <= 100);

  // 4. Decoupled Personal Weakness Score (0–100) responds to live mistakes/lapses/mastery without mutating objective score
  const wZero = computePersonalWeaknessScore({
    unresolvedWrongHits: 0,
    fsrsLapses: 0,
    masteryStatus: 'level_5',
    aiAskCount: 0,
  });
  const wHigh = computePersonalWeaknessScore({
    unresolvedWrongHits: 5,
    fsrsLapses: 4,
    masteryStatus: 'level_1',
    aiAskCount: 3,
    activeWeaknessSignals: 1,
  });
  assert.equal(wZero, 0);
  assert.ok(wHigh >= 75 && wHigh <= 100);

  // 5. Compiler parses optional `importance="0-100"` cleanly and clamps out-of-range values
  const md = `---
id: test-imp
order: 1
title:
  en: Test Module
  zh: 测试模块
summary:
  en: Summary
  zh: 概要
---

::::concept{id="imp-high" titleEn="High Concept" titleZh="高重要度概念" priority="core" importance="92"}
:::en
Core explanation.
:::
:::zh
核心说明。
:::
::::

::::concept{id="imp-clamp" titleEn="Clamped Concept" titleZh="边界裁剪概念" priority="background" importance="150"}
:::en
Clamped explanation.
:::
:::zh
边界裁剪说明。
:::
::::
`;
  const compiled = await compileModuleMarkdown(md, 'c1', 'modules/01-test.md');
  const concepts = compiled.blocks.filter((b) => b.type === 'concept');
  assert.equal(concepts.length, 2);
  assert.equal(concepts[0].importance, 92);
  assert.equal(concepts[1].importance, 100);

  // 6. Client bundle isolation guard: concept-importance.ts must NEVER value-import @schema/index (keeps Zod/Layer-3 out of portable HTML)
  const impSrc = fs.readFileSync(
    path.join(path.resolve(process.cwd()), 'src', 'lib', 'concept-importance.ts'),
    'utf8',
  );
  assert.equal(
    /^\s*import\s+(?!type\b)[\s\S]*?from\s+['"]@schema\/index['"]/m.test(impSrc),
    false,
    'concept-importance.ts must use import type only for @schema/index',
  );
});

test('V22-12: ConceptFilter 5-tier importanceTiers filtering, facet counts & built-in Hide Low Importance preset', () => {
  const tiers: Record<string, 'S' | 'A' | 'B' | 'C' | 'D'> = {
    c1: 'S',
    c2: 'A',
    c3: 'B',
    c4: 'C',
    c5: 'D',
  };
  const env: ConceptFilterEnv = {
    getStatus: () => 'unassessed',
    getFlag: () => null,
    getPriority: (id) => (id === 'c1' || id === 'c2' ? 'core' : id === 'c3' ? 'important' : 'background'),
    getImportanceTier: (id) => tiers[id],
    getNote: () => '',
    getCollectionIds: () => [],
    hasUnresolvedWrong: () => false,
    isFsrsDue: () => false,
  };
  const ids = ['c1', 'c2', 'c3', 'c4', 'c5'];
  const hideLowFilter = {
    ...DEFAULT_CONCEPT_FILTER,
    importanceTiers: [...HIDE_LOW_IMPORTANCE_TIERS],
  };
  const matched = ids.filter((id) => evaluateConceptFilter(id, hideLowFilter, env));
  assert.deepEqual(matched, ['c1', 'c2', 'c3']);

  const counts = computeFacetCounts(ids, hideLowFilter, env);
  assert.equal(counts.matched, 3);
  assert.deepEqual(counts.importanceTiers, { S: 1, A: 1, B: 1, C: 1, D: 1 });

  const hidePreset = BUILT_IN_FILTER_PRESETS.find((p) => p.id === 'builtin-hide-low-importance');
  assert.ok(hidePreset);
  assert.deepEqual(hidePreset!.filter.importanceTiers, ['S', 'A', 'B']);
});

test('V22-13: Concept Recall Cues support single-signal cards (4 bullets / 3 subheadings / formulas) + live ZH/EN localization', () => {
  const bulletOnlyConcept = makeCompiledConcept(
    'bullets-only',
    'm1',
    'B+ Tree Properties',
    'B+ 树特性',
    [],
    '<ul><li>Balanced height</li><li>All values in leaves</li><li>Linked leaf nodes</li><li>High fanout</li></ul>',
  );
  const zhCues = extractConceptRecallCues(bulletOnlyConcept, 'zh-CN');
  const enCues = extractConceptRecallCues(bulletOnlyConcept, 'en');
  assert.ok(zhCues.structureHints.length >= 1, '4-bullet card must show structural cue instead of dropping <2 signals');
  assert.ok(zhCues.structureHints[0].includes('4 条'));
  assert.ok(enCues.structureHints[0].includes('4 key points'));

  const enFront = buildConceptCardFrontHtml(bulletOnlyConcept, 'en');
  assert.ok(enFront.includes('Concept Active Recall'));
  assert.ok(enFront.includes('4 key points'));
  assert.equal(enFront.includes('Balanced height'), false, 'Front HTML must never leak answer bullets');
  assert.ok(
    sanitizeStudyHtml(enFront).includes('data-sk-recall-cues="true"'),
    'sanitizeStudyHtml must preserve data-sk-recall-cues attribute for mature card cue folding',
  );

  const subHeadingConcept = makeCompiledConcept(
    'subheadings',
    'm1',
    'Lock Modes',
    '锁模式',
    [],
    '<h4>Shared Lock</h4><p>Read</p><h4>Exclusive Lock</h4><p>Write</p><h4>Intention Lock</h4><p>Hierarchy</p>',
  );
  const subCuesZh = extractConceptRecallCues(subHeadingConcept, 'zh-CN');
  const subCuesEn = extractConceptRecallCues(subHeadingConcept, 'en');
  assert.ok(subCuesZh.structureHints.some((h) => h.includes('3 个方面')));
  assert.ok(subCuesEn.structureHints.some((h) => h.includes('3 key aspects')));
});

test('V22-14: FlashcardSession single-entry unified filter & live localized concept cues guard', () => {
  const rootDir = path.resolve(process.cwd());
  const src = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'retention', 'FlashcardSession.tsx'),
    'utf8',
  );
  const inlinePanelSrc = fs.readFileSync(
    path.join(
      rootDir,
      'src',
      'components',
      'retention',
      'flashcards',
      'FlashcardInlineFilterPanel.tsx',
    ),
    'utf8',
  );
  // Old fragmented bars and legacy shadow-sm filter panel must be eliminated
  assert.equal(src.includes('data-testid="fsrs-filtered-cram-panel"'), false);
  assert.equal(src.includes('data-testid="flashcard-unified-filter-bar"'), false);
  assert.equal(src.includes('data-testid="flashcard-unified-filter-panel"'), false);
  // New shared C10 Carrier B: FlashcardInlineFilterPanel + InlineCollapsibleFilterBar + UnifiedFilterTrigger + FilterSection
  assert.ok(src.includes('<FlashcardInlineFilterPanel'));
  assert.ok(inlinePanelSrc.includes('<InlineCollapsibleFilterBar'));
  assert.ok(inlinePanelSrc.includes('<UnifiedFilterTrigger'));
  assert.ok(inlinePanelSrc.includes('variant="inline-expand"'));
  assert.ok(inlinePanelSrc.includes('data-testid="flashcard-unified-filter-toggle"'));
  assert.ok(inlinePanelSrc.includes('collapsedRowTestId="flashcard-unified-filter-row"'));
  assert.ok(inlinePanelSrc.includes('panelTestId="flashcard-unified-filter-body"'));
  assert.ok(inlinePanelSrc.includes('<FilterSection'));
  assert.ok(inlinePanelSrc.includes('data-testid="flashcard-hide-low-importance-btn"'));
  // 5-color flag filter must use FilterCheckbox (zero raw pill buttons) and card flags must use FlagPickerPopover
  assert.ok(
    /<FilterCheckbox[\s\S]{0,240}data-testid=\{`flashcard-signal-flag-\$\{color\}`\}/.test(
      inlinePanelSrc,
    ),
    'Flashcard 5-color flag filter must render via <FilterCheckbox>',
  );
  assert.ok(src.includes('<FlagPickerPopover'));
  assert.ok(src.includes('notifyFlagFeedback'));
  // Collapsed filter strip keeps queue-mode radiogroup + inline sprint date pill + cram curve-protection toggle
  assert.ok(inlinePanelSrc.includes('data-testid="flashcard-scope-radiogroup"'));
  assert.ok(inlinePanelSrc.includes('data-testid="flashcard-sprint-exam-date-pill"'));
  assert.ok(inlinePanelSrc.includes('data-testid="fsrs-cram-reschedule-toggle"'));
  // Rhythm presets must live inside Deck Options panel (after fsrs-deck-settings-panel, before FlashcardInlineFilterPanel)
  const settingsIdx = src.indexOf('data-testid="fsrs-deck-settings-panel"');
  const rhythmIdx = src.indexOf('data-testid="fsrs-rhythm-presets"');
  const filterRowIdx = src.indexOf('<FlashcardInlineFilterPanel');
  assert.ok(settingsIdx > 0 && rhythmIdx > settingsIdx && filterRowIdx > rhythmIdx);
  // Concept cards must live-render localized cues via buildConceptCardFrontHtml(linkedConcept, locale)
  assert.ok(src.includes('buildConceptCardFrontHtml(linkedConcept, locale)'));
});

test('V22-15: SemanticBubbleGraph Ranking Sidebar multi-metric sort, hide low-importance & bidirectional sync', () => {
  const makeItem = (
    id: string,
    titleZh: string,
    score: number,
    tier: 'S' | 'A' | 'B' | 'C' | 'D',
    examQ: number,
    weakScore: number,
    masteryScore: number,
    clusterId = 0,
  ): BubbleRankedNodeItem => ({
    node: {
      id,
      titleZh,
      titleEn: id,
      moduleId: 'm1',
      moduleOrder: 1,
      moduleTitleZh: '第1章',
      moduleTitleEn: 'M1',
      priority: 'core',
      clusterId,
      hubScore: score / 100,
      downstreamCount: Math.floor(score / 20),
      x: 100,
      y: 100,
      baseRadius: 18,
    },
    importance: {
      conceptId: id,
      score,
      tier,
      hasExams: true,
      breakdown: {
        basePts: 25,
        maxBasePts: 30,
        examPts: 20,
        maxExamPts: 35,
        topologyPts: 15,
        maxTopologyPts: 20,
        depthPts: 10,
        maxDepthPts: 15,
      },
      examQuestionCount: examQ,
      examPaperCount: examQ > 0 ? 1 : 0,
      examTotalPapers: 2,
      examMarksTotal: examQ * 3,
      downstreamCount: Math.floor(score / 20),
      hubScore: score / 100,
      compareCount: 1,
      exampleCount: 1,
      clozeCount: 2,
      richMediaSignals: 1,
    },
    weakness: {
      conceptId: id,
      score: weakScore,
      unresolvedWrongCount: weakScore > 0 ? 1 : 0,
      unresolvedWrongHits: weakScore > 0 ? 2 : 0,
      lapses: 0,
      aiAskCount: 0,
      masteryScore,
      activeWeaknessSignals: 0,
    },
    masteryStatus: masteryScore === 0 ? 'unassessed' : (`level_${masteryScore}` as MasteryStatus),
    masteryScore,
  });

  const items = [
    makeItem('low-d', '低重要度点', 28, 'D', 0, 10, 5, 1),
    makeItem('core-s', '核心必考点', 92, 'S', 6, 20, 4, 0),
    makeItem('weak-a', '个人薄弱重点', 76, 'A', 3, 88, 1, 0),
    makeItem('supp-c', '补充细节点', 45, 'C', 1, 5, 3, 1),
  ];

  // Default importance descending
  const byImp = filterAndSortBubbleRankingItems(items, { sortBy: 'importance', sortDir: 'desc' });
  assert.deepEqual(byImp.map((i) => i.node.id), ['core-s', 'weak-a', 'supp-c', 'low-d']);

  // Hide low importance drops C & D
  const hideLow = filterAndSortBubbleRankingItems(items, { hideLowImportance: true });
  assert.deepEqual(hideLow.map((i) => i.node.id), ['core-s', 'weak-a']);

  // Sort by personal weakness heat puts weak-a first
  const byWeak = filterAndSortBubbleRankingItems(items, { sortBy: 'weakness', sortDir: 'desc' });
  assert.equal(byWeak[0].node.id, 'weak-a');

  // Sort by exam frequency puts core-s first
  const byExam = filterAndSortBubbleRankingItems(items, { sortBy: 'exam_freq', sortDir: 'desc' });
  assert.equal(byExam[0].node.id, 'core-s');

  // Sort by mastery weakest first puts masteryScore=1 first
  const byMastery = filterAndSortBubbleRankingItems(items, { sortBy: 'mastery', sortDir: 'asc' });
  assert.equal(byMastery[0].node.id, 'weak-a');

  // Source guards for accurate metric naming + sidebar sync
  const rootDir = path.resolve(process.cwd());
  const bubbleSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'study', 'SemanticBubbleGraph.tsx'),
    'utf8',
  );
  const graphPanelSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'study', 'GraphInlineFilterPanel.tsx'),
    'utf8',
  );
  assert.equal(bubbleSrc.includes('薄弱与考频热度'), false, 'Misleading combined metric label must be removed');
  assert.ok(bubbleSrc.includes('data-testid="bubble-ranking-sidebar"'));
  assert.ok(bubbleSrc.includes('data-testid="bubble-toggle-ranking-btn"'));
  assert.ok(bubbleSrc.includes('data-testid="bubble-ranking-sort"'));
  assert.ok(
    graphPanelSrc.includes('data-testid="graph-hide-low-importance-btn"') &&
      !bubbleSrc.includes('data-testid="bubble-ranking-search"') &&
      !bubbleSrc.includes('data-testid="bubble-ranking-reset-btn"'),
    'Graph filters must live in unified single-entry GraphInlineFilterPanel with zero duplicate controls in ranking sidebar',
  );
});

test('V22-16: Cloud contextWindow auto-probe metadata & reuse_chat embedding auto-fetch guards', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: 'deepseek-ai/DeepSeek-V3',
            context_length: 131072,
            max_completion_tokens: 8192,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  try {
    const def = createDefaultAiConfig();
    const meta = await probeModelContextMetadata({
      profile: {
        ...def.profiles[0],
        provider: 'openai-compatible',
        baseUrl: 'https://api.siliconflow.com/v1',
        apiKey: 'sk-test-probe',
        model: 'deepseek-ai/DeepSeek-V3',
      },
    });
    assert.ok(meta);
    assert.equal(meta!.contextWindow, 131072);
    assert.equal(meta!.maxOutputTokens, 8192);
  } finally {
    globalThis.fetch = prevFetch;
  }

  const rootDir = path.resolve(process.cwd());
  const settingsSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'AiSettingsDialog.tsx'),
    'utf8',
  );
  assert.ok(settingsSrc.includes('probeModelContextMetadata'));
  const tutorSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'tutor', 'useAiTutorController.ts'),
    'utf8',
  );
  assert.ok(tutorSrc.includes('probedContextKeysRef'));
  assert.ok(tutorSrc.includes('probeModelContextMetadata'));
  const embTabSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'AiMediaEmbeddingSettingsTab.tsx'),
    'utf8',
  );
  assert.ok(embTabSrc.includes('autoFetchedEmbFpRef'));
});

test('V22-17: Round-3 skeptical review regressions (ZH-only importance, trivial-note cue guard, mastery desc sort, single-source bubble tiers, multi-card popover isolation, flashcard flip/custom/due3d & AI fallback/profile-switch fixes)', () => {
  // 1. ZH-only concept (empty enHtml, 4 zhHtml bullets) must still score richMediaSignals cleanly
  const baseCourse = makeCourseFixture();
  const zhOnlyCourse: CompiledCourse = {
    ...baseCourse,
    concepts: {
      ...baseCourse.concepts,
      c_leaf1: {
        ...baseCourse.concepts.c_leaf1,
        concept: {
          ...baseCourse.concepts.c_leaf1.concept,
          enHtml: '',
          zhHtml: '<ul><li>要点一</li><li>要点二</li><li>要点三</li><li>要点四</li></ul>',
        },
      },
    },
  };
  const zhImp = getCourseConceptImportanceMap(zhOnlyCourse).get('c_leaf1')!;
  assert.ok(zhImp.richMediaSignals >= 1, 'ZH-only concept with >=3 bullets must count richMediaSignals');

  // 2. Trivial 1-line note WITH prereqs must still keep structureHints empty; buildConceptCardFrontHtml localizes title order
  const trivialWithPrereq = makeCompiledConcept(
    'triv-prereq',
    'm1',
    'Trivial Term',
    '极简术语',
    ['c_root'],
    '<p>Short one-liner.</p>',
  );
  const trivCues = extractConceptRecallCues(trivialWithPrereq, 'zh-CN');
  assert.equal(
    trivCues.structureHints.length,
    0,
    'Trivial 1-line note must not emit structureHints solely because of prereqs',
  );
  const zhFront = buildConceptCardFrontHtml(trivialWithPrereq, 'zh-CN');
  const enFront = buildConceptCardFrontHtml(trivialWithPrereq, 'en');
  assert.ok(
    zhFront.indexOf('极简术语') < zhFront.indexOf('Trivial Term'),
    'ZH locale flashcard front should display Chinese title first',
  );
  assert.ok(
    enFront.indexOf('Trivial Term') < enFront.indexOf('极简术语'),
    'EN locale flashcard front should display English title first',
  );

  // 3. Bubble ranking mastery sort puts unassessed (0) LAST in BOTH asc (weakest-first) and desc (strongest-first)
  const mkRankItem = (id: string, masteryScore: number): BubbleRankedNodeItem => ({
    node: {
      id,
      titleZh: id,
      titleEn: id,
      moduleId: 'm1',
      moduleOrder: 1,
      moduleTitleZh: '第1章',
      moduleTitleEn: 'M1',
      priority: 'core',
      clusterId: 0,
      hubScore: 0.5,
      downstreamCount: 2,
      x: 0,
      y: 0,
      baseRadius: 16,
    },
    masteryStatus: masteryScore === 0 ? 'unassessed' : (`level_${masteryScore}` as MasteryStatus),
    masteryScore,
  });
  const mItems = [mkRankItem('unrated', 0), mkRankItem('lv1', 1), mkRankItem('lv5', 5), mkRankItem('lv3', 3)];
  assert.deepEqual(
    filterAndSortBubbleRankingItems(mItems, { sortBy: 'mastery', sortDir: 'asc' }).map((i) => i.node.id),
    ['lv1', 'lv3', 'lv5', 'unrated'],
  );
  assert.deepEqual(
    filterAndSortBubbleRankingItems(mItems, { sortBy: 'mastery', sortDir: 'desc' }).map((i) => i.node.id),
    ['lv5', 'lv3', 'lv1', 'unrated'],
  );

  // 4. Component structural regression guards
  const rootDir = path.resolve(process.cwd());
  const kcSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'study', 'KnowledgeCard.tsx'),
    'utf8',
  );
  assert.ok(
    kcSrc.includes('importanceWrapRef.current?.contains(target)'),
    'KnowledgeCard importance popover outside-click must be scoped to its own ref so multiple cards never stack popovers',
  );

  const bubbleSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'study', 'SemanticBubbleGraph.tsx'),
    'utf8',
  );
  assert.equal(
    bubbleSrc.includes('setHideLowImportance'),
    false,
    'SemanticBubbleGraph must use single-source sidebarTiers (no split hideLowImportance state that inverts B-tier clicks)',
  );
  assert.ok(bubbleSrc.includes('combinedSearchQuery'), 'Bubble ranking sidebar must sync with global searchQuery');
  assert.ok(bubbleSrc.includes('hoverOriginRef'), 'Bubble graph must track hover origin for smooth bidirectional scroll sync');

  const flashSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'retention', 'FlashcardSession.tsx'),
    'utf8',
  );
  assert.ok(flashSrc.includes('keepUnlinkedCustom'), 'Hide Low Importance in flashcards must not silently drop unlinked personal custom cards');
  assert.ok(flashSrc.includes('data-testid="flashcard-importance-badge"'), 'Active flashcard header must surface quantified importance badge');
  assert.equal(
    flashSrc.includes('{ wrongItemsOnly: true, minLapses: 1'),
    false,
    'Mistake Focus preset must not inject invisible minLapses: 1 filter that hides 0-lapse exam mistakes',
  );

  const tutorSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'tutor', 'useAiTutorController.ts'),
    'utf8',
  );
  assert.ok(
    tutorSrc.includes('result.telemetry?.resolvedProfileId') && tutorSrc.includes('configuredModelId'),
    'Post-completion contextWindow probe must target resolvedProfileId and configuredModelId so context monitor upgrades cleanly',
  );

  const embTabSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ai', 'AiMediaEmbeddingSettingsTab.tsx'),
    'utf8',
  );
  assert.ok(
    embTabSrc.includes('lastTargetEmbFpRef') && embTabSrc.includes('hasReuseChatCredential'),
    'Embedding tab must reset stale fetched models on profile/baseUrl change and react when runtime credentials become ready',
  );
});
