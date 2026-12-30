import type {
  AssessmentType,
  CognitiveLevel,
  CompiledCourse,
  CompiledQuestion,
  DifficultyBand,
  MasteryStatus,
} from '@schema/index';
import type {
  ConfidenceLevel,
  ExamAttemptRecord,
  QuestionResponse,
  StoredFsrsCard,
} from '@/engine/db';
import {
  ASSESSMENT_TYPE_META,
  DIFFICULTY_BAND_META,
  DIFFICULTY_BAND_ORDER,
  getDifficultyBand,
  inferFallbackDifficultyScore,
} from '@/lib/exam-taxonomy';
import { masteryToScore } from '@/lib/mastery';

export type SpeedAccuracyQuadrant = 'fast_right' | 'slow_right' | 'fast_wrong' | 'slow_wrong';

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
}

export interface PacingPoint {
  index: number; // 0-based
  questionId: string;
  actualSec: number;
  estimatedSec: number;
  ratio: number;
  isCorrect: boolean;
  isOverBudget: boolean; // > 1.5x
  isTimeSink: boolean; // > 1.5x AND wrong
  quadrant: SpeedAccuracyQuadrant;
  confidence?: ConfidenceLevel;
  difficultyScore: number;
}

export interface PacingAndStaminaDiagnostic {
  points: PacingPoint[];
  avgActualSec: number;
  avgEstimatedSec: number;
  paceDeviationPct: number; // (actual - est) / est * 100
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
  netGainQuestions: number; // wrongToRight - rightToWrong
  verdictZh: string;
  verdictEn: string;
}

export interface ConfidenceCalibrationDiagnostic {
  matrix: Record<ConfidenceLevel, { right: number; wrong: number }>;
  unrated: { right: number; wrong: number };
  highRiskBlindspots: string[]; // sure + wrong
  luckyGuesses: string[]; // guess + right
  calibrationNoteZh: string;
  calibrationNoteEn: string;
}

export interface ConceptRemediationRow {
  conceptId: string;
  titleEn: string;
  titleZh: string;
  moduleId?: string;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  masteryStatus: MasteryStatus;
  masteryScore: number;
  missedQuestionIds: string[];
  highRiskCount: number; // sure + wrong
  slowWrongCount: number;
  fastWrongCount: number;
  luckyGuessCount: number;
  timeSinkCount: number;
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

export interface ExamDiagnosticsReport {
  examId: string;
  title: string;
  courseId: string;
  earnedMarks: number;
  totalMarks: number;
  scorePct: number;
  accuracyPct: number;
  correctCount: number;
  questionCount: number;
  passingPercent: number;
  passed: boolean;
  deltaFromPassing: number;
  elapsedSec: number;
  avgSecPerQuestion: number;
  deltaFromHistoryPct: number | null;
  historyCompareBasis: 'same_exam' | 'recent_3' | null;
  badges: ExamHonorBadge[];
  strategyOneLinerZh: string;
  strategyOneLinerEn: string;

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

  // M3: AssessmentType Bento Breakdown
  assessmentTypes: AssessmentTypeDiagnostic[];
  weakestAssessmentType: AssessmentTypeDiagnostic | null;

  // M4: Pacing & Stamina Curve
  pacing: PacingAndStaminaDiagnostic;

  // M5: Speed x Accuracy Quadrant
  quadrants: SpeedAccuracyDiagnostic;

  // M6: Answer-Change Audit
  answerChangeAudit: AnswerChangeAuditDiagnostic;

  // M7: Metacognitive Confidence Calibration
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
}): ExamDiagnosticsReport {
  const {
    examId,
    currentAttemptId,
    title,
    course,
    questions,
    responses,
    elapsedSec,
    passingPercent,
    previousAttempts = [],
    getConceptStatus,
    fsrsCards,
  } = input;
  const nowMs = input.nowMs ?? Date.now();

  const isResponseAnswered = (resp: QuestionResponse | undefined): boolean => {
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
  };
  const answeredCount = questions.filter((q) => isResponseAnswered(responses[q.id])).length;
  const unansweredCount = questions.length - answeredCount;

  const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
  const earnedMarks = questions.reduce((s, q) => s + (responses[q.id]?.earnedMarks ?? 0), 0);
  const scorePct = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
  const correctCount = questions.filter((q) => Boolean(responses[q.id]?.isCorrect)).length;
  const accuracyPct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
  const passed = scorePct >= passingPercent;
  const deltaFromPassing = scorePct - passingPercent;
  const avgSecPerQuestion = questions.length > 0 ? Math.round(elapsedSec / questions.length) : 0;

  // Historical comparison: strictly exclude the current attempt so first-time exams never compare against themselves
  const completedPrev = previousAttempts
    .filter(
      (a) =>
        a.courseId === course.meta.id &&
        a.totalMarks > 0 &&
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

  // Accumulators
  const bandAcc = new Map<
    DifficultyBand,
    {
      count: number;
      correct: number;
      earned: number;
      total: number;
      timeSec: number;
      explicitCount: number;
    }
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
  const highRiskBlindspots: string[] = [];
  const luckyGuesses: string[] = [];
  const wrongOrWeakQuestions: CompiledQuestion[] = [];

  const conceptAcc = new Map<
    string,
    {
      earned: number;
      total: number;
      missedQuestionIds: string[];
      highRiskCount: number;
      slowWrongCount: number;
      fastWrongCount: number;
      luckyGuessCount: number;
      timeSinkCount: number;
      sampleMistake?: ConceptRemediationRow['sampleMistake'];
    }
  >();

  let sumActualSec = 0;
  let sumEstimatedSec = 0;

  questions.forEach((q, idx) => {
    const resp = responses[q.id];
    const earned = resp?.earnedMarks ?? 0;
    const isCorrect = Boolean(resp?.isCorrect);
    const actualSec = Math.max(0, Math.round(resp?.timeSpentSec ?? 0));
    const estimatedSec = Math.max(15, q.estimatedSec);
    const ratio = actualSec / estimatedSec;
    const isSlow = actualSec > estimatedSec * 1.15;
    const isOverBudget = actualSec > estimatedSec * 1.5;
    const isTimeSink = isOverBudget && !isCorrect;
    const quadrant: SpeedAccuracyQuadrant = isCorrect
      ? isSlow
        ? 'slow_right'
        : 'fast_right'
      : isSlow
        ? 'slow_wrong'
        : 'fast_wrong';

    sumActualSec += actualSec;
    sumEstimatedSec += estimatedSec;

    const effDiff = q.difficultyScore ?? inferFallbackDifficultyScore(q.cognitiveLevel);
    const band = getDifficultyBand(effDiff);
    const bEntry = bandAcc.get(band)!;
    bEntry.count++;
    if (isCorrect) bEntry.correct++;
    bEntry.earned += earned;
    bEntry.total += q.marks;
    bEntry.timeSec += actualSec;
    if (q.difficultyScore !== undefined) bEntry.explicitCount++;

    // Assessment type: prefer granular sub-part annotations when present on composite questions
    const typesForQ: Array<{ type: AssessmentType; earned: number; total: number; missed: boolean }> = [];
    const annotatedParts = (q.parts ?? []).filter((p) => Boolean(p.assessmentType));
    if (annotatedParts.length > 0) {
      for (const part of annotatedParts) {
        const partEarned = resp?.partEarnedMarks?.[part.id] ?? 0;
        typesForQ.push({
          type: part.assessmentType!,
          earned: partEarned,
          total: part.marks,
          missed: partEarned < part.marks,
        });
      }
    } else if (q.assessmentType) {
      typesForQ.push({ type: q.assessmentType, earned, total: q.marks, missed: !isCorrect });
    }
    for (const item of typesForQ) {
      const cur = typeAcc.get(item.type) ?? {
        questionIds: [],
        wrongQuestionIds: [],
        earned: 0,
        total: 0,
      };
      if (!cur.questionIds.includes(q.id)) cur.questionIds.push(q.id);
      if (item.missed && !cur.wrongQuestionIds.includes(q.id)) cur.wrongQuestionIds.push(q.id);
      cur.earned += item.earned;
      cur.total += item.total;
      typeAcc.set(item.type, cur);
    }

    const cog = cogAcc.get(q.cognitiveLevel) ?? { earned: 0, total: 0 };
    cog.earned += earned;
    cog.total += q.marks;
    cogAcc.set(q.cognitiveLevel, cog);

    pacingPoints.push({
      index: idx,
      questionId: q.id,
      actualSec,
      estimatedSec,
      ratio: Number(ratio.toFixed(2)),
      isCorrect,
      isOverBudget,
      isTimeSink,
      quadrant,
      confidence: resp?.confidence,
      difficultyScore: effDiff,
    });

    quadrantCounts[quadrant]++;
    quadrantIds[quadrant].push(q.id);

    // M6: Answer-change audit (using first recorded 'from' vs final selection against answer key)
    const changes = resp?.answerChanges ?? [];
    if (changes.length > 0 && q.answer && q.answer.length > 0) {
      totalChanges += changes.length;
      questionsChanged++;
      const initialKeys = changes[0].from;
      const finalKeys = resp?.selectedKeys ?? changes[changes.length - 1].to;
      const initialCorrect = keysEqualAsSet(initialKeys, q.answer);
      const finalCorrect = keysEqualAsSet(finalKeys, q.answer);
      if (!initialCorrect && finalCorrect) wrongToRight++;
      else if (initialCorrect && !finalCorrect) rightToWrong++;
      else if (!initialCorrect && !finalCorrect) wrongToWrong++;
    }

    // M7: Confidence calibration
    const conf = resp?.confidence;
    if (conf === 'sure' || conf === 'unsure' || conf === 'guess') {
      if (isCorrect) confMatrix[conf].right++;
      else confMatrix[conf].wrong++;
      if (conf === 'sure' && !isCorrect) highRiskBlindspots.push(q.id);
      if (conf === 'guess' && isCorrect) luckyGuesses.push(q.id);
    } else {
      if (isCorrect) unratedConf.right++;
      else unratedConf.wrong++;
    }

    if (!isCorrect || conf === 'guess' || resp?.flagged) {
      wrongOrWeakQuestions.push(q);
    }

    // M8: Concept remediation aggregation
    const isHighRisk = conf === 'sure' && !isCorrect;
    const isLuckyGuess = conf === 'guess' && isCorrect;
    for (const cid of q.conceptIds) {
      const cAcc = conceptAcc.get(cid) ?? {
        earned: 0,
        total: 0,
        missedQuestionIds: [],
        highRiskCount: 0,
        slowWrongCount: 0,
        fastWrongCount: 0,
        luckyGuessCount: 0,
        timeSinkCount: 0,
      };
      cAcc.earned += earned;
      cAcc.total += q.marks;
      if (!isCorrect) {
        cAcc.missedQuestionIds.push(q.id);
        if (!cAcc.sampleMistake) {
          cAcc.sampleMistake = {
            questionId: q.id,
            questionIndex: idx,
            selectedKeys: resp?.selectedKeys,
            timeSpentSec: actualSec,
          };
        }
      }
      if (isHighRisk) cAcc.highRiskCount++;
      if (quadrant === 'slow_wrong') cAcc.slowWrongCount++;
      if (quadrant === 'fast_wrong') cAcc.fastWrongCount++;
      if (isLuckyGuess) cAcc.luckyGuessCount++;
      if (isTimeSink) cAcc.timeSinkCount++;
      conceptAcc.set(cid, cAcc);
    }
  });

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
      earnedMarks: acc.earned,
      totalMarks: acc.total,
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
          summaryZh: `能力断层出现在「${curr.rangeLabel} ${curr.labelZh} (${curr.accuracyPct}%) → ${next.rangeLabel} ${next.labelZh} (${next.accuracyPct}%)」，骤降 ${drop} 个百分点`,
          summaryEn: `Accuracy cliff from ${curr.rangeLabel} ${curr.labelEn} (${curr.accuracyPct}%) to ${next.rangeLabel} ${next.labelEn} (${next.accuracyPct}%), a -${drop}pt drop`,
        };
      }
    }
  }

  // M3: AssessmentType breakdown
  const totalLostMarks = Math.max(0, totalMarks - earnedMarks);
  const assessmentTypes: AssessmentTypeDiagnostic[] = Array.from(typeAcc.entries())
    .map(([type, acc]) => {
      const meta = ASSESSMENT_TYPE_META[type];
      const lostMarks = Math.max(0, acc.total - acc.earned);
      return {
        type,
        labelZh: meta.labelZh,
        labelEn: meta.labelEn,
        shortZh: meta.shortZh,
        shortEn: meta.shortEn,
        questionCount: acc.questionIds.length,
        questionIds: acc.questionIds,
        wrongQuestionIds: acc.wrongQuestionIds,
        earnedMarks: acc.earned,
        totalMarks: acc.total,
        accuracyPct: acc.total > 0 ? Math.round((acc.earned / acc.total) * 100) : 0,
        lostMarks,
        lostSharePct: totalLostMarks > 0 ? Math.round((lostMarks / totalLostMarks) * 100) : 0,
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.lostMarks - a.lostMarks);

  const weakestAssessmentType =
    assessmentTypes.find((t) => t.lostMarks > 0) ?? assessmentTypes[0] ?? null;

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
  const timeSinks = pacingPoints.filter((p) => p.isTimeSink).sort((a, b) => b.actualSec - a.actualSec);
  const paceDeviationPct =
    sumEstimatedSec > 0 ? Math.round(((sumActualSec - sumEstimatedSec) / sumEstimatedSec) * 100) : 0;

  // M6: Answer-change verdict
  const netGainQuestions = wrongToRight - rightToWrong;
  let answerChangeVerdictZh = '本场无改答案记录，作答决断干脆。';
  let answerChangeVerdictEn = 'No answer changes recorded this attempt.';
  if (totalChanges > 0) {
    if (rightToWrong > wrongToRight) {
      answerChangeVerdictZh = `本场 ${questionsChanged} 题修改答案，其中 ${rightToWrong} 次「对改错」（净损 ${Math.abs(netGainQuestions)} 题）。建议无确凿反证时信任第一直觉。`;
      answerChangeVerdictEn = `${questionsChanged} changed item(s) with ${rightToWrong} right→wrong reversals (net ${netGainQuestions}). Trust your first instinct unless you find concrete counter-evidence.`;
    } else if (wrongToRight > rightToWrong) {
      answerChangeVerdictZh = `本场复核有效救回 ${wrongToRight} 题（净增 +${netGainQuestions} 题），检查习惯正在为你稳定提分。`;
      answerChangeVerdictEn = `Reviewing saved ${wrongToRight} item(s) (net +${netGainQuestions}). Keep your structured verification pass.`;
    } else {
      answerChangeVerdictZh = `本场修改答案 ${questionsChanged} 题（错改对 ${wrongToRight} / 对改错 ${rightToWrong} / 错改错 ${wrongToWrong}），收益持平。`;
      answerChangeVerdictEn = `${questionsChanged} item(s) changed (${wrongToRight} W→R, ${rightToWrong} R→W, ${wrongToWrong} W→W), net neutral.`;
    }
  }

  // M7: Confidence calibration note
  const calibrationNoteZh =
    highRiskBlindspots.length > 0
      ? `发现 ${highRiskBlindspots.length} 道「确定却答错」的高危盲区题，以及 ${luckyGuesses.length} 道「蒙对」的伪掌握题，必须优先复盘！`
      : luckyGuesses.length > 0
        ? `无「确定却答错」盲区，但有 ${luckyGuesses.length} 道题靠蒙答对，建议纳入闪卡巩固防考场失手。`
        : '元认知校准良好：确定作答的题目全部准确。';
  const calibrationNoteEn =
    highRiskBlindspots.length > 0
      ? `${highRiskBlindspots.length} high-risk blindspot(s) (marked Sure yet wrong) and ${luckyGuesses.length} lucky guess(es) require immediate review.`
      : luckyGuesses.length > 0
        ? `Zero high-risk blindspots, but ${luckyGuesses.length} lucky guess(es) should be reinforced in flashcards.`
        : 'Strong metacognitive calibration: all Sure responses were correct.';

  // M8: 4D Concept Remediation Matrix with deterministic priority formula
  // RemediationPriority(c) = 3 * highRiskBlindspot + 2 * slowWrong + 1.5 * fastWrong + 1 * luckyGuess + 1.5 * timeSink
  const conceptMatrix: ConceptRemediationRow[] = Array.from(conceptAcc.entries())
    .map(([conceptId, acc]) => {
      const concept = course.concepts[conceptId]?.concept;
      const masteryStatus = getConceptStatus(conceptId);
      const linkedCards = fsrsCards.filter((c) => c.conceptId === conceptId);
      const dueCardCount = linkedCards.filter((c) => c.dueAt <= nowMs).length;
      const totalCardLapses = linkedCards.reduce((s, c) => s + c.lapses, 0);
      const priority = Number(
        (
          3 * acc.highRiskCount +
          2 * acc.slowWrongCount +
          1.5 * acc.fastWrongCount +
          1 * acc.luckyGuessCount +
          1.5 * acc.timeSinkCount
        ).toFixed(2),
      );
      return {
        conceptId,
        titleEn: concept?.titleEn ?? conceptId,
        titleZh: concept?.titleZh ?? conceptId,
        moduleId: concept?.moduleId,
        earnedMarks: acc.earned,
        totalMarks: acc.total,
        scorePct: acc.total > 0 ? Math.round((acc.earned / acc.total) * 100) : 0,
        masteryStatus,
        masteryScore: masteryToScore(masteryStatus),
        missedQuestionIds: acc.missedQuestionIds,
        highRiskCount: acc.highRiskCount,
        slowWrongCount: acc.slowWrongCount,
        fastWrongCount: acc.fastWrongCount,
        luckyGuessCount: acc.luckyGuessCount,
        timeSinkCount: acc.timeSinkCount,
        remediationPriority: priority,
        linkedCardCount: linkedCards.length,
        dueCardCount,
        totalCardLapses,
        sampleMistake: acc.sampleMistake,
      };
    })
    .sort((a, b) => b.remediationPriority - a.remediationPriority || a.scorePct - b.scorePct);

  // M1: Honor badges
  const badges: ExamHonorBadge[] = [];
  if (scorePct === 100 && questions.length > 0) {
    badges.push({
      id: 'flawless',
      labelZh: '零失误收官',
      labelEn: 'Flawless Clear',
      detailZh: '全场满分 100%',
      detailEn: 'Perfect 100% score',
      tone: 'ok',
    });
  }
  const hardExact = difficultyBands.find((b) => b.band === 'hard' && b.questionCount >= 2);
  const upperExact = difficultyBands.find((b) => b.band === 'upper_medium' && b.questionCount >= 2);
  const hardBand = hardExact ?? upperExact;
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
  const avgActualSecVal =
    pacingPoints.length > 0 ? Math.round(sumActualSec / pacingPoints.length) : 0;
  if (
    timeSinks.length === 0 &&
    !endCollapseDetected &&
    pacingPoints.length >= 3 &&
    answeredCount >= Math.max(3, Math.ceil(questions.length * 0.6)) &&
    (passed || accuracyPct >= 60) &&
    avgActualSecVal >= 3
  ) {
    badges.push({
      id: 'pacing_master',
      labelZh: '节奏大师',
      labelEn: 'Pacing Master',
      detailZh: '0 个时间沉没黑洞且全程无疲软',
      detailEn: 'Zero time sinks & steady stamina',
      tone: 'ok',
    });
  }
  if (highRiskBlindspots.length === 0 && confMatrix.sure.right >= 3) {
    badges.push({
      id: 'calibrated',
      labelZh: '直觉精准',
      labelEn: 'Calibrated Mind',
      detailZh: '所有「确定」选项 100% 命中',
      detailEn: '100% accuracy on Sure items',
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

  // Strategy one-liner
  let strategyOneLinerZh = '整体表现扎实，继续按 FSRS 节奏保持即可。';
  let strategyOneLinerEn = 'Solid overall execution; keep steady FSRS cadence.';
  if (unansweredCount > 0 && unansweredCount >= Math.ceil(questions.length * 0.35)) {
    strategyOneLinerZh = `本场有 ${unansweredCount}/${questions.length} 题未作答，建议先按完整时间预算做完再结合 8 维诊断定向提分。`;
    strategyOneLinerEn = `${unansweredCount}/${questions.length} item(s) were left unanswered; complete a full timed pass first for sharper pacing insights.`;
  } else if (highRiskBlindspots.length > 0) {
    strategyOneLinerZh = `优先清除 ${highRiskBlindspots.length} 道「确定却错」高危盲区，再补齐 Top 薄弱知识点，提分效率最高。`;
    strategyOneLinerEn = `Clear ${highRiskBlindspots.length} high-risk blindspot(s) first, then reinforce the top weak concepts for fastest score gain.`;
  } else if (timeSinks.length > 0) {
    strategyOneLinerZh = `你在 ${timeSinks.length} 道题陷入超时沉没并答错，下次遇到超 1.5× 预算未果应果断标旗跳过。`;
    strategyOneLinerEn = `${timeSinks.length} time-sink question(s) drained your budget without points; flag and skip past 1.5× budget next time.`;
  } else if (quadrantCounts.fast_wrong >= quadrantCounts.slow_wrong && quadrantCounts.fast_wrong > 0) {
    strategyOneLinerZh = `失分以「快而错 (${quadrantCounts.fast_wrong} 题)」为主，放慢审题圈约束词即可立竿见影提分。`;
    strategyOneLinerEn = `Most misses are fast-wrong (${quadrantCounts.fast_wrong}); slowing down to circle stem constraints will yield immediate gains.`;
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
    accuracyPct,
    correctCount,
    questionCount: questions.length,
    passingPercent,
    passed,
    deltaFromPassing,
    elapsedSec,
    avgSecPerQuestion,
    deltaFromHistoryPct,
    historyCompareBasis,
    badges,
    strategyOneLinerZh,
    strategyOneLinerEn,
    difficultyBands,
    difficultyCliff,
    assessmentTypes,
    weakestAssessmentType,
    pacing: {
      points: pacingPoints,
      avgActualSec:
        pacingPoints.length > 0 ? Math.round(sumActualSec / pacingPoints.length) : 0,
      avgEstimatedSec:
        pacingPoints.length > 0 ? Math.round(sumEstimatedSec / pacingPoints.length) : 0,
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
      highRiskBlindspots,
      luckyGuesses,
      calibrationNoteZh,
      calibrationNoteEn,
    },
    conceptMatrix,
    cognitiveRows: Array.from(cogAcc.entries()).map(([level, v]) => ({
      level,
      pct: v.total > 0 ? Math.round((v.earned / v.total) * 100) : 0,
      ...v,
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
