import type {
  AssessmentType,
  CognitiveLevel,
  CompiledCourse,
  CompiledQuestion,
  DifficultyBand,
  MasteryStatus,
  SubjectiveAssessmentType,
} from '@schema/index';
import type {
  ConceptProgressRecord,
  ConfidenceLevel,
  ExamAttemptRecord,
  QuestionResponse,
  StoredFsrsCard,
  WrongItemRecord,
} from '@/engine/db';
import { deserializeCard } from '@/engine/fsrs';
import {
  ASSESSMENT_TYPE_META,
  DIFFICULTY_BAND_META,
  DIFFICULTY_BAND_ORDER,
  SUBJECTIVE_ASSESSMENT_LIST,
  getDifficultyBand,
  inferFallbackDifficultyScore,
} from '@/lib/exam-taxonomy';
import { normalizeFlagColor } from '@/lib/flags';
import { computeCourseTopology } from '@/lib/concept-topology';
import {
  computeAdaptiveSignalProfile,
  hasMouseZoneDwellData,
  inferBehavioralCertainty,
  type AdaptiveSignalProfile,
  type BehavioralCertainty,
  type QuestionTelemetry,
} from '@/lib/exam-telemetry';
import { isProficientMastery, masteryToScore } from '@/lib/mastery';
import { isObjectiveType } from '@/lib/utils';

export type SpeedAccuracyQuadrant = 'fast_right' | 'slow_right' | 'fast_wrong' | 'slow_wrong';

export type DifficultyTier3 = 'foundation' | 'core' | 'challenge';

export type LossReasonKey =
  | 'concept_gap'
  | 'rushed_mistake'
  | 'overthought_trap'
  | 'eliminated_correct'
  | 'time_sink'
  | 'unanswered'
  | 'lucky_guess';

export interface LossReasonMeta {
  key: LossReasonKey;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  tone: 'core' | 'warn' | 'primary' | 'neutral';
}

export const LOSS_REASON_ORDER: readonly LossReasonKey[] = [
  'eliminated_correct',
  'overthought_trap',
  'time_sink',
  'rushed_mistake',
  'concept_gap',
  'unanswered',
  'lucky_guess',
];

export const LOSS_REASON_META: Record<LossReasonKey, LossReasonMeta> = {
  eliminated_correct: {
    key: 'eliminated_correct',
    labelZh: '误排正确答案',
    labelEn: 'Eliminated Correct Option',
    shortZh: '误排正解',
    shortEn: 'Elim. Correct',
    tone: 'core',
  },
  overthought_trap: {
    key: 'overthought_trap',
    labelZh: '把握很高却错 / 改错',
    labelEn: 'Overconfident / Reversed',
    shortZh: '高自信失手',
    shortEn: 'Overconfident',
    tone: 'core',
  },
  time_sink: {
    key: 'time_sink',
    labelZh: '超时卡壳仍失分',
    labelEn: 'Over-Budget Miss',
    shortZh: '超时失分',
    shortEn: 'Over Budget',
    tone: 'warn',
  },
  rushed_mistake: {
    key: 'rushed_mistake',
    labelZh: '审题过快失分',
    labelEn: 'Rushed Mistake',
    shortZh: '作答过快',
    shortEn: 'Rushed',
    tone: 'warn',
  },
  concept_gap: {
    key: 'concept_gap',
    labelZh: '知识边界不清',
    labelEn: 'Concept Gap',
    shortZh: '概念缺口',
    shortEn: 'Concept Gap',
    tone: 'primary',
  },
  unanswered: {
    key: 'unanswered',
    labelZh: '未作答丢分',
    labelEn: 'Unanswered',
    shortZh: '未作答',
    shortEn: 'Unanswered',
    tone: 'neutral',
  },
  lucky_guess: {
    key: 'lucky_guess',
    labelZh: '侥幸蒙对（待巩固）',
    labelEn: 'Lucky Guess (Fragile)',
    shortZh: '蒙对待巩固',
    shortEn: 'Lucky Guess',
    tone: 'warn',
  },
};

export const DIFFICULTY_TIER3_ORDER: readonly DifficultyTier3[] = [
  'foundation',
  'core',
  'challenge',
];

export const DIFFICULTY_TIER3_META: Record<
  DifficultyTier3,
  { id: DifficultyTier3; rangeLabel: string; labelZh: string; labelEn: string }
> = {
  foundation: { id: 'foundation', rangeLabel: '1–4', labelZh: '基础题', labelEn: 'Foundation' },
  core: { id: 'core', rangeLabel: '5–7', labelZh: '进阶题', labelEn: 'Core' },
  challenge: { id: 'challenge', rangeLabel: '8–10', labelZh: '高难题', labelEn: 'Challenge' },
};

export function getDifficultyTier3(score: number): DifficultyTier3 {
  if (score <= 4) return 'foundation';
  if (score <= 7) return 'core';
  return 'challenge';
}

export interface DiagnosticSliceFilter {
  assessmentTypes?: AssessmentType[];
  difficultyBands?: DifficultyBand[];
  difficultyTiers?: DifficultyTier3[];
  moduleIds?: string[];
  conceptIds?: string[];
  lossReasons?: LossReasonKey[];
  behavioralCertainties?: BehavioralCertainty[];
  questionIndexRange?: [number, number]; // inclusive 0-based
  onlyOverBudget?: boolean;
  onlyWrong?: boolean;
  searchQuery?: string;
}

export type FilterDimensionKey = keyof DiagnosticSliceFilter;

export interface QuestionAssessmentSlice {
  type: AssessmentType;
  earnedMarks: number;
  totalMarks: number;
  activeTimeSec: number;
  missed: boolean;
}

export interface QuestionDiagnosticFact {
  attemptId: string;
  examId: string;
  index: number; // 0-based
  questionId: string;
  question: CompiledQuestion;
  response?: QuestionResponse;
  moduleIds: string[];
  conceptIds: string[];
  earnedMarks: number;
  totalMarks: number;
  lostMarks: number;
  isCorrect: boolean;
  answered: boolean;
  isObjective: boolean;
  /** Focused active seconds (preferred over raw wall time when telemetry exists). */
  activeTimeSec: number;
  /** Raw recorded wall time on question. */
  rawTimeSec: number;
  idleTimeSec: number;
  estimatedSec: number;
  ratio: number;
  isSlow: boolean;
  isOverBudget: boolean;
  isTimeSink: boolean;
  quadrant: SpeedAccuracyQuadrant;
  timeToFirstActionSec?: number;
  decisionTimeSec?: number;
  visitCount: number;
  eliminatedCount: number;
  eliminatedCorrectKey: boolean;
  eliminationSequence: string[];
  answerChangeCount: number;
  answerChangeOutcome?: 'wrong_to_right' | 'right_to_wrong' | 'wrong_to_wrong';
  confidence?: ConfidenceLevel;
  behavioralCertainty: BehavioralCertainty;
  isRapidGuess: boolean;
  isEngaged: boolean;
  isHighRiskBlindspot: boolean;
  isLuckyGuess: boolean;
  primaryLossReason?: LossReasonKey;
  difficultyScore: number;
  difficultyBand: DifficultyBand;
  difficultyTier3: DifficultyTier3;
  hasExplicitDifficulty: boolean;
  assessmentTypeSlices: QuestionAssessmentSlice[];
  telemetry?: QuestionTelemetry;
}

export interface ExamHonorBadge {
  id: string;
  labelZh: string;
  labelEn: string;
  detailZh: string;
  detailEn: string;
  tone: 'ok' | 'primary' | 'warn';
}

export interface DifficultyBandDiagnostic {
  band: DifficultyBand;
  rangeLabel: string;
  labelZh: string;
  labelEn: string;
  questionCount: number;
  correctCount: number;
  earnedMarks: number;
  totalMarks: number;
  accuracyPct: number;
  avgTimeSec: number;
  hasExplicitScores: boolean;
}

export interface AssessmentTypeDiagnostic {
  type: AssessmentType;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  questionCount: number;
  questionIds: string[];
  wrongQuestionIds: string[];
  earnedMarks: number;
  totalMarks: number;
  accuracyPct: number;
  lostMarks: number;
  lostSharePct: number;
  /** Strictly additive proportional active focus seconds across this assessment type. */
  totalActiveSec: number;
  avgActiveSec: number;
  avgBudgetSec: number;
  timeBudgetRatio: number;
}

export interface PacingPoint {
  index: number; // 0-based
  questionId: string;
  actualSec: number;
  rawSec: number;
  idleSec: number;
  estimatedSec: number;
  ratio: number;
  isCorrect: boolean;
  answered: boolean;
  isOverBudget: boolean; // > 1.5x
  isTimeSink: boolean; // > 1.5x AND wrong
  quadrant: SpeedAccuracyQuadrant;
  confidence?: ConfidenceLevel;
  behavioralCertainty: BehavioralCertainty;
  difficultyScore: number;
  timeToFirstActionSec?: number;
  decisionTimeSec?: number;
}

export interface PacingAndStaminaDiagnostic {
  points: PacingPoint[];
  avgActualSec: number;
  avgEstimatedSec: number;
  paceDeviationPct: number;
  earlyAccuracyPct: number;
  midAccuracyPct: number;
  lateAccuracyPct: number;
  endCollapseDetected: boolean;
  timeSinks: PacingPoint[];
}

export interface SpeedAccuracyDiagnostic {
  counts: Record<SpeedAccuracyQuadrant, number>;
  questionIds: Record<SpeedAccuracyQuadrant, string[]>;
}

export interface AnswerChangeAuditDiagnostic {
  totalChanges: number;
  questionsChanged: number;
  wrongToRight: number;
  rightToWrong: number;
  wrongToWrong: number;
  netGainQuestions: number;
  verdictZh: string;
  verdictEn: string;
}

export interface ConfidenceCalibrationDiagnostic {
  matrix: Record<ConfidenceLevel, { right: number; wrong: number }>;
  unrated: { right: number; wrong: number };
  behavioralMatrix: Record<BehavioralCertainty, { right: number; wrong: number }>;
  highRiskBlindspots: string[]; // sure + wrong
  luckyGuesses: string[]; // guess/rapid_guess + right
  calibrationNoteZh: string;
  calibrationNoteEn: string;
}

export interface EliminationAuditSummary {
  usedQuestionCount: number;
  totalEliminations: number;
  eliminatedCorrectCount: number;
  eliminatedCorrectQuestionIds: string[];
  usedAccuracyPct: number | null;
  unusedAccuracyPct: number | null;
}

export interface LossReasonBreakdownItem {
  reason: LossReasonKey;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  tone: LossReasonMeta['tone'];
  questionCount: number;
  lostMarks: number;
  questionIds: string[];
}

export interface ModuleDiagnosticRow {
  moduleId: string;
  week: number | null;
  titleZh: string;
  titleEn: string;
  /** Strictly deduplicated distinct question count (zero Fan-Trap double counting). */
  questionCount: number;
  wrongCount: number;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  gapScore: number; // 100 - scorePct
  avgActiveSec: number;
  masteryScore: number; // 0..100 avg self-rated mastery of concepts in this module
  masteryRatedCount: number;
  conceptCount: number;
  conceptIds: string[];
}

export interface CrossMatrixCell {
  questionCount: number;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  avgActiveSec: number;
}

export interface CrossMatrixResult {
  enabled: boolean;
  rows: Array<{ id: string; labelZh: string; labelEn: string }>;
  cols: Array<{ id: AssessmentType; labelZh: string; labelEn: string }>;
  /** Strictly null when 0 questions match a cell (NEVER rendered as 0%). */
  cells: Record<string, Record<string, CrossMatrixCell | null>>;
}

export interface RootCauseCandidate {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId?: string;
  downstreamMissedIds: string[];
  downstreamMissedCount: number;
  selfScorePct: number | null;
  selfMasteryStatus: MasteryStatus;
  explanationZh: string;
  explanationEn: string;
}

export interface DiagnosticPriorityVerdict {
  id: string;
  severity: 'high' | 'medium' | 'info';
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  impactMarks: number;
  conceptIds: string[];
  actionFilter?: DiagnosticSliceFilter;
}

export interface ConceptRemediationRow {
  conceptId: string;
  titleEn: string;
  titleZh: string;
  moduleId?: string;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  gapScore: number;
  masteryStatus: MasteryStatus;
  masteryScore: number;
  missedQuestionIds: string[];
  questionIds: string[];
  avgActiveSec: number;
  highRiskCount: number; // sure + wrong
  slowWrongCount: number;
  fastWrongCount: number;
  luckyGuessCount: number;
  timeSinkCount: number;
  eliminatedCorrectCount: number;
  persistentMissAttempts: number;
  remediationPriority: number;
  linkedCardCount: number;
  dueCardCount: number;
  totalCardLapses: number;
  sampleMistake?: {
    questionId: string;
    questionIndex: number;
    selectedKeys?: string[];
    timeSpentSec: number;
  };
}

export interface TypeTimingDrilldownResult {
  type: AssessmentType;
  labelZh: string;
  labelEn: string;
  items: Array<{
    index: number;
    questionId: string;
    activeSec: number;
    budgetSec: number;
    isCorrect: boolean;
    answered: boolean;
    isOutlier: boolean;
    primaryLossReason?: LossReasonKey;
  }>;
  avgActiveSec: number;
  avgBudgetSec: number;
  accuracyPct: number;
  /** Only populated when items.length >= 6 to avoid misleading quartiles on tiny samples. */
  typicalRange: {
    q1Sec: number;
    medianSec: number;
    q3Sec: number;
    outlierThresholdSec: number;
  } | null;
}

export interface ConceptLongitudinalPoint {
  attemptId: string;
  examId: string;
  examTitle: string;
  dateIso: string;
  scorePct: number;
  earnedMarks: number;
  totalMarks: number;
  questionCount: number;
  avgActiveSec: number;
}

export interface AttemptComparisonDelta {
  attemptA: {
    id: string;
    title: string;
    dateIso: string;
    scorePct: number;
    trueMasteryPct: number;
    engagedRatePct: number;
    avgActiveSec: number;
    questionCount: number;
  };
  attemptB: {
    id: string;
    title: string;
    dateIso: string;
    scorePct: number;
    trueMasteryPct: number;
    engagedRatePct: number;
    avgActiveSec: number;
    questionCount: number;
  };
  scoreDeltaPct: number;
  trueMasteryDeltaPct: number;
  engagedRateDeltaPct: number;
  avgActiveSecDelta: number;
  assessmentTypeDeltas: Array<{
    type: AssessmentType;
    labelZh: string;
    labelEn: string;
    pctA: number | null;
    pctB: number | null;
    deltaPct: number | null;
  }>;
  moduleDeltas: Array<{
    moduleId: string;
    titleZh: string;
    titleEn: string;
    pctA: number | null;
    pctB: number | null;
    deltaPct: number | null;
  }>;
  newlyMasteredQuestionIds: string[];
  newlyMissedQuestionIds: string[];
  persistentMissedQuestionIds: string[];
}

export interface ExamDiagnosticsReport {
  examId: string;
  title: string;
  courseId: string;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  /** Score excluding lucky guesses (guess + right or rapid_guess + right). */
  trueMasteryPct: number;
  /** Share of questions answered with genuine focus (excluding unanswered & rapid guesses). */
  engagedRatePct: number;
  accuracyPct: number;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
  passingPercent: number;
  passed: boolean;
  deltaFromPassing: number;
  elapsedSec: number;
  totalActiveSec: number;
  totalIdleSec: number;
  avgSecPerQuestion: number;
  avgActiveSecPerQuestion: number;
  deltaFromHistoryPct: number | null;
  historyCompareBasis: 'same_exam' | 'recent_3' | null;
  badges: ExamHonorBadge[];
  strategyOneLinerZh: string;
  strategyOneLinerEn: string;

  // Release B single-source atomic facts & adaptive profile
  facts: QuestionDiagnosticFact[];
  adaptiveProfile: AdaptiveSignalProfile;
  lossReasonBreakdown: LossReasonBreakdownItem[];
  eliminationAudit: EliminationAuditSummary;
  moduleRollup: ModuleDiagnosticRow[];
  crossMatrices: {
    unitByType: CrossMatrixResult;
    difficultyTierByType: CrossMatrixResult;
  };
  rootCauseCandidates: RootCauseCandidate[];
  persistentMissQuestionIds: string[];
  persistentMissConceptIds: string[];
  topVerdicts: DiagnosticPriorityVerdict[];

  // M2: 1-10 Difficulty Ladder + Cliff Detector
  difficultyBands: DifficultyBandDiagnostic[];
  difficultyCliff: {
    detected: boolean;
    fromBand: DifficultyBand;
    toBand: DifficultyBand;
    dropPct: number;
    summaryZh: string;
    summaryEn: string;
  } | null;

  // M3: AssessmentType Breakdown (with proportional active time)
  assessmentTypes: AssessmentTypeDiagnostic[];
  weakestAssessmentType: AssessmentTypeDiagnostic | null;

  // M4: Pacing & Stamina Curve
  pacing: PacingAndStaminaDiagnostic;

  // M5: Speed x Accuracy Quadrant
  quadrants: SpeedAccuracyDiagnostic;

  // M6: Answer-Change Audit
  answerChangeAudit: AnswerChangeAuditDiagnostic;

  // M7: Metacognitive / Behavioral Certainty Calibration
  confidenceCalibration: ConfidenceCalibrationDiagnostic;

  // M8: 4D Concept-Error-Flashcard-Mastery Matrix + Deterministic 3-Step Prescription
  conceptMatrix: ConceptRemediationRow[];
  cognitiveRows: Array<{ level: CognitiveLevel; earned: number; total: number; pct: number }>;
  wrongOrWeakQuestions: CompiledQuestion[];
  prescription: {
    step1ConceptIds: string[];
    step1CardCount: number;
    step1EstimatedMin: number;
    step2TopConcepts: ConceptRemediationRow[];
    step3WeakTypeQuestionCount: number;
    step3WeakTypeCrossExamIds: string[];
  };
}

function keysEqualAsSet(a: string[] | undefined, b: string[] | undefined): boolean {
  const sa = new Set(a ?? []);
  const sb = new Set(b ?? []);
  if (sa.size !== sb.size) return false;
  for (const x of sa) if (!sb.has(x)) return false;
  return true;
}

function isResponseAnswered(resp: QuestionResponse | undefined): boolean {
  if (!resp) return false;
  if (resp.selectedKeys && resp.selectedKeys.length > 0) return true;
  if (resp.fillText && resp.fillText.trim().length > 0) return true;
  if (resp.draftText && resp.draftText.trim().length > 0) return true;
  if (resp.blankValues && Object.values(resp.blankValues).some((v) => v.trim().length > 0)) return true;
  if (resp.partDrafts && Object.values(resp.partDrafts).some((v) => v.trim().length > 0)) return true;
  if (resp.partFillValues && Object.values(resp.partFillValues).some((v) => v.trim().length > 0)) return true;
  if (
    resp.partBlankValues &&
    Object.values(resp.partBlankValues).some((m) => Object.values(m).some((v) => v.trim().length > 0))
  ) {
    return true;
  }
  if (resp.checkedRubricIds && resp.checkedRubricIds.length > 0) return true;
  if (resp.partCheckedRubricIds && Object.values(resp.partCheckedRubricIds).some((a) => a.length > 0)) return true;
  return false;
}

function computeAnswerTextLength(resp: QuestionResponse | undefined): number {
  if (!resp) return 0;
  let len = 0;
  if (resp.fillText) len += resp.fillText.trim().length;
  if (resp.draftText) len += resp.draftText.trim().length;
  if (resp.blankValues) {
    for (const v of Object.values(resp.blankValues)) len += v.trim().length;
  }
  if (resp.partDrafts) {
    for (const v of Object.values(resp.partDrafts)) len += v.trim().length;
  }
  if (resp.partFillValues) {
    for (const v of Object.values(resp.partFillValues)) len += v.trim().length;
  }
  if (resp.partBlankValues) {
    for (const m of Object.values(resp.partBlankValues)) {
      for (const v of Object.values(m)) len += v.trim().length;
    }
  }
  return len;
}

function inferFallbackPartAssessmentType(kind: string): AssessmentType {
  if (kind === 'calculation') return 'scenario_calculation';
  if (kind === 'code_trace') return 'trace_execution';
  return 'scenario_recall_definition';
}

/**
 * Resolves the exact list of questions for any historical or live ExamAttemptRecord,
 * supporting both standard exams and cross-exam custom drills via `questionRefs`.
 */
export function resolveAttemptQuestions(
  attempt: ExamAttemptRecord,
  course: CompiledCourse,
): CompiledQuestion[] {
  const byExamAndId = new Map<string, CompiledQuestion>();
  const byQuestionId = new Map<string, CompiledQuestion>();
  for (const ex of course.exams) {
    for (const q of ex.questions) {
      byExamAndId.set(`${ex.id}::${q.id}`, q);
      if (!byQuestionId.has(q.id)) byQuestionId.set(q.id, q);
    }
  }

  if (attempt.questionRefs && attempt.questionRefs.length > 0) {
    const resolved: CompiledQuestion[] = [];
    const seen = new Set<string>();
    for (const ref of attempt.questionRefs) {
      const q = byExamAndId.get(`${ref.examId}::${ref.questionId}`) ?? byQuestionId.get(ref.questionId);
      if (q && !seen.has(q.id)) {
        seen.add(q.id);
        resolved.push(q);
      }
    }
    if (resolved.length > 0) return resolved;
  }

  const directExam = course.exams.find((e) => e.id === attempt.examId);
  if (directExam && directExam.questions.length > 0) {
    return directExam.questions;
  }

  const fromResp: CompiledQuestion[] = [];
  for (const qid of Object.keys(attempt.responses ?? {})) {
    const q = byQuestionId.get(qid);
    if (q) fromResp.push(q);
  }
  return fromResp;
}

/**
 * Extracts immutable atomic per-question diagnostic facts and evaluates the
 * `AdaptiveSignalProfile` ONCE on the complete base set.
 */
export function extractQuestionFacts(input: {
  attemptId?: string;
  examId: string;
  course: CompiledCourse;
  questions: CompiledQuestion[];
  responses: Record<string, QuestionResponse>;
  getConceptStatus: (conceptId: string) => MasteryStatus;
}): {
  facts: QuestionDiagnosticFact[];
  adaptiveProfile: AdaptiveSignalProfile;
} {
  const { examId, course, questions, responses, getConceptStatus } = input;
  const attemptId = input.attemptId ?? `${examId}:live`;

  const conceptIdSet = new Set<string>();
  const facts: QuestionDiagnosticFact[] = questions.map((q, idx) => {
    const resp = responses[q.id];
    const earnedMarks = Math.max(0, resp?.earnedMarks ?? 0);
    const totalMarks = Math.max(0, q.marks);
    const lostMarks = Math.max(0, Number((totalMarks - earnedMarks).toFixed(2)));
    const isCorrect = Boolean(resp?.isCorrect);
    const answered = isResponseAnswered(resp);
    const isObj = isObjectiveType(q.type);

    const rawTimeSec = Math.max(0, Math.round(resp?.timeSpentSec ?? 0));
    const tel = resp?.telemetry;
    const activeTimeSec =
      tel && typeof tel.activeTimeSec === 'number'
        ? Math.max(0, Math.round(tel.activeTimeSec))
        : rawTimeSec;
    const idleTimeSec = tel?.idleTimeSec ?? 0;
    const estimatedSec = Math.max(15, q.estimatedSec);
    const ratio = Number((activeTimeSec / estimatedSec).toFixed(2));
    const isSlow = activeTimeSec > estimatedSec * 1.15;
    const isOverBudget = activeTimeSec > estimatedSec * 1.5;
    const isTimeSink = isOverBudget && !isCorrect;
    const quadrant: SpeedAccuracyQuadrant = isCorrect
      ? isSlow
        ? 'slow_right'
        : 'fast_right'
      : isSlow
        ? 'slow_wrong'
        : 'fast_wrong';

    const timeToFirstActionSec = tel?.timeToFirstActionSec;
    const decisionTimeSec =
      timeToFirstActionSec !== undefined
        ? Math.max(0, activeTimeSec - timeToFirstActionSec)
        : undefined;
    const visitCount = Math.max(1, tel?.visitCount ?? 1);

    const elimSeq = tel?.eliminationSequence ?? resp?.eliminatedKeys ?? [];
    const eliminatedCount = Math.max(tel?.eliminatedCount ?? 0, elimSeq.length);
    const eliminatedCorrectKey = Boolean(
      tel?.eliminatedCorrectKey ||
        (q.answer && q.answer.length > 0 && elimSeq.some((k) => q.answer!.includes(k))),
    );

    const changes = resp?.answerChanges ?? [];
    let answerChangeOutcome: QuestionDiagnosticFact['answerChangeOutcome'];
    if (changes.length > 0 && q.answer && q.answer.length > 0) {
      const initialCorrect = keysEqualAsSet(changes[0].from, q.answer);
      const finalKeys = resp?.selectedKeys ?? changes[changes.length - 1].to;
      const finalCorrect = keysEqualAsSet(finalKeys, q.answer);
      if (!initialCorrect && finalCorrect) answerChangeOutcome = 'wrong_to_right';
      else if (initialCorrect && !finalCorrect) answerChangeOutcome = 'right_to_wrong';
      else if (!initialCorrect && !finalCorrect) answerChangeOutcome = 'wrong_to_wrong';
    }

    const behavioralCertainty = inferBehavioralCertainty({
      questionType: q.type,
      isObjective: isObj,
      answered,
      answerTextLength: computeAnswerTextLength(resp),
      activeTimeSec,
      budgetSec: estimatedSec,
      eliminatedCount,
      answerChangeCount: changes.length,
      visitCount,
      optionHoverAlternations: tel?.optionHoverAlternations,
      contestedPair: tel?.contestedPair,
      zoneDwellMs: tel?.zoneDwellMs,
      inputModality: tel?.inputModality,
    });

    const isRapidGuess = behavioralCertainty === 'rapid_guess';
    const isEngaged = answered && !isRapidGuess;
    const confidence = resp?.confidence;
    const isHighRiskBlindspot = confidence === 'sure' && !isCorrect;
    const isLuckyGuess = isCorrect && (confidence === 'guess' || isRapidGuess);

    let primaryLossReason: LossReasonKey | undefined;
    if (!isCorrect) {
      if (!answered) primaryLossReason = 'unanswered';
      else if (eliminatedCorrectKey) primaryLossReason = 'eliminated_correct';
      else if (isHighRiskBlindspot || answerChangeOutcome === 'right_to_wrong') {
        primaryLossReason = 'overthought_trap';
      } else if (isTimeSink) primaryLossReason = 'time_sink';
      else if (isRapidGuess || (quadrant === 'fast_wrong' && activeTimeSec < estimatedSec * 0.65)) {
        primaryLossReason = 'rushed_mistake';
      } else primaryLossReason = 'concept_gap';
    } else if (isLuckyGuess) {
      primaryLossReason = 'lucky_guess';
    }

    const effDiff = q.difficultyScore ?? inferFallbackDifficultyScore(q.cognitiveLevel);
    const difficultyBand = getDifficultyBand(effDiff);
    const difficultyTier3 = getDifficultyTier3(effDiff);

    // Module association derived from linked concepts (deduplicated per question)
    const modSet = new Set<string>();
    for (const cid of q.conceptIds) {
      conceptIdSet.add(cid);
      const mid = course.concepts[cid]?.concept.moduleId;
      if (mid) modSet.add(mid);
    }

    // Composite part fix (P0): unannotated sub-parts inherit parent q.assessmentType
    // and activeTimeSec is conserved proportionally by part marks.
    const assessmentTypeSlices: QuestionAssessmentSlice[] = [];
    const parts = q.parts ?? [];
    const hasAnyPartAssessment = parts.some((p) => Boolean(p.assessmentType));
    if (parts.length > 0 && hasAnyPartAssessment) {
      const totalPartMarks = parts.reduce((s, p) => s + Math.max(0, p.marks), 0) || parts.length;
      for (const part of parts) {
        const partType: AssessmentType =
          part.assessmentType ?? q.assessmentType ?? inferFallbackPartAssessmentType(part.kind);
        const partEarned = Math.max(0, resp?.partEarnedMarks?.[part.id] ?? 0);
        const weight = totalPartMarks > 0 ? Math.max(0, part.marks) / totalPartMarks : 1 / parts.length;
        assessmentTypeSlices.push({
          type: partType,
          earnedMarks: partEarned,
          totalMarks: Math.max(0, part.marks),
          activeTimeSec: activeTimeSec * weight,
          missed: partEarned < part.marks - 0.001,
        });
      }
    } else if (q.assessmentType) {
      assessmentTypeSlices.push({
        type: q.assessmentType,
        earnedMarks,
        totalMarks,
        activeTimeSec,
        missed: !isCorrect,
      });
    }

    return {
      attemptId,
      examId: q.examId || examId,
      index: idx,
      questionId: q.id,
      question: q,
      response: resp,
      moduleIds: Array.from(modSet),
      conceptIds: [...q.conceptIds],
      earnedMarks,
      totalMarks,
      lostMarks,
      isCorrect,
      answered,
      isObjective: isObj,
      activeTimeSec,
      rawTimeSec,
      idleTimeSec,
      estimatedSec,
      ratio,
      isSlow,
      isOverBudget,
      isTimeSink,
      quadrant,
      timeToFirstActionSec,
      decisionTimeSec,
      visitCount,
      eliminatedCount,
      eliminatedCorrectKey,
      eliminationSequence: elimSeq,
      answerChangeCount: changes.length,
      answerChangeOutcome,
      confidence,
      behavioralCertainty,
      isRapidGuess,
      isEngaged,
      isHighRiskBlindspot,
      isLuckyGuess,
      primaryLossReason,
      difficultyScore: effDiff,
      difficultyBand,
      difficultyTier3,
      hasExplicitDifficulty: q.difficultyScore !== undefined,
      assessmentTypeSlices,
      telemetry: tel,
    };
  });

  let masteryRatedCount = 0;
  for (const cid of conceptIdSet) {
    if (getConceptStatus(cid) !== 'unassessed') masteryRatedCount++;
  }

  const adaptiveProfile = computeAdaptiveSignalProfile({
    items: facts.map((f) => ({
      isObjective: f.isObjective,
      answered: f.answered,
      hasExplicitConfidence: Boolean(f.confidence),
      hasMouseDwell: hasMouseZoneDwellData(f.telemetry),
      usedElimination: f.eliminatedCount > 0,
    })),
    masteryRatedCount,
    masteryTotalCount: conceptIdSet.size,
  });

  return { facts, adaptiveProfile };
}

/**
 * Checks whether a slice filter has any active constraint.
 */
export function hasActiveSliceFilter(filter?: DiagnosticSliceFilter): boolean {
  if (!filter) return false;
  return Boolean(
    (filter.assessmentTypes && filter.assessmentTypes.length > 0) ||
      (filter.difficultyBands && filter.difficultyBands.length > 0) ||
      (filter.difficultyTiers && filter.difficultyTiers.length > 0) ||
      (filter.moduleIds && filter.moduleIds.length > 0) ||
      (filter.conceptIds && filter.conceptIds.length > 0) ||
      (filter.lossReasons && filter.lossReasons.length > 0) ||
      (filter.behavioralCertainties && filter.behavioralCertainties.length > 0) ||
      filter.questionIndexRange ||
      filter.onlyOverBudget ||
      filter.onlyWrong ||
      (filter.searchQuery && filter.searchQuery.trim().length > 0),
  );
}

/**
 * Cross-dimension AND, within-dimension OR filtering with optional source-chart self-exclusion.
 */
export function filterQuestionFacts(
  facts: readonly QuestionDiagnosticFact[],
  filter?: DiagnosticSliceFilter,
  excludeDimension?: FilterDimensionKey,
): QuestionDiagnosticFact[] {
  if (!filter || !hasActiveSliceFilter(filter)) return [...facts];
  const qLower = filter.searchQuery?.trim().toLowerCase() ?? '';

  return facts.filter((f) => {
    if (
      excludeDimension !== 'assessmentTypes' &&
      filter.assessmentTypes &&
      filter.assessmentTypes.length > 0
    ) {
      const hit = f.assessmentTypeSlices.some((s) => filter.assessmentTypes!.includes(s.type));
      if (!hit) return false;
    }
    if (
      excludeDimension !== 'difficultyBands' &&
      filter.difficultyBands &&
      filter.difficultyBands.length > 0
    ) {
      if (!filter.difficultyBands.includes(f.difficultyBand)) return false;
    }
    if (
      excludeDimension !== 'difficultyTiers' &&
      filter.difficultyTiers &&
      filter.difficultyTiers.length > 0
    ) {
      if (!filter.difficultyTiers.includes(f.difficultyTier3)) return false;
    }
    if (
      excludeDimension !== 'moduleIds' &&
      filter.moduleIds &&
      filter.moduleIds.length > 0
    ) {
      if (!f.moduleIds.some((m) => filter.moduleIds!.includes(m))) return false;
    }
    if (
      excludeDimension !== 'conceptIds' &&
      filter.conceptIds &&
      filter.conceptIds.length > 0
    ) {
      if (!f.conceptIds.some((c) => filter.conceptIds!.includes(c))) return false;
    }
    if (
      excludeDimension !== 'lossReasons' &&
      filter.lossReasons &&
      filter.lossReasons.length > 0
    ) {
      if (!f.primaryLossReason || !filter.lossReasons.includes(f.primaryLossReason)) return false;
    }
    if (
      excludeDimension !== 'behavioralCertainties' &&
      filter.behavioralCertainties &&
      filter.behavioralCertainties.length > 0
    ) {
      if (!filter.behavioralCertainties.includes(f.behavioralCertainty)) return false;
    }
    if (excludeDimension !== 'questionIndexRange' && filter.questionIndexRange) {
      const [lo, hi] = filter.questionIndexRange;
      if (f.index < lo || f.index > hi) return false;
    }
    if (excludeDimension !== 'onlyOverBudget' && filter.onlyOverBudget) {
      if (!f.isOverBudget) return false;
    }
    if (excludeDimension !== 'onlyWrong' && filter.onlyWrong) {
      if (f.isCorrect) return false;
    }
    if (excludeDimension !== 'searchQuery' && qLower) {
      const haystack = `${f.questionId} q${f.index + 1} ${f.question.stemPlain ?? ''} ${f.conceptIds.join(' ')}`.toLowerCase();
      if (!haystack.includes(qLower)) return false;
    }
    return true;
  });
}

function computePercentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = (sortedAsc.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (idx - lo);
}

/**
 * Single-assessment-type per-question timing drill-down.
 * Strictly guards typical range [Q1, Q3] & outlier line behind N >= 6.
 */
export function computeTypeTimingDrilldown(
  facts: readonly QuestionDiagnosticFact[],
  type: AssessmentType,
): TypeTimingDrilldownResult {
  const meta = ASSESSMENT_TYPE_META[type];
  const matched: Array<{ fact: QuestionDiagnosticFact; activeSec: number; earned: number; total: number }> = [];

  for (const f of facts) {
    const slices = f.assessmentTypeSlices.filter((s) => s.type === type);
    if (slices.length === 0) continue;
    const activeSec = Math.round(slices.reduce((s, sl) => s + sl.activeTimeSec, 0));
    const earned = slices.reduce((s, sl) => s + sl.earnedMarks, 0);
    const total = slices.reduce((s, sl) => s + sl.totalMarks, 0);
    matched.push({ fact: f, activeSec, earned, total });
  }

  const times = matched.map((m) => m.activeSec).sort((a, b) => a - b);
  let typicalRange: TypeTimingDrilldownResult['typicalRange'] = null;
  if (matched.length >= 6) {
    const q1 = Math.round(computePercentile(times, 0.25));
    const med = Math.round(computePercentile(times, 0.5));
    const q3 = Math.round(computePercentile(times, 0.75));
    const iqr = Math.max(5, q3 - q1);
    typicalRange = {
      q1Sec: q1,
      medianSec: med,
      q3Sec: q3,
      outlierThresholdSec: Math.round(q3 + 1.5 * iqr),
    };
  }

  const sumEarned = matched.reduce((s, m) => s + m.earned, 0);
  const sumTotal = matched.reduce((s, m) => s + m.total, 0);
  const sumActive = matched.reduce((s, m) => s + m.activeSec, 0);
  const sumBudget = matched.reduce((s, m) => s + m.fact.estimatedSec, 0);

  return {
    type,
    labelZh: meta.labelZh,
    labelEn: meta.labelEn,
    items: matched.map((m) => ({
      index: m.fact.index,
      questionId: m.fact.questionId,
      activeSec: m.activeSec,
      budgetSec: m.fact.estimatedSec,
      isCorrect: m.earned >= m.total - 0.001 && m.total > 0,
      answered: m.fact.answered,
      isOutlier: typicalRange ? m.activeSec > typicalRange.outlierThresholdSec : m.fact.isOverBudget,
      primaryLossReason: m.fact.primaryLossReason,
    })),
    avgActiveSec: matched.length > 0 ? Math.round(sumActive / matched.length) : 0,
    avgBudgetSec: matched.length > 0 ? Math.round(sumBudget / matched.length) : 0,
    accuracyPct: sumTotal > 0 ? Math.round((sumEarned / sumTotal) * 100) : 0,
    typicalRange,
  };
}

/**
 * Single-concept longitudinal score trajectory across all completed course attempts.
 */
export function computeConceptLongitudinalHistory(
  conceptId: string,
  attempts: readonly ExamAttemptRecord[],
  course: CompiledCourse,
): ConceptLongitudinalPoint[] {
  const sorted = [...attempts]
    .filter((a) => a.courseId === course.meta.id && a.totalMarks > 0)
    .sort((a, b) => Date.parse(a.finishedAt ?? a.startedAt) - Date.parse(b.finishedAt ?? b.startedAt));

  const points: ConceptLongitudinalPoint[] = [];
  for (const attempt of sorted) {
    const qs = resolveAttemptQuestions(attempt, course).filter((q) =>
      q.conceptIds.includes(conceptId),
    );
    if (qs.length === 0) continue;
    let earned = 0;
    let total = 0;
    let activeSum = 0;
    for (const q of qs) {
      const r = attempt.responses[q.id];
      earned += Math.max(0, r?.earnedMarks ?? 0);
      total += Math.max(0, q.marks);
      activeSum += Math.max(0, Math.round(r?.telemetry?.activeTimeSec ?? r?.timeSpentSec ?? 0));
    }
    const examTitle =
      attempt.title || course.exams.find((e) => e.id === attempt.examId)?.title || attempt.examId;
    points.push({
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitle,
      dateIso: attempt.finishedAt ?? attempt.startedAt,
      scorePct: total > 0 ? Math.round((earned / total) * 100) : 0,
      earnedMarks: Number(earned.toFixed(2)),
      totalMarks: Number(total.toFixed(2)),
      questionCount: qs.length,
      avgActiveSec: Math.round(activeSum / qs.length),
    });
  }
  return points;
}

/**
 * Aggregates any subset of atomic `QuestionDiagnosticFact[]` with strict Kimball Measure Additivity.
 * All ratios (scorePct, trueMasteryPct, engagedRatePct, accuracyPct, avgActiveSec) are recomputed
 * from atomic sums after slicing; multi-concept roll-ups strictly deduplicate by (attemptId, questionId).
 */
export function aggregateDiagnostics(input: {
  examId: string;
  currentAttemptId?: string;
  title: string;
  course: CompiledCourse;
  facts: readonly QuestionDiagnosticFact[];
  adaptiveProfile: AdaptiveSignalProfile;
  elapsedSec: number;
  passingPercent: number;
  previousAttempts?: ExamAttemptRecord[];
  getConceptStatus: (conceptId: string) => MasteryStatus;
  fsrsCards: StoredFsrsCard[];
  nowMs?: number;
  baseQuestionCount?: number;
}): ExamDiagnosticsReport {
  const {
    examId,
    currentAttemptId,
    title,
    course,
    facts,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    previousAttempts = [],
    getConceptStatus,
    fsrsCards,
  } = input;
  const nowMs = input.nowMs ?? Date.now();
  const baseQuestionCount = input.baseQuestionCount ?? facts.length;

  const questionCount = facts.length;
  const answeredCount = facts.filter((f) => f.answered).length;
  const unansweredCount = questionCount - answeredCount;
  const engagedCount = facts.filter((f) => f.isEngaged).length;

  const totalMarks = Number(facts.reduce((s, f) => s + f.totalMarks, 0).toFixed(2));
  const earnedMarks = Number(facts.reduce((s, f) => s + f.earnedMarks, 0).toFixed(2));
  const trueMasteryMarks = facts.reduce((s, f) => s + (f.isLuckyGuess ? 0 : f.earnedMarks), 0);

  const scorePct = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
  const trueMasteryPct = totalMarks > 0 ? Math.round((trueMasteryMarks / totalMarks) * 100) : 0;
  const engagedRatePct = questionCount > 0 ? Math.round((engagedCount / questionCount) * 100) : 0;
  const correctCount = facts.filter((f) => f.isCorrect).length;
  const accuracyPct = questionCount > 0 ? Math.round((correctCount / questionCount) * 100) : 0;
  const passed = scorePct >= passingPercent;
  const deltaFromPassing = scorePct - passingPercent;

  const totalActiveSec = facts.reduce((s, f) => s + f.activeTimeSec, 0);
  const totalIdleSec = facts.reduce((s, f) => s + f.idleTimeSec, 0);
  const sumEstimatedSec = facts.reduce((s, f) => s + f.estimatedSec, 0);
  const avgSecPerQuestion = questionCount > 0 ? Math.round(elapsedSec / questionCount) : 0;
  const avgActiveSecPerQuestion = questionCount > 0 ? Math.round(totalActiveSec / questionCount) : 0;

  // Historical comparison: exclude current attempt and exclude custom drills from baseline trend
  const completedPrev = previousAttempts
    .filter(
      (a) =>
        a.courseId === course.meta.id &&
        a.totalMarks > 0 &&
        !a.isCustomDrill &&
        (!currentAttemptId || a.id !== currentAttemptId),
    )
    .sort((a, b) => Date.parse(b.finishedAt ?? b.startedAt) - Date.parse(a.finishedAt ?? a.startedAt));
  const sameExamPrev = completedPrev.filter((a) => a.examId === examId);
  let deltaFromHistoryPct: number | null = null;
  let historyCompareBasis: 'same_exam' | 'recent_3' | null = null;
  if (sameExamPrev.length > 0) {
    const prev = sameExamPrev[0];
    const prevPct = Math.round((prev.earnedMarks / prev.totalMarks) * 100);
    deltaFromHistoryPct = scorePct - prevPct;
    historyCompareBasis = 'same_exam';
  } else if (completedPrev.length > 0) {
    const recent = completedPrev.slice(0, 3);
    const avgPrevPct = Math.round(
      recent.reduce((s, a) => s + (a.earnedMarks / a.totalMarks) * 100, 0) / recent.length,
    );
    deltaFromHistoryPct = scorePct - avgPrevPct;
    historyCompareBasis = 'recent_3';
  }

  // Persistent miss detection across previous attempts + current facts (>= 2 attempts missed)
  const questionMissAttemptSet = new Map<string, Set<string>>();
  const conceptMissAttemptSet = new Map<string, Set<string>>();
  const addMissRecord = (attemptKey: string, qid: string, cids: readonly string[]) => {
    let qSet = questionMissAttemptSet.get(qid);
    if (!qSet) {
      qSet = new Set();
      questionMissAttemptSet.set(qid, qSet);
    }
    qSet.add(attemptKey);
    for (const cid of cids) {
      let cSet = conceptMissAttemptSet.get(cid);
      if (!cSet) {
        cSet = new Set();
        conceptMissAttemptSet.set(cid, cSet);
      }
      cSet.add(attemptKey);
    }
  };
  for (const prev of previousAttempts) {
    if (prev.courseId !== course.meta.id) continue;
    if (currentAttemptId && prev.id === currentAttemptId) continue;
    const prevQs = resolveAttemptQuestions(prev, course);
    for (const q of prevQs) {
      const r = prev.responses[q.id];
      if (r && r.isCorrect === false) {
        addMissRecord(prev.id, q.id, q.conceptIds);
      }
    }
  }
  for (const f of facts) {
    if (!f.isCorrect) {
      addMissRecord(f.attemptId, f.questionId, f.conceptIds);
    }
  }
  const persistentMissQuestionIds = facts
    .filter((f) => !f.isCorrect && (questionMissAttemptSet.get(f.questionId)?.size ?? 0) >= 2)
    .map((f) => f.questionId);
  const persistentMissConceptIds = Array.from(conceptMissAttemptSet.entries())
    .filter(([, attemptsSet]) => attemptsSet.size >= 2)
    .map(([cid]) => cid);

  // Accumulators
  const bandAcc = new Map<
    DifficultyBand,
    { count: number; correct: number; earned: number; total: number; timeSec: number; explicitCount: number }
  >();
  for (const b of DIFFICULTY_BAND_ORDER) {
    bandAcc.set(b, { count: 0, correct: 0, earned: 0, total: 0, timeSec: 0, explicitCount: 0 });
  }

  const typeAcc = new Map<
    AssessmentType,
    {
      questionIds: string[];
      wrongQuestionIds: string[];
      earned: number;
      total: number;
      activeTimeSec: number;
      budgetSec: number;
    }
  >();
  const cogAcc = new Map<CognitiveLevel, { earned: number; total: number }>();

  const pacingPoints: PacingPoint[] = [];
  const quadrantCounts: Record<SpeedAccuracyQuadrant, number> = {
    fast_right: 0,
    slow_right: 0,
    fast_wrong: 0,
    slow_wrong: 0,
  };
  const quadrantIds: Record<SpeedAccuracyQuadrant, string[]> = {
    fast_right: [],
    slow_right: [],
    fast_wrong: [],
    slow_wrong: [],
  };

  let totalChanges = 0;
  let questionsChanged = 0;
  let wrongToRight = 0;
  let rightToWrong = 0;
  let wrongToWrong = 0;

  const confMatrix: Record<ConfidenceLevel, { right: number; wrong: number }> = {
    sure: { right: 0, wrong: 0 },
    unsure: { right: 0, wrong: 0 },
    guess: { right: 0, wrong: 0 },
  };
  const unratedConf = { right: 0, wrong: 0 };
  const behavioralMatrix: Record<BehavioralCertainty, { right: number; wrong: number }> = {
    decisive: { right: 0, wrong: 0 },
    hesitant: { right: 0, wrong: 0 },
    stalled: { right: 0, wrong: 0 },
    rapid_guess: { right: 0, wrong: 0 },
    unanswered: { right: 0, wrong: 0 },
  };
  const highRiskBlindspots: string[] = [];
  const luckyGuesses: string[] = [];
  const wrongOrWeakQuestions: CompiledQuestion[] = [];

  const lossReasonAcc = new Map<LossReasonKey, { count: number; lostMarks: number; questionIds: string[] }>();
  for (const key of LOSS_REASON_ORDER) {
    lossReasonAcc.set(key, { count: 0, lostMarks: 0, questionIds: [] });
  }

  let elimUsedCount = 0;
  let elimUsedCorrect = 0;
  let elimUnusedObjCount = 0;
  let elimUnusedObjCorrect = 0;
  let totalEliminations = 0;
  const eliminatedCorrectQuestionIds: string[] = [];

  // Module roll-up with strict distinct (attemptId, questionId) deduplication (Zero Fan-Trap)
  const moduleAcc = new Map<
    string,
    {
      seenQuestions: Set<string>;
      wrongCount: number;
      earned: number;
      total: number;
      activeSec: number;
      conceptIds: Set<string>;
    }
  >();

  // Cross-matrices accumulators (Unit x Type, DifficultyTier3 x Type)
  const unitTypeAcc = new Map<string, Map<AssessmentType, { seen: Set<string>; earned: number; total: number; activeSec: number }>>();
  const tierTypeAcc = new Map<DifficultyTier3, Map<AssessmentType, { seen: Set<string>; earned: number; total: number; activeSec: number }>>();

  const conceptAcc = new Map<
    string,
    {
      earned: number;
      total: number;
      activeSec: number;
      questionIds: string[];
      missedQuestionIds: string[];
      highRiskCount: number;
      slowWrongCount: number;
      fastWrongCount: number;
      luckyGuessCount: number;
      timeSinkCount: number;
      eliminatedCorrectCount: number;
      sampleMistake?: ConceptRemediationRow['sampleMistake'];
    }
  >();

  for (const f of facts) {
    const bEntry = bandAcc.get(f.difficultyBand)!;
    bEntry.count++;
    if (f.isCorrect) bEntry.correct++;
    bEntry.earned += f.earnedMarks;
    bEntry.total += f.totalMarks;
    bEntry.timeSec += f.activeTimeSec;
    if (f.hasExplicitDifficulty) bEntry.explicitCount++;

    // Assessment type aggregation (conserves proportional time & sub-part marks)
    const totalSliceMarks = f.assessmentTypeSlices.reduce((s, sl) => s + sl.totalMarks, 0);
    for (const slice of f.assessmentTypeSlices) {
      const cur = typeAcc.get(slice.type) ?? {
        questionIds: [],
        wrongQuestionIds: [],
        earned: 0,
        total: 0,
        activeTimeSec: 0,
        budgetSec: 0,
      };
      if (!cur.questionIds.includes(f.questionId)) cur.questionIds.push(f.questionId);
      if (slice.missed && !cur.wrongQuestionIds.includes(f.questionId)) {
        cur.wrongQuestionIds.push(f.questionId);
      }
      cur.earned += slice.earnedMarks;
      cur.total += slice.totalMarks;
      cur.activeTimeSec += slice.activeTimeSec;
      const weight =
        totalSliceMarks > 0
          ? slice.totalMarks / totalSliceMarks
          : 1 / Math.max(1, f.assessmentTypeSlices.length);
      cur.budgetSec += f.estimatedSec * weight;
      typeAcc.set(slice.type, cur);

      // DifficultyTier3 x AssessmentType
      let tRow = tierTypeAcc.get(f.difficultyTier3);
      if (!tRow) {
        tRow = new Map();
        tierTypeAcc.set(f.difficultyTier3, tRow);
      }
      let tCell = tRow.get(slice.type);
      if (!tCell) {
        tCell = { seen: new Set(), earned: 0, total: 0, activeSec: 0 };
        tRow.set(slice.type, tCell);
      }
      tCell.seen.add(`${f.attemptId}::${f.questionId}`);
      tCell.earned += slice.earnedMarks;
      tCell.total += slice.totalMarks;
      tCell.activeSec += slice.activeTimeSec;

      // Unit x AssessmentType (deduped question count by attemptId::questionId; accumulates every composite sub-part slice)
      for (const mid of f.moduleIds) {
        let uRow = unitTypeAcc.get(mid);
        if (!uRow) {
          uRow = new Map();
          unitTypeAcc.set(mid, uRow);
        }
        let uCell = uRow.get(slice.type);
        if (!uCell) {
          uCell = { seen: new Set(), earned: 0, total: 0, activeSec: 0 };
          uRow.set(slice.type, uCell);
        }
        uCell.seen.add(`${f.attemptId}::${f.questionId}`);
        uCell.earned += slice.earnedMarks;
        uCell.total += slice.totalMarks;
        uCell.activeSec += slice.activeTimeSec;
      }
    }

    const cog = cogAcc.get(f.question.cognitiveLevel) ?? { earned: 0, total: 0 };
    cog.earned += f.earnedMarks;
    cog.total += f.totalMarks;
    cogAcc.set(f.question.cognitiveLevel, cog);

    pacingPoints.push({
      index: f.index,
      questionId: f.questionId,
      actualSec: f.activeTimeSec,
      rawSec: f.rawTimeSec,
      idleSec: f.idleTimeSec,
      estimatedSec: f.estimatedSec,
      ratio: f.ratio,
      isCorrect: f.isCorrect,
      answered: f.answered,
      isOverBudget: f.isOverBudget,
      isTimeSink: f.isTimeSink,
      quadrant: f.quadrant,
      confidence: f.confidence,
      behavioralCertainty: f.behavioralCertainty,
      difficultyScore: f.difficultyScore,
      timeToFirstActionSec: f.timeToFirstActionSec,
      decisionTimeSec: f.decisionTimeSec,
    });

    quadrantCounts[f.quadrant]++;
    quadrantIds[f.quadrant].push(f.questionId);

    if (f.answerChangeCount > 0) {
      totalChanges += f.answerChangeCount;
      questionsChanged++;
      if (f.answerChangeOutcome === 'wrong_to_right') wrongToRight++;
      else if (f.answerChangeOutcome === 'right_to_wrong') rightToWrong++;
      else if (f.answerChangeOutcome === 'wrong_to_wrong') wrongToWrong++;
    }

    if (f.confidence === 'sure' || f.confidence === 'unsure' || f.confidence === 'guess') {
      if (f.isCorrect) confMatrix[f.confidence].right++;
      else confMatrix[f.confidence].wrong++;
    } else {
      if (f.isCorrect) unratedConf.right++;
      else unratedConf.wrong++;
    }
    if (f.isCorrect) behavioralMatrix[f.behavioralCertainty].right++;
    else behavioralMatrix[f.behavioralCertainty].wrong++;

    if (f.isHighRiskBlindspot) highRiskBlindspots.push(f.questionId);
    if (f.isLuckyGuess) luckyGuesses.push(f.questionId);

    if (f.primaryLossReason) {
      const lr = lossReasonAcc.get(f.primaryLossReason)!;
      lr.count++;
      lr.lostMarks = Number((lr.lostMarks + f.lostMarks).toFixed(2));
      lr.questionIds.push(f.questionId);
    }

    if (f.isObjective && f.answered) {
      if (f.eliminatedCount > 0) {
        elimUsedCount++;
        totalEliminations += f.eliminatedCount;
        if (f.isCorrect) elimUsedCorrect++;
        if (f.eliminatedCorrectKey) eliminatedCorrectQuestionIds.push(f.questionId);
      } else {
        elimUnusedObjCount++;
        if (f.isCorrect) elimUnusedObjCorrect++;
      }
    }

    if (!f.isCorrect || f.confidence === 'guess' || f.isLuckyGuess || f.response?.flagged) {
      wrongOrWeakQuestions.push(f.question);
    }

    // Distinct-question module roll-up (Zero Fan-Trap)
    const distinctQKey = `${f.attemptId}::${f.questionId}`;
    for (const mid of f.moduleIds) {
      let mEntry = moduleAcc.get(mid);
      if (!mEntry) {
        mEntry = {
          seenQuestions: new Set(),
          wrongCount: 0,
          earned: 0,
          total: 0,
          activeSec: 0,
          conceptIds: new Set(),
        };
        moduleAcc.set(mid, mEntry);
      }
      if (!mEntry.seenQuestions.has(distinctQKey)) {
        mEntry.seenQuestions.add(distinctQKey);
        mEntry.earned += f.earnedMarks;
        mEntry.total += f.totalMarks;
        mEntry.activeSec += f.activeTimeSec;
        if (!f.isCorrect) mEntry.wrongCount++;
      }
      for (const cid of f.conceptIds) {
        if (course.concepts[cid]?.concept.moduleId === mid) {
          mEntry.conceptIds.add(cid);
        }
      }
    }

    // Concept aggregation
    for (const cid of f.conceptIds) {
      const cAcc = conceptAcc.get(cid) ?? {
        earned: 0,
        total: 0,
        activeSec: 0,
        questionIds: [],
        missedQuestionIds: [],
        highRiskCount: 0,
        slowWrongCount: 0,
        fastWrongCount: 0,
        luckyGuessCount: 0,
        timeSinkCount: 0,
        eliminatedCorrectCount: 0,
      };
      cAcc.earned += f.earnedMarks;
      cAcc.total += f.totalMarks;
      cAcc.activeSec += f.activeTimeSec;
      cAcc.questionIds.push(f.questionId);
      if (!f.isCorrect) {
        cAcc.missedQuestionIds.push(f.questionId);
        if (!cAcc.sampleMistake) {
          cAcc.sampleMistake = {
            questionId: f.questionId,
            questionIndex: f.index,
            selectedKeys: f.response?.selectedKeys,
            timeSpentSec: f.activeTimeSec,
          };
        }
      }
      if (f.isHighRiskBlindspot) cAcc.highRiskCount++;
      if (f.quadrant === 'slow_wrong') cAcc.slowWrongCount++;
      if (f.quadrant === 'fast_wrong') cAcc.fastWrongCount++;
      if (f.isLuckyGuess) cAcc.luckyGuessCount++;
      if (f.isTimeSink) cAcc.timeSinkCount++;
      if (f.eliminatedCorrectKey) cAcc.eliminatedCorrectCount++;
      conceptAcc.set(cid, cAcc);
    }
  }

  // M2: Difficulty bands & cliff detection
  const difficultyBands: DifficultyBandDiagnostic[] = DIFFICULTY_BAND_ORDER.map((band) => {
    const meta = DIFFICULTY_BAND_META[band];
    const acc = bandAcc.get(band)!;
    return {
      band,
      rangeLabel: meta.rangeLabel,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      questionCount: acc.count,
      correctCount: acc.correct,
      earnedMarks: Number(acc.earned.toFixed(2)),
      totalMarks: Number(acc.total.toFixed(2)),
      accuracyPct: acc.count > 0 ? Math.round((acc.correct / acc.count) * 100) : 0,
      avgTimeSec: acc.count > 0 ? Math.round(acc.timeSec / acc.count) : 0,
      hasExplicitScores: acc.explicitCount > 0,
    };
  }).filter((b) => b.questionCount > 0);

  let difficultyCliff: ExamDiagnosticsReport['difficultyCliff'] = null;
  for (let i = 0; i < difficultyBands.length - 1; i++) {
    const curr = difficultyBands[i];
    const next = difficultyBands[i + 1];
    const drop = curr.accuracyPct - next.accuracyPct;
    if (curr.questionCount >= 1 && next.questionCount >= 1 && drop >= 25) {
      if (!difficultyCliff || drop > difficultyCliff.dropPct) {
        difficultyCliff = {
          detected: true,
          fromBand: curr.band,
          toBand: next.band,
          dropPct: drop,
          summaryZh: `正确率在「${curr.rangeLabel} ${curr.labelZh} (${curr.accuracyPct}%) → ${next.rangeLabel} ${next.labelZh} (${next.accuracyPct}%)」骤降 ${drop} 个百分点`,
          summaryEn: `Accuracy drops -${drop}pt from ${curr.rangeLabel} ${curr.labelEn} (${curr.accuracyPct}%) to ${next.rangeLabel} ${next.labelEn} (${next.accuracyPct}%)`,
        };
      }
    }
  }

  // M3: AssessmentType breakdown (conserving active time)
  const totalLostMarks = Math.max(0, totalMarks - earnedMarks);
  const assessmentTypes: AssessmentTypeDiagnostic[] = Array.from(typeAcc.entries())
    .map(([type, acc]) => {
      const meta = ASSESSMENT_TYPE_META[type];
      const lostMarks = Math.max(0, Number((acc.total - acc.earned).toFixed(2)));
      const qCount = Math.max(1, acc.questionIds.length);
      const avgActiveSec = Math.round(acc.activeTimeSec / qCount);
      const avgBudgetSec = Math.round(acc.budgetSec / qCount);
      return {
        type,
        labelZh: meta.labelZh,
        labelEn: meta.labelEn,
        shortZh: meta.shortZh,
        shortEn: meta.shortEn,
        questionCount: acc.questionIds.length,
        questionIds: acc.questionIds,
        wrongQuestionIds: acc.wrongQuestionIds,
        earnedMarks: Number(acc.earned.toFixed(2)),
        totalMarks: Number(acc.total.toFixed(2)),
        accuracyPct: acc.total > 0 ? Math.round((acc.earned / acc.total) * 100) : 0,
        lostMarks,
        lostSharePct: totalLostMarks > 0 ? Math.round((lostMarks / totalLostMarks) * 100) : 0,
        totalActiveSec: Math.round(acc.activeTimeSec),
        avgActiveSec,
        avgBudgetSec,
        timeBudgetRatio: avgBudgetSec > 0 ? Number((avgActiveSec / avgBudgetSec).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.lostMarks - a.lostMarks);

  const weakestAssessmentType =
    assessmentTypes.find((t) => t.lostMarks > 0) ?? assessmentTypes[0] ?? null;

  // Build Cross-Matrices (Unit x Type, DifficultyTier3 x Type); strictly null for empty cells
  const activeTypeCols = assessmentTypes.map((t) => ({
    id: t.type,
    labelZh: t.shortZh,
    labelEn: t.shortEn,
  }));
  const crossMatrixEnabled = baseQuestionCount >= 15 && activeTypeCols.length >= 2;

  const moduleRollup: ModuleDiagnosticRow[] = Array.from(moduleAcc.entries())
    .map(([moduleId, acc]) => {
      const mod = course.modules.find((m) => m.meta.id === moduleId);
      const qCount = acc.seenQuestions.size;
      const scorePctMod = acc.total > 0 ? Math.round((acc.earned / acc.total) * 100) : 0;
      const cIds = Array.from(acc.conceptIds);
      let ratedSum = 0;
      let ratedCount = 0;
      for (const cid of cIds) {
        const st = getConceptStatus(cid);
        if (st !== 'unassessed') {
          ratedSum += masteryToScore(st) * 20;
          ratedCount++;
        }
      }
      return {
        moduleId,
        week: mod?.meta.week ?? null,
        titleZh: mod?.meta.title.zh ?? moduleId,
        titleEn: mod?.meta.title.en ?? mod?.meta.title.zh ?? moduleId,
        questionCount: qCount,
        wrongCount: acc.wrongCount,
        earnedMarks: Number(acc.earned.toFixed(2)),
        totalMarks: Number(acc.total.toFixed(2)),
        scorePct: scorePctMod,
        gapScore: Math.max(0, 100 - scorePctMod),
        avgActiveSec: qCount > 0 ? Math.round(acc.activeSec / qCount) : 0,
        masteryScore: ratedCount > 0 ? Math.round(ratedSum / ratedCount) : 0,
        masteryRatedCount: ratedCount,
        conceptCount: cIds.length,
        conceptIds: cIds,
      };
    })
    .sort((a, b) => b.gapScore - a.gapScore || (a.week ?? 99) - (b.week ?? 99));

  const unitRows = moduleRollup.map((m) => ({
    id: m.moduleId,
    labelZh: m.week != null ? `第${m.week}周 · ${m.titleZh}` : m.titleZh,
    labelEn: m.week != null ? `W${m.week} · ${m.titleEn}` : m.titleEn,
  }));
  const unitCells: Record<string, Record<string, CrossMatrixCell | null>> = {};
  for (const row of unitRows) {
    unitCells[row.id] = {};
    const rowMap = unitTypeAcc.get(row.id);
    for (const col of activeTypeCols) {
      const cell = rowMap?.get(col.id);
      if (!cell || cell.seen.size === 0 || cell.total <= 0) {
        unitCells[row.id][col.id] = null;
      } else {
        unitCells[row.id][col.id] = {
          questionCount: cell.seen.size,
          earnedMarks: Number(cell.earned.toFixed(2)),
          totalMarks: Number(cell.total.toFixed(2)),
          scorePct: Math.round((cell.earned / cell.total) * 100),
          avgActiveSec: Math.round(cell.activeSec / cell.seen.size),
        };
      }
    }
  }

  const tierRows = DIFFICULTY_TIER3_ORDER.map((tid) => ({
    id: tid,
    labelZh: `${DIFFICULTY_TIER3_META[tid].labelZh} (${DIFFICULTY_TIER3_META[tid].rangeLabel})`,
    labelEn: `${DIFFICULTY_TIER3_META[tid].labelEn} (${DIFFICULTY_TIER3_META[tid].rangeLabel})`,
  }));
  const tierCells: Record<string, Record<string, CrossMatrixCell | null>> = {};
  for (const row of tierRows) {
    tierCells[row.id] = {};
    const rowMap = tierTypeAcc.get(row.id as DifficultyTier3);
    for (const col of activeTypeCols) {
      const cell = rowMap?.get(col.id);
      if (!cell || cell.seen.size === 0 || cell.total <= 0) {
        tierCells[row.id][col.id] = null;
      } else {
        tierCells[row.id][col.id] = {
          questionCount: cell.seen.size,
          earnedMarks: Number(cell.earned.toFixed(2)),
          totalMarks: Number(cell.total.toFixed(2)),
          scorePct: Math.round((cell.earned / cell.total) * 100),
          avgActiveSec: Math.round(cell.activeSec / cell.seen.size),
        };
      }
    }
  }

  // M4: Pacing & stamina thirds
  const thirdSize = Math.max(1, Math.ceil(pacingPoints.length / 3));
  const sliceAccPct = (pts: PacingPoint[]) =>
    pts.length > 0 ? Math.round((pts.filter((p) => p.isCorrect).length / pts.length) * 100) : 0;
  const earlyPts = pacingPoints.slice(0, thirdSize);
  const midPts = pacingPoints.slice(thirdSize, thirdSize * 2);
  const latePts = pacingPoints.slice(thirdSize * 2);
  const earlyAccuracyPct = sliceAccPct(earlyPts);
  const midAccuracyPct = sliceAccPct(midPts);
  const lateAccuracyPct = sliceAccPct(latePts);
  const endCollapseDetected =
    pacingPoints.length >= 6 && latePts.length >= 2 && earlyAccuracyPct - lateAccuracyPct >= 20;
  const timeSinks = pacingPoints
    .filter((p) => p.isTimeSink)
    .sort((a, b) => b.actualSec - a.actualSec);
  const paceDeviationPct =
    sumEstimatedSec > 0
      ? Math.round(((totalActiveSec - sumEstimatedSec) / sumEstimatedSec) * 100)
      : 0;

  // M6: Answer-change verdict
  const netGainQuestions = wrongToRight - rightToWrong;
  let answerChangeVerdictZh = '本场无改答案记录，作答决断干脆。';
  let answerChangeVerdictEn = 'No answer changes recorded this attempt.';
  if (totalChanges > 0) {
    if (rightToWrong > wrongToRight) {
      answerChangeVerdictZh = `本场 ${questionsChanged} 题修改答案，其中 ${rightToWrong} 次把对改错（净损 ${Math.abs(netGainQuestions)} 题）。无确凿反证时建议相信第一判断。`;
      answerChangeVerdictEn = `${questionsChanged} changed item(s) with ${rightToWrong} right-to-wrong reversals (net ${netGainQuestions}). Trust your first judgment unless you find concrete counter-evidence.`;
    } else if (wrongToRight > rightToWrong) {
      answerChangeVerdictZh = `本场复核有效救回 ${wrongToRight} 题（净增 +${netGainQuestions} 题），检查习惯正在稳定提分。`;
      answerChangeVerdictEn = `Reviewing saved ${wrongToRight} item(s) (net +${netGainQuestions}). Keep your structured verification pass.`;
    } else {
      answerChangeVerdictZh = `本场修改答案 ${questionsChanged} 题（错改对 ${wrongToRight} / 对改错 ${rightToWrong} / 错改错 ${wrongToWrong}），收益持平。`;
      answerChangeVerdictEn = `${questionsChanged} item(s) changed (${wrongToRight} W→R, ${rightToWrong} R→W, ${wrongToWrong} W→W), net neutral.`;
    }
  }

  // M7: Plain-language confidence / behavioral calibration note
  let calibrationNoteZh: string;
  let calibrationNoteEn: string;
  if (adaptiveProfile.explicitConfidenceTier === 'degraded') {
    const decisiveWrong = behavioralMatrix.decisive.wrong;
    const rapidRight = behavioralMatrix.rapid_guess.right;
    calibrationNoteZh =
      decisiveWrong > 0
        ? `你未手动标注把握度，系统依据答题节奏识别出 ${decisiveWrong} 道「果断作答却答错」的题目，建议优先核对概念边界。`
        : rapidRight > 0
          ? `你未手动标注把握度，系统依据作答节奏发现 ${rapidRight} 道快速猜对题，建议加入闪卡巩固。`
          : '你未手动标注把握度，系统已基于答题用时与改选记录自动分析作答稳定性。';
    calibrationNoteEn =
      decisiveWrong > 0
        ? `No manual confidence tags were set; based on pacing and edits, ${decisiveWrong} decisive answer(s) were incorrect—review those concept boundaries first.`
        : rapidRight > 0
          ? `No manual confidence tags were set; ${rapidRight} rushed guess(es) landed correct—reinforce them with flashcards.`
          : 'No manual confidence tags were set; pacing and edit signals were used to analyze answer stability.';
  } else if (highRiskBlindspots.length > 0) {
    calibrationNoteZh = `发现 ${highRiskBlindspots.length} 道「自认为确定却答错」的盲区题，以及 ${luckyGuesses.length} 道蒙对题，优先复盘提分最快。`;
    calibrationNoteEn = `${highRiskBlindspots.length} blindspot(s) (marked Confident yet wrong) and ${luckyGuesses.length} lucky guess(es) deserve immediate review.`;
  } else if (luckyGuesses.length > 0) {
    calibrationNoteZh = `没有「确定却错」的盲区，但有 ${luckyGuesses.length} 道题靠蒙答对，建议加入闪卡防止考场失手。`;
    calibrationNoteEn = `Zero overconfident misses, but ${luckyGuesses.length} lucky guess(es) should be reinforced in flashcards.`;
  } else {
    calibrationNoteZh = '自我判断非常准确：你标为「确定」的题目全部答对。';
    calibrationNoteEn = 'Accurate self-judgment: every item marked Confident was answered correctly.';
  }

  // M8: Concept Remediation Matrix
  const conceptMatrix: ConceptRemediationRow[] = Array.from(conceptAcc.entries())
    .map(([conceptId, acc]) => {
      const concept = course.concepts[conceptId]?.concept;
      const masteryStatus = getConceptStatus(conceptId);
      const linkedCards = fsrsCards.filter((c) => c.conceptId === conceptId);
      const dueCardCount = linkedCards.filter((c) => c.dueAt <= nowMs).length;
      const totalCardLapses = linkedCards.reduce((s, c) => s + c.lapses, 0);
      const persistentMissAttempts = conceptMissAttemptSet.get(conceptId)?.size ?? 0;
      const priority = Number(
        (
          3 * acc.highRiskCount +
          2.5 * acc.eliminatedCorrectCount +
          2 * acc.slowWrongCount +
          1.5 * acc.fastWrongCount +
          1 * acc.luckyGuessCount +
          1.5 * acc.timeSinkCount +
          (persistentMissAttempts >= 2 ? 2 : 0)
        ).toFixed(2),
      );
      const cScorePct = acc.total > 0 ? Math.round((acc.earned / acc.total) * 100) : 0;
      return {
        conceptId,
        titleEn: concept?.titleEn ?? conceptId,
        titleZh: concept?.titleZh ?? conceptId,
        moduleId: concept?.moduleId,
        earnedMarks: Number(acc.earned.toFixed(2)),
        totalMarks: Number(acc.total.toFixed(2)),
        scorePct: cScorePct,
        gapScore: Math.max(0, 100 - cScorePct),
        masteryStatus,
        masteryScore: masteryToScore(masteryStatus) * 20,
        missedQuestionIds: acc.missedQuestionIds,
        questionIds: acc.questionIds,
        avgActiveSec: acc.questionIds.length > 0 ? Math.round(acc.activeSec / acc.questionIds.length) : 0,
        highRiskCount: acc.highRiskCount,
        slowWrongCount: acc.slowWrongCount,
        fastWrongCount: acc.fastWrongCount,
        luckyGuessCount: acc.luckyGuessCount,
        timeSinkCount: acc.timeSinkCount,
        eliminatedCorrectCount: acc.eliminatedCorrectCount,
        persistentMissAttempts,
        remediationPriority: priority,
        linkedCardCount: linkedCards.length,
        dueCardCount,
        totalCardLapses,
        sampleMistake: acc.sampleMistake,
      };
    })
    .sort((a, b) => b.remediationPriority - a.remediationPriority || a.scorePct - b.scorePct);

  const conceptScoreMap = new Map(conceptMatrix.map((c) => [c.conceptId, c.scorePct]));

  // Cycle-safe DAG Root-Cause Propagation (reuses computeCourseTopology, visited-set reverse BFS depth <= 3)
  const topology = computeCourseTopology(course);
  const missedConceptIds = conceptMatrix
    .filter((c) => c.missedQuestionIds.length > 0 || c.scorePct < 75)
    .map((c) => c.conceptId);
  const upstreamImpact = new Map<string, Set<string>>();

  for (const missedCid of missedConceptIds) {
    const visited = new Set<string>([missedCid]);
    const queue: Array<{ id: string; depth: number }> = [{ id: missedCid, depth: 0 }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.depth >= 3) continue;
      const parents = topology.directParents.get(cur.id) ?? [];
      for (const pid of parents) {
        if (visited.has(pid)) continue;
        visited.add(pid);
        let impactSet = upstreamImpact.get(pid);
        if (!impactSet) {
          impactSet = new Set();
          upstreamImpact.set(pid, impactSet);
        }
        impactSet.add(missedCid);
        queue.push({ id: pid, depth: cur.depth + 1 });
      }
    }
  }

  const rootCauseCandidates: RootCauseCandidate[] = Array.from(upstreamImpact.entries())
    .map(([cid, downstreamSet]) => {
      const concept = course.concepts[cid]?.concept;
      const selfScorePct = conceptScoreMap.has(cid) ? conceptScoreMap.get(cid)! : null;
      const selfMasteryStatus = getConceptStatus(cid);
      const isWeakUpstream =
        (selfScorePct !== null && selfScorePct < 75) || !isProficientMastery(selfMasteryStatus);
      const downstreamMissedIds = Array.from(downstreamSet);
      return {
        conceptId: cid,
        titleZh: concept?.titleZh ?? cid,
        titleEn: concept?.titleEn ?? cid,
        moduleId: concept?.moduleId,
        downstreamMissedIds,
        downstreamMissedCount: downstreamMissedIds.length,
        selfScorePct,
        selfMasteryStatus,
        isWeakUpstream,
        explanationZh: `前置基础点未吃透，连锁影响了下游 ${downstreamMissedIds.length} 个失分知识点，补通它可一次带动多题提分。`,
        explanationEn: `Weak prerequisite impacting ${downstreamMissedIds.length} downstream missed concepts—fixing it unlocks multiple items at once.`,
      };
    })
    .filter((item) => item.isWeakUpstream && item.downstreamMissedCount >= 2)
    .sort((a, b) => b.downstreamMissedCount - a.downstreamMissedCount)
    .slice(0, 5)
    .map(({ isWeakUpstream: _omit, ...rest }) => rest);

  // Loss reason breakdown bar
  const lossReasonBreakdown: LossReasonBreakdownItem[] = LOSS_REASON_ORDER.map((reason) => {
    const meta = LOSS_REASON_META[reason];
    const acc = lossReasonAcc.get(reason)!;
    return {
      reason,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      shortZh: meta.shortZh,
      shortEn: meta.shortEn,
      tone: meta.tone,
      questionCount: acc.count,
      lostMarks: acc.lostMarks,
      questionIds: acc.questionIds,
    };
  }).filter((item) => item.questionCount > 0);

  // Elimination audit summary
  const eliminationAudit: EliminationAuditSummary = {
    usedQuestionCount: elimUsedCount,
    totalEliminations,
    eliminatedCorrectCount: eliminatedCorrectQuestionIds.length,
    eliminatedCorrectQuestionIds,
    usedAccuracyPct: elimUsedCount > 0 ? Math.round((elimUsedCorrect / elimUsedCount) * 100) : null,
    unusedAccuracyPct:
      elimUnusedObjCount > 0 ? Math.round((elimUnusedObjCorrect / elimUnusedObjCount) * 100) : null,
  };

  // Top-3 Above-the-Fold Priority Verdicts (strictly plain language, sorted by score impact)
  const verdictPool: DiagnosticPriorityVerdict[] = [];
  if (rootCauseCandidates.length > 0) {
    const topRoot = rootCauseCandidates[0];
    verdictPool.push({
      id: `root-${topRoot.conceptId}`,
      severity: 'high',
      titleZh: `根因前置：先补「${topRoot.titleZh}」`,
      titleEn: `Root Prerequisite: Fix "${topRoot.titleEn}" first`,
      detailZh: `该基础概念向上游串联了 ${topRoot.downstreamMissedCount} 个本场失分点，优先理顺它提分杠杆最大。`,
      detailEn: `Unlocks ${topRoot.downstreamMissedCount} downstream missed concepts in this exam.`,
      impactMarks: topRoot.downstreamMissedCount * 2.5,
      conceptIds: [topRoot.conceptId, ...topRoot.downstreamMissedIds.slice(0, 3)],
      actionFilter: { conceptIds: [topRoot.conceptId, ...topRoot.downstreamMissedIds] },
    });
  }
  if (eliminatedCorrectQuestionIds.length > 0) {
    verdictPool.push({
      id: 'elim-correct',
      severity: 'high',
      titleZh: `有 ${eliminatedCorrectQuestionIds.length} 题曾把正确答案划除`,
      titleEn: `Correct option struck out on ${eliminatedCorrectQuestionIds.length} item(s)`,
      detailZh: '排除思路存在反直觉盲区，建议重点核对被划掉选项的成立前提。',
      detailEn: 'Review why you eliminated the true option on these questions.',
      impactMarks: eliminatedCorrectQuestionIds.length * 2.2,
      conceptIds: facts
        .filter((f) => eliminatedCorrectQuestionIds.includes(f.questionId))
        .flatMap((f) => f.conceptIds)
        .slice(0, 4),
      actionFilter: { lossReasons: ['eliminated_correct'] },
    });
  }
  if (highRiskBlindspots.length > 0) {
    verdictPool.push({
      id: 'overconfident-misses',
      severity: 'high',
      titleZh: `${highRiskBlindspots.length} 道「自认确定却答错」高危题`,
      titleEn: `${highRiskBlindspots.length} overconfident miss(es)`,
      detailZh: '这类题记错了边界条件，立刻复盘的记忆纠偏效果最强。',
      detailEn: 'High-confidence misses reveal inverted rules—reviewing them sticks fastest.',
      impactMarks: highRiskBlindspots.length * 2.4,
      conceptIds: facts
        .filter((f) => highRiskBlindspots.includes(f.questionId))
        .flatMap((f) => f.conceptIds)
        .slice(0, 4),
      actionFilter: { lossReasons: ['overthought_trap'] },
    });
  }
  if (timeSinks.length > 0) {
    const sinkMarks = timeSinks.reduce((s, p) => {
      const f = facts.find((x) => x.questionId === p.questionId);
      return s + (f?.lostMarks ?? 1);
    }, 0);
    verdictPool.push({
      id: 'time-sinks',
      severity: 'medium',
      titleZh: `${timeSinks.length} 道题超时卡壳且仍失分`,
      titleEn: `${timeSinks.length} over-budget time sink(s)`,
      detailZh: '耗时超建议时间 1.5 倍却没拿分，考场遇阻超过预算应先标旗跳过。',
      detailEn: 'Spent >1.5× budget without earning marks; flag and move on faster next time.',
      impactMarks: sinkMarks + 1,
      conceptIds: facts
        .filter((f) => f.isTimeSink)
        .flatMap((f) => f.conceptIds)
        .slice(0, 4),
      actionFilter: { lossReasons: ['time_sink'] },
    });
  }
  if (weakestAssessmentType && weakestAssessmentType.lostMarks > 0) {
    verdictPool.push({
      id: `weak-type-${weakestAssessmentType.type}`,
      severity: 'medium',
      titleZh: `最弱考法：「${weakestAssessmentType.labelZh}」得分率 ${weakestAssessmentType.accuracyPct}%`,
      titleEn: `Weakest type: ${weakestAssessmentType.labelEn} (${weakestAssessmentType.accuracyPct}%)`,
      detailZh: `该题型共失 ${weakestAssessmentType.lostMarks} 分（占总失分 ${weakestAssessmentType.lostSharePct}%），均耗 ${weakestAssessmentType.avgActiveSec}s。`,
      detailEn: `Lost ${weakestAssessmentType.lostMarks} pts (${weakestAssessmentType.lostSharePct}% of total loss), avg ${weakestAssessmentType.avgActiveSec}s.`,
      impactMarks: weakestAssessmentType.lostMarks,
      conceptIds: facts
        .filter((f) => weakestAssessmentType.wrongQuestionIds.includes(f.questionId))
        .flatMap((f) => f.conceptIds)
        .slice(0, 4),
      actionFilter: { assessmentTypes: [weakestAssessmentType.type] },
    });
  }
  if (persistentMissConceptIds.length > 0 && verdictPool.length < 3) {
    const firstPersistent = conceptMatrix.find((c) => persistentMissConceptIds.includes(c.conceptId));
    if (firstPersistent) {
      verdictPool.push({
        id: `persistent-${firstPersistent.conceptId}`,
        severity: 'high',
        titleZh: `跨场顽固失分：「${firstPersistent.titleZh}」`,
        titleEn: `Repeat miss across exams: "${firstPersistent.titleEn}"`,
        detailZh: `已在 ${firstPersistent.persistentMissAttempts} 场测验中反复失分，建议打开原知识点深度补洞并提高闪卡权重。`,
        detailEn: `Missed across ${firstPersistent.persistentMissAttempts} exams—revisit the source note and boost cards.`,
        impactMarks: 2,
        conceptIds: [firstPersistent.conceptId],
        actionFilter: { conceptIds: [firstPersistent.conceptId] },
      });
    }
  }
  const topVerdicts = verdictPool
    .sort((a, b) => b.impactMarks - a.impactMarks)
    .slice(0, 3);

  // M1: Honor badges
  const badges: ExamHonorBadge[] = [];
  if (scorePct === 100 && questionCount > 0) {
    badges.push({
      id: 'flawless',
      labelZh: '零失误收官',
      labelEn: 'Flawless Clear',
      detailZh: '全场满分 100%',
      detailEn: 'Perfect 100% score',
      tone: 'ok',
    });
  }
  const hardBand =
    difficultyBands.find((b) => b.band === 'hard' && b.questionCount >= 2) ??
    difficultyBands.find((b) => b.band === 'upper_medium' && b.questionCount >= 2);
  if (hardBand && hardBand.accuracyPct >= 75) {
    badges.push({
      id: 'hard_slayer',
      labelZh: '高难克星',
      labelEn: 'High-Difficulty Crusher',
      detailZh: `高难档正确率 ${hardBand.accuracyPct}%`,
      detailEn: `${hardBand.accuracyPct}% on high difficulty`,
      tone: 'primary',
    });
  }
  if (
    timeSinks.length === 0 &&
    !endCollapseDetected &&
    pacingPoints.length >= 3 &&
    answeredCount >= Math.max(3, Math.ceil(questionCount * 0.6)) &&
    (passed || accuracyPct >= 60) &&
    avgActiveSecPerQuestion >= 3
  ) {
    badges.push({
      id: 'pacing_master',
      labelZh: '节奏稳定',
      labelEn: 'Steady Pacing',
      detailZh: '无超时失分题且后程未滑坡',
      detailEn: 'Zero over-budget misses & steady stamina',
      tone: 'ok',
    });
  }
  if (highRiskBlindspots.length === 0 && confMatrix.sure.right >= 3) {
    badges.push({
      id: 'calibrated',
      labelZh: '直觉精准',
      labelEn: 'Accurate Intuition',
      detailZh: '标为「确定」的题目全部答对',
      detailEn: '100% accuracy on Confident items',
      tone: 'primary',
    });
  }
  if (wrongToRight > rightToWrong && wrongToRight >= 2) {
    badges.push({
      id: 'clutch_reviewer',
      labelZh: '复核救场',
      labelEn: 'Clutch Reviewer',
      detailZh: `检查改回 +${wrongToRight} 题`,
      detailEn: `Saved +${wrongToRight} items on review`,
      tone: 'warn',
    });
  }

  // Strategy one-liner (plain language)
  let strategyOneLinerZh = '整体表现扎实，继续按闪卡复习节奏保持即可。';
  let strategyOneLinerEn = 'Solid overall execution; keep your steady flashcard cadence.';
  if (unansweredCount > 0 && unansweredCount >= Math.ceil(questionCount * 0.35)) {
    strategyOneLinerZh = `本场有 ${unansweredCount}/${questionCount} 题未作答，建议先按完整时间做完再重点定向提分。`;
    strategyOneLinerEn = `${unansweredCount}/${questionCount} item(s) were left unanswered; complete a full pass first for sharper pacing insights.`;
  } else if (eliminatedCorrectQuestionIds.length > 0) {
    strategyOneLinerZh = `本场有 ${eliminatedCorrectQuestionIds.length} 题曾误把正确答案划除，优先复盘这几题的排除逻辑，提分立竿见影。`;
    strategyOneLinerEn = `You eliminated the true answer on ${eliminatedCorrectQuestionIds.length} item(s)—reviewing those exclusions yields the fastest gain.`;
  } else if (highRiskBlindspots.length > 0) {
    strategyOneLinerZh = `优先清除 ${highRiskBlindspots.length} 道「确定却错」盲区，再补齐 Top 薄弱知识点，提分效率最高。`;
    strategyOneLinerEn = `Clear ${highRiskBlindspots.length} overconfident miss(es) first, then reinforce the top weak concepts.`;
  } else if (timeSinks.length > 0) {
    strategyOneLinerZh = `你在 ${timeSinks.length} 道题耗时超标却未得分，下次遇到超 1.5 倍建议时间仍卡壳时果断标旗跳过。`;
    strategyOneLinerEn = `${timeSinks.length} over-budget question(s) cost time without points; flag and move on past 1.5× budget next time.`;
  } else if (quadrantCounts.fast_wrong >= quadrantCounts.slow_wrong && quadrantCounts.fast_wrong > 0) {
    strategyOneLinerZh = `失分以「做得快但答错 (${quadrantCounts.fast_wrong} 题)」为主，放慢审题圈出关键限定词即可快速提分。`;
    strategyOneLinerEn = `Most misses were rushed (${quadrantCounts.fast_wrong}); slowing down to spot stem constraints will yield immediate gains.`;
  } else if (difficultyCliff) {
    strategyOneLinerZh = difficultyCliff.summaryZh;
    strategyOneLinerEn = difficultyCliff.summaryEn;
  }

  // Deterministic 3-Step Prescription (Zero-AI Loop)
  const priorityConcepts = conceptMatrix.filter(
    (c) => c.remediationPriority > 0 || c.scorePct < 75,
  );
  const step1ConceptIds = priorityConcepts.slice(0, 6).map((c) => c.conceptId);
  const step1CardCount = fsrsCards.filter(
    (c) => !(c.suspended ?? c.paused) && step1ConceptIds.includes(c.conceptId),
  ).length;
  const step1EstimatedMin = Math.max(2, Math.ceil(step1CardCount * 0.5));
  const step2TopConcepts = priorityConcepts.slice(0, 3);

  const step3WeakTypeCrossExamIds: string[] = [];
  if (weakestAssessmentType) {
    for (const ex of course.exams) {
      for (const q of ex.questions) {
        const matchesTop = q.assessmentType === weakestAssessmentType.type;
        const matchesPart = Boolean(
          q.parts?.some((p) => p.assessmentType === weakestAssessmentType.type),
        );
        if (matchesTop || matchesPart) {
          step3WeakTypeCrossExamIds.push(`${ex.id}:${q.id}`);
        }
      }
    }
  }

  return {
    examId,
    title,
    courseId: course.meta.id,
    earnedMarks,
    totalMarks,
    scorePct,
    trueMasteryPct,
    engagedRatePct,
    accuracyPct,
    correctCount,
    answeredCount,
    questionCount,
    passingPercent,
    passed,
    deltaFromPassing,
    elapsedSec,
    totalActiveSec,
    totalIdleSec,
    avgSecPerQuestion,
    avgActiveSecPerQuestion,
    deltaFromHistoryPct,
    historyCompareBasis,
    badges,
    strategyOneLinerZh,
    strategyOneLinerEn,
    facts: [...facts],
    adaptiveProfile,
    lossReasonBreakdown,
    eliminationAudit,
    moduleRollup,
    crossMatrices: {
      unitByType: {
        enabled: crossMatrixEnabled && unitRows.length >= 2,
        rows: unitRows,
        cols: activeTypeCols,
        cells: unitCells,
      },
      difficultyTierByType: {
        enabled: crossMatrixEnabled,
        rows: tierRows,
        cols: activeTypeCols,
        cells: tierCells,
      },
    },
    rootCauseCandidates,
    persistentMissQuestionIds,
    persistentMissConceptIds,
    topVerdicts,
    difficultyBands,
    difficultyCliff,
    assessmentTypes,
    weakestAssessmentType,
    pacing: {
      points: pacingPoints,
      avgActualSec: avgActiveSecPerQuestion,
      avgEstimatedSec: questionCount > 0 ? Math.round(sumEstimatedSec / questionCount) : 0,
      paceDeviationPct,
      earlyAccuracyPct,
      midAccuracyPct,
      lateAccuracyPct,
      endCollapseDetected,
      timeSinks,
    },
    quadrants: {
      counts: quadrantCounts,
      questionIds: quadrantIds,
    },
    answerChangeAudit: {
      totalChanges,
      questionsChanged,
      wrongToRight,
      rightToWrong,
      wrongToWrong,
      netGainQuestions,
      verdictZh: answerChangeVerdictZh,
      verdictEn: answerChangeVerdictEn,
    },
    confidenceCalibration: {
      matrix: confMatrix,
      unrated: unratedConf,
      behavioralMatrix,
      highRiskBlindspots,
      luckyGuesses,
      calibrationNoteZh,
      calibrationNoteEn,
    },
    conceptMatrix,
    cognitiveRows: Array.from(cogAcc.entries()).map(([level, v]) => ({
      level,
      pct: v.total > 0 ? Math.round((v.earned / v.total) * 100) : 0,
      earned: Number(v.earned.toFixed(2)),
      total: Number(v.total.toFixed(2)),
    })),
    wrongOrWeakQuestions,
    prescription: {
      step1ConceptIds,
      step1CardCount,
      step1EstimatedMin,
      step2TopConcepts,
      step3WeakTypeQuestionCount: step3WeakTypeCrossExamIds.length,
      step3WeakTypeCrossExamIds,
    },
  };
}

/**
 * Single-call entry point backed by `extractQuestionFacts` + `aggregateDiagnostics`.
 */
export function computeExamDiagnostics(input: {
  examId: string;
  currentAttemptId?: string;
  title: string;
  course: CompiledCourse;
  questions: CompiledQuestion[];
  responses: Record<string, QuestionResponse>;
  elapsedSec: number;
  passingPercent: number;
  previousAttempts?: ExamAttemptRecord[];
  getConceptStatus: (conceptId: string) => MasteryStatus;
  fsrsCards: StoredFsrsCard[];
  nowMs?: number;
  sliceFilter?: DiagnosticSliceFilter;
}): ExamDiagnosticsReport {
  const { facts: baseFacts, adaptiveProfile } = extractQuestionFacts({
    attemptId: input.currentAttemptId,
    examId: input.examId,
    course: input.course,
    questions: input.questions,
    responses: input.responses,
    getConceptStatus: input.getConceptStatus,
  });
  const activeFacts = input.sliceFilter
    ? filterQuestionFacts(baseFacts, input.sliceFilter)
    : baseFacts;

  return aggregateDiagnostics({
    examId: input.examId,
    currentAttemptId: input.currentAttemptId,
    title: input.title,
    course: input.course,
    facts: activeFacts,
    adaptiveProfile,
    elapsedSec: input.elapsedSec,
    passingPercent: input.passingPercent,
    previousAttempts: input.previousAttempts,
    getConceptStatus: input.getConceptStatus,
    fsrsCards: input.fsrsCards,
    nowMs: input.nowMs,
    baseQuestionCount: baseFacts.length,
  });
}

/**
 * Longitudinal 2-attempt comparison (Attempt A -> Attempt B) for the Analytics Archive.
 */
export function compareAttempts(params: {
  attemptA: ExamAttemptRecord;
  attemptB: ExamAttemptRecord;
  course: CompiledCourse;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  fsrsCards: StoredFsrsCard[];
}): AttemptComparisonDelta {
  const { attemptA, attemptB, course, getConceptStatus, fsrsCards } = params;
  const buildReport = (att: ExamAttemptRecord) => {
    const qs = resolveAttemptQuestions(att, course);
    const examMeta = course.exams.find((e) => e.id === att.examId);
    return computeExamDiagnostics({
      examId: att.examId,
      currentAttemptId: att.id,
      title: att.title || examMeta?.title || att.examId,
      course,
      questions: qs,
      responses: att.responses,
      elapsedSec: att.elapsedSec,
      passingPercent: att.passingPercent ?? examMeta?.passingPercent ?? 60,
      getConceptStatus,
      fsrsCards,
    });
  };

  const repA = buildReport(attemptA);
  const repB = buildReport(attemptB);

  const typeSet = new Set<AssessmentType>([
    ...repA.assessmentTypes.map((t) => t.type),
    ...repB.assessmentTypes.map((t) => t.type),
  ]);
  const mapAType = new Map(repA.assessmentTypes.map((t) => [t.type, t.accuracyPct]));
  const mapBType = new Map(repB.assessmentTypes.map((t) => [t.type, t.accuracyPct]));
  const assessmentTypeDeltas = Array.from(typeSet).map((type) => {
    const meta = ASSESSMENT_TYPE_META[type];
    const pctA = mapAType.has(type) ? mapAType.get(type)! : null;
    const pctB = mapBType.has(type) ? mapBType.get(type)! : null;
    return {
      type,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      pctA,
      pctB,
      deltaPct: pctA !== null && pctB !== null ? pctB - pctA : null,
    };
  });

  const modSet = new Set<string>([
    ...repA.moduleRollup.map((m) => m.moduleId),
    ...repB.moduleRollup.map((m) => m.moduleId),
  ]);
  const mapAMod = new Map(repA.moduleRollup.map((m) => [m.moduleId, m]));
  const mapBMod = new Map(repB.moduleRollup.map((m) => [m.moduleId, m]));
  const moduleDeltas = Array.from(modSet).map((mid) => {
    const mA = mapAMod.get(mid);
    const mB = mapBMod.get(mid);
    const pctA = mA ? mA.scorePct : null;
    const pctB = mB ? mB.scorePct : null;
    return {
      moduleId: mid,
      titleZh: mB?.titleZh ?? mA?.titleZh ?? mid,
      titleEn: mB?.titleEn ?? mA?.titleEn ?? mid,
      pctA,
      pctB,
      deltaPct: pctA !== null && pctB !== null ? pctB - pctA : null,
    };
  });

  const factMapA = new Map(repA.facts.map((f) => [f.questionId, f]));
  const newlyMasteredQuestionIds: string[] = [];
  const newlyMissedQuestionIds: string[] = [];
  const persistentMissedQuestionIds: string[] = [];
  for (const fB of repB.facts) {
    const fA = factMapA.get(fB.questionId);
    if (!fA) continue;
    if (!fA.isCorrect && fB.isCorrect) newlyMasteredQuestionIds.push(fB.questionId);
    else if (fA.isCorrect && !fB.isCorrect) newlyMissedQuestionIds.push(fB.questionId);
    else if (!fA.isCorrect && !fB.isCorrect) persistentMissedQuestionIds.push(fB.questionId);
  }

  return {
    attemptA: {
      id: attemptA.id,
      title: repA.title,
      dateIso: attemptA.finishedAt ?? attemptA.startedAt,
      scorePct: repA.scorePct,
      trueMasteryPct: repA.trueMasteryPct,
      engagedRatePct: repA.engagedRatePct,
      avgActiveSec: repA.avgActiveSecPerQuestion,
      questionCount: repA.questionCount,
    },
    attemptB: {
      id: attemptB.id,
      title: repB.title,
      dateIso: attemptB.finishedAt ?? attemptB.startedAt,
      scorePct: repB.scorePct,
      trueMasteryPct: repB.trueMasteryPct,
      engagedRatePct: repB.engagedRatePct,
      avgActiveSec: repB.avgActiveSecPerQuestion,
      questionCount: repB.questionCount,
    },
    scoreDeltaPct: repB.scorePct - repA.scorePct,
    trueMasteryDeltaPct: repB.trueMasteryPct - repA.trueMasteryPct,
    engagedRateDeltaPct: repB.engagedRatePct - repA.engagedRatePct,
    avgActiveSecDelta: repB.avgActiveSecPerQuestion - repA.avgActiveSecPerQuestion,
    assessmentTypeDeltas,
    moduleDeltas,
    newlyMasteredQuestionIds,
    newlyMissedQuestionIds,
    persistentMissedQuestionIds,
  };
}

// ---------------------------------------------------------------------------
// v4.5 T4: Objective vs. Subjective Cross-Exam 4-Quadrant Diagnostic Matrix
// ---------------------------------------------------------------------------

export type ObjSubQuadrantKey =
  | 'q1_recognition_illusion' // 看得懂、写不出
  | 'q2_detail_trap'          // 懂原理、踩细节坑
  | 'q3_true_mastery'         // 真正吃透
  | 'q4_concept_gap'          // 底层概念断层
  | 'developing_mixed';       // 进阶巩固中 (55%-75% middle band / small delta)

export type Q1SubjectiveSubtype =
  | 'recall_incomplete' // 有印象但背不完整 (scenario_recall_definition)
  | 'step_omission'     // 步骤算漏 (scenario_calculation, trace_execution)
  | 'transfer_failure'; // 换场景不会用 (comparative_tradeoff, diagnosis_and_fix, solution_design, proof_and_argument)

export interface ObjSubQuadrantMeta {
  key: ObjSubQuadrantKey;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
}

export const OBJ_SUB_QUADRANT_META: Record<ObjSubQuadrantKey, ObjSubQuadrantMeta> = {
  q1_recognition_illusion: {
    key: 'q1_recognition_illusion',
    labelZh: '看得懂、写不出',
    labelEn: 'Recognize, Cannot Reproduce',
    descZh: '选择题表现优秀，但大题独立作答失分偏高，需强化主动默写与踩分步骤。',
    descEn: 'Strong on MCQs but drops on open responses; drill active recall and rubric steps.',
  },
  q2_detail_trap: {
    key: 'q2_detail_trap',
    labelZh: '懂原理、踩细节坑',
    labelEn: 'Knows Theory, Trips on Traps',
    descZh: '大题思路扎实，但选择题常掉入边界条件或文字陷阱，需细核易混选项。',
    descEn: 'Solid on open questions but trips on objective edge cases and wording traps.',
  },
  q3_true_mastery: {
    key: 'q3_true_mastery',
    labelZh: '真正吃透',
    labelEn: 'Truly Mastered',
    descZh: '选择题与大题均稳定 ≥ 75%，已形成可迁移的扎实掌握。',
    descEn: 'Consistently ≥ 75% across both objective and subjective formats.',
  },
  q4_concept_gap: {
    key: 'q4_concept_gap',
    labelZh: '底层概念断层',
    labelEn: 'Core Concept Gap',
    descZh: '选择与大题得分率双低（≤ 55%），建议优先回到知识卡重学底层机制。',
    descEn: 'Low scores on both objective and subjective items; revisit the core concept card first.',
  },
  developing_mixed: {
    key: 'developing_mixed',
    labelZh: '进阶巩固中',
    labelEn: 'Developing & Consolidating',
    descZh: '处于 55%–75% 巩固过渡带或两侧差值温和，继续正常练习即可稳步提分。',
    descEn: 'In the 55%–75% consolidation zone or small gap; continue steady practice.',
  },
};

export const Q1_SUBTYPE_META: Record<Q1SubjectiveSubtype, { labelZh: string; labelEn: string }> = {
  recall_incomplete: { labelZh: '有印象但背不完整', labelEn: 'Incomplete Recall' },
  step_omission: { labelZh: '步骤算漏', labelEn: 'Missed Derivation Steps' },
  transfer_failure: { labelZh: '换场景不会用', labelEn: 'Scenario Transfer Gap' },
};

export interface ObjSubConceptPoint {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
  objPct: number;
  subPct: number;
  gapPct: number; // objPct - subPct
  objCount: number;
  subCount: number;
  objEarned: number;
  objTotal: number;
  subEarned: number;
  subTotal: number;
  lowSample: boolean;
  strongAlert: boolean;
  quadrant: ObjSubQuadrantKey;
  q1Subtype?: Q1SubjectiveSubtype;
  dominantSubType?: SubjectiveAssessmentType;
}

export interface ObjSubMatrixResult {
  points: ObjSubConceptPoint[];
  unlocked: boolean; // points.length >= 2
  ungradedSubjectiveCount: number;
  countsByQuadrant: Record<ObjSubQuadrantKey, number>;
  summaryMarkdown: string;
}

const SUBJECTIVE_ASSESSMENT_SET = new Set<string>(SUBJECTIVE_ASSESSMENT_LIST);

/**
 * Determines whether a subjective question or rubric-bearing composite part has actually
 * been self-graded by the student (P0 guard against ungraded 0-mark drafts fabricating Q1).
 */
export function isSubjectiveResponseGraded(
  resp: QuestionResponse | undefined,
  partId?: string,
): boolean {
  if (!resp) return false;
  if (resp.rubricSelfGraded === true) return true;
  if (resp.rubricSelfGraded === false) return false;

  // Legacy compatibility when rubricSelfGraded is undefined.
  // For composite sub-parts, NEVER fall back to whole-question `resp.earnedMarks > 0`,
  // because an auto-graded fill_blank sibling part would falsely mark an ungraded rubric part as 0-point graded!
  if (partId) {
    if ((resp.partEarnedMarks?.[partId] ?? 0) > 0) return true;
    if ((resp.partCheckedRubricIds?.[partId]?.length ?? 0) > 0) return true;
    return false;
  }
  if ((resp.earnedMarks ?? 0) > 0) return true;
  if ((resp.checkedRubricIds?.length ?? 0) > 0) return true;
  if (
    resp.partCheckedRubricIds &&
    Object.values(resp.partCheckedRubricIds).some((arr) => Array.isArray(arr) && arr.length > 0)
  ) {
    return true;
  }
  return false;
}

function classifyQ1Subtype(type?: SubjectiveAssessmentType): Q1SubjectiveSubtype {
  if (type === 'scenario_recall_definition') return 'recall_incomplete';
  if (type === 'scenario_calculation' || type === 'trace_execution') return 'step_omission';
  return 'transfer_failure';
}

function classifyObjSubQuadrant(objPct: number, subPct: number): ObjSubQuadrantKey {
  const diff = objPct - subPct;
  if (objPct >= 75 && subPct <= 55 && diff >= 25) return 'q1_recognition_illusion';
  if (objPct <= 55 && subPct >= 75 && diff <= -25) return 'q2_detail_trap';
  if (objPct >= 75 && subPct >= 75) return 'q3_true_mastery';
  if (objPct <= 55 && subPct <= 55) return 'q4_concept_gap';
  return 'developing_mixed';
}

function hasSubjectiveGradingParts(q: CompiledQuestion): boolean {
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

/**
 * Pure cross-exam Objective vs. Subjective 4-quadrant diagnostic matrix (v4.5 T4).
 * - Deduplicates by canonical `(examId, questionId)` (and composite part) keeping the latest valid attempt
 * - Excludes ungraded subjective responses via `isSubjectiveResponseGraded` (tracks `ungradedSubjectiveCount`)
 * - Excludes auto-graded `part.kind === 'fill_blank'` parts from subjective bucket (routes them to objective)
 * - Exhaustive 5-state classification + low-sample guard (`objCount < 2 || subCount < 2`)
 */
export function computeObjectiveVsSubjectiveMatrix(input: {
  course: CompiledCourse;
  attempts: readonly ExamAttemptRecord[];
}): ObjSubMatrixResult {
  const { course, attempts } = input;
  const sortedNewestFirst = [...attempts]
    .filter((a) => a.courseId === course.meta.id && a.totalMarks > 0)
    .sort(
      (a, b) =>
        Date.parse(b.finishedAt ?? b.startedAt) - Date.parse(a.finishedAt ?? a.startedAt),
    );

  // Deduplicate by canonical item key (latest response wins)
  const seenObjectiveKeys = new Set<string>();
  const seenSubjectiveKeys = new Set<string>();
  const seenUngradedKeys = new Set<string>();

  interface ConceptBucket {
    objEarned: number;
    objTotal: number;
    objCount: number;
    subEarned: number;
    subTotal: number;
    subCount: number;
    subLossByType: Map<SubjectiveAssessmentType, number>;
  }
  const buckets = new Map<string, ConceptBucket>();
  const ensureBucket = (cid: string): ConceptBucket => {
    let b = buckets.get(cid);
    if (!b) {
      b = {
        objEarned: 0,
        objTotal: 0,
        objCount: 0,
        subEarned: 0,
        subTotal: 0,
        subCount: 0,
        subLossByType: new Map(),
      };
      buckets.set(cid, b);
    }
    return b;
  };

  for (const att of sortedNewestFirst) {
    const qs = resolveAttemptQuestions(att, course);
    for (const q of qs) {
      const resp = att.responses[q.id];
      if (!resp) continue;
      const canonicalExamId = q.examId || att.examId;
      const conceptIds = q.conceptIds.filter((cid) => Boolean(course.concepts[cid]));
      if (conceptIds.length === 0) continue;

      if (q.type === 'composite' && q.parts && q.parts.length > 0) {
        for (const part of q.parts) {
          const partMarks = Math.max(0, part.marks);
          if (partMarks <= 0) continue;
          const partKey = `${canonicalExamId}::${q.id}::part::${part.id}`;
          if (part.kind === 'fill_blank') {
            if (seenObjectiveKeys.has(partKey)) continue;
            seenObjectiveKeys.add(partKey);
            const earned = Math.max(0, Math.min(partMarks, resp.partEarnedMarks?.[part.id] ?? 0));
            for (const cid of conceptIds) {
              const b = ensureBucket(cid);
              b.objEarned += earned;
              b.objTotal += partMarks;
              b.objCount += 1;
            }
          } else {
            // Only rubric-bearing subjective parts (fill_blank already routed to objective above)
            const hasRubric = Boolean(part.rubric && part.rubric.length > 0);
            if (!hasRubric) {
              continue;
            }
            if (seenSubjectiveKeys.has(partKey) || seenUngradedKeys.has(partKey)) continue;
            if (!isSubjectiveResponseGraded(resp, part.id)) {
              seenUngradedKeys.add(partKey);
              continue;
            }
            seenSubjectiveKeys.add(partKey);
            const earned = Math.max(0, Math.min(partMarks, resp.partEarnedMarks?.[part.id] ?? 0));
            const lost = Math.max(0, partMarks - earned);
            const subType =
              part.assessmentType && SUBJECTIVE_ASSESSMENT_SET.has(part.assessmentType)
                ? (part.assessmentType as SubjectiveAssessmentType)
                : q.assessmentType && SUBJECTIVE_ASSESSMENT_SET.has(q.assessmentType)
                  ? (q.assessmentType as SubjectiveAssessmentType)
                  : undefined;
            for (const cid of conceptIds) {
              const b = ensureBucket(cid);
              b.subEarned += earned;
              b.subTotal += partMarks;
              b.subCount += 1;
              if (subType && lost > 0) {
                b.subLossByType.set(subType, (b.subLossByType.get(subType) ?? 0) + lost);
              }
            }
          }
        }
        continue;
      }

      const itemKey = `${canonicalExamId}::${q.id}`;
      const marks = Math.max(0, q.marks);
      if (marks <= 0) continue;

      if (hasSubjectiveGradingParts(q)) {
        if (seenSubjectiveKeys.has(itemKey) || seenUngradedKeys.has(itemKey)) continue;
        if (!isSubjectiveResponseGraded(resp)) {
          seenUngradedKeys.add(itemKey);
          continue;
        }
        seenSubjectiveKeys.add(itemKey);
        const earned = Math.max(0, Math.min(marks, resp.earnedMarks ?? 0));
        const lost = Math.max(0, marks - earned);
        const subType =
          q.assessmentType && SUBJECTIVE_ASSESSMENT_SET.has(q.assessmentType)
            ? (q.assessmentType as SubjectiveAssessmentType)
            : undefined;
        for (const cid of conceptIds) {
          const b = ensureBucket(cid);
          b.subEarned += earned;
          b.subTotal += marks;
          b.subCount += 1;
          if (subType && lost > 0) {
            b.subLossByType.set(subType, (b.subLossByType.get(subType) ?? 0) + lost);
          }
        }
      } else if (isObjectiveType(q.type) || q.type === 'fill_blank' || q.type === 'code_trace') {
        if (seenObjectiveKeys.has(itemKey)) continue;
        seenObjectiveKeys.add(itemKey);
        const earned = Math.max(0, Math.min(marks, resp.earnedMarks ?? 0));
        for (const cid of conceptIds) {
          const b = ensureBucket(cid);
          b.objEarned += earned;
          b.objTotal += marks;
          b.objCount += 1;
        }
      }
    }
  }

  const countsByQuadrant: Record<ObjSubQuadrantKey, number> = {
    q1_recognition_illusion: 0,
    q2_detail_trap: 0,
    q3_true_mastery: 0,
    q4_concept_gap: 0,
    developing_mixed: 0,
  };

  const points: ObjSubConceptPoint[] = [];
  for (const [cid, b] of buckets.entries()) {
    if (b.objCount < 1 || b.subCount < 1 || b.objTotal <= 0 || b.subTotal <= 0) continue;
    const entry = course.concepts[cid];
    if (!entry) continue;
    const objPct = Math.round((b.objEarned / b.objTotal) * 100);
    const subPct = Math.round((b.subEarned / b.subTotal) * 100);
    const quadrant = classifyObjSubQuadrant(objPct, subPct);
    const lowSample = b.objCount < 2 || b.subCount < 2;
    const strongAlert =
      !lowSample &&
      (quadrant === 'q1_recognition_illusion' ||
        quadrant === 'q2_detail_trap' ||
        quadrant === 'q4_concept_gap');

    let dominantSubType: SubjectiveAssessmentType | undefined;
    let maxLoss = -1;
    for (const [st, loss] of b.subLossByType.entries()) {
      if (loss > maxLoss) {
        maxLoss = loss;
        dominantSubType = st;
      }
    }
    const q1Subtype =
      quadrant === 'q1_recognition_illusion' ? classifyQ1Subtype(dominantSubType) : undefined;

    countsByQuadrant[quadrant] += 1;
    points.push({
      conceptId: cid,
      titleZh: entry.concept.titleZh,
      titleEn: entry.concept.titleEn,
      moduleId: entry.concept.moduleId,
      objPct,
      subPct,
      gapPct: objPct - subPct,
      objCount: b.objCount,
      subCount: b.subCount,
      objEarned: Number(b.objEarned.toFixed(2)),
      objTotal: Number(b.objTotal.toFixed(2)),
      subEarned: Number(b.subEarned.toFixed(2)),
      subTotal: Number(b.subTotal.toFixed(2)),
      lowSample,
      strongAlert,
      quadrant,
      q1Subtype,
      dominantSubType,
    });
  }

  points.sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.subPct - b.subPct);

  // Build concise <= 1800 char markdown digest for AI study pack export
  const unlocked = points.length >= 2;
  const lines: string[] = [];
  if (unlocked) {
    lines.push('### 跨卷「选择题 vs 大题」四象限诊断摘要');
    lines.push(
      `- 交集知识点：${points.length} 个（看得懂写不出 ${countsByQuadrant.q1_recognition_illusion} · 懂原理踩细节坑 ${countsByQuadrant.q2_detail_trap} · 真正吃透 ${countsByQuadrant.q3_true_mastery} · 底层概念断层 ${countsByQuadrant.q4_concept_gap} · 进阶巩固中 ${countsByQuadrant.developing_mixed}）`,
    );
    const prioritized = points
      .filter((p) => p.quadrant !== 'q3_true_mastery' && p.quadrant !== 'developing_mixed')
      .slice(0, 8);
    for (const p of prioritized) {
      const qLabel = OBJ_SUB_QUADRANT_META[p.quadrant].labelZh;
      const subHint = p.q1Subtype ? `（${Q1_SUBTYPE_META[p.q1Subtype].labelZh}）` : '';
      const sampleTag = p.lowSample ? ' [低样本]' : '';
      lines.push(
        `- **${p.titleZh}** [${qLabel}${subHint}]${sampleTag}：选择 ${p.objPct}% (${p.objCount}题) vs 大题 ${p.subPct}% (${p.subCount}题)`,
      );
    }
    if (seenUngradedKeys.size > 0) {
      lines.push(`- 注：另有 ${seenUngradedKeys.size} 道大题尚未自评，未计入上述统计。`);
    }
  }
  const summaryMarkdown = lines.join('\n').slice(0, 1800);

  return {
    points,
    unlocked,
    ungradedSubjectiveCount: seenUngradedKeys.size,
    countsByQuadrant,
    summaryMarkdown,
  };
}

// ---------------------------------------------------------------------------
// v4.5 D1–D6: Streamlined Cross-Dimensional Study Insights
// ---------------------------------------------------------------------------

export type LongitudinalTransitionState = 'conquered' | 'relapsed' | 'persistent';

export interface LongitudinalConceptTransition {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  state: LongitudinalTransitionState;
  attemptCount: number;
  firstMissedPct: number;
  latestPct: number;
  history: ConceptLongitudinalPoint[];
}

export interface StaminaCrossExamSummary {
  qualifyingExamCount: number;
  collapseCount: number;
  collapsedTitles: string[];
  shouldWarn: boolean;
}

export interface CrossDimStudyInsights {
  /** D1: 背熟了，但换问法会错 — stability >= 14d or memoryScore >= 75 (reps>=3), latest exam <= 50% */
  d1TransferGapIds: Set<string>;
  /** D2: 听懂了，独立做还错 — >= 3 AI asks strictly BEFORE a submitted exam with <= 55% */
  d2FluencyIllusionIds: Set<string>;
  /** D3: 错题攻克转化 — conquered / relapsed / persistent (pass line >= 75%, >=2 attempts w/ prior miss) */
  d3Transitions: LongitudinalConceptTransition[];
  /** D4a: 漏标的高危考点 — unflagged & (unresolved wrong OR latest exam <= 50%) */
  d4UnflaggedHighRiskIds: Set<string>;
  /** D4b: 已掌握可撤红旗 — red flag & >= 2 consecutive exams >= 80% AFTER flaggedAt */
  d4RemovableRedFlagIds: Set<string>;
  /** D5: 后半段掉速提醒 — reuses endCollapseDetected on non-custom exams (>=8q, >=75% completion) */
  d5Stamina: StaminaCrossExamSummary;
  /** Real historical exam mark share % per concept for D6 display (~X%) */
  conceptExamMarkSharePct: Map<string, number>;
}

/**
 * D6: Real-weight priority score fusing concept-importance, score gap, lapses & DAG downstream impact.
 * Never fabricates repair minutes.
 */
export function computeD6PriorityScore(input: {
  importanceScore: number; // 0-100 from concept-importance
  examScorePct: number | null;
  masteryScore: number; // 0-100
  totalLapses: number;
  downstreamCount: number;
}): number {
  const importanceWeight = Math.max(10, Math.min(100, input.importanceScore)) / 100;
  const scoreGap =
    input.examScorePct !== null
      ? Math.max(0, 100 - input.examScorePct)
      : input.masteryScore > 0
        ? Math.max(0, 100 - input.masteryScore) * 0.65
        : 35;
  const lapseWeight = Math.min(25, input.totalLapses * 5) * 0.45;
  const downstreamMultiplier = 1 + 0.15 * Math.min(4, Math.max(0, input.downstreamCount));
  return Number(((scoreGap * importanceWeight + lapseWeight) * downstreamMultiplier).toFixed(1));
}

export function computeCrossDimStudyInsights(input: {
  course: CompiledCourse;
  attempts: readonly ExamAttemptRecord[];
  conceptProgress: Record<string, ConceptProgressRecord>;
  fsrsCards: readonly StoredFsrsCard[];
  wrongItems: readonly WrongItemRecord[];
  getConceptStatus: (conceptId: string) => MasteryStatus;
}): CrossDimStudyInsights {
  const { course, attempts, conceptProgress, fsrsCards, wrongItems, getConceptStatus } = input;
  const courseId = course.meta.id;

  const courseAttemptsAsc = [...attempts]
    .filter((a) => a.courseId === courseId && a.totalMarks > 0)
    .sort(
      (a, b) =>
        Date.parse(a.finishedAt ?? a.startedAt) - Date.parse(b.finishedAt ?? b.startedAt),
    );

  // Per-concept historical exam mark share (~X%) across course exams
  const totalExamMarksByConcept = new Map<string, number>();
  let totalCourseExamMarks = 0;
  for (const exam of course.exams) {
    for (const q of exam.questions) {
      totalCourseExamMarks += Math.max(0, q.marks);
      const uniqueCids = Array.from(new Set(q.conceptIds));
      if (uniqueCids.length === 0) continue;
      const share = Math.max(0, q.marks) / uniqueCids.length;
      for (const cid of uniqueCids) {
        totalExamMarksByConcept.set(cid, (totalExamMarksByConcept.get(cid) ?? 0) + share);
      }
    }
  }
  const conceptExamMarkSharePct = new Map<string, number>();
  if (totalCourseExamMarks > 0) {
    for (const [cid, marks] of totalExamMarksByConcept.entries()) {
      conceptExamMarkSharePct.set(cid, Math.round((marks / totalCourseExamMarks) * 100));
    }
  }

  // Max flashcard stability & qualified memoryScore per concept (for D1)
  const cardStrengthByConcept = new Map<string, { maxStability: number; maxQualifiedScore: number }>();
  for (const card of fsrsCards) {
    if (card.courseId !== courseId || !card.conceptId || (card.suspended ?? card.paused)) continue;
    let stability = 0;
    try {
      stability = Number(deserializeCard(card.cardJson)?.stability ?? 0);
    } catch {
      stability = 0;
    }
    const qualScore = card.reps >= 3 ? Number(card.memoryScore ?? 0) : 0;
    const prev = cardStrengthByConcept.get(card.conceptId) ?? {
      maxStability: 0,
      maxQualifiedScore: 0,
    };
    if (stability > prev.maxStability) prev.maxStability = stability;
    if (qualScore > prev.maxQualifiedScore) prev.maxQualifiedScore = qualScore;
    cardStrengthByConcept.set(card.conceptId, prev);
  }

  // Unresolved wrong item concepts (for D4a)
  const unresolvedWrongConcepts = new Set<string>();
  for (const w of wrongItems) {
    if (w.courseId !== courseId || w.resolved) continue;
    for (const cid of w.conceptIds) unresolvedWrongConcepts.add(cid);
  }

  const d1TransferGapIds = new Set<string>();
  const d2FluencyIllusionIds = new Set<string>();
  const d3Transitions: LongitudinalConceptTransition[] = [];
  const d4UnflaggedHighRiskIds = new Set<string>();
  const d4RemovableRedFlagIds = new Set<string>();

  for (const [cid, ctx] of Object.entries(course.concepts)) {
    const history = computeConceptLongitudinalHistory(cid, courseAttemptsAsc, course);
    const latestPoint = history.length > 0 ? history[history.length - 1] : null;
    const prog = conceptProgress[cid] ?? conceptProgress[`${courseId}:${cid}`];

    // D1: stability >= 14d OR (reps >= 3 && memoryScore >= 75), AND latest exam <= 50%
    const strength = cardStrengthByConcept.get(cid);
    if (
      latestPoint &&
      latestPoint.scorePct <= 50 &&
      strength &&
      (strength.maxStability >= 14 || strength.maxQualifiedScore >= 75)
    ) {
      d1TransferGapIds.add(cid);
    }

    // D2: >= 3 AI asks strictly BEFORE a submitted attempt with scorePct <= 55%
    if (prog && history.length > 0) {
      const timestamps = Array.isArray(prog.aiAskTimestamps)
        ? prog.aiAskTimestamps
            .map((iso) => Date.parse(iso))
            .filter((ms) => Number.isFinite(ms))
        : [];
      for (const pt of history) {
        if (pt.scorePct > 55) continue;
        const attemptMs = Date.parse(pt.dateIso);
        if (!Number.isFinite(attemptMs)) continue;
        if (timestamps.length > 0) {
          const priorAsks = timestamps.filter((ms) => ms < attemptMs).length;
          if (priorAsks >= 3) {
            d2FluencyIllusionIds.add(cid);
            break;
          }
        } else if (
          (prog.aiAskCount ?? 0) >= 3 &&
          prog.lastAiAskedAt &&
          Number.isFinite(Date.parse(prog.lastAiAskedAt)) &&
          Date.parse(prog.lastAiAskedAt) < attemptMs
        ) {
          d2FluencyIllusionIds.add(cid);
          break;
        }
      }
    }

    // D3: Longitudinal transition (pass line >= 75%, >= 2 attempts & at least 1 miss < 75%)
    if (history.length >= 2) {
      const firstMissIdx = history.findIndex((p) => p.scorePct < 75);
      if (firstMissIdx >= 0 && firstMissIdx < history.length) {
        const latest = history[history.length - 1];
        let state: LongitudinalTransitionState;
        if (latest.scorePct >= 75) {
          state = 'conquered';
        } else {
          const hadAnyPriorPass = history
            .slice(0, history.length - 1)
            .some((p) => p.scorePct >= 75);
          state = hadAnyPriorPass ? 'relapsed' : 'persistent';
        }
        d3Transitions.push({
          conceptId: cid,
          titleZh: ctx.concept.titleZh,
          titleEn: ctx.concept.titleEn,
          state,
          attemptCount: history.length,
          firstMissedPct: history[firstMissIdx].scorePct,
          latestPct: latest.scorePct,
          history,
        });
      }
    }

    // D4: Flag audits
    const flagColor = prog ? normalizeFlagColor(prog.flagColor, prog.flagged) : null;
    if (!flagColor) {
      if (unresolvedWrongConcepts.has(cid) || (latestPoint && latestPoint.scorePct <= 50)) {
        d4UnflaggedHighRiskIds.add(cid);
      }
    } else if (flagColor === 'red' && history.length >= 2) {
      const flaggedAtMs = prog?.flaggedAt
        ? Date.parse(prog.flaggedAt)
        : prog?.updatedAt
          ? Date.parse(prog.updatedAt)
          : 0;
      const postFlagHistory = Number.isFinite(flaggedAtMs)
        ? history.filter((p) => Date.parse(p.dateIso) > flaggedAtMs)
        : history;
      if (postFlagHistory.length >= 2) {
        const lastTwo = postFlagHistory.slice(-2);
        if (lastTwo.every((p) => p.scorePct >= 80)) {
          d4RemovableRedFlagIds.add(cid);
        }
      }
    }
  }

  // D5: Reuse existing `endCollapseDetected` strictly on non-custom exams (>=8q & >=75% completion)
  let qualifyingExamCount = 0;
  let collapseCount = 0;
  const collapsedTitles: string[] = [];
  for (const att of courseAttemptsAsc) {
    if (att.isCustomDrill) continue;
    const qs = resolveAttemptQuestions(att, course);
    if (qs.length < 8) continue;
    const answeredCount = qs.filter((q) => {
      const r = att.responses[q.id];
      return Boolean(
        r &&
          ((r.selectedKeys && r.selectedKeys.length > 0) ||
            (r.fillText && r.fillText.trim().length > 0) ||
            (r.draftText && r.draftText.trim().length > 0) ||
            (r.blankValues && Object.values(r.blankValues).some((v) => v.trim().length > 0)) ||
            (r.partDrafts && Object.values(r.partDrafts).some((v) => v.trim().length > 0)) ||
            r.submitted),
      );
    }).length;
    if (answeredCount / qs.length < 0.75) continue;

    qualifyingExamCount += 1;
    const examMeta = course.exams.find((e) => e.id === att.examId);
    const diag = computeExamDiagnostics({
      examId: att.examId,
      currentAttemptId: att.id,
      title: att.title || examMeta?.title || att.examId,
      course,
      questions: qs,
      responses: att.responses,
      elapsedSec: att.elapsedSec,
      passingPercent: att.passingPercent ?? examMeta?.passingPercent ?? 60,
      getConceptStatus,
      fsrsCards: [...fsrsCards],
    });
    if (diag.pacing.endCollapseDetected) {
      collapseCount += 1;
      collapsedTitles.push(diag.title);
    }
  }

  d3Transitions.sort((a, b) => {
    const order: Record<LongitudinalTransitionState, number> = {
      relapsed: 0,
      persistent: 1,
      conquered: 2,
    };
    return order[a.state] - order[b.state] || a.latestPct - b.latestPct;
  });

  return {
    d1TransferGapIds,
    d2FluencyIllusionIds,
    d3Transitions,
    d4UnflaggedHighRiskIds,
    d4RemovableRedFlagIds,
    d5Stamina: {
      qualifyingExamCount,
      collapseCount,
      collapsedTitles,
      shouldWarn: qualifyingExamCount >= 2 && collapseCount >= 1,
    },
    conceptExamMarkSharePct,
  };
}
