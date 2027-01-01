import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hydrateStudioBundle, type SerializedStudioBundle } from '@schema/bundle-codec';
import type { StudioBundle } from '@schema/index';
import {
  routeAssessmentTypeInsight,
  routeDifficultyMatrixInsight,
  routeWeaknessRoseInsight,
  routeSelfVsExamInsight,
  routePacingPulseInsight,
  routeHabitsCertaintyInsight,
  routeActivityHeatmapInsight,
  routeForecast30dInsight,
  routeRetentionLineInsight,
  routeStabilityHistogramInsight,
  routeModuleMasteryInsight,
  routeExamTrendBloomInsight,
  routeWeaknessQuadrantInsight,
  type ChartInsightResult,
} from '../src/lib/chart-insight-router';
import {
  extractFlashcardFrontExcerpt,
  isPersonalFlashcard,
  sortCatalogFlashcards,
} from '../src/lib/flashcard-preview';
import {
  buildAnalyticsDemoDataset,
  DEMO_SCENARIOS,
} from '../src/demo/analytics-mock-data';
import {
  computeExamDiagnostics,
  resolveAttemptQuestions,
  type AssessmentTypeDiagnostic,
  type CrossMatrixResult,
  type DifficultyBandDiagnostic,
  type ModuleDiagnosticRow,
  type PacingAndStaminaDiagnostic,
} from '../src/lib/exam-diagnostics';
import { buildAnalyticsSnapshot } from '../src/lib/learning-analytics';
import { setDemoSandboxMemoryOnly } from '../src/engine/local-file-mount';
import { auditUiConsistencyFromEntries } from '../scripts/audit-ui-consistency';

const REPO_ROOT = path.resolve(process.cwd());
const BUNDLE_PATH = path.resolve(REPO_ROOT, 'src/generated/studio-bundle.json');
const studioData = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8')) as
  | StudioBundle
  | SerializedStudioBundle;
const baseCourse = hydrateStudioBundle(studioData).courses[0];

/** Contract C6 student-facing jargon ban list (zero psychometric / internal acronyms). */
const JARGON_BAN_RE =
  /\b(IRT|Guttman|Kruger|Dunning|OLAP|FSRS|Bloom|Leech|Retrievability|Wickelgren|Bjork)\b/i;

function assertValidBilingualInsight(result: ChartInsightResult, context: string): void {
  const fields: Array<[string, string]> = [
    ['tagZh', result.tagZh],
    ['tagEn', result.tagEn],
    ['headlineZh', result.headlineZh],
    ['headlineEn', result.headlineEn],
    ['diagnosisZh', result.diagnosisZh],
    ['diagnosisEn', result.diagnosisEn],
    ['actionTipZh', result.actionTipZh],
    ['actionTipEn', result.actionTipEn],
  ];
  if (result.cta) {
    fields.push(['cta.labelZh', result.cta.labelZh], ['cta.labelEn', result.cta.labelEn]);
  }
  for (const [k, val] of fields) {
    assert.ok(val.trim().length > 0, `${context}: ${k} must be non-empty`);
    assert.equal(
      JARGON_BAN_RE.test(val),
      false,
      `${context}: ${k} violated C6 jargon ban ("${val}")`,
    );
  }
}

const EMPTY_MATRIX: CrossMatrixResult = { enabled: false, rows: [], cols: [], cells: {} };

// ---------------------------------------------------------------------------
// Suite A: All 13 Charts Rule-Routed Pedagogical Insights + C6 Zero-Jargon
// ---------------------------------------------------------------------------

test('V29-1: Exam Diagnostic 6 chart routers hit deterministic boundary tiers with zero C6 jargon', () => {
  // 1) Assessment Type Dual-Axis
  const tSmall = routeAssessmentTypeInsight([], 0);
  assert.equal(tSmall.tierId, 'small_sample');
  assertValidBilingualInsight(tSmall, 'assessment_type.small');

  const highTimeType: AssessmentTypeDiagnostic = {
    type: 'quantitative_derivation',
    labelZh: '定量推导',
    labelEn: 'Quantitative Derivation',
    shortZh: '推导',
    shortEn: 'Deriv.',
    questionCount: 4,
    questionIds: ['q1', 'q2', 'q3', 'q4'],
    wrongQuestionIds: ['q2', 'q3'],
    earnedMarks: 4,
    totalMarks: 10,
    accuracyPct: 40,
    lostMarks: 6,
    lostSharePct: 60,
    totalActiveSec: 600,
    avgActiveSec: 150,
    avgBudgetSec: 90,
    timeBudgetRatio: 1.67,
  };
  const tHighTime = routeAssessmentTypeInsight([highTimeType], 70);
  assert.equal(tHighTime.tierId, 'high_time_low_score');
  assert.equal(tHighTime.cta?.kind, 'filter_type');
  assertValidBilingualInsight(tHighTime, 'assessment_type.high_time_low_score');

  const tRushed = routeAssessmentTypeInsight(
    [{ ...highTimeType, avgActiveSec: 45, timeBudgetRatio: 0.5 }],
    70,
  );
  assert.equal(tRushed.tierId, 'rushed_weak_type');
  assertValidBilingualInsight(tRushed, 'assessment_type.rushed_weak_type');

  const tStrong = routeAssessmentTypeInsight(
    [{ ...highTimeType, accuracyPct: 92, wrongQuestionIds: [], timeBudgetRatio: 0.9 }],
    92,
  );
  assert.equal(tStrong.tierId, 'balanced_strong');
  assertValidBilingualInsight(tStrong, 'assessment_type.balanced_strong');

  // 2) Difficulty Ladder & Cross-Matrix
  const makeBand = (
    band: DifficultyBandDiagnostic['band'],
    rangeLabel: string,
    accuracyPct: number,
  ): DifficultyBandDiagnostic => ({
    band,
    rangeLabel,
    labelZh: rangeLabel,
    labelEn: rangeLabel,
    questionCount: 4,
    correctCount: Math.round((accuracyPct / 100) * 4),
    earnedMarks: accuracyPct,
    totalMarks: 100,
    accuracyPct,
    avgTimeSec: 65,
    hasExplicitScores: true,
  });

  const dLeak = routeDifficultyMatrixInsight(
    [makeBand('easy', '1–2', 60), makeBand('medium', '5–6', 80)],
    null,
    EMPTY_MATRIX,
    EMPTY_MATRIX,
  );
  assert.equal(dLeak.tierId, 'foundation_leak');
  assertValidBilingualInsight(dLeak, 'difficulty.foundation_leak');

  const dCliff = routeDifficultyMatrixInsight(
    [makeBand('easy', '1–2', 90), makeBand('lower_medium', '3–4', 85), makeBand('medium', '5–6', 50)],
    {
      detected: true,
      fromBand: 'lower_medium',
      toBand: 'medium',
      dropPct: 35,
      summaryZh: 'drop',
      summaryEn: 'drop',
    },
    EMPTY_MATRIX,
    EMPTY_MATRIX,
  );
  assert.equal(dCliff.tierId, 'difficulty_cliff');
  assertValidBilingualInsight(dCliff, 'difficulty.cliff');

  const dSolid = routeDifficultyMatrixInsight(
    [makeBand('easy', '1–2', 95), makeBand('medium', '5–6', 88), makeBand('hard', '9–10', 84)],
    null,
    EMPTY_MATRIX,
    EMPTY_MATRIX,
  );
  assert.equal(dSolid.tierId, 'solid_ladder');
  assertValidBilingualInsight(dSolid, 'difficulty.solid');

  // 3) Weakness Rose
  const makeMod = (
    id: string,
    scorePct: number,
    masteryScore: number,
    totalMarks = 10,
  ): ModuleDiagnosticRow => ({
    moduleId: id,
    week: 1,
    titleZh: `单元 ${id}`,
    titleEn: `Unit ${id}`,
    questionCount: 4,
    wrongCount: scorePct < 100 ? 2 : 0,
    earnedMarks: Math.round((scorePct / 100) * totalMarks),
    totalMarks,
    scorePct,
    gapScore: 100 - scorePct,
    avgActiveSec: 80,
    masteryScore,
    masteryRatedCount: 3,
    conceptCount: 4,
    conceptIds: [`${id}-c1`],
  });

  const wZero = routeWeaknessRoseInsight([makeMod('m1', 100, 90)], [], []);
  assert.equal(wZero.tierId, 'no_loss');
  assertValidBilingualInsight(wZero, 'rose.no_loss');

  const wConc = routeWeaknessRoseInsight([makeMod('m1', 30, 80, 20), makeMod('m2', 95, 90, 10)], [], []);
  assert.equal(wConc.tierId, 'concentrated_hotspots');
  assertValidBilingualInsight(wConc, 'rose.concentrated');

  // 4) Self vs Exam
  const sDegraded = routeSelfVsExamInsight([makeMod('m1', 65, 0)], false);
  assert.equal(sDegraded.tierId, 'degraded_no_rating');
  assertValidBilingualInsight(sDegraded, 'self_vs_exam.degraded');

  const sIllusion = routeSelfVsExamInsight([makeMod('m1', 45, 85)], true);
  assert.equal(sIllusion.tierId, 'illusion_of_competence');
  assertValidBilingualInsight(sIllusion, 'self_vs_exam.illusion');

  const sUnder = routeSelfVsExamInsight([makeMod('m1', 90, 60)], true);
  assert.equal(sUnder.tierId, 'underestimated_confidence');
  assertValidBilingualInsight(sUnder, 'self_vs_exam.underestimated');

  const sCalibrated = routeSelfVsExamInsight([makeMod('m1', 82, 80)], true);
  assert.equal(sCalibrated.tierId, 'well_calibrated');
  assertValidBilingualInsight(sCalibrated, 'self_vs_exam.calibrated');

  // 5) Pacing Pulse
  const makePacing = (overrides: Partial<PacingAndStaminaDiagnostic>): PacingAndStaminaDiagnostic => ({
    points: [
      {
        index: 0,
        questionId: 'q1',
        actualSec: 60,
        rawSec: 60,
        idleSec: 0,
        estimatedSec: 60,
        ratio: 1,
        isCorrect: true,
        answered: true,
        isOverBudget: false,
        isTimeSink: false,
        quadrant: 'fast_right',
        behavioralCertainty: 'decisive',
        difficultyScore: 5,
      },
      {
        index: 1,
        questionId: 'q2',
        actualSec: 65,
        rawSec: 65,
        idleSec: 0,
        estimatedSec: 60,
        ratio: 1.08,
        isCorrect: true,
        answered: true,
        isOverBudget: false,
        isTimeSink: false,
        quadrant: 'fast_right',
        behavioralCertainty: 'decisive',
        difficultyScore: 5,
      },
      {
        index: 2,
        questionId: 'q3',
        actualSec: 55,
        rawSec: 55,
        idleSec: 0,
        estimatedSec: 60,
        ratio: 0.92,
        isCorrect: true,
        answered: true,
        isOverBudget: false,
        isTimeSink: false,
        quadrant: 'fast_right',
        behavioralCertainty: 'decisive',
        difficultyScore: 5,
      },
    ],
    avgActualSec: 60,
    avgEstimatedSec: 60,
    paceDeviationPct: 0,
    earlyAccuracyPct: 90,
    midAccuracyPct: 85,
    lateAccuracyPct: 88,
    endCollapseDetected: false,
    timeSinks: [],
    ...overrides,
  });

  const pCollapse = routePacingPulseInsight(
    makePacing({ earlyAccuracyPct: 90, lateAccuracyPct: 55, endCollapseDetected: true }),
  );
  assert.equal(pCollapse.tierId, 'end_stamina_drop');
  assertValidBilingualInsight(pCollapse, 'pacing.collapse');

  const pWarmup = routePacingPulseInsight(makePacing({ earlyAccuracyPct: 60, lateAccuracyPct: 90 }));
  assert.equal(pWarmup.tierId, 'slow_warmup');
  assertValidBilingualInsight(pWarmup, 'pacing.warmup');

  const pSteady = routePacingPulseInsight(makePacing({}));
  assert.equal(pSteady.tierId, 'steady_pacing');
  assertValidBilingualInsight(pSteady, 'pacing.steady');

  // 6) Habits & Certainty
  const hEmpty = routeHabitsCertaintyInsight(
    [],
    {
      matrix: { sure: { right: 0, wrong: 0 }, unsure: { right: 0, wrong: 0 }, guess: { right: 0, wrong: 0 } },
      unrated: { right: 0, wrong: 0 },
      behavioralMatrix: {
        decisive: { right: 0, wrong: 0 },
        hesitant: { right: 0, wrong: 0 },
        stalled: { right: 0, wrong: 0 },
        rapid_guess: { right: 0, wrong: 0 },
      },
      highRiskBlindspots: [],
      luckyGuesses: [],
      calibrationNoteZh: '',
      calibrationNoteEn: '',
    },
    {
      usedQuestionCount: 0,
      totalEliminations: 0,
      eliminatedCorrectCount: 0,
      eliminatedCorrectQuestionIds: [],
      usedAccuracyPct: null,
      unusedAccuracyPct: null,
    },
    {
      totalChanges: 0,
      questionsChanged: 0,
      wrongToRight: 0,
      rightToWrong: 0,
      wrongToWrong: 0,
      netGainQuestions: 0,
      verdictZh: '',
      verdictEn: '',
    },
    0,
    0,
  );
  assert.equal(hEmpty.tierId, 'small_sample');
  assertValidBilingualInsight(hEmpty, 'habits.small');
});

test('V29-2: Global Analytics 7 chart routers cover cold-start, critical, warning, and healthy tiers', () => {
  // 7) Activity Heatmap
  const hmCold = routeActivityHeatmapInsight(
    [{ date: '2026-12-30', fsrsReviewed: 5, examQuestions: 0, aiTurns: 0, totalActivity: 5, activeDurationSec: 300, level: 2 }],
    1,
    1,
  );
  assert.equal(hmCold.tierId, 'cold_start');
  assertValidBilingualInsight(hmCold, 'heatmap.cold');

  const cramDays = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    fsrsReviewed: i < 3 ? 40 : i === 10 ? 2 : 0,
    examQuestions: 0,
    aiTurns: 0,
    totalActivity: i < 3 ? 40 : i === 10 ? 2 : 0,
    activeDurationSec: 0,
    level: (i < 3 ? 4 : i === 10 ? 1 : 0) as 0 | 1 | 2 | 3 | 4,
  }));
  const hmCram = routeActivityHeatmapInsight(cramDays, 0, 3);
  assert.equal(hmCram.tierId, 'cram_burst');
  assertValidBilingualInsight(hmCram, 'heatmap.cram');

  // 8) 30d Forecast
  const overloadDays = Array.from({ length: 30 }, (_, i) => ({
    dayOffset: i,
    date: `2027-01-${String(i + 1).padStart(2, '0')}`,
    regularDue: i === 0 ? 48 : 8,
    learningDue: i === 0 ? 6 : 1,
    boostedDue: i === 0 ? 4 : 0,
    totalDue: i === 0 ? 58 : 9,
  }));
  const fOverload = routeForecast30dInsight(overloadDays, overloadDays[0], 20);
  assert.equal(fOverload.tierId, 'near_term_overload');
  assertValidBilingualInsight(fOverload, 'forecast.overload');

  // 9) Retention Line
  const rLow = routeRetentionLineInsight(
    [{ weekLabel: 'W1', weekStartDate: '2026-12-20', reviewed: 40, passed: 28, retentionPct: 70 }],
    [{ label: '<50%', count: 10 }],
    'actual',
    70,
    90,
  );
  assert.equal(rLow.tierId, 'retention_low');
  assertValidBilingualInsight(rLow, 'retention.low');

  const rGolden = routeRetentionLineInsight(
    [{ weekLabel: 'W1', weekStartDate: '2026-12-20', reviewed: 50, passed: 45, retentionPct: 90 }],
    [{ label: '85-95%', count: 20 }],
    'actual',
    90,
    90,
  );
  assert.equal(rGolden.tierId, 'golden_zone');
  assertValidBilingualInsight(rGolden, 'retention.golden');

  const rOver = routeRetentionLineInsight(
    [{ weekLabel: 'W1', weekStartDate: '2026-12-20', reviewed: 50, passed: 49, retentionPct: 98 }],
    [{ label: '>95%', count: 20 }],
    'actual',
    98,
    90,
  );
  assert.equal(rOver.tierId, 'over_reviewing');
  assertValidBilingualInsight(rOver, 'retention.over');

  // 10) Stability Histogram
  const stLeech = routeStabilityHistogramInsight(
    [
      { label: '新卡', count: 5 },
      { label: '<1天', count: 5 },
      { label: '1-3天', count: 5 },
      { label: '4-7天', count: 5 },
      { label: '8-21天', count: 5 },
      { label: '>21天', count: 5 },
    ],
    [
      { cardId: 'c1', conceptId: 'k1', title: 'Attention Masking', lapses: 5, reps: 9, stabilityDays: 1, priorityBoost: 2 },
      { cardId: 'c2', conceptId: 'k2', title: 'KV-Cache Formula', lapses: 4, reps: 8, stabilityDays: 2, priorityBoost: 1 },
    ],
  );
  assert.equal(stLeech.tierId, 'leech_cluster');
  assertValidBilingualInsight(stLeech, 'stability.leech');

  // 11) Module Mastery
  const mmUnrated = routeModuleMasteryInsight([
    {
      moduleId: 'm1',
      week: 1,
      titleZh: '第一章',
      total: 10,
      levels: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 0 },
      unassessed: 8,
      proficientPct: 10,
    },
  ]);
  assert.equal(mmUnrated.tierId, 'mostly_unassessed');
  assertValidBilingualInsight(mmUnrated, 'module_mastery.unrated');

  // 12) Exam Trend & Thinking Depth
  const etDip = routeExamTrendBloomInsight(
    [
      { attemptId: 'a1', examId: 'e1', examTitle: 'Mock 1', dateLabel: '12-01', scorePct: 86, elapsedSec: 1200, guessRatioPct: 5 },
      { attemptId: 'a2', examId: 'e2', examTitle: 'Mock 2', dateLabel: '12-15', scorePct: 71, elapsedSec: 1300, guessRatioPct: 18 },
    ],
    [],
  );
  assert.equal(etDip.tierId, 'score_regression');
  assertValidBilingualInsight(etDip, 'exam_trend.dip');

  const etHigher = routeExamTrendBloomInsight(
    [
      { attemptId: 'a1', examId: 'e1', examTitle: 'Mock 1', dateLabel: '12-01', scorePct: 75, elapsedSec: 1200, guessRatioPct: 5 },
      { attemptId: 'a2', examId: 'e2', examTitle: 'Mock 2', dateLabel: '12-15', scorePct: 76, elapsedSec: 1200, guessRatioPct: 5 },
    ],
    [
      { level: 'remember', labelZh: '记忆', answered: 6, correct: 6, accuracyPct: 100 },
      { level: 'understand', labelZh: '理解', answered: 6, correct: 5, accuracyPct: 83 },
      { level: 'apply', labelZh: '应用', answered: 6, correct: 3, accuracyPct: 50 },
      { level: 'analyze', labelZh: '分析', answered: 4, correct: 2, accuracyPct: 50 },
    ],
  );
  assert.equal(etHigher.tierId, 'higher_order_gap');
  assertValidBilingualInsight(etHigher, 'exam_trend.higher_order');

  // 13) Weakness Quadrant
  const wqStuck = routeWeaknessQuadrantInsight([
    {
      conceptId: 'c1',
      titleZh: '自注意力缩放',
      moduleId: 'm1',
      masteryScore: 2,
      frictionScore: 7,
      aiAskCount: 3,
      unresolvedWrongCount: 2,
      fsrsLapses: 2,
      quadrant: 'stuck',
    },
  ]);
  assert.equal(wqStuck.tierId, 'stuck_cluster');
  assert.equal(wqStuck.cta?.kind, 'open_concept');
  assertValidBilingualInsight(wqStuck, 'quadrant.stuck');
});

// ---------------------------------------------------------------------------
// Suite B: 3 Live AnalyticsDemoApp Personas Dynamically Differentiate
// ---------------------------------------------------------------------------

test('V29-3: All 3 AnalyticsDemoApp student personas produce valid, dynamically differentiated 13-chart insights', () => {
  setDemoSandboxMemoryOnly(true);
  const fixedNow = Date.UTC(2026, 11, 30, 12, 0, 0);
  const tierSignaturesByScenario = new Map<string, string>();

  for (const sc of DEMO_SCENARIOS) {
    const bundle = buildAnalyticsDemoDataset(baseCourse, sc.id, fixedNow);
    const progressMap = Object.fromEntries(bundle.snapshot.conceptProgress.map((p) => [p.key, p]));
    const getConceptStatus = (cid: string) =>
      progressMap[`${bundle.course.meta.id}:${cid}`]?.status ?? 'unassessed';

    const latestAttempt = bundle.snapshot.examAttempts[0];
    const resolvedQuestions = resolveAttemptQuestions(latestAttempt, bundle.course);
    const examReport = computeExamDiagnostics({
      examId: latestAttempt.examId,
      currentAttemptId: latestAttempt.id,
      title: latestAttempt.title || latestAttempt.examId,
      course: bundle.course,
      questions: resolvedQuestions,
      responses: latestAttempt.responses,
      elapsedSec: latestAttempt.elapsedSec,
      passingPercent: latestAttempt.passingPercent ?? 60,
      previousAttempts: bundle.snapshot.examAttempts,
      getConceptStatus,
      fsrsCards: bundle.snapshot.fsrsCards,
    });

    const analytics = buildAnalyticsSnapshot(bundle.course, {
      conceptProgress: bundle.snapshot.conceptProgress,
      fsrsCards: bundle.snapshot.fsrsCards,
      fsrsReviewLogs: bundle.snapshot.fsrsReviewLogs,
      dailyStudyStats: bundle.snapshot.dailyStudyStats,
      examAttempts: bundle.snapshot.examAttempts,
      wrongItems: bundle.snapshot.wrongItems,
      aiThreads: bundle.snapshot.aiThreads,
      aiMemories: bundle.snapshot.aiMemories,
      nowMs: fixedNow,
    });

    const all13: ChartInsightResult[] = [
      routeAssessmentTypeInsight(examReport.assessmentTypes, examReport.scorePct),
      routeDifficultyMatrixInsight(
        examReport.difficultyBands,
        examReport.difficultyCliff,
        examReport.crossMatrices.unitByType,
        examReport.crossMatrices.difficultyTierByType,
      ),
      routeWeaknessRoseInsight(
        examReport.moduleRollup,
        examReport.conceptMatrix,
        examReport.rootCauseCandidates,
      ),
      routeSelfVsExamInsight(
        examReport.moduleRollup,
        examReport.adaptiveProfile.masteryRatingTier !== 'degraded',
      ),
      routePacingPulseInsight(examReport.pacing),
      routeHabitsCertaintyInsight(
        examReport.facts,
        examReport.confidenceCalibration,
        examReport.eliminationAudit,
        examReport.answerChangeAudit,
        examReport.scorePct,
        examReport.trueMasteryPct,
      ),
      routeActivityHeatmapInsight(
        analytics.heatmapDays,
        analytics.kpis.currentStreakDays,
        analytics.kpis.longestStreakDays,
      ),
      routeForecast30dInsight(analytics.forecast30d, analytics.peakDay),
      routeRetentionLineInsight(
        analytics.retentionWeekly,
        analytics.retrievabilityHistogram,
        analytics.kpis.retentionSource,
        analytics.kpis.retentionDisplayPct,
      ),
      routeStabilityHistogramInsight(analytics.stabilityHistogram, analytics.highLapseCards),
      routeModuleMasteryInsight(analytics.moduleMastery),
      routeExamTrendBloomInsight(analytics.examTrend, analytics.bloomStats),
      routeWeaknessQuadrantInsight(analytics.quadrantPoints),
    ];

    assert.equal(all13.length, 13);
    for (const insight of all13) {
      assertValidBilingualInsight(insight, `${sc.id}:${insight.chartId}`);
    }
    tierSignaturesByScenario.set(sc.id, all13.map((i) => `${i.chartId}=${i.tierId}`).join('|'));
  }

  // Ensure the 3 personas actually differentiate (not identical static copy)
  const uniqueSignatures = new Set(tierSignaturesByScenario.values());
  assert.ok(
    uniqueSignatures.size >= 2,
    `Expected distinct insight tier profiles across personas, got: ${[...tierSignaturesByScenario.entries()].map(([k, v]) => `${k}: ${v}`).join('\n')}`,
  );
  // Specifically verify touch_degraded degrades self_vs_exam cleanly
  assert.ok(
    tierSignaturesByScenario.get('touch_degraded')?.includes('self_vs_exam=degraded_no_rating'),
    'touch_degraded persona should route self_vs_exam to degraded_no_rating',
  );
});

// ---------------------------------------------------------------------------
// Suite C: Spoiler-Free Flashcard Catalog Excerpt & Sorting
// ---------------------------------------------------------------------------

test('V29-4: extractFlashcardFrontExcerpt strips answers from markdown & HTML clozes without spoilers', () => {
  const mdExcerpt = extractFlashcardFrontExcerpt({
    title: 'Causal Masking',
    frontMarkdown: 'Apply mask {{@red|before softmax::timing}} setting future entries to {{minus infinity}}.',
    frontHtml: '',
  });
  assert.equal(mdExcerpt.includes('before softmax'), false, 'must NOT leak markdown cloze answer');
  assert.equal(mdExcerpt.includes('minus infinity'), false, 'must NOT leak plain cloze answer');
  assert.ok(mdExcerpt.includes('[timing]'), 'should preserve cloze hint placeholder');
  assert.ok(mdExcerpt.includes('[ ___ ]'), 'should replace hintless cloze with blank placeholder');

  const htmlExcerpt = extractFlashcardFrontExcerpt({
    title: 'Attention Scaling',
    frontHtml:
      '<p>Divide dot product by <span class="sk-cloze" data-hint="factor">sqrt(d_k)</span> to stabilize <span class="sk-cloze">variance</span>.</p>',
  });
  assert.equal(htmlExcerpt.includes('sqrt(d_k)'), false, 'must NOT leak HTML cloze answer');
  assert.equal(htmlExcerpt.includes('variance'), false, 'must NOT leak hintless HTML cloze');
  assert.ok(htmlExcerpt.includes('[factor]'));
  assert.ok(htmlExcerpt.includes('[ ___ ]'));

  const longExcerpt = extractFlashcardFrontExcerpt(
    {
      title: 'Long',
      frontMarkdown: 'A'.repeat(300),
      frontHtml: '',
    },
    80,
  );
  assert.ok(longExcerpt.length <= 80);
  assert.ok(longExcerpt.endsWith('…'), 'long prompt should terminate with ellipsis');
});

test('V29-5: isPersonalFlashcard & sortCatalogFlashcards order cards deterministically', () => {
  const courseCard = {
    id: 'c:cloze:1',
    courseId: 'c',
    conceptId: 'k1',
    type: 'cloze' as const,
    title: 'System Card',
    frontHtml: '<p>Front</p>',
    backHtml: '<p>Back</p>',
    cardJson: JSON.stringify({ state: 0, due: new Date(0).toISOString(), lapses: 1 }),
    dueAt: new Date(0).toISOString(),
    reps: 2,
    lapses: 1,
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const personalCard = {
    ...courseCard,
    id: 'c:custom:1',
    sourceOrigin: 'custom_cloze' as const,
    title: 'Personal Card',
    cardJson: JSON.stringify({ state: 2, due: new Date(0).toISOString(), lapses: 4 }),
    reps: 8,
    lapses: 4,
    updatedAt: '2026-12-02T00:00:00Z',
  };

  assert.equal(isPersonalFlashcard(courseCard), false);
  assert.equal(isPersonalFlashcard(personalCard), true);

  const deps = {
    getImportanceScore: () => 60,
    getImportanceTier: () => 'B' as const,
    getConceptStatus: () => 'level_3' as const,
  };

  const sortedPersonal = sortCatalogFlashcards([courseCard, personalCard], 'personal_first', deps);
  assert.equal(sortedPersonal[0].id, 'c:custom:1');

  const sortedLapses = sortCatalogFlashcards([courseCard, personalCard], 'lapses_desc', deps);
  assert.equal(sortedLapses[0].id, 'c:custom:1');
});

// ---------------------------------------------------------------------------
// Suite D: Wave 1–4 Structural, Aesthetic & CI Guard Regressions
// ---------------------------------------------------------------------------

test('V29-6: Wave 1–4 structural fixes remain locked in source & auditUiConsistency catches negative traps', () => {
  const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

  // 1) UnderlineTabs & WorkflowStepper zero -bottom-px + overflow-y-hidden
  for (const rel of [
    'src/components/ui/underline-tabs.tsx',
    'src/components/ui/workflow-stepper.tsx',
  ]) {
    const code = read(rel);
    assert.equal(code.includes('-bottom-px'), false, `${rel} must not use -bottom-px`);
    assert.ok(code.includes('overflow-y-hidden'), `${rel} must enforce overflow-y-hidden`);
  }

  // 2) Dual-layer --sk-chart-* tokens & clean .sk-scroll-pane (no unconditional scrollbar-gutter: stable)
  const tokensCss = read('src/styles/tokens.css');
  for (const tok of [
    '--sk-chart-primary:',
    '--sk-chart-ok:',
    '--sk-chart-ok-ink:',
    '--sk-chart-warn:',
    '--sk-chart-warn-ink:',
    '--sk-chart-core:',
    '--sk-chart-core-ink:',
  ]) {
    assert.ok(tokensCss.includes(tok), `tokens.css missing ${tok}`);
  }
  const scrollPaneBlock = tokensCss.match(/\.sk-scroll-pane\s*\{[\s\S]*?\}/)?.[0] ?? '';
  assert.equal(
    scrollPaneBlock.includes('scrollbar-gutter: stable'),
    false,
    '.sk-scroll-pane must not reserve permanent 17px gutter',
  );

  // 3) State-aware cloze drag/dblclick selection guard
  const richHtml = read('src/components/study/RichHtml.tsx');
  assert.ok(richHtml.includes('e.detail >= 2'), 'RichHtml must guard double/triple-click selection');
  assert.ok(
    richHtml.includes('onPointerDown') && richHtml.includes('isCollapsed'),
    'RichHtml must guard drag & non-collapsed text selections on clozes',
  );

  // 4) CommandPalette zero redundant close button & AppShell UnifiedSelect + HoverMarqueeText
  const cmdk = read('src/components/shell/CommandPalette.tsx');
  assert.equal(cmdk.includes('cmdk-close-btn'), false, 'CommandPalette must not render redundant top-right close X');
  const appShell = read('src/components/shell/AppShell.tsx');
  assert.ok(appShell.includes('UnifiedSelect') && appShell.includes('HoverMarqueeText'));

  // 5) FlashcardSession zero duplicate "距开考 距开考" & DeckSettingsDialog 4-in-1 engine
  const flashSession = read('src/components/retention/FlashcardSession.tsx');
  assert.equal(
    flashSession.includes('距开考 ${remainingExamLabel}'),
    false,
    'FlashcardSession must not duplicate 距开考 prefix',
  );
  const deckSettings = read('src/components/retention/flashcards/DeckSettingsDialog.tsx');
  assert.ok(
    deckSettings.includes("tab === 'schedule'") &&
      deckSettings.includes("tab === 'automation'") &&
      deckSettings.includes('4 选 1'),
    'DeckSettingsDialog must unify into 2 orthogonal tabs + 4-in-1 spacing engine',
  );

  // 6) auditUiConsistencyFromEntries catches all 4 new v4.8.2 CI guard negative traps
  const badAudit = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/demo/BadRawSelect.tsx',
        content: 'export function Bad() { return <select><option>a</option></select>; }',
      },
      {
        relPath: 'src/components/demo/BadEmoji.tsx',
        content: 'export function BadEmoji() { return <span>🔥 Hot</span>; }',
      },
      {
        relPath: 'src/components/ui/underline-tabs.tsx',
        content:
          'export function BadTab() { return <div className="overflow-x-auto"><span className="-bottom-px" /></div>; }',
      },
      {
        relPath: 'src/components/demo/BadSlider.tsx',
        content:
          'export function BadSlider() { return <div className="inline-flex rounded-lg bg-surface p-0.5"><button>A</button></div>; }',
      },
    ],
    { checkRequiredFiles: false },
  );

  assert.equal(badAudit.status, 'fail');
  assert.ok(
    badAudit.violations.some((v) => v.includes('raw native <select>')),
    'CI guard must block raw <select>',
  );
  assert.ok(
    badAudit.violations.some((v) => v.includes('pictographic emoji')),
    'CI guard must block pictographic emoji UI icons',
  );
  assert.ok(
    badAudit.violations.some((v) => v.includes('-bottom-px')),
    'CI guard must block -bottom-px in UnderlineTabs',
  );
  assert.ok(
    badAudit.violations.some((v) => v.includes('slider')),
    'CI guard must block bg-surface p-0.5 wild sliders',
  );
});
