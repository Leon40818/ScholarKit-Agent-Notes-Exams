import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { CompiledConceptBlock } from '@schema/index';
import type { StoredFsrsCard } from '../src/engine/db';
import {
  CONTENT_WIDTH_PRESETS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  LIGHT_THEME_PRESETS,
  THEME_PRESETS,
  getContentWidthPreset,
  isContentWidthId,
  normalizeAppearanceConfig,
  resolveContentWidthTokens,
  resolveThemePalette,
  resolveThemeTokens,
  type AppearanceConfig,
  type ContentWidthId,
  type DarkThemePresetId,
  type LightThemePresetId,
} from '../src/lib/appearance';
import { STUDY_COLORS } from '../src/lib/annotation-colors';
import {
  clampStudyColorTuning,
  clampToStudyColorGamut,
  compositeOverSurface,
  computeContrastRatio,
  computeRgbDistance,
  hexToHsl,
  isHueInStudyColorGamut,
  resolveAdaptiveStudyColorTokens,
  rgbToHex,
} from '../src/lib/study-color-engine';
import { buildConceptCardFrontHtml } from '../src/lib/concept-cues';
import {
  MASONRY_COLUMN_TEMPLATES,
  computeColumnSeededMasonryProfile,
  distributeMasonryColumns,
} from '../src/lib/flashcard-preview';
import { compileFlashcardMarkdown, compileFlashcardPairHtml } from '../src/lib/flashcard-markdown';
import { sanitizeStudyHtml } from '../src/lib/html-sanitize';
import {
  computeSystemCardContentPatch,
  extractCanonicalSystemCardBaseline,
  htmlToEditableMarkdown,
  replaySystemCardPatch,
} from '../src/lib/minimal-text-patch';
import {
  DEFAULT_FLASHCARD_RAIL_LAYOUT,
  normalizeFlashcardRailLayout,
  resolveRailTrackSplit,
} from '../src/lib/fsrs-session';
import { stripRedundantConceptFrontHeaderHtml } from '../src/components/retention/flashcards/FlashcardMasonrySkimView';
import {
  INITIAL_WORKSPACE_STATE,
  workspaceReducer,
} from '../src/components/exam/ExamDiagnosticWorkspace';
import {
  auditUiConsistency,
  auditUiConsistencyFromEntries,
} from '../scripts/audit-ui-consistency';

const ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walkTsxUnder(relDir: string): string[] {
  const start = path.join(ROOT, relDir);
  if (!fs.existsSync(start)) return [];
  const out: string[] = [];
  const stack = [start];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.name.endsWith('.tsx')) {
        out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
      }
    }
  }
  return out.sort();
}

function parseRgba(str: string): { hex: string; alpha: number } | null {
  const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/.exec(str.trim());
  if (!m) return null;
  return { hex: rgbToHex({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }), alpha: Number(m[4]) };
}

// ---------------------------------------------------------------------------
// V34-1: Net-Color Countdown + UnifiedDateTimePicker + Zero Native Date Inputs
//        + 4-Tier ContentWidth Engine + Pre-Paint Sync + Core <PageSheet>
// ---------------------------------------------------------------------------

test('V34-1: Net-color countdown, zero native date inputs, 4-tier ContentWidth engine & PageSheet rollout', () => {
  // 1) ExamUrgencyHeroPanel: zero colored panel tint, transparent neutral wing, 2-row UnifiedDateTimePicker + compact CTA
  const heroSrc = readRepoFile('src/components/retention/ExamUrgencyHeroPanel.tsx');
  assert.ok(heroSrc.includes('bg-transparent'));
  assert.equal(heroSrc.includes('bg-sem-core-soft/40'), false);
  assert.equal(heroSrc.includes('bg-sem-warn-soft/38'), false);
  assert.equal(heroSrc.includes('bg-primary-soft/26'), false);
  assert.ok(heroSrc.includes('<UnifiedDateTimePicker'));
  assert.ok(heroSrc.includes('data-testid="dashboard-exam-date-input"'));
  assert.ok(heroSrc.includes('data-testid="dashboard-start-sprint-btn"'));

  // 2) UnifiedDateTimePicker modal z-index elevation & local draft time typing
  const pickerSrc = readRepoFile('src/components/ui/unified-datetime-picker.tsx');
  assert.ok(pickerSrc.includes('MODAL_DIALOG_SELECTOR'));
  assert.ok(pickerSrc.includes('z-[var(--z-popover,70)]'));
  assert.ok(pickerSrc.includes('z-[var(--z-nested-popover)]'));
  assert.ok(pickerSrc.includes('buildDefaultExamDateTimePresets'));

  // 3) Zero raw native <input type="date" | "datetime-local"> across all UI components (strip comments first)
  const nativeDateRe = /<input\b[^>]*\btype\s*=\s*(?:"(?:date|datetime-local)"|'(?:date|datetime-local)')/i;
  for (const rel of [...walkTsxUnder('src/components'), ...walkTsxUnder('src/demo')]) {
    const code = readRepoFile(rel)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    assert.equal(nativeDateRe.test(code), false, `Found raw native date/datetime-local input in ${rel}`);
  }

  // 4) 4-tier ContentWidthId engine & exact CSS variable tokens (v4.8.8 unlocked --sk-flashcard-card-max-width + updated stage widths)
  const expectedWidths: Record<
    ContentWidthId,
    [string, string, string, string, string]
  > = {
    narrow: ['960px', '720px', '920px', '900px', '720px'],
    standard: ['1160px', '820px', '1080px', '1080px', '880px'],
    wide: ['1380px', '960px', '1280px', '1300px', '1080px'],
    full: ['100%', '100%', '100%', '100%', 'min(100%, 1340px)'],
  };
  assert.equal(CONTENT_WIDTH_PRESETS.length, 4);
  assert.equal(DEFAULT_APPEARANCE_CONFIG.contentWidth, 'wide');
  assert.equal(isContentWidthId('wide'), true);
  assert.equal(isContentWidthId('ultrawide'), false);

  for (const [id, [pageW, readW, splitW, fcStageW, fcCardW]] of Object.entries(expectedWidths) as Array<
    [ContentWidthId, [string, string, string, string, string]]
  >) {
    const preset = getContentWidthPreset(id);
    assert.equal(preset.pageMaxWidth, pageW);
    assert.equal(preset.readingMaxWidth, readW);
    assert.equal(preset.readingSplitMaxWidth, splitW);
    assert.equal(preset.flashcardStageMaxWidth, fcStageW);
    assert.equal(preset.flashcardCardMaxWidth, fcCardW);

    const widthTokens = resolveContentWidthTokens(id);
    assert.equal(widthTokens['--sk-page-max-width'], pageW);
    assert.equal(widthTokens['--sk-reading-max-width'], readW);
    assert.equal(widthTokens['--sk-reading-split-max-width'], splitW);
    assert.equal(widthTokens['--sk-flashcard-stage-max-width'], fcStageW);
    assert.equal(widthTokens['--sk-flashcard-card-max-width'], fcCardW);

    const normalized = normalizeAppearanceConfig({ contentWidth: id });
    assert.equal(normalized.contentWidth, id);
  }
  assert.equal(normalizeAppearanceConfig({ contentWidth: 'invalid' as ContentWidthId }).contentWidth, 'wide');

  // 5) Pre-paint width sync in BOTH Studio public/theme-init.js AND portable.html + tokens.css defaults
  const themeInitJs = readRepoFile('public/theme-init.js');
  const portableHtml = readRepoFile('portable.html');
  const tokensCss = readRepoFile('src/styles/tokens.css');
  for (const token of [
    '--sk-page-max-width',
    '--sk-reading-max-width',
    '--sk-reading-split-max-width',
    '--sk-flashcard-stage-max-width',
    '--sk-flashcard-card-max-width',
  ]) {
    assert.ok(themeInitJs.includes(token), `public/theme-init.js missing ${token}`);
    assert.ok(portableHtml.includes(token), `portable.html missing ${token}`);
    assert.ok(tokensCss.includes(token), `src/styles/tokens.css missing ${token}`);
  }
  assert.ok(tokensCss.includes('--z-popover: 70;'), 'tokens.css must define canonical --z-popover: 70');

  // 6) <PageSheet> integrated across all core pages (and no double-nesting when ExamDiagnosticWorkspace is embedded)
  const pageSheetConsumers = [
    'src/components/retention/MasteryDashboard.tsx',
    'src/components/retention/CollectionsView.tsx',
    'src/components/retention/FlashcardSession.tsx',
    'src/components/retention/ErrorNotebook.tsx',
    'src/components/retention/AnalyticsDashboard.tsx',
    'src/components/exam/ExamDiagnosticWorkspace.tsx',
    'src/components/study/ConceptGraph.tsx',
    'src/components/study/ModuleView.tsx',
  ];
  for (const rel of pageSheetConsumers) {
    assert.ok(readRepoFile(rel).includes('<PageSheet'), `${rel} must adopt <PageSheet>`);
  }
  const diagSrc = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  assert.ok(diagSrc.includes('if (embedded)'), 'ExamDiagnosticWorkspace must skip outer PageSheet when embedded');
});

// ---------------------------------------------------------------------------
// V34-2: Equal-Width Masonry 1..5, Front Dedup, Balanced htmlToEditableMarkdown
//        (Nested KaTeX Cloze + `<` Entities + Non-Glued Pills) & ClozeStudio Parity
// ---------------------------------------------------------------------------

test('V34-2: Equal-width masonry, front dedup, balanced htmlToEditableMarkdown & ClozeStudio fidelity', () => {
  // 1) Strictly equal-width 1..5 column templates + 5 independent column seed salts
  for (const cols of [1, 2, 3, 4, 5] as const) {
    assert.equal(MASONRY_COLUMN_TEMPLATES[cols], `repeat(${cols}, minmax(0, 1fr))`);
  }
  const seeds = [0, 1, 2, 3, 4].map((c) => computeColumnSeededMasonryProfile('card-x', c, false).columnSeed);
  assert.equal(new Set(seeds).size, 5, 'All 5 masonry columns must have distinct seed salts');
  const dist5 = distributeMasonryColumns(
    Array.from({ length: 15 }, (_, i) => ({ id: `m-${i}`, h: 150 + (i % 4) * 90 })),
    5,
    (x) => x.h,
  );
  assert.equal(dist5.length, 5);
  assert.equal(dist5.reduce((acc, col) => acc + col.length, 0), 15);

  // 2) Concept card with `<`, `>`, `&` entities in title & reason + 3 cue pills
  const concept = {
    id: 'c-attn-v34',
    moduleId: 'm1',
    titleEn: 'A < B & C > D',
    titleZh: '自注意力复杂度（n < d & O(n^2)）',
    priority: 'core',
    reason: '比较 n < d 且 a & b > 0 时的计算瓶颈',
    enHtml:
      '<ul><li>P1</li><li>P2</li><li>P3</li></ul><span class="katex"><annotation encoding="application/x-tex">O(n^2 d)</annotation></span>',
    zhHtml:
      '<ul><li>要点1</li><li>要点2</li><li>要点3</li></ul><span class="katex"><annotation encoding="application/x-tex">O(n^2 d)</annotation></span>',
    prereqs: ['p1', 'p2'],
    clozeItems: [],
  } as unknown as CompiledConceptBlock;

  const frontHtml = buildConceptCardFrontHtml(concept, 'zh-CN');
  assert.ok(frontHtml.includes('data-sk-kicker="concept"'));
  assert.ok(frontHtml.includes('data-sk-card-title="primary"'));
  assert.ok(frontHtml.includes('data-sk-callout="focus"'));
  assert.ok(frontHtml.includes('data-sk-cue-pills="true"'));

  const md = htmlToEditableMarkdown(frontHtml);
  assert.ok(md.includes('## 自注意力复杂度（n < d & O(n^2)）'), `Title entities lost: ${md}`);
  assert.ok(md.includes('A < B & C > D'), `Subtitle entities lost: ${md}`);
  assert.ok(md.includes('> **考查重心：**比较 n < d 且 a & b > 0 时的计算瓶颈'), `Callout entities lost: ${md}`);
  assert.ok(
    md.includes('`含 3 条核心要点` · `含 1 处核心公式/推导` · `衔接 2 个先修知识点`'),
    `3 cue pills must be cleanly separated, got: ${md}`,
  );

  // Rich marks & blockquotes with `<` never swallowed by tag stripping
  const bqWithLt = htmlToEditableMarkdown(
    '<blockquote class="sk-fc-callout"><p>当 a &lt; b 时成立</p></blockquote><p>后文段落</p>',
  );
  assert.ok(bqWithLt.includes('> 当 a < b 时成立') && bqWithLt.includes('后文段落'));

  const richMarksWithLt = htmlToEditableMarkdown(
    '<p><mark class="sk-hl-yellow">x &lt; y</mark> 和 <span class="sk-fg-red">p &lt; 0.05</span> <strong>结论</strong></p>',
  );
  assert.ok(richMarksWithLt.includes('==yellow:x < y=='));
  assert.ok(richMarksWithLt.includes('{c:red}p < 0.05{/c}'));
  assert.ok(richMarksWithLt.includes('**结论**'));

  // 3) Nested KaTeX inside .sk-cloze with data-cloze-color + entity-encoded data-hint round-trip
  const katexClozeHtml =
    '<p>若 <span class="sk-cloze sk-cloze-hl-red" data-cloze-color="red" data-hint="比较 a &lt; b &amp; c &gt; 0 关系"><span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>n</mi><mo>&lt;</mo><mi>d</mi></mrow><annotation encoding="application/x-tex">n &lt; d \\land x &gt; 0</annotation></semantics></math></span><span class="katex-html"><span class="base">n&lt;d</span></span></span></span>，则 <button class="sk-cloze" data-cloze-color="purple" data-hint="矩阵乘法"><span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">O(n^2 \\cdot d)</annotation></math></span><span class="katex-html"><span>O(n^2 d)</span></span></span></button>。</p>';
  const clozeMd = htmlToEditableMarkdown(katexClozeHtml);
  assert.ok(clozeMd.includes('{{@red|$n < d \\land x > 0$::比较 a < b & c > 0 关系}}'));
  assert.ok(clozeMd.includes('{{@purple|$O(n^2 \\cdot d)$::矩阵乘法}}'));

  const recompiled = compileFlashcardPairHtml({
    frontMarkdown: clozeMd,
    backMarkdown: '',
    autoDeriveBackFromFront: true,
  });
  assert.ok(recompiled.frontHtml.includes('data-cloze-color="red"'));
  assert.ok(recompiled.frontHtml.includes('data-cloze-color="purple"'));
  assert.ok(recompiled.frontHtml.includes('katex') && recompiled.backHtml.includes('katex'));
  assert.equal(htmlToEditableMarkdown(recompiled.frontHtml), clozeMd);

  // 4) Compiled blockquote callout survives user_flashcard sanitizer + stripRedundantConceptFrontHeaderHtml
  const editedMd = md.replace('考查重心', '核心考点');
  const editedPair = compileFlashcardPairHtml({
    frontMarkdown: editedMd,
    backMarkdown: '背面解析',
    autoDeriveBackFromFront: false,
  });
  const sanitizedFront = sanitizeStudyHtml(editedPair.frontHtml, { mode: 'user_flashcard' });
  assert.ok(sanitizedFront.includes('<blockquote') && sanitizedFront.includes('sk-fc-callout'));

  const strippedDefault = stripRedundantConceptFrontHeaderHtml(frontHtml, '自注意力复杂度（n < d & O(n^2)）');
  assert.equal(strippedDefault.includes('data-sk-kicker="concept"'), false);
  assert.equal(strippedDefault.includes('data-sk-card-title="primary"'), false);
  assert.ok(strippedDefault.includes('data-sk-callout="focus"'));

  const strippedEdited = stripRedundantConceptFrontHeaderHtml(
    editedPair.frontHtml,
    '自注意力复杂度（n < d & O(n^2)）',
  );
  assert.equal(strippedEdited.includes('概念主动回忆'), false);
  assert.equal(strippedEdited.includes('<h2'), false);
  assert.ok(strippedEdited.includes('核心考点'));

  // Custom user-renamed h2 MUST NEVER be wiped
  const strippedCustom = stripRedundantConceptFrontHeaderHtml(
    '<p>概念主动回忆</p><h2>用户自定义新标题</h2><p>正文</p>',
    '自注意力复杂度（n < d & O(n^2)）',
  );
  assert.ok(strippedCustom.includes('<h2>用户自定义新标题</h2>'));

  // 5) replaySystemCardPatch matches ClozeStudio preview verbatim & preserves untouched backHtml
  const fakeSysCard: StoredFsrsCard = {
    id: 'sys-v34',
    courseId: 'c1',
    cardType: 'concept',
    refId: 'c-attn-v34',
    conceptId: 'c-attn-v34',
    title: '自注意力复杂度（n < d & O(n^2)）',
    frontHtml,
    backHtml: '<p>原版背面 HTML</p>',
    dueAt: 0,
    reps: 0,
    lapses: 0,
    cardJson: '{}',
    updatedAt: '',
  };
  const baseline = extractCanonicalSystemCardBaseline(fakeSysCard);
  const patch = computeSystemCardContentPatch(baseline, {
    title: fakeSysCard.title,
    frontSource: editedMd,
    backSource: baseline.backSource,
    autoDeriveBackFromFront: false,
  });
  assert.ok(patch);
  const replayed = replaySystemCardPatch(fakeSysCard, patch);
  const preview = compileFlashcardPairHtml({
    frontMarkdown: editedMd,
    backMarkdown: baseline.backSource,
    autoDeriveBackFromFront: false,
    idPrefix: `sys-${fakeSysCard.id}`,
  });
  assert.equal(replayed.frontHtml, preview.frontHtml);
  assert.equal(replayed.backHtml, fakeSysCard.backHtml);

  // 6) ClozeStudioModal type-aware title & unmodified baseline parity
  const studioSrc = readRepoFile('src/components/retention/flashcards/ClozeStudioModal.tsx');
  assert.ok(studioSrc.includes('data-testid="cloze-studio-modal-title"'));
  assert.ok(studioSrc.includes('编辑系统概念闪卡'));
  assert.ok(studioSrc.includes('effectivePreviewFrontHtml'));
  assert.ok(studioSrc.includes('effectivePreviewBackHtml'));

  // Blockquote compiler linear performance sanity
  const bigBq = Array.from({ length: 1000 }, (_, i) => `> Line ${i}`).join('\n');
  const t0 = performance.now();
  const bqRes = compileFlashcardMarkdown(bigBq);
  assert.ok(performance.now() - t0 < 150);
  assert.ok(bqRes.html.includes('sk-fc-callout'));
});

// ---------------------------------------------------------------------------
// V34-3: Flashcard 4-Dock × Single/Split Action Rail & Zero-Jump Pointer DnD
// ---------------------------------------------------------------------------

test('V34-3: Flashcard rail 4 dock positions x 2 expand modes, resolveRailTrackSplit & Pointer DnD guards', () => {
  // 1) Backward-compatible normalization of dockPosition & expandMode
  const legacyNorm = normalizeFlashcardRailLayout({
    order: ['flag', 'star'],
    hiddenIds: ['edit'],
    moreDividerIndex: 4,
  });
  assert.equal(legacyNorm.dockPosition, 'right');
  assert.equal(legacyNorm.expandMode, 'single');

  for (const dock of ['left', 'right', 'top', 'bottom'] as const) {
    for (const mode of ['single', 'split'] as const) {
      const cfg = normalizeFlashcardRailLayout({
        ...DEFAULT_FLASHCARD_RAIL_LAYOUT,
        dockPosition: dock,
        expandMode: mode,
      });
      assert.equal(cfg.dockPosition, dock);
      assert.equal(cfg.expandMode, mode);
    }
  }
  const invalidNorm = normalizeFlashcardRailLayout({
    dockPosition: 'floating',
    expandMode: 'triple',
    moreDividerIndex: 999,
  });
  assert.equal(invalidNorm.dockPosition, 'right');
  assert.equal(invalidNorm.expandMode, 'single');
  assert.equal(invalidNorm.moreDividerIndex, DEFAULT_FLASHCARD_RAIL_LAYOUT.order.length);

  // 2) resolveRailTrackSplit: split mode expands into 2 tracks, and auto-splits when all pinned (>6 vertical / >7 horizontal)
  const splitExpanded = resolveRailTrackSplit({
    pinnedIds: ['flag', 'star', 'mastery', 'notes', 'edit'],
    moreIds: ['source', 'ai', 'mnemonic', 'boost', 'pause'],
    moreOpen: true,
    dockPosition: 'right',
    expandMode: 'split',
  });
  assert.equal(splitExpanded.isSplitActive, true);
  assert.equal(splitExpanded.splitFromPinned, false);
  assert.equal(splitExpanded.primaryIds.length, 5);
  assert.equal(splitExpanded.secondaryIds.length, 5);

  const autoSplitVert = resolveRailTrackSplit({
    pinnedIds: ['flag', 'star', 'mastery', 'notes', 'edit', 'source', 'ai', 'mnemonic'],
    moreIds: [],
    moreOpen: false,
    dockPosition: 'left',
    expandMode: 'split',
  });
  assert.equal(autoSplitVert.isSplitActive, true);
  assert.equal(autoSplitVert.splitFromPinned, true);
  assert.equal(autoSplitVert.primaryIds.length, 4);
  assert.equal(autoSplitVert.secondaryIds.length, 4);

  const singleMode = resolveRailTrackSplit({
    pinnedIds: ['flag', 'star', 'mastery', 'notes', 'edit'],
    moreIds: ['source', 'ai'],
    moreOpen: true,
    dockPosition: 'bottom',
    expandMode: 'single',
  });
  assert.equal(singleMode.isSplitActive, false);

  // 3) DeckSettingsDialog: zero HTML5 draggable, z-[var(--z-popover,70)] floating preview, blur/close cleanup
  const dlgSrc = readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx');
  assert.equal(/\bdraggable\b/.test(dlgSrc), false, 'DeckSettingsDialog must not use HTML5 draggable');
  assert.ok(dlgSrc.includes('data-testid="rail-dock-position-control"'));
  assert.ok(dlgSrc.includes('data-testid="rail-expand-mode-control"'));
  assert.ok(dlgSrc.includes('data-testid="rail-drag-floating-card"'));
  assert.ok(dlgSrc.includes('data-testid="rail-drag-floating-divider"'));
  assert.ok(dlgSrc.includes('z-[var(--z-popover,70)]'));
  assert.ok(dlgSrc.includes("window.addEventListener('blur', handleWindowBlur)"));

  // 4) VerticalFeedStage: supports all 4 docks + horizontal split empty primaryIds guard
  const stageSrc = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  assert.ok(stageSrc.includes('data-dock-position={dockPosition}'));
  assert.ok(stageSrc.includes('data-expand-mode={expandMode}'));
  assert.ok(stageSrc.includes("dockPosition === 'top'"));
  assert.ok(stageSrc.includes("dockPosition === 'bottom'"));
  assert.ok(stageSrc.includes('trackSplit.primaryIds.length > 0'));
});

// ---------------------------------------------------------------------------
// V34-4: Same-Paper Wide UnifiedSelect, Diagnostic Left/Right Anti-Deadlock
//        & Sitewide Circular <ChartResetButton>
// ---------------------------------------------------------------------------

test('V34-4: Same-paper UnifiedSelect, diagnostic anti-deadlock reducer & ChartResetButton coverage', () => {
  // 1) SamePaperLongitudinalPanel uses wide UnifiedSelect (no multi-paper pill wrap) & clears hover on switch
  const archiveSrc = readRepoFile('src/components/retention/ExamArchiveLongitudinalPanels.tsx');
  assert.ok(archiveSrc.includes('data-testid="same-paper-selector"'));
  assert.ok(archiveSrc.includes('preferredPopoverWidth={460}'));
  assert.ok(archiveSrc.includes('wrapOptionLabels'));
  assert.ok(archiveSrc.includes('setHoveredBucket(null)'));
  assert.ok(archiveSrc.includes('setHoveredSeries(null)'));
  assert.ok(archiveSrc.includes('testId="chart-reset-same-paper"'));
  assert.ok(archiveSrc.includes('testId="chart-reset-type-drift"'));
  assert.ok(archiveSrc.includes('testId="chart-reset-penetration"'));

  // 2) ExamDiagnosticWorkspace reducer: bidirectional anti-deadlock + compatible intersection preservation + scoped reset
  const facts = [
    { isCorrect: true, isTimeSink: false, quadrant: 'fast_right' },
    { isCorrect: true, isTimeSink: false, quadrant: 'slow_right' },
    { isCorrect: false, isTimeSink: false, quadrant: 'fast_wrong' },
    { isCorrect: false, isTimeSink: false, quadrant: 'slow_wrong' },
    { isCorrect: false, isTimeSink: true, quadrant: 'slow_wrong' },
  ] as unknown as Parameters<typeof workspaceReducer>[1] extends { facts?: infer F } ? NonNullable<F> : never;

  // Right slow_wrong -> Left correct: auto-decouples slow_wrong (no 0-bar deadlock)
  let s = workspaceReducer(INITIAL_WORKSPACE_STATE, {
    type: 'TOGGLE_SPEED_QUADRANT',
    value: 'slow_wrong',
    facts,
  });
  s = workspaceReducer(s, { type: 'TOGGLE_PACING_SERIES', value: 'correct', facts });
  assert.equal(s.speedQuadrants, undefined);
  assert.deepEqual(s.pacingSeries, ['correct']);

  // Left correct -> Right slow_wrong: auto-decouples correct
  s = workspaceReducer(INITIAL_WORKSPACE_STATE, {
    type: 'TOGGLE_PACING_SERIES',
    value: 'correct',
    facts,
  });
  s = workspaceReducer(s, { type: 'TOGGLE_SPEED_QUADRANT', value: 'slow_wrong', facts });
  assert.equal(s.pacingSeries, undefined);
  assert.deepEqual(s.speedQuadrants, ['slow_wrong']);

  // Right fast_right -> Left correct: compatible intersection stays intact!
  s = workspaceReducer(INITIAL_WORKSPACE_STATE, {
    type: 'TOGGLE_SPEED_QUADRANT',
    value: 'fast_right',
    facts,
  });
  s = workspaceReducer(s, { type: 'TOGGLE_PACING_SERIES', value: 'correct', facts });
  assert.deepEqual(s.speedQuadrants, ['fast_right']);
  assert.deepEqual(s.pacingSeries, ['correct']);

  // Scoped resets do not clobber unrelated panel filters
  const loaded = {
    ...INITIAL_WORKSPACE_STATE,
    filter: {
      questionIndexRange: [0, 5] as [number, number],
      onlyOverBudget: true,
      moduleIds: ['m1'],
      lossReasons: ['eliminated_correct', 'concept_gap'] as Array<'eliminated_correct' | 'concept_gap'>,
    },
    pacingSeries: ['correct'] as Array<'correct'>,
    speedQuadrants: ['fast_right'] as Array<'fast_right'>,
    confidenceLevels: ['guess'] as Array<'guess'>,
    onlyAnswerChanged: true,
  };
  const resetPacing = workspaceReducer(loaded, { type: 'RESET_PACING_PANEL' });
  assert.equal(resetPacing.pacingSeries, undefined);
  assert.equal(resetPacing.filter.questionIndexRange, undefined);
  assert.equal(resetPacing.filter.onlyOverBudget, false);
  assert.deepEqual(resetPacing.speedQuadrants, ['fast_right']);
  assert.deepEqual(resetPacing.filter.moduleIds, ['m1']);

  const resetHabits = workspaceReducer(loaded, { type: 'RESET_HABITS_PANEL' });
  assert.equal(resetHabits.speedQuadrants, undefined);
  assert.equal(resetHabits.confidenceLevels, undefined);
  assert.equal(resetHabits.onlyAnswerChanged, false);
  assert.deepEqual(resetHabits.filter.lossReasons, ['concept_gap']);
  assert.deepEqual(resetHabits.pacingSeries, ['correct']);
  assert.deepEqual(resetHabits.filter.questionIndexRange, [0, 5]);

  const cleared = workspaceReducer(loaded, { type: 'CLEAR_ALL' });
  assert.equal(cleared.pacingSeries, undefined);
  assert.equal(cleared.speedQuadrants, undefined);
  assert.equal(cleared.confidenceLevels, undefined);
  assert.equal(cleared.onlyAnswerChanged, false);
  assert.deepEqual(cleared.filter, {});

  // 3) ChartResetButton mounted across diagnostic & analytics interactive charts
  const diagSrc = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  for (const tid of ['chart-reset-type', 'chart-reset-module', 'chart-reset-pacing', 'chart-reset-habits']) {
    assert.ok(diagSrc.includes(`testId="${tid}"`), `ExamDiagnosticWorkspace missing ${tid}`);
  }
  const analyticsSrc = readRepoFile('src/components/retention/AnalyticsDashboard.tsx');
  assert.ok(analyticsSrc.includes('testId="chart-reset-obj-sub"'));
  const svgChartsSrc = readRepoFile('src/components/charts/SvgCharts.tsx');
  assert.ok(svgChartsSrc.includes('<ChartResetButton'));
});

// ---------------------------------------------------------------------------
// V34-5: 10L+12D Cross-Hue Themes, ACV Study Color Engine (25 Dynamic Vars +
//        Zero Quantization Drift + WCAG Floors + Dark Hue Collision Avoidance)
//        + First-Level Annotations Tab + Rule 18 CI Traps
// ---------------------------------------------------------------------------

test('V34-5: 10L+12D themes, ACV study-color-engine 25 vars & gamut clamping, Annotations tab & Rule 18 traps', () => {
  assert.equal(THEME_PRESETS.length, 22);
  assert.equal(LIGHT_THEME_PRESETS.length, 10);
  assert.equal(DARK_THEME_PRESETS.length, 12);

  // 1) All 22 presets emit all 25 study color CSS vars with strict gamut & WCAG floors
  for (const preset of THEME_PRESETS) {
    const cfg: AppearanceConfig = {
      ...DEFAULT_APPEARANCE_CONFIG,
      lightThemeId:
        preset.mode === 'light'
          ? (preset.id as LightThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.lightThemeId,
      darkThemeId:
        preset.mode === 'dark'
          ? (preset.id as DarkThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.darkThemeId,
    };
    const pal = resolveThemePalette(preset.mode, cfg);
    const tokens = resolveThemeTokens(preset.mode, cfg);

    for (const c of STUDY_COLORS) {
      const flagHex = tokens[`--flag-${c}`];
      const flagSoft = tokens[`--flag-${c}-soft`];
      const hlRgba = tokens[`--hl-${c}`];
      const annHex = tokens[`--sk-ann-${c}`];
      const fgHex = tokens[`--sk-fg-${c}`];
      assert.ok(flagHex && flagSoft && hlRgba && annHex && fgHex, `${preset.id} missing vars for ${c}`);

      const hlParsed = parseRgba(hlRgba);
      assert.ok(hlParsed, `${preset.id} invalid rgba for --hl-${c}: ${hlRgba}`);
      for (const hex of [flagHex, annHex, fgHex, hlParsed.hex]) {
        const hsl = hexToHsl(hex);
        assert.equal(
          isHueInStudyColorGamut(c, hsl.h),
          true,
          `${preset.id} ${c} escaped gamut: ${hex} (h=${hsl.h.toFixed(2)})`,
        );
      }

      const flagC = Math.min(computeContrastRatio(flagHex, pal.surface), computeContrastRatio(flagHex, pal.surfaceSubtle));
      const annC = Math.min(computeContrastRatio(annHex, pal.surface), computeContrastRatio(annHex, pal.surfaceSubtle));
      const fgC = Math.min(computeContrastRatio(fgHex, pal.surface), computeContrastRatio(fgHex, pal.surfaceSubtle));
      const hlComp = compositeOverSurface(hlParsed.hex, hlParsed.alpha, pal.surface);
      const hlTextC = computeContrastRatio(pal.foreground, hlComp);
      const hlDelta = computeRgbDistance(hlComp, pal.surface);

      assert.ok(flagC >= 4.5, `${preset.id} ${c} flagC=${flagC.toFixed(2)}`);
      assert.ok(annC >= 3.5, `${preset.id} ${c} annC=${annC.toFixed(2)}`);
      assert.ok(fgC >= 4.6, `${preset.id} ${c} fgC=${fgC.toFixed(2)}`);
      assert.ok(hlTextC >= 4.5, `${preset.id} ${c} hlTextC=${hlTextC.toFixed(2)}`);
      assert.ok(hlDelta >= 16, `${preset.id} ${c} hlDelta=${hlDelta.toFixed(1)}`);
    }
  }

  // 2) Dark purple surface collision avoidance on Dracula & Rosé Pine
  for (const darkId of ['dracula', 'rose-pine'] as const) {
    const pal = resolveThemePalette('dark', { ...DEFAULT_APPEARANCE_CONFIG, darkThemeId: darkId });
    const res = resolveAdaptiveStudyColorTokens(pal);
    assert.equal(res.colors.purple.collisionAvoided, true, `${darkId} must trigger purple collision avoidance`);
    assert.ok(res.colors.purple.flagContrast >= 4.5);
    assert.ok(res.colors.purple.highlightTextContrast >= 4.5);
    assert.ok(res.colors.purple.highlightSurfaceDelta >= 18);
  }

  // 3) Extreme custom seeds & hostile cross-hue/NaN/out-of-bounds clamping (zero quantization escape!)
  for (const seedBg of ['#000000', '#FFFFFF', '#282A36', '#191724', '#FF00FF']) {
    const pal = resolveThemePalette('dark', {
      ...DEFAULT_APPEARANCE_CONFIG,
      customSeedsDark: { background: seedBg, primary: '#FF00FF' },
    });
    const res = resolveAdaptiveStudyColorTokens(pal);
    for (const c of STUDY_COLORS) {
      assert.equal(isHueInStudyColorGamut(c, hexToHsl(res.colors[c].flag).h), true);
      assert.ok(res.colors[c].flagContrast >= 4.5);
    }
  }

  assert.equal(clampStudyColorTuning('red', { hueNorm: Number.NaN }), undefined);
  const clampedHostile = clampStudyColorTuning('red', { hueNorm: -999, chromaNorm: 999, intensityNorm: 5 });
  assert.deepEqual(clampedHostile, { hueNorm: 0, chromaNorm: 1, intensityNorm: 1 });

  for (const c of STUDY_COLORS) {
    for (const hostileHex of ['#000000', '#FFFFFF', '#0000FF', '#00FF00', '#FF0000', '#FF00FF', '#FFFF00']) {
      for (const surf of ['#FFFFFF', '#282A36', '#191724', '#000000']) {
        const clamped = clampToStudyColorGamut(c, hostileHex, [surf]);
        assert.equal(
          isHueInStudyColorGamut(c, hexToHsl(clamped.hex).h),
          true,
          `clampToStudyColorGamut(${c}, ${hostileHex}, ${surf}) escaped gamut: ${clamped.hex}`,
        );
        assert.ok(computeContrastRatio(clamped.hex, surf) >= 4.5);
      }
    }
  }

  // 4) AppearanceDialog 4 top-level tabs with first-level annotations tab & no duplicate bottom jump card
  const appDlgSrc = readRepoFile('src/components/shell/AppearanceDialog.tsx');
  assert.ok(appDlgSrc.includes("type AppearanceTabId = 'theme' | 'annotations' | 'typography' | 'language'"));
  assert.ok(appDlgSrc.includes('StudyAnnotationsColorPanel'));
  assert.equal(appDlgSrc.includes('appearance-open-color-legend-btn'), false);

  // 5) Live audit:ui PASS + Rule 18 negative traps
  const liveAudit = auditUiConsistency(ROOT);
  assert.equal(liveAudit.status, 'ok', `Live audit:ui failed:\n${liveAudit.violations.join('\n')}`);

  const trapNativeDate = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/BadDatePicker.tsx',
        content: '<input type="datetime-local" value={v} onChange={fn} />',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapNativeDate.status, 'fail');
  assert.ok(trapNativeDate.violations[0].includes('Rule 18'));

  const trapDraggable = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/DeckSettingsDialog.tsx',
        content: 'const prevOpenRef = useRef(false); return <div draggable={true}>row</div>;',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapDraggable.status, 'fail');
  assert.ok(trapDraggable.violations.some((v) => v.includes('Rule 18') && v.includes('draggable')));

  const trapAsymmetricMasonry = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/lib/flashcard-preview.ts',
        content: `export const MASONRY_COLUMN_TEMPLATES = { 2: 'minmax(0, 1.07fr) minmax(0, 0.93fr)' };`,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapAsymmetricMasonry.status, 'fail');
  assert.ok(trapAsymmetricMasonry.violations.some((v) => v.includes('Rule 18') && v.includes('MASONRY_COLUMN_TEMPLATES')));
});
