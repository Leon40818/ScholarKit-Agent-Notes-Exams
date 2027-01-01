import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TocItem } from '@schema/index';
import {
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MAX,
  LEFT_SIDEBAR_MIN,
  MAIN_CONTENT_MIN_WIDTH,
  RIGHT_TOC_DEFAULT,
  RIGHT_TOC_MAX,
  RIGHT_TOC_MIN,
  clampSidebarWidths,
  findParentTocSectionId,
  groupModuleTocSections,
} from '../src/lib/sidebar-layout';
import { DEFAULT_FSRS_DECK_SETTINGS } from '../src/lib/fsrs-session';
import { applyDefaultClozeToggleToMarkdown } from '../src/lib/flashcard-markdown';
import { SHORTCUT_DEFINITIONS } from '../src/lib/shortcuts';
import {
  auditUiConsistency,
  auditUiConsistencyFromEntries,
} from '../scripts/audit-ui-consistency';

const REPO_ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// V28-1..V28-4: KnowledgeCard Relations, Pure CSS Bubble, Migration & Dedupe
// ---------------------------------------------------------------------------

test('V28-1..4: KnowledgeCard 3 independent relation rows, pure CSS outline bubble, legacy note migration & body-first annotations', () => {
  const kc = readRepoFile('src/components/study/KnowledgeCard.tsx');
  assert.ok(kc.includes('RelationChipRow'), 'KnowledgeCard must render RelationChipRow per relation group');
  assert.ok(kc.includes('concept-relation-group-'), 'KnowledgeCard must isolate prereqs/unlocks/confusable into 3 independent rows');
  assert.ok(kc.includes('ResizeObserver'), 'KnowledgeCard relation collapse must measure actual >2-row overflow');

  const tokens = readRepoFile('src/styles/tokens.css');
  assert.ok(
    tokens.includes('--sk-ann-bubble-ink') && tokens.includes('content: attr(data-count)'),
    'tokens.css must render paper-ink outline annotation bubble via pure CSS attr(data-count)',
  );
  const textDeco = readRepoFile('src/lib/text-decorations.ts');
  assert.equal(textDeco.includes('💬'), false, 'Annotation bubble must not contain 💬 emoji');

  const db = readRepoFile('src/engine/db.ts');
  const ctx = readRepoFile('src/engine/study-context.tsx');
  assert.ok(db.includes('migrateLegacyConceptNote'), 'db.ts must migrate legacy concept.note into annotations');
  assert.ok(ctx.includes('migrateLegacyConceptNote'), 'study-context.tsx reloadStorage must migrate legacy concept.note');

  const ann = readRepoFile('src/components/study/ConceptAnnotationsPanel.tsx');
  assert.ok(
    ann.includes('annotation-color-toggle-') && ann.includes('annotation-color-picker-'),
    'ConceptAnnotationsPanel must fold 5-color selector behind a subtle bottom pill so note body stays primary',
  );
});

// ---------------------------------------------------------------------------
// V28-5..V28-7: Cloze Interaction, Cloze Studio, Cloze Manager & Question Drawer
// ---------------------------------------------------------------------------

test('V28-5..7: Cloze selection delete + click toggle + auto-grow pill, Studio Undo/Redo, custom-first Manager & unified Question Drawer', () => {
  const askBar = readRepoFile('src/components/ai/SelectionAskBar.tsx');
  assert.ok(
    askBar.includes('selection-remove-cloze'),
    'SelectionAskBar must expose selection-remove-cloze button when selection overlaps any system/custom cloze by >=1 char',
  );

  const richHtml = readRepoFile('src/components/study/RichHtml.tsx');
  assert.equal(richHtml.includes('sk-cloze-dismiss-btn'), false, 'Hover cloze dismiss x must be removed');
  assert.ok(
    richHtml.includes('data-local-masked'),
    'Direct click on .sk-cloze must toggle between revealed answer and masked pill in both modes',
  );

  const studio = readRepoFile('src/components/retention/flashcards/ClozeStudioModal.tsx');
  assert.ok(studio.includes('cloze-studio-btn-undo') && studio.includes('cloze-studio-btn-redo'), 'ClozeStudioModal must support Undo/Redo');
  assert.equal(studio.includes('system-cloze-toggle-bar'), false, 'Separate per-item top system-cloze bar must remain removed');
  assert.ok(
    studio.includes('cloze-studio-default-clozes-check'),
    'ClozeStudioModal must merge all-or-none Default Clozes checkbox inside cloze-studio-highlight-link-bar',
  );

  const kc = readRepoFile('src/components/study/KnowledgeCard.tsx');
  assert.ok(kc.includes('pulseClozeInDom'), 'Cloze manager locate must spotlight & pulse matching cloze in DOM');
  assert.ok(
    kc.includes('data-testid="concept-cloze-manager-panel"') && !kc.includes('opacity-25'),
    'Cloze manager must render as non-blocking in-flow panel without hover opacity dimming',
  );

  const drawer = readRepoFile('src/components/shell/ContextDrawer.tsx');
  const preview = readRepoFile('src/components/shell/DrawerQuestionPreview.tsx');
  const analytics = readRepoFile('src/components/retention/AnalyticsDashboard.tsx');
  const examWb = readRepoFile('src/components/exam/ExamWorkbench.tsx');
  assert.ok(drawer.includes('DrawerQuestionPreview'), 'ContextDrawer must render DrawerQuestionPreview in Tab 1');
  assert.ok(preview.includes('<QuestionCard') && preview.includes('inDrawer'), 'DrawerQuestionPreview must reuse QuestionCard inDrawer');
  assert.ok(
    analytics.includes('onJumpToQuestion') && analytics.includes('openQuestionDrawer'),
    'AnalyticsDashboard must wire onJumpToQuestion to openQuestionDrawer so historical report inspect button works',
  );
  assert.ok(
    examWb.includes('openQuestionDrawer') && kc.includes('openQuestionDrawer'),
    'ExamWorkbench and KnowledgeCard must route question clicks to non-disruptive ContextDrawer',
  );
});

// ---------------------------------------------------------------------------
// V28-8..V28-11: Filters, Review Settings, Immersive Flashcards, Cmd+K & Topbar
// ---------------------------------------------------------------------------

test('V28-8..11: Carrier B filters, Review Settings + PageInfoButton, unified horizontal flashcards, CommandPalette & Topbar', () => {
  const colView = readRepoFile('src/components/retention/CollectionsView.tsx');
  assert.ok(colView.includes('CollectionsInlineFilterPanel'), 'CollectionsView must adopt Carrier B CollectionsInlineFilterPanel');
  assert.equal(
    colView.includes('collections-cloze-toggle'),
    false,
    'CollectionsView removes duplicate local cloze toggle in favor of single-entry TopbarClozeSplitControl (v4.8.6 W1-T3)',
  );
  assert.ok(
    colView.includes('collections-cloze-banner'),
    'CollectionsView preserves topbar-driven inline cloze reveal/mask banner',
  );

  assert.equal(DEFAULT_FSRS_DECK_SETTINGS.quickNextRating, 'good', 'Default quick-next flashcard swipe/key rating must be "good"');

  const deckSettings = readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx');
  assert.ok(deckSettings.includes('<UnderlineTabs'), 'DeckSettingsDialog must use <UnderlineTabs>');
  assert.ok(deckSettings.includes('learningStepsMinutes'), 'DeckSettingsDialog must expose learningStepsMinutes');
  assert.ok(deckSettings.includes('quickNextRating'), 'DeckSettingsDialog must allow configuring quickNextRating binding');
  assert.ok(deckSettings.includes('evaluateSafeSrsFormulaHours'), 'DeckSettingsDialog must include live formula dry-run sandbox preview');

  const pageInfoConsumers = [
    'src/components/retention/MasteryDashboard.tsx',
    'src/components/study/ModuleView.tsx',
    'src/components/retention/FlashcardSession.tsx',
    'src/components/retention/flashcards/DeckSettingsDialog.tsx',
    'src/components/exam/ExamWorkbench.tsx',
    'src/components/retention/CollectionsView.tsx',
    'src/components/retention/ErrorNotebook.tsx',
    'src/components/retention/AnalyticsDashboard.tsx',
  ];
  for (const rel of pageInfoConsumers) {
    assert.ok(readRepoFile(rel).includes('<PageInfoButton'), `${rel} must mount shared <PageInfoButton>`);
  }

  const shortcutIds = new Set(SHORTCUT_DEFINITIONS.map((d) => d.id));
  assert.ok(shortcutIds.has('flashcard-next') && shortcutIds.has('flashcard-prev'), 'Shortcuts registry must include flashcard-next & flashcard-prev');

  const flashSession = readRepoFile('src/components/retention/FlashcardSession.tsx');
  const stage = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  const face = readRepoFile('src/components/retention/flashcards/FlashcardCardFace.tsx');
  assert.equal(flashSession.includes('flashcard-mode-switcher'), false, 'FlashcardSession must unify into horizontal immersive mode without split mode switcher');
  assert.ok(flashSession.includes('flashcard-immersive-topbar'), 'FlashcardSession must enter distraction-free immersive topbar during study');
  assert.ok(
    stage.includes('feed-rail-more-items') && stage.includes('feed-rail-more-collapse'),
    'Right rail More actions must fold down inside the single-axis circular rail with bottom Collapse',
  );
  assert.ok(face.includes('enableTapToFlip') && face.includes('onToggleFlip'), 'FlashcardCardFace must support clicking card blank space to flip and flip back');

  const cmdk = readRepoFile('src/components/shell/CommandPalette.tsx');
  assert.ok(cmdk.includes('cmdk-filter-toggle') && cmdk.includes('<FilterSection'), 'CommandPalette must use default-collapsed FilterSection filters');
  assert.equal(cmdk.includes('<fieldset'), false, 'CommandPalette must not nest <fieldset> rounded boxes');
  assert.ok(
    cmdk.includes('cmdk-quick-actions-group') && cmdk.includes('renderQuickActionsGroup()'),
    'CommandPalette must promote searchable Quick Actions to the top',
  );

  const exportDlg = readRepoFile('src/components/shell/ExportCenterDialog.tsx');
  assert.equal(exportDlg.includes('<fieldset'), false, 'ExportCenterDialog must replace nested <fieldset> boxes with <FilterSection>');
});

// ---------------------------------------------------------------------------
// V28-12: Dual Knowledge Graphs Isolation No-Op & Single-Entry Consolidation
// ---------------------------------------------------------------------------

test('V28-12: DAG & SemanticBubbleGraph lock neighborhood blank-click NO-OP, centered zoomAt & unified GraphInlineFilterPanel', () => {
  const dag = readRepoFile('src/components/study/ConceptGraph.tsx');
  const bubble = readRepoFile('src/components/study/SemanticBubbleGraph.tsx');
  const panel = readRepoFile('src/components/study/GraphInlineFilterPanel.tsx');

  assert.ok(dag.includes('if (isolateNeighborhood) return;'), 'DAG blank canvas click must NO-OP during neighborhood isolation');
  assert.ok(bubble.includes('if (isolateNeighborhood) {'), 'Bubble blank canvas click must NO-OP during neighborhood isolation');
  assert.ok(dag.includes('<GraphInlineFilterPanel') && !dag.includes('<ConceptFilterBar'), 'ConceptGraph must use Carrier B GraphInlineFilterPanel instead of floating ConceptFilterBar');
  assert.ok(panel.includes('<InlineCollapsibleFilterBar') && panel.includes('graph-hide-low-importance-btn'), 'GraphInlineFilterPanel must hold the single Hide Low (C/D) switch');
  assert.ok(bubble.includes('onZoomIn={() => zoomAt(1.2)}') && bubble.includes('onZoomOut={() => zoomAt(1 / 1.2)}'), 'SemanticBubbleGraph +/- buttons must zoom around canvas center via zoomAt');
  assert.ok(dag.includes('externalFullscreen') && bubble.includes('externalFullscreen'), 'Both graphs must share a single unified fullscreen container without z-30/z-40 conflict');
});

// ---------------------------------------------------------------------------
// V28-13: Resizable Sidebars Width Clamping Invariants (>= 520px Main Column)
// ---------------------------------------------------------------------------

test('V28-13: clampSidebarWidths enforces 200-420 / 196-400 bounds & preserves >= 520px reading column', () => {
  // Default comfortable 1440px viewport
  const comfort = clampSidebarWidths({
    leftWidth: LEFT_SIDEBAR_DEFAULT,
    rightTocWidth: RIGHT_TOC_DEFAULT,
    viewportWidth: 1440,
    leftVisible: true,
    rightTocVisible: true,
    drawerWidth: 0,
  });
  assert.equal(comfort.leftWidth, 256);
  assert.equal(comfort.rightTocWidth, 240);
  assert.ok(1440 - comfort.leftWidth - comfort.rightTocWidth >= MAIN_CONTENT_MIN_WIDTH);

  // Hard min/max clamping
  const extreme = clampSidebarWidths({
    leftWidth: 999,
    rightTocWidth: 50,
    viewportWidth: 1920,
    leftVisible: true,
    rightTocVisible: true,
    drawerWidth: 0,
  });
  assert.equal(extreme.leftWidth, LEFT_SIDEBAR_MAX);
  assert.equal(extreme.rightTocWidth, RIGHT_TOC_MIN);

  // Tight desktop viewport (1280px) with both sidebars + user dragging left handle wider
  const tightLeftDrag = clampSidebarWidths({
    leftWidth: 420,
    rightTocWidth: 380,
    viewportWidth: 1280,
    leftVisible: true,
    rightTocVisible: true,
    drawerWidth: 0,
    activeEdge: 'left',
  });
  assert.ok(
    1280 - tightLeftDrag.leftWidth - tightLeftDrag.rightTocWidth >= MAIN_CONTENT_MIN_WIDTH,
    'Center reading area must stay >= 520px when dragging left sidebar wide',
  );
  assert.ok(tightLeftDrag.leftWidth >= LEFT_SIDEBAR_MIN && tightLeftDrag.leftWidth <= LEFT_SIDEBAR_MAX);
  assert.ok(tightLeftDrag.rightTocWidth >= RIGHT_TOC_MIN && tightLeftDrag.rightTocWidth <= RIGHT_TOC_MAX);

  // Desktop viewport with open right ContextDrawer (520px) shrinks left max cleanly
  const withDrawer = clampSidebarWidths({
    leftWidth: 400,
    rightTocWidth: RIGHT_TOC_DEFAULT,
    viewportWidth: 1280,
    leftVisible: true,
    rightTocVisible: false,
    drawerWidth: 520,
    activeEdge: 'left',
  });
  assert.equal(withDrawer.leftWidth, 240, '1280 - 520 drawer - 520 main = 240 max left width');
  assert.equal(withDrawer.maxLeft, 240);
  assert.equal(RIGHT_TOC_MAX, 400);
});

// ---------------------------------------------------------------------------
// V28-14: Collapsible Module TOC Section Grouping & Parent Lookup
// ---------------------------------------------------------------------------

test('V28-14: groupModuleTocSections preserves leading orphans, groups H2->H3 & resolves parent section IDs', () => {
  const sampleToc: TocItem[] = [
    { id: 'intro-concept', text: 'Leading Orphan Concept', level: 3, conceptId: 'c0' },
    { id: 'sec-1', text: '1. Foundations', level: 2 },
    { id: 'concept-c1', text: 'ACID Properties', level: 3, conceptId: 'c1' },
    { id: 'concept-c2', text: 'Write-Ahead Logging', level: 3, conceptId: 'c2' },
    { id: 'sec-2', text: '2. Summary (No Children)', level: 2 },
    { id: 'sec-3', text: '3. Concurrency', level: 2 },
    { id: 'concept-c3', text: '2PL Protocol', level: 3, conceptId: 'c3' },
  ];

  const grouped = groupModuleTocSections(sampleToc);
  assert.equal(grouped.length, 4);
  assert.equal(grouped[0].kind, 'orphan');
  if (grouped[0].kind === 'orphan') {
    assert.equal(grouped[0].item.id, 'intro-concept');
  }

  assert.equal(grouped[1].kind, 'section');
  if (grouped[1].kind === 'section') {
    assert.equal(grouped[1].id, 'sec-1');
    assert.deepEqual(grouped[1].children.map((c) => c.id), ['concept-c1', 'concept-c2']);
  }

  assert.equal(grouped[2].kind, 'section');
  if (grouped[2].kind === 'section') {
    assert.equal(grouped[2].id, 'sec-2');
    assert.equal(grouped[2].children.length, 0);
  }

  assert.equal(grouped[3].kind, 'section');
  if (grouped[3].kind === 'section') {
    assert.equal(grouped[3].id, 'sec-3');
    assert.deepEqual(grouped[3].children.map((c) => c.id), ['concept-c3']);
  }

  assert.equal(findParentTocSectionId(grouped, 'concept-c2'), 'sec-1');
  assert.equal(findParentTocSectionId(grouped, 'concept-c3'), 'sec-3');
  assert.equal(findParentTocSectionId(grouped, 'sec-1'), null);
  assert.equal(findParentTocSectionId(grouped, 'intro-concept'), null);
  assert.equal(findParentTocSectionId(grouped, null), null);
});

// ---------------------------------------------------------------------------
// V28-15: Automated UI Consistency Auditor (Positive Clean Repo + Negative Traps)
// ---------------------------------------------------------------------------

test('V28-15: auditUiConsistency passes live repo with 0 violations and catches negative regressions', () => {
  const live = auditUiConsistency(REPO_ROOT);
  assert.equal(live.status, 'ok', `Live repo must have 0 UI consistency violations: ${live.violations.join('; ')}`);
  assert.equal(live.violations.length, 0);

  // Negative sample 1: wild hand-rolled bg-surface-subtle p-0.5 slider
  const negSlider = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/study/FakeWidget.tsx',
        content: `<div className="inline-flex rounded-md border bg-surface-subtle p-0.5">bad</div>`,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(negSlider.status, 'fail');
  assert.ok(negSlider.violations.some((v) => v.includes('bg-surface-subtle p-0.5')));

  // Negative sample 2: raw <fieldset> box & deprecated "牌组设置" label & sm:px override on sk-modal-header
  const negMulti = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/shell/FakeModal.tsx',
        content: `
          <div className="sk-modal-header sm:px-5">牌组设置</div>
          <fieldset className="rounded-xl border">nested</fieldset>
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(negMulti.status, 'fail');
  assert.ok(negMulti.violations.length >= 3, 'Negative audit must catch fieldset, modal header pr-12 override & deprecated label');
});

// ---------------------------------------------------------------------------
// V28-16: Cloze Studio Unified Default-Cloze All-or-None Linkage Toggle
// ---------------------------------------------------------------------------

test('V28-16: applyDefaultClozeToggleToMarkdown toggles default clozes all-or-none without harming highlights, code or manual edits', () => {
  const detected = [
    { text: 'ACID', hint: '四大特性' },
    { text: 'WAL', hint: '' },
  ];
  const initial =
    'Transaction guarantees {{ACID::四大特性}}, uses {{WAL}}, keeps {{@red|Atomicity}}, custom {{2PL}}, and code `ACID` with ==yellow:WAL==.';

  // 1. Uncheck Default Clozes -> unwraps ACID & WAL only, keeps colored cloze, user cloze, code & highlight intact
  const off = applyDefaultClozeToggleToMarkdown(initial, false, detected);
  assert.equal(off.restoredToPlainCount, 2);
  assert.equal(off.preservedManualEditCount, 0);
  assert.equal(
    off.markdown,
    'Transaction guarantees ACID, uses WAL, keeps {{@red|Atomicity}}, custom {{2PL}}, and code `ACID` with ==yellow:WAL==.',
  );

  // 2. Re-check Default Clozes -> restores ACID (with hint) & WAL cleanly without touching code or ==yellow:WAL==
  const on = applyDefaultClozeToggleToMarkdown(off.markdown, true, detected);
  assert.equal(on.convertedToClozeCount, 2);
  assert.equal(on.markdown, initial);

  // 3. Preserves manually edited hint on a default cloze when toggling off
  const manualHintMd = 'Check {{ACID::my custom hint}} and {{WAL}}.';
  const offManual = applyDefaultClozeToggleToMarkdown(manualHintMd, false, detected);
  assert.equal(offManual.restoredToPlainCount, 1);
  assert.equal(offManual.preservedManualEditCount, 1);
  assert.equal(offManual.markdown, 'Check {{ACID::my custom hint}} and WAL.');

  // 4. Word-boundary safety: turning ON does not wrap substring inside another ASCII word (e.g. ACIDITY / WALLET)
  const boundaryMd = 'ACIDITY and WALLET mention ACID once.';
  const onBoundary = applyDefaultClozeToggleToMarkdown(boundaryMd, true, [{ text: 'ACID', hint: '' }]);
  assert.equal(onBoundary.convertedToClozeCount, 1);
  assert.equal(onBoundary.markdown, 'ACIDITY and WALLET mention {{ACID}} once.');
});
