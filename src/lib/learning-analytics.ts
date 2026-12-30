import type { CompiledCourse, CompiledQuestion, MasteryLevel } from '@schema/index';
import type {
  AiMemoryRecord,
  AiThreadRecord,
  ConceptProgressRecord,
  DailyStudyStatRecord,
  ExamAttemptRecord,
  FsrsReviewLogRecord,
  StoredFsrsCard,
  StudyReportPresetId,
  WrongItemRecord,
} from '@/engine/db';
import { isProficientMastery, masteryToScore, normalizeMasteryStatus } from './mastery';

export type BloomLevelKey = 'remember' | 'understand' | 'apply' | 'analyze';
export type ConceptQuadrant = 'stuck' | 'mastered_hot' | 'unstarted' | 'solid';

export interface AnalyticsKpis {
  masteryRatePct: number;
  avgMasteryScore: number | null;
  assessedCount: number;
  totalConcepts: number;
  trueRetentionPct: number | null;
  avgRetrievabilityPct: number | null;
  retentionDisplayPct: number | null;
  retentionSource: 'actual' | 'estimated' | 'none';
  dueTodayCount: number;
  dueNext7DaysCount: number;
  boostedDueCount: number;
  currentStreakDays: number;
  longestStreakDays: number;
  activeMinutesLast7d: number;
}

export interface HeatmapDayItem {
  date: string; // local YYYY-MM-DD
  fsrsReviewed: number;
  examQuestions: number;
  aiTurns: number;
  totalActivity: number;
  activeDurationSec: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ForecastDayItem {
  dayOffset: number; // 0..29
  date: string;
  regularDue: number;
  learningDue: number;
  boostedDue: number;
  totalDue: number;
}

export interface RetentionWeekItem {
  weekLabel: string;
  weekStartDate: string;
  reviewed: number;
  passed: number;
  retentionPct: number | null;
}

export interface HistogramBucket {
  label: string;
  count: number;
}

export interface HighLapseCardItem {
  cardId: string;
  conceptId: string;
  title: string;
  lapses: number;
  reps: number;
  stabilityDays: number | null;
  priorityBoost: 0 | 1 | 2 | 3;
}

export interface ModuleMasteryItem {
  moduleId: string;
  week: number | null;
  titleZh: string;
  total: number;
  levels: Record<MasteryLevel, number>;
  unassessed: number;
  proficientPct: number;
}

export interface ExamTrendItem {
  attemptId: string;
  examId: string;
  examTitle: string;
  dateLabel: string;
  scorePct: number;
  elapsedSec: number;
  guessRatioPct: number;
}

export interface BloomStatItem {
  level: BloomLevelKey;
  labelZh: string;
  answered: number;
  correct: number;
  accuracyPct: number | null;
}

export interface ConceptQuadrantPoint {
  conceptId: string;
  titleZh: string;
  moduleId: string;
  masteryScore: number; // 0..5
  frictionScore: number;
  aiAskCount: number;
  unresolvedWrongCount: number;
  fsrsLapses: number;
  quadrant: ConceptQuadrant;
}

export interface CourseAnalyticsSnapshot {
  generatedAt: string;
  kpis: AnalyticsKpis;
  heatmapDays: HeatmapDayItem[];
  forecast30d: ForecastDayItem[];
  peakDay: ForecastDayItem;
  forecastPeakDay: ForecastDayItem;
  retentionWeekly: RetentionWeekItem[];
  retrievabilityHistogram: HistogramBucket[];
  stabilityHistogram: HistogramBucket[];
  highLapseCards: HighLapseCardItem[];
  moduleMastery: ModuleMasteryItem[];
  examTrend: ExamTrendItem[];
  bloomStats: BloomStatItem[];
  quadrantPoints: ConceptQuadrantPoint[];
}

export interface AnalyticsSnapshotInput {
  conceptProgress: Record<string, ConceptProgressRecord> | readonly ConceptProgressRecord[];
  fsrsCards: readonly StoredFsrsCard[];
  fsrsReviewLogs: readonly FsrsReviewLogRecord[];
  dailyStudyStats: readonly DailyStudyStatRecord[];
  examAttempts: readonly ExamAttemptRecord[];
  wrongItems: readonly WrongItemRecord[];
  aiThreads: readonly AiThreadRecord[];
  aiMemories: readonly AiMemoryRecord[];
  nowMs?: number;
}

export interface LearningDiagnosticsPack {
  schema: 'scholarkit-diagnostics/v1';
  courseId: string;
  courseTitle: string;
  generatedAt: string;
  kpis: AnalyticsKpis;
  forecastSummary: {
    dueToday: number;
    dueNext7d: number;
    peakDate: string;
    peakTotalDue: number;
  };
  stabilityBuckets: Record<string, number>;
  highLapseTop: Array<{ title: string; conceptId: string; lapses: number }>;
  weakModulesTop: Array<{ moduleId: string; titleZh: string; proficientPct: number; total: number }>;
  bloomSummary: Array<{ level: BloomLevelKey; labelZh: string; answered: number; accuracyPct: number | null }>;
  stuckConceptsTop: Array<{
    conceptId: string;
    titleZh: string;
    masteryScore: number;
    frictionScore: number;
    aiAskCount: number;
    unresolvedWrongCount: number;
    fsrsLapses: number;
  }>;
  unresolvedWrongCount: number;
  activeMisconceptionsTop: string[];
}

const MS_PER_DAY = 86_400_000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Formats a Date or epoch ms into local `YYYY-MM-DD`.
 */
export function getLocalDateKey(date?: Date | number): string {
  const d =
    date === undefined
      ? new Date()
      : typeof date === 'number'
        ? new Date(date)
        : date;
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`;
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getLocalDayStartMs(nowMs: number, dayOffset = 0): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dayOffset, 0, 0, 0, 0).getTime();
}

function parseFsrsCardMeta(cardJson: string): {
  reps: number;
  state: number;
  stability: number | null;
  lastReviewMs: number | null;
} | null {
  if (!cardJson) return null;
  try {
    const parsed = JSON.parse(cardJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const reps = typeof parsed.reps === 'number' && Number.isFinite(parsed.reps) ? parsed.reps : 0;
    const state =
      typeof parsed.state === 'number' && Number.isFinite(parsed.state) ? parsed.state : 0;
    const stability =
      typeof parsed.stability === 'number' && Number.isFinite(parsed.stability) && parsed.stability > 0
        ? parsed.stability
        : null;
    let lastReviewMs: number | null = null;
    if (typeof parsed.last_review === 'string' && parsed.last_review.trim()) {
      const ts = Date.parse(parsed.last_review);
      if (Number.isFinite(ts)) lastReviewMs = ts;
    } else if (typeof parsed.last_review === 'number' && Number.isFinite(parsed.last_review)) {
      lastReviewMs = parsed.last_review;
    }
    return { reps, state, stability, lastReviewMs };
  } catch {
    return null;
  }
}

/**
 * Estimates current FSRS retrievability using the FSRS power-law forgetting curve:
 * `R(t) = (1 + t / (9 * S))^-1` where `t` is elapsed days since `last_review`
 * and `S` is stability in days. Returns `null` for unreviewed New cards (`reps === 0`)
 * or cards lacking valid stability / review timestamp.
 */
export function estimateCardRetrievability(
  cardJson: string,
  nowMs: number = Date.now(),
): number | null {
  const meta = parseFsrsCardMeta(cardJson);
  if (!meta) return null;
  if (meta.reps <= 0 || meta.stability === null || meta.lastReviewMs === null) {
    return null;
  }
  const elapsedDays = Math.max(0, (nowMs - meta.lastReviewMs) / MS_PER_DAY);
  const r = Math.pow(1 + elapsedDays / (9 * meta.stability), -1);
  if (!Number.isFinite(r)) return null;
  return Math.min(1, Math.max(0, r));
}

function normalizeBloomLevel(raw: string | undefined): BloomLevelKey | null {
  if (!raw) return null;
  switch (raw.trim().toLowerCase()) {
    case 'recall':
    case 'remember':
      return 'remember';
    case 'understanding':
    case 'understand':
      return 'understand';
    case 'application':
    case 'apply':
      return 'apply';
    case 'analysis':
    case 'analyze':
      return 'analyze';
    default:
      return null;
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function getMondayStartMs(ts: number): number {
  const d = new Date(ts);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff, 0, 0, 0, 0).getTime();
}

function computeActivityLevel(total: number, maxActivity: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  if (maxActivity <= 4) {
    return Math.min(4, total) as 1 | 2 | 3 | 4;
  }
  const ratio = total / maxActivity;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

/**
 * Builds a complete, zero-cold-start, NaN-free analytics snapshot for a course.
 */
export function buildAnalyticsSnapshot(
  course: CompiledCourse,
  input: AnalyticsSnapshotInput,
): CourseAnalyticsSnapshot {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const courseId = course.meta.id;
  const todayStartMs = getLocalDayStartMs(nowMs, 0);
  const tomorrowStartMs = getLocalDayStartMs(nowMs, 1);
  const endOfTodayMs = tomorrowStartMs - 1;
  const endOf7DaysMs = getLocalDayStartMs(nowMs, 7) - 1;

  // Normalize conceptProgress map scoped to this course
  const progressMap = new Map<string, ConceptProgressRecord>();
  const rawProgressList = Array.isArray(input.conceptProgress)
    ? input.conceptProgress
    : Object.values(input.conceptProgress ?? {});
  for (const rec of rawProgressList) {
    if (rec && rec.courseId === courseId) {
      progressMap.set(rec.conceptId, rec);
    }
  }

  const courseCards = (input.fsrsCards ?? []).filter((c) => c.courseId === courseId);
  const courseLogs = (input.fsrsReviewLogs ?? []).filter((l) => l.courseId === courseId);
  const courseStats = (input.dailyStudyStats ?? []).filter((s) => s.courseId === courseId);
  const courseAttempts = (input.examAttempts ?? []).filter((a) => a.courseId === courseId);
  const courseWrongs = (input.wrongItems ?? []).filter((w) => w.courseId === courseId);
  const courseThreads = (input.aiThreads ?? []).filter((t) => t.courseId === courseId);

  // 1. Concept Mastery KPIs + Module Mastery
  const allConceptIds = Object.keys(course.concepts);
  const totalConcepts = allConceptIds.length;
  let assessedCount = 0;
  let proficientCount = 0;
  let masteryScoreSum = 0;

  for (const cid of allConceptIds) {
    const status = normalizeMasteryStatus(progressMap.get(cid)?.status);
    const score = masteryToScore(status);
    if (score > 0) {
      assessedCount++;
      masteryScoreSum += score;
    }
    if (isProficientMastery(status)) {
      proficientCount++;
    }
  }

  const masteryRatePct = totalConcepts > 0 ? round1((proficientCount / totalConcepts) * 100) : 0;
  const avgMasteryScore =
    assessedCount > 0 ? Math.round((masteryScoreSum / assessedCount) * 100) / 100 : null;

  const moduleMastery: ModuleMasteryItem[] = course.modules.map((mod) => {
    const levels: Record<MasteryLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let unassessed = 0;
    let modProficient = 0;
    const uniqueCids = Array.from(new Set(mod.conceptIds.filter((cid) => Boolean(course.concepts[cid]))));
    for (const cid of uniqueCids) {
      const st = normalizeMasteryStatus(progressMap.get(cid)?.status);
      const sc = masteryToScore(st);
      if (sc === 0) {
        unassessed++;
      } else {
        levels[sc as MasteryLevel]++;
        if (sc >= 4) modProficient++;
      }
    }
    const total = uniqueCids.length;
    return {
      moduleId: mod.meta.id,
      week: mod.meta.week ?? null,
      titleZh: mod.meta.title.zh,
      total,
      levels,
      unassessed,
      proficientPct: total > 0 ? round1((modProficient / total) * 100) : 0,
    };
  });

  // 2. Retrievability, Stability & High-Lapse Cards
  const retrievabilityBuckets: HistogramBucket[] = [
    { label: '<50%', count: 0 },
    { label: '50-70%', count: 0 },
    { label: '70-85%', count: 0 },
    { label: '85-95%', count: 0 },
    { label: '95-100%', count: 0 },
  ];
  const stabilityBuckets: HistogramBucket[] = [
    { label: '新卡', count: 0 },
    { label: '<1天', count: 0 },
    { label: '1-3天', count: 0 },
    { label: '4-14天', count: 0 },
    { label: '15-30天', count: 0 },
    { label: '30天+', count: 0 },
  ];

  let retrievabilitySum = 0;
  let retrievabilityCount = 0;
  let dueTodayCount = 0;
  let dueNext7DaysCount = 0;
  let boostedDueCount = 0;

  const lapsesByConcept = new Map<string, number>();
  const highLapseCandidates: HighLapseCardItem[] = [];

  // Pre-build 30-day forecast array
  const forecast30d: ForecastDayItem[] = Array.from({ length: 30 }, (_, dayOffset) => ({
    dayOffset,
    date: getLocalDateKey(getLocalDayStartMs(nowMs, dayOffset)),
    regularDue: 0,
    learningDue: 0,
    boostedDue: 0,
    totalDue: 0,
  }));

  for (const card of courseCards) {
    const meta = parseFsrsCardMeta(card.cardJson);
    const reps = Math.max(card.reps, meta?.reps ?? 0);
    const stability = meta?.stability ?? null;
    const state = meta?.state ?? 0;

    if (card.conceptId) {
      lapsesByConcept.set(card.conceptId, (lapsesByConcept.get(card.conceptId) ?? 0) + (card.lapses ?? 0));
    }

    // Retrievability
    const r = estimateCardRetrievability(card.cardJson, nowMs);
    if (r !== null) {
      retrievabilitySum += r;
      retrievabilityCount++;
      const rPct = r * 100;
      if (rPct < 50) retrievabilityBuckets[0].count++;
      else if (rPct < 70) retrievabilityBuckets[1].count++;
      else if (rPct < 85) retrievabilityBuckets[2].count++;
      else if (rPct < 95) retrievabilityBuckets[3].count++;
      else retrievabilityBuckets[4].count++;
    }

    // Stability histogram
    if (reps === 0 || stability === null) {
      stabilityBuckets[0].count++;
    } else if (stability < 1) {
      stabilityBuckets[1].count++;
    } else if (stability <= 3) {
      stabilityBuckets[2].count++;
    } else if (stability <= 14) {
      stabilityBuckets[3].count++;
    } else if (stability <= 30) {
      stabilityBuckets[4].count++;
    } else {
      stabilityBuckets[5].count++;
    }

    if (card.lapses >= 2) {
      highLapseCandidates.push({
        cardId: card.id,
        conceptId: card.conceptId,
        title: card.title,
        lapses: card.lapses,
        reps,
        stabilityDays: stability !== null ? round1(stability) : null,
        priorityBoost: (card.priorityBoost ?? 0) as 0 | 1 | 2 | 3,
      });
    }

    // Due KPIs & 30d forecast
    const isBoosted = (card.priorityBoost ?? 0) > 0;
    if (card.dueAt <= endOfTodayMs) {
      dueTodayCount++;
      if (isBoosted) boostedDueCount++;
    }
    if (card.dueAt <= endOf7DaysMs) {
      dueNext7DaysCount++;
    }

    const dayDiff =
      card.dueAt <= endOfTodayMs
        ? 0
        : Math.floor((getLocalDayStartMs(card.dueAt, 0) - todayStartMs) / MS_PER_DAY);
    if (dayDiff >= 0 && dayDiff < 30) {
      const bucket = forecast30d[dayDiff];
      if (isBoosted) {
        bucket.boostedDue++;
      } else if (state === 1 || state === 3) {
        bucket.learningDue++;
      } else {
        bucket.regularDue++;
      }
      bucket.totalDue++;
    }
  }

  const highLapseCards = highLapseCandidates
    .sort((a, b) => b.lapses - a.lapses || (a.stabilityDays ?? 0) - (b.stabilityDays ?? 0))
    .slice(0, 10);

  const forecastPeakDay = forecast30d.reduce(
    (best, day) => (day.totalDue > best.totalDue ? day : best),
    forecast30d[0],
  );

  // 3. True Retention & Weekly Trend (up to 12 recent weeks)
  const totalReviewedLogs = courseLogs.length;
  const passedLogs = courseLogs.filter((l) => l.rating !== 'again').length;
  const trueRetentionPct =
    totalReviewedLogs > 0 ? round1((passedLogs / totalReviewedLogs) * 100) : null;
  const avgRetrievabilityPct =
    retrievabilityCount > 0 ? round1((retrievabilitySum / retrievabilityCount) * 100) : null;
  const retentionDisplayPct = trueRetentionPct ?? avgRetrievabilityPct;
  const retentionSource: AnalyticsKpis['retentionSource'] =
    trueRetentionPct !== null
      ? 'actual'
      : avgRetrievabilityPct !== null
        ? 'estimated'
        : 'none';

  const currentMondayMs = getMondayStartMs(nowMs);
  const weekSlots = new Map<string, { weekStartDate: string; weekLabel: string; reviewed: number; passed: number }>();
  for (let i = 11; i >= 0; i--) {
    const startMs = currentMondayMs - i * 7 * MS_PER_DAY;
    const key = getLocalDateKey(startMs);
    const d = new Date(startMs);
    weekSlots.set(key, {
      weekStartDate: key,
      weekLabel: `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`,
      reviewed: 0,
      passed: 0,
    });
  }
  for (const log of courseLogs) {
    const mondayKey = getLocalDateKey(getMondayStartMs(log.reviewedAt));
    const slot = weekSlots.get(mondayKey);
    if (!slot) continue;
    slot.reviewed++;
    if (log.rating !== 'again') slot.passed++;
  }
  const retentionWeekly: RetentionWeekItem[] = Array.from(weekSlots.values()).map((slot) => ({
    weekLabel: slot.weekLabel,
    weekStartDate: slot.weekStartDate,
    reviewed: slot.reviewed,
    passed: slot.passed,
    retentionPct: slot.reviewed > 0 ? round1((slot.passed / slot.reviewed) * 100) : null,
  }));

  // 4. 365-day Heatmap & Streaks (zero-cold-start backfill from logs, exams & AI threads)
  const dayAggMap = new Map<
    string,
    {
      fsrsReviewed: number;
      examQuestions: number;
      aiTurns: number;
      extraActivity: number;
      activeDurationSec: number;
    }
  >();
  const ensureDay = (dateKey: string) => {
    let entry = dayAggMap.get(dateKey);
    if (!entry) {
      entry = {
        fsrsReviewed: 0,
        examQuestions: 0,
        aiTurns: 0,
        extraActivity: 0,
        activeDurationSec: 0,
      };
      dayAggMap.set(dateKey, entry);
    }
    return entry;
  };

  for (const stat of courseStats) {
    const entry = ensureDay(stat.date);
    entry.fsrsReviewed = Math.max(entry.fsrsReviewed, stat.fsrsReviewed);
    entry.examQuestions = Math.max(entry.examQuestions, stat.examQuestions);
    entry.aiTurns = Math.max(entry.aiTurns, stat.aiTurns);
    entry.extraActivity = Math.max(
      entry.extraActivity,
      stat.annotationsAdded + stat.conceptsAssessed,
    );
    entry.activeDurationSec = Math.max(entry.activeDurationSec, stat.activeDurationSec);
  }

  // Backfill counts per day from raw logs/attempts/threads when dailyStudyStats hasn't recorded them
  const rawFsrsByDay = new Map<string, number>();
  for (const log of courseLogs) {
    const dk = getLocalDateKey(log.reviewedAt);
    rawFsrsByDay.set(dk, (rawFsrsByDay.get(dk) ?? 0) + 1);
  }
  for (const [dk, count] of rawFsrsByDay) {
    const entry = ensureDay(dk);
    entry.fsrsReviewed = Math.max(entry.fsrsReviewed, count);
  }

  const rawExamByDay = new Map<string, number>();
  for (const att of courseAttempts) {
    const ts = Date.parse(att.finishedAt ?? att.startedAt);
    if (!Number.isFinite(ts)) continue;
    const dk = getLocalDateKey(ts);
    const submittedCount = Object.values(att.responses ?? {}).filter((r) => r.submitted).length;
    rawExamByDay.set(dk, (rawExamByDay.get(dk) ?? 0) + Math.max(1, submittedCount));
  }
  for (const [dk, count] of rawExamByDay) {
    const entry = ensureDay(dk);
    entry.examQuestions = Math.max(entry.examQuestions, count);
  }

  const rawAiByDay = new Map<string, number>();
  for (const thread of courseThreads) {
    for (const msg of thread.messages ?? []) {
      if (msg.role !== 'user' || msg.kind === 'context_divider' || msg.kind === 'compaction_anchor') {
        continue;
      }
      const dk = getLocalDateKey(msg.createdAt);
      rawAiByDay.set(dk, (rawAiByDay.get(dk) ?? 0) + 1);
    }
  }
  for (const [dk, count] of rawAiByDay) {
    const entry = ensureDay(dk);
    entry.aiTurns = Math.max(entry.aiTurns, count);
  }

  const rawHeatmap: Array<Omit<HeatmapDayItem, 'level'>> = [];
  let maxActivity = 0;
  let activeSecLast7d = 0;
  for (let offset = -364; offset <= 0; offset++) {
    const date = getLocalDateKey(getLocalDayStartMs(nowMs, offset));
    const agg = dayAggMap.get(date);
    const fsrsReviewed = agg?.fsrsReviewed ?? 0;
    const examQuestions = agg?.examQuestions ?? 0;
    const aiTurns = agg?.aiTurns ?? 0;
    const activeDurationSec = agg?.activeDurationSec ?? 0;
    const totalActivity = fsrsReviewed + examQuestions + aiTurns + (agg?.extraActivity ?? 0);
    if (totalActivity > maxActivity) maxActivity = totalActivity;
    if (offset >= -6) activeSecLast7d += activeDurationSec;
    rawHeatmap.push({
      date,
      fsrsReviewed,
      examQuestions,
      aiTurns,
      totalActivity,
      activeDurationSec,
    });
  }

  const heatmapDays: HeatmapDayItem[] = rawHeatmap.map((d) => ({
    ...d,
    level: computeActivityLevel(d.totalActivity, maxActivity),
  }));

  // Compute current & longest streaks over heatmapDays
  let longestStreakDays = 0;
  let running = 0;
  for (const day of heatmapDays) {
    if (day.totalActivity > 0 || day.activeDurationSec > 0) {
      running++;
      if (running > longestStreakDays) longestStreakDays = running;
    } else {
      running = 0;
    }
  }
  let currentStreakDays = 0;
  const lastIdx = heatmapDays.length - 1;
  // Allow streak to continue if today has 0 activity so far but yesterday was active
  let cursor =
    heatmapDays[lastIdx].totalActivity > 0 || heatmapDays[lastIdx].activeDurationSec > 0
      ? lastIdx
      : lastIdx - 1;
  while (
    cursor >= 0 &&
    (heatmapDays[cursor].totalActivity > 0 || heatmapDays[cursor].activeDurationSec > 0)
  ) {
    currentStreakDays++;
    cursor--;
  }

  // 5. Exam Trend & Cognitive Level Stats
  const examMap = new Map(course.exams.map((e) => [e.id, e]));
  const questionByExamAndId = new Map<string, CompiledQuestion>();
  const questionById = new Map<string, CompiledQuestion>();
  for (const exam of course.exams) {
    for (const q of exam.questions) {
      questionByExamAndId.set(`${exam.id}:${q.id}`, q);
      if (!questionById.has(q.id)) questionById.set(q.id, q);
    }
  }

  const bloomBuckets: Record<BloomLevelKey, { labelZh: string; answered: number; correct: number }> = {
    remember: { labelZh: '记忆', answered: 0, correct: 0 },
    understand: { labelZh: '理解', answered: 0, correct: 0 },
    apply: { labelZh: '应用', answered: 0, correct: 0 },
    analyze: { labelZh: '分析', answered: 0, correct: 0 },
  };

  const sortedAttempts = [...courseAttempts].sort((a, b) =>
    a.startedAt.localeCompare(b.startedAt),
  );
  const officialAttempts = sortedAttempts.filter((a) => !a.isCustomDrill);
  const trendSource = officialAttempts.length > 0 ? officialAttempts : sortedAttempts;

  for (const att of sortedAttempts) {
    const submittedResponses = Object.values(att.responses ?? {}).filter((r) => r.submitted);
    for (const resp of submittedResponses) {
      const q = questionByExamAndId.get(`${att.examId}:${resp.questionId}`) ?? questionById.get(resp.questionId);
      const bloomKey = normalizeBloomLevel(q?.cognitiveLevel);
      if (!bloomKey) continue;
      bloomBuckets[bloomKey].answered++;
      const isCorrect =
        resp.isCorrect === true ||
        (q && typeof resp.earnedMarks === 'number' && q.marks > 0 && resp.earnedMarks >= q.marks);
      if (isCorrect) bloomBuckets[bloomKey].correct++;
    }
  }

  const examTrend: ExamTrendItem[] = trendSource.map((att) => {
    const exam = examMap.get(att.examId);
    const scorePct =
      att.totalMarks > 0 ? round1(Math.min(100, Math.max(0, (att.earnedMarks / att.totalMarks) * 100))) : 0;
    const responses = Object.values(att.responses ?? {});
    const submittedResponses = responses.filter((r) => r.submitted);
    const guessCount = submittedResponses.filter((r) => r.confidence === 'guess').length;
    const guessRatioPct =
      submittedResponses.length > 0 ? round1((guessCount / submittedResponses.length) * 100) : 0;

    const ts = Date.parse(att.finishedAt ?? att.startedAt);
    const dateLabel = Number.isFinite(ts)
      ? `${pad2(new Date(ts).getMonth() + 1)}/${pad2(new Date(ts).getDate())}`
      : att.startedAt.slice(5, 10);

    return {
      attemptId: att.id,
      examId: att.examId,
      examTitle: att.title ?? exam?.title ?? att.examId,
      dateLabel,
      scorePct,
      elapsedSec: Math.max(0, Math.round(att.elapsedSec || 0)),
      guessRatioPct,
    };
  });

  const bloomStats: BloomStatItem[] = (
    ['remember', 'understand', 'apply', 'analyze'] as const
  ).map((level) => {
    const b = bloomBuckets[level];
    return {
      level,
      labelZh: b.labelZh,
      answered: b.answered,
      correct: b.correct,
      accuracyPct: b.answered > 0 ? round1((b.correct / b.answered) * 100) : null,
    };
  });

  // 6. Concept Quadrant Points (Mastery vs Friction)
  const unresolvedWrongByConcept = new Map<string, number>();
  for (const w of courseWrongs) {
    if (w.resolved) continue;
    for (const cid of w.conceptIds) {
      unresolvedWrongByConcept.set(cid, (unresolvedWrongByConcept.get(cid) ?? 0) + 1);
    }
  }

  const quadrantPoints: ConceptQuadrantPoint[] = allConceptIds.map((cid) => {
    const ctx = course.concepts[cid];
    const rec = progressMap.get(cid);
    const masteryScore = masteryToScore(normalizeMasteryStatus(rec?.status));
    const aiAskCount = rec?.aiAskCount ?? 0;
    const unresolvedWrongCount = unresolvedWrongByConcept.get(cid) ?? 0;
    const fsrsLapses = lapsesByConcept.get(cid) ?? 0;
    const frictionScore = round1(
      aiAskCount * 1.5 + unresolvedWrongCount * 3 + fsrsLapses * 1.5,
    );

    let quadrant: ConceptQuadrant;
    if (masteryScore >= 4) {
      quadrant = frictionScore >= 3 ? 'mastered_hot' : 'solid';
    } else {
      quadrant = frictionScore >= 3 ? 'stuck' : 'unstarted';
    }

    return {
      conceptId: cid,
      titleZh: ctx.concept.titleZh,
      moduleId: ctx.concept.moduleId,
      masteryScore,
      frictionScore,
      aiAskCount,
      unresolvedWrongCount,
      fsrsLapses,
      quadrant,
    };
  });

  return {
    generatedAt: new Date(nowMs).toISOString(),
    kpis: {
      masteryRatePct,
      avgMasteryScore,
      assessedCount,
      totalConcepts,
      trueRetentionPct,
      avgRetrievabilityPct,
      retentionDisplayPct,
      retentionSource,
      dueTodayCount,
      dueNext7DaysCount,
      boostedDueCount,
      currentStreakDays,
      longestStreakDays,
      activeMinutesLast7d: Math.round(activeSecLast7d / 60),
    },
    heatmapDays,
    forecast30d,
    peakDay: forecastPeakDay,
    forecastPeakDay,
    retentionWeekly,
    retrievabilityHistogram: retrievabilityBuckets,
    stabilityHistogram: stabilityBuckets,
    highLapseCards,
    moduleMastery,
    examTrend,
    bloomStats,
    quadrantPoints,
  };
}

/**
 * Builds a compact, deterministic JSON diagnostics summary (~1.5-2.5 KB, strictly < 4000 chars)
 * containing exact pre-computed numbers and top actionable items — zero raw log dumps.
 */
export function buildLearningDiagnosticsPack(
  course: CompiledCourse,
  analytics: CourseAnalyticsSnapshot,
  memories: readonly AiMemoryRecord[] = [],
  wrongItems: readonly WrongItemRecord[] = [],
): LearningDiagnosticsPack {
  const courseId = course.meta.id;
  const stabilityBuckets: Record<string, number> = {};
  for (const b of analytics.stabilityHistogram) {
    stabilityBuckets[b.label] = b.count;
  }

  const weakModulesTop = [...analytics.moduleMastery]
    .sort((a, b) => a.proficientPct - b.proficientPct || b.total - a.total)
    .slice(0, 5)
    .map((m) => ({
      moduleId: m.moduleId,
      titleZh: m.titleZh.slice(0, 32),
      proficientPct: m.proficientPct,
      total: m.total,
    }));

  const stuckConceptsTop = [...analytics.quadrantPoints]
    .filter((p) => p.quadrant === 'stuck' || p.frictionScore > 0 || (p.masteryScore > 0 && p.masteryScore <= 2))
    .sort((a, b) => {
      const aStuck = a.quadrant === 'stuck' ? 1 : 0;
      const bStuck = b.quadrant === 'stuck' ? 1 : 0;
      if (bStuck !== aStuck) return bStuck - aStuck;
      if (b.frictionScore !== a.frictionScore) return b.frictionScore - a.frictionScore;
      return a.masteryScore - b.masteryScore;
    })
    .slice(0, 6)
    .map((p) => ({
      conceptId: p.conceptId,
      titleZh: p.titleZh.slice(0, 32),
      masteryScore: p.masteryScore,
      frictionScore: p.frictionScore,
      aiAskCount: p.aiAskCount,
      unresolvedWrongCount: p.unresolvedWrongCount,
      fsrsLapses: p.fsrsLapses,
    }));

  const highLapseTop = analytics.highLapseCards.slice(0, 5).map((c) => ({
    title: c.title.slice(0, 36),
    conceptId: c.conceptId,
    lapses: c.lapses,
  }));

  const activeMisconceptionsTop = memories
    .filter((m) => m.enabled && m.kind === 'misconception' && m.courseId === courseId)
    .slice(0, 5)
    .map((m) => m.title.slice(0, 48));

  const unresolvedWrongCount = wrongItems.filter(
    (w) => w.courseId === courseId && !w.resolved,
  ).length;

  return {
    schema: 'scholarkit-diagnostics/v1',
    courseId,
    courseTitle: course.meta.title.zh.slice(0, 60),
    generatedAt: analytics.generatedAt,
    kpis: analytics.kpis,
    forecastSummary: {
      dueToday: analytics.kpis.dueTodayCount,
      dueNext7d: analytics.kpis.dueNext7DaysCount,
      peakDate: analytics.forecastPeakDay.date,
      peakTotalDue: analytics.forecastPeakDay.totalDue,
    },
    stabilityBuckets,
    highLapseTop,
    weakModulesTop,
    bloomSummary: analytics.bloomStats.map((b) => ({
      level: b.level,
      labelZh: b.labelZh,
      answered: b.answered,
      accuracyPct: b.accuracyPct,
    })),
    stuckConceptsTop,
    unresolvedWrongCount,
    activeMisconceptionsTop,
  };
}

const REPORT_PRESET_META: Record<
  StudyReportPresetId,
  { title: string; focusInstruction: string }
> = {
  exam_sprint: {
    title: '考前冲刺诊断报告',
    focusInstruction:
      '请以“考前 7 天高 ROI 提分冲刺”为目标输出 Markdown 报告：1) 整体备考态势速评；2) 按优先级列出前 3–5 个必攻卡点知识点与对应原因；3) 针对 Bloom 薄弱层级和未解决错题给出定向刷题策略；4) 给出未来 3 天可执行的每日复习清单。',
  },
  weekly_review: {
    title: '本周学习复盘报告',
    focusInstruction:
      '请以“本周学习复盘与下周节奏校准”为目标输出 Markdown 报告：1) 本周学习投入、连续天数与掌握率进展；2) 高频 AI 追问/错题/遗忘暴露的隐性卡点；3) 各章节掌握度均衡性诊断；4) 下周 3 条具体可落地的改进建议。',
  },
  fsrs_tuning: {
    title: 'FSRS 记忆曲线与复习节奏调优报告',
    focusInstruction:
      '请以“FSRS 间隔复习系统调优”为目标输出 Markdown 报告：1) 真实保持率 / 估算可提取度与稳定性分布诊断；2) 未来 7 天与 30 天峰值积压风险评估与削峰建议；3) 高遗忘卡（highLapseTop）重学与卡片拆分建议；4) 每日合理复习量与优先级队列策略。',
  },
};

export function buildDiagnosticsReportPrompt(
  pack: LearningDiagnosticsPack,
  presetId: StudyReportPresetId,
): { systemPrompt: string; userPrompt: string; title: string } {
  const meta = REPORT_PRESET_META[presetId] ?? REPORT_PRESET_META.weekly_review;
  const systemPrompt = [
    '你是 ScholarKit 课程学习数据分析顾问。请严格基于用户提供的结构化诊断 JSON 生成清晰、务实、可直接执行的中文 Markdown 报告。',
    '严禁编造 JSON 中不存在的统计数字、题目或知识点；若某项指标为 null 或 0（冷启动），请明确说明“当前样本不足”并给出冷启动建议。',
  ].join('\n');

  const userPrompt = [
    `报告类型：${meta.title}`,
    meta.focusInstruction,
    '以下为本课程最新精确诊断数据快照（JSON）：',
    '```json',
    JSON.stringify(pack),
    '```',
  ].join('\n\n');

  return {
    systemPrompt,
    userPrompt,
    title: `${pack.courseTitle} · ${meta.title}`,
  };
}

export function formatDiagnosticsPackMarkdown(
  pack: LearningDiagnosticsPack,
  presetId: StudyReportPresetId,
): string {
  const prompt = buildDiagnosticsReportPrompt(pack, presetId);
  return [
    `# ${prompt.title}`,
    '',
    '> 提示：可直接将下方整段内容复制粘贴到 ChatGPT / Claude / DeepSeek / Gemini 获取深度诊断报告。',
    '',
    '## 指令',
    prompt.systemPrompt,
    '',
    prompt.userPrompt,
  ].join('\n');
}
