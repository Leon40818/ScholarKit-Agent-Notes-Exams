import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  formatCleanDecimal,
  routeForecast30dInsight,
  routeRetentionLineInsight,
} from '../src/lib/chart-insight-router';
import { extractFlashcardBackExcerpt } from '../src/lib/flashcard-preview';
import { auditUiConsistencyFromEntries } from '../scripts/audit-ui-consistency';
import {
  auditFeatureRegistryConsistency,
  type FeatureUiRegistry,
} from '../scripts/audit-feature-ui-map';

const REPO_ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// V30-1: Floating-Point Precision Elimination (`formatCleanDecimal`)
// ---------------------------------------------------------------------------

test('V30-1: formatCleanDecimal eliminates IEEE 754 precision tails and fixes 70.8% vs 90% gap', () => {
  assert.equal(formatCleanDecimal(90 - 70.8, 1), '19.2');
  assert.equal(formatCleanDecimal(0.1 + 0.2, 1), '0.3');
  assert.equal(formatCleanDecimal(19.000000000000004, 1), '19');
  assert.equal(formatCleanDecimal(-0.0000001, 1), '0');
  assert.equal(formatCleanDecimal(Number.NaN, 1), '0');
  assert.equal(formatCleanDecimal(Number.POSITIVE_INFINITY, 1), '0');
  assert.equal(formatCleanDecimal(3.14159, 2), '3.14');

  const insight = routeRetentionLineInsight(
    [
      { weekStart: '2026-11-09', label: '11/09', reviewed: 10, remembered: 7, retentionPct: 70 },
      { weekStart: '2026-11-23', label: '11/23', reviewed: 12, remembered: 9, retentionPct: 75 },
      { weekStart: '2026-12-07', label: '12/07', reviewed: 14, remembered: 14, retentionPct: 100 },
      { weekStart: '2026-12-14', label: '12/14', reviewed: 12, remembered: 8, retentionPct: 67 },
    ],
    [
      { label: '<50%', count: 1, min: 0, max: 50 },
      { label: '50-70%', count: 2, min: 50, max: 70 },
      { label: '70-85%', count: 3, min: 70, max: 85 },
      { label: '85-95%', count: 14, min: 85, max: 95 },
      { label: '95-100%', count: 26, min: 95, max: 100 },
    ],
    'actual',
    70.8,
    90,
  );

  assert.equal(insight.tierId, 'retention_low');
  assert.ok(insight.headlineZh.includes('19.2%'), `Expected clean 19.2% in "${insight.headlineZh}"`);
  assert.ok(insight.headlineEn.includes('19.2%'), `Expected clean 19.2% in "${insight.headlineEn}"`);
  assert.equal(/\d+\.\d{3,}/.test(insight.headlineZh), false);
  assert.equal(/\d+\.\d{3,}/.test(insight.headlineEn), false);
});

// ---------------------------------------------------------------------------
// V30-2: Forecast Capacity Sync + Analytics Card Bottom Balance Strips
// ---------------------------------------------------------------------------

test('V30-2: Forecast insight syncs dynamically with dailyCapacity (default 20) & analytics strips exist', () => {
  const days = Array.from({ length: 30 }, (_, idx) => {
    const reviewDue = idx < 7 ? 3 : 1;
    const learningDue = idx === 0 ? 1 : 0;
    const boostedDue = idx === 0 ? 4 : 0;
    return {
      date: `2027-01-${String(idx + 1).padStart(2, '0')}`,
      reviewDue,
      learningDue,
      boostedDue,
      totalDue: reviewDue + learningDue + boostedDue,
    };
  });

  const default20 = routeForecast30dInsight(days, days[0]);
  assert.ok(default20.diagnosisZh.includes('20 张'), `Expected synced 20-card baseline: ${default20.diagnosisZh}`);
  assert.ok(default20.diagnosisEn.includes('20-card'), `Expected synced 20-card baseline: ${default20.diagnosisEn}`);

  const synced50 = routeForecast30dInsight(days, days[0], 50);
  assert.ok(synced50.diagnosisZh.includes('50 张'));
  assert.ok(synced50.diagnosisEn.includes('50-card'));

  const svgCharts = readRepoFile('src/components/charts/SvgCharts.tsx');
  const dashboard = readRepoFile('src/components/retention/AnalyticsDashboard.tsx');
  assert.ok(svgCharts.includes('data-testid="forecast-weekly-breakdown"'));
  assert.ok(svgCharts.includes('data-testid="module-mastery-funnel"'));
  assert.ok(svgCharts.includes('flex flex-1 flex-col justify-between'));
  assert.ok(dashboard.includes('forecastCapacity'));
});

// ---------------------------------------------------------------------------
// V30-3: 4-Layer Exam Diagnostic Cognitive IA, Subgrid & Zero Scroll-Jump
// ---------------------------------------------------------------------------

test('V30-3: Exam diagnostic uses 4-layer Focus+Context IA, CSS Subgrid outside @media print, and zero scrollIntoView', () => {
  const workspace = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  const olap = readRepoFile('src/components/charts/OlapCharts.tsx');
  const tokensCss = readRepoFile('src/styles/tokens.css');

  // Zero disruptive viewport scroll-jumping on chart click
  assert.equal(workspace.includes('scrollIntoView'), false, 'ExamDiagnosticWorkspace must not call scrollIntoView');

  // 4 cognitive layers & inline Focus+Context dock
  assert.ok(workspace.includes('data-testid="exam-layer2-structure"'));
  assert.ok(workspace.includes('data-testid="exam-layer2-focus-dock"'));
  assert.ok(workspace.includes('data-testid="exam-layer3-process"'));
  assert.ok(workspace.includes('data-testid="exam-layer4-action-plan"'));
  assert.ok(workspace.includes('sk-diag-subgrid'));

  // Enlarged rose chart + aligned bottom detail strip + Speed x Accuracy quadrant strip
  assert.ok(olap.includes('data-testid="rose-detail-strip"'));
  assert.ok(olap.includes('data-testid="speed-accuracy-quadrant-strip"'));
  assert.ok(olap.includes('<Hourglass'), 'Pacing time-sink indicator should use linear <Hourglass>');

  // Verify `.sk-diag-subgrid` is NOT trapped inside `@media print`
  const subgridIdx = tokensCss.indexOf('.sk-diag-subgrid');
  assert.ok(subgridIdx > 0, '.sk-diag-subgrid must exist in src/styles/tokens.css');
  const printIdx = tokensCss.indexOf('@media print');
  if (printIdx >= 0 && printIdx < subgridIdx) {
    // Ensure @media print block closed before subgrid rule
    const between = tokensCss.slice(printIdx, subgridIdx);
    const opens = (between.match(/\{/g) ?? []).length;
    const closes = (between.match(/\}/g) ?? []).length;
    assert.ok(closes >= opens, '.sk-diag-subgrid must sit outside @media print block');
  }
});

// ---------------------------------------------------------------------------
// V30-4: Flashcard 4-Slot Spatial Semantics, Single Entry, Optical Centering & Default Both Sides
// ---------------------------------------------------------------------------

test('V30-4: Flashcard catalog enforces 4 slots + single entry, detail defaults both sides, immersive More never overlaps', () => {
  const catalog = readRepoFile('src/components/retention/flashcards/FlashcardCatalogGrid.tsx');
  const detailModal = readRepoFile('src/components/retention/flashcards/FlashcardDetailEditModal.tsx');
  const feedStage = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  const session = readRepoFile('src/components/retention/FlashcardSession.tsx');

  // Single-entry: no duplicate Review Settings button inside FlashcardCatalogGrid (ignore comments)
  const catalogCode = catalog
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  assert.equal(catalogCode.includes('onOpenSettings'), false);
  assert.equal(catalogCode.includes('复习设置'), false);
  assert.equal(catalogCode.includes('Review Settings'), false);
  assert.equal(catalogCode.includes('<Flame'), false);

  // 4 non-colliding spatial slots + S–D visual spine hierarchy
  assert.ok(catalog.includes('export const IMPORTANCE_CARD_STYLE'));
  assert.ok(catalog.includes('flashcard-slot-identity-'));
  assert.ok(catalog.includes('flashcard-slot-personal-'));
  assert.ok(catalog.includes('flashcard-slot-health-'));

  // Detail modal always defaults to 'both' sides
  assert.ok(detailModal.includes("setPreviewSide('both')"));
  assert.equal(detailModal.includes("setPreviewSide('front')"), false);

  // Immersive Focus stage: zero left-overlapping More popover, single-axis hairline fold-down & optical centering wrapper
  assert.equal(/right-\[calc\(100%\+/.test(feedStage), false, 'VerticalFeedStage must never overlap card from right');
  assert.equal(feedStage.includes('data-sk-popover="true"'), false, 'VerticalFeedStage single-axis rail must not block shortcuts');
  assert.ok(feedStage.includes('data-testid="feed-rail-more-items"'));
  assert.ok(session.includes('data-testid="flashcard-focus-optical-stage"'));
  assert.ok(session.includes('data-testid="flashcard-immersive-mode-switcher"'));
});

// ---------------------------------------------------------------------------
// V30-5: Pre-Exam Infinite Masonry Skim Mode (`extractFlashcardBackExcerpt` + Component)
// ---------------------------------------------------------------------------

test('V30-5: extractFlashcardBackExcerpt reveals answers cleanly & FlashcardMasonrySkimView has zero rating buttons', () => {
  // 1) HTML back with KaTeX annotation + multiple paragraphs
  const katexBack = extractFlashcardBackExcerpt(
    {
      title: 'Attention Scaling',
      frontHtml: '<p>Prompt</p>',
      backHtml:
        '<p>Divide by <span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">\\sqrt{d_k}</annotation></semantics></math></span><span class="katex-html">√dk</span></span></p><p>Prevents softmax saturation.</p>',
    },
    200,
  );
  assert.equal(katexBack.truncated, false);
  assert.ok(katexBack.text.includes('\\sqrt{d_k}'));
  assert.ok(katexBack.text.includes('Prevents softmax saturation.'));
  assert.equal(katexBack.text.includes('√dk'), false, 'KaTeX duplicate HTML span should be stripped');

  // 2) Long back text truncates cleanly with trailing ellipsis
  const longBack = extractFlashcardBackExcerpt(
    {
      title: 'Long Answer',
      frontHtml: '<p>Q</p>',
      backHtml: `<p>${'Detailed reasoning step '.repeat(30)}</p>`,
    },
    120,
  );
  assert.equal(longBack.truncated, true);
  assert.ok(longBack.text.endsWith('…'));
  assert.ok(longBack.text.length <= 121);

  // 3) Markdown fallback reveals cloze answers cleanly
  const mdBack = extractFlashcardBackExcerpt(
    {
      title: 'Cloze Card',
      frontHtml: '',
      backHtml: '',
      frontMarkdown: 'Causal mask sets entries to {{@red|-infinity::value}} strictly {{before softmax}}.',
    },
    200,
  );
  assert.ok(mdBack.text.includes('-infinity'));
  assert.ok(mdBack.text.includes('before softmax'));
  assert.equal(mdBack.text.includes('{{'), false);

  // 4) Component contract: masonry columns, default expanded answers, zero mastery/rating controls
  const skimView = readRepoFile('src/components/retention/flashcards/FlashcardMasonrySkimView.tsx');
  assert.ok(skimView.includes('data-testid="flashcard-masonry-skim-grid"'));
  assert.ok(skimView.includes('IMPORTANCE_CARD_STYLE'));
  assert.ok(skimView.includes('useState(false)'), 'hideAnswers must default to false (both sides expanded)');
  assert.ok(
    skimView.includes('profile.maxBackHeightRem') && skimView.includes('backPreview.truncated'),
    'Masonry skim cards must bound back height organically and fade/ellipsize overflow',
  );
  assert.equal(skimView.includes('feed-rate-'), false, 'Masonry skim mode must never render FSRS rating buttons');
  assert.equal(skimView.includes('onRate'), false, 'Masonry skim mode must never accept rating callbacks');
});

// ---------------------------------------------------------------------------
// V30-6: Contract C11 Automated CI Guard Negative Traps (Rules 11–12 & Checks 7–8)
// ---------------------------------------------------------------------------

test('V30-6: audit:ui Rules 11–12 and audit:feature-map Checks 7–8 catch C11 regressions while allowing valid semantics', () => {
  // Rule 11: Catch duplicate Review Settings in FlashcardCatalogGrid + left-overlapping More column
  const rule11Res = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
        content: `
          import { resolveFlashcardHealthBadgeMeta, resolveFlashcardTypeBadgeMeta } from '@/lib/flashcard-tag-semantics';
          export function FlashcardCatalogGrid({ onOpenSettings }: any) {
            void resolveFlashcardHealthBadgeMeta;
            void resolveFlashcardTypeBadgeMeta;
            return <button>复习设置</button>;
          }
        `,
      },
      {
        relPath: 'src/components/retention/flashcards/VerticalFeedStage.tsx',
        content: 'export function VerticalFeedStage() { return <div className="absolute right-[calc(100%+8px)]" />; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(rule11Res.status, 'fail');
  assert.equal(rule11Res.violations.length, 2);

  // Rule 12: Catch inverted Flame on leech/weak/time-sink, allow positive Streak Flame
  const rule12Res = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/BadStubbornCard.tsx',
        content: `
          export function BadStubbornCard({ lapses }: { lapses: number }) {
            return <span><Flame className="h-3 w-3" /> 易忘 ×{lapses}</span>;
          }
        `,
      },
      {
        relPath: 'src/components/charts/GoodStreakCard.tsx',
        content: `
          export function GoodStreakCard({ streakDays }: { streakDays: number }) {
            return <span><Flame className="h-3.5 w-3.5" /> 连续学习 {streakDays} 天</span>;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(rule12Res.status, 'fail');
  assert.equal(rule12Res.violations.length, 1);
  assert.ok(rule12Res.violations[0].includes('BadStubbornCard.tsx'));

  // Checks 7 & 8: Catch duplicate actionGroup on same page+phase & cross-page primitive drift
  const mockRegistry: Pick<FeatureUiRegistry, 'pages'> = {
    pages: [
      {
        id: 'page-flashcards',
        name: 'Flashcards',
        routeView: 'flashcards',
        primaryFile: 'src/components/retention/FlashcardSession.tsx',
        entries: [
          {
            id: 'fc.settings.1',
            uiControl: 'Header Settings',
            primitive: 'Button',
            actionGroup: 'review-settings',
            file: 'src/components/retention/FlashcardSession.tsx',
            userAction: 'open settings',
            engineBinding: 'setSettingsOpen',
            navigationOrSync: '-',
            status: 'bound',
          },
          {
            id: 'fc.settings.2',
            uiControl: 'Toolbar Duplicate Settings',
            primitive: 'Button',
            actionGroup: 'review-settings',
            file: 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
            userAction: 'open settings',
            engineBinding: 'onOpenSettings',
            navigationOrSync: '-',
            status: 'bound',
          },
          {
            id: 'fc.info.bad',
            uiControl: 'Custom Drift Info',
            primitive: 'RawButton',
            actionGroup: 'page-info',
            file: 'src/components/retention/FlashcardSession.tsx',
            userAction: 'show guide',
            engineBinding: 'state',
            navigationOrSync: '-',
            status: 'bound',
          },
        ],
      },
      {
        id: 'page-mutually-exclusive-ok',
        name: 'Mutually Exclusive Phases OK',
        routeView: 'custom',
        primaryFile: 'src/components/retention/FlashcardSession.tsx',
        entries: [
          {
            id: 'ok.setup.info',
            uiControl: 'Setup Guide',
            primitive: 'PageInfoButton',
            actionGroup: 'page-info',
            exclusivePhase: 'setup',
            file: 'src/components/retention/FlashcardSession.tsx',
            userAction: 'show guide',
            engineBinding: 'PageInfoButton',
            navigationOrSync: '-',
            status: 'bound',
          },
          {
            id: 'ok.studying.info',
            uiControl: 'Studying Guide',
            primitive: 'PageInfoButton',
            actionGroup: 'page-info',
            exclusivePhase: 'studying',
            file: 'src/components/retention/FlashcardSession.tsx',
            userAction: 'show guide',
            engineBinding: 'PageInfoButton',
            navigationOrSync: '-',
            status: 'bound',
          },
        ],
      },
    ],
  };

  const mapErrors = auditFeatureRegistryConsistency(mockRegistry);
  assert.equal(mapErrors.length, 2, `Expected exactly 2 errors (Check 7 + Check 8), got: ${mapErrors.join('; ')}`);
  assert.ok(mapErrors.some((e) => e.includes('C11 Check 7')));
  assert.ok(mapErrors.some((e) => e.includes('C11 Check 8')));
});
