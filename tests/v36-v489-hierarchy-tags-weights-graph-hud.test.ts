import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeWeightedMasonryProfile,
  type MasonryWeightTelemetry,
} from '../src/lib/flashcard-preview';
import {
  FLASHCARD_HEALTH_BADGE_STYLE,
  FLASHCARD_TYPE_BADGE_STYLE,
  formatFlashcardFooterTelemetry,
  resolveFlashcardHealthBadgeMeta,
  resolveFlashcardTypeBadgeMeta,
  type FlashcardSemanticTypeKey,
} from '../src/lib/flashcard-tag-semantics';
import {
  GRAPH_HUD_AVOIDANCE_METRICS,
  computeGraphHudAvoidance,
} from '../src/lib/graph-hud-avoidance';
import {
  DEFAULT_FLASHCARD_RAIL_LAYOUT,
  deriveExpandModeFromRailStyle,
  normalizeFlashcardRailLayout,
  type FlashcardRailIconShape,
  type FlashcardVerticalRailStyle,
} from '../src/lib/fsrs-session';
import {
  getAiMemoryDrawerTabGuides,
  getAiPromptManagerTabGuides,
  getAiSettingsTabGuides,
  getAppearanceTabGuides,
  getClozeStudioTabGuides,
  getContextDrawerTabGuides,
  getExportCenterTabGuides,
  getShortcutHelpTabGuides,
} from '../src/lib/tab-info-guides';
import {
  auditUiConsistency,
  auditUiConsistencyFromEntries,
} from '../scripts/audit-ui-consistency';

const ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

// ---------------------------------------------------------------------------
// V36-1: Learner-First Masonry Weighting (`computeWeightedMasonryProfile`)
// ---------------------------------------------------------------------------

test('V36-1: Learner-first masonry weighting (C-leech > S-mastered across 5x50, mastered S -> compact, unmastered ROI order & non-finite safety)', () => {
  // 1) C-tier + leech(4) + L2 weak strictly outranks S-tier + mastered(L5) + 0 lapses across 5 columns x 50 seeds
  for (let colIdx = 0; colIdx < 5; colIdx++) {
    for (let seedIdx = 0; seedIdx < 50; seedIdx++) {
      const cLeech = computeWeightedMasonryProfile({
        cardId: `seed-c-leech-${seedIdx}`,
        colIdx,
        importanceTier: 'C',
        lapses: 4,
        leechThreshold: 4,
        masteryLevel: 2,
        contentLength: 200,
      });
      const sMastered = computeWeightedMasonryProfile({
        cardId: `seed-s-mastered-${seedIdx}`,
        colIdx,
        importanceTier: 'S',
        lapses: 0,
        leechThreshold: 4,
        masteryLevel: 5,
        contentLength: 200,
      });

      assert.ok(
        cLeech.weightScore > sMastered.weightScore,
        `col=${colIdx} seed=${seedIdx}: C-leech (${cLeech.weightScore}) must strictly outrank S-mastered (${sMastered.weightScore})`,
      );
      assert.equal(
        cLeech.weightTier,
        'hero',
        `col=${colIdx} seed=${seedIdx}: C-tier leech + L2 weak must land in hero`,
      );
      assert.equal(
        sMastered.weightTier,
        'compact',
        `col=${colIdx} seed=${seedIdx}: S-tier mastered(L5) with 0 lapses must land in compact`,
      );
      assert.ok(cLeech.backMaxHeightRem > sMastered.backMaxHeightRem);
      assert.ok(cLeech.frontOnlyMinHeightRem > sMastered.frontOnlyMinHeightRem);
      assert.equal(cLeech.weightBreakdown.primaryDriver, 'fragility');
      assert.equal(sMastered.weightBreakdown.primaryDriver, 'mastered');
      assert.equal(
        sMastered.weightBreakdown.effectiveImportance,
        7,
        'Mastered S-tier (0 lapses) must attenuate importance by 0.35x (20 -> 7)',
      );
      assert.ok(
        cLeech.weightBreakdown.jitter >= -6 && cLeech.weightBreakdown.jitter <= 6,
        'Jitter must stay strictly bounded in [-6, +6]',
      );
    }
  }

  // 2) Unmastered equal fragility follows strict S > A > B > C > D ROI order across 5 columns x 50 seeds
  const tiers = ['S', 'A', 'B', 'C', 'D'] as const;
  for (let colIdx = 0; colIdx < 5; colIdx++) {
    for (let seedIdx = 0; seedIdx < 50; seedIdx++) {
      const profiles = tiers.map((importanceTier) =>
        computeWeightedMasonryProfile({
          cardId: `roi-order-${seedIdx}`,
          colIdx,
          importanceTier,
          lapses: 0,
          masteryLevel: 0,
          contentLength: 180,
        }),
      );
      for (let i = 0; i < profiles.length - 1; i++) {
        assert.ok(
          profiles[i].weightScore > profiles[i + 1].weightScore,
          `col=${colIdx} seed=${seedIdx}: unmastered ${tiers[i]} (${profiles[i].weightScore}) must outrank ${tiers[i + 1]} (${profiles[i + 1].weightScore})`,
        );
        assert.ok(
          profiles[i].weightBreakdown.effectiveImportance >
            profiles[i + 1].weightBreakdown.effectiveImportance,
        );
      }
      assert.equal(profiles[0].weightBreakdown.primaryDriver, 'roi');
    }
  }

  // 3) Transparent weightBreakdown & primaryDriver coverage across weakness / intent / roi / fragility / mastered
  const weakOnly = computeWeightedMasonryProfile({
    cardId: 'driver-weak',
    colIdx: 1,
    importanceTier: 'D',
    lapses: 0,
    masteryLevel: 1,
  });
  assert.equal(weakOnly.weightBreakdown.primaryDriver, 'weakness');
  assert.equal(weakOnly.weightBreakdown.personalFragility, 24);

  const intentDriven = computeWeightedMasonryProfile({
    cardId: 'driver-intent',
    colIdx: 2,
    importanceTier: 'C',
    lapses: 0,
    masteryLevel: 3,
    boosted: true,
    flagged: true,
    starred: true,
  });
  assert.equal(intentDriven.weightBreakdown.curationIntent, 16, 'Curation intent must cap cleanly at 16');
  assert.equal(intentDriven.weightBreakdown.primaryDriver, 'intent');

  // 4) Non-finite / hostile telemetry safety (NaN, Infinity, -Infinity, negative & OOB values)
  const hostileInputs: MasonryWeightTelemetry[] = [
    {
      cardId: 'hostile-nan',
      colIdx: Number.NaN,
      importanceTier: 'S',
      lapses: Number.NaN,
      leechThreshold: Number.NaN,
      masteryLevel: Number.NaN,
      contentLength: Number.NaN,
    },
    {
      cardId: 'hostile-inf',
      colIdx: Number.POSITIVE_INFINITY,
      importanceTier: 'A',
      lapses: Number.POSITIVE_INFINITY,
      leechThreshold: 0,
      masteryLevel: Number.POSITIVE_INFINITY,
      contentLength: Number.POSITIVE_INFINITY,
    },
    {
      cardId: 'hostile-neg-inf',
      colIdx: Number.NEGATIVE_INFINITY,
      lapses: Number.NEGATIVE_INFINITY,
      leechThreshold: -5,
      masteryLevel: Number.NEGATIVE_INFINITY,
      contentLength: -999,
    },
  ];
  for (const hostile of hostileInputs) {
    const p = computeWeightedMasonryProfile(hostile);
    assert.ok(Number.isFinite(p.weightScore) && p.weightScore >= 0 && p.weightScore <= 100);
    assert.ok(Number.isFinite(p.backMaxHeightRem) && p.backMaxHeightRem > 0);
    assert.ok(Number.isFinite(p.frontMaxHeightRem) && p.frontMaxHeightRem > 0);
    assert.ok(Number.isFinite(p.cardMinHeightRem) && p.cardMinHeightRem > 0);
    assert.ok(Number.isFinite(p.frontOnlyMinHeightRem) && p.frontOnlyMinHeightRem > 0);
    assert.ok(Number.isFinite(p.weightBreakdown.personalFragility));
    assert.ok(Number.isFinite(p.weightBreakdown.effectiveImportance));
    assert.ok(Number.isFinite(p.weightBreakdown.curationIntent));
    assert.ok(Number.isFinite(p.weightBreakdown.jitter));
    assert.ok(['hero', 'elevated', 'standard', 'compact'].includes(p.weightTier));
  }
});

// ---------------------------------------------------------------------------
// V36-2: Top-Left Flashcard Tag Priority & 4-Type Color Semantics
// ---------------------------------------------------------------------------

test('V36-2: 5-tier health badge priority, 4-type distinct non-gray hues & shared consumer Top-Left / borderless footer order', () => {
  // 1) Strict 5-tier priority resolution: leech -> weak -> mastered -> consolidating -> new
  const leechOverridesMastered = resolveFlashcardHealthBadgeMeta({
    lapses: 4,
    leechThreshold: 4,
    masteryLevel: 5,
    reps: 10,
    isEn: false,
  });
  assert.equal(leechOverridesMastered.tier, 'leech');
  assert.equal(leechOverridesMastered.visualTier, 'L1');
  assert.equal(leechOverridesMastered.iconKey, 'alert-triangle');
  assert.ok(leechOverridesMastered.label.includes('4'));

  const leechFlagged = resolveFlashcardHealthBadgeMeta({
    lapses: 0,
    leechFlagged: true,
    masteryLevel: 4,
    isEn: true,
  });
  assert.equal(leechFlagged.tier, 'leech');
  assert.equal(leechFlagged.visualTier, 'L1');

  const weakMeta = resolveFlashcardHealthBadgeMeta({
    lapses: 1,
    leechThreshold: 4,
    masteryLevel: 2,
    reps: 4,
    isEn: false,
  });
  assert.equal(weakMeta.tier, 'weak');
  assert.equal(weakMeta.visualTier, 'L2');
  assert.ok(weakMeta.label.includes('2/5'));

  const masteredMeta = resolveFlashcardHealthBadgeMeta({
    lapses: 0,
    masteryLevel: 4,
    reps: 5,
    isEn: true,
  });
  assert.equal(masteredMeta.tier, 'mastered');
  assert.equal(masteredMeta.visualTier, 'L2');
  assert.equal(masteredMeta.label, 'Mastered');

  const consolidatingByLevel = resolveFlashcardHealthBadgeMeta({
    lapses: 0,
    masteryLevel: 3,
    reps: 0,
    isEn: false,
  });
  assert.equal(consolidatingByLevel.tier, 'consolidating');
  assert.equal(consolidatingByLevel.visualTier, 'L3');

  const consolidatingByReps = resolveFlashcardHealthBadgeMeta({
    lapses: 0,
    masteryLevel: 0,
    reps: 2,
    isEn: true,
  });
  assert.equal(consolidatingByReps.tier, 'consolidating');
  assert.equal(consolidatingByReps.visualTier, 'L3');

  const newMeta = resolveFlashcardHealthBadgeMeta({
    lapses: 0,
    masteryLevel: 0,
    reps: 0,
    isEn: false,
  });
  assert.equal(newMeta.tier, 'new');
  assert.equal(newMeta.visualTier, 'L4');
  assert.equal(newMeta.label, '待首学');
  assert.equal(Object.keys(FLASHCARD_HEALTH_BADGE_STYLE).length, 5);

  // 2) 4-type distinct non-gray hues across concept / cloze / question / personal
  const typeInputs: Array<{
    expected: FlashcardSemanticTypeKey;
    hueToken: string;
    card: Parameters<typeof resolveFlashcardTypeBadgeMeta>[0]['card'];
  }> = [
    {
      expected: 'concept',
      hueToken: 'indigo-',
      card: { id: 'c1', cardType: 'concept', sourceOrigin: 'system' },
    },
    {
      expected: 'cloze',
      hueToken: 'teal-',
      card: { id: 'c2', cardType: 'cloze', sourceOrigin: 'system' },
    },
    {
      expected: 'question',
      hueToken: 'orange-',
      card: { id: 'c3', cardType: 'question', sourceOrigin: 'system' },
    },
    {
      expected: 'personal',
      hueToken: 'violet-',
      card: { id: 'c4', cardType: 'cloze', sourceOrigin: 'custom_cloze' },
    },
  ];
  const seenBadgeClasses = new Set<string>();
  for (const item of typeInputs) {
    const zh = resolveFlashcardTypeBadgeMeta({ card: item.card, isEn: false });
    const en = resolveFlashcardTypeBadgeMeta({ card: item.card, isEn: true });
    assert.equal(zh.typeKey, item.expected);
    assert.equal(en.typeKey, item.expected);
    assert.equal(zh.visualTier, 'L3');
    assert.ok(zh.label.trim().length > 0 && en.label.trim().length > 0);
    assert.ok(
      zh.badgeClass.includes(item.hueToken) && zh.badgeClass.includes(`dark:text-${item.hueToken}`),
      `${item.expected} must carry distinct Light+Dark ${item.hueToken} hue`,
    );
    assert.equal(
      zh.badgeClass.includes('text-muted-foreground') || zh.badgeClass.includes('bg-surface-subtle'),
      false,
      `${item.expected} type badge must not collapse into monochrome gray`,
    );
    seenBadgeClasses.add(zh.badgeClass);
  }
  assert.equal(seenBadgeClasses.size, 4, 'All 4 card types must have distinct badge styles');
  assert.equal(Object.keys(FLASHCARD_TYPE_BADGE_STYLE).length, 4);

  // Borderless L4 footer formatter never duplicates leech label when isLeech is true
  const leechFooter = formatFlashcardFooterTelemetry({
    reps: 6,
    lapses: 4,
    isLeech: true,
    isEn: false,
  });
  assert.equal(leechFooter, '已复 6 次');
  assert.ok(
    formatFlashcardFooterTelemetry({ reps: 0, isEn: true }).includes('First study pending'),
  );

  // 3) All 4 flashcard surfaces import and consume flashcard-tag-semantics
  const sharedConsumers = [
    'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
    'src/components/retention/flashcards/FlashcardMasonrySkimView.tsx',
    'src/components/retention/flashcards/VerticalFeedStage.tsx',
    'src/components/retention/flashcards/FlashcardDetailEditModal.tsx',
  ];
  for (const rel of sharedConsumers) {
    const src = stripComments(readRepoFile(rel));
    assert.ok(
      src.includes('flashcard-tag-semantics'),
      `${rel} must import shared src/lib/flashcard-tag-semantics.ts`,
    );
    assert.ok(src.includes('resolveFlashcardHealthBadgeMeta'));
    assert.ok(src.includes('resolveFlashcardTypeBadgeMeta'));
  }

  // 4) Grid, Masonry, Immersive & Detail render Top-Left Fixed-Width Tier Anchor + Morphological Pill Cluster [tier -> health -> type] + borderless L4 footer
  for (const spec of [
    {
      rel: 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
      identityMarker: 'flashcard-slot-identity-',
      tierMarker: '{tier && tierMeta && tierStyle',
      healthMarker: 'flashcard-health-badge-',
      typeMarker: 'flashcard-type-badge-',
      footerMarker: 'flashcard-slot-health-',
    },
    {
      rel: 'src/components/retention/flashcards/FlashcardMasonrySkimView.tsx',
      identityMarker: 'flashcard-skim-identity-',
      tierMarker: '{tier && tierMeta && tierStyle',
      healthMarker: 'flashcard-skim-health-badge-',
      typeMarker: 'flashcard-skim-type-badge-',
      footerMarker: 'flashcard-skim-footer-meta-',
    },
  ]) {
    const src = stripComments(readRepoFile(spec.rel));
    const slotIdx = src.indexOf(spec.identityMarker);
    assert.ok(slotIdx !== -1, `${spec.rel} missing Top-Left identity slot`);
    const slotWindow = src.slice(slotIdx, slotIdx + 2400);
    const tierPos = slotWindow.indexOf(spec.tierMarker);
    const healthPos = slotWindow.indexOf(spec.healthMarker);
    const typePos = slotWindow.indexOf(spec.typeMarker);
    assert.ok(
      tierPos !== -1 && healthPos !== -1 && typePos !== -1 && tierPos < healthPos && healthPos < typePos,
      `${spec.rel} Top-Left badges must follow Fixed-Width Visual Anchor + Morphological Clustering order: tier -> health -> type`,
    );

    const footerIdx = src.indexOf(spec.footerMarker);
    assert.ok(footerIdx !== -1, `${spec.rel} missing borderless L4 footer telemetry slot`);
    const footerSlice = src.slice(footerIdx, footerIdx + 420);
    assert.ok(footerSlice.includes('{footerTelemetry}'));
    assert.equal(
      footerSlice.includes('healthMeta.badgeClass') || footerSlice.includes('rounded-full border'),
      false,
      `${spec.rel} footer telemetry must remain borderless L4 plain text without duplicate health pills`,
    );
  }

  // Also verify VerticalFeedStage & FlashcardDetailEditModal follow the same [tier -> health -> type] order
  const feedSrc = stripComments(readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx'));
  const feedHeaderIdx = feedSrc.indexOf('data-testid="feed-card-header-bar"');
  assert.ok(feedHeaderIdx !== -1);
  const feedHeaderSlice = feedSrc.slice(feedHeaderIdx, feedHeaderIdx + 360);
  assert.ok(
    feedHeaderSlice.indexOf('{importanceNodes}') < feedHeaderSlice.indexOf('{healthBadgeNode}') &&
      feedHeaderSlice.indexOf('{healthBadgeNode}') < feedHeaderSlice.indexOf('{typeBadgeNode}'),
    'VerticalFeedStage card header must render importanceNodes -> healthBadgeNode -> typeBadgeNode',
  );

  const detailSrc = stripComments(readRepoFile('src/components/retention/flashcards/FlashcardDetailEditModal.tsx'));
  const detailHeaderIdx = detailSrc.indexOf('data-testid="fc-detail-header-badges"');
  assert.ok(detailHeaderIdx !== -1);
  const detailHeaderSlice = detailSrc.slice(detailHeaderIdx, detailHeaderIdx + 1600);
  assert.ok(
    detailHeaderSlice.indexOf('fc-detail-tier-anchor') < detailHeaderSlice.indexOf('fc-detail-health-badge') &&
      detailHeaderSlice.indexOf('fc-detail-health-badge') < detailHeaderSlice.indexOf('fc-detail-type-badge'),
    'FlashcardDetailEditModal header must render tier -> health -> type',
  );

  // Verify V17 Fixed-Width Visual Anchor & Morphological Clustering is codified in guidelines v1.3
  const guideSrc = readRepoFile('docs/visual-design-psychology-guidelines.md');
  assert.ok(guideSrc.includes('v1.3') && guideSrc.includes('V17') && guideSrc.includes('10.4'));
});

// ---------------------------------------------------------------------------
// V36-3: Fixed-Memory Graph HUD & Safe-Pan Geometry (`computeGraphHudAvoidance`)
// ---------------------------------------------------------------------------

test('V36-3: Fixed-memory Top-Right Graph HUD, bottom-stable inspector, flush minimaps & safe-pan avoidance', () => {
  const vw = 1200;
  const vh = 720;

  // 1) Unobstructed center node returns exact { 0, 0, [] }
  const clear = computeGraphHudAvoidance({
    nodeScreenX: 520,
    nodeScreenY: 320,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: true,
  });
  assert.deepEqual(clear, { panDeltaX: 0, panDeltaY: 0, clearedZones: [] });
  assert.deepEqual(
    Object.keys(clear).sort(),
    ['clearedZones', 'panDeltaX', 'panDeltaY'],
    'Avoidance result must never include zoom mutations',
  );

  // 2) Bottom inspector zone nudges upward cleanly >= clearanceGap above inspector bar
  const bottomHit = computeGraphHudAvoidance({
    nodeScreenX: 540,
    nodeScreenY: vh - 60,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: true,
  });
  assert.equal(bottomHit.panDeltaX, 0);
  assert.ok(bottomHit.panDeltaY < 0);
  assert.ok(bottomHit.clearedZones.includes('bottom-inspector'));
  assert.ok(
    vh - 60 + bottomHit.panDeltaY <=
      vh - GRAPH_HUD_AVOIDANCE_METRICS.bottomInspectorHeight - GRAPH_HUD_AVOIDANCE_METRICS.clearanceGap,
  );
  // Idempotence after applying pan
  assert.deepEqual(
    computeGraphHudAvoidance({
      nodeScreenX: 540 + bottomHit.panDeltaX,
      nodeScreenY: vh - 60 + bottomHit.panDeltaY,
      viewportWidth: vw,
      viewportHeight: vh,
      showMinimap: true,
    }),
    { panDeltaX: 0, panDeltaY: 0, clearedZones: [] },
  );

  // 3) Bottom-right minimap zone nudges cleanly when showMinimap=true, stays untouched when showMinimap=false
  const minimapNodeX = vw - 120;
  const minimapNodeY = vh - 160; // inside minimapHeight (190) but above bottomInspectorHeight (136)
  const minimapHit = computeGraphHudAvoidance({
    nodeScreenX: minimapNodeX,
    nodeScreenY: minimapNodeY,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: true,
  });
  assert.ok(minimapHit.clearedZones.includes('bottom-right-minimap'));
  assert.ok(minimapHit.panDeltaX < 0 || minimapHit.panDeltaY < 0);
  assert.deepEqual(
    computeGraphHudAvoidance({
      nodeScreenX: minimapNodeX + minimapHit.panDeltaX,
      nodeScreenY: minimapNodeY + minimapHit.panDeltaY,
      viewportWidth: vw,
      viewportHeight: vh,
      showMinimap: true,
    }),
    { panDeltaX: 0, panDeltaY: 0, clearedZones: [] },
  );

  const minimapHidden = computeGraphHudAvoidance({
    nodeScreenX: minimapNodeX,
    nodeScreenY: minimapNodeY,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: false,
  });
  assert.deepEqual(minimapHidden, { panDeltaX: 0, panDeltaY: 0, clearedZones: [] });

  // 4) Top-right zoom toolbar nudges cleanly downward
  const topToolbarHit = computeGraphHudAvoidance({
    nodeScreenX: vw - 180,
    nodeScreenY: 46,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: true,
  });
  assert.ok(topToolbarHit.clearedZones.includes('top-right-toolbar'));
  assert.ok(topToolbarHit.panDeltaY > 0);
  assert.ok(
    46 + topToolbarHit.panDeltaY >=
      GRAPH_HUD_AVOIDANCE_METRICS.topToolbarHeight + GRAPH_HUD_AVOIDANCE_METRICS.clearanceGap,
  );

  // 5) Edge node nudges inward >= edgeInset
  const leftEdgeHit = computeGraphHudAvoidance({
    nodeScreenX: 10,
    nodeScreenY: 320,
    viewportWidth: vw,
    viewportHeight: vh,
    showMinimap: true,
  });
  assert.ok(leftEdgeHit.clearedZones.includes('edge'));
  assert.ok(10 + leftEdgeHit.panDeltaX >= GRAPH_HUD_AVOIDANCE_METRICS.edgeInset);

  // 6) Non-finite / degenerate viewport guards
  assert.deepEqual(
    computeGraphHudAvoidance({
      nodeScreenX: Number.NaN,
      nodeScreenY: 100,
      viewportWidth: vw,
      viewportHeight: vh,
      showMinimap: true,
    }),
    { panDeltaX: 0, panDeltaY: 0, clearedZones: [] },
  );
  assert.deepEqual(
    computeGraphHudAvoidance({
      nodeScreenX: 100,
      nodeScreenY: 100,
      viewportWidth: 0,
      viewportHeight: -10,
      showMinimap: true,
    }),
    { panDeltaX: 0, panDeltaY: 0, clearedZones: [] },
  );

  // 7) Source invariants in GraphViewportShell, SemanticBubbleGraph & ConceptGraph
  const shellSrc = stripComments(readRepoFile('src/components/study/GraphViewportShell.tsx'));
  assert.ok(shellSrc.includes('data-graph-toolbar-anchor="top-right"'));
  assert.ok(shellSrc.includes('top-3 right-3'));
  assert.equal(/\bbottom-3\b[^"'`\n]*\bright-3\b/.test(shellSrc), false);
  assert.ok(shellSrc.includes('data-hud-placement="bottom-stable"'));
  assert.ok(shellSrc.includes('export function GraphGuideContent'));

  for (const rel of [
    'src/components/study/SemanticBubbleGraph.tsx',
    'src/components/study/ConceptGraph.tsx',
  ]) {
    const src = stripComments(readRepoFile(rel));
    assert.ok(src.includes('computeGraphHudAvoidance'), `${rel} must invoke computeGraphHudAvoidance`);
    assert.ok(src.includes('bottom-3 right-3'), `${rel} must seat minimap flush at bottom-3 right-3`);
    assert.ok(src.includes('minimapVisible={showMinimap}'), `${rel} must pass minimapVisible to GraphLockedNodeBar`);
    assert.ok(src.includes('<GraphGuideContent'), `${rel} must render 3-part GraphGuideContent`);
  }
});

// ---------------------------------------------------------------------------
// V36-4: Minimal Circle/Square Rail Icons (`icon-strip` + `iconShape`)
// ---------------------------------------------------------------------------

test('V36-4: Vertical/horizontal icon-strip & square/circle iconShape normalization and dual-component wiring', () => {
  assert.equal(DEFAULT_FLASHCARD_RAIL_LAYOUT.iconShape, 'square');

  const shapes: FlashcardRailIconShape[] = ['square', 'circle'];
  const vertStyles: FlashcardVerticalRailStyle[] = [
    'circle-single',
    'circle-double',
    'circle-staggered',
    'compact-rect',
    'icon-strip',
  ];

  for (const verticalStyle of vertStyles) {
    for (const iconShape of shapes) {
      const cfg = normalizeFlashcardRailLayout({
        dockPosition: 'right',
        verticalStyle,
        horizontalStyle: 'icon-strip',
        iconShape,
      });
      assert.equal(cfg.verticalStyle, verticalStyle);
      assert.equal(cfg.horizontalStyle, 'icon-strip');
      assert.equal(cfg.iconShape, iconShape);
      assert.equal(
        cfg.expandMode,
        deriveExpandModeFromRailStyle('right', verticalStyle, 'icon-strip'),
      );
    }
  }

  // Vertical & horizontal icon-strip keep single-track expandMode and gracefully default legacy/invalid shapes
  const vertIconStrip = normalizeFlashcardRailLayout({
    dockPosition: 'left',
    verticalStyle: 'icon-strip',
    iconShape: 'circle',
  });
  assert.equal(vertIconStrip.verticalStyle, 'icon-strip');
  assert.equal(vertIconStrip.iconShape, 'circle');
  assert.equal(vertIconStrip.expandMode, 'single');

  const horizIconStrip = normalizeFlashcardRailLayout({
    dockPosition: 'top',
    horizontalStyle: 'icon-strip',
    iconShape: 'circle',
  });
  assert.equal(horizIconStrip.horizontalStyle, 'icon-strip');
  assert.equal(horizIconStrip.iconShape, 'circle');
  assert.equal(horizIconStrip.expandMode, 'single');

  const invalidShapeFallback = normalizeFlashcardRailLayout({
    dockPosition: 'right',
    verticalStyle: 'icon-strip',
    iconShape: 'hexagon',
  });
  assert.equal(invalidShapeFallback.iconShape, 'square');

  const legacyOmittedShape = normalizeFlashcardRailLayout({
    order: ['flag', 'star'],
    hiddenIds: [],
    moreDividerIndex: 4,
    dockPosition: 'bottom',
    horizontalStyle: 'icon-strip',
  });
  assert.equal(legacyOmittedShape.iconShape, 'square');

  // DeckSettingsDialog & VerticalFeedStage wire both shapes cleanly
  const deckDlgSrc = stripComments(
    readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx'),
  );
  assert.ok(deckDlgSrc.includes("id: 'icon-strip'"), 'DeckSettingsDialog must expose icon-strip style');
  assert.ok(
    deckDlgSrc.includes('data-testid="rail-icon-shape-control"'),
    'DeckSettingsDialog must expose progressive iconShape selector',
  );
  assert.ok(deckDlgSrc.includes("'square'") && deckDlgSrc.includes("'circle'"));
  assert.ok(deckDlgSrc.includes('rounded-[5px]') && deckDlgSrc.includes('rounded-full'));

  const stageSrc = stripComments(
    readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx'),
  );
  assert.ok(stageSrc.includes("verticalStyle === 'icon-strip'"));
  assert.ok(stageSrc.includes("horizontalStyle === 'icon-strip'"));
  assert.ok(stageSrc.includes('data-rail-icon-shape={railIconShape}'));
  assert.ok(stageSrc.includes("railIconShape === 'circle'"));
});

// ---------------------------------------------------------------------------
// V36-5: Tab-Scoped PageInfoButton, Heatmap Scroll-Chaining, Guidelines v1.2
//        & Rule 21 Negative Traps + Live Governance Pass
// ---------------------------------------------------------------------------

test('V36-5: Tab-scoped PageInfoButton (11 hosts + bilingual parity), heatmap scroll-chaining, guidelines v1.2 & Rule 21 traps', () => {
  // 1) PageInfoButton exports TabScopedInfoGuide & renders 3-part What/Outcome/How with data-active-info-tab
  const infoBtnSrc = stripComments(readRepoFile('src/components/ui/page-info-button.tsx'));
  assert.ok(/export\s+interface\s+TabScopedInfoGuide\b/.test(infoBtnSrc));
  assert.ok(infoBtnSrc.includes('tabGuides') && infoBtnSrc.includes('activeTabKey'));
  assert.ok(infoBtnSrc.includes('data-active-info-tab={currentTabKey}'));
  assert.ok(infoBtnSrc.includes('能做什么') && infoBtnSrc.includes('达到什么效果') && infoBtnSrc.includes('怎么做'));

  // 2) All 8 bilingual guide builders in tab-info-guides.ts have exact zh/en key parity & non-empty content
  const guideBuilders = [
    ['Appearance', getAppearanceTabGuides],
    ['AiSettings', getAiSettingsTabGuides],
    ['AiPromptManager', getAiPromptManagerTabGuides],
    ['ExportCenter', getExportCenterTabGuides],
    ['ShortcutHelp', getShortcutHelpTabGuides],
    ['ContextDrawer', getContextDrawerTabGuides],
    ['AiMemoryDrawer', getAiMemoryDrawerTabGuides],
    ['ClozeStudio', getClozeStudioTabGuides],
  ] as const;

  for (const [name, builder] of guideBuilders) {
    const zh = builder('zh-CN');
    const en = builder('en');
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    assert.deepEqual(zhKeys, enKeys, `${name} zh/en tab guide keys must match 100%`);
    assert.ok(zhKeys.length >= 2, `${name} must cover >= 2 tabs`);
    for (const key of zhKeys) {
      for (const [lang, guide] of [
        ['zh-CN', zh[key as keyof typeof zh]],
        ['en', en[key as keyof typeof en]],
      ] as const) {
        assert.ok(guide.tabLabel.trim().length > 0, `${name}.${key} (${lang}) missing tabLabel`);
        assert.ok(guide.what.trim().length > 0, `${name}.${key} (${lang}) missing what`);
        assert.ok(guide.outcome.trim().length > 0, `${name}.${key} (${lang}) missing outcome`);
        assert.ok(guide.how.length >= 2, `${name}.${key} (${lang}) must provide >= 2 how steps`);
      }
    }
  }

  // 3) All 11 multi-tab hosts wire <PageInfoButton tabGuides={...} activeTabKey={...} />
  const elevenMultiTabHosts = [
    'src/components/retention/AnalyticsDashboard.tsx',
    'src/components/retention/ErrorNotebook.tsx',
    'src/components/retention/flashcards/DeckSettingsDialog.tsx',
    'src/components/shell/AppearanceDialog.tsx',
    'src/components/ai/AiSettingsDialog.tsx',
    'src/components/ai/AiPromptManagerDialog.tsx',
    'src/components/shell/ExportCenterDialog.tsx',
    'src/components/shell/ShortcutHelpDialog.tsx',
    'src/components/shell/ContextDrawer.tsx',
    'src/components/ai/AiMemoryDrawer.tsx',
    'src/components/retention/flashcards/ClozeStudioModal.tsx',
  ];
  assert.equal(elevenMultiTabHosts.length, 11);
  for (const rel of elevenMultiTabHosts) {
    const src = stripComments(readRepoFile(rel));
    assert.ok(src.includes('<PageInfoButton'), `${rel} must mount <PageInfoButton>`);
    assert.ok(src.includes('tabGuides='), `${rel} must pass tabGuides to <PageInfoButton>`);
    assert.ok(src.includes('activeTabKey='), `${rel} must pass activeTabKey to <PageInfoButton>`);
  }

  // 4) Heatmap & in-flow scroll-chaining CSS + chart/dashboard cleanup
  const tokensCss = readRepoFile('src/styles/tokens.css');
  const scrollXMatch = /\.sk-scroll-x-pane\s*\{([\s\S]*?)\}/.exec(tokensCss);
  assert.ok(scrollXMatch, 'tokens.css must define .sk-scroll-x-pane');
  assert.ok(scrollXMatch[1].includes('overflow-x: auto'));
  assert.ok(scrollXMatch[1].includes('overflow-y: hidden'));
  assert.ok(scrollXMatch[1].includes('overscroll-behavior-y: auto'));

  const thinScrollMatch = /\.sk-thin-scrollbar\s*\{([\s\S]*?)\}/.exec(tokensCss);
  assert.ok(thinScrollMatch, 'tokens.css must define .sk-thin-scrollbar');
  assert.ok(thinScrollMatch[1].includes('overscroll-behavior-y: auto'));

  const svgChartsSrc = stripComments(readRepoFile('src/components/charts/SvgCharts.tsx'));
  assert.ok(svgChartsSrc.includes('sk-scroll-x-pane'));
  assert.ok(svgChartsSrc.includes('sk-thin-scrollbar'));
  assert.equal(svgChartsSrc.includes('sk-scroll-pane'), false);

  const olapChartsSrc = stripComments(readRepoFile('src/components/charts/OlapCharts.tsx'));
  assert.ok(olapChartsSrc.includes('sk-scroll-x-pane'));
  assert.ok(olapChartsSrc.includes('sk-thin-scrollbar'));

  const analyticsSrc = stripComments(readRepoFile('src/components/retention/AnalyticsDashboard.tsx'));
  assert.ok(analyticsSrc.includes('sk-thin-scrollbar'));

  // 5) Visual Design Psychology Guidelines v1.3 (Chapters 10-11, 10.4 & V15-V17) + Storybook/Docs v2.9 sync
  const guide = readRepoFile('docs/visual-design-psychology-guidelines.md');
  assert.ok(guide.includes('v1.3'), 'Guidelines must be bumped to v1.3');
  assert.ok(guide.includes('## 第 10 章'), 'Guidelines missing Chapter 10');
  assert.ok(guide.includes('### 10.4'), 'Guidelines missing Section 10.4 Fixed-Width Anchor & Form Clustering');
  assert.ok(guide.includes('## 第 11 章'), 'Guidelines missing Chapter 11');
  assert.ok(guide.includes('| **V15** |'), 'Guidelines missing V15 gate');
  assert.ok(guide.includes('| **V16** |'), 'Guidelines missing V16 gate');
  assert.ok(guide.includes('| **V17** |'), 'Guidelines missing V17 gate');

  const sbSrc = readRepoFile('src/storybook/StorybookApp.tsx');
  assert.ok(sbSrc.includes('v4.8.9'));
  assert.ok(sbSrc.includes('data-testid="storybook-v489-showcase"'));
  assert.ok(readRepoFile('docs/component-gallery-and-business-dictionary.md').includes('v2.8'));
  assert.ok(readRepoFile('docs/feature-ui-dictionary.md').includes('v2.8.0'));

  // 6) Rule 21 negative traps
  const trapGraphCollision = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/study/GraphViewportShell.tsx',
        content: `
          export function GraphLockedNodeBar() { return <div className="absolute bottom-3" />; }
          export function GraphViewportShell() {
            return <div className="absolute bottom-3 right-3 z-20" />;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapGraphCollision.status, 'fail');
  assert.ok(trapGraphCollision.violations.some((v) => v.includes('Rule 21') && v.includes('bottom-3 right-3')));
  assert.ok(trapGraphCollision.violations.some((v) => v.includes('Rule 21') && v.includes('bottom-stable')));

  const trapTagDrift = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
        content: 'export function FlashcardCatalogGrid() { return <article>legacy</article>; }',
      },
      {
        relPath: 'src/components/retention/flashcards/FlashcardMasonrySkimView.tsx',
        content: 'export function FlashcardMasonrySkimView() { return <article>legacy</article>; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapTagDrift.status, 'fail');
  assert.equal(
    trapTagDrift.violations.filter((v) => v.includes('Rule 21') && v.includes('flashcard-tag-semantics')).length,
    2,
  );

  const trapLegacyPageInfo = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/ui/page-info-button.tsx',
        content: 'export function PageInfoButton({ title }: { title: string }) { return <button>{title}</button>; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapLegacyPageInfo.status, 'fail');
  assert.ok(trapLegacyPageInfo.violations.some((v) => v.includes('Rule 21') && v.includes('TabScopedInfoGuide')));

  const trapHeatmapScrollTrap = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/charts/SvgCharts.tsx',
        content: `
          export function ActivityHeatmapSvg() {
            return <div className="overflow-x-auto pb-1 sk-scroll-pane"><svg /></div>;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapHeatmapScrollTrap.status, 'fail');
  assert.ok(trapHeatmapScrollTrap.violations.some((v) => v.includes('Rule 21') && v.includes('sk-scroll-x-pane')));

  // 7) Live repository audit:ui passes with 0 violations (including Rule 21)
  const liveAudit = auditUiConsistency(ROOT);
  assert.equal(liveAudit.status, 'ok', `Live audit:ui failed:\n${liveAudit.violations.join('\n')}`);
});
