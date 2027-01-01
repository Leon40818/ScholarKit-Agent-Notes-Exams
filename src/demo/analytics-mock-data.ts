import type {
  AssessmentType,
  CompiledCourse,
  CompiledExam,
  CompiledQuestion,
  DifficultyScore,
  MasteryStatus,
  ObjectiveAssessmentType,
  SubjectiveAssessmentType,
} from '@schema/index';
import type {
  ConceptCollectionRecord,
  ConceptProgressRecord,
  ConfidenceLevel,
  DailyStudyStatRecord,
  ExamAttemptRecord,
  FsrsRatingKey,
  FsrsReviewLogRecord,
  ProgressSnapshot,
  QuestionResponse,
  StoredFsrsCard,
  StudyReportRecord,
  WrongItemRecord,
} from '@/engine/db';
import { State } from 'ts-fsrs';
import { createInitialFsrsCard, serializeCard } from '@/engine/fsrs';
import { buildConceptCardFrontHtml } from '@/lib/concept-cues';
import { saveCourseExamDate } from '@/lib/exam-sprint';
import { getLocalDateKey } from '@/lib/learning-analytics';
import type { FlagColor } from '@/lib/flags';
import type { QuestionTelemetry } from '@/lib/exam-telemetry';

export type DemoScenarioId = 'sprint_full' | 'touch_degraded' | 'crisis_rescue';

export interface DemoScenarioMeta {
  id: DemoScenarioId;
  labelZh: string;
  labelEn: string;
  taglineZh: string;
  taglineEn: string;
  badgeZh: string;
  badgeEn: string;
  daysUntilExam: number;
}

export const DEMO_SCENARIOS: readonly DemoScenarioMeta[] = [
  {
    id: 'sprint_full',
    labelZh: '桌面全信号冲刺',
    labelEn: 'Desktop Full-Signal Sprint',
    taglineZh:
      '45 天连续复习 · 5 场跨 21 天进阶模考（56% → 81%，含 32 题全真综合大卷）· 解锁完整 IQR 四分位盒须图、四象限、自评盲区与 AI 报告',
    taglineEn:
      '45-day streak · 5 progressive mocks over 21 days (56% → 81%, ending on the 32-question comprehensive paper) · Full IQR box plots, 4-quadrant mastery & AI reports',
    badgeZh: '全信号满配',
    badgeEn: 'Full Signals',
    daysUntilExam: 9,
  },
  {
    id: 'touch_degraded',
    labelZh: '触屏零标注降级',
    labelEn: 'Touch Zero-Tag Graceful Mode',
    taglineZh:
      '从未手点「真会/蒙的」与笔记自评、纯平板触屏作答 — 演示自适应引擎如何盲视正误优雅降级，并切换实考耗时对照与触屏时间线',
    taglineEn:
      'Zero confidence tags, zero note self-ratings, pure touch input — showcases correctness-blind graceful degradation, score-vs-time fallback & touch timelines',
    badgeZh: '自适应降级',
    badgeEn: 'Adaptive Fallback',
    daysUntilExam: 14,
  },
  {
    id: 'crisis_rescue',
    labelZh: '考前高危急救',
    labelEn: 'Pre-Exam Crisis Rescue',
    taglineZh:
      '距考仅 4 天 · 两场模考未过线（47.5% → 52.5%）· 高超时卡壳、误排正解、多顽固高遗忘卡，集中检验红警诊断与急救处方',
    taglineEn:
      '4 days to exam · 2 below-passing mocks (47.5% → 52.5%) · Heavy time sinks, eliminated-correct alerts & leech cards highlighting emergency triage',
    badgeZh: '高压红警态',
    badgeEn: 'High-Alert Triage',
    daysUntilExam: 4,
  },
];

export interface AnalyticsDemoBundle {
  scenario: DemoScenarioMeta;
  course: CompiledCourse;
  snapshot: ProgressSnapshot;
  summary: {
    moduleCount: number;
    conceptCount: number;
    assessedConceptCount: number;
    attemptCount: number;
    totalTelemetryQuestions: number;
    activeStudyDays: number;
    reviewLogCount: number;
    unresolvedWrongCount: number;
    archivedReportCount: number;
  };
}

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) so every scenario is 100% reproducible
// ---------------------------------------------------------------------------

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr: string): () => number {
  let a = hashString(seedStr) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

// ---------------------------------------------------------------------------
// Step 1: Enrich Course Copy (Memory-Only) with Rich Assessment Types & 1–10 Difficulty
// ---------------------------------------------------------------------------

const DEMO_OBJECTIVE_TYPE_POOL: readonly ObjectiveAssessmentType[] = [
  'concept_definition',
  'boundary_discrimination',
  'scenario_selection',
  'calculation_trace',
  'logical_inference',
  'exception_violation',
  'misconception_critique',
  'clue_evidence',
  'visual_data_transfer',
];

function inferDemoAssessmentType(q: CompiledQuestion, index: number): AssessmentType {
  if (q.assessmentType) return q.assessmentType;
  if (q.type === 'short_answer' || q.type === 'composite') {
    return q.cognitiveLevel === 'analysis' ? 'comparative_tradeoff' : 'scenario_calculation';
  }
  const stem = `${q.stemPlain || ''} ${q.stemHtml || ''}`.toLowerCase();
  if (/\b(not|except|violat|invalid|false|incorrect)\b|违背|不属于|错误的是/.test(stem)) {
    return 'exception_violation';
  }
  if (/\b(calculate|compute|trace|schedule|table|figure|diagram|matrix|tree|graph|sql|select)\b|计算|推导|追踪|图示/.test(stem)) {
    return index % 3 === 0 ? 'visual_data_transfer' : 'calculation_trace';
  }
  if (/\b(difference|compare|versus|vs\.|distinguish|contrast)\b|区别|对比|辨析/.test(stem)) {
    return 'boundary_discrimination';
  }
  if (/\b(scenario|company|bank|hospital|warehouse|system requires|best choice|recommend)\b|场景|选型|方案/.test(stem)) {
    return 'scenario_selection';
  }
  // Ensure even high-N spread across primary types so N>=6 timing drilldowns activate cleanly
  const weighted: readonly ObjectiveAssessmentType[] = [
    'concept_definition',
    'boundary_discrimination',
    'scenario_selection',
    'calculation_trace',
    'logical_inference',
    'exception_violation',
    'misconception_critique',
    'clue_evidence',
    'visual_data_transfer',
    'boundary_discrimination',
    'scenario_selection',
    'calculation_trace',
  ];
  return weighted[index % weighted.length] ?? DEMO_OBJECTIVE_TYPE_POOL[index % DEMO_OBJECTIVE_TYPE_POOL.length];
}

function inferDemoDifficultyScore(q: CompiledQuestion, index: number): DifficultyScore {
  if (typeof q.difficultyScore === 'number' && q.difficultyScore >= 1 && q.difficultyScore <= 10) {
    return q.difficultyScore;
  }
  // Create a crisp, realistic 1..10 ladder across a 40-question mock exam
  const pattern: readonly DifficultyScore[] = [
    2, 2, 3, 3, 4, 4, 4, 5, 5, 5,
    6, 6, 6, 7, 7, 7, 8, 8, 9, 10,
  ];
  const base = pattern[index % pattern.length];
  if (q.cognitiveLevel === 'recall') return Math.min(4, base) as DifficultyScore;
  if (q.cognitiveLevel === 'analysis') return Math.max(7, base) as DifficultyScore;
  return base;
}

function inferEstimatedSec(score: DifficultyScore, type: CompiledQuestion['type']): number {
  if (type === 'composite') return 210;
  if (type === 'short_answer') return 150;
  if (score <= 2) return 42;
  if (score <= 4) return 58;
  if (score <= 6) return 78;
  if (score <= 8) return 98;
  return 122;
}

export const DEMO_SUBJECTIVE_PAPER_ID = 'demo-subjective-paper';

const ALL_7_SUBJECTIVE_TYPES: readonly SubjectiveAssessmentType[] = [
  'scenario_recall_definition',
  'scenario_calculation',
  'trace_execution',
  'comparative_tradeoff',
  'diagnosis_and_fix',
  'solution_design',
  'proof_and_argument',
];

function countSubjectiveQuestions(exams: readonly CompiledExam[]): number {
  let count = 0;
  for (const exam of exams) {
    for (const q of exam.questions) {
      if (q.type === 'short_answer') {
        count += 1;
      } else if (
        q.type === 'composite' &&
        q.parts?.some((p) => p.kind !== 'fill_blank' && (p.rubric?.length ?? 0) > 0)
      ) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Returns a pure in-memory enriched clone of `course` so legacy exams lacking explicit
 * `assessmentType` / `difficultyScore` render the complete multi-dimensional diagnostic suite.
 * If the host course has fewer than 4 subjective questions, synthesizes an in-memory
 * `demo-subjective-paper` covering all 7 subjective assessment types (v4.5 T4).
 * Never mutates the original course or any file on disk.
 */
export function enrichCourseForAnalyticsDemo(course: CompiledCourse): CompiledCourse {
  const enrichedExams: CompiledExam[] = course.exams.map((exam) => ({
    ...exam,
    questions: exam.questions.map((q, idx) => {
      const difficultyScore = inferDemoDifficultyScore(q, idx);
      const assessmentType = inferDemoAssessmentType(q, idx);
      return {
        ...q,
        difficultyScore,
        assessmentType,
        estimatedSec: q.estimatedSec || inferEstimatedSec(difficultyScore, q.type),
      };
    }),
  }));

  const existingSubjectiveCount = countSubjectiveQuestions(enrichedExams);
  const alreadyHasDemoPaper = enrichedExams.some((e) => e.id === DEMO_SUBJECTIVE_PAPER_ID);
  if (existingSubjectiveCount < 4 && !alreadyHasDemoPaper) {
    const objConceptIds = Array.from(
      new Set(
        enrichedExams.flatMap((ex) =>
          ex.questions.flatMap((q) =>
            q.conceptIds.filter((cid) => Boolean(course.concepts[cid])),
          ),
        ),
      ),
    );
    const fallbackConceptIds = Object.keys(course.concepts);
    const targetConceptIds = Array.from(new Set([...objConceptIds, ...fallbackConceptIds])).slice(
      0,
      8,
    );

    if (targetConceptIds.length >= 2) {
      const synthQuestions: CompiledQuestion[] = targetConceptIds.map((cid, idx) => {
        const concept = course.concepts[cid]?.concept;
        const subType = ALL_7_SUBJECTIVE_TYPES[idx % ALL_7_SUBJECTIVE_TYPES.length];
        const diffScore = (Math.min(9, 4 + idx) as DifficultyScore);
        const titleZh = concept?.titleZh ?? cid;
        const titleEn = concept?.titleEn ?? cid;
        const marks = 4;
        return {
          id: `demo-sub-q${idx + 1}`,
          examId: DEMO_SUBJECTIVE_PAPER_ID,
          courseId: course.meta.id,
          type: 'short_answer',
          marks,
          cognitiveLevel: idx >= 4 ? 'analysis' : idx >= 2 ? 'application' : 'understanding',
          difficultyScore: diffScore,
          assessmentType: subType,
          estimatedSec: 150,
          conceptIds: [cid],
          stemPlain: `Explain and apply ${titleEn} (${titleZh}) with concrete rubric steps.`,
          stemHtml: `<p><strong>[主观演练 #${idx + 1}]</strong> 请结合核心机制与边界条件，系统阐述并应用「${titleZh}」（<em>${titleEn}</em>）。</p>`,
          referenceAnswerEnHtml: `<p>State the formal invariant of <strong>${titleEn}</strong>, demonstrate each step clearly, and verify edge-case constraints.</p>`,
          referenceAnswerZhHtml: `<p>先写出「${titleZh}」的核心不变量，再给出完整推导/操作步骤，最后校验反例与边界条件。</p>`,
          explanationHtml: `<p>本题聚焦「${titleZh}」在主观大题中的完整复现与迁移能力。</p>`,
          hints: [`先回忆「${titleZh}」的核心定义与成立边界，再分步骤对应踩分点。`],
          rubric: [
            {
              id: `r${idx + 1}-a`,
              marks: 2,
              criterionEn: `Accurately state core definition & invariant of ${titleEn}`,
              criterionZh: `准确写出「${titleZh}」的核心定义与成立前提`,
            },
            {
              id: `r${idx + 1}-b`,
              marks: 2,
              criterionEn: `Complete step-by-step trace / edge-case justification`,
              criterionZh: `给出完整推导/对比步骤并覆盖关键边界反例`,
            },
          ],
        };
      });

      enrichedExams.push({
        id: DEMO_SUBJECTIVE_PAPER_ID,
        courseId: course.meta.id,
        title: '综合主观大题演练卷（跨卷诊断演示）',
        subtitle: '覆盖 7 类主观考察维度 · 仅内存演示',
        modeDefault: 'practice',
        passingPercent: 60,
        timeLimitMinutes: 45,
        totalMarks: synthQuestions.reduce((s, q) => s + q.marks, 0),
        questions: synthQuestions,
      });
    }
  }

  return {
    ...course,
    exams: enrichedExams,
  };
}

// ---------------------------------------------------------------------------
// Step 2: Realistic Question Response & 4-Signal Telemetry Synthesizer
// ---------------------------------------------------------------------------

function getCorrectKeys(q: CompiledQuestion): string[] {
  if (Array.isArray(q.answer) && q.answer.length > 0) return q.answer;
  if (q.type === 'true_false') return [q.options?.[0]?.key ?? 'T'];
  return ['A'];
}

function getAllOptionKeys(q: CompiledQuestion): string[] {
  if (Array.isArray(q.options) && q.options.length > 0) {
    return q.options.map((o) => o.key);
  }
  if (q.type === 'true_false') return ['true', 'false'];
  return ['A', 'B', 'C', 'D'];
}

type SyntheticPattern =
  | 'solid_decisive'
  | 'hesitant_fixed_right'
  | 'lucky_guess'
  | 'eliminated_correct'
  | 'overthought_reversed_wrong'
  | 'time_sink_wrong'
  | 'rushed_wrong'
  | 'concept_gap_wrong';

function synthesizeQuestionResponse(params: {
  q: CompiledQuestion;
  qIndex: number;
  totalQuestions: number;
  pattern: SyntheticPattern;
  scenario: DemoScenarioId;
  rng: () => number;
  attemptStartMs: number;
}): QuestionResponse {
  const { q, qIndex, totalQuestions, pattern, scenario, rng, attemptStartMs } = params;
  const budget = q.estimatedSec || 75;
  const correctKeys = getCorrectKeys(q);
  const allKeys = getAllOptionKeys(q);
  const wrongKeys = allKeys.filter((k) => !correctKeys.includes(k));
  const primaryCorrect = correctKeys[0] ?? 'A';
  const wrongA = wrongKeys[0] ?? 'B';
  const wrongB = wrongKeys[1] ?? wrongA;
  const wrongC = wrongKeys[2] ?? wrongB;

  const isTouch = scenario === 'touch_degraded';
  const isObjective =
    q.type === 'single_choice' ||
    q.type === 'multi_choice' ||
    q.type === 'true_false' ||
    q.type === 'roman_combo';
  const lateFactor = qIndex >= Math.floor(totalQuestions * 0.72) ? 1.16 : 1.0;

  let isCorrect = true;
  let selectedKeys = [...correctKeys];
  let confidence: ConfidenceLevel | undefined = isTouch ? undefined : 'sure';
  let activeTimeSec = Math.round(budget * (0.65 + rng() * 0.35) * lateFactor);
  let idleTimeSec = rng() < 0.14 ? randInt(rng, 4, 18) : 0;
  let visitCount = 1;
  let timeToFirstActionSec = Math.max(8, Math.round(activeTimeSec * (0.38 + rng() * 0.18)));
  let eliminatedKeys: string[] | undefined;
  let eliminatedCorrectKey: boolean | undefined;
  let answerChanges: Array<{ atMs: number; from: string[]; to: string[] }> | undefined;
  let optionHoverAlternations = isTouch ? undefined : randInt(rng, 1, 2);
  let contestedPair: [string, string] | undefined;
  let flagged = false;

  switch (pattern) {
    case 'solid_decisive': {
      isCorrect = true;
      selectedKeys = [...correctKeys];
      confidence = isTouch ? undefined : 'sure';
      activeTimeSec = Math.max(22, Math.round(budget * (0.58 + rng() * 0.32) * lateFactor));
      timeToFirstActionSec = Math.max(10, Math.round(activeTimeSec * 0.45));
      if (isObjective && wrongKeys.length >= 2 && rng() < 0.45) {
        eliminatedKeys = [wrongB];
      }
      break;
    }
    case 'hesitant_fixed_right': {
      isCorrect = true;
      selectedKeys = [...correctKeys];
      confidence = isTouch ? undefined : 'unsure';
      activeTimeSec = Math.round(budget * (1.05 + rng() * 0.35));
      visitCount = 2;
      timeToFirstActionSec = Math.round(activeTimeSec * 0.34);
      answerChanges = [
        {
          atMs: attemptStartMs + (qIndex * 65 + 22) * 1000,
          from: [wrongA],
          to: [...correctKeys],
        },
      ];
      if (isObjective && wrongKeys.length >= 2) {
        eliminatedKeys = [wrongB, wrongC].filter((k, i, arr) => arr.indexOf(k) === i);
      }
      if (!isTouch) {
        optionHoverAlternations = randInt(rng, 4, 7);
        contestedPair = [primaryCorrect, wrongA];
      }
      flagged = true;
      break;
    }
    case 'lucky_guess': {
      isCorrect = true;
      selectedKeys = [...correctKeys];
      confidence = isTouch ? undefined : 'guess';
      activeTimeSec = Math.max(12, Math.round(budget * (0.2 + rng() * 0.14)));
      timeToFirstActionSec = Math.max(5, Math.round(activeTimeSec * 0.45));
      if (!isTouch) optionHoverAlternations = 1;
      break;
    }
    case 'eliminated_correct': {
      isCorrect = false;
      selectedKeys = [wrongA];
      confidence = isTouch ? undefined : 'unsure';
      activeTimeSec = Math.round(budget * (1.1 + rng() * 0.32));
      visitCount = 2;
      timeToFirstActionSec = Math.round(activeTimeSec * 0.3);
      eliminatedKeys = [primaryCorrect, wrongB];
      eliminatedCorrectKey = true;
      if (!isTouch) {
        optionHoverAlternations = randInt(rng, 5, 8);
        contestedPair = [primaryCorrect, wrongA];
      }
      flagged = true;
      break;
    }
    case 'overthought_reversed_wrong': {
      isCorrect = false;
      selectedKeys = [wrongA];
      confidence = isTouch ? undefined : 'sure';
      activeTimeSec = Math.round(budget * (1.2 + rng() * 0.35));
      visitCount = 2;
      timeToFirstActionSec = Math.round(activeTimeSec * 0.28);
      answerChanges = [
        {
          atMs: attemptStartMs + (qIndex * 70 + 18) * 1000,
          from: [...correctKeys],
          to: [wrongA],
        },
      ];
      if (isObjective && wrongKeys.length >= 2) {
        eliminatedKeys = [wrongB];
      }
      if (!isTouch) {
        optionHoverAlternations = randInt(rng, 6, 9);
        contestedPair = [primaryCorrect, wrongA];
      }
      flagged = true;
      break;
    }
    case 'time_sink_wrong': {
      isCorrect = false;
      selectedKeys = [wrongA];
      confidence = isTouch ? undefined : 'unsure';
      activeTimeSec = Math.round(budget * (1.75 + rng() * 0.55));
      idleTimeSec = randInt(rng, 12, 36);
      visitCount = 3;
      timeToFirstActionSec = Math.round(activeTimeSec * 0.42);
      if (isObjective && wrongKeys.length >= 2) {
        eliminatedKeys = [wrongB];
      }
      answerChanges = [
        {
          atMs: attemptStartMs + (qIndex * 80 + 30) * 1000,
          from: [wrongB],
          to: [wrongA],
        },
      ];
      if (!isTouch) {
        optionHoverAlternations = randInt(rng, 6, 10);
        contestedPair = [wrongA, wrongB];
      }
      flagged = true;
      break;
    }
    case 'rushed_wrong': {
      isCorrect = false;
      selectedKeys = [wrongA];
      confidence = isTouch ? undefined : 'guess';
      activeTimeSec = Math.max(11, Math.round(budget * (0.18 + rng() * 0.14)));
      timeToFirstActionSec = Math.max(5, Math.round(activeTimeSec * 0.4));
      if (!isTouch) optionHoverAlternations = 1;
      break;
    }
    case 'concept_gap_wrong': {
      isCorrect = false;
      selectedKeys = [wrongA];
      confidence = isTouch ? undefined : 'unsure';
      activeTimeSec = Math.round(budget * (0.85 + rng() * 0.35));
      timeToFirstActionSec = Math.round(activeTimeSec * 0.48);
      if (isObjective && wrongKeys.length >= 2 && rng() < 0.5) {
        eliminatedKeys = [wrongB];
      }
      if (!isTouch) {
        optionHoverAlternations = randInt(rng, 2, 4);
      }
      break;
    }
  }

  // Construct desktop semantic zone dwell distribution (ms) when not touch-only
  let zoneDwellMs: Record<string, number> | undefined;
  if (!isTouch && isObjective) {
    const totalMs = activeTimeSec * 1000;
    const stemMs = Math.round((timeToFirstActionSec * 1000) * 0.85);
    const remMs = Math.max(3000, totalMs - stemMs);
    const zones: Record<string, number> = {
      stem: Math.round(stemMs / 100) * 100,
    };
    const key1 = contestedPair?.[0] ?? selectedKeys[0] ?? primaryCorrect;
    const key2 = contestedPair?.[1] ?? (key1 === primaryCorrect ? wrongA : primaryCorrect);
    const restKeys = allKeys.filter((k) => k !== key1 && k !== key2);
    const w1 = contestedPair ? 0.42 : 0.52;
    const w2 = contestedPair ? 0.36 : 0.24;
    zones[`opt:${key1}`] = Math.round((remMs * w1) / 100) * 100;
    zones[`opt:${key2}`] = Math.round((remMs * w2) / 100) * 100;
    const tailMs = Math.max(1000, remMs * (1 - w1 - w2));
    restKeys.slice(0, 2).forEach((rk, i) => {
      zones[`opt:${rk}`] = Math.round((tailMs * (i === 0 ? 0.62 : 0.38)) / 100) * 100;
    });
    zoneDwellMs = zones;
  }

  const telemetry: QuestionTelemetry = {
    activeTimeSec,
    ...(idleTimeSec > 0 ? { idleTimeSec } : {}),
    visitCount,
    timeToFirstActionSec: Math.min(activeTimeSec, timeToFirstActionSec),
    ...(eliminatedKeys && eliminatedKeys.length > 0
      ? {
          eliminatedCount: eliminatedKeys.length,
          eliminationSequence: eliminatedKeys,
          ...(eliminatedCorrectKey ? { eliminatedCorrectKey: true } : {}),
        }
      : {}),
    inputModality: isTouch ? 'touch' : 'mouse',
    ...(zoneDwellMs ? { zoneDwellMs } : {}),
    ...(optionHoverAlternations !== undefined ? { optionHoverAlternations } : {}),
    ...(contestedPair ? { contestedPair } : {}),
  };

  const earnedMarks = isCorrect ? q.marks : 0;

  // Handle non-objective question formats cleanly (e.g., template demo course)
  if (!isObjective) {
    return {
      questionId: q.id,
      draftText: isCorrect
        ? 'Applied WAL Write-Ahead Rule + Strict 2PL lock-hold boundary with full step trace.'
        : 'Attempted partial trace; missed lock release timing under cascading abort scenario.',
      fillText: isCorrect ? (q.acceptedAnswers?.[0] ?? 'T1 -> T2 -> T3') : 'T2 -> T1 -> T3',
      flagged,
      confidence,
      submitted: true,
      isCorrect,
      earnedMarks,
      timeSpentSec: activeTimeSec,
      telemetry,
    };
  }

  return {
    questionId: q.id,
    selectedKeys,
    ...(eliminatedKeys ? { eliminatedKeys } : {}),
    flagged,
    ...(confidence ? { confidence } : {}),
    submitted: true,
    isCorrect,
    earnedMarks,
    timeSpentSec: activeTimeSec,
    ...(answerChanges ? { answerChanges } : {}),
    telemetry,
  };
}

// ---------------------------------------------------------------------------
// Step 3: Build Complete Multi-Scenario ProgressSnapshot
// ---------------------------------------------------------------------------

export function buildAnalyticsDemoDataset(
  rawCourse: CompiledCourse,
  scenarioId: DemoScenarioId,
  nowMs = Date.now(),
): AnalyticsDemoBundle {
  const scenario = DEMO_SCENARIOS.find((s) => s.id === scenarioId) ?? DEMO_SCENARIOS[0];
  const course = enrichCourseForAnalyticsDemo(rawCourse);
  const courseId = course.meta.id;
  const rng = createRng(`scholarkit-demo:${courseId}:${scenarioId}:v44`);

  // Set in-memory exam date for Exam Readiness Forecast card (memory-only protected)
  const targetExamDate = new Date(nowMs + scenario.daysUntilExam * 86_400_000);
  saveCourseExamDate(courseId, getLocalDateKey(targetExamDate));

  const conceptEntries = Object.values(course.concepts);
  const allModules = course.modules;

  // Pick 2 "overestimated blindspot" modules & 2 "solid" modules in sprint_full
  const examCoveredModuleIds = Array.from(
    new Set(
      course.exams.flatMap((ex) =>
        ex.questions.flatMap((q) =>
          q.conceptIds
            .map((cid) => course.concepts[cid]?.concept.moduleId)
            .filter((m): m is string => Boolean(m)),
        ),
      ),
    ),
  );
  const blindspotModuleIds = new Set(examCoveredModuleIds.slice(0, 2));
  const weakModuleIds = new Set(
    examCoveredModuleIds.slice(Math.min(2, examCoveredModuleIds.length - 1), 4),
  );

  // Pick 3–4 persistent-miss concepts across attempts so "顽固失分 / Repeat" badges show clearly
  const examConceptPool = Array.from(
    new Set(course.exams.flatMap((ex) => ex.questions.flatMap((q) => q.conceptIds))),
  );
  const persistentWeakConceptIds = new Set(examConceptPool.slice(0, Math.min(6, examConceptPool.length)));

  // 1. Synthesize Exam Attempts (3 attempts for sprint_full, 2 for touch_degraded & crisis_rescue)
  const baseObjExams = course.exams.filter((e) => e.id !== DEMO_SUBJECTIVE_PAPER_ID);
  const baseExamCount = Math.max(1, baseObjExams.length);
  const attemptPlans: Array<{
    examIdx: number;
    daysAgo: number;
    targetAcc: number;
    titleSuffixZh: string;
    attemptId: string;
  }> =
    scenarioId === 'sprint_full'
      ? [
          { examIdx: 0, daysAgo: 21, targetAcc: 0.56, titleSuffixZh: '（第 1 次全课摸底）', attemptId: `${courseId}:demo-att-1` },
          { examIdx: Math.min(1, baseExamCount - 1), daysAgo: 15, targetAcc: 0.65, titleSuffixZh: '（第 2 次推理专项冲刺）', attemptId: `${courseId}:demo-att-2` },
          { examIdx: 0, daysAgo: 10, targetAcc: 0.71, titleSuffixZh: '（第 3 次期中综合演练）', attemptId: `${courseId}:demo-att-3` },
          { examIdx: Math.min(1, baseExamCount - 1), daysAgo: 5, targetAcc: 0.78, titleSuffixZh: '（第 4 次高阶大题强化）', attemptId: `${courseId}:demo-att-4` },
          { examIdx: 0, daysAgo: 1, targetAcc: 0.81, titleSuffixZh: '（第 5 次考前全真大考）', attemptId: `${courseId}:demo-att-5` },
        ]
      : scenarioId === 'touch_degraded'
        ? [
            { examIdx: 0, daysAgo: 10, targetAcc: 0.675, titleSuffixZh: '（平板首次练习）', attemptId: `${courseId}:demo-touch-1` },
            { examIdx: Math.min(1, baseExamCount - 1), daysAgo: 2, targetAcc: 0.775, titleSuffixZh: '（平板二轮复测）', attemptId: `${courseId}:demo-touch-2` },
          ]
        : [
            { examIdx: 0, daysAgo: 7, targetAcc: 0.475, titleSuffixZh: '（红警摸底）', attemptId: `${courseId}:demo-crisis-1` },
            { examIdx: Math.min(1, baseExamCount - 1), daysAgo: 1, targetAcc: 0.525, titleSuffixZh: '（考前急测）', attemptId: `${courseId}:demo-crisis-2` },
          ];

  const examAttempts: ExamAttemptRecord[] = [];
  const wrongItemMap = new Map<string, WrongItemRecord>();
  const conceptMissCount = new Map<string, number>();

  for (let aIdx = 0; aIdx < attemptPlans.length; aIdx++) {
    const plan = attemptPlans[aIdx];
    const exam = course.exams[plan.examIdx];
    if (!exam) continue;

    const totalQ = exam.questions.length;
    const targetWrongCount = Math.max(2, Math.round(totalQ * (1 - plan.targetAcc)));
    const attemptEndMs = nowMs - plan.daysAgo * 86_400_000 - randInt(rng, 1, 4) * 3_600_000;
    const responses: Record<string, QuestionResponse> = {};

    // Prioritize blindspot & persistent weak concepts + higher difficulty questions for misses
    const rankedForMiss = exam.questions
      .map((q, idx) => {
        const modId = q.conceptIds.map((c) => course.concepts[c]?.concept.moduleId).find(Boolean);
        let weight = (q.difficultyScore ?? 5) * 2.2;
        if (q.conceptIds.some((c) => persistentWeakConceptIds.has(c))) weight += 12;
        if (modId && blindspotModuleIds.has(modId)) weight += 7.5;
        if (modId && weakModuleIds.has(modId)) weight += 5.5;
        if (idx >= Math.floor(totalQ * 0.72)) weight += 3.5; // late stamina drop
        weight += rng() * 6;
        return { idx, q, weight };
      })
      .sort((a, b) => b.weight - a.weight);

    const wrongIdxSet = new Set(rankedForMiss.slice(0, targetWrongCount).map((r) => r.idx));
    // Guarantee at least 2 repeated question-level misses when reusing or across same index pattern
    const wrongCycle: SyntheticPattern[] =
      scenarioId === 'crisis_rescue'
        ? [
            'time_sink_wrong',
            'eliminated_correct',
            'overthought_reversed_wrong',
            'rushed_wrong',
            'time_sink_wrong',
            'concept_gap_wrong',
          ]
        : [
            'eliminated_correct',
            'overthought_reversed_wrong',
            'time_sink_wrong',
            'rushed_wrong',
            'concept_gap_wrong',
            'eliminated_correct',
            'time_sink_wrong',
          ];

    let wrongCursor = 0;
    let rightCursor = 0;
    let elapsedSec = 0;
    let earnedMarks = 0;
    let totalMarks = 0;

    for (let qIdx = 0; qIdx < totalQ; qIdx++) {
      const q = exam.questions[qIdx];
      let pattern: SyntheticPattern;
      if (wrongIdxSet.has(qIdx)) {
        pattern = wrongCycle[wrongCursor % wrongCycle.length];
        wrongCursor++;
      } else {
        if (rightCursor % 7 === 1) pattern = 'hesitant_fixed_right';
        else if (rightCursor % 9 === 3) pattern = 'lucky_guess';
        else pattern = 'solid_decisive';
        rightCursor++;
      }

      const resp = synthesizeQuestionResponse({
        q,
        qIndex: qIdx,
        totalQuestions: totalQ,
        pattern,
        scenario: scenarioId,
        rng,
        attemptStartMs: attemptEndMs - 3200_000,
      });

      responses[q.id] = resp;
      elapsedSec += resp.timeSpentSec ?? 60;
      earnedMarks += resp.earnedMarks ?? 0;
      totalMarks += q.marks;

      if (!resp.isCorrect || resp.confidence === 'guess') {
        const wKey = `${courseId}:${exam.id}:${q.id}`;
        const prev = wrongItemMap.get(wKey);
        const trigIso = new Date(attemptEndMs).toISOString();
        const isUnresolved = aIdx === attemptPlans.length - 1 || rng() < 0.6;
        wrongItemMap.set(wKey, {
          id: wKey,
          courseId,
          examId: exam.id,
          questionId: q.id,
          conceptIds: q.conceptIds,
          wrongCount: (prev?.wrongCount ?? 0) + (resp.isCorrect ? 0 : 1),
          lowConfidenceCount:
            (prev?.lowConfidenceCount ?? 0) + (resp.confidence === 'guess' ? 1 : 0),
          firstTriggeredAt: prev?.firstTriggeredAt ?? trigIso,
          lastTriggeredAt: trigIso,
          resolved: !isUnresolved,
          ...(!isUnresolved ? { resolvedAt: new Date(nowMs - 86_400_000).toISOString() } : {}),
        });
        if (!resp.isCorrect) {
          for (const cid of q.conceptIds) {
            conceptMissCount.set(cid, (conceptMissCount.get(cid) ?? 0) + 1);
          }
        }
      }
    }

    const startedIso = new Date(attemptEndMs - elapsedSec * 1000).toISOString();
    const finishedIso = new Date(attemptEndMs).toISOString();

    examAttempts.push({
      id: plan.attemptId,
      examId: exam.id,
      courseId,
      title: `${exam.title}${plan.titleSuffixZh}`,
      passingPercent: exam.passingPercent ?? 60,
      questionRefs: exam.questions.map((q) => ({ examId: exam.id, questionId: q.id })),
      mode: 'exam',
      startedAt: startedIso,
      finishedAt: finishedIso,
      elapsedSec,
      responses,
      earnedMarks,
      totalMarks,
    });
  }

  // 1b. Synthesize Deterministic Subjective Drill Attempt (T4 4-Quadrant Matrix + Ungraded Guard)
  // Inserted BEFORE the latest full objective exam so `examAttempts[last]` preserves scenario adaptiveProfile!
  const subjectivePaper = course.exams.find((e) => e.id === DEMO_SUBJECTIVE_PAPER_ID);
  if (subjectivePaper && subjectivePaper.questions.length >= 2) {
    // Compute objective score % per concept from synthesized objective attempts
    const objAcc = new Map<string, { earned: number; total: number }>();
    for (const att of examAttempts) {
      const ex = course.exams.find((e) => e.id === att.examId);
      if (!ex) continue;
      for (const q of ex.questions) {
        const r = att.responses[q.id];
        if (!r) continue;
        for (const cid of q.conceptIds) {
          const cur = objAcc.get(cid) ?? { earned: 0, total: 0 };
          cur.earned += r.earnedMarks ?? 0;
          cur.total += q.marks;
          objAcc.set(cid, cur);
        }
      }
    }

    const subEndMs = nowMs - 3 * 86_400_000;
    const subResponses: Record<string, QuestionResponse> = {};
    let subEarnedTotal = 0;
    let subMarksTotal = 0;
    let q1Assigned = 0;
    let q2Assigned = 0;
    let q3Assigned = 0;

    subjectivePaper.questions.forEach((q, idx) => {
      const cid = q.conceptIds[0];
      const o = cid ? objAcc.get(cid) : undefined;
      const objPct = o && o.total > 0 ? Math.round((o.earned / o.total) * 100) : 70;
      const rubric = q.rubric ?? [];

      // Leave the last question (if >= 8) intentionally ungraded to showcase P0 ungraded notice
      if (idx === subjectivePaper.questions.length - 1 && subjectivePaper.questions.length >= 8) {
        subResponses[q.id] = {
          questionId: q.id,
          draftText: 'Wrote partial outline, pending self-grading against rubric...',
          earnedMarks: 0,
          isCorrect: false,
          submitted: true,
          timeSpentSec: 120,
        };
        subMarksTotal += q.marks;
        return;
      }

      let targetRatio: number;
      if (objPct >= 75) {
        if (q1Assigned < 2) {
          targetRatio = 0.25; // Deterministic Q1: 看得懂、写不出
          q1Assigned += 1;
        } else if (q3Assigned < 2) {
          targetRatio = 1.0; // Deterministic Q3: 真正吃透
          q3Assigned += 1;
        } else {
          targetRatio = 0.6; // developing_mixed
        }
      } else if (objPct <= 55) {
        if (q2Assigned < 1) {
          targetRatio = 1.0; // Deterministic Q2: 懂原理、踩细节坑
          q2Assigned += 1;
        } else {
          targetRatio = 0.25; // Deterministic Q4: 底层概念断层
        }
      } else {
        targetRatio = 0.5; // developing_mixed
      }

      const checkedRubricIds: string[] = [];
      let earned = 0;
      if (targetRatio >= 0.9) {
        for (const item of rubric) {
          checkedRubricIds.push(item.id);
          earned += item.marks;
        }
      } else if (targetRatio >= 0.45 && rubric.length > 0) {
        checkedRubricIds.push(rubric[0].id);
        earned = rubric[0].marks;
      } else {
        earned = 0;
      }

      subResponses[q.id] = {
        questionId: q.id,
        draftText: 'Structured response covering definition, steps, and edge cases.',
        checkedRubricIds,
        rubricSelfGraded: true,
        earnedMarks: earned,
        isCorrect: earned >= q.marks * 0.75,
        submitted: true,
        timeSpentSec: 135,
      };
      subEarnedTotal += earned;
      subMarksTotal += q.marks;
    });

    const subAttempt: ExamAttemptRecord = {
      id: `${courseId}:demo-sub-att`,
      examId: subjectivePaper.id,
      courseId,
      title: subjectivePaper.title,
      passingPercent: 60,
      questionRefs: subjectivePaper.questions.map((q) => ({
        examId: subjectivePaper.id,
        questionId: q.id,
      })),
      mode: 'practice',
      startedAt: new Date(subEndMs - 1800_000).toISOString(),
      finishedAt: new Date(subEndMs).toISOString(),
      elapsedSec: 1800,
      responses: subResponses,
      earnedMarks: subEarnedTotal,
      totalMarks: subMarksTotal,
    };
    // Insert right before the final attempt so latestReport in V23-1 remains the final mock exam
    const insertIdx = Math.max(0, examAttempts.length - 1);
    examAttempts.splice(insertIdx, 0, subAttempt);
  }

  // 2. Synthesize Concept Progress (1–5 mastery, 5-color flags, notes, AI asks, weakness signals)
  const conceptProgress: ConceptProgressRecord[] = [];
  const flagPalette: readonly FlagColor[] = ['red', 'yellow', 'blue', 'green', 'purple'];
  const statusByLevel: readonly MasteryStatus[] = [
    'level_1',
    'level_2',
    'level_3',
    'level_4',
    'level_5',
  ];

  conceptEntries.forEach((entry, idx) => {
    const cid = entry.concept.id;
    const modId = entry.concept.moduleId;
    const misses = conceptMissCount.get(cid) ?? 0;

    // Touch zero-tag scenario intentionally leaves ALL note self-ratings unassessed to showcase fallback!
    if (scenarioId === 'touch_degraded') {
      if (misses > 0) {
        conceptProgress.push({
          key: `${courseId}:${cid}`,
          courseId,
          conceptId: cid,
          status: 'unassessed',
          note: '',
          aiAskCount: misses >= 2 ? 2 : 0,
          updatedAt: new Date(nowMs - randInt(rng, 1, 9) * 86_400_000).toISOString(),
        });
      }
      return;
    }

    // Leave ~14% unassessed naturally
    if (misses === 0 && rng() < 0.14) return;

    let levelNum: number;
    if (scenarioId === 'crisis_rescue') {
      levelNum = misses >= 2 ? 1 : misses === 1 ? 2 : randInt(rng, 2, 4);
    } else if (blindspotModuleIds.has(modId)) {
      // Deliberate overestimated blindspot: student self-rated 4–5 despite low exam accuracy!
      levelNum = rng() < 0.72 ? 5 : 4;
    } else if (misses >= 2) {
      levelNum = rng() < 0.65 ? 2 : 1;
    } else if (misses === 1) {
      levelNum = randInt(rng, 2, 3);
    } else if (entry.concept.priority === 'core') {
      levelNum = randInt(rng, 3, 5);
    } else {
      levelNum = randInt(rng, 3, 5);
    }

    const status = statusByLevel[Math.max(0, Math.min(4, levelNum - 1))];
    const flagColor: FlagColor | null =
      misses >= 2
        ? 'red'
        : blindspotModuleIds.has(modId) && idx % 3 === 0
          ? 'yellow'
          : idx % 9 === 0
            ? pick(rng, flagPalette)
            : null;
    const aiAskCount = misses >= 2 ? randInt(rng, 2, 5) : misses === 1 ? randInt(rng, 1, 2) : rng() < 0.12 ? 1 : 0;
    const latestExamEndMs =
      examAttempts.length > 0
        ? Date.parse(examAttempts[examAttempts.length - 1].finishedAt ?? examAttempts[examAttempts.length - 1].startedAt)
        : nowMs;
    const aiAskTimestamps =
      aiAskCount > 0
        ? Array.from({ length: Math.min(24, aiAskCount) }, (_, k) =>
            new Date(
              latestExamEndMs - (k + 2) * 36 * 3_600_000,
            ).toISOString(),
          )
        : undefined;

    conceptProgress.push({
      key: `${courseId}:${cid}`,
      courseId,
      conceptId: cid,
      status,
      note:
        misses >= 2
          ? `模考中多次混淆「${entry.concept.titleZh}」的成立边界，考前需结合对比矩阵重刷。`
          : '',
      flagColor,
      flagged: Boolean(flagColor),
      ...(flagColor ? { flaggedAt: new Date(nowMs - randInt(rng, 1, 14) * 86_400_000).toISOString() } : {}),
      aiAskCount,
      ...(aiAskTimestamps ? { aiAskTimestamps } : {}),
      ...(aiAskCount > 0 ? { lastAiAskedAt: aiAskTimestamps?.[0] ?? new Date(nowMs - randInt(rng, 1, 6) * 86_400_000).toISOString() } : {}),
      ...(misses >= 2
        ? {
            weaknessSignals: [
              {
                id: `sig-${cid}-exam`,
                source: 'wrong_item',
                reason: '近两次模拟考中该考点连续失分',
                createdAt: new Date(nowMs - 86_400_000).toISOString(),
              },
            ],
          }
        : {}),
      updatedAt: new Date(nowMs - randInt(rng, 1, 18) * 86_400_000).toISOString(),
    });
  });

  // 3. Synthesize FSRS Cards (diverse maturity + 30-day forecast wave + high-lapse leeches) & 56-day Review Logs
  const fsrsCards: StoredFsrsCard[] = [];
  const fsrsReviewLogs: FsrsReviewLogRecord[] = [];
  const reviewDaysSpan = scenarioId === 'sprint_full' ? 56 : scenarioId === 'touch_degraded' ? 35 : 21;

  conceptEntries.forEach((entry, idx) => {
    const c = entry.concept;
    const misses = conceptMissCount.get(c.id) ?? 0;
    const cardId = `${courseId}:concept:${c.id}`;
    const isLeech =
      (scenarioId === 'crisis_rescue' && (misses >= 1 || idx % 10 === 0)) ||
      (scenarioId === 'sprint_full' && (misses >= 2 || (idx > 0 && idx % 22 === 0)));

    let state: State;
    let stability: number;
    let difficulty: number;
    let reps: number;
    let lapses: number;
    let dueOffsetDays: number;

    if (idx % 11 === 0 && !isLeech) {
      // Untouched new card
      state = State.New;
      stability = 0;
      difficulty = 5.0;
      reps = 0;
      lapses = 0;
      dueOffsetDays = 0;
    } else if (isLeech) {
      state = State.Relearning;
      stability = Number((1.2 + rng() * 3.8).toFixed(2));
      difficulty = Number((7.6 + rng() * 2.1).toFixed(2));
      reps = randInt(rng, 6, 12);
      lapses = randInt(rng, 4, 7);
      dueOffsetDays = randInt(rng, -1, 2);
    } else if (idx % 5 === 1) {
      state = State.Learning;
      stability = Number((2.5 + rng() * 4.5).toFixed(2));
      difficulty = Number((5.8 + rng() * 1.8).toFixed(2));
      reps = randInt(rng, 2, 4);
      lapses = randInt(rng, 1, 2);
      dueOffsetDays = randInt(rng, 0, 4);
    } else if (idx % 3 === 0) {
      // Mature card (stability >= 21d)
      state = State.Review;
      stability = Number((24 + rng() * 52).toFixed(2));
      difficulty = Number((3.2 + rng() * 2.2).toFixed(2));
      reps = randInt(rng, 5, 10);
      lapses = rng() < 0.2 ? 1 : 0;
      dueOffsetDays = randInt(rng, 3, 28);
    } else {
      // Consolidating review card (7..20d)
      state = State.Review;
      stability = Number((7.5 + rng() * 12.5).toFixed(2));
      difficulty = Number((4.5 + rng() * 2.1).toFixed(2));
      reps = randInt(rng, 3, 6);
      lapses = rng() < 0.3 ? 1 : 0;
      dueOffsetDays = randInt(rng, 0, 16);
    }

    const lastReviewMs = nowMs - randInt(rng, 1, 14) * 86_400_000;
    const dueAtMs = nowMs + dueOffsetDays * 86_400_000;
    const fsrsCardObj = {
      ...createInitialFsrsCard(new Date(dueAtMs)),
      due: new Date(dueAtMs),
      stability,
      difficulty,
      scheduled_days: Math.max(0, Math.round(stability)),
      learning_steps: state === State.Learning || state === State.Relearning ? 1 : 0,
      reps,
      lapses,
      state,
      ...(reps > 0 ? { last_review: new Date(lastReviewMs) } : {}),
    };

    const frontHtml = buildConceptCardFrontHtml(c, 'zh-CN');
    fsrsCards.push({
      id: cardId,
      courseId,
      cardType: 'concept',
      refId: c.id,
      conceptId: c.id,
      moduleId: c.moduleId,
      moduleIds: [c.moduleId],
      title: `${c.titleEn} · ${c.titleZh}`,
      frontHtml,
      backHtml: c.zhHtml || c.enHtml,
      dueAt: dueAtMs,
      reps,
      lapses,
      cardJson: serializeCard(fsrsCardObj),
      ...(isLeech
        ? {
            leechFlagged: true,
            priorityBoost: 2,
            boostReasons: ['近期模考反复失分', '高遗忘顽固卡自动提权'],
            boostUpdatedAt: new Date(nowMs - 86_400_000).toISOString(),
          }
        : {}),
      updatedAt: new Date(lastReviewMs).toISOString(),
    });

    // Also synthesize realistic scheduling for seeded cloze cards so the 30-day due forecast
    // forms an authentic wave (15..45 cards/day) instead of piling all untouched cloze cards on Day 0.
    const enClozes = c.clozeItems.filter((item) => item.lang === 'en');
    const selectedClozes = enClozes.length > 0 ? enClozes : c.clozeItems;
    selectedClozes.forEach((item, cIdx) => {
      const clozeId = `${courseId}:cloze:${item.id}`;
      const bucket = rng();
      let cState: State;
      let cStability: number;
      let cDifficulty: number;
      let cReps: number;
      let cLapses: number;
      let cDueDays: number;

      if (bucket < 0.14) {
        // Untouched new card (scheduled softly outside today's immediate overdue pile for clean forecast)
        cState = State.New;
        cStability = 0;
        cDifficulty = 5.0;
        cReps = 0;
        cLapses = 0;
        cDueDays = randInt(rng, 2, 29);
      } else if (bucket < 0.24) {
        // Learning / relearning due within next 0..3 days
        cState = State.Learning;
        cStability = Number((1.6 + rng() * 3.2).toFixed(2));
        cDifficulty = Number((6.0 + rng() * 2.0).toFixed(2));
        cReps = randInt(rng, 1, 3);
        cLapses = rng() < 0.35 ? randInt(rng, 1, 2) : 0;
        cDueDays = randInt(rng, 0, 3);
      } else if (bucket < 0.56) {
        // Consolidating young review card spread across days 1..18
        cState = State.Review;
        cStability = Number((6.0 + rng() * 13.5).toFixed(2));
        cDifficulty = Number((4.4 + rng() * 2.1).toFixed(2));
        cReps = randInt(rng, 3, 5);
        cLapses = rng() < 0.18 ? 1 : 0;
        cDueDays = randInt(rng, 1, 18);
      } else {
        // Mature review card spread across days 6..42 (realistic 30-day forecast + beyond)
        cState = State.Review;
        cStability = Number((22 + rng() * 48).toFixed(2));
        cDifficulty = Number((3.0 + rng() * 2.2).toFixed(2));
        cReps = randInt(rng, 5, 9);
        cLapses = 0;
        cDueDays = randInt(rng, 6, 42);
      }

      const cDueMs = nowMs + cDueDays * 86_400_000;
      const cLastMs = nowMs - randInt(rng, 1, 18) * 86_400_000;
      const cObj = {
        ...createInitialFsrsCard(new Date(cDueMs)),
        due: new Date(cDueMs),
        stability: cStability,
        difficulty: cDifficulty,
        scheduled_days: Math.max(0, Math.round(cStability)),
        learning_steps: cState === State.Learning ? 1 : 0,
        reps: cReps,
        lapses: cLapses,
        state: cState,
        ...(cReps > 0 ? { last_review: new Date(cLastMs) } : {}),
      };

      fsrsCards.push({
        id: clozeId,
        courseId,
        cardType: 'cloze',
        refId: item.id,
        conceptId: c.id,
        moduleId: c.moduleId,
        moduleIds: [c.moduleId],
        title: `${c.titleEn} · 挖空回忆 #${cIdx + 1}`,
        frontHtml: `<p class="text-xs uppercase tracking-wide text-muted-foreground">${c.titleEn} (${c.titleZh})</p><p class="mt-2 text-base">${item.contextSnippet}</p>`,
        backHtml: `<p class="text-base font-semibold text-sem-ok">${item.answer}</p><div class="mt-3 text-sm">${c.enHtml}</div>`,
        dueAt: cDueMs,
        reps: cReps,
        lapses: cLapses,
        cardJson: serializeCard(cObj),
        updatedAt: new Date(cLastMs).toISOString(),
      });
    });

    // Generate realistic historical FSRS review logs for this card
    const logCount = Math.min(reps, scenarioId === 'sprint_full' ? 4 : 2);
    for (let k = 0; k < logCount; k++) {
      const dayBack = Math.max(0, Math.round(((logCount - k) / (logCount + 0.5)) * reviewDaysSpan) + randInt(rng, 0, 3));
      const revMs = nowMs - dayBack * 86_400_000 - randInt(rng, 1000, 3600_000);
      const failProb = scenarioId === 'crisis_rescue' ? 0.34 : isLeech ? 0.42 : 0.11;
      const roll = rng();
      const rating: FsrsRatingKey =
        roll < failProb ? 'again' : roll < failProb + 0.18 ? 'hard' : roll < 0.84 ? 'good' : 'easy';
      fsrsReviewLogs.push({
        id: `${courseId}:${cardId}:${revMs}:${k}`,
        courseId,
        cardId,
        conceptId: c.id,
        moduleId: c.moduleId,
        rating,
        stateBefore: k === 0 ? 0 : 2,
        stabilityAfter: Math.max(1, Number((stability * ((k + 1) / logCount)).toFixed(2))),
        difficultyAfter: difficulty,
        elapsedDays: Math.max(1, randInt(rng, 1, 9)),
        scheduledDays: Math.max(1, Math.round(stability)),
        durationMs: randInt(rng, 4200, 26000),
        reviewedAt: revMs,
      });
    }
  });

  // 3b. Deterministic D1/D2/D4 Showcase Seeding for non-touch scenarios
  if (scenarioId !== 'touch_degraded' && examAttempts.length >= 2) {
    const latestFullAtt = examAttempts[examAttempts.length - 1];
    const latestFullExam = course.exams.find((e) => e.id === latestFullAtt.examId);
    const latestEndMs = Date.parse(latestFullAtt.finishedAt ?? latestFullAtt.startedAt);
    const missedInLatest: string[] = [];
    const acedInLatest: string[] = [];
    if (latestFullExam) {
      for (const q of latestFullExam.questions) {
        const r = latestFullAtt.responses[q.id];
        if (!r) continue;
        for (const cid of q.conceptIds) {
          if (!r.isCorrect && !missedInLatest.includes(cid)) missedInLatest.push(cid);
          else if (r.isCorrect && !acedInLatest.includes(cid)) acedInLatest.push(cid);
        }
      }
    }

    // D1: high flashcard stability (>= 20d) & memoryScore >= 80, yet missed on latest exam
    const d1Target = missedInLatest[0];
    if (d1Target) {
      const card = fsrsCards.find((c) => c.conceptId === d1Target && c.cardType === 'concept');
      if (card) {
        const cObj = {
          ...createInitialFsrsCard(new Date(card.dueAt)),
          due: new Date(card.dueAt),
          stability: 24.5,
          difficulty: 4.1,
          scheduled_days: 25,
          reps: 6,
          lapses: 0,
          state: State.Review,
          last_review: new Date(nowMs - 3 * 86_400_000),
        };
        card.reps = 6;
        card.memoryScore = 86;
        card.cardJson = serializeCard(cObj);
      }
    }

    // D2: >= 4 AI asks strictly BEFORE latest exam where concept missed
    const d2Target = missedInLatest[1] ?? missedInLatest[0];
    if (d2Target && Number.isFinite(latestEndMs)) {
      const prog = conceptProgress.find((p) => p.conceptId === d2Target);
      const preExamTs = [
        new Date(latestEndMs - 96 * 3_600_000).toISOString(),
        new Date(latestEndMs - 72 * 3_600_000).toISOString(),
        new Date(latestEndMs - 48 * 3_600_000).toISOString(),
        new Date(latestEndMs - 24 * 3_600_000).toISOString(),
      ];
      if (prog) {
        prog.aiAskCount = Math.max(prog.aiAskCount ?? 0, 4);
        prog.aiAskTimestamps = preExamTs;
        prog.lastAiAskedAt = preExamTs[preExamTs.length - 1];
      }
    }

    // D4a: unflagged high-risk concept (ensure one missed concept has no flag)
    const d4Unflagged = missedInLatest[2] ?? missedInLatest[0];
    if (d4Unflagged) {
      const prog = conceptProgress.find((p) => p.conceptId === d4Unflagged);
      if (prog) {
        prog.flagColor = null;
        prog.flagged = false;
        delete prog.flaggedAt;
      }
    }

    // D4b: removable red flag (red-flagged BEFORE earliest attempt, >= 80% on last 2 exams)
    const d4Removable = acedInLatest.find((cid) => !missedInLatest.includes(cid));
    if (d4Removable) {
      const prog = conceptProgress.find((p) => p.conceptId === d4Removable);
      const earliestMs = Math.min(
        ...examAttempts.map((a) => Date.parse(a.startedAt) || nowMs),
      );
      if (prog) {
        prog.flagColor = 'red';
        prog.flagged = true;
        prog.flaggedAt = new Date(earliestMs - 7 * 86_400_000).toISOString();
      }
    }
  }

  // 4. Synthesize 45-Day Daily Study Activity Stats (realistic heatmap + study streak)
  const dailyStudyStats: DailyStudyStatRecord[] = [];
  const totalDays = scenarioId === 'sprint_full' ? 45 : scenarioId === 'touch_degraded' ? 30 : 18;
  for (let d = totalDays - 1; d >= 0; d--) {
    const dt = new Date(nowMs - d * 86_400_000);
    const dateKey = getLocalDateKey(dt);
    const dow = dt.getDay();
    const isRecentSprint = d <= 10;
    // Leave realistic occasional rest days in earlier weeks (never breaking recent 9-day streak in sprint_full)
    if (d > 10 && rng() < 0.18) continue;
    if (scenarioId === 'crisis_rescue' && d > 5 && rng() < 0.35) continue;

    const weekendBoost = dow === 0 || dow === 6 ? 1.45 : 1.0;
    const sprintBoost = isRecentSprint ? 1.35 : 0.9;
    const fsrsReviewed = Math.round(randInt(rng, 10, 26) * weekendBoost * sprintBoost);
    const passRate = scenarioId === 'crisis_rescue' ? 0.68 : 0.86;
    const fsrsPassed = Math.round(fsrsReviewed * passRate);
    const fsrsAgain = Math.max(0, fsrsReviewed - fsrsPassed);
    const matchedAttempt = attemptPlans.find((p) => p.daysAgo === d);
    const examQuestions = matchedAttempt ? (course.exams[matchedAttempt.examIdx]?.questions.length ?? 20) : rng() < 0.25 ? randInt(rng, 6, 15) : 0;
    const examCorrect = Math.round(examQuestions * (matchedAttempt?.targetAcc ?? 0.78));
    const activeDurationSec = Math.round(
      (fsrsReviewed * 48 + examQuestions * 78 + randInt(rng, 300, 1200)) *
        (scenarioId === 'crisis_rescue' ? 0.85 : 1),
    );

    dailyStudyStats.push({
      key: `${courseId}:${dateKey}`,
      courseId,
      date: dateKey,
      fsrsReviewed,
      fsrsPassed,
      fsrsAgain,
      examQuestions,
      examCorrect,
      aiTurns: rng() < 0.55 ? randInt(rng, 2, 9) : 0,
      annotationsAdded: rng() < 0.35 ? randInt(rng, 1, 3) : 0,
      conceptsAssessed: scenarioId === 'touch_degraded' ? 0 : randInt(rng, 2, 7),
      activeDurationSec,
      updatedAt: dt.toISOString(),
    });
  }

  // 5. Collections (Default Focus Collection)
  const collections: ConceptCollectionRecord[] = [
    {
      id: `${courseId}:default`,
      courseId,
      name: '重点收藏',
      accent: 'primary',
      conceptIds: Array.from(persistentWeakConceptIds),
      isDefault: true,
      createdAt: new Date(nowMs - 20 * 86_400_000).toISOString(),
      updatedAt: new Date(nowMs - 86_400_000).toISOString(),
    },
  ];

  // 6. Synthesize Archived AI Diagnostic Reports so Report History panel is immediately inspectable
  const topBlindMods = allModules
    .filter((m) => blindspotModuleIds.has(m.meta.id))
    .map((m) => m.meta.title.zh)
    .slice(0, 2);
  const topWeakNames = Array.from(persistentWeakConceptIds)
    .map((cid) => course.concepts[cid]?.concept.titleZh)
    .filter(Boolean)
    .slice(0, 4);

  const studyReports: StudyReportRecord[] = [
    {
      id: `${courseId}:demo-report-sprint`,
      courseId,
      presetId: 'exam_sprint',
      title: `考前冲刺深度诊断报告 · ${course.meta.code ?? course.meta.title.zh}`,
      diagnosticsSnapshotJson: JSON.stringify({ scenario: scenarioId, generated: 'demo' }),
      modelName: 'deepseek-ai/DeepSeek-V3.2（模拟存档）',
      createdAt: nowMs - 18 * 3_600_000,
      markdownContent: [
        `### 1. 核心诊断结论`,
        `- **整体进展**：近期 ${examAttempts.length} 场模考保持稳步上升趋势，但在 **${topBlindMods.join('、') || '高频核心章节'}** 存在明显的「笔记自评偏高、实考失手」盲区。`,
        `- **头号丢分归因**：并非纯记忆盲区，而是**「近邻易混辨析」与「反向排除」题型中的犹豫改错 / 误排正解**，叠加考试尾段疲劳导致单题耗时超预算 1.8×。`,
        ``,
        `### 2. 未来 3 天高杠杆提分清单`,
        `| 优先级 | 核心卡点知识点 | 问题特征 | 建议动作 |`,
        `| :---: | :--- | :--- | :--- |`,
        ...topWeakNames.map(
          (name, i) =>
            `| **P${i + 1}** | ${name} | 跨场反复失分 / 高遗忘卡 | 精读对比矩阵 \`[!]\` 行 + 15 分钟专项错题重练 |`,
        ),
        ``,
        `### 3. 考场节奏硬约束`,
        `1. 单道选择题在 **90 秒** 内无法排除至二选一时立刻标记跳过，杜绝在单题消耗 180 秒挤压后段体力。`,
        `2. 面对二选一纠结选项时，**无明确反例证据不轻易推翻第一直觉答案**（本轮改错翻车率高于改对率）。`,
      ].join('\n'),
    },
    {
      id: `${courseId}:demo-report-cadence`,
      courseId,
      presetId: 'fsrs_tuning',
      title: '记忆曲线与复习节奏调优报告',
      diagnosticsSnapshotJson: JSON.stringify({ scenario: scenarioId, generated: 'demo' }),
      modelName: 'deepseek-ai/DeepSeek-V3.2（模拟存档）',
      createdAt: nowMs - 5 * 86_400_000,
      markdownContent: [
        `### 记忆保留率与负荷评估`,
        `- **近 4 周实测保留率**：维持在 **85%–90%** 区间，整体记忆曲线健康。`,
        `- **削峰建议**：未来 3–7 天存在集中到期波峰，建议在复习设置中将目标留存率保持在 \`90%\`，并将 6 张高遗忘顽固卡拆解为带个人口诀的精简卡面，避免反复重学拖垮每日容量。`,
      ].join('\n'),
    },
  ];

  const snapshot: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: new Date(nowMs).toISOString(),
    exportedCourseId: courseId,
    conceptProgress,
    fsrsCards,
    examAttempts,
    wrongItems: Array.from(wrongItemMap.values()),
    examDrafts: [],
    readingPositions: [],
    textHighlights: [],
    personalCards: [],
    collections,
    userSettings: [],
    fsrsReviewLogs,
    dailyStudyStats,
    studyReports,
  };

  const totalTelemetryQuestions = examAttempts.reduce(
    (sum, att) => sum + Object.keys(att.responses).length,
    0,
  );

  return {
    scenario,
    course,
    snapshot,
    summary: {
      moduleCount: course.modules.length,
      conceptCount: conceptEntries.length,
      assessedConceptCount: conceptProgress.filter((p) => p.status !== 'unassessed').length,
      attemptCount: examAttempts.length,
      totalTelemetryQuestions,
      activeStudyDays: dailyStudyStats.length,
      reviewLogCount: fsrsReviewLogs.length,
      unresolvedWrongCount: Array.from(wrongItemMap.values()).filter((w) => !w.resolved).length,
      archivedReportCount: studyReports.length,
    },
  };
}
