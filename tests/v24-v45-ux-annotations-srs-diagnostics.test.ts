import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hydrateStudioBundle, type SerializedStudioBundle } from '@schema/bundle-codec';
import type { CompiledCourse, CompiledExam, CompiledQuestion, StudioBundle } from '@schema/index';
import {
  buildLegacyNoteAnnotationId,
  FSRS_SETTING_KINDS,
  mergeConceptAnnotations,
  mergeProgressSnapshots,
  migrateLegacyConceptNote,
  type ConceptAnnotationRecord,
  type ConceptProgressRecord,
  type ExamAttemptRecord,
  type ProgressSnapshot,
  type StoredFsrsCard,
} from '../src/engine/db';
import { createInitialFsrsCard, serializeCard } from '../src/engine/fsrs';
import { DEFAULT_SELECTION_ACTIONS } from '../src/engine/selection-actions';
import { ALL_BUILT_IN_AGENTS, extractMnemonicBlock } from '../src/engine/ai-prompts';
import { ROOT_OWNED_SETTING_KINDS } from '../src/engine/local-file-mount';
import {
  clearPopoverStack,
  getPopoverStackSnapshot,
  getTopPopoverLayerId,
  pushPopoverLayer,
} from '../src/lib/popover-stack';
import { resolveNextRovingTabId } from '../src/hooks/useRovingTabs';
import {
  formatRemainingExamTime,
  getDaysUntilExam,
  getRemainingHoursUntilExam,
  isLegacyDateOnlyExam,
  parseExamDateTimeMs,
} from '../src/lib/exam-sprint';
import {
  computeAdaptiveSchedule,
  evaluateSafeSrsFormulaHours,
  resolveExamHorizonPhase,
  validateCustomFormulaSandbox,
} from '../src/lib/srs-formula';
import {
  applyConceptCasRollback,
  computeUpdatedCardStreaks,
  DEFAULT_SRS_AUTOMATION_RULES,
  evaluateSrsAutomationRules,
  getLogicalStudyDayYmd,
} from '../src/lib/srs-automation-rules';
import {
  computeMergedDecorationSpans,
  findContextualMatchRange,
  resolveAnchorForLangSide,
} from '../src/lib/text-decorations';
import {
  computeCrossDimStudyInsights,
  computeD6PriorityScore,
  computeObjectiveVsSubjectiveMatrix,
  isSubjectiveResponseGraded,
} from '../src/lib/exam-diagnostics';
import {
  buildAnalyticsDemoDataset,
  DEMO_SUBJECTIVE_PAPER_ID,
  enrichCourseForAnalyticsDemo,
} from '../src/demo/analytics-mock-data';
import { setDemoSandboxMemoryOnly } from '../src/engine/local-file-mount';
import {
  loadDailyNewStudiedCount,
  updateDailyNewStudiedCount,
} from '../src/lib/fsrs-session';

const ROOT = process.cwd();
const BUNDLE_PATH = path.resolve(ROOT, 'src/generated/studio-bundle.json');
const studioData = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8')) as
  | StudioBundle
  | SerializedStudioBundle;
const baseCourse = hydrateStudioBundle(studioData).courses[0];

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeCard(overrides: Partial<StoredFsrsCard> = {}): StoredFsrsCard {
  const now = new Date('2026-05-01T10:00:00Z');
  const fsrs = createInitialFsrsCard(now);
  return {
    id: 'course:concept:c1',
    courseId: 'course',
    cardType: 'concept',
    refId: 'c1',
    conceptId: 'c1',
    moduleId: 'm1',
    title: 'Test Card',
    frontHtml: '<p>Front</p>',
    backHtml: '<p>Back</p>',
    dueAt: now.getTime(),
    reps: 0,
    lapses: 0,
    cardJson: serializeCard(fsrs),
    updatedAt: now.toISOString(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// V24-1: T1 + T2 + T3 (Floating Filter, Graph Isolation & Plain Chinese Copy)
// ---------------------------------------------------------------------------

test('V24-1: T1/T2/T3 Portal floating filter, graph isolation guards & plain Chinese copy', () => {
  const unifiedPopoverSrc = readSrc('src/components/ui/unified-filter-popover.tsx');
  assert.ok(unifiedPopoverSrc.includes('createPortal'), 'UnifiedFilterPopover must render floating layer via Portal');
  assert.ok(unifiedPopoverSrc.includes('sk-drawer-aware-fixed-top'), 'UnifiedFilterPopover desktop floating layer must respect drawer width');
  assert.ok(unifiedPopoverSrc.includes('data-sk-popover='), 'UnifiedFilterPopover must carry popover guard');
  assert.ok(unifiedPopoverSrc.includes('PopoverOwnerContext'), 'UnifiedFilterPopover must expose PopoverOwnerContext for nested portals');

  const multiSelectSrc = readSrc('src/components/ui/searchable-multi-select.tsx');
  assert.ok(multiSelectSrc.includes('createPortal'), 'SearchableMultiSelect must render dropdown via Portal');
  assert.ok(multiSelectSrc.includes('--z-nested-popover'), 'SearchableMultiSelect must use --z-nested-popover z-index layer');

  const filterSrc = readSrc('src/components/study/ConceptFilterBar.tsx');
  const usesUnifiedPopover = filterSrc.includes('UnifiedFilterPopover');
  assert.ok(
    usesUnifiedPopover || filterSrc.includes('createPortal'),
    'ConceptFilterBar must render floating layer via UnifiedFilterPopover or direct Portal',
  );
  assert.ok(
    usesUnifiedPopover || filterSrc.includes('sk-drawer-aware-fixed-top'),
    'Desktop floating filter must respect drawer width',
  );
  assert.ok(
    usesUnifiedPopover || filterSrc.includes('data-sk-popover='),
    'Floating filter must carry popover guard',
  );

  // Verify popover-stack LIFO ordering & roving tabs keyboard navigation
  clearPopoverStack();
  const closedOrder: string[] = [];
  const offParent = pushPopoverLayer('filter-parent', () => closedOrder.push('filter-parent'));
  const offNested = pushPopoverLayer('nested-multiselect', () => closedOrder.push('nested-multiselect'));
  assert.equal(getTopPopoverLayerId(), 'nested-multiselect');
  assert.deepEqual(getPopoverStackSnapshot(), ['filter-parent', 'nested-multiselect']);
  offNested();
  assert.equal(getTopPopoverLayerId(), 'filter-parent');
  offParent();
  assert.equal(getTopPopoverLayerId(), null);

  const rovingItems = [
    { id: 'tab-a' },
    { id: 'tab-b', disabled: true },
    { id: 'tab-c' },
  ] as const;
  assert.equal(resolveNextRovingTabId(rovingItems, 'tab-a', 'ArrowRight'), 'tab-c');
  assert.equal(resolveNextRovingTabId(rovingItems, 'tab-c', 'ArrowRight'), 'tab-a');
  assert.equal(resolveNextRovingTabId(rovingItems, 'tab-c', 'Home'), 'tab-a');
  assert.equal(resolveNextRovingTabId(rovingItems, 'tab-a', 'End'), 'tab-c');

  const tokensSrc = readSrc('src/styles/tokens.css');
  assert.ok(tokensSrc.includes('--sk-topbar-h: 3rem'), 'tokens.css must define --sk-topbar-h');
  assert.ok(tokensSrc.includes('--z-filter-popover: 45'), 'tokens.css must define z-index hierarchy');
  assert.ok(tokensSrc.includes('--z-selection-bar: 46'), 'tokens.css must define --z-selection-bar: 46');
  assert.ok(tokensSrc.includes('--z-nested-popover: 48'), 'tokens.css must define --z-nested-popover: 48');
  const v45CssStart = tokensSrc.indexOf('.sk-ann-wave');
  assert.ok(v45CssStart > 0, 'tokens.css must define .sk-ann-wave wavy underline classes');
  assert.equal(
    tokensSrc.slice(v45CssStart).includes('data:image/svg+xml'),
    false,
    'Strict CSP: v4.5 wavy underlines & starry slider CSS must have ZERO inline SVG data: URIs',
  );

  const sanitizeSrc = readSrc('src/lib/html-sanitize.ts');
  assert.ok(
    sanitizeSrc.includes('data:image/svg+xml') || sanitizeSrc.includes('svg+xml'),
    'html-sanitize.ts must keep blocking SVG data URIs',
  );

  const bubbleSrc = readSrc('src/components/study/SemanticBubbleGraph.tsx');
  assert.ok(bubbleSrc.includes('isolatedSubgraph'), 'Bubble graph must compute strict isolatedSubgraph from lockedId');
  assert.ok(bubbleSrc.includes('preIsolateTransformRef'), 'Bubble graph must save & restore pre-isolate viewport');
  assert.ok(bubbleSrc.includes('bubble-isolate-banner'), 'Bubble ranking sidebar must show isolation sync banner');
  assert.ok(bubbleSrc.includes('关联中心度'), 'Bubble graph must use plain Chinese metrics');

  const dagSrc = readSrc('src/components/study/ConceptGraph.tsx');
  assert.ok(dagSrc.includes('graph-info-btn') || readSrc('src/components/study/GraphViewportShell.tsx').includes('graph-info-btn'));
  assert.ok(dagSrc.includes('e.stopPropagation()'), 'DAG Esc handler must stop propagation before exiting fullscreen');

  const netSrc = readSrc('src/lib/concept-network.ts');
  assert.ok(netSrc.includes('先修依赖') && netSrc.includes('易混对比'), 'Direct relations must be localized');
  assert.equal(netSrc.includes('共同先修父节点'), false, 'Jargon phrase must be replaced with plain Chinese');
});

// ---------------------------------------------------------------------------
// V24-2: T5 Built-in Mnemonic Selection Action, Skill & ReDoS-Proof Extractor
// ---------------------------------------------------------------------------

test('V24-2: T5 default_mnemonic action, mnemonic_master skill & linear ReDoS-proof extraction', () => {
  const mnemonicAction = DEFAULT_SELECTION_ACTIONS.find((a) => a.id === 'default_mnemonic');
  assert.ok(mnemonicAction, 'DEFAULT_SELECTION_ACTIONS must include default_mnemonic');
  assert.equal(mnemonicAction.behavior, 'prefill');
  assert.equal(mnemonicAction.linkedModeId, 'mnemonic_master');

  const mnemonicMode = ALL_BUILT_IN_AGENTS.find((m) => m.id === 'mnemonic_master');
  assert.ok(mnemonicMode, 'ALL_BUILT_IN_AGENTS must include mnemonic_master');

  const md = [
    '### 拆解要点',
    '- 原子性、一致性、隔离性、持久性',
    '',
    '> **速记口诀**：原一隔久不丢数，锁前写日志保平安',
    '',
    '| 字 | 解码 |',
  ].join('\n');
  assert.equal(extractMnemonicBlock(md), '原一隔久不丢数，锁前写日志保平安');

  const enMd = '> **Mnemonic**: Atomicity keeps all-or-nothing intact.';
  assert.equal(extractMnemonicBlock(enMd), 'Atomicity keeps all-or-nothing intact.');

  // Adversarial 200k-char input must finish linearly (< 50ms) with zero catastrophic backtracking
  const hostile = `${'> '.repeat(40_000)}${'*'.repeat(60_000)}\n> **速记口诀**：线性扫描不卡死\n${'a'.repeat(60_000)}`;
  const t0 = performance.now();
  const extracted = extractMnemonicBlock(hostile);
  const elapsed = performance.now() - t0;
  assert.equal(extracted, '线性扫描不卡死');
  assert.ok(elapsed < 80, `extractMnemonicBlock must stay linear, took ${elapsed.toFixed(1)}ms`);
});

// ---------------------------------------------------------------------------
// V24-3: T6 Unified Offscreen Text Decoration, Bilingual Anchors & Legacy Migration
// ---------------------------------------------------------------------------

test('V24-3: T6 sweep-line decorations, precision-first colors, clustering, bilingual anchors & tombstone migration', () => {
  // 1. Overlapping highlight + outer blue wavy + inner red wavy -> shortest span wins color; clustered <= 24 chars emits 1 badge
  const { segments: spans, clusters } = computeMergedDecorationSpans(
    80,
    [{ id: 'hl-1', start: 5, end: 25, color: 'yellow' }],
    [
      { id: 'ann-outer', start: 10, end: 40, color: 'blue', createdAt: '2026-05-01T08:00:00Z' },
      { id: 'ann-inner', start: 15, end: 22, color: 'red', createdAt: '2026-05-01T08:05:00Z' },
      { id: 'ann-near', start: 48, end: 58, color: 'purple', createdAt: '2026-05-01T08:10:00Z' }, // 8 chars gap -> same geometric cluster!
    ],
  );

  // Inner [15,22) must inherit both yellow highlight AND red underline (precision-first!)
  const innerSeg = spans.find((s) => s.start === 15 && s.end === 22);
  assert.ok(innerSeg, 'Inner segment [15,22) must exist');
  assert.equal(innerSeg.hlColor, 'yellow');
  assert.equal(innerSeg.waveColor, 'red');
  assert.deepEqual([...innerSeg.annIds].sort(), ['ann-inner', 'ann-outer']);

  // Legacy 'rose' -> 'red' and 'violet' -> 'purple' runtime normalization in sweep-line
  const legacyNormalized = computeMergedDecorationSpans(
    50,
    [],
    [
      {
        id: 'ann-legacy-rose',
        start: 2,
        end: 10,
        color: 'rose' as unknown as 'red',
        createdAt: '2026-05-01T08:00:00Z',
      },
      {
        id: 'ann-legacy-violet',
        start: 20,
        end: 30,
        color: 'violet' as unknown as 'purple',
        createdAt: '2026-05-01T08:05:00Z',
      },
    ],
  );
  assert.equal(legacyNormalized.segments.find((s) => s.start === 2)?.waveColor, 'red');
  assert.equal(legacyNormalized.segments.find((s) => s.start === 20)?.waveColor, 'purple');

  // Exactly ONE trailing badge for the single geometric cluster covering all 3 annotations
  assert.equal(clusters.length, 1);
  const badgedSegs = spans.filter((s) => s.trailingBadge && s.trailingBadge.count > 0);
  assert.equal(badgedSegs.length, 1);
  assert.equal(badgedSegs[0].trailingBadge?.count, 3);
  assert.equal(badgedSegs[0].trailingBadge?.groupIds.length, 3);

  // 2. Context-disambiguated repeated phrase match
  const text = 'ACID ensures reliability. Later, ACID in distributed logs means strict durability.';
  const secondOffset = text.indexOf('ACID', 5);
  const range = findContextualMatchRange(text, 'ACID', 'Later, ', ' in distributed');
  assert.deepEqual(range, { start: secondOffset, end: secondOffset + 4 });

  // 3. Bilingual dual-anchor resolution (never guesses translation across columns)
  const dualAnn: ConceptAnnotationRecord = {
    id: 'ann-dual',
    scope: 'excerpt',
    kind: 'note',
    origin: 'user',
    quote: 'Two-Phase Locking',
    answerExcerpt: 'Prevents dirty reads.',
    anchors: [
      { lang: 'en', quote: 'Two-Phase Locking', prefixContext: 'Strict ', suffixContext: ' ensures' },
      { lang: 'zh', quote: '两阶段封锁', prefixContext: '严格', suffixContext: '保证' },
    ],
    createdAt: '2026-05-01T10:00:00Z',
  };
  assert.equal(resolveAnchorForLangSide(dualAnn, 'en')?.quote, 'Two-Phase Locking');
  assert.equal(resolveAnchorForLangSide(dualAnn, 'zh')?.quote, '两阶段封锁');

  const enOnlyAnn: ConceptAnnotationRecord = {
    id: 'ann-en-only',
    scope: 'excerpt',
    kind: 'note',
    origin: 'user',
    anchorLang: 'en',
    quote: 'Serializability',
    answerExcerpt: 'Conflict equivalent.',
    createdAt: '2026-05-01T10:00:00Z',
  };
  assert.equal(resolveAnchorForLangSide(enOnlyAnn, 'en')?.quote, 'Serializability');
  assert.equal(resolveAnchorForLangSide(enOnlyAnn, 'zh'), null, 'EN-only anchor must NOT render in ZH column');

  // 4. Deterministic legacy-note migration + tombstone prevents resurrection
  const legacyId = buildLegacyNoteAnnotationId('db321', 'c-acid');
  assert.equal(legacyId, 'legacy-note:db321:c-acid');
  const legacyProgress: ConceptProgressRecord = {
    key: 'db321:c-acid',
    courseId: 'db321',
    conceptId: 'c-acid',
    status: 'level_3',
    note: 'Remember WAL precedes data page flush.',
    updatedAt: '2026-05-01T10:00:00Z',
  };
  const migrated = migrateLegacyConceptNote(legacyProgress);
  assert.equal(migrated.note, '');
  assert.equal(migrated.annotations?.length, 1);
  assert.equal(migrated.annotations?.[0].id, legacyId);
  assert.equal(migrated.annotations?.[0].scope, 'concept');

  const withTombstone: ConceptProgressRecord = {
    ...legacyProgress,
    deletedAnnotationIds: [legacyId],
  };
  const migratedDeleted = migrateLegacyConceptNote(withTombstone);
  assert.equal(migratedDeleted.note, '');
  assert.equal(migratedDeleted.annotations?.length ?? 0, 0, 'Deleted legacy-note must never resurrect');

  // 5. mergeConceptAnnotations keeps newer updatedAt version
  const older: ConceptAnnotationRecord = {
    id: 'ann-1',
    answerExcerpt: 'old text',
    createdAt: '2026-05-01T08:00:00Z',
    updatedAt: '2026-05-01T08:00:00Z',
  };
  const newer: ConceptAnnotationRecord = {
    id: 'ann-1',
    answerExcerpt: 'edited text',
    origin: 'ai_edited',
    createdAt: '2026-05-01T08:00:00Z',
    updatedAt: '2026-05-01T09:30:00Z',
  };
  const merged = mergeConceptAnnotations([older], [newer]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].answerExcerpt, 'edited text');
  assert.equal(merged[0].origin, 'ai_edited');
});

// ---------------------------------------------------------------------------
// V24-4: T7 Codex Starry Effort Slider & Portal Model Switcher
// ---------------------------------------------------------------------------

test('V24-4: T7/B3 compact 2/3 starry effort slider without infinity button & Portal model switcher', () => {
  const sliderSrc = readSrc('src/components/ui/effort-visual-slider.tsx');
  assert.equal(
    sliderSrc.includes('resolveInfinityToggleTarget'),
    false,
    'B3: resolveInfinityToggleTarget must be removed',
  );
  assert.equal(
    sliderSrc.includes('effort-slider-infinity-btn'),
    false,
    'B3: infinity reset button must be removed',
  );
  assert.ok(sliderSrc.includes("h-[30px]"), 'V48-7: standard track height must be 30px (+25% of 24px)');
  assert.ok(sliderSrc.includes("h-[25px]"), 'V48-7: compact track height must be 25px (+25% of 20px)');
  assert.ok(sliderSrc.includes('compact ? 25 : 30'), 'Flush concentric knob diameter must match 30px standard / 25px compact track height');
  assert.ok(sliderSrc.includes('translate3d'), 'Slider must animate via GPU compositor translate3d');
  assert.equal(sliderSrc.includes('data:image/svg+xml'), false);

  const switcherSrc = readSrc('src/components/ai/tutor/ComposerModelSwitcher.tsx');
  assert.ok(switcherSrc.includes('createPortal'), 'ComposerModelSwitcher popover must use Portal');
  assert.ok(switcherSrc.includes('useAnchoredPopover'), 'ComposerModelSwitcher must use useAnchoredPopover');
});

// ---------------------------------------------------------------------------
// V24-5: T8 Exact Exam DateTime, Iterative Zero-Eval RPN VM & Anti-Thundering-Herd
// ---------------------------------------------------------------------------

test('V24-5: T8 exam datetime utils, zero-eval RPN formula sandbox & anti-thundering-herd cram scheduler', () => {
  // 1. Exact datetime + legacy date-only compatibility
  assert.equal(isLegacyDateOnlyExam('2026-06-15'), true);
  assert.equal(isLegacyDateOnlyExam('2026-06-15T14:30'), false);
  assert.equal(parseExamDateTimeMs('2026-02-31'), null, 'Invalid date must return null');
  assert.equal(getDaysUntilExam('2026-02-31'), null);

  const examMs = parseExamDateTimeMs('2026-06-15T14:30');
  assert.ok(examMs !== null);
  const sixHoursBefore = examMs - 6 * 3_600_000;
  const remH = getRemainingHoursUntilExam('2026-06-15T14:30', sixHoursBefore);
  assert.ok(remH !== null && Math.abs(remH - 6) < 0.01);
  assert.ok(formatRemainingExamTime('2026-06-15T14:30', sixHoursBefore, false).includes('6'));

  // 2. RPN VM valid evaluations (unary minus, right-assoc ^, functions, clamping)
  const vars = { score: 50, reps: 2, lapses: 1, remainingHours: 48 };
  const rPow = evaluateSafeSrsFormulaHours('2 ^ 3 ^ 2', vars);
  assert.equal(rPow.ok, true);
  assert.equal(rPow.hours, 512, 'Exponentiation must be right-associative (2^(3^2) = 512)');

  const rUnary = evaluateSafeSrsFormulaHours('-2 + 5 * 2', vars);
  assert.equal(rUnary.ok, true);
  assert.equal(rUnary.hours, 8);

  const rFunc = evaluateSafeSrsFormulaHours('max(1, min(pow(2, score / 25) + min(reps, 4), remainingHours * 0.5))', vars);
  assert.equal(rFunc.ok, true);
  assert.equal(rFunc.hours, 6); // 2^2 + 2 = 6

  // Clamping floor [3/60, maxHours]
  const rFloor = evaluateSafeSrsFormulaHours('0.001', vars);
  assert.equal(rFloor.ok, true);
  assert.ok(Math.abs((rFloor.hours ?? 0) - 3 / 60) < 1e-6);

  // Security & resource guards
  assert.equal(evaluateSafeSrsFormulaHours('__proto__', vars).ok, false);
  assert.equal(evaluateSafeSrsFormulaHours('constructor', vars).ok, false);
  assert.equal(evaluateSafeSrsFormulaHours('eval(1)', vars).ok, false);
  assert.equal(evaluateSafeSrsFormulaHours('1 / 0', vars).ok, false);
  assert.equal(evaluateSafeSrsFormulaHours('1 + '.repeat(80) + '1', vars).ok, false, '>256 chars rejected');
  assert.equal(evaluateSafeSrsFormulaHours('('.repeat(20) + '1' + ')'.repeat(20), vars).ok, false, '>16 depth rejected');
  assert.equal(validateCustomFormulaSandbox('max(0.5, min(pow(2, score / 25), remainingHours * 0.5))').ok, true);
  assert.equal(validateCustomFormulaSandbox('10 / score').ok, false, 'Sandbox must catch division by zero at score=0');

  // 3. Adaptive 4-stage exam scheduler + anti-expired + last-30m readonly + anti-thundering-herd
  const card = makeCard({ reps: 2, memoryScore: 70 });
  const nowMs = Date.parse('2026-06-15T12:00:00');

  // Expired exam auto-unlocks back to normal non-cram spacing
  const expiredRes = computeAdaptiveSchedule({
    card,
    grade: 'good',
    mode: 'cram',
    nowMs,
    examDateTime: '2026-06-14T09:00',
  });
  assert.equal(expiredRes.examPhase, 'expired');
  assert.equal(expiredRes.cramCompletedForExamAt, undefined);

  // Last 30 min -> readonly phase
  const last20mPhase = resolveExamHorizonPhase('2026-06-15T12:20', nowMs);
  assert.equal(last20mPhase.phase, 'last_30m_readonly');

  // Anti-thundering-herd: 45m before exam (T-30m buffer is 15m away):
  // (a) Consolidated card on 'easy' crosses T-30m -> releases gracefully via cramCompletedForExamAt
  const nearExamRes = computeAdaptiveSchedule({
    card: makeCard({ reps: 4, memoryScore: 82 }),
    grade: 'easy',
    mode: 'cram',
    nowMs,
    examDateTime: '2026-06-15T12:45',
  });
  assert.equal(nearExamRes.examPhase, 'lte_6h');
  assert.equal(
    nearExamRes.cramCompletedForExamAt,
    '2026-06-15T12:45',
    'Consolidated card crossing T-30m must release via cramCompletedForExamAt',
  );

  // (b) Unconsolidated card on 'hard' crosses T-30m -> scales smoothly at 0.75 * availMs (no pile-up at exact cutoff)
  const bufferCutoffMs = parseExamDateTimeMs('2026-06-15T12:45')! - 30 * 60_000;
  const weakNearRes = computeAdaptiveSchedule({
    card: makeCard({ reps: 1, memoryScore: 25 }),
    grade: 'hard',
    mode: 'cram',
    nowMs,
    examDateTime: '2026-06-15T12:45',
  });
  assert.equal(weakNearRes.cramCompletedForExamAt, undefined);
  assert.ok(
    weakNearRes.dueAt < bufferCutoffMs,
    'Unconsolidated card must scale proportionally before T-30m cutoff instead of piling up at exact T-30m',
  );

  // Day-1 Easy cap <= 4 days in fsrs mode
  const day1Easy = computeAdaptiveSchedule({
    card: makeCard({ reps: 0 }),
    grade: 'easy',
    mode: 'fsrs',
    nowMs,
  });
  assert.ok(day1Easy.intervalHours <= 4 * 24 + 0.01, `Day-1 Easy must be capped <= 4d, got ${day1Easy.intervalHours}h`);
});

// ---------------------------------------------------------------------------
// V24-6: T8 Automation Rules, 04:00 Cross-Day, CAS Rollback & Snapshot Partitioning
// ---------------------------------------------------------------------------

test('V24-6: T8 automation rules (R1-R4 OFF / R5 ON), 04:00 day check, CAS rollback & fsrs setting partition', () => {
  // Default toggle contract: R1-R4 OFF, R5 ON
  for (const r of DEFAULT_SRS_AUTOMATION_RULES) {
    if (r.id === 'builtin_pass_autocool') {
      assert.equal(r.enabled, true, 'R5 priority cooldown must default ON');
    } else {
      assert.equal(r.enabled, false, `${r.id} must default OFF`);
    }
  }

  // 04:00 AM rollover check: 23:55 and 00:05 next calendar day MUST share the same logical study day
  const lateNight = new Date(2026, 4, 10, 23, 55, 0).getTime();
  const afterMidnight = new Date(2026, 4, 11, 0, 5, 0).getTime();
  assert.equal(getLogicalStudyDayYmd(lateNight), getLogicalStudyDayYmd(afterMidnight));

  const card0 = makeCard();
  const s1 = computeUpdatedCardStreaks(card0, 'easy', lateNight);
  const card1 = makeCard({ ...s1 });
  const s2 = computeUpdatedCardStreaks(card1, 'easy', afterMidnight);
  assert.equal(
    s2.consecutiveEasyDates.length,
    1,
    '23:55 -> 00:05 (10 min apart, same logical study day) must NOT count as 2 cross-day easy streaks',
  );

  // 13 hours later -> counts as 2nd cross-day easy hit!
  const nextAfternoon = lateNight + 13 * 3_600_000;
  const s3 = computeUpdatedCardStreaks(makeCard({ ...s2 }), 'easy', nextAfternoon);
  assert.equal(s3.consecutiveEasyDates.length, 2);

  // R5 excludes 'hard': hard must reset consecutivePassCount to 0!
  const boostedCard = makeCard({ priorityBoost: 2, consecutivePassCount: 2, boostReasons: ['近期模考答错'] });
  const hardStreaks = computeUpdatedCardStreaks(boostedCard, 'hard', lateNight);
  assert.equal(hardStreaks.consecutivePassCount, 0, 'Hard must NOT advance pass cooldown');

  const goodStreaks = computeUpdatedCardStreaks(boostedCard, 'good', lateNight);
  assert.equal(goodStreaks.consecutivePassCount, 3);
  const evalR5 = evaluateSrsAutomationRules({
    rules: DEFAULT_SRS_AUTOMATION_RULES,
    cardBefore: boostedCard,
    streaksAfter: goodStreaks,
    lapsesAfter: 0,
    conceptProgressBefore: null,
    hasValidLinkedConcept: true,
    nowIso: '2026-05-10T12:00:00Z',
  });
  assert.equal(evalR5.cardPatch.priorityBoost, 0);
  assert.equal(evalR5.triggeredRules.length, 1);

  // Read-only cram must never trigger automation rules
  const evalReadonly = evaluateSrsAutomationRules({
    rules: DEFAULT_SRS_AUTOMATION_RULES,
    cardBefore: boostedCard,
    streaksAfter: goodStreaks,
    lapsesAfter: 0,
    conceptProgressBefore: null,
    hasValidLinkedConcept: true,
    isReadOnlyCram: true,
    nowIso: '2026-05-10T12:00:00Z',
  });
  assert.equal(evalReadonly.triggeredRules.length, 0);

  // Field-level CAS rollback: preserves user's manual mastery edit while rolling back untouched fields!
  const rulesAllOn = DEFAULT_SRS_AUTOMATION_RULES.map((r) =>
    r.id === 'builtin_again_alert'
      ? {
          ...r,
          enabled: true,
          threshold: 2,
          actions: { ...r.actions, lowerConceptMasteryByOne: true },
        }
      : r,
  );
  const beforeProg: ConceptProgressRecord = {
    key: 'course:c1',
    courseId: 'course',
    conceptId: 'c1',
    status: 'level_4',
    flagColor: null,
    flagged: false,
    updatedAt: '2026-05-10T10:00:00Z',
  };
  const againStreaks = computeUpdatedCardStreaks(makeCard({ consecutiveAgainCount: 1 }), 'again', lateNight);
  const evalR2 = evaluateSrsAutomationRules({
    rules: rulesAllOn,
    cardBefore: makeCard({ consecutiveAgainCount: 1 }),
    streaksAfter: againStreaks,
    lapsesAfter: 2,
    conceptProgressBefore: beforeProg,
    hasValidLinkedConcept: true,
    nowIso: '2026-05-10T11:00:00Z',
  });
  assert.equal(evalR2.cardPatch.flagColor, 'red');
  assert.equal(evalR2.conceptPatch?.status, 'level_3');
  assert.ok(evalR2.casRollbackEntries.length >= 1);

  // Case A: Untouched field rolls back cleanly (level_3 -> level_4)
  const untouchedAfter: ConceptProgressRecord = {
    ...beforeProg,
    ...(evalR2.conceptPatch ?? {}),
  };
  const rolledBackClean = applyConceptCasRollback(
    untouchedAfter,
    evalR2.casRollbackEntries,
    '2026-05-10T11:05:00Z',
  );
  assert.equal(rolledBackClean.restoredFieldCount, 1);
  assert.equal(rolledBackClean.next.status, 'level_4', 'Untouched status must roll back cleanly');

  // Case B: User manually edited status from level_3 -> level_2 before clicking Undo -> MUST preserve level_2!
  const mutatedByUser: ConceptProgressRecord = {
    ...untouchedAfter,
    status: 'level_2',
  };
  const rolledBackPreserved = applyConceptCasRollback(
    mutatedByUser,
    evalR2.casRollbackEntries,
    '2026-05-10T11:05:00Z',
  );
  assert.equal(rolledBackPreserved.restoredFieldCount, 0);
  assert.equal(
    rolledBackPreserved.next.status,
    'level_2',
    'CAS rollback must NEVER overwrite user manual mastery edit',
  );

  // Snapshot partitioning: fsrs section only carries FSRS_SETTING_KINDS; prompt_presets carries non-FSRS settings
  for (const kind of FSRS_SETTING_KINDS) {
    assert.ok(ROOT_OWNED_SETTING_KINDS.has(kind), `${kind} must be registered in ROOT_OWNED_SETTING_KINDS`);
  }
  const emptySnap: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-05-10T10:00:00Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    examDrafts: [],
    readingPositions: [],
    textHighlights: [],
    personalCards: [],
    collections: [],
    userSettings: [],
  };
  const incomingSnap: ProgressSnapshot = {
    ...emptySnap,
    userSettings: [
      { key: 'course:fsrs_deck_settings', scope: 'course', kind: 'fsrs_deck_settings', valueJson: '{}', updatedAt: '2026-05-10T11:00:00Z' },
      { key: 'course:prompt_presets', scope: 'course', kind: 'prompt_presets', valueJson: '{}', updatedAt: '2026-05-10T11:00:00Z' },
    ],
  };
  const fsrsOnlyMerge = mergeProgressSnapshots(emptySnap, {
    ...incomingSnap,
    includedSections: ['fsrs'],
  });
  assert.deepEqual(fsrsOnlyMerge.merged.userSettings?.map((u) => u.kind), ['fsrs_deck_settings']);
  const promptOnlyMerge = mergeProgressSnapshots(emptySnap, {
    ...incomingSnap,
    includedSections: ['prompt_presets'],
  });
  assert.deepEqual(promptOnlyMerge.merged.userSettings?.map((u) => u.kind), ['prompt_presets']);
});

// ---------------------------------------------------------------------------
// V24-7: T4 Objective vs Subjective Matrix, D1–D6 Insights & Analytics Demo Activation
// ---------------------------------------------------------------------------

test('V24-7: T4 ungraded subjective P0 guard, 5-state classification, D1-D6 temporal guards & demo activation', () => {
  // 1. P0 guard: ungraded 0-mark subjective draft must NOT count as graded
  assert.equal(isSubjectiveResponseGraded({ questionId: 'q1', earnedMarks: 0, submitted: true }), false);
  assert.equal(
    isSubjectiveResponseGraded({ questionId: 'q1', earnedMarks: 0, rubricSelfGraded: true, submitted: true }),
    true,
  );
  assert.equal(
    isSubjectiveResponseGraded({ questionId: 'q1', earnedMarks: 2, submitted: true }),
    true,
    'Legacy response with earnedMarks > 0 remains included',
  );

  // Build focused mini course with 5 concepts to test all 5 quadrants + composite part filtering + D1/D2/D4
  const cIds = Object.keys(baseCourse.concepts).slice(0, 5);
  assert.ok(cIds.length === 5);

  const makeObjQ = (id: string, cid: string): CompiledQuestion => ({
    id,
    examId: 'ex-1',
    courseId: baseCourse.meta.id,
    type: 'single_choice',
    marks: 2,
    cognitiveLevel: 'understanding',
    conceptIds: [cid],
    stemHtml: '<p>Obj</p>',
    options: [
      { key: 'A', text: 'A', rationaleZh: 'ok' },
      { key: 'B', text: 'B', rationaleZh: 'no' },
    ],
    answer: ['A'],
    explanationHtml: '<p>exp</p>',
    hints: [],
  });
  const makeSubQ = (id: string, cid: string, subType: CompiledQuestion['assessmentType']): CompiledQuestion => ({
    id,
    examId: 'ex-1',
    courseId: baseCourse.meta.id,
    type: 'short_answer',
    marks: 4,
    cognitiveLevel: 'application',
    assessmentType: subType,
    conceptIds: [cid],
    stemHtml: '<p>Sub</p>',
    rubric: [
      { id: 'r1', marks: 2, criterionEn: 'c1', criterionZh: 'c1' },
      { id: 'r2', marks: 2, criterionEn: 'c2', criterionZh: 'c2' },
    ],
    explanationHtml: '<p>exp</p>',
    hints: [],
  });

  // Composite question with 1 auto fill_blank part (objective) + 1 rubric short_answer part (subjective)
  const compQ: CompiledQuestion = {
    id: 'q-comp',
    examId: 'ex-1',
    courseId: baseCourse.meta.id,
    type: 'composite',
    marks: 6,
    cognitiveLevel: 'analysis',
    conceptIds: [cIds[4]],
    stemHtml: '<p>Comp</p>',
    parts: [
      {
        id: 'p-fill',
        label: '(a)',
        kind: 'fill_blank',
        marks: 2,
        promptHtml: '<p>fill</p>',
        acceptedAnswers: ['42'],
      },
      {
        id: 'p-sub',
        label: '(b)',
        kind: 'short_answer',
        marks: 4,
        promptHtml: '<p>explain</p>',
        rubric: [{ id: 'pr1', marks: 4, criterionEn: 'r', criterionZh: 'r' }],
      },
    ],
    explanationHtml: '<p>exp</p>',
    hints: [],
  };

  const synthExam: CompiledExam = {
    id: 'ex-1',
    courseId: baseCourse.meta.id,
    title: 'Synthetic T4 Exam',
    modeDefault: 'exam',
    timeLimitMinutes: 60,
    passingPercent: 60,
    totalMarks: 30,
    questions: [
      makeObjQ('o0', cIds[0]),
      makeSubQ('s0', cIds[0], 'scenario_calculation'), // Q1: obj 100%, sub 0% (explicitly self-graded!)
      makeObjQ('o1', cIds[1]),
      makeSubQ('s1', cIds[1], 'proof_and_argument'),   // Q2: obj 0%, sub 100%
      makeObjQ('o2', cIds[2]),
      makeSubQ('s2', cIds[2], 'solution_design'),      // Q3: obj 100%, sub 100%
      makeObjQ('o3', cIds[3]),
      makeSubQ('s3', cIds[3], 'diagnosis_and_fix'),    // Ungraded 0-mark -> MUST BE EXCLUDED!
      compQ,                                           // Composite: p-fill=2/2 (100% obj), p-sub=2.4/4 (60% sub) -> developing_mixed
    ],
  };

  const synthCourse: CompiledCourse = {
    ...baseCourse,
    exams: [synthExam],
  };

  const attempt: ExamAttemptRecord = {
    id: 'att-t4',
    examId: 'ex-1',
    courseId: baseCourse.meta.id,
    title: 'Synthetic T4 Attempt',
    passingPercent: 60,
    mode: 'exam',
    startedAt: '2026-05-10T10:00:00Z',
    finishedAt: '2026-05-10T10:40:00Z',
    elapsedSec: 2400,
    earnedMarks: 16.4,
    totalMarks: 30,
    responses: {
      o0: { questionId: 'o0', earnedMarks: 2, isCorrect: true, submitted: true },
      s0: { questionId: 's0', earnedMarks: 0, isCorrect: false, rubricSelfGraded: true, submitted: true },
      o1: { questionId: 'o1', earnedMarks: 0, isCorrect: false, submitted: true },
      s1: { questionId: 's1', earnedMarks: 4, isCorrect: true, rubricSelfGraded: true, submitted: true },
      o2: { questionId: 'o2', earnedMarks: 2, isCorrect: true, submitted: true },
      s2: { questionId: 's2', earnedMarks: 4, isCorrect: true, rubricSelfGraded: true, submitted: true },
      o3: { questionId: 'o3', earnedMarks: 2, isCorrect: true, submitted: true },
      s3: { questionId: 's3', earnedMarks: 0, isCorrect: false, submitted: true }, // ungraded!
      'q-comp': {
        questionId: 'q-comp',
        partEarnedMarks: { 'p-fill': 2, 'p-sub': 2.4 },
        earnedMarks: 4.4,
        rubricSelfGraded: true,
        isCorrect: false,
        submitted: true,
      },
    },
  };

  const matrix = computeObjectiveVsSubjectiveMatrix({ course: synthCourse, attempts: [attempt] });
  assert.equal(matrix.unlocked, true);
  assert.equal(matrix.ungradedSubjectiveCount, 1, 'Ungraded s3 must be counted in ungradedSubjectiveCount');
  assert.equal(matrix.points.find((p) => p.conceptId === cIds[3]), undefined, 'Ungraded s3 must NOT fabricate Q1');

  const p0 = matrix.points.find((p) => p.conceptId === cIds[0]);
  assert.equal(p0?.quadrant, 'q1_recognition_illusion');
  assert.equal(p0?.q1Subtype, 'step_omission');
  assert.equal(p0?.lowSample, true, 'n=1 must be marked lowSample');

  const p1 = matrix.points.find((p) => p.conceptId === cIds[1]);
  assert.equal(p1?.quadrant, 'q2_detail_trap');

  const p2 = matrix.points.find((p) => p.conceptId === cIds[2]);
  assert.equal(p2?.quadrant, 'q3_true_mastery');

  const p4 = matrix.points.find((p) => p.conceptId === cIds[4]);
  assert.equal(p4?.quadrant, 'developing_mixed', 'Middle band (60%) must classify cleanly into developing_mixed');

  // 2. D2 temporal guard + D3 transitions + D4 post-flaggedAt guard + D5 custom-drill guard
  const attemptEarlier: ExamAttemptRecord = {
    ...attempt,
    id: 'att-t4-0',
    startedAt: '2026-05-05T10:00:00Z',
    finishedAt: '2026-05-05T10:40:00Z',
    responses: {
      ...attempt.responses,
      o2: { questionId: 'o2', earnedMarks: 2, isCorrect: true, submitted: true },
      s2: { questionId: 's2', earnedMarks: 4, isCorrect: true, rubricSelfGraded: true, submitted: true },
      o1: { questionId: 'o1', earnedMarks: 0, isCorrect: false, submitted: true },
      s1: { questionId: 's1', earnedMarks: 0, isCorrect: false, rubricSelfGraded: true, submitted: true },
    },
  };
  const attemptLatest: ExamAttemptRecord = {
    ...attempt,
    id: 'att-t4-2',
    startedAt: '2026-05-12T10:00:00Z',
    finishedAt: '2026-05-12T10:40:00Z',
    responses: {
      ...attempt.responses,
      o2: { questionId: 'o2', earnedMarks: 2, isCorrect: true, submitted: true },
      s2: { questionId: 's2', earnedMarks: 4, isCorrect: true, rubricSelfGraded: true, submitted: true },
      o1: { questionId: 'o1', earnedMarks: 2, isCorrect: true, submitted: true },
      s1: { questionId: 's1', earnedMarks: 4, isCorrect: true, rubricSelfGraded: true, submitted: true },
    },
  };

  const insights = computeCrossDimStudyInsights({
    course: synthCourse,
    attempts: [attemptEarlier, attempt, attemptLatest],
    conceptProgress: {
      [cIds[0]]: {
        key: `${baseCourse.meta.id}:${cIds[0]}`,
        courseId: baseCourse.meta.id,
        conceptId: cIds[0],
        status: 'level_3',
        note: '',
        aiAskCount: 4,
        aiAskTimestamps: [
          '2026-05-09T10:00:00Z',
          '2026-05-09T14:00:00Z',
          '2026-05-10T08:00:00Z',
        ],
        updatedAt: '2026-05-10T08:00:00Z',
      },
      [cIds[1]]: {
        key: `${baseCourse.meta.id}:${cIds[1]}`,
        courseId: baseCourse.meta.id,
        conceptId: cIds[1],
        status: 'level_3',
        note: '',
        aiAskCount: 5,
        // All 5 asks happened AFTER attempt finishedAt (post-exam review!) -> must NOT trigger D2
        aiAskTimestamps: [
          '2026-05-12T11:00:00Z',
          '2026-05-12T11:05:00Z',
          '2026-05-12T11:10:00Z',
          '2026-05-12T11:15:00Z',
          '2026-05-12T11:20:00Z',
        ],
        updatedAt: '2026-05-12T11:20:00Z',
      },
      [cIds[2]]: {
        key: `${baseCourse.meta.id}:${cIds[2]}`,
        courseId: baseCourse.meta.id,
        conceptId: cIds[2],
        status: 'level_5',
        note: '',
        flagColor: 'red',
        flagged: true,
        // Flagged BEFORE attempt (05-10) & attemptLatest (05-12), both 100% -> qualifies for removable red flag!
        flaggedAt: '2026-05-06T00:00:00Z',
        updatedAt: '2026-05-06T00:00:00Z',
      },
    },
    fsrsCards: [
      makeCard({
        courseId: baseCourse.meta.id,
        conceptId: cIds[0],
        reps: 5,
        memoryScore: 84,
      }),
    ],
    wrongItems: [],
    getConceptStatus: () => 'level_3',
  });
  assert.equal(insights.d1TransferGapIds.has(cIds[0]), true, 'D1 must trigger on memoryScore>=75(reps>=3) & exam<=50%');
  assert.equal(insights.d2FluencyIllusionIds.has(cIds[0]), true, 'D2 must trigger on >=3 pre-exam AI asks');
  assert.equal(insights.d2FluencyIllusionIds.has(cIds[1]), false, 'D2 must NOT penalize post-exam AI review');
  assert.equal(
    insights.d3Transitions.find((t) => t.conceptId === cIds[1])?.state,
    'conquered',
    'D3 must detect conquered transition (0% -> 100%)',
  );
  assert.equal(insights.d4UnflaggedHighRiskIds.has(cIds[0]), true, 'D4a must flag unflagged concept scoring <=50%');
  assert.equal(insights.d4RemovableRedFlagIds.has(cIds[2]), true, 'D4b must allow removing red flag after 2 post-flag >=80% exams');

  // 3. D6 monotonic real-weight priority scoring
  const highImp = computeD6PriorityScore({
    importanceScore: 95,
    examScorePct: 30,
    masteryScore: 40,
    totalLapses: 2,
    downstreamCount: 3,
  });
  const lowImp = computeD6PriorityScore({
    importanceScore: 20,
    examScorePct: 30,
    masteryScore: 40,
    totalLapses: 2,
    downstreamCount: 0,
  });
  assert.ok(highImp > lowImp * 2, 'D6 priorityScore must strongly weight high-importance & high-downstream concepts');

  // 4. Analytics demo deterministic activation (7 subjective types + unlocked T4 matrix + ungraded notice)
  setDemoSandboxMemoryOnly(true);
  try {
    const enriched = enrichCourseForAnalyticsDemo(baseCourse);
    const demoSubPaper = enriched.exams.find((e) => e.id === DEMO_SUBJECTIVE_PAPER_ID);
    assert.ok(demoSubPaper, 'enrichCourseForAnalyticsDemo must synthesize demo-subjective-paper when <4 subjective Qs');
    const typesPresent = new Set(demoSubPaper.questions.map((q) => q.assessmentType));
    assert.ok(typesPresent.size >= 7, `Expected all 7 subjective types, got ${typesPresent.size}`);

    const demoBundle = buildAnalyticsDemoDataset(baseCourse, 'sprint_full', Date.UTC(2026, 11, 30, 12, 0, 0));
    const demoMatrix = computeObjectiveVsSubjectiveMatrix({
      course: demoBundle.course,
      attempts: demoBundle.snapshot.examAttempts,
    });
    assert.equal(demoMatrix.unlocked, true, 'Demo dataset must deterministically unlock T4 4-quadrant matrix');
    assert.ok(demoMatrix.ungradedSubjectiveCount >= 1, 'Demo dataset must showcase ungraded subjective notice');
  } finally {
    setDemoSandboxMemoryOnly(false);
  }
});

// ---------------------------------------------------------------------------
// V24-8: Adversarial Review Regression Guards (RPN, 12h Easy, Composite Grading, D3 Relapse, T2/T6/T8)
// ---------------------------------------------------------------------------

test('V24-8: Adversarial review regression guards across RPN, streaks, diagnostics, privacy & UI invariants', () => {
  // 1. RPN negative exponent support (2^-1 = 0.5h, 10 * 2^-(score/50))
  const negExp = evaluateSafeSrsFormulaHours('2^-1', {
    score: 50,
    reps: 1,
    lapses: 0,
    remainingHours: 48,
  });
  assert.equal(negExp.ok, true, `2^-1 must evaluate cleanly, got error: ${negExp.error}`);
  assert.ok(Math.abs((negExp.hours ?? 0) - 0.5) < 1e-6);

  const scaledNegExp = evaluateSafeSrsFormulaHours('10 * 2^-(score / 50)', {
    score: 50,
    reps: 2,
    lapses: 0,
    remainingHours: 48,
  });
  assert.equal(scaledNegExp.ok, true);
  assert.ok(Math.abs((scaledNegExp.hours ?? 0) - 5) < 1e-6);

  // 2. R1 cross-day streak: same-day >=12h count must NOT be collapsed by next-day Set() deduplication
  const t1 = new Date(2026, 4, 1, 5, 0, 0).getTime(); // 05:00 local (logical day 2026-05-01)
  const t2 = new Date(2026, 4, 1, 18, 0, 0).getTime(); // 18:00 local (+13h, same logical day)
  const t3 = new Date(2026, 4, 2, 8, 0, 0).getTime(); // next day 08:00 (logical day 2026-05-02)
  const baseCard = makeCard({ courseId: baseCourse.meta.id, conceptId: Object.keys(baseCourse.concepts)[0] });
  const s1 = computeUpdatedCardStreaks(baseCard, 'easy', t1);
  const s2 = computeUpdatedCardStreaks({ ...baseCard, ...s1 }, 'easy', t2);
  assert.equal(s2.consecutiveEasyDates.length, 2, '+13h same-day Easy must count as 2nd span');
  const s3 = computeUpdatedCardStreaks({ ...baseCard, ...s2 }, 'easy', t3);
  assert.equal(s3.consecutiveEasyDates.length, 3, 'Next-day Easy must preserve prior +12h span and reach 3');

  // 3. Composite question: auto-graded fill_blank marks (earnedMarks > 0) must NOT mark ungraded rubric part as graded!
  const ungradedPartResp = {
    questionId: 'q-comp',
    earnedMarks: 2, // from auto-graded fill_blank part p1!
    partEarnedMarks: { p1: 2, p2: 0 },
    partCheckedRubricIds: { p2: [] },
    submitted: true,
  };
  assert.equal(
    isSubjectiveResponseGraded(ungradedPartResp, 'p2'),
    false,
    'Sibling fill_blank earnedMarks must NEVER falsely mark ungraded subjective part as graded',
  );
  assert.equal(
    isSubjectiveResponseGraded({ ...ungradedPartResp, rubricSelfGraded: true }, 'p2'),
    true,
    'Explicit rubricSelfGraded=true must mark part as graded even with 0 pts',
  );

  // 4. D3 longitudinal transition: [100%, 50%] (passed first, dropped later) must be 'relapsed', NOT 'persistent'
  const c0 = Object.keys(baseCourse.concepts)[0];
  const d3Exam: CompiledExam = {
    id: 'ex-d3-relapse',
    courseId: baseCourse.meta.id,
    title: 'D3 Relapse Exam',
    modeDefault: 'practice',
    passingPercent: 60,
    timeLimitMinutes: 20,
    totalMarks: 2,
    questions: [
      {
        id: 'q-d3',
        examId: 'ex-d3-relapse',
        courseId: baseCourse.meta.id,
        type: 'single_choice',
        marks: 2,
        cognitiveLevel: 'understanding',
        conceptIds: [c0],
        stemHtml: '<p>D3</p>',
        options: [
          { key: 'A', text: 'A', rationaleZh: 'ok' },
          { key: 'B', text: 'B', rationaleZh: 'no' },
        ],
        answer: ['A'],
        explanationHtml: '<p>exp</p>',
        hints: [],
      },
    ],
  };
  const d3Course: CompiledCourse = { ...baseCourse, exams: [d3Exam] };
  const d3Insights = computeCrossDimStudyInsights({
    course: d3Course,
    attempts: [
      {
        id: 'att-pass',
        examId: d3Exam.id,
        courseId: baseCourse.meta.id,
        mode: 'practice',
        startedAt: '2026-05-01T10:00:00Z',
        finishedAt: '2026-05-01T10:10:00Z',
        elapsedSec: 600,
        totalMarks: 2,
        earnedMarks: 2,
        responses: { 'q-d3': { questionId: 'q-d3', earnedMarks: 2, isCorrect: true, submitted: true } },
      },
      {
        id: 'att-drop',
        examId: d3Exam.id,
        courseId: baseCourse.meta.id,
        mode: 'practice',
        startedAt: '2026-05-03T10:00:00Z',
        finishedAt: '2026-05-03T10:10:00Z',
        elapsedSec: 600,
        totalMarks: 2,
        earnedMarks: 0,
        responses: { 'q-d3': { questionId: 'q-d3', earnedMarks: 0, isCorrect: false, submitted: true } },
      },
    ],
    conceptProgress: {},
    fsrsCards: [],
    wrongItems: [],
    getConceptStatus: () => 'level_3',
  });
  assert.equal(
    d3Insights.d3Transitions.find((t) => t.conceptId === c0)?.state,
    'relapsed',
    '[100%, 0%] must classify as relapsed rather than persistent',
  );

  // 5. Privacy-mode daily new tracker works strictly in memory without requiring localStorage
  const cPrivacy = `privacy-course-${Date.now()}`;
  assert.equal(loadDailyNewStudiedCount(cPrivacy, '2026-05-10', { memoryOnly: true }), 0);
  assert.equal(updateDailyNewStudiedCount(cPrivacy, 2, '2026-05-10', { memoryOnly: true }), 2);
  assert.equal(updateDailyNewStudiedCount(cPrivacy, -1, '2026-05-10', { memoryOnly: true }), 1);

  // 6. Static regression guards for T2, T6, and T8 fixes
  const kcSrc = readSrc('src/components/study/KnowledgeCard.tsx');
  assert.ok(!kcSrc.includes('回看原对话'), 'KnowledgeCard must not contain stale source-thread dead link');
  assert.ok(!kcSrc.includes('annotation-open-thread-btn'), 'Legacy inline annotation button must be removed');
  assert.ok(kcSrc.includes('zhExpandSignal'), 'KnowledgeCard must propagate zhExpandSignal to BilingualContent');

  const askBarSrc = readSrc('src/components/ai/SelectionAskBar.tsx');
  assert.ok(askBarSrc.includes('quickNoteOpenRef'), 'SelectionAskBar must guard evaluateSelection against collapsing quickNote input');

  const drawerSrc = readSrc('src/components/shell/ContextDrawer.tsx');
  assert.ok(drawerSrc.includes('hidden={collapsedForLocate}'), 'ContextDrawer must keep 3 tabpanels mounted when collapsed for locate');

  const dagSrc = readSrc('src/components/study/ConceptGraph.tsx');
  assert.ok(dagSrc.includes('pointerEvents="none"'), 'DAG layer guides must not swallow blank canvas clicks');

  const fcSrc = readSrc('src/components/retention/FlashcardSession.tsx');
  assert.ok(!fcSrc.includes('距开考 ${remainingExamLabel}'), 'FlashcardSession must not duplicate 距开考 prefix');
  assert.ok(!fcSrc.includes('${remainingExamLabel} left'), 'FlashcardSession must not duplicate left suffix');
});
