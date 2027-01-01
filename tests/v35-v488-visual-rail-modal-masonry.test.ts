import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CONTENT_WIDTH_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  getContentWidthPreset,
  resolveContentWidthTokens,
  resolveThemeTokens,
  type ContentWidthId,
} from '../src/lib/appearance';
import {
  computeWeightedMasonryProfile,
  type MasonryWeightTelemetry,
} from '../src/lib/flashcard-preview';
import {
  DEFAULT_FLASHCARD_RAIL_LAYOUT,
  deriveExpandModeFromRailStyle,
  normalizeFlashcardActionRailConfig,
  normalizeFlashcardRailLayout,
  type FlashcardHorizontalRailStyle,
  type FlashcardVerticalRailStyle,
} from '../src/lib/fsrs-session';
import {
  MODAL_SIZE_CLASSES,
  WORKSPACE_MODAL_OVERLAY_CLASS,
} from '../src/components/ui/dialog';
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

function extractWMapFromScript(source: string): Record<string, string[]> {
  const blockMatch = /var\s+wMap\s*=\s*\{([\s\S]*?)\};/.exec(source);
  assert.ok(blockMatch, 'Expected var wMap = { ... } in pre-paint script');
  const out: Record<string, string[]> = {};
  const rowRe = /(narrow|standard|wide|full)\s*:\s*\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(blockMatch[1])) !== null) {
    const values = Array.from(m[2].matchAll(/'([^']+)'/g), (item) => item[1]);
    out[m[1]] = values;
  }
  return out;
}

// ---------------------------------------------------------------------------
// V35-1: Weighted Per-Card Masonry (`computeWeightedMasonryProfile`)
// ---------------------------------------------------------------------------

test('V35-1: Weighted masonry determinism, S>B>D monotonicity, cross-column stagger & front-only height variance', () => {
  const heroTelemetry: MasonryWeightTelemetry = {
    cardId: 'card-attn-core',
    colIdx: 0,
    importanceTier: 'S',
    lapses: 5,
    leechThreshold: 4,
    masteryLevel: 1,
    boosted: true,
    flagged: true,
    starred: true,
    contentLength: 520,
  };
  const standardTelemetry: MasonryWeightTelemetry = {
    cardId: 'card-attn-mid',
    colIdx: 0,
    importanceTier: 'B',
    lapses: 0,
    leechThreshold: 4,
    masteryLevel: 3,
    boosted: false,
    flagged: false,
    starred: false,
    contentLength: 180,
  };
  const compactTelemetry: MasonryWeightTelemetry = {
    cardId: 'card-attn-easy',
    colIdx: 0,
    importanceTier: 'D',
    lapses: 0,
    leechThreshold: 4,
    masteryLevel: 5,
    boosted: false,
    flagged: false,
    starred: false,
    contentLength: 90,
  };

  // 1) Strict determinism across repeated invocations
  const runA = computeWeightedMasonryProfile(heroTelemetry);
  const runB = computeWeightedMasonryProfile({ ...heroTelemetry });
  assert.deepEqual(runA, runB, 'computeWeightedMasonryProfile must be 100% deterministic');

  // 2) Telemetry monotonicity across all 5 columns: S+lapses(hero) > B-moderate(standard) > D-mastered(compact)
  for (let colIdx = 0; colIdx < 5; colIdx++) {
    const hero = computeWeightedMasonryProfile({ ...heroTelemetry, colIdx });
    const std = computeWeightedMasonryProfile({ ...standardTelemetry, colIdx });
    const cmp = computeWeightedMasonryProfile({ ...compactTelemetry, colIdx });

    assert.equal(hero.weightTier, 'hero', `col ${colIdx}: S-tier leech must land in hero tier`);
    assert.equal(std.weightTier, 'standard', `col ${colIdx}: B-tier moderate must land in standard tier`);
    assert.equal(cmp.weightTier, 'compact', `col ${colIdx}: D-tier mastered must land in compact tier`);

    assert.ok(hero.weightScore > std.weightScore && std.weightScore > cmp.weightScore);
    assert.ok(hero.backMaxHeightRem > std.backMaxHeightRem && std.backMaxHeightRem > cmp.backMaxHeightRem);
    assert.ok(hero.frontMaxHeightRem > std.frontMaxHeightRem && std.frontMaxHeightRem > cmp.frontMaxHeightRem);
    assert.ok(hero.cardMinHeightRem > std.cardMinHeightRem && std.cardMinHeightRem > cmp.cardMinHeightRem);
    assert.ok(
      hero.frontOnlyMinHeightRem > std.frontOnlyMinHeightRem &&
        std.frontOnlyMinHeightRem > cmp.frontOnlyMinHeightRem,
      'Front-only mode must preserve clear weighted min-height differentiation (no flat grid collapse)',
    );
    assert.equal(hero.maxBackHeightRem, hero.backMaxHeightRem);
    assert.equal(hero.maxFrontHeightRem, hero.frontMaxHeightRem);
    assert.ok(hero.accentRingClass.includes('border-l-[3px]'), 'Hero card must receive subtle 3px Von Restorff left accent');
    assert.equal(cmp.accentRingClass, '', 'Compact mastered card must stay visually quiet');
  }

  // 3) Cross-column & per-card organic stagger for identical telemetry cards
  const identicalCrossCol = [0, 1, 2, 3, 4].map((colIdx) =>
    computeWeightedMasonryProfile({
      cardId: 'same-telemetry-card',
      colIdx,
      importanceTier: 'A',
      lapses: 1,
      masteryLevel: 2,
    }),
  );
  assert.ok(
    new Set(identicalCrossCol.map((p) => p.seed)).size === 5,
    'Each column must derive a distinct deterministic seed for identical telemetry',
  );
  assert.ok(
    new Set(identicalCrossCol.map((p) => p.backMaxHeightRem)).size >= 4,
    'Identical telemetry across columns must stagger organically in height',
  );

  const sameColDifferentCards = Array.from({ length: 12 }, (_, idx) =>
    computeWeightedMasonryProfile({
      cardId: `peer-card-${idx}`,
      colIdx: 1,
      importanceTier: 'B',
      lapses: 0,
      masteryLevel: 3,
    }),
  );
  assert.ok(
    new Set(sameColDifferentCards.map((p) => p.cardMinHeightRem)).size >= 6,
    'Multiple cards with identical telemetry must still vary organically via per-card FNV-1a jitter',
  );

  // 4) FlashcardMasonrySkimView wires weighted profile + front-only telemetry cues + equal-width columns
  const skimSrc = readRepoFile('src/components/retention/flashcards/FlashcardMasonrySkimView.tsx');
  assert.ok(skimSrc.includes('computeWeightedMasonryProfile'));
  assert.ok(skimSrc.includes('frontOnlyMinHeightRem'));
  assert.ok(skimSrc.includes('flashcard-skim-front-telemetry-'));
});

// ---------------------------------------------------------------------------
// V35-2: 4-Tier Immersive Flashcard Width Tokens, Pre-Paint Parity & Rule 19
// ---------------------------------------------------------------------------

test('V35-2: 4-tier --sk-flashcard-card-max-width progression, theme-init/portable parity & Rule 19 guards', () => {
  const expected: Record<
    ContentWidthId,
    { page: string; reading: string; split: string; stage: string; card: string; cardPx: number; stagePx: number }
  > = {
    narrow: {
      page: '960px',
      reading: '720px',
      split: '920px',
      stage: '900px',
      card: '720px',
      cardPx: 720,
      stagePx: 900,
    },
    standard: {
      page: '1160px',
      reading: '820px',
      split: '1080px',
      stage: '1080px',
      card: '880px',
      cardPx: 880,
      stagePx: 1080,
    },
    wide: {
      page: '1380px',
      reading: '960px',
      split: '1280px',
      stage: '1300px',
      card: '1080px',
      cardPx: 1080,
      stagePx: 1300,
    },
    full: {
      page: '100%',
      reading: '100%',
      split: '100%',
      stage: '100%',
      card: 'min(100%, 1340px)',
      cardPx: 1340,
      stagePx: 9999,
    },
  };

  assert.equal(CONTENT_WIDTH_PRESETS.length, 4);
  const tierOrder: ContentWidthId[] = ['narrow', 'standard', 'wide', 'full'];
  let prevCardPx = 0;
  let prevStagePx = 0;

  for (const id of tierOrder) {
    const exp = expected[id];
    const preset = getContentWidthPreset(id);
    assert.equal(preset.flashcardCardMaxWidth, exp.card);
    assert.equal(preset.flashcardStageMaxWidth, exp.stage);

    const widthTokens = resolveContentWidthTokens(id);
    assert.equal(widthTokens['--sk-flashcard-card-max-width'], exp.card);
    assert.equal(widthTokens['--sk-flashcard-stage-max-width'], exp.stage);

    const themeTokens = resolveThemeTokens('light', {
      ...DEFAULT_APPEARANCE_CONFIG,
      contentWidth: id,
    });
    assert.equal(themeTokens['--sk-flashcard-card-max-width'], exp.card);
    assert.equal(themeTokens['--sk-flashcard-stage-max-width'], exp.stage);

    assert.ok(exp.cardPx > prevCardPx, `Card width must strictly increase at tier ${id}`);
    assert.ok(exp.stagePx > prevStagePx, `Stage width must strictly increase at tier ${id}`);
    prevCardPx = exp.cardPx;
    prevStagePx = exp.stagePx;
  }

  // Exact Frame-0 pre-paint parity across public/theme-init.js and portable.html
  for (const rel of ['public/theme-init.js', 'portable.html']) {
    const src = readRepoFile(rel);
    const wMap = extractWMapFromScript(src);
    for (const id of tierOrder) {
      const exp = expected[id];
      assert.deepEqual(
        wMap[id],
        [exp.page, exp.reading, exp.split, exp.stage, exp.card],
        `${rel} wMap.${id} must match appearance.ts CONTENT_WIDTH_PRESETS verbatim`,
      );
    }
    assert.ok(
      src.includes("root.style.setProperty('--sk-flashcard-card-max-width', w[4])"),
      `${rel} must set --sk-flashcard-card-max-width on Frame-0`,
    );
    assert.ok(
      src.includes("root.style.setProperty('--sk-flashcard-stage-max-width', w[3])"),
      `${rel} must set --sk-flashcard-stage-max-width on Frame-0`,
    );
  }

  // VerticalFeedStage binds to --sk-flashcard-card-max-width with zero hardcoded max-w-[780px]
  const stageCode = stripComments(
    readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx'),
  );
  assert.equal(stageCode.includes('max-w-[780px]'), false);
  assert.ok(stageCode.includes('--sk-flashcard-card-max-width'));

  // Rule 19 negative traps
  const trapNarrowLock = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/VerticalFeedStage.tsx',
        content: `
          export function VerticalFeedStage() {
            return <div data-testid="feed-hero-card" className="max-w-[780px] max-w-[var(--sk-flashcard-card-max-width,880px)]"><FlashcardCardFace scrollMode="flow" /></div>;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapNarrowLock.status, 'fail');
  assert.ok(trapNarrowLock.violations.some((v) => v.includes('Rule 19') && v.includes('max-w-[780px]')));

  const trapMissingVar = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/VerticalFeedStage.tsx',
        content: `
          export function VerticalFeedStage() {
            return <div data-testid="feed-hero-card" className="max-w-3xl"><FlashcardCardFace scrollMode="flow" /></div>;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapMissingVar.status, 'fail');
  assert.ok(trapMissingVar.violations.some((v) => v.includes('Rule 19') && v.includes('--sk-flashcard-card-max-width')));
});

// ---------------------------------------------------------------------------
// V35-3: Multi-Style Action Rail (4 Vertical + 3 Horizontal), Sticky Docks,
//        Hairline-Free Vertical Columns & Outrigger DnD Wings
// ---------------------------------------------------------------------------

test('V35-3: Multi-style action rail schema, legacy migration, sticky top/bottom integration, zero vertical hairlines & outrigger DnD', () => {
  assert.equal(normalizeFlashcardActionRailConfig, normalizeFlashcardRailLayout);

  const verticalStyles: FlashcardVerticalRailStyle[] = [
    'circle-single',
    'circle-double',
    'circle-staggered',
    'compact-rect',
  ];
  const horizontalStyles: FlashcardHorizontalRailStyle[] = [
    'rect-ribbon',
    'rect-double',
    'icon-strip',
  ];

  // 1) All 4 vertical styles preserved & synced with expandMode
  for (const vStyle of verticalStyles) {
    const cfg = normalizeFlashcardActionRailConfig({
      dockPosition: 'right',
      verticalStyle: vStyle,
    });
    assert.equal(cfg.verticalStyle, vStyle);
    assert.equal(
      cfg.expandMode,
      deriveExpandModeFromRailStyle('right', vStyle, 'rect-ribbon'),
    );
  }

  // 2) All 3 horizontal styles preserved & synced with expandMode
  for (const hStyle of horizontalStyles) {
    const cfg = normalizeFlashcardActionRailConfig({
      dockPosition: 'top',
      horizontalStyle: hStyle,
    });
    assert.equal(cfg.horizontalStyle, hStyle);
    assert.equal(
      cfg.expandMode,
      deriveExpandModeFromRailStyle('top', 'circle-single', hStyle),
    );
  }

  // 3) Legacy migration & bidirectional expandMode sync
  const legacyVertSplit = normalizeFlashcardActionRailConfig({
    order: ['flag', 'star'],
    hiddenIds: [],
    moreDividerIndex: 4,
    dockPosition: 'left',
    expandMode: 'split',
  });
  assert.equal(legacyVertSplit.verticalStyle, 'circle-staggered');
  assert.equal(legacyVertSplit.horizontalStyle, 'rect-ribbon');
  assert.equal(legacyVertSplit.expandMode, 'split');

  const legacyHorizSplit = normalizeFlashcardActionRailConfig({
    ...DEFAULT_FLASHCARD_RAIL_LAYOUT,
    dockPosition: 'bottom',
    expandMode: 'split',
  });
  assert.equal(legacyHorizSplit.horizontalStyle, 'rect-double');
  assert.equal(legacyHorizSplit.expandMode, 'split');

  const invalidStyles = normalizeFlashcardActionRailConfig({
    dockPosition: 'right',
    verticalStyle: 'hex-grid',
    horizontalStyle: 'floating-pill',
  });
  assert.equal(invalidStyles.verticalStyle, 'circle-single');
  assert.equal(invalidStyles.horizontalStyle, 'rect-ribbon');
  assert.equal(invalidStyles.expandMode, 'single');

  // 4) Structural invariants in VerticalFeedStage, FlashcardSession & DeckSettingsDialog
  const stageSrc = stripComments(
    readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx'),
  );
  assert.ok(stageSrc.includes("horizontalStyle === 'icon-strip'"));
  assert.ok(stageSrc.includes("verticalStyle === 'compact-rect'"));
  assert.ok(stageSrc.includes("verticalStyle === 'circle-staggered'"));
  assert.ok(stageSrc.includes("mt-[28px]"), 'circle-staggered must offset secondary column by half-pitch mt-[28px]');
  assert.ok(stageSrc.includes('h-8') && stageSrc.includes('rounded-lg'), 'Horizontal/compact-rect styles must render rectangular buttons');
  assert.ok(stageSrc.includes('data-testid="feed-bottom-sticky-dock"'));
  assert.ok(stageSrc.includes('sticky bottom-3 z-20'));

  // Extract renderVerticalDesktopRail body and verify ZERO vertical border-l / border-t hairlines
  const vertRailStart = stageSrc.indexOf('const renderVerticalDesktopRail = () =>');
  const vertRailEnd = stageSrc.indexOf('const renderHorizontalDesktopRail =');
  assert.ok(vertRailStart !== -1 && vertRailEnd > vertRailStart);
  const vertRailBody = stageSrc.slice(vertRailStart, vertRailEnd);
  assert.equal(
    /\bborder-l\b|\bborder-t\b/.test(vertRailBody),
    false,
    'Vertical desktop rail must contain zero redundant border-l / border-t hairlines',
  );

  const sessionSrc = stripComments(readRepoFile('src/components/retention/FlashcardSession.tsx'));
  assert.ok(sessionSrc.includes('data-testid="flashcard-unified-sticky-header"'));
  assert.ok(sessionSrc.includes('data-testid="flashcard-top-sticky-rail-slot"'));
  assert.ok(sessionSrc.includes('sticky top-[var(--sk-topbar-h,0px)]'));

  const deckDlgSrc = stripComments(
    readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx'),
  );
  assert.ok(deckDlgSrc.includes('data-testid="rail-style-control"'));
  assert.ok(deckDlgSrc.includes('-left-4 -right-4'), 'DnD outrigger drop rail must protrude -left-4 -right-4 beyond row edges');
  assert.ok(deckDlgSrc.includes('data-testid="rail-drop-wing-left"'));
  assert.ok(deckDlgSrc.includes('data-testid="rail-drop-wing-right"'));
  assert.ok(deckDlgSrc.includes('calc(var(--drag-row-w)-24px)'), 'Floating drag card must compact width so outrigger wings stay visible');
});

// ---------------------------------------------------------------------------
// V35-4: Unified 4-Tier Modal Width & Optical Workspace Centering (C13)
//        + Rule 20 Negative Traps
// ---------------------------------------------------------------------------

test('V35-4: Unified 4-tier MODAL_SIZE_CLASSES, AppShell sidebar offset sync, 6 wide settings modals & Rule 20 traps', () => {
  // 1) MODAL_SIZE_CLASSES runtime contract
  assert.deepEqual(Object.keys(MODAL_SIZE_CLASSES).sort(), [
    'fullscreen',
    'narrow',
    'standard',
    'wide',
    'wider',
  ]);
  assert.ok(MODAL_SIZE_CLASSES.narrow.includes('32rem') && MODAL_SIZE_CLASSES.narrow.includes('--sk-left-sidebar-offset'));
  assert.ok(MODAL_SIZE_CLASSES.standard.includes('44rem') && MODAL_SIZE_CLASSES.standard.includes('--sk-left-sidebar-offset'));
  assert.ok(MODAL_SIZE_CLASSES.wide.includes('58rem') && MODAL_SIZE_CLASSES.wide.includes('--sk-left-sidebar-offset'));
  assert.ok(MODAL_SIZE_CLASSES.wider.includes('74rem') && MODAL_SIZE_CLASSES.wider.includes('--sk-left-sidebar-offset'));
  assert.ok(MODAL_SIZE_CLASSES.fullscreen.includes('96vw') && MODAL_SIZE_CLASSES.fullscreen.includes('92dvh'));
  assert.ok(WORKSPACE_MODAL_OVERLAY_CLASS.includes('left-[var(--sk-left-sidebar-offset,0px)]'));

  const dialogSrc = stripComments(readRepoFile('src/components/ui/dialog.tsx'));
  assert.ok(dialogSrc.includes('data-modal-size={size}'));
  assert.ok(dialogSrc.includes('data-modal-centering={effectiveCentering}'));
  assert.ok(dialogSrc.includes("size === 'fullscreen' ? 'viewport' : centering"));

  // 2) AppShell live --sk-left-sidebar-offset synchronization (expanded width vs collapsed/mobile 0px + cleanup)
  const shellSrc = stripComments(readRepoFile('src/components/shell/AppShell.tsx'));
  assert.ok(shellSrc.includes("root.style.setProperty('--sk-left-sidebar-offset', leftSidebarOffset)"));
  assert.ok(shellSrc.includes("root.style.setProperty('--sk-left-sidebar-offset', '0px')"));
  assert.ok(shellSrc.includes("viewportTier === 'desktop' && desktopLeftVisible && !isExamFullScreen"));

  // 3) All 6 unified Settings modals strictly aligned to `wide` (58rem)
  const wideDialogConsumers = [
    'src/components/shell/AppearanceDialog.tsx',
    'src/components/ai/AiSettingsDialog.tsx',
    'src/components/ai/AiPromptManagerDialog.tsx',
    'src/components/shell/ExportCenterDialog.tsx',
    'src/components/shell/ShortcutHelpDialog.tsx',
  ];
  for (const rel of wideDialogConsumers) {
    const src = stripComments(readRepoFile(rel));
    assert.ok(
      /<DialogContent[\s\S]{0,180}\bsize="wide"/.test(src),
      `${rel} must mount <DialogContent size="wide"> per Contract C13`,
    );
  }
  const deckDlgSrc = stripComments(
    readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx'),
  );
  assert.equal(/\bmax-w-2xl\b/.test(deckDlgSrc), false, 'DeckSettingsDialog must not regress to max-w-2xl');
  assert.ok(deckDlgSrc.includes('data-modal-size="wide"'));
  assert.ok(deckDlgSrc.includes('left-[var(--sk-left-sidebar-offset,0px)]'));
  assert.ok(deckDlgSrc.includes('58rem'));

  // Verify representative wider / standard / narrow / fullscreen tiers too
  assert.ok(/<DialogContent[\s\S]{0,180}\bsize="wider"/.test(stripComments(readRepoFile('src/components/retention/flashcards/ClozeStudioModal.tsx'))));
  assert.ok(/<DialogContent[\s\S]{0,180}\bsize="narrow"/.test(stripComments(readRepoFile('src/components/ui/supportive-exit-dialog.tsx'))));
  assert.ok(/<DialogContent[\s\S]{0,180}\bsize="fullscreen"/.test(stripComments(readRepoFile('src/components/study/MediaInspector.tsx'))));

  // 4) Rule 20 negative traps
  const trapDialogMissingSizes = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/ui/dialog.tsx',
        content: 'export function DialogContent() { return <div className="fixed inset-0" />; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapDialogMissingSizes.status, 'fail');
  assert.ok(trapDialogMissingSizes.violations.some((v) => v.includes('Rule 20') && v.includes('MODAL_SIZE_CLASSES')));
  assert.ok(trapDialogMissingSizes.violations.some((v) => v.includes('Rule 20') && v.includes('--sk-left-sidebar-offset')));

  const trapDeckMaxW2xl = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/DeckSettingsDialog.tsx',
        content: `
          const prevOpenRef = useRef(false);
          export function DeckSettingsDialog() {
            return <div className="fixed inset-0 flex items-center justify-center"><div data-testid="deck-settings-dialog" className="max-w-2xl" /></div>;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapDeckMaxW2xl.status, 'fail');
  assert.ok(trapDeckMaxW2xl.violations.some((v) => v.includes('Rule 20') && v.includes('max-w-2xl')));
  assert.ok(trapDeckMaxW2xl.violations.some((v) => v.includes('Rule 20') && v.includes('--sk-left-sidebar-offset')));

  const trapFlatFilterBorderY = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/ui/inline-collapsible-filter-bar.tsx',
        content: `
          export function InlineCollapsibleFilterBar({ surface }: { surface?: 'card' | 'flat' }) {
            return <section className={surface === 'flat' ? 'border-y border-border/75 bg-transparent' : 'border'} />;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapFlatFilterBorderY.status, 'fail');
  assert.ok(trapFlatFilterBorderY.violations.some((v) => v.includes('Rule 20') && v.includes('border-y')));
});

// ---------------------------------------------------------------------------
// V35-5: 9-Chapter Visual Psychology Guidelines, Scale Break Hero, Borderless
//        Flat Filter Bar, Wave 4B Data Displays & Full Live audit:ui Pass
// ---------------------------------------------------------------------------

test('V35-5: 9-chapter psychology guide + V1-V14, Scale Break hero, borderless filter bar, Wave 4B KPIs/Peak-End & live audit:ui', () => {
  // 1) 9-chapter visual design psychology guidelines & V1-V14 checklist + handbook/AGENTS pointers
  const guide = readRepoFile('docs/visual-design-psychology-guidelines.md');
  for (let ch = 1; ch <= 9; ch++) {
    assert.ok(guide.includes(`## 第 ${ch} 章`), `Guidelines missing Chapter ${ch}`);
  }
  for (const keyConcept of [
    '隐式边界律',
    '破形',
    'Cleveland & McGill',
    'Tufte',
    '瑞士数值',
    '暗舱',
    'BJ Fogg',
    '蔡格尼克',
    'Bandura',
    '执行意图',
    '峰终定律',
    '冯·雷斯托夫',
    '菲茨定律',
    '席克定律',
    '超宽出翼',
  ]) {
    assert.ok(guide.includes(keyConcept), `Guidelines missing core principle: ${keyConcept}`);
  }
  for (let v = 1; v <= 14; v++) {
    assert.ok(guide.includes(`| **V${v}** |`), `Guidelines missing checklist gate V${v}`);
  }

  const handbook = readRepoFile('docs/development-acceptance-handbook.md');
  assert.ok(handbook.includes('C13'), 'Development handbook must document Contract C13');
  assert.ok(handbook.includes('V1–V14') || handbook.includes('V1-V14'), 'Development handbook must link V1-V14 gate');
  assert.ok(
    readRepoFile('AGENTS.md').includes('docs/visual-design-psychology-guidelines.md'),
    'AGENTS.md must route to docs/visual-design-psychology-guidelines.md',
  );

  // 2) ExamUrgencyHeroPanel asymmetric Scale Break & C11 icon compliance
  const heroSrc = stripComments(readRepoFile('src/components/retention/ExamUrgencyHeroPanel.tsx'));
  assert.ok(heroSrc.includes('data-testid="exam-urgency-deadline-anchor"'));
  assert.ok(heroSrc.includes('text-6xl sm:text-[4.5rem] font-black'));
  assert.ok(heroSrc.includes('leading-[0.82]'));
  assert.ok(heroSrc.includes('text-2xl sm:text-3xl font-bold'));
  assert.ok(heroSrc.includes('border-t border-border/75'));
  assert.ok(heroSrc.includes('<Zap'));

  // 3) InlineCollapsibleFilterBar implied-boundary hairline removal
  const filterBarCode = stripComments(
    readRepoFile('src/components/ui/inline-collapsible-filter-bar.tsx'),
  );
  assert.equal(/\bborder-y\b/.test(filterBarCode), false);
  assert.ok(filterBarCode.includes('rounded-none bg-transparent'));
  assert.ok(filterBarCode.includes("open ? 'border-border/55' : 'border-transparent'"));

  // 4) Wave 4B Data Displays: MasteryDashboard, ExamDiagnosticWorkspace, AnalyticsDashboard & ExamArchiveLongitudinalPanels
  const dashSrc = stripComments(readRepoFile('src/components/retention/MasteryDashboard.tsx'));
  assert.ok(dashSrc.includes('data-testid="dashboard-kpi-strip"'));
  assert.ok(dashSrc.includes('lg:grid-cols-12') && dashSrc.includes('lg:col-span-5'));
  assert.ok(dashSrc.includes('text-4xl sm:text-[2.75rem] font-black'));
  assert.ok(dashSrc.includes('lg:divide-x'));

  const diagSrc = stripComments(readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx'));
  assert.ok(diagSrc.includes('text-4xl sm:text-5xl font-black'));
  assert.ok(diagSrc.includes('data-testid="exam-report-peak-highlight"'));
  assert.ok(diagSrc.includes('data-testid="exam-report-closing-action"'));

  const analyticsSrc = stripComments(readRepoFile('src/components/retention/AnalyticsDashboard.tsx'));
  assert.ok(analyticsSrc.includes('data-testid="analytics-kpi-strip"'));
  assert.ok(analyticsSrc.includes('lg:grid-cols-12') && analyticsSrc.includes('lg:col-span-4'));
  assert.ok(/fsrsDeckSettings\??\.requestRetention/.test(analyticsSrc));
  assert.ok(analyticsSrc.includes('Target ${targetRetentionPct}%') && analyticsSrc.includes('目标 ${targetRetentionPct}%'));
  assert.equal(analyticsSrc.includes('`今日到期 ${'), false, 'Analytics KPI slot must keep Swiss pure-digit separation');

  const archiveSrc = stripComments(
    readRepoFile('src/components/retention/ExamArchiveLongitudinalPanels.tsx'),
  );
  assert.ok(archiveSrc.includes('data-testid="same-paper-kpi-strip"'));
  assert.ok(archiveSrc.includes('lg:grid-cols-12') && archiveSrc.includes('lg:divide-x'));
  assert.ok(archiveSrc.includes('已修复') && archiveSrc.includes('历史错题'));

  // 5) Storybook v4.8.8 showcase + Gallery v2.7 + Dictionary v2.7.0 sync
  const sbSrc = readRepoFile('src/storybook/StorybookApp.tsx');
  assert.ok(sbSrc.includes('data-testid="storybook-v488-showcase"'));
  assert.ok(readRepoFile('docs/component-gallery-and-business-dictionary.md').includes('v2.7'));
  assert.ok(readRepoFile('docs/feature-ui-dictionary.md').includes('v2.7.0'));

  // 6) Full live audit:ui passes with 0 violations (including Rules 19 & 20)
  const liveAudit = auditUiConsistency(ROOT);
  assert.equal(liveAudit.status, 'ok', `Live audit:ui failed:\n${liveAudit.violations.join('\n')}`);
});
