import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledCourse, MasteryStatus } from '../packages/schema/index';
import {
  createDefaultAiConfig,
  normalizeAiConfig,
  type AiProfile,
} from '../src/engine/ai-config';
import {
  applyDialLevelToProfile,
  formatThinkingParamPreview,
  profileToDialLevel,
  resolveThinkingCapability,
} from '../src/engine/ai-thinking';
import {
  ALL_BUILT_IN_AGENTS,
  BUILT_IN_PROMPT_MODES,
  CORE_EXPERT_AGENT_IDS,
  MOUNTABLE_AI_SKILLS,
  composeAgentAndSkillsInstruction,
  getPromptModeById,
  parseLeadingSlashSkills,
} from '../src/engine/ai-prompts';
import {
  buildTrackALearnerProfile,
  computeTokenJaccard,
  inferPreferenceSlot,
  runTrackBMemoryPipeline,
  verifyQuoteInUserMessages,
  type AiMemoryDraft,
} from '../src/engine/ai-memory';
import { buildAiRagContext } from '../src/engine/ai-rag';
import { BilingualSearchEngine } from '../src/engine/search';
import {
  GLOBAL_MEMORY_COURSE_ID,
  mergeProgressSnapshots,
  type AiMemoryRecord,
  type ProgressImportSnapshot,
  type ProgressSnapshot,
} from '../src/engine/db';

function makeProfile(overrides: Partial<AiProfile> = {}): AiProfile {
  const base = createDefaultAiConfig().profiles[0];
  return { ...base, ...overrides };
}

function makeMiniCourse(): CompiledCourse {
  return {
    meta: {
      id: 'w1-test',
      code: 'CS321',
      title: { zh: '数据库系统', en: 'Database Systems' },
      subtitle: { zh: '测试课程', en: 'Test Course' },
      description: { zh: '测试描述', en: 'Test Description' },
      defaultLanguageMode: 'bilingual',
      modules: ['m1'],
      exams: [],
      tags: [],
    },
    modules: [
      {
        meta: {
          id: 'm1',
          order: 1,
          title: { zh: '事务恢复', en: 'Recovery' },
          summary: { zh: '恢复机制', en: 'Recovery mechanisms' },
          estimatedMinutes: 30,
          keyTakeaways: [],
        },
        toc: [],
        blocks: [],
        conceptIds: ['c-acid', 'c-wal', 'c-aries'],
        glossaryTermIds: [],
        rawMarkdown: '',
      },
    ],
    exams: [],
    concepts: {
      'c-acid': {
        concept: {
          type: 'concept',
          id: 'c-acid',
          moduleId: 'm1',
          titleEn: 'ACID Properties',
          titleZh: 'ACID 特性',
          priority: 'core',
          prereqs: [],
          tags: ['acid'],
          enHtml: '<p>Atomicity, Consistency, Isolation, Durability.</p>',
          zhHtml: '<p>原子性、一致性、隔离性、持久性。</p>',
          plainTextEn: 'Atomicity Consistency Isolation Durability',
          plainTextZh: '原子性 一致性 隔离性 持久性',
          clozes: [],
          relatedQuestionIds: [],
        },
        moduleTitle: { zh: '事务恢复', en: 'Recovery' },
        relatedQuestionIds: [],
      },
      'c-wal': {
        concept: {
          type: 'concept',
          id: 'c-wal',
          moduleId: 'm1',
          titleEn: 'Write-Ahead Logging',
          titleZh: '预写日志 WAL',
          priority: 'core',
          prereqs: ['c-acid'],
          tags: ['wal'],
          enHtml: '<p>Log records must be flushed before dirty pages.</p>',
          zhHtml: '<p>脏页刷盘前必须先将日志落盘。</p>',
          plainTextEn: 'Log records must be flushed before dirty pages',
          plainTextZh: '脏页刷盘前必须先将日志落盘',
          clozes: [],
          relatedQuestionIds: [],
        },
        moduleTitle: { zh: '事务恢复', en: 'Recovery' },
        relatedQuestionIds: [],
      },
      'c-aries': {
        concept: {
          type: 'concept',
          id: 'c-aries',
          moduleId: 'm1',
          titleEn: 'ARIES Recovery',
          titleZh: 'ARIES 恢复算法',
          priority: 'core',
          prereqs: ['c-wal'],
          tags: ['aries'],
          enHtml: '<p>Analysis, Redo, Undo three phases.</p>',
          zhHtml: '<p>分析、重做、撤销三阶段。</p>',
          plainTextEn: 'Analysis Redo Undo three phases',
          plainTextZh: '分析 重做 撤销 三阶段',
          clozes: [],
          relatedQuestionIds: [],
        },
        moduleTitle: { zh: '事务恢复', en: 'Recovery' },
        relatedQuestionIds: [],
      },
    },
    glossary: [],
    searchDocs: [],
  };
}

test('W1-1: Thinking capability auto-detection, disable guards, and 6-level dial mapping', () => {
  // 1. Configurable budget (SiliconFlow DeepSeek-V3.2 / Claude 3.7 / Gemini 2.5)
  const sfProfile = makeProfile({
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.com/v1',
    model: 'deepseek-ai/DeepSeek-V3.2',
  });
  const sfCap = resolveThinkingCapability(sfProfile);
  assert.equal(sfCap.tier, 'configurable_budget');
  assert.equal(sfCap.disabled, false);
  assert.equal(sfCap.supportsOff, true);

  const highProfile = applyDialLevelToProfile(sfProfile, 'high', sfCap);
  assert.equal(highProfile.thinkingMode, 'enabled');
  assert.equal(highProfile.thinkingBudget, 16384);
  assert.equal(profileToDialLevel(highProfile, sfCap), 'high');
  assert.match(formatThinkingParamPreview(highProfile, sfCap, false), /16384/);

  const offProfile = applyDialLevelToProfile(highProfile, 'off', sfCap);
  assert.equal(offProfile.thinkingMode, 'disabled');
  assert.equal(profileToDialLevel(offProfile, sfCap), 'off');

  // 2. Configurable effort (OpenAI o3 cannot turn off; GPT-5 can)
  const o3Profile = makeProfile({ provider: 'openai-responses', model: 'o3-mini' });
  const o3Cap = resolveThinkingCapability(o3Profile);
  assert.equal(o3Cap.tier, 'configurable_effort');
  assert.equal(o3Cap.disabled, false);
  assert.equal(o3Cap.supportsOff, false);
  assert.ok(!o3Cap.allowedLevels.includes('off'));

  // 3. Always-on fixed (DeepSeek-R1)
  const r1Profile = makeProfile({ model: 'deepseek-ai/DeepSeek-R1' });
  const r1Cap = resolveThinkingCapability(r1Profile);
  assert.equal(r1Cap.tier, 'always_on_fixed');
  assert.equal(r1Cap.disabled, true);

  // 4. Unsupported non-reasoning (gpt-4o-mini / claude-3-haiku)
  const miniProfile = makeProfile({ model: 'gpt-4o-mini' });
  const miniCap = resolveThinkingCapability(miniProfile);
  assert.equal(miniCap.tier, 'unsupported');
  assert.equal(miniCap.disabled, true);
  // Attempting to apply dial level to disabled model is a no-op
  assert.deepEqual(applyDialLevelToProfile(miniProfile, 'max', miniCap), miniProfile);

  // 5. Manual `reasoning` tag override unlocks custom gateway models
  const customGwProfile = makeProfile({
    baseUrl: 'https://my-gateway.example/v1',
    model: 'corp-custom-v2',
  });
  assert.equal(resolveThinkingCapability(customGwProfile).disabled, true);
  const unlockedCap = resolveThinkingCapability(customGwProfile, {
    id: 'corp-custom-v2',
    capabilities: ['reasoning'],
  });
  assert.equal(unlockedCap.disabled, false);
});

test('W1-2: 6 core expert agents, style sliders, 6 mountable skills, and leading /slash parser', () => {
  assert.equal(BUILT_IN_PROMPT_MODES.length, 7);
  assert.equal(CORE_EXPERT_AGENT_IDS.length, 6);
  for (const id of CORE_EXPERT_AGENT_IDS) {
    assert.ok(ALL_BUILT_IN_AGENTS.some((m) => m.id === id), `Missing agent ${id}`);
  }
  assert.equal(MOUNTABLE_AI_SKILLS.length, 6);

  const parsed = parseLeadingSlashSkills('/cite /compare /draw 对比 2PC 和 3PC');
  assert.deepEqual(parsed.skillIds, ['cite', 'compare', 'draw']);
  assert.equal(parsed.cleanedQuery, '对比 2PC 和 3PC');

  // Unknown leading slash is left untouched
  const unknown = parseLeadingSlashSkills('/unknowncmd explain WAL');
  assert.deepEqual(unknown.skillIds, []);
  assert.equal(unknown.cleanedQuery, '/unknowncmd explain WAL');

  const mode = getPromptModeById('code_architect');
  const composedDefault = composeAgentAndSkillsInstruction(mode, {
    conciseness: 2,
    rigor: 2,
    analogy: 2,
  });
  assert.equal(composedDefault, mode.systemInstruction);

  const composedRich = composeAgentAndSkillsInstruction(
    mode,
    { conciseness: 1, rigor: 3, analogy: 3 },
    ['cite', 'pitfall'],
  );
  assert.match(composedRich, /极简/);
  assert.match(composedRich, /严格形式化/);
  assert.match(composedRich, /\[S#\]/);
  assert.match(composedRich, /\/pitfall/);
});

test('W1-3: Track A <=350-char learner profile stays in turn_context and preserves KV-cache systemPrompt', () => {
  const course = makeMiniCourse();
  const statusMap: Record<string, MasteryStatus> = {
    'c-acid': 'level_5',
    'c-wal': 'level_2',
    'c-aries': 'level_1',
  };

  const profileXml = buildTrackALearnerProfile({
    course,
    focusConceptIds: ['c-aries'],
    getConceptStatus: (cid) => statusMap[cid] ?? 'unassessed',
    wrongItems: [
      {
        id: 'w1-test:e1:q1',
        courseId: 'w1-test',
        examId: 'e1',
        questionId: 'q1',
        conceptIds: ['c-wal'],
        wrongCount: 2,
        lastTriggeredAt: '2026-12-20T00:00:00.000Z',
        resolved: false,
      },
    ],
    fsrsCards: [],
  });

  assert.ok(profileXml.startsWith('<learner_profile>'));
  assert.ok(profileXml.endsWith('</learner_profile>'));
  assert.ok(profileXml.length <= 350, `Expected <=350 chars, got ${profileXml.length}`);
  assert.match(profileXml, /ACID 特性/);
  assert.match(profileXml, /预写日志 WAL/);

  const engine = new BilingualSearchEngine([]);
  const rag = buildAiRagContext({
    course,
    searchEngine: engine,
    userQuery: '解释 ARIES 恢复三阶段',
    seed: { conceptId: 'c-aries' },
    enableNoteRag: true,
    getConceptStatus: (cid) => statusMap[cid] ?? 'unassessed',
  });

  const rag2 = buildAiRagContext({
    course,
    searchEngine: engine,
    userQuery: '解释 ARIES 恢复三阶段',
    seed: { conceptId: 'c-aries' },
    enableNoteRag: true,
    getConceptStatus: () => 'level_5',
  });

  // Track A dynamic learner profile MUST live in turnContextBlock and NEVER mutate KV-stable systemPrompt
  assert.equal(rag.systemPrompt, rag2.systemPrompt);
  assert.ok(!rag.systemPrompt.includes('已掌握可类比锚点'));
  assert.ok(!rag.systemPrompt.includes('当前薄弱卡点'));
  assert.ok(rag.turnContextBlock.includes('<learner_profile>'));
  assert.ok(rag.turnContextBlock.includes('当前薄弱卡点'));
});

test('W1-4: Track B unified pipeline enforces PII firewall, quote verification, Jaccard dedup, slot conflict, and unpinned safety', () => {
  const userUtterances = [
    '以后讲解请优先先给通俗类比，再写严格公式，英文术语要保留。',
    '我老是把 STEAL 和 NO-FORCE 的刷盘时机搞混。',
  ];

  assert.equal(
    verifyQuoteInUserMessages('优先先给通俗类比，再写严格公式', userUtterances),
    true,
  );
  assert.equal(
    verifyQuoteInUserMessages('我从来没说过想学量子力学', userUtterances),
    false,
  );
  assert.ok(
    computeTokenJaccard('STEAL 和 NO-FORCE 容易搞混', 'STEAL 和 NO-FORCE 很容易搞混') >= 0.72,
  );
  assert.equal(inferPreferenceSlot('偏好双语', '保留英文术语'), 'language_ratio');

  const existingMemories: AiMemoryRecord[] = [
    {
      id: 'mem-old-style',
      courseId: GLOBAL_MEMORY_COURSE_ID,
      kind: 'preference',
      title: '旧讲解风格',
      content: '以前喜欢直接看严格推导，不要生活类比',
      conceptIds: [],
      tags: [],
      preferenceSlot: 'explanation_style',
      pinned: false,
      enabled: true,
      useCount: 1,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'mem-pinned-lang',
      courseId: GLOBAL_MEMORY_COURSE_ID,
      kind: 'preference',
      title: '置顶双语硬偏好',
      content: '保持中英双语和英文术语',
      conceptIds: [],
      tags: [],
      preferenceSlot: 'language_ratio',
      pinned: true,
      enabled: true,
      useCount: 5,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'mem-dup',
      courseId: 'w1-test',
      kind: 'misconception',
      title: 'STEAL 与 NO-FORCE 混淆',
      content: '容易把 STEAL 和 NO-FORCE 的刷盘时机搞混',
      conceptIds: ['c-wal'],
      tags: [],
      pinned: false,
      enabled: true,
      useCount: 0,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];

  const rawDrafts: AiMemoryDraft[] = [
    // 1. Secret / PII -> MUST be rejected
    {
      kind: 'exam_focus',
      courseId: 'w1-test',
      title: '泄露密钥测试',
      content: '我的 API key 是 sk-proj-1234567890abcdefghij123456',
      conceptIds: [],
      tags: [],
      sourceQuote: '以后讲解请优先先给通俗类比',
      pinned: true,
    },
    // 2. Hallucinated quote -> MUST be rejected
    {
      kind: 'misconception',
      courseId: 'w1-test',
      title: '编造薄弱点',
      content: '学生说完全不会 B+ 树分裂',
      conceptIds: [],
      tags: [],
      sourceQuote: '我完全不会 B+ 树节点分裂算法',
      pinned: false,
    },
    // 3. Duplicate against existing mem-dup (Jaccard >= 0.72) -> MUST be skipped
    {
      kind: 'misconception',
      courseId: 'w1-test',
      title: 'STEAL 与 NO-FORCE 混淆',
      content: '容易把 STEAL 和 NO-FORCE 的刷盘时机搞混',
      conceptIds: ['c-wal'],
      tags: [],
      sourceQuote: '老是把 STEAL 和 NO-FORCE 的刷盘时机搞混',
      pinned: false,
    },
    // 4. Same slot as pinned preference -> MUST NOT clobber pinned preference
    {
      kind: 'preference',
      courseId: GLOBAL_MEMORY_COURSE_ID,
      title: '英文术语要求',
      content: '讲解时保留英文术语与双语对照',
      conceptIds: [],
      tags: [],
      sourceQuote: '英文术语要保留',
      pinned: true,
    },
    // 5. Valid preference updating unpinned explanation_style slot -> accepted with replacesMemoryId & pinned: false
    {
      kind: 'preference',
      courseId: GLOBAL_MEMORY_COURSE_ID,
      title: '先类比后公式',
      content: '希望先用通俗费曼类比建立直觉，再给严格公式',
      conceptIds: [],
      tags: ['费曼'],
      sourceQuote: '优先先给通俗类比，再写严格公式',
      pinned: true, // pipeline MUST force false!
    },
  ];

  const result = runTrackBMemoryPipeline(rawDrafts, {
    userMessages: userUtterances,
    existingMemories,
  });

  assert.equal(result.rejectedSecretOrPii, 1);
  assert.equal(result.rejectedUnverifiedQuote, 1);
  assert.equal(result.skippedDuplicates, 2); // duplicate + pinned-slot protection
  assert.equal(result.accepted.length, 1);
  assert.equal(result.accepted[0].pinned, false);
  assert.equal(result.accepted[0].origin, 'auto_distilled');
  assert.equal(result.accepted[0].replacesMemoryId, 'mem-old-style');
  assert.equal(result.accepted[0].preferenceSlot, 'explanation_style');
});

test('W1-5: Split privacy slices (ai_memories vs prompt_presets) & AiConfig autoDistill defaults', () => {
  const cfg = createDefaultAiConfig();
  assert.equal(cfg.autoDistillEnabled, false);
  assert.equal(cfg.autoDistillMemoryMode, 'staging');
  const autoSafeCfg = normalizeAiConfig({
    ...cfg,
    autoDistillMemoryMode: 'auto_safe',
  });
  assert.equal(autoSafeCfg.autoDistillMemoryMode, 'auto_safe');

  const current: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-12-29T00:00:00.000Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    aiMemories: [
      {
        id: 'keep-private-mem',
        courseId: 'w1-test',
        kind: 'misconception',
        title: 'Private Memory',
        content: 'Do not wipe when importing prompt_presets only',
        conceptIds: [],
        tags: [],
        pinned: false,
        enabled: true,
        useCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    userSettings: [
      {
        key: 'prompt_preset:old',
        scope: 'global',
        kind: 'prompt_preset',
        updatedAt: '2026-12-29T00:00:00.000Z',
        valueJson: '{"id":"old","label":"Old","systemInstruction":"Old"}',
      },
    ],
  };

  // Import ONLY prompt_presets -> aiMemories MUST remain intact
  const incomingPresetsOnly: ProgressImportSnapshot = {
    schemaVersion: 1,
    includedSections: ['prompt_presets'],
    userSettings: [
      {
        key: 'prompt_preset:shared',
        scope: 'global',
        kind: 'prompt_preset',
        updatedAt: '2026-12-30T00:00:00.000Z',
        valueJson: '{"id":"shared","label":"Shared","systemInstruction":"Shared"}',
      },
    ],
  };

  const { merged, appliedSections } = mergeProgressSnapshots(current, incomingPresetsOnly);
  assert.deepEqual(appliedSections, ['prompt_presets']);
  assert.deepEqual(
    merged.aiMemories?.map((m) => m.id),
    ['keep-private-mem'],
  );
  assert.deepEqual(
    merged.userSettings?.map((s) => s.key),
    ['prompt_preset:shared'],
  );
});

test('W1-6: SelectionAskBar zero auto-submit invariant and split offline/AI groups', () => {
  const selectionBarPath = path.resolve(
    process.cwd(),
    'src/components/ai/SelectionAskBar.tsx',
  );
  const src = fs.readFileSync(selectionBarPath, 'utf8');
  assert.ok(src.includes('selection-offline-group'));
  assert.ok(src.includes('selection-ai-prefill-group'));
  assert.ok(src.includes('selection-offline-note'));
  assert.ok(src.includes('selection-offline-cloze'));
  assert.ok(!/autoSubmit\s*:\s*true/.test(src), 'SelectionAskBar must NEVER set autoSubmit: true');
  assert.ok(src.includes('autoSubmit: false'));
});
