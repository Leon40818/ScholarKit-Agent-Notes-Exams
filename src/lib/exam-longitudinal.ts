import type {
  AssessmentType,
  CompiledCourse,
  CompiledQuestion,
  DifficultyBand,
  MasteryStatus,
} from '@schema/index';
import type {
  ConceptProgressRecord,
  ExamAttemptRecord,
  StoredFsrsCard,
} from '@/engine/db';
import {
  computeExamDiagnostics,
  computeObjectiveVsSubjectiveMatrix,
  extractQuestionFacts,
  isSubjectiveResponseGraded,
  resolveAttemptQuestions,
  type ObjSubQuadrantKey,
} from '@/lib/exam-diagnostics';
import {
  ASSESSMENT_TYPE_META,
  DIFFICULTY_BAND_META,
  DIFFICULTY_BAND_ORDER,
  SUBJECTIVE_ASSESSMENT_LIST,
} from '@/lib/exam-taxonomy';
import { estimateCardRetrievability } from '@/lib/learning-analytics';
import { masteryToScore, normalizeMasteryStatus } from '@/lib/mastery';
import { isObjectiveType } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Shared Pure Helpers (Deterministic, Additive, NaN-Safe)
// ---------------------------------------------------------------------------

export type LongitudinalTone = 'ok' | 'warn' | 'core' | 'primary' | 'neutral';

export interface LongitudinalPlainInsight {
  tone: LongitudinalTone;
  headlineZh: string;
  headlineEn: string;
  detailZh: string;
  detailEn: string;
  tipZh: string;
  tipEn: string;
}

function safePercent(num: number, den: number): number {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((num / den) * 100)));
}

function safeAvg(sum: number, count: number): number {
  if (!Number.isFinite(sum) || !Number.isFinite(count) || count <= 0) return 0;
  return Math.max(0, Math.round(sum / count));
}

function parseAttemptTimeMs(att: ExamAttemptRecord): number {
  const raw = att.finishedAt ?? att.startedAt;
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? ts : 0;
}

function formatMonthDay(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(5, 10) || '—';
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}-${day}`;
}

function snippetStem(q: CompiledQuestion, maxLen = 54): string {
  const clean = (q.stemPlain || q.id).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

function parseCardStabilityDays(cardJson: string): number | null {
  try {
    const parsed = JSON.parse(cardJson) as { stability?: unknown; reps?: unknown };
    const reps = typeof parsed.reps === 'number' && Number.isFinite(parsed.reps) ? parsed.reps : 0;
    const stability =
      typeof parsed.stability === 'number' && Number.isFinite(parsed.stability) && parsed.stability > 0
        ? parsed.stability
        : null;
    return reps > 0 ? stability : null;
  } catch {
    return null;
  }
}

const SUBJECTIVE_ASSESSMENT_SET = new Set<string>(SUBJECTIVE_ASSESSMENT_LIST);

function hasSubjectiveRubric(q: CompiledQuestion): boolean {
  if (q.type === 'short_answer') return true;
  if (q.type === 'code_trace') return Boolean(q.rubric && q.rubric.length > 0);
  if (q.type === 'fill_blank') {
    return Boolean(
      (q.assessmentType && SUBJECTIVE_ASSESSMENT_SET.has(q.assessmentType)) ||
        (q.rubric && q.rubric.length > 0),
    );
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. Same-Paper Multi-Attempt Longitudinal Series + Transition Funnel
// ---------------------------------------------------------------------------

export type QuestionTransitionBucket =
  | 'newlyMastered'
  | 'steadyMastered'
  | 'persistentMissed'
  | 'regressed';

export interface QuestionTransitionItem {
  questionId: string;
  examId: string;
  questionNumber: number; // 1-based display index in latest attempt
  stemPreview: string;
  fromEarnedMarks: number;
  toEarnedMarks: number;
  totalMarks: number;
  fromActiveSec: number;
  toActiveSec: number;
  latestAttemptId: string;
}

export interface QuestionTransitionFunnel {
  fromAttemptId: string;
  toAttemptId: string;
  fromLabel: string;
  toLabel: string;
  sharedQuestionCount: number;
  newlyMastered: QuestionTransitionItem[];
  steadyMastered: QuestionTransitionItem[];
  persistentMissed: QuestionTransitionItem[];
  regressed: QuestionTransitionItem[];
}

export interface SamePaperAttemptPoint {
  attemptId: string;
  attemptNumber: number; // 1-based chronological order
  dateIso: string;
  dateLabel: string;
  scorePct: number;
  trueMasteryPct: number;
  engagedRatePct: number;
  avgActiveSec: number;
  overBudgetCount: number;
  timeSinkCount: number;
  questionCount: number;
  earnedMarks: number;
  totalMarks: number;
}

export interface SamePaperLongitudinalPaper {
  examId: string;
  title: string;
  attemptCount: number;
  points: SamePaperAttemptPoint[];
  scoreDeltaFirstToLatest: number;
  trueMasteryDeltaFirstToLatest: number;
  avgSecDeltaFirstToLatest: number;
  overBudgetDeltaFirstToLatest: number;
  firstToLatestFunnel: QuestionTransitionFunnel;
  previousToLatestFunnel: QuestionTransitionFunnel;
  insight: LongitudinalPlainInsight;
}

export interface SamePaperLongitudinalResult {
  papers: SamePaperLongitudinalPaper[];
  totalCourseAttempts: number;
  distinctExamCount: number;
}

function isFactGradedForLongitudinal(
  fact: ReturnType<typeof computeExamDiagnostics>['facts'][number],
  attempt: ExamAttemptRecord,
): boolean {
  if (fact.isObjective) return true;
  const resp = attempt.responses?.[fact.questionId] ?? fact.response;
  if (fact.question.type === 'composite' && fact.question.parts && fact.question.parts.length > 0) {
    const rubricParts = fact.question.parts.filter((p) => p.kind !== 'fill_blank' && p.rubric && p.rubric.length > 0);
    if (rubricParts.length === 0) return true;
    const hasAutoPart = fact.question.parts.some((p) => p.kind === 'fill_blank');
    const anyRubricGraded = rubricParts.some((p) => isSubjectiveResponseGraded(resp, p.id));
    return hasAutoPart || anyRubricGraded;
  }
  if (hasSubjectiveRubric(fact.question)) {
    return isSubjectiveResponseGraded(resp);
  }
  return true;
}

function buildTransitionFunnel(
  fromAttempt: ExamAttemptRecord,
  toAttempt: ExamAttemptRecord,
  fromFacts: ReturnType<typeof computeExamDiagnostics>['facts'],
  toFacts: ReturnType<typeof computeExamDiagnostics>['facts'],
  fromLabel: string,
  toLabel: string,
): QuestionTransitionFunnel {
  const fromMap = new Map(fromFacts.map((f) => [f.questionId, f]));
  const newlyMastered: QuestionTransitionItem[] = [];
  const steadyMastered: QuestionTransitionItem[] = [];
  const persistentMissed: QuestionTransitionItem[] = [];
  const regressed: QuestionTransitionItem[] = [];

  let shared = 0;
  for (const fTo of toFacts) {
    const fFrom = fromMap.get(fTo.questionId);
    if (!fFrom) continue;
    // Skip ungraded subjective items on either attempt to prevent false persistent-miss / regression
    if (
      !isFactGradedForLongitudinal(fFrom, fromAttempt) ||
      !isFactGradedForLongitudinal(fTo, toAttempt)
    ) {
      continue;
    }
    shared++;
    const item: QuestionTransitionItem = {
      questionId: fTo.questionId,
      examId: fTo.question.examId || toAttempt.examId,
      questionNumber: fTo.index + 1,
      stemPreview: snippetStem(fTo.question),
      fromEarnedMarks: fFrom.earnedMarks,
      toEarnedMarks: fTo.earnedMarks,
      totalMarks: fTo.totalMarks,
      fromActiveSec: fFrom.activeTimeSec,
      toActiveSec: fTo.activeTimeSec,
      latestAttemptId: toAttempt.id,
    };
    if (!fFrom.isCorrect && fTo.isCorrect) newlyMastered.push(item);
    else if (fFrom.isCorrect && fTo.isCorrect) steadyMastered.push(item);
    else if (!fFrom.isCorrect && !fTo.isCorrect) persistentMissed.push(item);
    else regressed.push(item);
  }

  return {
    fromAttemptId: fromAttempt.id,
    toAttemptId: toAttempt.id,
    fromLabel,
    toLabel,
    sharedQuestionCount: shared,
    newlyMastered,
    steadyMastered,
    persistentMissed,
    regressed,
  };
}

function buildSamePaperInsight(
  title: string,
  points: readonly SamePaperAttemptPoint[],
  funnel: QuestionTransitionFunnel,
): LongitudinalPlainInsight {
  const first = points[0];
  const latest = points[points.length - 1];
  const scoreDelta = latest.scorePct - first.scorePct;
  const secDelta = latest.avgActiveSec - first.avgActiveSec;
  const overDelta = latest.overBudgetCount - first.overBudgetCount;

  if (funnel.regressed.length > 0 && (scoreDelta <= 0 || funnel.regressed.length >= 2)) {
    return {
      tone: 'core',
      headlineZh: `存在 ${funnel.regressed.length} 道「曾做对却又做错」的波动复发题`,
      headlineEn: `${funnel.regressed.length} previously right item(s) regressed`,
      detailZh: `《${title}》共刷 ${points.length} 次，得分率从 ${first.scorePct}% 变为 ${latest.scorePct}%（${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}%），其中 ${funnel.regressed.length} 题回潮、${funnel.persistentMissed.length} 题连续失分。`,
      detailEn: `Across ${points.length} attempts on "${title}", score moved from ${first.scorePct}% to ${latest.scorePct}% (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}%), with ${funnel.regressed.length} regressed and ${funnel.persistentMissed.length} persistent miss(es).`,
      tipZh: '优先点击下方「波动复发」题号，核对之前是不是靠模糊印象蒙对或审题跳步。',
      tipEn: 'Inspect the "Regressed" items below first to catch shaky memory or rushed reading.',
    };
  }

  if (funnel.persistentMissed.length > 0) {
    return {
      tone: 'warn',
      headlineZh: `已新攻克 ${funnel.newlyMastered.length} 题，但仍有 ${funnel.persistentMissed.length} 题反复卡壳`,
      headlineEn: `Mastered ${funnel.newlyMastered.length} new item(s), ${funnel.persistentMissed.length} still recurring`,
      detailZh: `《${title}》得分率 ${first.scorePct}% → ${latest.scorePct}%（${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}%），均题专注用时 ${first.avgActiveSec}s → ${latest.avgActiveSec}s${overDelta < 0 ? `，超时题减少 ${Math.abs(overDelta)} 道` : ''}。`,
      detailEn: `"${title}" moved from ${first.scorePct}% to ${latest.scorePct}% (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}%), avg focus ${first.avgActiveSec}s -> ${latest.avgActiveSec}s.`,
      tipZh: '直接点击「顽固连错」题号打开原题复盘，重点对照错因与关联知识点卡，避免同一处再丢分。',
      tipEn: 'Click the "Persistent Miss" items below to review the underlying concept and break the loop.',
    };
  }

  if (scoreDelta > 0) {
    return {
      tone: 'ok',
      headlineZh: `复刷稳步提分 +${scoreDelta}%，且无顽固连错题`,
      headlineEn: `Steady +${scoreDelta}% gain with zero persistent misses`,
      detailZh: `《${title}》${points.length} 次作答从 ${first.scorePct}% 升至 ${latest.scorePct}%（真实掌握率 ${latest.trueMasteryPct}%），新攻克 ${funnel.newlyMastered.length} 题，均题用时 ${secDelta <= 0 ? `缩短 ${Math.abs(secDelta)}s` : `增加 ${secDelta}s`}。`,
      detailEn: `Over ${points.length} attempts, "${title}" rose from ${first.scorePct}% to ${latest.scorePct}% (${latest.trueMasteryPct}% solid mastery), conquering ${funnel.newlyMastered.length} new item(s).`,
      tipZh: '这张卷的核心考点已基本打通，可以转向其他薄弱试卷或间隔数天再抽检。',
      tipEn: 'Core gaps on this paper are closed; shift focus to weaker papers or space out a later check.',
    };
  }

  return {
    tone: 'primary',
    headlineZh: `多次作答保持在 ${latest.scorePct}% 水平（稳固 ${funnel.steadyMastered.length} 题）`,
    headlineEn: `Consistent at ${latest.scorePct}% across ${points.length} attempts`,
    detailZh: `《${title}》均题专注用时 ${first.avgActiveSec}s → ${latest.avgActiveSec}s，超时题 ${first.overBudgetCount} → ${latest.overBudgetCount} 道，保持了 ${funnel.steadyMastered.length} 题稳定得分。`,
    detailEn: `Avg focus time moved ${first.avgActiveSec}s -> ${latest.avgActiveSec}s with ${funnel.steadyMastered.length} steady correct items.`,
    tipZh: '若想继续突破分数瓶颈，可重点核查真实掌握率与得分率的差值，消灭低把握蒙对题。',
    tipEn: 'To break the plateau, review low-confidence guesses where solid mastery trails raw score.',
  };
}

/**
 * Groups repeated attempts by `examId` (>= 2 attempts), computing score/mastery/pacing
 * trajectories and clickable question-level transition funnels (first->latest & prev->latest).
 */
export function buildSamePaperLongitudinalSeries(input: {
  attempts: readonly ExamAttemptRecord[];
  course: CompiledCourse;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  fsrsCards: readonly StoredFsrsCard[];
}): SamePaperLongitudinalResult {
  const { attempts, course, getConceptStatus, fsrsCards } = input;
  const courseAttempts = attempts
    .filter((a) => a.courseId === course.meta.id && a.totalMarks > 0)
    .sort((a, b) => parseAttemptTimeMs(a) - parseAttemptTimeMs(b));

  const fsrsList = [...fsrsCards];
  const groups = new Map<string, ExamAttemptRecord[]>();
  for (const att of courseAttempts) {
    if (att.isCustomDrill) continue;
    const key = att.examId;
    if (!key) continue;
    const arr = groups.get(key) ?? [];
    arr.push(att);
    groups.set(key, arr);
  }

  const papers: SamePaperLongitudinalPaper[] = [];

  for (const [examId, group] of groups.entries()) {
    if (group.length < 2) continue;
    const examMeta = course.exams.find((e) => e.id === examId);
    const paperTitle =
      examMeta?.title || group[group.length - 1].title || examId;

    const evaluated = group.map((att, idx) => {
      const qs = resolveAttemptQuestions(att, course);
      const report = computeExamDiagnostics({
        examId: att.examId,
        currentAttemptId: att.id,
        title: att.title || paperTitle,
        course,
        questions: qs,
        responses: att.responses ?? {},
        elapsedSec: Math.max(0, att.elapsedSec || 0),
        passingPercent: att.passingPercent ?? examMeta?.passingPercent ?? 60,
        getConceptStatus,
        fsrsCards: fsrsList,
      });
      const overBudgetCount = report.pacing.points.filter((p) => p.isOverBudget).length;
      const timeSinkCount = report.pacing.timeSinks.length;
      const dateIso = att.finishedAt ?? att.startedAt;
      const point: SamePaperAttemptPoint = {
        attemptId: att.id,
        attemptNumber: idx + 1,
        dateIso,
        dateLabel: formatMonthDay(dateIso),
        scorePct: report.scorePct,
        trueMasteryPct: report.trueMasteryPct,
        engagedRatePct: report.engagedRatePct,
        avgActiveSec: report.avgActiveSecPerQuestion,
        overBudgetCount,
        timeSinkCount,
        questionCount: report.questionCount,
        earnedMarks: report.earnedMarks,
        totalMarks: report.totalMarks,
      };
      return { att, report, point };
    });

    const points = evaluated.map((e) => e.point);
    const first = evaluated[0];
    const prev = evaluated[evaluated.length - 2];
    const latest = evaluated[evaluated.length - 1];

    const firstToLatestFunnel = buildTransitionFunnel(
      first.att,
      latest.att,
      first.report.facts,
      latest.report.facts,
      `#${first.point.attemptNumber} (${first.point.dateLabel})`,
      `#${latest.point.attemptNumber} (${latest.point.dateLabel})`,
    );
    const previousToLatestFunnel = buildTransitionFunnel(
      prev.att,
      latest.att,
      prev.report.facts,
      latest.report.facts,
      `#${prev.point.attemptNumber} (${prev.point.dateLabel})`,
      `#${latest.point.attemptNumber} (${latest.point.dateLabel})`,
    );

    papers.push({
      examId,
      title: paperTitle,
      attemptCount: points.length,
      points,
      scoreDeltaFirstToLatest: latest.point.scorePct - first.point.scorePct,
      trueMasteryDeltaFirstToLatest: latest.point.trueMasteryPct - first.point.trueMasteryPct,
      avgSecDeltaFirstToLatest: latest.point.avgActiveSec - first.point.avgActiveSec,
      overBudgetDeltaFirstToLatest: latest.point.overBudgetCount - first.point.overBudgetCount,
      firstToLatestFunnel,
      previousToLatestFunnel,
      insight: buildSamePaperInsight(paperTitle, points, firstToLatestFunnel),
    });
  }

  // Sort most recently attempted repeated paper first
  papers.sort((a, b) => {
    const aLast = Date.parse(a.points[a.points.length - 1]?.dateIso ?? '') || 0;
    const bLast = Date.parse(b.points[b.points.length - 1]?.dateIso ?? '') || 0;
    return bLast - aLast || b.attemptCount - a.attemptCount;
  });

  const distinctExamIds = new Set(courseAttempts.map((a) => a.examId));

  return {
    papers,
    totalCourseAttempts: courseAttempts.length,
    distinctExamCount: distinctExamIds.size,
  };
}

// ---------------------------------------------------------------------------
// 2. Cross-Exam Assessment Type & Difficulty Band Drift Engine
// ---------------------------------------------------------------------------

export type DriftTrendDirection = 'improving' | 'declining' | 'steady' | 'single';

export interface DriftAttemptSlicePoint {
  attemptId: string;
  examId: string;
  examTitle: string;
  dateLabel: string;
  accuracyPct: number;
  avgActiveSec: number;
  questionCount: number;
  earnedMarks: number;
  totalMarks: number;
}

export interface DriftMissedQuestionRef {
  questionId: string;
  examId: string;
  attemptId: string;
  examTitle: string;
  questionNumber: number;
  stemPreview: string;
  earnedMarks: number;
  totalMarks: number;
  activeSec: number;
}

export interface CrossExamTypeDriftRow {
  type: AssessmentType;
  category: 'objective' | 'subjective';
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  strategyTipZh: string;
  strategyTipEn: string;
  overallAccuracyPct: number;
  earlyAccuracyPct: number;
  recentAccuracyPct: number;
  accuracyDeltaPct: number | null;
  overallAvgSec: number;
  earlyAvgSec: number;
  recentAvgSec: number;
  secDelta: number | null;
  trend: DriftTrendDirection;
  attemptSpanCount: number;
  totalQuestions: number;
  earnedMarks: number;
  totalMarks: number;
  points: DriftAttemptSlicePoint[];
  recentMissedQuestions: DriftMissedQuestionRef[];
}

export interface CrossExamDifficultyDriftRow {
  band: DifficultyBand;
  rangeLabel: string;
  labelZh: string;
  labelEn: string;
  overallAccuracyPct: number;
  earlyAccuracyPct: number;
  recentAccuracyPct: number;
  accuracyDeltaPct: number | null;
  overallAvgSec: number;
  earlyAvgSec: number;
  recentAvgSec: number;
  secDelta: number | null;
  trend: DriftTrendDirection;
  attemptSpanCount: number;
  questionCount: number;
  earnedMarks: number;
  totalMarks: number;
}

export interface CrossExamTypeDriftResult {
  attemptCount: number;
  assessmentTypes: CrossExamTypeDriftRow[];
  difficultyBands: CrossExamDifficultyDriftRow[];
  fastestImprovingType: CrossExamTypeDriftRow | null;
  persistentWeakType: CrossExamTypeDriftRow | null;
  insight: LongitudinalPlainInsight;
}

function classifyDriftTrend(
  attemptSpanCount: number,
  deltaPct: number | null,
): DriftTrendDirection {
  if (attemptSpanCount < 2 || deltaPct === null) return 'single';
  if (deltaPct >= 5) return 'improving';
  if (deltaPct <= -5) return 'declining';
  return 'steady';
}

interface RawSliceAccum {
  attemptId: string;
  examId: string;
  examTitle: string;
  dateLabel: string;
  earnedMarks: number;
  totalMarks: number;
  totalActiveSec: number;
  questionCount: number;
}

function summarizeHalfSplit(slices: readonly RawSliceAccum[]): {
  overallAccuracyPct: number;
  earlyAccuracyPct: number;
  recentAccuracyPct: number;
  accuracyDeltaPct: number | null;
  overallAvgSec: number;
  earlyAvgSec: number;
  recentAvgSec: number;
  secDelta: number | null;
  earnedMarks: number;
  totalMarks: number;
  totalQuestions: number;
  points: DriftAttemptSlicePoint[];
} {
  let allEarned = 0;
  let allTotal = 0;
  let allSec = 0;
  let allQs = 0;

  const points: DriftAttemptSlicePoint[] = slices.map((s) => {
    allEarned += s.earnedMarks;
    allTotal += s.totalMarks;
    allSec += s.totalActiveSec;
    allQs += s.questionCount;
    return {
      attemptId: s.attemptId,
      examId: s.examId,
      examTitle: s.examTitle,
      dateLabel: s.dateLabel,
      accuracyPct: safePercent(s.earnedMarks, s.totalMarks),
      avgActiveSec: safeAvg(s.totalActiveSec, s.questionCount),
      questionCount: s.questionCount,
      earnedMarks: Number(s.earnedMarks.toFixed(2)),
      totalMarks: Number(s.totalMarks.toFixed(2)),
    };
  });

  const overallAccuracyPct = safePercent(allEarned, allTotal);
  const overallAvgSec = safeAvg(allSec, allQs);

  if (slices.length < 2) {
    return {
      overallAccuracyPct,
      earlyAccuracyPct: overallAccuracyPct,
      recentAccuracyPct: overallAccuracyPct,
      accuracyDeltaPct: null,
      overallAvgSec,
      earlyAvgSec: overallAvgSec,
      recentAvgSec: overallAvgSec,
      secDelta: null,
      earnedMarks: Number(allEarned.toFixed(2)),
      totalMarks: Number(allTotal.toFixed(2)),
      totalQuestions: allQs,
      points,
    };
  }

  const split = Math.floor(slices.length / 2);
  const early = slices.slice(0, split);
  const recent = slices.slice(split);

  const eEarned = early.reduce((sum, s) => sum + s.earnedMarks, 0);
  const eTotal = early.reduce((sum, s) => sum + s.totalMarks, 0);
  const eSec = early.reduce((sum, s) => sum + s.totalActiveSec, 0);
  const eQs = early.reduce((sum, s) => sum + s.questionCount, 0);

  const rEarned = recent.reduce((sum, s) => sum + s.earnedMarks, 0);
  const rTotal = recent.reduce((sum, s) => sum + s.totalMarks, 0);
  const rSec = recent.reduce((sum, s) => sum + s.totalActiveSec, 0);
  const rQs = recent.reduce((sum, s) => sum + s.questionCount, 0);

  const earlyAccuracyPct = safePercent(eEarned, eTotal);
  const recentAccuracyPct = safePercent(rEarned, rTotal);
  const earlyAvgSec = safeAvg(eSec, eQs);
  const recentAvgSec = safeAvg(rSec, rQs);

  return {
    overallAccuracyPct,
    earlyAccuracyPct,
    recentAccuracyPct,
    accuracyDeltaPct: recentAccuracyPct - earlyAccuracyPct,
    overallAvgSec,
    earlyAvgSec,
    recentAvgSec,
    secDelta: recentAvgSec - earlyAvgSec,
    earnedMarks: Number(allEarned.toFixed(2)),
    totalMarks: Number(allTotal.toFixed(2)),
    totalQuestions: allQs,
    points,
  };
}

/**
 * Tracks additive accuracy % and average focus-time drift (early vs recent attempts)
 * across assessment types and 5 difficulty bands across all course attempts.
 */
export function buildCrossExamTypeDrift(input: {
  attempts: readonly ExamAttemptRecord[];
  course: CompiledCourse;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  fsrsCards?: readonly StoredFsrsCard[];
}): CrossExamTypeDriftResult {
  const { attempts, course, getConceptStatus } = input;
  const sortedAsc = attempts
    .filter((a) => a.courseId === course.meta.id && a.totalMarks > 0)
    .sort((a, b) => parseAttemptTimeMs(a) - parseAttemptTimeMs(b));

  const typeSlicesMap = new Map<AssessmentType, RawSliceAccum[]>();
  const typeMissedMap = new Map<AssessmentType, DriftMissedQuestionRef[]>();
  const bandSlicesMap = new Map<DifficultyBand, RawSliceAccum[]>();

  for (const att of sortedAsc) {
    const qs = resolveAttemptQuestions(att, course);
    if (qs.length === 0) continue;
    const examMeta = course.exams.find((e) => e.id === att.examId);
    const examTitle = att.title || examMeta?.title || att.examId;
    const dateLabel = formatMonthDay(att.finishedAt ?? att.startedAt);

    const { facts } = extractQuestionFacts({
      attemptId: att.id,
      examId: att.examId,
      course,
      questions: qs,
      responses: att.responses ?? {},
      getConceptStatus,
    });

    // Additive per-attempt aggregation by assessmentType
    const perType = new Map<AssessmentType, RawSliceAccum>();
    const perBand = new Map<DifficultyBand, RawSliceAccum>();

    for (const f of facts) {
      // Guard ungraded subjective items from distorting cross-exam accuracy
      if (!f.isObjective && hasSubjectiveRubric(f.question) && !isSubjectiveResponseGraded(f.response)) {
        continue;
      }

      for (const sl of f.assessmentTypeSlices) {
        if (sl.totalMarks <= 0) continue;
        let acc = perType.get(sl.type);
        if (!acc) {
          acc = {
            attemptId: att.id,
            examId: att.examId,
            examTitle,
            dateLabel,
            earnedMarks: 0,
            totalMarks: 0,
            totalActiveSec: 0,
            questionCount: 0,
          };
          perType.set(sl.type, acc);
        }
        acc.earnedMarks += sl.earnedMarks;
        acc.totalMarks += sl.totalMarks;
        acc.totalActiveSec += sl.activeTimeSec;
        acc.questionCount += 1;

        if (sl.missed) {
          const list = typeMissedMap.get(sl.type) ?? [];
          list.push({
            questionId: f.questionId,
            examId: f.question.examId || att.examId,
            attemptId: att.id,
            examTitle,
            questionNumber: f.index + 1,
            stemPreview: snippetStem(f.question),
            earnedMarks: f.earnedMarks,
            totalMarks: f.totalMarks,
            activeSec: f.activeTimeSec,
          });
          typeMissedMap.set(sl.type, list);
        }
      }

      if (f.totalMarks > 0) {
        let bAcc = perBand.get(f.difficultyBand);
        if (!bAcc) {
          bAcc = {
            attemptId: att.id,
            examId: att.examId,
            examTitle,
            dateLabel,
            earnedMarks: 0,
            totalMarks: 0,
            totalActiveSec: 0,
            questionCount: 0,
          };
          perBand.set(f.difficultyBand, bAcc);
        }
        bAcc.earnedMarks += f.earnedMarks;
        bAcc.totalMarks += f.totalMarks;
        bAcc.totalActiveSec += f.activeTimeSec;
        bAcc.questionCount += 1;
      }
    }

    for (const [t, slice] of perType.entries()) {
      const arr = typeSlicesMap.get(t) ?? [];
      arr.push(slice);
      typeSlicesMap.set(t, arr);
    }
    for (const [b, slice] of perBand.entries()) {
      const arr = bandSlicesMap.get(b) ?? [];
      arr.push(slice);
      bandSlicesMap.set(b, arr);
    }
  }

  const assessmentTypes: CrossExamTypeDriftRow[] = [];
  for (const [type, slices] of typeSlicesMap.entries()) {
    const meta = ASSESSMENT_TYPE_META[type];
    const summary = summarizeHalfSplit(slices);
    // Keep up to 6 most recent deduplicated missed questions for drilldown
    const rawMissed = typeMissedMap.get(type) ?? [];
    const seenQ = new Set<string>();
    const recentMissedQuestions: DriftMissedQuestionRef[] = [];
    for (let i = rawMissed.length - 1; i >= 0 && recentMissedQuestions.length < 6; i--) {
      const key = `${rawMissed[i].examId}::${rawMissed[i].questionId}`;
      if (seenQ.has(key)) continue;
      seenQ.add(key);
      recentMissedQuestions.push(rawMissed[i]);
    }

    assessmentTypes.push({
      type,
      category: meta.category,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      shortZh: meta.shortZh,
      shortEn: meta.shortEn,
      strategyTipZh: meta.strategyTipZh,
      strategyTipEn: meta.strategyTipEn,
      overallAccuracyPct: summary.overallAccuracyPct,
      earlyAccuracyPct: summary.earlyAccuracyPct,
      recentAccuracyPct: summary.recentAccuracyPct,
      accuracyDeltaPct: summary.accuracyDeltaPct,
      overallAvgSec: summary.overallAvgSec,
      earlyAvgSec: summary.earlyAvgSec,
      recentAvgSec: summary.recentAvgSec,
      secDelta: summary.secDelta,
      trend: classifyDriftTrend(slices.length, summary.accuracyDeltaPct),
      attemptSpanCount: slices.length,
      totalQuestions: summary.totalQuestions,
      earnedMarks: summary.earnedMarks,
      totalMarks: summary.totalMarks,
      points: summary.points,
      recentMissedQuestions,
    });
  }

  // Sort weakest recent/overall accuracy first, then highest totalMarks weight
  assessmentTypes.sort(
    (a, b) =>
      a.recentAccuracyPct - b.recentAccuracyPct ||
      a.overallAccuracyPct - b.overallAccuracyPct ||
      b.totalMarks - a.totalMarks,
  );

  const difficultyBands: CrossExamDifficultyDriftRow[] = DIFFICULTY_BAND_ORDER.map((band) => {
    const meta = DIFFICULTY_BAND_META[band];
    const slices = bandSlicesMap.get(band) ?? [];
    const summary = summarizeHalfSplit(slices);
    return {
      band,
      rangeLabel: meta.rangeLabel,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      overallAccuracyPct: summary.overallAccuracyPct,
      earlyAccuracyPct: summary.earlyAccuracyPct,
      recentAccuracyPct: summary.recentAccuracyPct,
      accuracyDeltaPct: summary.accuracyDeltaPct,
      overallAvgSec: summary.overallAvgSec,
      earlyAvgSec: summary.earlyAvgSec,
      recentAvgSec: summary.recentAvgSec,
      secDelta: summary.secDelta,
      trend: classifyDriftTrend(slices.length, summary.accuracyDeltaPct),
      attemptSpanCount: slices.length,
      questionCount: summary.totalQuestions,
      earnedMarks: summary.earnedMarks,
      totalMarks: summary.totalMarks,
    };
  }).filter((b) => b.questionCount > 0);

  const fastestImprovingType =
    [...assessmentTypes]
      .filter((t) => t.accuracyDeltaPct !== null && t.accuracyDeltaPct >= 5)
      .sort(
        (a, b) =>
          (b.accuracyDeltaPct ?? 0) - (a.accuracyDeltaPct ?? 0) ||
          b.totalQuestions - a.totalQuestions,
      )[0] ?? null;

  const persistentWeakType =
    [...assessmentTypes]
      .filter(
        (t) =>
          t.recentAccuracyPct < 70 &&
          (t.attemptSpanCount >= 2 || t.totalQuestions >= 2),
      )
      .sort(
        (a, b) =>
          a.recentAccuracyPct - b.recentAccuracyPct ||
          (b.totalMarks - b.earnedMarks) - (a.totalMarks - a.earnedMarks),
      )[0] ??
    [...assessmentTypes]
      .filter((t) => t.overallAccuracyPct < 70)
      .sort((a, b) => a.overallAccuracyPct - b.overallAccuracyPct)[0] ??
    null;

  const insight: LongitudinalPlainInsight = (() => {
    if (sortedAsc.length === 0 || (assessmentTypes.length === 0 && difficultyBands.length === 0)) {
      return {
        tone: 'neutral',
        headlineZh: '完成更多测验后自动解锁跨卷题型演变',
        headlineEn: 'Complete exams to unlock cross-paper type trends',
        detailZh: '系统会自动对比你在不同试卷中各类题型与 5 档难度的正确率及用时变化。',
        detailEn: 'Accuracy and focus-time drift across question types and difficulty bands will appear here.',
        tipZh: '先完成 1–2 场模拟测验即可看到首批题型画像。',
        tipEn: 'Finish 1–2 mock exams to establish your baseline across question types.',
      };
    }

    // Courses without explicit per-question assessmentType still have 5-band difficulty drift
    if (assessmentTypes.length === 0 && difficultyBands.length > 0) {
      const weakestBand = [...difficultyBands].sort(
        (a, b) => a.recentAccuracyPct - b.recentAccuracyPct || b.totalMarks - a.totalMarks,
      )[0];
      const improvingBand = [...difficultyBands]
        .filter((b) => b.accuracyDeltaPct !== null && b.accuracyDeltaPct >= 5)
        .sort((a, b) => (b.accuracyDeltaPct ?? 0) - (a.accuracyDeltaPct ?? 0))[0];

      if (weakestBand && weakestBand.recentAccuracyPct < 70) {
        return {
          tone: 'warn',
          headlineZh: `跨 ${sortedAsc.length} 场已生成 ${difficultyBands.length} 档难度迁移，「${weakestBand.labelZh} (${weakestBand.rangeLabel})」当前偏弱 (${weakestBand.recentAccuracyPct}%)`,
          headlineEn: `${difficultyBands.length} difficulty bands tracked across ${sortedAsc.length} exam(s); "${weakestBand.labelEn} (${weakestBand.rangeLabel})" trails at ${weakestBand.recentAccuracyPct}%`,
          detailZh: `本课程试题暂未标注细分考察题型，已自动汇总各难度带得分率与用时变化${improvingBand ? `；其中「${improvingBand.labelZh}」提分 +${improvingBand.accuracyDeltaPct}%` : ''}。`,
          detailEn: `Questions in this course lack explicit type tags, so cross-exam evolution is tracked by difficulty band${improvingBand ? ` ("${improvingBand.labelEn}" gained +${improvingBand.accuracyDeltaPct}%)` : ''}.`,
          tipZh: `先巩固「${weakestBand.labelZh}」难度带的核心基础与错题，再逐阶向高难度冲刺。`,
          tipEn: `Stabilize "${weakestBand.labelEn}" band concepts first before pushing into harder tiers.`,
        };
      }

      return {
        tone: 'primary',
        headlineZh: `跨 ${sortedAsc.length} 场已追踪 ${difficultyBands.length} 个难度带演变`,
        headlineEn: `Tracking ${difficultyBands.length} difficulty band(s) across ${sortedAsc.length} attempt(s)`,
        detailZh: `当前各难度带近期得分率整体平稳${improvingBand ? `，「${improvingBand.labelZh}」提分 +${improvingBand.accuracyDeltaPct}%` : ''}；由于试题未标注细分题型，题型清单暂不展开。`,
        detailEn: `Difficulty band scores remain steady${improvingBand ? ` with "${improvingBand.labelEn}" up +${improvingBand.accuracyDeltaPct}%` : ''}; fine-grained type rows are omitted where tags are absent.`,
        tipZh: '关注下方各难度带用时变化，在保持准确度的同时稳步缩短中低难度题耗时。',
        tipEn: 'Watch per-band focus times below to speed up routine tiers while keeping accuracy high.',
      };
    }

    if (persistentWeakType && fastestImprovingType && persistentWeakType.type !== fastestImprovingType.type) {
      return {
        tone: 'warn',
        headlineZh: `「${fastestImprovingType.shortZh}」进步最快 (+${fastestImprovingType.accuracyDeltaPct}%)，而「${persistentWeakType.shortZh}」跨卷持续偏弱`,
        headlineEn: `"${fastestImprovingType.shortEn}" improved fastest (+${fastestImprovingType.accuracyDeltaPct}%), while "${persistentWeakType.shortEn}" stays weak`,
        detailZh: `跨 ${sortedAsc.length} 场测验统计，「${persistentWeakType.labelZh}」近期得分率仅 ${persistentWeakType.recentAccuracyPct}%（共 ${persistentWeakType.totalQuestions} 题，均耗 ${persistentWeakType.overallAvgSec}s）。`,
        detailEn: `Across ${sortedAsc.length} attempts, "${persistentWeakType.labelEn}" sits at ${persistentWeakType.recentAccuracyPct}% recently (${persistentWeakType.totalQuestions} items, avg ${persistentWeakType.overallAvgSec}s).`,
        tipZh: persistentWeakType.strategyTipZh,
        tipEn: persistentWeakType.strategyTipEn,
      };
    }

    if (persistentWeakType) {
      return {
        tone: 'core',
        headlineZh: `跨卷最易失分题型集中在「${persistentWeakType.labelZh}」（近期 ${persistentWeakType.recentAccuracyPct}%）`,
        headlineEn: `Primary cross-exam weakness: "${persistentWeakType.labelEn}" (${persistentWeakType.recentAccuracyPct}%)`,
        detailZh: `该题型跨 ${persistentWeakType.attemptSpanCount} 场共考 ${persistentWeakType.totalQuestions} 题，均题用时 ${persistentWeakType.overallAvgSec}s，建议点开下方明细集中复盘失分题。`,
        detailEn: `Tested ${persistentWeakType.totalQuestions} times across ${persistentWeakType.attemptSpanCount} exam(s) with avg ${persistentWeakType.overallAvgSec}s/question.`,
        tipZh: persistentWeakType.strategyTipZh,
        tipEn: persistentWeakType.strategyTipEn,
      };
    }

    if (fastestImprovingType) {
      return {
        tone: 'ok',
        headlineZh: `跨卷题型表现稳中向好，「${fastestImprovingType.labelZh}」提分 +${fastestImprovingType.accuracyDeltaPct}%`,
        headlineEn: `Strong upward trend led by "${fastestImprovingType.labelEn}" (+${fastestImprovingType.accuracyDeltaPct}%)`,
        detailZh: `跨越 ${sortedAsc.length} 场测验，当前全部题型近期得分率均在 70% 以上，节奏和准确度保持良好。`,
        detailEn: `Across ${sortedAsc.length} attempts, every question type is currently tracking above 70%.`,
        tipZh: '可重点向下方 7–10 分高难度题带发起冲刺，进一步拉高上限。',
        tipEn: 'Push into the 7–10 upper-medium and hard difficulty bands below to raise your ceiling.',
      };
    }

    return {
      tone: 'primary',
      headlineZh: `已建立 ${assessmentTypes.length} 类题型跨卷基线（共 ${sortedAsc.length} 场）`,
      headlineEn: `Baseline ready across ${assessmentTypes.length} question types (${sortedAsc.length} attempt(s))`,
      detailZh: '随着后续测验累积，系统会自动计算早/近期得分斜率与均题耗时趋势，标出提速与卡点题型。',
      detailEn: 'As more attempts accumulate, early-vs-recent accuracy and timing slopes will automatically surface.',
      tipZh: '点击任意题型行即可展开该题型的近期失分题并直达原题复盘。',
      tipEn: 'Click any row below to inspect recent missed items directly in the question drawer.',
    };
  })();

  return {
    attemptCount: sortedAsc.length,
    assessmentTypes,
    difficultyBands,
    fastestImprovingType,
    persistentWeakType,
    insight,
  };
}

// ---------------------------------------------------------------------------
// 3. Four-Layer Concept Penetration Matrix
//    (Note Self-Rating × Flashcard Stability/Lapses × Cross-Exam Score × Obj/Sub)
// ---------------------------------------------------------------------------

export type PenetrationCohortKey =
  | 'false_mastery_blindspot'
  | 'full_chain_hardcore'
  | 'retention_slip_risk'
  | 'underestimated_solid'
  | 'balanced_track';

export type ActionablePenetrationCohort = Exclude<PenetrationCohortKey, 'balanced_track'>;

export const ACTIONABLE_COHORT_ORDER: readonly ActionablePenetrationCohort[] = [
  'false_mastery_blindspot',
  'full_chain_hardcore',
  'retention_slip_risk',
  'underestimated_solid',
];

export interface PenetrationCohortMeta {
  key: PenetrationCohortKey;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  descZh: string;
  descEn: string;
  tone: LongitudinalTone;
}

export const PENETRATION_COHORT_META: Record<PenetrationCohortKey, PenetrationCohortMeta> = {
  false_mastery_blindspot: {
    key: 'false_mastery_blindspot',
    labelZh: '虚假掌握盲区',
    labelEn: 'Illusion of Mastery',
    shortZh: '虚假掌握',
    shortEn: 'Illusion',
    descZh: '笔记自评 ≥ 4 分，但模考失分偏多（< 65%）或闪卡遗忘明显，最容易在考场翻车。',
    descEn: 'Rated 4–5/5 in notes, yet scored < 65% on exams or lapsed frequently on flashcards.',
    tone: 'warn',
  },
  full_chain_hardcore: {
    key: 'full_chain_hardcore',
    labelZh: '全链路硬骨头',
    labelEn: 'Core Bottleneck',
    shortZh: '全链路硬骨头',
    shortEn: 'Bottleneck',
    descZh: '笔记自评低、闪卡易忘且模考失分，属于最高优先级的提分攻坚点。',
    descEn: 'Low self-rating, fragile flashcard retention, and exam misses — highest priority to fix.',
    tone: 'core',
  },
  retention_slip_risk: {
    key: 'retention_slip_risk',
    labelZh: '遗忘滑坡风险',
    labelEn: 'Forgetting Risk',
    shortZh: '遗忘滑坡',
    shortEn: 'Slip Risk',
    descZh: '曾经考对或已有基础，但近期闪卡遗忘增多或保持率偏低，考前急需回温防掉分。',
    descEn: 'Previously understood or tested well, but recent flashcard lapses signal active decay.',
    tone: 'primary',
  },
  underestimated_solid: {
    key: 'underestimated_solid',
    labelZh: '低估稳健点',
    labelEn: 'Underestimated Strength',
    shortZh: '低估稳健',
    shortEn: 'Solid Gem',
    descZh: '自评偏保守（≤ 3 分），但模考去重得分率 ≥ 85% 且记忆平稳，可放心上调自信度。',
    descEn: 'Conservatively rated ≤ 3/5 yet scoring ≥ 85% on exams with steady memory — trust your work.',
    tone: 'ok',
  },
  balanced_track: {
    key: 'balanced_track',
    labelZh: '常规稳步推进',
    labelEn: 'On Track',
    shortZh: '稳步推进',
    shortEn: 'On Track',
    descZh: '笔记自评、闪卡记忆与模考实得表现基本匹配，按常规节奏保持即可。',
    descEn: 'Self-rating, flashcard stability, and exam outcomes are well aligned.',
    tone: 'neutral',
  },
};

export interface ConceptPenetrationMissedRef {
  examId: string;
  questionId: string;
  attemptId: string;
  examTitle: string;
}

export interface ConceptPenetrationRow {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
  moduleTitleZh: string;
  moduleTitleEn: string;
  // Layer 1: Note self-rating (0 = unassessed, 1..5 = rating)
  selfRating: number;
  // Layer 2: Flashcard stability / lapses
  flashcardCount: number;
  flashcardTotalReps: number;
  flashcardTotalLapses: number;
  avgRetentionPct: number | null;
  avgStabilityDays: number | null;
  // Layer 3: Cross-exam deduplicated score
  examScorePct: number | null;
  examQuestionCount: number;
  examEarnedMarks: number;
  examTotalMarks: number;
  hadPriorCorrect: boolean;
  latestMissedQuestion: ConceptPenetrationMissedRef | null;
  // Layer 4: Objective vs Subjective split
  objPct: number | null;
  subPct: number | null;
  objCount: number;
  subCount: number;
  objSubGapPct: number | null;
  objSubQuadrant: ObjSubQuadrantKey | null;
  // Classification & explanation
  cohort: PenetrationCohortKey;
  priorityRank: number;
  reasonZh: string;
  reasonEn: string;
}

export interface ConceptPenetrationMatrixResult {
  rows: ConceptPenetrationRow[];
  actionableRows: ConceptPenetrationRow[];
  countsByCohort: Record<PenetrationCohortKey, number>;
  priorityBoostConceptIds: string[];
  insight: LongitudinalPlainInsight;
}

const COHORT_PRIORITY_WEIGHT: Record<PenetrationCohortKey, number> = {
  full_chain_hardcore: 400,
  false_mastery_blindspot: 300,
  retention_slip_risk: 200,
  underestimated_solid: 100,
  balanced_track: 0,
};

/**
 * 4-layer penetration across Note Self-Rating (1-5) × Flashcard Stability/Lapses
 * × Cross-Exam Deduplicated Score % × Objective vs Subjective split.
 */
export function buildConceptPenetrationMatrix(input: {
  attempts: readonly ExamAttemptRecord[];
  course: CompiledCourse;
  conceptProgress: Record<string, ConceptProgressRecord>;
  fsrsCards: readonly StoredFsrsCard[];
  nowMs?: number;
}): ConceptPenetrationMatrixResult {
  const { attempts, course, conceptProgress, fsrsCards } = input;
  const nowMs = input.nowMs ?? Date.now();

  const courseAttemptsNewestFirst = attempts
    .filter((a) => a.courseId === course.meta.id && a.totalMarks > 0)
    .sort((a, b) => parseAttemptTimeMs(b) - parseAttemptTimeMs(a));

  // Layer 4 source of truth: reuse canonical cross-exam Objective vs Subjective matrix
  const objSubMatrix = computeObjectiveVsSubjectiveMatrix({
    course,
    attempts: courseAttemptsNewestFirst,
  });
  const objSubByConcept = new Map(objSubMatrix.points.map((p) => [p.conceptId, p]));

  // Layer 2: Aggregate active flashcards by conceptId
  interface CardAgg {
    count: number;
    reps: number;
    lapses: number;
    retentionSum: number;
    retentionCount: number;
    stabilitySum: number;
    stabilityCount: number;
  }
  const cardMap = new Map<string, CardAgg>();
  for (const card of fsrsCards) {
    if (card.courseId !== course.meta.id) continue;
    if (card.suspended || card.paused) continue;
    if (!card.conceptId || !course.concepts[card.conceptId]) continue;
    let agg = cardMap.get(card.conceptId);
    if (!agg) {
      agg = {
        count: 0,
        reps: 0,
        lapses: 0,
        retentionSum: 0,
        retentionCount: 0,
        stabilitySum: 0,
        stabilityCount: 0,
      };
      cardMap.set(card.conceptId, agg);
    }
    agg.count += 1;
    agg.reps += Math.max(0, card.reps || 0);
    agg.lapses += Math.max(0, card.lapses || 0);
    const r = estimateCardRetrievability(card.cardJson, nowMs);
    if (r !== null && Number.isFinite(r)) {
      agg.retentionSum += r * 100;
      agg.retentionCount += 1;
    }
    const stab = parseCardStabilityDays(card.cardJson);
    if (stab !== null && Number.isFinite(stab)) {
      agg.stabilitySum += stab;
      agg.stabilityCount += 1;
    }
  }

  // Layer 3: Cross-exam deduplicated score per concept (latest valid response wins; ungraded subjective skipped)
  interface ExamConceptAgg {
    earned: number;
    total: number;
    count: number;
    objEarned: number;
    objTotal: number;
    objCount: number;
    subEarned: number;
    subTotal: number;
    subCount: number;
    hadPriorCorrect: boolean;
    latestMissedQuestion: ConceptPenetrationMissedRef | null;
  }
  const examMap = new Map<string, ExamConceptAgg>();
  const ensureExamAgg = (cid: string): ExamConceptAgg => {
    let agg = examMap.get(cid);
    if (!agg) {
      agg = {
        earned: 0,
        total: 0,
        count: 0,
        objEarned: 0,
        objTotal: 0,
        objCount: 0,
        subEarned: 0,
        subTotal: 0,
        subCount: 0,
        hadPriorCorrect: false,
        latestMissedQuestion: null,
      };
      examMap.set(cid, agg);
    }
    return agg;
  };

  const seenCanonicalKeys = new Set<string>();

  for (const att of courseAttemptsNewestFirst) {
    const qs = resolveAttemptQuestions(att, course);
    const examMeta = course.exams.find((e) => e.id === att.examId);
    const examTitle = att.title || examMeta?.title || att.examId;

    for (const q of qs) {
      const resp = att.responses?.[q.id];
      if (!resp) continue;
      const conceptIds = q.conceptIds.filter((cid) => Boolean(course.concepts[cid]));
      if (conceptIds.length === 0) continue;

      const canonicalExamId = q.examId || att.examId;
      const isObj = isObjectiveType(q.type);

      // Track if student ever got this concept right across any attempt
      if (resp.isCorrect) {
        for (const cid of conceptIds) {
          ensureExamAgg(cid).hadPriorCorrect = true;
        }
      }

      if (q.type === 'composite' && q.parts && q.parts.length > 0) {
        for (const part of q.parts) {
          const partMarks = Math.max(0, part.marks);
          if (partMarks <= 0) continue;
          const partKey = `${canonicalExamId}::${q.id}::part::${part.id}`;
          if (seenCanonicalKeys.has(partKey)) continue;
          const isPartObj = part.kind === 'fill_blank';
          if (!isPartObj) {
            const hasRubric = Boolean(part.rubric && part.rubric.length > 0);
            if (!hasRubric || !isSubjectiveResponseGraded(resp, part.id)) continue;
          }
          seenCanonicalKeys.add(partKey);
          const earned = Math.max(0, Math.min(partMarks, resp.partEarnedMarks?.[part.id] ?? 0));
          for (const cid of conceptIds) {
            const agg = ensureExamAgg(cid);
            agg.earned += earned;
            agg.total += partMarks;
            agg.count += 1;
            if (isPartObj) {
              agg.objEarned += earned;
              agg.objTotal += partMarks;
              agg.objCount += 1;
            } else {
              agg.subEarned += earned;
              agg.subTotal += partMarks;
              agg.subCount += 1;
            }
            if (earned < partMarks && !agg.latestMissedQuestion) {
              agg.latestMissedQuestion = {
                examId: canonicalExamId,
                questionId: q.id,
                attemptId: att.id,
                examTitle,
              };
            }
          }
        }
        continue;
      }

      const qKey = `${canonicalExamId}::${q.id}`;
      if (seenCanonicalKeys.has(qKey)) continue;
      if (!isObj && hasSubjectiveRubric(q) && !isSubjectiveResponseGraded(resp)) {
        continue;
      }
      const totalMarks = Math.max(0, q.marks);
      if (totalMarks <= 0) continue;
      seenCanonicalKeys.add(qKey);
      const earned = Math.max(0, Math.min(totalMarks, resp.earnedMarks ?? 0));

      for (const cid of conceptIds) {
        const agg = ensureExamAgg(cid);
        agg.earned += earned;
        agg.total += totalMarks;
        agg.count += 1;
        if (isObj) {
          agg.objEarned += earned;
          agg.objTotal += totalMarks;
          agg.objCount += 1;
        } else {
          agg.subEarned += earned;
          agg.subTotal += totalMarks;
          agg.subCount += 1;
        }
        if (earned < totalMarks && !agg.latestMissedQuestion) {
          agg.latestMissedQuestion = {
            examId: canonicalExamId,
            questionId: q.id,
            attemptId: att.id,
            examTitle,
          };
        }
      }
    }
  }

  // Build module title lookup
  const moduleMetaMap = new Map(
    course.modules.map((m) => [
      m.meta.id,
      { zh: m.meta.title.zh || m.meta.id, en: m.meta.title.en || m.meta.title.zh || m.meta.id },
    ]),
  );

  const countsByCohort: Record<PenetrationCohortKey, number> = {
    false_mastery_blindspot: 0,
    full_chain_hardcore: 0,
    retention_slip_risk: 0,
    underestimated_solid: 0,
    balanced_track: 0,
  };

  const rows: ConceptPenetrationRow[] = [];

  for (const [conceptId, entry] of Object.entries(course.concepts)) {
    const progress =
      conceptProgress[conceptId] ??
      conceptProgress[`${course.meta.id}:${conceptId}`];
    const selfRating = masteryToScore(normalizeMasteryStatus(progress?.status));
    const cardAgg = cardMap.get(conceptId);
    const examAgg = examMap.get(conceptId);
    const objSubPoint = objSubByConcept.get(conceptId);

    const flashcardCount = cardAgg?.count ?? 0;
    const flashcardTotalReps = cardAgg?.reps ?? 0;
    const flashcardTotalLapses = cardAgg?.lapses ?? 0;
    const avgRetentionPct =
      cardAgg && cardAgg.retentionCount > 0
        ? Math.round(cardAgg.retentionSum / cardAgg.retentionCount)
        : null;
    const avgStabilityDays =
      cardAgg && cardAgg.stabilityCount > 0
        ? Number((cardAgg.stabilitySum / cardAgg.stabilityCount).toFixed(1))
        : null;

    const examQuestionCount = examAgg?.count ?? 0;
    const examScorePct =
      examAgg && examAgg.total > 0 ? safePercent(examAgg.earned, examAgg.total) : null;

    // Exclude completely untouched concepts (no exam data and no flashcard lapses/reviews)
    if (examQuestionCount === 0 && flashcardTotalReps === 0 && flashcardTotalLapses === 0) {
      continue;
    }

    const objCount = objSubPoint?.objCount ?? examAgg?.objCount ?? 0;
    const subCount = objSubPoint?.subCount ?? examAgg?.subCount ?? 0;
    const objPct =
      objSubPoint?.objPct ??
      (examAgg && examAgg.objTotal > 0 ? safePercent(examAgg.objEarned, examAgg.objTotal) : null);
    const subPct =
      objSubPoint?.subPct ??
      (examAgg && examAgg.subTotal > 0 ? safePercent(examAgg.subEarned, examAgg.subTotal) : null);
    const objSubGapPct = objPct !== null && subPct !== null ? objPct - subPct : null;

    const hasFlashcardRisk =
      flashcardTotalLapses >= 2 || (avgRetentionPct !== null && avgRetentionPct < 78);

    let cohort: PenetrationCohortKey = 'balanced_track';
    let reasonZh = '笔记自评、记忆保持与模考表现整体一致';
    let reasonEn = 'Note rating, recall stability, and exam accuracy are aligned';

    if (
      selfRating >= 4 &&
      ((examScorePct !== null && examScorePct < 65) ||
        flashcardTotalLapses >= 2 ||
        (avgRetentionPct !== null && avgRetentionPct < 75))
    ) {
      cohort = 'false_mastery_blindspot';
      reasonZh =
        examScorePct !== null && examScorePct < 65
          ? `自评 ${selfRating}/5，但模考去重得分仅 ${examScorePct}%`
          : `自评 ${selfRating}/5，但闪卡已遗忘 ${flashcardTotalLapses} 次${avgRetentionPct !== null ? `（保持率 ${avgRetentionPct}%）` : ''}`;
      reasonEn =
        examScorePct !== null && examScorePct < 65
          ? `Rated ${selfRating}/5 yet exam score is ${examScorePct}%`
          : `Rated ${selfRating}/5 yet ${flashcardTotalLapses} flashcard lapse(s)${avgRetentionPct !== null ? ` (${avgRetentionPct}% recall)` : ''}`;
    } else if (
      ((selfRating > 0 && selfRating <= 2) &&
        examScorePct !== null &&
        examScorePct < 70 &&
        (flashcardCount === 0 || hasFlashcardRisk || flashcardTotalLapses >= 1)) ||
      (selfRating === 0 && examScorePct !== null && examScorePct < 55 && hasFlashcardRisk)
    ) {
      cohort = 'full_chain_hardcore';
      reasonZh = `${selfRating > 0 ? `自评 ${selfRating}/5 · ` : ''}模考仅 ${examScorePct}%${flashcardTotalLapses > 0 ? ` · 闪卡遗忘 ${flashcardTotalLapses} 次` : ''}`;
      reasonEn = `${selfRating > 0 ? `Rated ${selfRating}/5 · ` : ''}Exam ${examScorePct}%${flashcardTotalLapses > 0 ? ` · ${flashcardTotalLapses} lapse(s)` : ''}`;
    } else if (
      hasFlashcardRisk &&
      ((examScorePct !== null && examScorePct >= 70) ||
        Boolean(examAgg?.hadPriorCorrect) ||
        selfRating >= 3)
    ) {
      cohort = 'retention_slip_risk';
      reasonZh = `曾掌握或考对，但近期闪卡遗忘 ${flashcardTotalLapses} 次${avgRetentionPct !== null ? `、保持率降至 ${avgRetentionPct}%` : ''}`;
      reasonEn = `Previously solid, now ${flashcardTotalLapses} lapse(s)${avgRetentionPct !== null ? ` & ${avgRetentionPct}% recall` : ''}`;
    } else if (
      selfRating > 0 &&
      selfRating <= 3 &&
      examScorePct !== null &&
      examScorePct >= 85 &&
      !hasFlashcardRisk
    ) {
      cohort = 'underestimated_solid';
      reasonZh = `自评仅 ${selfRating}/5，但模考去重得分高达 ${examScorePct}%`;
      reasonEn = `Rated ${selfRating}/5 yet scored ${examScorePct}% across exams`;
    } else if (examScorePct !== null && examScorePct < 60 && selfRating <= 2) {
      // Catch un-reviewed hard bottlenecks with low rating + low exam score
      cohort = 'full_chain_hardcore';
      reasonZh = `${selfRating > 0 ? `自评 ${selfRating}/5 · ` : ''}模考去重仅 ${examScorePct}%，急需补漏`;
      reasonEn = `${selfRating > 0 ? `Rated ${selfRating}/5 · ` : ''}Exam ${examScorePct}% — needs urgent review`;
    }

    countsByCohort[cohort]++;

    const moduleId = entry.concept.moduleId;
    const modMeta = moduleMetaMap.get(moduleId);
    const severitySubScore =
      (examScorePct !== null ? 100 - examScorePct : 35) +
      Math.min(40, flashcardTotalLapses * 10) +
      (avgRetentionPct !== null ? Math.max(0, 90 - avgRetentionPct) * 0.5 : 0);

    rows.push({
      conceptId,
      titleZh: entry.concept.titleZh || conceptId,
      titleEn: entry.concept.titleEn || entry.concept.titleZh || conceptId,
      moduleId,
      moduleTitleZh: entry.moduleTitle?.zh || modMeta?.zh || moduleId,
      moduleTitleEn: entry.moduleTitle?.en || modMeta?.en || moduleId,
      selfRating,
      flashcardCount,
      flashcardTotalReps,
      flashcardTotalLapses,
      avgRetentionPct,
      avgStabilityDays,
      examScorePct,
      examQuestionCount,
      examEarnedMarks: Number((examAgg?.earned ?? 0).toFixed(2)),
      examTotalMarks: Number((examAgg?.total ?? 0).toFixed(2)),
      hadPriorCorrect: Boolean(examAgg?.hadPriorCorrect),
      latestMissedQuestion: examAgg?.latestMissedQuestion ?? null,
      objPct,
      subPct,
      objCount,
      subCount,
      objSubGapPct,
      objSubQuadrant: objSubPoint?.quadrant ?? null,
      cohort,
      priorityRank: Math.round(COHORT_PRIORITY_WEIGHT[cohort] + severitySubScore),
      reasonZh,
      reasonEn,
    });
  }

  rows.sort(
    (a, b) =>
      b.priorityRank - a.priorityRank ||
      (a.examScorePct ?? 100) - (b.examScorePct ?? 100) ||
      b.flashcardTotalLapses - a.flashcardTotalLapses,
  );

  const actionableRows = rows.filter((r) => r.cohort !== 'balanced_track');
  const priorityBoostConceptIds = rows
    .filter(
      (r) =>
        r.cohort === 'full_chain_hardcore' ||
        r.cohort === 'false_mastery_blindspot' ||
        r.cohort === 'retention_slip_risk',
    )
    .slice(0, 12)
    .map((r) => r.conceptId);

  const insight: LongitudinalPlainInsight = (() => {
    if (rows.length === 0) {
      return {
        tone: 'neutral',
        headlineZh: '暂无足够跨模块穿透数据',
        headlineEn: 'Not enough cross-module study data yet',
        detailZh: '完成笔记自评、闪卡复习或模拟测验后，系统会自动对照四层数据揪出隐藏盲区。',
        detailEn: 'Rate concepts in notes, review flashcards, or finish an exam to unlock 4-layer diagnostics.',
        tipZh: '先做完一套测验或刷一轮闪卡，四层诊断矩阵会自动生效。',
        tipEn: 'Complete a mock exam or a flashcard round to activate this matrix.',
      };
    }

    if (countsByCohort.false_mastery_blindspot > 0) {
      return {
        tone: 'warn',
        headlineZh: `发现 ${countsByCohort.false_mastery_blindspot} 个「虚假掌握盲区」与 ${countsByCohort.full_chain_hardcore} 个「全链路硬骨头」`,
        headlineEn: `${countsByCohort.false_mastery_blindspot} illusion-of-mastery blindspot(s) & ${countsByCohort.full_chain_hardcore} core bottleneck(s)`,
        detailZh: `自以为已经学会（自评 4–5 分）但模考丢分或闪卡易忘的知识点最容易在考场失血，建议优先回看原知识卡并加入今日优先闪卡。`,
        detailEn: `Concepts rated 4–5/5 yet missing exam questions or lapsing in flashcards pose the highest exam risk.`,
        tipZh: '点击右上角「一键加入今日优先闪卡」，先集中清剿虚假掌握与硬骨头知识点。',
        tipEn: 'Use "Boost Priority Flashcards" to target illusions and bottlenecks first.',
      };
    }

    if (countsByCohort.full_chain_hardcore > 0) {
      return {
        tone: 'core',
        headlineZh: `定位到 ${countsByCohort.full_chain_hardcore} 个「全链路硬骨头」，提分杠杆最高`,
        headlineEn: `${countsByCohort.full_chain_hardcore} core bottleneck(s) with highest score leverage`,
        detailZh: `这些知识点在笔记、记忆和模考三处均显示吃力，同时另有 ${countsByCohort.retention_slip_risk} 个知识点出现遗忘滑坡迹象。`,
        detailEn: `These concepts struggle across notes, memory, and exams, alongside ${countsByCohort.retention_slip_risk} decay risk item(s).`,
        tipZh: '逐一打开原知识卡梳理底层机理，再推送至今日优先闪卡巩固。',
        tipEn: 'Open each concept card to rebuild core intuition, then boost its flashcards.',
      };
    }

    if (countsByCohort.retention_slip_risk > 0) {
      return {
        tone: 'primary',
        headlineZh: `有 ${countsByCohort.retention_slip_risk} 个曾掌握知识点出现「遗忘滑坡风险」`,
        headlineEn: `${countsByCohort.retention_slip_risk} previously solid concept(s) showing forgetting slip`,
        detailZh: `模考基础不错，但近期闪卡遗忘次数抬头；趁考前快速回温 5 分钟就能守住这部分稳拿分。`,
        detailEn: `Exam baseline is solid, but recent lapses show decay — a quick review locks in these marks.`,
        tipZh: '筛选「遗忘滑坡风险」并一键加入今日优先闪卡，防止考前手生。',
        tipEn: 'Filter "Forgetting Risk" and push them into today’s priority review queue.',
      };
    }

    if (countsByCohort.underestimated_solid > 0) {
      return {
        tone: 'ok',
        headlineZh: `四层状态健康，还发现 ${countsByCohort.underestimated_solid} 个「低估稳健点」`,
        headlineEn: `Healthy alignment — plus ${countsByCohort.underestimated_solid} underestimated strength(s)`,
        detailZh: `你对这 ${countsByCohort.underestimated_solid} 个知识点的自评较谦虚，但模考得分均在 85% 以上，完全可以更有信心！`,
        detailEn: `You rated ${countsByCohort.underestimated_solid} concept(s) conservatively, yet scored 85%+ in exams.`,
        tipZh: '可顺手打开这些知识卡调高熟练度，把宝贵复习时间留给真正薄弱的新内容。',
        tipEn: 'Raise their self-rating so your study time focuses on genuine weak spots.',
      };
    }

    return {
      tone: 'ok',
      headlineZh: `全部 ${rows.length} 个追踪知识点自评与实考高度一致`,
      headlineEn: `All ${rows.length} tracked concepts show aligned self-rating & exam performance`,
      detailZh: '当前未检测到明显的虚假掌握或遗忘滑坡风险，复习节奏非常扎实。',
      detailEn: 'No significant mastery illusions or retention slips detected right now.',
      tipZh: '继续保持常规闪卡复习与按需模考抽检即可。',
      tipEn: 'Maintain your steady flashcard cadence and periodic mock checks.',
    };
  })();

  return {
    rows,
    actionableRows,
    countsByCohort,
    priorityBoostConceptIds,
    insight,
  };
}
