import type { CompiledCourse, CompiledExam, CompiledModule, MasteryStatus } from '@schema/index';
import {
  deleteUserSetting,
  listUserSettings,
  upsertUserSetting,
  type ConceptProgressRecord,
  type DailyStudyStatRecord,
  type ExamAttemptRecord,
  type StoredFsrsCard,
  type WrongItemRecord,
} from '@/engine/db';
import { isLocalFileOnlyActive } from '@/engine/local-file-mount';
import type { AppRoute } from '@/engine/study-context';
import {
  computeCoursePersonalWeaknessMap,
  getCourseConceptImportanceMap,
} from '@/lib/concept-importance';
import {
  computeSprintCappedQueue,
  getDaysUntilExam,
  getRemainingHoursUntilExam,
} from '@/lib/exam-sprint';
import type { UiLocale } from '@/lib/i18n';
import { getLocalDateKey } from '@/lib/learning-analytics';
import { isProficientMastery, isWeakMastery } from '@/lib/mastery';

export type StudyPlanRegime = 'final_sprint' | 'pre_exam_push' | 'steady_build' | 'cold_start';

export type StudyPlanActionTarget =
  | {
      kind: 'flashcards';
      initialScope?: 'due' | 'sprint' | 'cram' | 'all';
      conceptIds?: string[];
      scopeLabel?: string;
    }
  | { kind: 'errors' }
  | { kind: 'module'; moduleId: string; anchor?: string }
  | { kind: 'exam'; examId: string }
  | { kind: 'graph' }
  | { kind: 'analytics' }
  | { kind: 'collections' };

export interface StudyPlanTodayItem {
  id: string;
  title: string;
  reason: string;
  estimatedMinutes: number;
  priority: 'high' | 'medium' | 'normal';
  category: 'flashcards' | 'errors' | 'reading' | 'exam' | 'graph';
  actionLabel: string;
  actionTarget: StudyPlanActionTarget;
}

export interface StudyPlanDaySlot {
  dayOffset: number;
  dateKey: string;
  weekdayLabel: string;
  isToday: boolean;
  isExamDay: boolean;
  focusTheme: string;
  estimatedMinutes: number;
  cardCount: number;
  practiceCount: number;
  readingModules: number;
  /** Percentages summing to 100 across flashcards / practice / reading. */
  mixRatio: {
    flashcards: number;
    practice: number;
    reading: number;
  };
  primaryAction: StudyPlanActionTarget;
}

export interface StudyPlanQuota {
  dailyCardsNeeded: number;
  dailyWeakConceptsNeeded: number;
  dailyEstimatedMinutes: number;
  coreTotalCount: number;
  coreReadyCount: number;
  coreReadinessPct: number;
  dueCardCount: number;
  sprintQueueCount: number;
  unresolvedWrongCount: number;
  weakConceptCount: number;
  hoursUntilExam: number | null;
  daysUntilExam: number | null;
  /** 0..100 elapsed urgency progress within the active exam window for the dual-track bar. */
  timeProgressPct: number;
}

export interface DeterministicStudyPlan {
  regime: StudyPlanRegime;
  regimeLabel: string;
  regimeHeadline: string;
  regimeAdvice: string;
  quota: StudyPlanQuota;
  todayItems: StudyPlanTodayItem[];
  sevenDaySchedule: StudyPlanDaySlot[];
  weakestModuleId: string | null;
  weakestModuleTitle: string | null;
  recommendedExamId: string | null;
  recommendedExamTitle: string | null;
  generatedAtIso: string;
}

export interface DeterministicStudyPlanInput {
  course: CompiledCourse;
  examDateTime?: string;
  fsrsCards: readonly StoredFsrsCard[];
  dueFsrsCards: readonly StoredFsrsCard[];
  wrongItems: readonly WrongItemRecord[];
  conceptProgress: Readonly<Record<string, ConceptProgressRecord>>;
  getConceptStatus: (conceptId: string) => MasteryStatus;
  examAttempts: readonly ExamAttemptRecord[];
  dailyStudyStats: readonly DailyStudyStatRecord[];
  lastVisitedModuleId?: string | null;
  locale: UiLocale;
  nowMs?: number;
}

export interface ParsedStudyPlanActionToken {
  raw: string;
  label: string;
  target: StudyPlanActionTarget;
  index: number;
}

export interface StudyPlanActionValidationContext {
  validModuleIds?: ReadonlySet<string>;
  validExamIds?: ReadonlySet<string>;
}

export type StudyPlanTextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'action'; token: ParsedStudyPlanActionToken };

export interface BuiltAiStudyPlanPrompt {
  systemPrompt: string;
  userPrompt: string;
  /** Combined prompt ready to copy-paste into any external AI assistant. */
  fullCopyPrompt: string;
}

export interface PersistedAiStudyPlan {
  courseId: string;
  markdown: string;
  modelName?: string;
  generatedAt: string;
  locale: UiLocale;
  examDateSnapshot?: string;
}

export const AI_STUDY_PLAN_KEY_PREFIX = 'scholarkit:ai-study-plan:';
export const AI_STUDY_PLAN_SETTING_KIND = 'study_plan';
export const STUDY_PLAN_CHECKOFF_KEY_PREFIX = 'scholarkit:study-plan-checkoffs:';
export const STUDY_PLAN_CHECKOFF_SETTING_KIND = 'study_plan_checkoff';

const LS_AI_PLAN_MIRROR_KEY = 'scholarkit:ai-study-plans-mirror:v1';
const LS_CHECKOFF_MIRROR_KEY = 'scholarkit:study-plan-checkoffs-mirror:v1';

const SAFE_SLUG_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const ACTION_TOKEN_RE = /\[\[action:([a-z]+)(?::([a-zA-Z0-9_-]{1,80}))?\|([^\]]{1,80})\]\]/g;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function pickBilingual(text: { en: string; zh: string } | undefined, locale: UiLocale, fallback = ''): string {
  if (!text) return fallback;
  return locale === 'en' ? text.en || text.zh || fallback : text.zh || text.en || fallback;
}

function getWeekdayLabel(date: Date, locale: UiLocale, dayOffset: number): string {
  if (dayOffset === 0) return locale === 'en' ? 'Today' : '今天';
  if (dayOffset === 1) return locale === 'en' ? 'Tmr' : '明天';
  const zhDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const enDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const idx = date.getDay();
  return locale === 'en' ? enDays[idx] : zhDays[idx];
}

function normalizeMixRatio(
  flashcards: number,
  practice: number,
  reading: number,
): { flashcards: number; practice: number; reading: number } {
  const sum = Math.max(1, flashcards + practice + reading);
  const f = Math.round((flashcards / sum) * 100);
  const p = Math.round((practice / sum) * 100);
  const r = Math.max(0, 100 - f - p);
  return { flashcards: f, practice: p, reading: r };
}

interface ModuleWeaknessSummary {
  module: CompiledModule;
  title: string;
  conceptCount: number;
  coreCount: number;
  weakCount: number;
  unassessedCount: number;
  unresolvedWrongCount: number;
  weaknessScore: number;
}

function rankModulesByNeed(
  course: CompiledCourse,
  importanceMap: ReadonlyMap<string, { tier: string; score: number }>,
  weaknessMap: ReadonlyMap<string, { score: number; unresolvedWrongCount: number }>,
  getConceptStatus: (conceptId: string) => MasteryStatus,
  locale: UiLocale,
): ModuleWeaknessSummary[] {
  const conceptsByMod = new Map<string, string[]>();
  for (const mod of course.modules) {
    conceptsByMod.set(mod.meta.id, []);
  }
  for (const [cid, entry] of Object.entries(course.concepts)) {
    const list = conceptsByMod.get(entry.concept.moduleId);
    if (list) list.push(cid);
  }

  return course.modules.map((mod) => {
    const cids = conceptsByMod.get(mod.meta.id) ?? [];
    let coreCount = 0;
    let weakCount = 0;
    let unassessedCount = 0;
    let unresolvedWrongCount = 0;
    let totalWeakScore = 0;

    for (const cid of cids) {
      const imp = importanceMap.get(cid);
      const isCore = imp ? imp.tier === 'S' || imp.tier === 'A' : false;
      if (isCore) coreCount += 1;
      const status = getConceptStatus(cid);
      if (status === 'unassessed') {
        unassessedCount += 1;
      } else if (isWeakMastery(status)) {
        weakCount += 1;
      }
      const w = weaknessMap.get(cid);
      if (w) {
        unresolvedWrongCount += w.unresolvedWrongCount;
        totalWeakScore += w.score * (isCore ? 1.35 : 1);
      }
    }

    const avgWeak = cids.length > 0 ? totalWeakScore / cids.length : 0;
    const score = Math.round(avgWeak + weakCount * 6 + unresolvedWrongCount * 12 + coreCount * 1.5);
    return {
      module: mod,
      title: pickBilingual(mod.meta.title, locale, mod.meta.id),
      conceptCount: cids.length,
      coreCount,
      weakCount,
      unassessedCount,
      unresolvedWrongCount,
      weaknessScore: score,
    };
  });
}

function selectRecommendedExam(
  exams: readonly CompiledExam[],
  attempts: readonly ExamAttemptRecord[],
): CompiledExam | null {
  if (exams.length === 0) return null;
  const bestByExam = new Map<string, number>();
  for (const a of attempts) {
    const pct = a.totalMarks > 0 ? (a.earnedMarks / a.totalMarks) * 100 : 0;
    const prev = bestByExam.get(a.examId);
    if (prev === undefined || pct > prev) {
      bestByExam.set(a.examId, pct);
    }
  }
  // Prefer unattempted exams first, then lowest best score
  const unattempted = exams.find((e) => !bestByExam.has(e.id));
  if (unattempted) return unattempted;

  let lowestExam = exams[0];
  let lowestScore = bestByExam.get(lowestExam.id) ?? 100;
  for (const ex of exams.slice(1)) {
    const s = bestByExam.get(ex.id) ?? 100;
    if (s < lowestScore) {
      lowestScore = s;
      lowestExam = ex;
    }
  }
  return lowestExam;
}

/**
 * Pure deterministic study planner:
 * Classifies exam horizon into 4 regimes (`final_sprint`, `pre_exam_push`, `steady_build`, `cold_start`),
 * computes concrete daily review quotas, generates 3–5 prioritized Today action items with safe internal
 * route targets, and builds a dynamic 7-day schedule (D+0..D+6).
 */
export function buildDeterministicStudyPlan(
  input: DeterministicStudyPlanInput,
): DeterministicStudyPlan {
  const {
    course,
    examDateTime = '',
    fsrsCards,
    dueFsrsCards,
    wrongItems,
    conceptProgress,
    getConceptStatus,
    examAttempts,
    dailyStudyStats,
    lastVisitedModuleId,
    locale,
  } = input;
  const isEn = locale === 'en';
  const nowMs = input.nowMs ?? Date.now();

  const allConceptIds = Object.keys(course.concepts ?? {});
  const importanceMap = getCourseConceptImportanceMap(course);
  const weaknessMap = computeCoursePersonalWeaknessMap(course, {
    wrongItems,
    fsrsCards,
    conceptProgress,
    getConceptStatus,
  });

  // Core (S/A) mastery readiness metrics
  const saConceptIds = allConceptIds.filter((cid) => {
    const tier = importanceMap.get(cid)?.tier;
    return tier === 'S' || tier === 'A';
  });
  const readinessPool = saConceptIds.length > 0 ? saConceptIds : allConceptIds;
  const coreTotalCount = readinessPool.length;
  let coreReadyCount = 0;
  let assessedCount = 0;
  let weakConceptCount = 0;

  for (const cid of allConceptIds) {
    const st = getConceptStatus(cid);
    if (st !== 'unassessed') assessedCount += 1;
    if (isWeakMastery(st)) weakConceptCount += 1;
  }
  for (const cid of readinessPool) {
    if (isProficientMastery(getConceptStatus(cid))) {
      coreReadyCount += 1;
    }
  }
  const coreReadinessPct =
    coreTotalCount > 0 ? Math.round((coreReadyCount / coreTotalCount) * 100) : 0;

  const unresolvedWrongItems = wrongItems.filter((w) => !w.resolved);
  const unresolvedWrongCount = unresolvedWrongItems.length;
  const dueCardCount = dueFsrsCards.length;
  const sprintQueue = computeSprintCappedQueue(fsrsCards, {
    examDateIso: examDateTime || undefined,
    nowMs,
    dailyCap: 30,
    getConceptStatus,
  });
  const sprintQueueCount = sprintQueue.length;

  const hoursUntilExam = examDateTime ? getRemainingHoursUntilExam(examDateTime, nowMs) : null;
  const daysUntilExam = examDateTime ? getDaysUntilExam(examDateTime, nowMs) : null;

  // Detect cold start: zero assessment, zero review history, zero attempts, zero recent focus
  let recent7dSec = 0;
  for (let i = 0; i < 7; i++) {
    const dk = getLocalDateKey(nowMs - i * 86_400_000);
    const stat = dailyStudyStats.find((s) => s.date === dk);
    if (stat) recent7dSec += stat.activeDurationSec;
  }
  const hasAnyReviewedCards = fsrsCards.some((c) => (c.reps ?? 0) > 0);
  const isFreshLearner =
    assessedCount === 0 &&
    !hasAnyReviewedCards &&
    examAttempts.length === 0 &&
    unresolvedWrongCount === 0 &&
    recent7dSec < 60;

  // Regime classification
  let regime: StudyPlanRegime;
  if (hoursUntilExam !== null && hoursUntilExam > 0 && hoursUntilExam <= 72) {
    regime = 'final_sprint';
  } else if (isFreshLearner) {
    regime = 'cold_start';
  } else if (hoursUntilExam !== null && hoursUntilExam > 72 && hoursUntilExam <= 14 * 24) {
    regime = 'pre_exam_push';
  } else {
    regime = 'steady_build';
  }

  // Time urgency progress bar for dual-track comparison
  let timeProgressPct = 0;
  if (hoursUntilExam !== null) {
    if (hoursUntilExam <= 0) {
      timeProgressPct = 100;
    } else if (hoursUntilExam <= 72) {
      timeProgressPct = clamp(Math.round(((72 - hoursUntilExam) / 72) * 100), 18, 98);
    } else if (hoursUntilExam <= 14 * 24) {
      timeProgressPct = clamp(Math.round(((14 * 24 - hoursUntilExam) / (14 * 24)) * 100), 12, 92);
    } else {
      const windowHours = 30 * 24;
      timeProgressPct = clamp(
        Math.round(((windowHours - Math.min(windowHours, hoursUntilExam)) / windowHours) * 100),
        8,
        75,
      );
    }
  } else {
    timeProgressPct = clamp(Math.round((assessedCount / Math.max(1, allConceptIds.length)) * 100), 0, 100);
  }

  // Concrete daily quotas
  const effectiveDaysLeft =
    hoursUntilExam !== null && hoursUntilExam > 0
      ? Math.max(1, Math.ceil(hoursUntilExam / 24))
      : 14;
  const remainingCoreGap = Math.max(0, coreTotalCount - coreReadyCount);
  const weakOrGapConcepts = Math.max(weakConceptCount, Math.min(remainingCoreGap, 18));

  const dailyCardsNeeded = (() => {
    if (fsrsCards.length === 0) return 0;
    if (regime === 'final_sprint') {
      return clamp(Math.max(dueCardCount, sprintQueueCount, 12), 10, 45);
    }
    if (regime === 'pre_exam_push') {
      const examHorizonPool = Math.max(dueCardCount, Math.min(fsrsCards.length, Math.round(fsrsCards.length * 0.65)));
      return clamp(Math.max(dueCardCount, Math.ceil(examHorizonPool / effectiveDaysLeft)), 10, 35);
    }
    if (regime === 'cold_start') {
      return clamp(Math.min(fsrsCards.length, 10), 5, 15);
    }
    return clamp(Math.max(dueCardCount, 12), 8, 25);
  })();

  const dailyWeakConceptsNeeded = (() => {
    if (weakOrGapConcepts === 0) return 0;
    if (regime === 'final_sprint') {
      return clamp(Math.ceil(weakOrGapConcepts / effectiveDaysLeft), 2, 10);
    }
    if (regime === 'pre_exam_push') {
      return clamp(Math.ceil(weakOrGapConcepts / effectiveDaysLeft), 1, 6);
    }
    return clamp(Math.ceil(weakOrGapConcepts / 10), 1, 4);
  })();

  // Rank modules & exams
  const rankedModules = rankModulesByNeed(
    course,
    importanceMap,
    weaknessMap,
    getConceptStatus,
    locale,
  );
  const modulesByWeakness = [...rankedModules].sort((a, b) => b.weaknessScore - a.weaknessScore);
  const weakestModule = modulesByWeakness[0] ?? null;

  const firstModule = course.modules[0] ?? null;
  const lastModule =
    (lastVisitedModuleId
      ? course.modules.find((m) => m.meta.id === lastVisitedModuleId)
      : null) ?? firstModule;
  const nextStudyModule =
    rankedModules.find((m) => m.unassessedCount > 0)?.module ?? lastModule ?? firstModule;
  const recommendedExam = selectRecommendedExam(course.exams, examAttempts);

  const highRiskWeakConceptIds = Array.from(weaknessMap.values())
    .filter((w) => w.score >= 20)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((w) => w.conceptId);

  // Regime copy (100% plain language, zero jargon)
  const regimeMeta: Record<
    StudyPlanRegime,
    { label: string; headline: string; advice: string }
  > = {
    final_sprint: {
      label: isEn ? 'Final Sprint (<=72h)' : '考前冲刺期',
      headline: isEn
        ? 'Lock in high-yield points & clear mistakes first'
        : '锁定必考核心与错题清零，拒绝低效铺新摊子',
      advice: isEn
        ? 'Focus exclusively on due high-priority cards, unresolved errors, and rapid review of core topics.'
        : '考前最后 72 小时优先清空到期高优记忆卡、回炉错题并速览核心考点，不再耗费精力展开低频细节。',
    },
    pre_exam_push: {
      label: isEn ? 'Pre-Exam Push (4-14d)' : '考前强化期',
      headline: isEn
        ? 'Daily card clearing + targeted weak-topic repair + timed mocks'
        : '每日清卡打底 + 薄弱章节专题补漏 + 间隔限时模考',
      advice: isEn
        ? 'Keep daily cards at zero, repair your weakest module every day, and schedule a timed mock every 2–3 days.'
        : '保持每日到期记忆卡按时清零，每天集中补透一个薄弱单元，每 2–3 天安排一次限时全真模考与复盘。',
    },
    steady_build: {
      label: isEn ? 'Steady Building' : '稳步推进期',
      headline: isEn
        ? 'Learn new sections with active recall while keeping review light'
        : '新章节双语精读 + 穿插挖空主动回忆 + 每日轻松清卡',
      advice: isEn
        ? 'Pair lecture reading with inline recall blanks and short daily flashcard rounds so knowledge sticks effortlessly.'
        : '边精读新章节边开启行内挖空自测，配合每天 10–15 分钟的轻松记忆卡复习，让知识稳步沉淀。',
    },
    cold_start: {
      label: isEn ? 'Fresh Start' : '起步启航期',
      headline: isEn
        ? 'Start with Chapter 1 and build your first mastery baseline'
        : '从第一章精读起步，快速建立整门课的初始掌握画像',
      advice: isEn
        ? 'Read the first section, mark how familiar each concept feels (1–5), and run a quick 5-minute card warmup.'
        : '先精读第一章核心讲义，随手给每个知识点打上 1–5 熟练度标签，再用 5 分钟记忆卡热身即可进入节奏。',
    },
  };

  // Build 3–5 prioritized Today Action Items
  const todayItems: StudyPlanTodayItem[] = [];

  if (regime === 'final_sprint') {
    if (fsrsCards.length > 0) {
      const targetCards = Math.max(dueCardCount, Math.min(sprintQueueCount, 25));
      todayItems.push({
        id: 'today-sprint-cards',
        title: isEn
          ? `Clear ${targetCards} priority sprint flashcards`
          : `清空 ${targetCards} 张考前高优记忆卡`,
        reason: isEn
          ? dueCardCount > 0
            ? `${dueCardCount} cards are already due today; clearing them prevents sudden memory drop before the exam.`
            : 'Pre-exam sprint queue pulls the highest-risk cards ahead of your exam without disturbing long-term spacing.'
          : dueCardCount > 0
            ? `当前已有 ${dueCardCount} 张卡到期，先清掉最容易遗忘的高频考点，考场提取最稳。`
            : '考前冲刺队列已自动挑出高风险易忘卡片，快速过一遍即可稳住核心分。',
        estimatedMinutes: clamp(Math.round(targetCards * 0.65), 8, 25),
        priority: 'high',
        category: 'flashcards',
        actionLabel: isEn ? 'Start Sprint' : '进入考前冲刺',
        actionTarget: { kind: 'flashcards', initialScope: 'sprint' },
      });
    }

    if (unresolvedWrongCount > 0) {
      todayItems.push({
        id: 'today-clear-errors',
        title: isEn
          ? `Re-drill ${Math.min(unresolvedWrongCount, 12)} unresolved mistakes`
          : `回炉攻克 ${Math.min(unresolvedWrongCount, 12)} 道未解决错题`,
        reason: isEn
          ? `${unresolvedWrongCount} unresolved error/low-confidence items are still open—fixing these gives the fastest score gain.`
          : `错题本还有 ${unresolvedWrongCount} 道未攻克的错题或蒙对题，考前修补错题提分最快。`,
        estimatedMinutes: clamp(Math.min(unresolvedWrongCount, 12) * 2, 10, 25),
        priority: 'high',
        category: 'errors',
        actionLabel: isEn ? 'Drill Mistakes' : '去重刷错题',
        actionTarget: { kind: 'errors' },
      });
    }

    if (fsrsCards.length > 0) {
      todayItems.push({
        id: 'today-cram-core',
        title: isEn
          ? 'Rapid skim core S/A cards in flow view'
          : '考前速览全部 S/A 核心记忆卡',
        reason: isEn
          ? `${coreReadyCount}/${coreTotalCount} core topics are currently solid (${coreReadinessPct}%); a rapid overview locks in key formulas and traps.`
          : `核心必考点当前达标 ${coreReadyCount}/${coreTotalCount}（${coreReadinessPct}%），瀑布流速览一遍关键公式与易错对比。`,
        estimatedMinutes: 15,
        priority: 'medium',
        category: 'flashcards',
        actionLabel: isEn ? 'Open Cram Skim' : '打开速览模式',
        actionTarget: {
          kind: 'flashcards',
          initialScope: 'cram',
          ...(highRiskWeakConceptIds.length > 0
            ? {
                conceptIds: highRiskWeakConceptIds,
                scopeLabel: isEn ? 'Core Weak Spots' : '核心薄弱速览',
              }
            : {}),
        },
      });
    }

    if (weakestModule) {
      todayItems.push({
        id: `today-patch-module-${weakestModule.module.meta.id}`,
        title: isEn
          ? `Patch weak spots in ${weakestModule.title}`
          : `速补薄弱章节：${weakestModule.title}`,
        reason: isEn
          ? 'This chapter currently has the highest concentration of weak ratings or errors; switch to Cram reading view for fast review.'
          : '该章节目前薄弱点与错题最集中，建议切到讲义速记模式快速查漏补缺。',
        estimatedMinutes: 15,
        priority: 'medium',
        category: 'reading',
        actionLabel: isEn ? 'Review Chapter' : '速览章节',
        actionTarget: { kind: 'module', moduleId: weakestModule.module.meta.id },
      });
    }
  } else if (regime === 'pre_exam_push') {
    if (fsrsCards.length > 0) {
      const cardGoal = Math.max(dueCardCount, dailyCardsNeeded);
      todayItems.push({
        id: 'today-due-cards',
        title: isEn
          ? `Complete today's ${cardGoal} review flashcards`
          : `完成今日 ${cardGoal} 张到期记忆卡`,
        reason: isEn
          ? dueCardCount > 0
            ? `${dueCardCount} cards are due right now; keeping the queue clean protects everything you already learned.`
            : 'Keep daily recall momentum so spaced reviews stay light as exam day gets closer.'
          : dueCardCount > 0
            ? `今天有 ${dueCardCount} 张卡到期，先把已学知识巩固住，避免考前积压。`
            : '保持每天规律回忆，考前最后几天会轻松很多。',
        estimatedMinutes: clamp(Math.round(cardGoal * 0.7), 8, 22),
        priority: 'high',
        category: 'flashcards',
        actionLabel: isEn ? 'Review Cards' : '开始刷卡',
        actionTarget: { kind: 'flashcards', initialScope: dueCardCount > 0 ? 'due' : 'sprint' },
      });
    }

    if (weakestModule) {
      todayItems.push({
        id: `today-weak-module-${weakestModule.module.meta.id}`,
        title: isEn
          ? `Targeted repair: ${weakestModule.title}`
          : `专题补漏：${weakestModule.title}`,
        reason: isEn
          ? `${weakestModule.weakCount} weak concepts and ${weakestModule.unresolvedWrongCount} open errors point here first.`
          : `本章还有 ${weakestModule.weakCount} 个较弱知识点${weakestModule.unresolvedWrongCount > 0 ? `和 ${weakestModule.unresolvedWrongCount} 道未解决错题` : ''}，优先攻克最划算。`,
        estimatedMinutes: clamp(Math.round(weakestModule.module.meta.estimatedMinutes * 0.65), 15, 30),
        priority: 'high',
        category: 'reading',
        actionLabel: isEn ? 'Study Chapter' : '精读补漏',
        actionTarget: { kind: 'module', moduleId: weakestModule.module.meta.id },
      });
    }

    if (unresolvedWrongCount > 0) {
      todayItems.push({
        id: 'today-errors',
        title: isEn
          ? `Clear ${Math.min(unresolvedWrongCount, 10)} mistake notebook items`
          : `重练 ${Math.min(unresolvedWrongCount, 10)} 道错题与蒙对题`,
        reason: isEn
          ? 'Turn shaky guesses into reliable answers before taking your next timed mock.'
          : '把做错和蒙对的题目重新独立做一遍，夯实薄弱环节后再上模考。',
        estimatedMinutes: clamp(Math.min(unresolvedWrongCount, 10) * 2, 10, 20),
        priority: 'medium',
        category: 'errors',
        actionLabel: isEn ? 'Open Mistakes' : '重刷错题',
        actionTarget: { kind: 'errors' },
      });
    }

    if (recommendedExam) {
      const exTitle = recommendedExam.title || recommendedExam.id;
      todayItems.push({
        id: `today-exam-${recommendedExam.id}`,
        title: isEn ? `Practice mock paper: ${exTitle}` : `限时模考检验：${exTitle}`,
        reason: isEn
          ? `Simulating exam pacing (${recommendedExam.questions.length} questions) exposes hidden blind spots early.`
          : `全真模拟做题节奏（共 ${recommendedExam.questions.length} 题），提前暴露时间分配和知识盲区。`,
        estimatedMinutes: clamp(recommendedExam.timeLimitMinutes || 35, 20, 60),
        priority: 'medium',
        category: 'exam',
        actionLabel: isEn ? 'Start Mock' : '进入模拟卷',
        actionTarget: { kind: 'exam', examId: recommendedExam.id },
      });
    }

    if (todayItems.length < 4 && allConceptIds.length > 0) {
      todayItems.push({
        id: 'today-graph-link',
        title: isEn ? 'Check prerequisite chains in Knowledge Graph' : '用知识图谱串联章节前后因果',
        reason: isEn
          ? 'Connecting prerequisites and neighboring topics helps you handle cross-chapter exam questions.'
          : '通过近邻视图理清概念之间的先修依赖，面对跨章综合题更有底气。',
        estimatedMinutes: 10,
        priority: 'normal',
        category: 'graph',
        actionLabel: isEn ? 'Open Graph' : '查看图谱',
        actionTarget: { kind: 'graph' },
      });
    }
  } else if (regime === 'cold_start') {
    if (firstModule) {
      const modTitle = pickBilingual(firstModule.meta.title, locale, firstModule.meta.id);
      todayItems.push({
        id: `today-start-module-${firstModule.meta.id}`,
        title: isEn ? `Read Chapter 1: ${modTitle}` : `精读起步章节：${modTitle}`,
        reason: isEn
          ? 'Walk through the bilingual lecture notes and turn on inline recall blanks for key definitions.'
          : '先通读第一章双语讲义，边读边点击行内挖空检验理解，建立第一印象。',
        estimatedMinutes: clamp(firstModule.meta.estimatedMinutes || 25, 15, 35),
        priority: 'high',
        category: 'reading',
        actionLabel: isEn ? 'Start Reading' : '开始精读',
        actionTarget: { kind: 'module', moduleId: firstModule.meta.id },
      });
    }

    if (fsrsCards.length > 0) {
      const warmupCount = Math.min(fsrsCards.length, 10);
      todayItems.push({
        id: 'today-warmup-cards',
        title: isEn
          ? `Warm up with ${warmupCount} starter flashcards`
          : `完成 ${warmupCount} 张入门记忆卡热身`,
        reason: isEn
          ? 'A quick 5-minute flashcard round immediately activates your personalized review schedule.'
          : '只需 5 分钟快速过完首批记忆卡，系统就会按你的真实熟练度自动排好后续复习节奏。',
        estimatedMinutes: 6,
        priority: 'medium',
        category: 'flashcards',
        actionLabel: isEn ? 'Warm Up' : '开始热身',
        actionTarget: { kind: 'flashcards', initialScope: 'due' },
      });
    }

    todayItems.push({
      id: 'today-overview-graph',
      title: isEn ? 'Preview course roadmap on Knowledge Graph' : '在知识图谱鸟瞰整门课脉络',
      reason: isEn
        ? 'See how chapters connect from foundational concepts to high-yield exam topics before diving deep.'
        : '花几分钟先看清整门课的知识骨架和先修顺序，学习路径更清晰。',
      estimatedMinutes: 6,
      priority: 'normal',
      category: 'graph',
      actionLabel: isEn ? 'View Roadmap' : '鸟瞰图谱',
      actionTarget: { kind: 'graph' },
    });

    if (recommendedExam) {
      const exTitle = recommendedExam.title || recommendedExam.id;
      todayItems.push({
        id: `today-preview-exam-${recommendedExam.id}`,
        title: isEn ? `Glance at practice format: ${exTitle}` : `了解出题风格：${exTitle}`,
        reason: isEn
          ? 'Seeing what real exam questions test helps you focus on the right details while reading.'
          : '提前看看模拟卷怎么考、重在概念辨析还是计算推导，精读讲义时更有针对性。',
        estimatedMinutes: 10,
        priority: 'normal',
        category: 'exam',
        actionLabel: isEn ? 'Preview Exam' : '查看题型',
        actionTarget: { kind: 'exam', examId: recommendedExam.id },
      });
    }
  } else {
    // steady_build
    if (nextStudyModule) {
      const modTitle = pickBilingual(nextStudyModule.meta.title, locale, nextStudyModule.meta.id);
      todayItems.push({
        id: `today-study-module-${nextStudyModule.meta.id}`,
        title: isEn ? `Deep-read section: ${modTitle}` : `双语精读章节：${modTitle}`,
        reason: isEn
          ? 'Combine bilingual explanations with 3-state inline cloze recall and rate each concept 1–5.'
          : '结合双语精读与行内挖空主动回忆，读完顺手更新每个知识点的 1–5 熟练度。',
        estimatedMinutes: clamp(nextStudyModule.meta.estimatedMinutes || 25, 15, 35),
        priority: 'high',
        category: 'reading',
        actionLabel: isEn ? 'Continue Reading' : '继续精读',
        actionTarget: { kind: 'module', moduleId: nextStudyModule.meta.id },
      });
    }

    if (fsrsCards.length > 0) {
      const count = Math.max(dueCardCount, Math.min(dailyCardsNeeded, 15));
      todayItems.push({
        id: 'today-steady-cards',
        title: isEn
          ? `Review ${count} daily flashcards`
          : `完成今日 ${count} 张记忆卡复习`,
        reason: isEn
          ? dueCardCount > 0
            ? `${dueCardCount} cards are ready for spaced recall today—just a few minutes keeps long-term memory sharp.`
            : 'Light daily recall prevents forgotten chapters from piling up before exams.'
          : dueCardCount > 0
            ? `今天有 ${dueCardCount} 张记忆卡到了最佳复习窗口，花几分钟就能稳稳延长记忆保留时间。`
            : '保持每天轻量刷卡习惯，考前复习会轻松很多。',
        estimatedMinutes: clamp(Math.round(count * 0.65), 6, 18),
        priority: dueCardCount > 0 ? 'high' : 'medium',
        category: 'flashcards',
        actionLabel: isEn ? 'Review Cards' : '去刷记忆卡',
        actionTarget: { kind: 'flashcards', initialScope: dueCardCount > 0 ? 'due' : 'all' },
      });
    }

    if (unresolvedWrongCount > 0) {
      todayItems.push({
        id: 'today-steady-errors',
        title: isEn
          ? `Fix ${Math.min(unresolvedWrongCount, 6)} open mistakes`
          : `巩固 ${Math.min(unresolvedWrongCount, 6)} 道近期错题`,
        reason: isEn
          ? 'Revisiting mistakes 1–3 days later cements the right reasoning pattern.'
          : '隔几天回头重做一次近期错题，最能检验是否真正掌握。',
        estimatedMinutes: clamp(Math.min(unresolvedWrongCount, 6) * 2, 8, 16),
        priority: 'medium',
        category: 'errors',
        actionLabel: isEn ? 'Drill Mistakes' : '去重练错题',
        actionTarget: { kind: 'errors' },
      });
    } else if (recommendedExam) {
      const exTitle = recommendedExam.title || recommendedExam.id;
      todayItems.push({
        id: `today-steady-exam-${recommendedExam.id}`,
        title: isEn ? `Check mastery with ${exTitle}` : `随堂检验：${exTitle}`,
        reason: isEn
          ? 'Practice mode lets you check hints and explanations immediately after each question.'
          : '练习模式支持逐题核对解析与评分要点，及时发现理解偏差。',
        estimatedMinutes: 20,
        priority: 'normal',
        category: 'exam',
        actionLabel: isEn ? 'Practice' : '去做题自测',
        actionTarget: { kind: 'exam', examId: recommendedExam.id },
      });
    }

    if (todayItems.length < 4 && allConceptIds.length > 0) {
      todayItems.push({
        id: 'today-steady-graph',
        title: isEn ? 'Explore concept links in Knowledge Graph' : '在知识图谱梳理相关概念联系',
        reason: isEn
          ? 'Check prerequisite and contrast edges around today’s chapter to reinforce structure.'
          : '顺手看看当前章节的先修与易混对比关系，让知识点连成网。',
        estimatedMinutes: 8,
        priority: 'normal',
        category: 'graph',
        actionLabel: isEn ? 'Open Graph' : '打开知识图谱',
        actionTarget: { kind: 'graph' },
      });
    }
  }

  // Keep cleanly within 3–5 prioritized items
  const boundedTodayItems = todayItems.slice(0, 5);
  const dailyEstimatedMinutes = boundedTodayItems.reduce((acc, it) => acc + it.estimatedMinutes, 0);

  // Build 7-day dynamic schedule (D+0..D+6)
  const sevenDaySchedule: StudyPlanDaySlot[] = [];
  const orderedModules = course.modules.length > 0 ? course.modules : [];

  for (let offset = 0; offset < 7; offset++) {
    const slotDate = new Date(nowMs + offset * 86_400_000);
    const dateKey = getLocalDateKey(slotDate);
    const weekdayLabel = getWeekdayLabel(slotDate, locale, offset);
    const isToday = offset === 0;
    const isExamDay = daysUntilExam !== null && daysUntilExam === offset;
    const isDayBeforeExam = daysUntilExam !== null && daysUntilExam === offset + 1;
    const isAfterExam = daysUntilExam !== null && daysUntilExam >= 0 && offset > daysUntilExam;

    let focusTheme: string;
    let cardCount = dailyCardsNeeded;
    let practiceCount = 0;
    let readingModules = 0;
    let mixRatio = { flashcards: 40, practice: 30, reading: 30 };
    let primaryAction: StudyPlanActionTarget = { kind: 'flashcards', initialScope: 'due' };

    if (isExamDay) {
      focusTheme = isEn ? 'Exam Day · Light Core Skim' : '考试日 · 轻松速览核心';
      cardCount = Math.min(12, Math.max(6, Math.round(dailyCardsNeeded * 0.45)));
      practiceCount = 0;
      readingModules = 0;
      mixRatio = normalizeMixRatio(80, 10, 10);
      primaryAction = { kind: 'flashcards', initialScope: 'cram' };
    } else if (isDayBeforeExam) {
      focusTheme = isEn ? 'Final Review & Error Zero' : '考前总复盘与错题清零';
      cardCount = Math.max(15, dailyCardsNeeded);
      practiceCount = Math.max(6, Math.min(unresolvedWrongCount, 12));
      readingModules = 1;
      mixRatio = normalizeMixRatio(55, 35, 10);
      primaryAction =
        unresolvedWrongCount > 0
          ? { kind: 'errors' }
          : { kind: 'flashcards', initialScope: 'sprint' };
    } else if (isAfterExam) {
      focusTheme = isEn ? 'Post-Exam Wrap-Up' : '考后整理与沉淀';
      cardCount = Math.min(10, Math.max(5, Math.round(dailyCardsNeeded * 0.4)));
      practiceCount = 0;
      readingModules = 1;
      mixRatio = normalizeMixRatio(40, 10, 50);
      primaryAction = { kind: 'analytics' };
    } else if (regime === 'final_sprint') {
      const sprintThemes = isEn
        ? ['Due Cards + Errors', 'Core S/A Rapid Skim', 'Weak Chapter Patch']
        : ['高优清卡 + 错题回炉', '核心必考点速览', '薄弱章节定点修补'];
      focusTheme = sprintThemes[offset % sprintThemes.length];
      cardCount = Math.max(15, dailyCardsNeeded);
      practiceCount = Math.max(6, Math.min(12, unresolvedWrongCount || 6));
      readingModules = offset % 2 === 0 ? 1 : 0;
      mixRatio = normalizeMixRatio(50, 35, 15);
      primaryAction =
        offset === 0
          ? { kind: 'flashcards', initialScope: 'sprint' }
          : offset % 2 === 1 && unresolvedWrongCount > 0
            ? { kind: 'errors' }
            : { kind: 'flashcards', initialScope: 'cram' };
    } else if (regime === 'pre_exam_push') {
      const isMockDay = offset === 2 || offset === 5;
      const modPick = modulesByWeakness[offset % Math.max(1, modulesByWeakness.length)];
      if (isMockDay && recommendedExam) {
        focusTheme = isEn ? 'Timed Mock & Diagnosis' : '限时模考 + 错因复盘';
        cardCount = Math.max(10, Math.round(dailyCardsNeeded * 0.75));
        practiceCount = Math.min(20, Math.max(10, recommendedExam.questions.length));
        readingModules = 0;
        mixRatio = normalizeMixRatio(25, 65, 10);
        primaryAction = { kind: 'exam', examId: recommendedExam.id };
      } else {
        focusTheme = modPick
          ? isEn
            ? `Patch: ${modPick.title}`
            : `补漏：${modPick.title}`
          : isEn
            ? 'Cards + Weak Spots'
            : '清卡 + 薄弱补漏';
        cardCount = dailyCardsNeeded;
        practiceCount = Math.max(4, Math.min(8, unresolvedWrongCount || 4));
        readingModules = 1;
        mixRatio = normalizeMixRatio(40, 25, 35);
        primaryAction = modPick
          ? { kind: 'module', moduleId: modPick.module.meta.id }
          : { kind: 'flashcards', initialScope: 'due' };
      }
    } else if (regime === 'cold_start') {
      const modPick = orderedModules[offset % Math.max(1, orderedModules.length)];
      if (offset === 3 && recommendedExam) {
        focusTheme = isEn ? 'First Check-In Quiz' : '首次随堂小测';
        cardCount = Math.max(8, dailyCardsNeeded);
        practiceCount = 8;
        readingModules = 0;
        mixRatio = normalizeMixRatio(35, 50, 15);
        primaryAction = { kind: 'exam', examId: recommendedExam.id };
      } else {
        focusTheme = modPick
          ? isEn
            ? `Read: ${pickBilingual(modPick.meta.title, locale, modPick.meta.id)}`
            : `精读：${pickBilingual(modPick.meta.title, locale, modPick.meta.id)}`
          : isEn
            ? 'Guided Reading'
            : '新章精读与热身';
        cardCount = Math.max(8, dailyCardsNeeded);
        practiceCount = offset >= 2 ? 4 : 0;
        readingModules = 1;
        mixRatio = normalizeMixRatio(30, 15, 55);
        primaryAction = modPick
          ? { kind: 'module', moduleId: modPick.meta.id }
          : { kind: 'flashcards', initialScope: 'due' };
      }
    } else {
      // steady_build
      const modPick = orderedModules[offset % Math.max(1, orderedModules.length)];
      if (offset === 3 && recommendedExam) {
        focusTheme = isEn ? 'Mid-Week Practice Quiz' : '周中做题自测';
        cardCount = dailyCardsNeeded;
        practiceCount = 10;
        readingModules = 0;
        mixRatio = normalizeMixRatio(35, 55, 10);
        primaryAction = { kind: 'exam', examId: recommendedExam.id };
      } else if (offset === 6) {
        focusTheme = isEn ? 'Weekly Review & Graph' : '周末复盘与图谱串联';
        cardCount = dailyCardsNeeded;
        practiceCount = Math.max(4, Math.min(8, unresolvedWrongCount || 4));
        readingModules = 0;
        mixRatio = normalizeMixRatio(50, 35, 15);
        primaryAction = { kind: 'graph' };
      } else {
        focusTheme = modPick
          ? isEn
            ? `Read: ${pickBilingual(modPick.meta.title, locale, modPick.meta.id)}`
            : `精读：${pickBilingual(modPick.meta.title, locale, modPick.meta.id)}`
          : isEn
            ? 'Reading + Daily Cards'
            : '讲义精读 + 每日清卡';
        cardCount = dailyCardsNeeded;
        practiceCount = offset % 2 === 1 ? 4 : 0;
        readingModules = 1;
        mixRatio = normalizeMixRatio(35, 15, 50);
        primaryAction = modPick
          ? { kind: 'module', moduleId: modPick.meta.id }
          : { kind: 'flashcards', initialScope: 'due' };
      }
    }

    const estimatedMinutes = clamp(
      Math.round(cardCount * 0.65 + practiceCount * 1.8 + readingModules * 20),
      10,
      90,
    );

    sevenDaySchedule.push({
      dayOffset: offset,
      dateKey,
      weekdayLabel,
      isToday,
      isExamDay,
      focusTheme,
      estimatedMinutes,
      cardCount,
      practiceCount,
      readingModules,
      mixRatio,
      primaryAction,
    });
  }

  return {
    regime,
    regimeLabel: regimeMeta[regime].label,
    regimeHeadline: regimeMeta[regime].headline,
    regimeAdvice: regimeMeta[regime].advice,
    quota: {
      dailyCardsNeeded,
      dailyWeakConceptsNeeded,
      dailyEstimatedMinutes,
      coreTotalCount,
      coreReadyCount,
      coreReadinessPct,
      dueCardCount,
      sprintQueueCount,
      unresolvedWrongCount,
      weakConceptCount,
      hoursUntilExam,
      daysUntilExam,
      timeProgressPct,
    },
    todayItems: boundedTodayItems,
    sevenDaySchedule,
    weakestModuleId: weakestModule?.module.meta.id ?? null,
    weakestModuleTitle: weakestModule?.title ?? null,
    recommendedExamId: recommendedExam?.id ?? null,
    recommendedExamTitle: recommendedExam
      ? recommendedExam.title || recommendedExam.id
      : null,
    generatedAtIso: new Date(nowMs).toISOString(),
  };
}

/**
 * Constructs a capability-aware system prompt + compact live course telemetry snapshot
 * so any LLM produces an actionable, grounded study plan using safe internal action tokens.
 */
export function buildAiStudyPlanPrompt(
  input: DeterministicStudyPlanInput,
  precomputedPlan?: DeterministicStudyPlan,
): BuiltAiStudyPlanPrompt {
  const plan = precomputedPlan ?? buildDeterministicStudyPlan(input);
  const { course, locale, examDateTime, getConceptStatus, wrongItems, fsrsCards, conceptProgress } =
    input;
  const isEn = locale === 'en';
  const importanceMap = getCourseConceptImportanceMap(course);
  const weaknessMap = computeCoursePersonalWeaknessMap(course, {
    wrongItems,
    fsrsCards,
    conceptProgress,
    getConceptStatus,
  });

  const topWeakConcepts = Array.from(weaknessMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((w) => {
      const rec = course.concepts[w.conceptId];
      const imp = importanceMap.get(w.conceptId);
      const conceptTitle = rec
        ? isEn
          ? rec.concept.titleEn || rec.concept.titleZh || w.conceptId
          : rec.concept.titleZh || rec.concept.titleEn || w.conceptId
        : w.conceptId;
      return {
        conceptId: w.conceptId,
        title: conceptTitle,
        moduleId: rec?.concept.moduleId ?? '',
        tier: imp?.tier ?? 'B',
        masteryScore: w.masteryScore,
        unresolvedWrong: w.unresolvedWrongCount,
      };
    });

  const moduleInventory = course.modules.slice(0, 16).map((m) => ({
    moduleId: m.meta.id,
    title: pickBilingual(m.meta.title, locale, m.meta.id),
    estimatedMinutes: m.meta.estimatedMinutes,
  }));

  const examInventory = course.exams.slice(0, 10).map((e) => ({
    examId: e.id,
    title: e.title || e.id,
    questionCount: e.questions.length,
    timeLimitMinutes: e.timeLimitMinutes,
  }));

  const snapshot = {
    courseId: course.meta.id,
    courseTitle: pickBilingual(course.meta.title, locale, course.meta.id),
    examDateTime: examDateTime || null,
    hoursUntilExam:
      plan.quota.hoursUntilExam !== null ? Math.round(plan.quota.hoursUntilExam * 10) / 10 : null,
    regime: plan.regime,
    coreReadiness: {
      ready: plan.quota.coreReadyCount,
      total: plan.quota.coreTotalCount,
      percent: plan.quota.coreReadinessPct,
    },
    queues: {
      dueFlashcards: plan.quota.dueCardCount,
      sprintFlashcards: plan.quota.sprintQueueCount,
      unresolvedMistakes: plan.quota.unresolvedWrongCount,
      weakConcepts: plan.quota.weakConceptCount,
    },
    baselineDailyQuota: {
      dailyCardsNeeded: plan.quota.dailyCardsNeeded,
      dailyWeakConceptsNeeded: plan.quota.dailyWeakConceptsNeeded,
      estimatedMinutes: plan.quota.dailyEstimatedMinutes,
    },
    modules: moduleInventory,
    exams: examInventory,
    topWeakConcepts,
  };

  const systemPrompt = isEn
    ? [
        'You are an experienced, supportive study coach built into ScholarKit.',
        'Ground EVERY recommendation strictly in the REAL features available in ScholarKit:',
        '1. Bilingual lecture reading (Study mode & Cram mode) with 3-state active recall cloze blanks and 1–5 mastery ratings.',
        '2. Flashcard deck with immersive focus review, Pre-Exam Sprint queue, and rapid masonry skim mode.',
        '3. Knowledge Graph showing prerequisite chains and neighbor concept relationships.',
        '4. Mock exams (Practice & Timed Exam modes), Mistake Notebook targeted drills, and single-question/concept review drawer.',
        '',
        'STRICT RULES:',
        '- NEVER invent tools, features, or chapters/exam IDs that are not in the provided JSON snapshot.',
        '- Use clear, plain student-friendly language. NEVER use technical algorithm jargon or internal abbreviations.',
        '- Output clean Markdown with exactly 3 sections:',
        '  ## Today\'s 3-Step Focus Plan',
        '  ## 7-Day Dynamic Schedule',
        '  ## High-Yield Tips & Pitfalls to Avoid',
        '- Embed safe clickable in-app action buttons using ONLY these exact token formats:',
        '  - [[action:flashcards|Start Due Flashcards]] or [[action:flashcards:sprint|Start Pre-Exam Sprint]] or [[action:flashcards:cram|Skim Core Cards]]',
        '  - [[action:errors|Drill Weak Mistakes]]',
        '  - [[action:module:<exact moduleId>|Study Chapter]]',
        '  - [[action:exam:<exact examId>|Open Mock Exam]]',
        '  - [[action:graph|Open Knowledge Graph]]',
        '- Keep the plan concise, realistic, and motivating (around 350–550 words).',
      ].join('\n')
    : [
        '你是内置在 ScholarKit 中的资深学习规划教练，语气真诚、务实、有条理。',
        '所有学习安排必须严格立足于 ScholarKit 当前真实可用的功能，严禁编造不存在的功能或虚假章节/试卷 ID：',
        '1. 讲义双语精读 / 考前速记模式：支持 3 态行内挖空主动回忆、1–5 分熟练度自评与批注。',
        '2. 记忆卡复习：支持沉浸精刷模式、考前冲刺队列，以及考前瀑布流速览模式。',
        '3. 知识图谱：支持先修依赖脉络与单点近邻关联查看。',
        '4. 全真模拟考与错题本：支持限时模考、练习模式、错题专项重练，以及单题与知识点侧边抽屉复盘。',
        '',
        '严格写作规范：',
        '- 全程使用自然清晰的白话学习指导语，严禁向学生输出晦涩的算法缩写或心理学学术黑话。',
        '- 请严格输出包含以下 3 个二级标题的结构化 Markdown：',
        '  ## 今日 3 步核心计划',
        '  ## 未来 7 天分日安排',
        '  ## 针对性提分与避坑建议',
        '- 请在合适步骤中嵌入站内一键直达按钮令牌（仅允许以下白名单语法，`<moduleId>` 和 `<examId>` 必须原样取自下方 JSON 快照）：',
        '  - [[action:flashcards|开始到期闪卡]] 或 [[action:flashcards:sprint|启动考前冲刺]] 或 [[action:flashcards:cram|速览核心记忆卡]]',
        '  - [[action:errors|专项重刷错题]]',
        '  - [[action:module:<真实moduleId>|精读章节]]',
        '  - [[action:exam:<真实examId>|进入模拟卷]]',
        '  - [[action:graph|查看知识图谱]]',
        '- 篇幅精炼实用（约 450–700 字），给出具体分钟数与明确执行顺序。',
      ].join('\n');

  const userPrompt = isEn
    ? `Please craft a tailored Today + 7-Day study plan based on my live course telemetry snapshot below:\n\n\`\`\`json\n${JSON.stringify(snapshot, null, 2)}\n\`\`\``
    : `请结合以下实时课程与学习进度快照，为我生成可直接执行的「今日 3 步 + 未来 7 天」定制学习计划：\n\n\`\`\`json\n${JSON.stringify(snapshot, null, 2)}\n\`\`\``;

  const fullCopyPrompt = `${systemPrompt}\n\n---\n\n${userPrompt}`;
  return { systemPrompt, userPrompt, fullCopyPrompt };
}

function buildSafeActionTarget(
  rawType: string,
  rawId: string | undefined,
  validation?: StudyPlanActionValidationContext,
): StudyPlanActionTarget | null {
  const type = rawType.toLowerCase();
  const id = rawId?.trim();

  if (id && !SAFE_SLUG_RE.test(id)) {
    return null;
  }

  switch (type) {
    case 'flashcards': {
      if (!id || id === 'due') return { kind: 'flashcards', initialScope: 'due' };
      if (id === 'sprint' || id === 'cram' || id === 'all') {
        return { kind: 'flashcards', initialScope: id };
      }
      return { kind: 'flashcards', initialScope: 'due' };
    }
    case 'errors':
      return { kind: 'errors' };
    case 'module': {
      if (!id) return null;
      if (validation?.validModuleIds && !validation.validModuleIds.has(id)) {
        return null;
      }
      return { kind: 'module', moduleId: id };
    }
    case 'exam': {
      if (!id) return null;
      if (validation?.validExamIds && !validation.validExamIds.has(id)) {
        return null;
      }
      return { kind: 'exam', examId: id };
    }
    case 'graph':
      return { kind: 'graph' };
    case 'analytics':
      return { kind: 'analytics' };
    case 'collections':
      return { kind: 'collections' };
    default:
      return null;
  }
}

/**
 * Safely parses whitelisted `[[action:type(:id)?|label]]` tokens into structured internal
 * route intents. Rejects unknown action types, arbitrary URLs, and invalid slug IDs.
 */
export function parseStudyPlanActionTokens(
  markdown: string,
  validation?: StudyPlanActionValidationContext,
): ParsedStudyPlanActionToken[] {
  if (!markdown || !markdown.includes('[[action:')) return [];
  const results: ParsedStudyPlanActionToken[] = [];
  const re = new RegExp(ACTION_TOKEN_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown)) !== null) {
    const [raw, rawType, rawId, rawLabel] = match;
    const label = rawLabel.replace(/[\r\n<>]/g, '').trim();
    if (!label) continue;
    const target = buildSafeActionTarget(rawType, rawId, validation);
    if (!target) continue;
    results.push({
      raw,
      label,
      target,
      index: match.index,
    });
  }
  return results;
}

/**
 * Splits a text line into alternating plain-text chunks and validated clickable action tokens.
 */
export function splitTextByStudyPlanActionTokens(
  text: string,
  validation?: StudyPlanActionValidationContext,
): StudyPlanTextSegment[] {
  if (!text) return [];
  if (!text.includes('[[action:')) {
    return [{ kind: 'text', text }];
  }
  const segments: StudyPlanTextSegment[] = [];
  const re = new RegExp(ACTION_TOKEN_RE.source, 'g');
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const [raw, rawType, rawId, rawLabel] = match;
    const label = rawLabel.replace(/[\r\n<>]/g, '').trim();
    const target = label ? buildSafeActionTarget(rawType, rawId, validation) : null;
    if (match.index > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, match.index) });
    }
    if (target) {
      segments.push({
        kind: 'action',
        token: {
          raw,
          label,
          target,
          index: match.index,
        },
      });
    } else if (label) {
      // Safe plain-text fallback for unknown/stale IDs (never raw HTML or broken links)
      segments.push({ kind: 'text', text: label });
    }
    cursor = match.index + raw.length;
  }
  if (cursor < text.length) {
    segments.push({ kind: 'text', text: text.slice(cursor) });
  }
  return segments;
}

/**
 * Splits a Markdown table row into cells while preserving pipes (`|`) inside
 * `[[action:...|...]]` tokens, inline backtick code spans, and escaped `\|`.
 */
export function splitMarkdownTableRow(rowLine: string): string[] {
  const trimmed = rowLine.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const cells: string[] = [];
  let current = '';
  let bracketDepth = 0;
  let inCode = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (ch === '\\' && next === '|') {
      current += '|';
      i++;
      continue;
    }

    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }

    if (!inCode) {
      if (ch === '[' && next === '[') {
        bracketDepth++;
        current += '[[';
        i++;
        continue;
      }
      if (ch === ']' && next === ']' && bracketDepth > 0) {
        bracketDepth--;
        current += ']]';
        i++;
        continue;
      }
      if (ch === '|' && bracketDepth === 0) {
        cells.push(current.trim());
        current = '';
        continue;
      }
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

export function studyPlanActionToAppRoute(target: StudyPlanActionTarget): AppRoute {
  switch (target.kind) {
    case 'flashcards':
      return {
        view: 'flashcards',
        ...(target.initialScope ? { initialScope: target.initialScope } : {}),
        ...(target.conceptIds ? { conceptIds: target.conceptIds } : {}),
        ...(target.scopeLabel ? { scopeLabel: target.scopeLabel } : {}),
      };
    case 'errors':
      return { view: 'errors' };
    case 'module':
      return {
        view: 'module',
        moduleId: target.moduleId,
        ...(target.anchor ? { anchor: target.anchor } : {}),
      };
    case 'exam':
      return { view: 'exam', examId: target.examId };
    case 'graph':
      return { view: 'graph' };
    case 'analytics':
      return { view: 'analytics' };
    case 'collections':
      return { view: 'collections' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Persistence: AI Study Plan per courseId + Daily Checkoffs per courseId:date
// Stored in Dexie `userSettings` with fast sync localStorage mirror.
// ─────────────────────────────────────────────────────────────────────────────

export function buildAiStudyPlanSettingKey(courseId: string): string {
  return `${AI_STUDY_PLAN_KEY_PREFIX}${courseId}`;
}

export function buildDailyCheckoffSettingKey(courseId: string, dateKey: string): string {
  return `${STUDY_PLAN_CHECKOFF_KEY_PREFIX}${courseId}:${dateKey}`;
}

function normalizePersistedAiStudyPlan(raw: unknown): PersistedAiStudyPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const markdown = typeof obj.markdown === 'string' ? obj.markdown.trim() : '';
  if (!courseId || !markdown) return null;
  const locale: UiLocale = obj.locale === 'en' ? 'en' : 'zh-CN';
  const generatedAt =
    typeof obj.generatedAt === 'string' && obj.generatedAt.trim()
      ? obj.generatedAt.trim()
      : new Date().toISOString();
  const modelName =
    typeof obj.modelName === 'string' && obj.modelName.trim()
      ? obj.modelName.trim().slice(0, 120)
      : undefined;
  const examDateSnapshot =
    typeof obj.examDateSnapshot === 'string' && obj.examDateSnapshot.trim()
      ? obj.examDateSnapshot.trim().slice(0, 40)
      : undefined;
  return {
    courseId,
    markdown: markdown.slice(0, 40_000),
    ...(modelName ? { modelName } : {}),
    generatedAt,
    locale,
    ...(examDateSnapshot ? { examDateSnapshot } : {}),
  };
}

function readLocalMirror<T>(storageKey: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

function writeLocalMirror<T>(storageKey: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function loadPersistedAiStudyPlanSync(courseId: string): PersistedAiStudyPlan | null {
  if (!courseId) return null;
  const mirror = readLocalMirror<PersistedAiStudyPlan>(LS_AI_PLAN_MIRROR_KEY);
  return normalizePersistedAiStudyPlan(mirror[buildAiStudyPlanSettingKey(courseId)]);
}

export async function loadPersistedAiStudyPlan(
  courseId: string,
): Promise<PersistedAiStudyPlan | null> {
  if (!courseId) return null;
  const key = buildAiStudyPlanSettingKey(courseId);
  try {
    const rows = await listUserSettings({ scope: courseId, kind: AI_STUDY_PLAN_SETTING_KIND });
    const row = rows.find((r) => r.key === key);
    if (row) {
      const parsed = normalizePersistedAiStudyPlan(JSON.parse(row.valueJson));
      if (parsed) {
        if (!isLocalFileOnlyActive()) {
          const mirror = readLocalMirror<PersistedAiStudyPlan>(LS_AI_PLAN_MIRROR_KEY);
          mirror[key] = parsed;
          writeLocalMirror(LS_AI_PLAN_MIRROR_KEY, mirror);
        }
        return parsed;
      }
    }
  } catch {
    // fall back to local mirror
  }
  return loadPersistedAiStudyPlanSync(courseId);
}

export async function savePersistedAiStudyPlan(plan: PersistedAiStudyPlan): Promise<void> {
  const normalized = normalizePersistedAiStudyPlan(plan);
  if (!normalized) return;
  const key = buildAiStudyPlanSettingKey(normalized.courseId);

  if (!isLocalFileOnlyActive()) {
    const mirror = readLocalMirror<PersistedAiStudyPlan>(LS_AI_PLAN_MIRROR_KEY);
    mirror[key] = normalized;
    writeLocalMirror(LS_AI_PLAN_MIRROR_KEY, mirror);
    await upsertUserSetting({
      key,
      scope: normalized.courseId,
      kind: AI_STUDY_PLAN_SETTING_KIND,
      updatedAt: normalized.generatedAt,
      valueJson: JSON.stringify(normalized),
    });
  }
}

export async function deletePersistedAiStudyPlan(courseId: string): Promise<void> {
  if (!courseId) return;
  const key = buildAiStudyPlanSettingKey(courseId);
  const mirror = readLocalMirror<PersistedAiStudyPlan>(LS_AI_PLAN_MIRROR_KEY);
  if (key in mirror) {
    delete mirror[key];
    writeLocalMirror(LS_AI_PLAN_MIRROR_KEY, mirror);
  }
  if (!isLocalFileOnlyActive()) {
    await deleteUserSetting(key);
  }
}

function normalizeCheckoffList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 120)),
    ),
  ).slice(0, 30);
}

export function loadDailyPlanCheckoffsSync(courseId: string, dateKey: string): string[] {
  if (!courseId || !dateKey) return [];
  const mirror = readLocalMirror<string[]>(LS_CHECKOFF_MIRROR_KEY);
  return normalizeCheckoffList(mirror[buildDailyCheckoffSettingKey(courseId, dateKey)]);
}

export async function loadDailyPlanCheckoffs(
  courseId: string,
  dateKey: string,
): Promise<string[]> {
  if (!courseId || !dateKey) return [];
  const key = buildDailyCheckoffSettingKey(courseId, dateKey);
  try {
    const rows = await listUserSettings({
      scope: courseId,
      kind: STUDY_PLAN_CHECKOFF_SETTING_KIND,
    });
    const row = rows.find((r) => r.key === key);
    if (row) {
      const parsed = normalizeCheckoffList(JSON.parse(row.valueJson));
      if (!isLocalFileOnlyActive()) {
        const mirror = readLocalMirror<string[]>(LS_CHECKOFF_MIRROR_KEY);
        mirror[key] = parsed;
        writeLocalMirror(LS_CHECKOFF_MIRROR_KEY, mirror);
      }
      return parsed;
    }
  } catch {
    // fall back to mirror
  }
  return loadDailyPlanCheckoffsSync(courseId, dateKey);
}

export async function saveDailyPlanCheckoffs(
  courseId: string,
  dateKey: string,
  checkedIds: readonly string[],
): Promise<string[]> {
  const clean = normalizeCheckoffList(checkedIds);
  if (!courseId || !dateKey) return clean;
  const key = buildDailyCheckoffSettingKey(courseId, dateKey);

  if (!isLocalFileOnlyActive()) {
    const mirror = readLocalMirror<string[]>(LS_CHECKOFF_MIRROR_KEY);
    // Keep mirror bounded to recent 14 entries so localStorage stays lean
    const entries = Object.entries(mirror);
    if (entries.length > 14) {
      const trimmed: Record<string, string[]> = {};
      for (const [k, v] of entries.slice(-13)) {
        trimmed[k] = v;
      }
      trimmed[key] = clean;
      writeLocalMirror(LS_CHECKOFF_MIRROR_KEY, trimmed);
    } else {
      mirror[key] = clean;
      writeLocalMirror(LS_CHECKOFF_MIRROR_KEY, mirror);
    }
    await upsertUserSetting({
      key,
      scope: courseId,
      kind: STUDY_PLAN_CHECKOFF_SETTING_KIND,
      updatedAt: new Date().toISOString(),
      valueJson: JSON.stringify(clean),
    });
  }
  return clean;
}
