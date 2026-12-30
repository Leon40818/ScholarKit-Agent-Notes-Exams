import type { CompiledCourse, MasteryStatus } from '@schema/index';
import type {
  AiMemoryRecord,
  ConceptProgressRecord,
  ConceptWeaknessSignal,
  StoredFsrsCard,
  WrongItemRecord,
} from '@/engine/db';
import { masteryToScore, normalizeMasteryStatus } from './mastery';

export type WeakConceptReason =
  | 'ai_misconception'
  | 'ai_repeat_ask'
  | 'low_mastery'
  | 'unresolved_wrong';

export interface WeakConceptEntry {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
  moduleTitleZh: string;
  masteryStatus: MasteryStatus;
  masteryScore: number;
  reasons: WeakConceptReason[];
  severityScore: number;
  aiAskCount: number;
  unresolvedWrongCount: number;
  activeWeaknessSignals: ConceptWeaknessSignal[];
  activeMisconceptionMemories: AiMemoryRecord[];
  maxPriorityBoost: 0 | 1 | 2 | 3;
  reasonSummaries: string[];
  latestSignalAt?: string;
}

export interface WeakConceptAggregation {
  entries: WeakConceptEntry[];
  totalCount: number;
  countsByReason: Record<WeakConceptReason, number>;
}

export interface AggregateWeakConceptsEnv {
  conceptProgress?: Record<string, ConceptProgressRecord> | readonly ConceptProgressRecord[];
  wrongItems?: readonly WrongItemRecord[];
  aiMemories?: readonly AiMemoryRecord[];
  fsrsCards?: readonly StoredFsrsCard[];
  repeatAskThreshold?: number;
}

const MS_PER_HOUR = 3_600_000;

/**
 * Computes urgency score for FSRS queue ordering without mutating ts-fsrs scheduling state (`cardJson`):
 * `overdueHours * (1 + 0.45 * boost) + 24 * boost`
 */
export function computeFsrsUrgencyScore(card: StoredFsrsCard, nowMs: number): number {
  const overdueHours = Math.max(0, (nowMs - card.dueAt) / MS_PER_HOUR);
  const boost = card.priorityBoost ?? 0;
  return overdueHours * (1 + 0.45 * boost) + 24 * boost;
}

/**
 * Returns a freshly sorted FSRS review queue ordered by urgency score descending
 * (tie-broken by earliest `dueAt`, then `id`), never mutating input cards or `cardJson`.
 * When `options.includeBoostedUpcomingHours` is provided, filters to currently due cards
 * plus boosted cards due within the lookahead window.
 */
export function sortFsrsQueueByUrgency(
  cards: readonly StoredFsrsCard[],
  nowMs: number,
  options?: { includeBoostedUpcomingHours?: number },
): StoredFsrsCard[] {
  const lookaheadHours = options?.includeBoostedUpcomingHours;
  let candidates: StoredFsrsCard[];
  if (typeof lookaheadHours === 'number' && Number.isFinite(lookaheadHours) && lookaheadHours >= 0) {
    const lookaheadCutoff = nowMs + lookaheadHours * MS_PER_HOUR;
    candidates = cards.filter((card) => {
      if (card.dueAt <= nowMs) return true;
      return (card.priorityBoost ?? 0) > 0 && card.dueAt <= lookaheadCutoff;
    });
  } else {
    candidates = [...cards];
  }

  return candidates.sort((a, b) => {
    const scoreDiff = computeFsrsUrgencyScore(b, nowMs) - computeFsrsUrgencyScore(a, nowMs);
    if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
    if (a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
    return a.id.localeCompare(b.id);
  });
}

function indexConceptProgress(
  courseId: string,
  source?: Record<string, ConceptProgressRecord> | readonly ConceptProgressRecord[],
): Map<string, ConceptProgressRecord> {
  const map = new Map<string, ConceptProgressRecord>();
  if (!source) return map;
  const list = Array.isArray(source) ? source : Object.values(source);
  for (const rec of list) {
    if (!rec || rec.courseId !== courseId) continue;
    map.set(rec.conceptId, rec);
  }
  return map;
}

/**
 * Aggregates weak concepts across 4 attributed sources:
 * `ai_misconception`, `ai_repeat_ask`, `low_mastery`, and `unresolved_wrong`,
 * sorted by descending severity score along with per-reason counts.
 */
export function aggregateWeakConcepts(
  course: CompiledCourse,
  env: AggregateWeakConceptsEnv,
): WeakConceptAggregation {
  const courseId = course.meta.id;
  const repeatThreshold = Math.max(2, Math.floor(env.repeatAskThreshold ?? 3));
  const progressByConcept = indexConceptProgress(courseId, env.conceptProgress);

  const wrongCountByConcept = new Map<string, number>();
  const latestWrongAtByConcept = new Map<string, string>();
  for (const w of env.wrongItems ?? []) {
    if (w.courseId !== courseId || w.resolved) continue;
    for (const cid of w.conceptIds) {
      wrongCountByConcept.set(cid, (wrongCountByConcept.get(cid) ?? 0) + Math.max(1, w.wrongCount));
      const prevTs = latestWrongAtByConcept.get(cid);
      if (w.lastTriggeredAt && (!prevTs || w.lastTriggeredAt > prevTs)) {
        latestWrongAtByConcept.set(cid, w.lastTriggeredAt);
      }
    }
  }

  const misconceptionsByConcept = new Map<string, AiMemoryRecord[]>();
  for (const mem of env.aiMemories ?? []) {
    if (!mem.enabled || mem.kind !== 'misconception') continue;
    if (mem.courseId !== courseId) continue;
    for (const cid of mem.conceptIds) {
      const list = misconceptionsByConcept.get(cid);
      if (list) list.push(mem);
      else misconceptionsByConcept.set(cid, [mem]);
    }
  }

  const maxBoostByConcept = new Map<string, 0 | 1 | 2 | 3>();
  for (const card of env.fsrsCards ?? []) {
    if (card.courseId !== courseId || !card.conceptId) continue;
    const b = (card.priorityBoost ?? 0) as 0 | 1 | 2 | 3;
    const prev = maxBoostByConcept.get(card.conceptId) ?? 0;
    if (b > prev) maxBoostByConcept.set(card.conceptId, b);
  }

  const countsByReason: Record<WeakConceptReason, number> = {
    ai_misconception: 0,
    ai_repeat_ask: 0,
    low_mastery: 0,
    unresolved_wrong: 0,
  };

  const entries: WeakConceptEntry[] = [];

  for (const [conceptId, ctx] of Object.entries(course.concepts)) {
    const rec = progressByConcept.get(conceptId);
    const masteryStatus = normalizeMasteryStatus(rec?.status);
    const masteryScore = masteryToScore(masteryStatus);
    const aiAskCount = rec?.aiAskCount ?? 0;
    const unresolvedWrongCount = wrongCountByConcept.get(conceptId) ?? 0;
    const activeWeaknessSignals = (rec?.weaknessSignals ?? []).filter((s) => !s.resolvedAt);
    const activeMisconceptionMemories = misconceptionsByConcept.get(conceptId) ?? [];
    const maxPriorityBoost = maxBoostByConcept.get(conceptId) ?? 0;

    const reasons: WeakConceptReason[] = [];
    const reasonSummaries: string[] = [];
    let severityScore = 0;

    const hasAiMisconception =
      activeMisconceptionMemories.length > 0 ||
      activeWeaknessSignals.some((s) => s.source === 'ai_misconception');
    if (hasAiMisconception) {
      reasons.push('ai_misconception');
      countsByReason.ai_misconception++;
      severityScore += 35 + activeMisconceptionMemories.length * 5;
      const firstTitle =
        activeMisconceptionMemories[0]?.title ??
        activeWeaknessSignals.find((s) => s.source === 'ai_misconception')?.reason;
      reasonSummaries.push(firstTitle ? `AI 误区：${firstTitle}` : '存在 AI 标记误区');
    }

    const hasRepeatAsk =
      aiAskCount >= repeatThreshold ||
      activeWeaknessSignals.some((s) => s.source === 'ai_repeat_ask');
    if (hasRepeatAsk) {
      reasons.push('ai_repeat_ask');
      countsByReason.ai_repeat_ask++;
      severityScore += 18 + Math.max(0, aiAskCount - repeatThreshold + 1) * 4;
      reasonSummaries.push(
        aiAskCount >= repeatThreshold ? `AI 重复追问 ${aiAskCount} 次` : 'AI 追问卡点',
      );
    }

    const hasLowMastery = masteryStatus === 'level_1' || masteryStatus === 'level_2';
    if (hasLowMastery) {
      reasons.push('low_mastery');
      countsByReason.low_mastery++;
      severityScore += masteryStatus === 'level_1' ? 32 : 22;
      reasonSummaries.push(masteryStatus === 'level_1' ? '掌握度 1/5（生疏）' : '掌握度 2/5（较弱）');
    }

    const hasUnresolvedWrong =
      unresolvedWrongCount > 0 ||
      activeWeaknessSignals.some((s) => s.source === 'wrong_item');
    if (hasUnresolvedWrong) {
      reasons.push('unresolved_wrong');
      countsByReason.unresolved_wrong++;
      severityScore += 30 + Math.min(24, unresolvedWrongCount * 6);
      reasonSummaries.push(
        unresolvedWrongCount > 0 ? `未解决错题累计 ${unresolvedWrongCount} 次` : '关联错题薄弱项',
      );
    }

    const manualSignals = activeWeaknessSignals.filter((s) => s.source === 'manual');
    if (manualSignals.length > 0) {
      severityScore += 16;
      reasonSummaries.push(`手动薄弱标记：${manualSignals[0].reason}`);
    }

    if (reasons.length === 0 && manualSignals.length === 0) {
      continue;
    }

    // Bonus weight for multi-source overlap and FSRS boost
    if (reasons.length >= 2) {
      severityScore += (reasons.length - 1) * 8;
    }
    severityScore += maxPriorityBoost * 6;

    // Compute latestSignalAt across active weakness signals, AI asks, unresolved wrong items, misconception memories, and progress update
    const candidateTimestamps: string[] = [];
    for (const sig of activeWeaknessSignals) {
      if (sig.createdAt) candidateTimestamps.push(sig.createdAt);
    }
    for (const mem of activeMisconceptionMemories) {
      if (typeof mem.updatedAt === 'number' && Number.isFinite(mem.updatedAt)) {
        candidateTimestamps.push(new Date(mem.updatedAt).toISOString());
      }
    }
    if (rec?.lastAiAskedAt) candidateTimestamps.push(rec.lastAiAskedAt);
    const wrongTs = latestWrongAtByConcept.get(conceptId);
    if (wrongTs) candidateTimestamps.push(wrongTs);
    if (rec?.updatedAt) candidateTimestamps.push(rec.updatedAt);
    let latestSignalAt: string | undefined;
    for (const ts of candidateTimestamps) {
      if (!latestSignalAt || ts > latestSignalAt) {
        latestSignalAt = ts;
      }
    }

    entries.push({
      conceptId,
      titleZh: ctx.concept.titleZh,
      titleEn: ctx.concept.titleEn,
      moduleId: ctx.concept.moduleId,
      moduleTitleZh: ctx.moduleTitle.zh,
      masteryStatus,
      masteryScore,
      reasons,
      severityScore: Math.round(severityScore),
      aiAskCount,
      unresolvedWrongCount,
      activeWeaknessSignals,
      activeMisconceptionMemories,
      maxPriorityBoost,
      reasonSummaries,
      ...(latestSignalAt ? { latestSignalAt } : {}),
    });
  }

  entries.sort((a, b) => {
    if (b.severityScore !== a.severityScore) return b.severityScore - a.severityScore;
    if (b.reasons.length !== a.reasons.length) return b.reasons.length - a.reasons.length;
    return a.conceptId.localeCompare(b.conceptId);
  });

  return {
    entries,
    totalCount: entries.length,
    countsByReason,
  };
}
