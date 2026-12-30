import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { sanitizeRenderedSvg, sanitizeStudyHtml } from '../src/lib/html-sanitize';
import { parseAndValidateProgressSnapshot } from '../src/engine/sync';
import { mergeProgressSnapshots, type StoredFsrsCard, type QuestionResponse } from '../src/engine/db';
import { createInitialFsrsCard, serializeCard } from '../src/engine/fsrs';
import {
  advanceCramQueueWithoutReschedule,
  buildDualTrackFsrsQueue,
  computeCardMaturityBreakdown,
  computeShortTermLearningDueAt,
  filterCardsForCramDeck,
} from '../src/lib/fsrs-session';
import {
  AI_PRESET_TEMPLATES,
  AI_CONFIG_STORAGE_KEY,
  clearAllAiConfigStorage,
  createDefaultAiConfig,
  disableAiVaultEncryption,
  enableAiVaultEncryption,
  isAiVaultLocked,
  loadAiConfig,
  lockAiVaultInMemory,
  resolveChatKeyPortal,
  resolveEmbeddingKeyPortal,
  resolveImageKeyPortal,
  resolveWebSearchKeyPortal,
  unlockAiVault,
} from '../src/engine/ai-config';
import {
  decryptSecretWithPassphrase,
  encryptSecretWithPassphrase,
  isEncryptedSecret,
} from '../src/lib/crypto-vault';
import { computeExamDiagnostics } from '../src/lib/exam-diagnostics';
import {
  buildExamCoachPrompt,
  buildExamReportMarkdown,
  buildSanitizedExamDiagnosticsJson,
  buildShareCardSvg,
  buildStandaloneExamReportHtml,
} from '../src/lib/exam-report-export';
import {
  ALL_BUILT_IN_AGENTS,
  CORE_EXPERT_AGENT_IDS,
  getPromptModeById,
} from '../src/engine/ai-prompts';
import { JARGON_PLAIN_MAP, formatUxTerm } from '../src/lib/ux-mode';
import { compileCourseDir } from '../packages/compiler/index';
import { compileModuleMarkdown, type CompileDiagnostic } from '../packages/compiler/markdown';
import { auditCourseDir } from '../packages/compiler/audit/index';
import { ExamYamlSchema } from '../packages/schema/index';
import type { CompiledCourse, CompiledQuestion } from '../packages/schema/index';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: minimal in-memory window/storage mock for Web Storage tests in Node
// ─────────────────────────────────────────────────────────────────────────────
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function withMockBrowserStorage<T>(fn: () => Promise<T>): Promise<T> {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  (globalThis as { window?: unknown }).window = {
    localStorage,
    sessionStorage,
    location: { protocol: 'https:' },
    dispatchEvent: () => true,
  };
  return fn().finally(() => {
    clearAllAiConfigStorage();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 1: Security Hardening (DOMParser/Fallback Sanitizer + Snapshot Import + CSP)
// ─────────────────────────────────────────────────────────────────────────────

test('V21-1: sanitizeStudyHtml & sanitizeRenderedSvg block XSS payloads while preserving study markup', () => {
  const maliciousHtml = [
    '<p>Safe <strong>ACID</strong> formula <span class="sk-cloze" data-cloze-id="c1" data-answer="WAL">WAL</span></p>',
    '<script>alert("xss1")</script>',
    '<scr<script>ipt>alert("nested")</scr</script>ipt>',
    '<iframe src="javascript:alert(2)"></iframe>',
    '<img src="x" onerror="alert(3)" />',
    '<a href="java&#x73;cript:alert(4)" onclick="steal()">click</a>',
    '<a href="https://example.com/docs" target="_blank">Safe Link</a>',
    '<img src="data:image/svg+xml;base64,PHN2Zy8+" />',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="ok" />',
    '<button type="button" class="sk-term" data-term-id="wal" onmouseover="evil()">WAL</button>',
  ].join('');

  const cleaned = sanitizeStudyHtml(maliciousHtml);
  assert.ok(!cleaned.includes('<script'), 'script tags must be removed');
  assert.ok(!cleaned.includes('<iframe'), 'iframe tags must be removed');
  assert.ok(!/on[a-z]+\s*=/i.test(cleaned), 'inline event handlers must be stripped');
  assert.ok(!/javascript:/i.test(cleaned), 'javascript: URI must be stripped');
  assert.ok(!cleaned.includes('data:image/svg+xml'), 'SVG data URIs must be blocked');
  assert.ok(cleaned.includes('<strong>ACID</strong>'), 'safe formatting preserved');
  assert.ok(cleaned.includes('data-cloze-id="c1"'), 'cloze attributes preserved');
  assert.ok(cleaned.includes('data-term-id="wal"'), 'term attributes preserved');
  assert.ok(cleaned.includes('data:image/png;base64,'), 'safe raster PNG data URI preserved');
  assert.ok(cleaned.includes('rel="noopener noreferrer"'), 'safe external link gets noopener noreferrer');

  const maliciousSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><style>@import url(https://evil.example/a.css);</style><script>alert(1)</script><foreignObject><div>xss</div></foreignObject><use href="javascript:alert(2)"/><animate attributeName="x" onbegin="evil()"/><rect x="0" y="0" width="10" height="10" fill="#2563eb"/></svg>';
  const cleanedSvg = sanitizeRenderedSvg(maliciousSvg);
  assert.ok(!cleanedSvg.includes('<script'), 'SVG script blocked');
  assert.ok(!cleanedSvg.includes('foreignObject'), 'SVG foreignObject blocked');
  assert.ok(!cleanedSvg.includes('<use'), 'SVG use blocked');
  assert.ok(!cleanedSvg.includes('<animate'), 'SVG animate blocked');
  assert.ok(!cleanedSvg.includes('@import'), 'SVG external @import blocked');
  assert.ok(!/on[a-z]+\s*=/i.test(cleanedSvg), 'SVG event handlers blocked');
  assert.ok(cleanedSvg.includes('<rect'), 'safe SVG geometry preserved');
});

test('V21-2: Importing malicious .scholarkit.json sanitizes flashcard HTML in both sync & db merge layers', () => {
  const maliciousCard: StoredFsrsCard = {
    id: 'c:cloze:evil',
    courseId: 'c',
    cardType: 'cloze',
    refId: 'evil',
    conceptId: 'x',
    title: 'Evil Card',
    frontHtml: '<p>Prompt</p><img src=x onerror="fetch(localStorage.getItem(\'scholarkit:ai-config:v1\'))">',
    backHtml: '<script>window.pwn=1</script><p>Back</p>',
    dueAt: Date.now(),
    reps: 0,
    lapses: 0,
    cardJson: serializeCard(createInitialFsrsCard()),
    updatedAt: new Date().toISOString(),
  };

  const payload = JSON.stringify({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    includedSections: ['fsrs'],
    conceptProgress: [],
    fsrsCards: [maliciousCard],
  });

  const validated = parseAndValidateProgressSnapshot(payload);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    const c = validated.snapshot.fsrsCards![0];
    assert.ok(!c.frontHtml.includes('onerror'));
    assert.ok(!c.backHtml.includes('<script'));
    assert.ok(c.backHtml.includes('<p>Back</p>'));
  }

  const merged = mergeProgressSnapshots(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress: [],
      fsrsCards: [],
      examAttempts: [],
      wrongItems: [],
    },
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      includedSections: ['fsrs'],
      fsrsCards: [maliciousCard],
    },
  );
  assert.ok(!merged.merged.fsrsCards[0].frontHtml.includes('onerror'));
  assert.ok(!merged.merged.fsrsCards[0].backHtml.includes('<script'));
});

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 1: Schema v1.2, 8 Compiler Silent-Swallow Fixes & 3-Layer Anti-Gaming Audit
// ─────────────────────────────────────────────────────────────────────────────

test('V21-3: Schema v1.2 enforces 1-10 difficulty, 16 assessment types, and Layer 1 closure rules', () => {
  const validObj = ExamYamlSchema.safeParse({
    id: 'v42-check',
    courseId: 'demo',
    title: 'Demo',
    timeLimitMinutes: 10,
    questions: [
      {
        id: 'q-1',
        type: 'single_choice',
        marks: 2,
        estimatedSec: 60,
        cognitiveLevel: 'analysis',
        difficultyScore: 7,
        assessmentType: 'boundary_discrimination',
        scenarioRole: 'substantive_constraint',
        distractorBasis: { A: 'Near sibling' },
        conceptIds: ['c1'],
        stem: 'Which property holds?',
        options: [
          { key: 'A', text: 'Opt A', rationaleZh: '干扰项' },
          { key: 'B', text: 'Opt B', rationaleZh: '正确' },
        ],
        answer: ['B'],
        explanationZh: '解析',
      },
    ],
  });
  assert.equal(validObj.success, true);

  // Reject out-of-range difficultyScore (11)
  const badDiff = ExamYamlSchema.safeParse({
    id: 'v42-bad-diff',
    courseId: 'demo',
    title: 'Demo',
    timeLimitMinutes: 10,
    questions: [
      {
        id: 'q-1',
        type: 'single_choice',
        marks: 1,
        cognitiveLevel: 'recall',
        difficultyScore: 11,
        conceptIds: ['c1'],
        stem: 'Q?',
        options: [
          { key: 'A', text: 'A', rationaleZh: 'r' },
          { key: 'B', text: 'B', rationaleZh: 'r' },
        ],
        answer: ['A'],
        explanationZh: 'e',
      },
    ],
  });
  assert.equal(badDiff.success, false);

  // Reject subjective assessmentType on objective single_choice
  const mismatchedType = ExamYamlSchema.safeParse({
    id: 'v42-bad-type',
    courseId: 'demo',
    title: 'Demo',
    timeLimitMinutes: 10,
    questions: [
      {
        id: 'q-1',
        type: 'single_choice',
        marks: 1,
        cognitiveLevel: 'recall',
        assessmentType: 'proof_and_argument',
        conceptIds: ['c1'],
        stem: 'Q?',
        options: [
          { key: 'A', text: 'A', rationaleZh: 'r' },
          { key: 'B', text: 'B', rationaleZh: 'r' },
        ],
        answer: ['A'],
        explanationZh: 'e',
      },
    ],
  });
  assert.equal(mismatchedType.success, false);

  // Reject duplicate option keys
  const dupOpt = ExamYamlSchema.safeParse({
    id: 'v42-dup-opt',
    courseId: 'demo',
    title: 'Demo',
    timeLimitMinutes: 10,
    questions: [
      {
        id: 'q-1',
        type: 'single_choice',
        marks: 1,
        cognitiveLevel: 'recall',
        conceptIds: ['c1'],
        stem: 'Q?',
        options: [
          { key: 'A', text: 'First', rationaleZh: 'r' },
          { key: 'A', text: 'Second', rationaleZh: 'r' },
        ],
        answer: ['A'],
        explanationZh: 'e',
      },
    ],
  });
  assert.equal(dupOpt.success, false);
});

test('V21-4: Compiler captures silent-swallow diagnostics & 3-layer audit catches gaming, cycles, spoilers, and waiver abuse', async () => {
  const diagnostics: CompileDiagnostic[] = [];
  const brokenMd = `---
id: mod-broken
order: 1
title:
  en: "Broken Module"
  zh: "异常模块"
summary:
  en: "Test"
  zh: "测试"
---

::::concept{id="c-bad" titleEn="Bad" titleZh="坏" priority="ultra" relations="bogus:other" memoryAnchor="Key Anchor"}
:::en
Paragraph one has unclosed cloze ==missing end and broken math $\\frac{1}{$.

Paragraph two has huge whole-sentence cloze ==one two three four five six seven eight nine ten eleven twelve thirteen==.
:::
::::

:::concpet{id="typo"}
Typo directive
:::
`;
  const mod = await compileModuleMarkdown(brokenMd, 'demo', 'mod-broken.md', undefined, {
    diagnostics,
  });
  const codes = new Set(diagnostics.map((d) => d.code));
  assert.ok(codes.has('INVALID_PRIORITY'));
  assert.ok(codes.has('INVALID_RELATION_TYPE'));
  assert.ok(codes.has('MISSING_BILINGUAL_SIDE'));
  assert.ok(codes.has('KATEX_SYNTAX_ERROR'));
  assert.ok(codes.has('UNCLOSED_CLOZE'));
  assert.ok(codes.has('OVERSIZED_CLOZE'));
  assert.ok(codes.has('UNKNOWN_DIRECTIVE'));
  const conceptBlock = mod.blocks.find((b) => b.type === 'concept');
  assert.equal(conceptBlock?.type === 'concept' ? conceptBlock.memoryAnchor : '', 'Key Anchor');

  // Full temp course audit: DAG cycle + caption spoiler + waiver ratio > 20% + Layer 3 stripping
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sk-v42-audit-'));
  try {
    await fs.mkdir(path.join(tmp, 'modules'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'exams'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, 'course.yaml'),
      `id: audit-demo
title: { en: "Audit Demo", zh: "审计演示" }
description: { en: "Desc", zh: "描述" }
`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmp, 'modules', '01-cycle.md'),
      `---
id: mod-cycle
order: 1
title: { en: "Cycle", zh: "环" }
summary: { en: "Cycle test", zh: "测试" }
waivers:
  - { rule: "CONCEPT_TOO_LONG", reason: "w1", targetId: "a" }
  - { rule: "MISSING_INTUITION_ARC", reason: "w2", targetId: "mod-cycle" }
---

::::concept{id="a" titleEn="A" titleZh="甲" priority="core" prereqs="b"}
:::en
Concept A with ==alpha== and ==beta==.
:::
:::zh
概念甲包含 ==甲项== 与 ==乙项==。
:::
::::

::::concept{id="b" titleEn="B" titleZh="乙" priority="core" prereqs="a"}
:::en
Concept B with ==gamma== and ==delta==.
:::
:::zh
概念乙包含 ==丙项== 与 ==丁项==。
:::
::::
`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmp, 'exams', 'spoiler-exam.yaml'),
      `id: spoiler-exam
courseId: audit-demo
title: "Spoiler Exam"
timeLimitMinutes: 2
questions:
  - id: q-1
    type: single_choice
    marks: 2
    estimatedSec: 180
    cognitiveLevel: analysis
    difficultyScore: 6
    assessmentType: visual_data_transfer
    scenarioRole: substantive_constraint
    distractorBasis: { A: "wrong" }
    conceptIds: ["a"]
    media:
      - id: m1
        type: code
        lang: sql
        caption: "Figure 1 (Correct Answer: Strict Two-Phase Locking)"
        code: "SELECT 1;"
    stem: "Which protocol prevents cascading aborts?"
    options:
      - key: A
        text: "Basic Two-Phase Locking"
        rationaleZh: "干扰项"
      - key: B
        text: "Strict Two-Phase Locking"
        rationaleZh: "正确"
    answer: ["B"]
    explanationZh: "解析"
`,
      'utf8',
    );

    const compiled = await compileCourseDir(tmp);
    const compiledQ = compiled.course.exams[0].questions[0] as unknown as Record<string, unknown>;
    assert.equal(compiledQ.difficultyScore, 6);
    assert.equal(compiledQ.assessmentType, 'visual_data_transfer');
    assert.equal(compiledQ.scenarioRole, undefined, 'Layer 3 scenarioRole must be stripped');
    assert.equal(compiledQ.distractorBasis, undefined, 'Layer 3 distractorBasis must be stripped');
    assert.equal(compiledQ.waivers, undefined, 'Layer 3 waivers must be stripped');

    const report = await auditCourseDir(tmp, { scope: 'all', requireV42Meta: true });
    assert.equal(report.exitCode, 2);
    const noteHardCodes = new Set(report.notes!.hardErrors.map((e) => e.code));
    assert.ok(noteHardCodes.has('PREREQ_DAG_CYCLE'));
    assert.ok(noteHardCodes.has('WAIVER_RATIO_EXCEEDED'));

    const examHardCodes = new Set(report.exams![0].hardErrors.map((e) => e.code));
    assert.ok(examHardCodes.has('CAPTION_SPOILER'));
    assert.ok(examHardCodes.has('TIME_BUDGET_EXCEEDED'));
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 2: Anki Dual-Track FSRS + 25 API Key Portals + WebCrypto AES-GCM Vault
// ─────────────────────────────────────────────────────────────────────────────

test('V21-5: Dual-track FSRS queue reflows learning cards via Learn Ahead, enforces new cap, & protects cram curve', () => {
  const nowMs = Date.UTC(2026, 5, 1, 10, 0, 0);
  const baseCard = serializeCard(createInitialFsrsCard(new Date(nowMs)));

  // 1. Short-term learning step after pressing Again (1m reflow)
  const shortDue = computeShortTermLearningDueAt(
    'again',
    'new',
    nowMs + 86_400_000,
    nowMs,
    [1, 10],
  );
  assert.equal(shortDue, nowMs + 60_000);

  const cards: StoredFsrsCard[] = [
    {
      id: 'c:concept:new1',
      courseId: 'c',
      cardType: 'concept',
      refId: 'new1',
      conceptId: 'c1',
      title: 'New 1',
      frontHtml: '<p>N1</p>',
      backHtml: '<p>B1</p>',
      dueAt: nowMs - 1000,
      reps: 0,
      lapses: 0,
      cardJson: baseCard,
      updatedAt: new Date(nowMs).toISOString(),
    },
    {
      id: 'c:concept:new2',
      courseId: 'c',
      cardType: 'concept',
      refId: 'new2',
      conceptId: 'c2',
      title: 'New 2',
      frontHtml: '<p>N2</p>',
      backHtml: '<p>B2</p>',
      dueAt: nowMs - 500,
      reps: 0,
      lapses: 0,
      cardJson: baseCard,
      updatedAt: new Date(nowMs).toISOString(),
    },
    {
      id: 'c:concept:learning1',
      courseId: 'c',
      cardType: 'concept',
      refId: 'learning1',
      conceptId: 'c3',
      title: 'Learning 1 (due in 5m)',
      frontHtml: '<p>L1</p>',
      backHtml: '<p>B3</p>',
      dueAt: nowMs + 5 * 60_000,
      learningDueAt: nowMs + 5 * 60_000,
      reps: 1,
      lapses: 4,
      leechFlagged: true,
      cardJson: JSON.stringify({ ...JSON.parse(baseCard), state: 1, reps: 1, lapses: 4 }),
      updatedAt: new Date(nowMs).toISOString(),
    },
    {
      id: 'c:concept:suspended1',
      courseId: 'c',
      cardType: 'concept',
      refId: 'suspended1',
      conceptId: 'c4',
      title: 'Suspended',
      frontHtml: '<p>S</p>',
      backHtml: '<p>S</p>',
      dueAt: nowMs - 10_000,
      reps: 2,
      lapses: 0,
      suspended: true,
      cardJson: baseCard,
      updatedAt: new Date(nowMs).toISOString(),
    },
  ];

  // Daily new cap = 1, Learn Ahead = 20m -> new1 is ready, new2 is capped, learning1 is in Learn Ahead, suspended excluded
  const res = buildDualTrackFsrsQueue(cards, {
    nowMs,
    settings: { dailyNewLimit: 1, learnAheadMinutes: 20 },
    newStudiedToday: 0,
  });
  assert.equal(res.counts.newReady, 1);
  assert.equal(res.counts.learningActive, 1);
  assert.equal(res.counts.reviewReady, 0);
  assert.equal(res.queue.length, 2); // new1 + learn-ahead learning1
  assert.equal(res.nextWakeupAtMs, nowMs + 5 * 60_000);

  // When new cap already exhausted, learning1 surfaces via Learn Ahead so session doesn't prematurely end!
  const resAhead = buildDualTrackFsrsQueue(cards, {
    nowMs,
    settings: { dailyNewLimit: 1, learnAheadMinutes: 20 },
    newStudiedToday: 1,
  });
  assert.equal(resAhead.queue.length, 1);
  assert.equal(resAhead.queue[0].id, 'c:concept:learning1');
  assert.equal(resAhead.frontIsLearnAhead, true);

  // Filtered cram deck with rescheduleLongTerm=false preserves cardJson byte-for-byte
  const cramList = filterCardsForCramDeck(cards, { minLapses: 2, rescheduleLongTerm: false }, { nowMs });
  assert.equal(cramList.length, 1);
  const beforeJson = cramList[0].cardJson;
  const afterAgain = advanceCramQueueWithoutReschedule(cramList, 'again');
  assert.equal(afterAgain.length, 1);
  assert.equal(afterAgain[0].cardJson, beforeJson);
  const afterGood = advanceCramQueueWithoutReschedule(cramList, 'good');
  assert.equal(afterGood.length, 0);

  // Card maturity breakdown
  const mat = computeCardMaturityBreakdown(cards);
  assert.equal(mat.total, 4);
  assert.equal(mat.newCount, 2);
  assert.equal(mat.learningCount, 1);
  assert.equal(mat.suspendedCount, 1);
  assert.equal(mat.leechCount, 1);
});

test('V21-6: All 25 external API providers resolve official HTTPS key portal URLs', () => {
  // All 17 chat presets
  assert.ok(AI_PRESET_TEMPLATES.length >= 16);
  for (const preset of AI_PRESET_TEMPLATES) {
    const portal = resolveChatKeyPortal({
      id: preset.key,
      name: preset.label,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
    });
    assert.ok(portal && portal.url.startsWith('https://'), `Missing portal URL for chat preset ${preset.key}`);
  }

  // Image protocols (3)
  assert.equal(
    resolveImageKeyPortal({ protocol: 'siliconflow-images', baseUrl: 'https://api.siliconflow.cn/v1' }).url,
    'https://cloud.siliconflow.cn/account/ak',
  );
  assert.equal(
    resolveImageKeyPortal({ protocol: 'siliconflow-images', baseUrl: 'https://api.siliconflow.com/v1' }).url,
    'https://cloud.siliconflow.com/account/ak',
  );
  assert.equal(
    resolveImageKeyPortal({ protocol: 'openai-images', baseUrl: 'https://api.openai.com/v1' }).url,
    'https://platform.openai.com/api-keys',
  );
  assert.equal(
    resolveImageKeyPortal({ protocol: 'gemini-image', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' }).url,
    'https://aistudio.google.com/apikey',
  );

  // Embedding protocols (2)
  assert.equal(
    resolveEmbeddingKeyPortal({ provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' }).url,
    'https://aistudio.google.com/apikey',
  );
  assert.equal(
    resolveEmbeddingKeyPortal({ provider: 'openai-compatible', baseUrl: 'https://api.openai.com/v1' }).url,
    'https://platform.openai.com/api-keys',
  );

  // Web Search providers (5)
  const expectedSearch: Record<string, string> = {
    tavily: 'https://app.tavily.com',
    serper: 'https://serper.dev',
    brave: 'https://brave.com/search/api',
    exa: 'https://dashboard.exa.ai',
    searxng: 'https://docs.searxng.org/',
  };
  for (const [provider, expectedUrl] of Object.entries(expectedSearch)) {
    assert.equal(
      resolveWebSearchKeyPortal(provider as 'tavily' | 'serper' | 'brave' | 'exa' | 'searxng').url,
      expectedUrl,
    );
  }
});

test('V21-7: WebCrypto PBKDF2 + AES-256-GCM vault leaves zero plaintext keys in Web Storage & unlocks cleanly', async () => {
  const cipher = await encryptSecretWithPassphrase('sk-super-secret-123456', 'my-strong-pass');
  assert.equal(isEncryptedSecret(cipher), true);
  assert.ok(!cipher.includes('sk-super-secret-123456'));
  const plain = await decryptSecretWithPassphrase(cipher, 'my-strong-pass');
  assert.equal(plain, 'sk-super-secret-123456');
  await assert.rejects(() => decryptSecretWithPassphrase(cipher, 'wrong-pass'));

  await withMockBrowserStorage(async () => {
    const cfg = createDefaultAiConfig();
    cfg.profiles[0].apiKey = 'sk-chat-plain-999999';
    cfg.profiles[0].apiKeys = [{ id: 'k1', key: 'sk-chat-plain-999999', label: 'Primary', enabled: true }];
    cfg.webSearch!.apiKey = 'tvly-secret-search-888';

    await enableAiVaultEncryption('vault-pass-2026', cfg);

    // Inspect raw localStorage string: MUST contain zero plaintext keys
    const rawStored = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY) || '';
    assert.ok(rawStored.includes('sk_enc_v1:'));
    assert.ok(!rawStored.includes('sk-chat-plain-999999'), 'chat key leaked in plaintext');
    assert.ok(!rawStored.includes('tvly-secret-search-888'), 'search key leaked in plaintext');

    // Lock memory -> loadAiConfig returns redacted empty keys (never exposes ciphertext as API key)
    lockAiVaultInMemory();
    assert.equal(isAiVaultLocked(), true);
    const lockedRead = loadAiConfig();
    assert.equal(lockedRead.profiles[0].apiKey, '');
    assert.equal(lockedRead.webSearch?.apiKey, '');

    // Wrong passphrase fails
    const badUnlock = await unlockAiVault('bad-pass');
    assert.equal(badUnlock.ok, false);

    // Correct passphrase restores all keys losslessly
    const okUnlock = await unlockAiVault('vault-pass-2026');
    assert.equal(okUnlock.ok, true);
    if (okUnlock.ok) {
      assert.equal(okUnlock.config.profiles[0].apiKey, 'sk-chat-plain-999999');
      assert.equal(okUnlock.config.webSearch?.apiKey, 'tvly-secret-search-888');
    }

    await disableAiVaultEncryption();
    assert.equal(isAiVaultLocked(), false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 3: GRE/GMAT 8D Diagnostics, ACV Share Exports, exam_coach & UX Invariants
// ─────────────────────────────────────────────────────────────────────────────

test('V21-8: GRE/GMAT 8D Exam Diagnostics computes cliff, pacing, answer-changes, confidence & 3-step prescription', () => {
  const mkQ = (
    id: string,
    diff: 2 | 4 | 6 | 8 | 10,
    assess: CompiledQuestion['assessmentType'],
    conceptId: string,
    estSec = 60,
  ): CompiledQuestion => ({
    id,
    examId: 'ex-1',
    courseId: 'demo',
    type: 'single_choice',
    marks: 2,
    estimatedSec: estSec,
    cognitiveLevel: diff >= 7 ? 'analysis' : 'understanding',
    difficultyScore: diff,
    assessmentType: assess,
    conceptIds: [conceptId],
    stemHtml: `<p>${id}</p>`,
    stemPlain: id,
    options: [
      { key: 'A', html: 'A', plainText: 'A', rationaleHtml: 'r' },
      { key: 'B', html: 'B', plainText: 'B', rationaleHtml: 'r' },
    ],
    answer: ['B'],
    explanationHtml: '<p>exp</p>',
    hints: [],
  });

  const questions = [
    mkQ('q1', 2, 'concept_definition', 'c1', 60),
    mkQ('q2', 4, 'boundary_discrimination', 'c1', 60),
    mkQ('q3', 6, 'calculation_trace', 'c2', 60),
    mkQ('q4', 8, 'calculation_trace', 'c2', 60),
    mkQ('q5', 10, 'logical_inference', 'c3', 60),
    mkQ('q6', 10, 'logical_inference', 'c3', 60),
  ];

  const responses: Record<string, QuestionResponse> = {
    // q1: fast_right, sure, changed A -> B (wrong_to_right)
    q1: {
      questionId: 'q1',
      selectedKeys: ['B'],
      isCorrect: true,
      earnedMarks: 2,
      timeSpentSec: 40,
      confidence: 'sure',
      answerChanges: [{ atMs: 1000, from: ['A'], to: ['B'] }],
    },
    // q2: fast_right, guess (lucky guess!)
    q2: {
      questionId: 'q2',
      selectedKeys: ['B'],
      isCorrect: true,
      earnedMarks: 2,
      timeSpentSec: 45,
      confidence: 'guess',
    },
    // q3: slow_wrong (>1.5x time sink!), sure (HIGH-RISK BLINDSPOT!), changed B -> A (right_to_wrong)
    q3: {
      questionId: 'q3',
      selectedKeys: ['A'],
      isCorrect: false,
      earnedMarks: 0,
      timeSpentSec: 120,
      confidence: 'sure',
      answerChanges: [{ atMs: 2000, from: ['B'], to: ['A'] }],
    },
    // q4: fast_wrong, unsure
    q4: {
      questionId: 'q4',
      selectedKeys: ['A'],
      isCorrect: false,
      earnedMarks: 0,
      timeSpentSec: 30,
      confidence: 'unsure',
    },
    // q5: slow_wrong, sure (high-risk blindspot)
    q5: {
      questionId: 'q5',
      selectedKeys: ['A'],
      isCorrect: false,
      earnedMarks: 0,
      timeSpentSec: 110,
      confidence: 'sure',
    },
    // q6: slow_wrong, guess
    q6: {
      questionId: 'q6',
      selectedKeys: ['A'],
      isCorrect: false,
      earnedMarks: 0,
      timeSpentSec: 100,
      confidence: 'guess',
    },
  };

  const mockCourse = {
    meta: {
      id: 'demo',
      code: 'CS321',
      title: { en: 'Demo', zh: '演示' },
      description: { en: 'D', zh: '描' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules: [],
    exams: [{ id: 'ex-1', courseId: 'demo', title: 'Test', modeDefault: 'exam', timeLimitMinutes: 10, passingPercent: 70, totalMarks: 12, questions }],
    concepts: {
      c1: { concept: { type: 'concept', id: 'c1', moduleId: 'm1', titleEn: 'C1', titleZh: '概念1', priority: 'core', prereqs: [], enHtml: '', zhHtml: '', plainTextEn: 'Text 1', plainTextZh: '文本1', clozeItems: [] }, moduleTitle: { en: 'M1', zh: 'M1' }, relatedComparisons: [], relatedQuestionIds: [] },
      c2: { concept: { type: 'concept', id: 'c2', moduleId: 'm1', titleEn: 'C2', titleZh: '概念2', priority: 'core', prereqs: [], enHtml: '', zhHtml: '', plainTextEn: 'Text 2', plainTextZh: '文本2', clozeItems: [] }, moduleTitle: { en: 'M1', zh: 'M1' }, relatedComparisons: [], relatedQuestionIds: [] },
      c3: { concept: { type: 'concept', id: 'c3', moduleId: 'm1', titleEn: 'C3', titleZh: '概念3', priority: 'core', prereqs: [], enHtml: '', zhHtml: '', plainTextEn: 'Text 3', plainTextZh: '文本3', clozeItems: [] }, moduleTitle: { en: 'M1', zh: 'M1' }, relatedComparisons: [], relatedQuestionIds: [] },
    },
    glossary: {},
    searchDocs: [],
  } as unknown as CompiledCourse;

  const diag = computeExamDiagnostics({
    examId: 'ex-1',
    title: 'Midterm Mock',
    course: mockCourse,
    questions,
    responses,
    elapsedSec: 445,
    passingPercent: 70,
    getConceptStatus: () => 'level_3',
    fsrsCards: [],
  });

  assert.equal(diag.scorePct, 33);
  assert.equal(diag.difficultyCliff?.detected, true);
  assert.equal(diag.pacing.timeSinks.length, 3);
  assert.equal(diag.pacing.endCollapseDetected, true);
  assert.equal(diag.quadrants.counts.fast_right, 2);
  assert.equal(diag.quadrants.counts.fast_wrong, 1);
  assert.equal(diag.quadrants.counts.slow_wrong, 3);
  assert.equal(diag.answerChangeAudit.wrongToRight, 1);
  assert.equal(diag.answerChangeAudit.rightToWrong, 1);
  assert.equal(diag.confidenceCalibration.highRiskBlindspots.length, 2);
  assert.equal(diag.confidenceCalibration.luckyGuesses.length, 1);
  // c3: q5(highRisk=3 + slowWrong=2 + timeSink=1.5) + q6(slowWrong=2 + timeSink=1.5) = 10.0 -> #1
  // c2: q3(highRisk=3 + slowWrong=2 + timeSink=1.5) + q4(fastWrong=1.5) = 8.0 -> #2
  assert.equal(diag.conceptMatrix[0].conceptId, 'c3');
  assert.equal(diag.conceptMatrix[0].remediationPriority, 10);
  assert.equal(diag.conceptMatrix[1].conceptId, 'c2');
  assert.equal(diag.conceptMatrix[1].remediationPriority, 8);
  assert.ok(diag.prescription.step2TopConcepts.length >= 2);

  // ACV Exports + Privacy Redaction + Strict CSP HTML + Zero-Key Coach Prompt
  const svg45 = buildShareCardSvg(diag, { skin: 'onyx', layout: 'card_4_5', redactSensitive: true, locale: 'zh-CN', courseCode: 'CS321' });
  assert.equal(svg45.width, 900);
  assert.equal(svg45.height, 1125);
  assert.ok(!svg45.svg.includes('CS321'), 'redacted share SVG must hide course code');
  assert.ok(!svg45.svg.includes('Midterm Mock'), 'redacted share SVG must hide exam title');

  const html = buildStandaloneExamReportHtml(diag, { skin: 'ivory', layout: 'scroll', redactSensitive: true, locale: 'en' });
  assert.ok(html.includes("Content-Security-Policy"));
  assert.ok(html.includes("default-src 'none'"));

  const md = buildExamReportMarkdown(diag, { redactSensitive: false, locale: 'zh-CN', courseCode: 'CS321' });
  assert.ok(md.includes('CS321'));
  assert.ok(md.includes('换答案审计'));

  const jsonPack = buildSanitizedExamDiagnosticsJson(diag, mockCourse, { redactSensitive: false });
  assert.ok(jsonPack.includes('scholarkit-exam-diagnostics-v4.2'));
  assert.ok(!jsonPack.includes('apiKey'));

  const coachPrompt = buildExamCoachPrompt(diag, mockCourse, { locale: 'zh-CN', dueFsrsCount: 12, daysUntilExam: 5 });
  assert.ok(coachPrompt.includes('exam_coach'));
  assert.ok(coachPrompt.includes('距离正式考试：5 天'));
});

test('V21-9: exam_coach registered without breaking 6-agent core invariant, 22 jargon mappings & UX bug fixes verified', async () => {
  assert.equal(CORE_EXPERT_AGENT_IDS.length, 6);
  const coach = getPromptModeById('exam_coach');
  assert.equal(coach.id, 'exam_coach');
  assert.ok(ALL_BUILT_IN_AGENTS.some((a) => a.id === 'exam_coach'));

  assert.equal(JARGON_PLAIN_MAP.length, 22);
  assert.equal(formatUxTerm('fsrs', 'standard', 'zh-CN'), '智能记忆复习');
  assert.equal(formatUxTerm('fsrs', 'advanced', 'zh-CN'), 'FSRS 间隔重复');

  const root = process.cwd();
  const [appShellSrc, workbenchSrc, appearanceSrc, i18nSrc] = await Promise.all([
    fs.readFile(path.join(root, 'src/components/shell/AppShell.tsx'), 'utf8'),
    fs.readFile(path.join(root, 'src/components/exam/ExamWorkbench.tsx'), 'utf8'),
    fs.readFile(path.join(root, 'src/components/shell/AppearanceDialog.tsx'), 'utf8'),
    fs.readFile(path.join(root, 'src/lib/i18n.ts'), 'utf8'),
  ]);

  // 1. Topbar UI locale toggle uses Globe instead of duplicate Languages icon
  const localeBtnIdx = appShellSrc.indexOf('data-testid="ui-locale-toggle"');
  const localeSnippet = appShellSrc.slice(localeBtnIdx, localeBtnIdx + 650);
  assert.ok(localeSnippet.includes('<Globe '), 'ui-locale-toggle must use Globe icon');
  assert.ok(!localeSnippet.includes('<Languages '), 'ui-locale-toggle must not duplicate Languages icon');

  // 2. ExamWorkbench mobile mode switcher is NOT hidden with `hidden md:inline-flex`
  const switcherIdx = workbenchSrc.indexOf('data-testid="exam-mode-switcher"');
  const switcherSnippet = workbenchSrc.slice(switcherIdx - 40, switcherIdx + 200);
  assert.ok(!switcherSnippet.includes('hidden md:inline-flex'), 'Exam mode switcher must be visible on mobile');

  // 3. Scratchpad & AppearanceDialog & i18n previews have zero DB/CS hardcoding
  assert.ok(!workbenchSrc.includes('calculate LSNs'), 'Scratchpad must not hardcode LSN');
  assert.ok(!workbenchSrc.includes('T1 -> T2'), 'Scratchpad must not hardcode T1 -> T2');
  assert.ok(!appearanceSrc.includes('Aa Study Notes · ACID'), 'Appearance preview must not hardcode ACID');
  assert.ok(!i18nSrc.includes('SELECT sid, AVG(score)'), 'i18n code preview must not hardcode SQL');

  // 3b. Studio index.html has zero inline <script> blocks (100% strict CSP script-src 'self' compliant)
  const studioIndexHtml = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  assert.ok(studioIndexHtml.includes('<script src="/theme-init.js"></script>'), 'index.html must load external theme-init.js');
  assert.ok(!/<script(?:\s+[^>]*)?>\s*[^<\s]/i.test(studioIndexHtml), 'index.html must not contain inline scripts under strict CSP');

  // 4. Optional deploy-cloudflare.ps1 strict CSP check when env var is set
  const deployPath = process.env.SCHOLARKIT_WORKER_DEPLOY_SCRIPT?.trim();
  if (deployPath) {
    const ps1 = await fs.readFile(deployPath, 'utf8');
    assert.ok(ps1.includes("script-src 'self'"), 'Cloudflare _headers must include script-src self');
    assert.ok(ps1.includes("frame-ancestors 'none'"), 'Cloudflare _headers must include frame-ancestors none');
    assert.ok(ps1.includes("form-action 'self'"), 'Cloudflare _headers must include form-action self');
  }
});
