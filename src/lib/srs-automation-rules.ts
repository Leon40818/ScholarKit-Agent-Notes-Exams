import type { MasteryStatus } from '@schema/index';
import type { ConceptProgressRecord, StoredFsrsCard } from '@/engine/db';
import type { ReviewGradeKey } from '@/engine/fsrs';
import type { FlagColor } from '@/lib/flags';
import { masteryToScore, scoreToMasteryStatus } from '@/lib/mastery';

export const SRS_AUTOMATION_RULES_STORAGE_KEY = 'scholarkit:srs-automation-rules:v1';
export const SRS_AUTOMATION_RULES_SETTING_KIND = 'srs_automation_rules';
export const MAX_CUSTOM_AUTOMATION_RULES = 5;

export type SrsRuleTriggerKind =
  | 'consecutive_easy'
  | 'consecutive_again'
  | 'consecutive_hard'
  | 'lapses_gte'
  | 'consecutive_pass';

export type SrsRulePriorityGroup = 'alert' | 'mastery' | 'cleanup';

export interface SrsAutomationRule {
  id: string;
  builtIn?: boolean;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  enabled: boolean;
  priorityGroup: SrsRulePriorityGroup;
  trigger: SrsRuleTriggerKind;
  threshold: number;
  /** For R1: require distinct logical study days (04:00 rollover / >=12h span). */
  requireDistinctDays?: boolean;
  actions: {
    setFlagColor?: FlagColor;
    /** Keep existing red flag intact instead of downgrading to yellow/blue/etc. */
    protectRedFlag?: boolean;
    setStarred?: boolean;
    boostPriorityDelta?: number; // +1 / +2
    clearPriorityBoost?: boolean;
    resolveAiWeakness?: boolean;
    setConceptMastery?: MasteryStatus;
    lowerConceptMasteryByOne?: boolean;
  };
}

/**
 * Strict User-Ownership Defaults (v4.5 T8.3):
 * - R1–R4 (modify personal flags / stars / mastery) default to OFF (`enabled: false`).
 * - ONLY R5 (pure internal system cleanup of priorityBoost + ai_* weakness signals) defaults to ON,
 *   cleanly replacing the former hardcoded `shouldAutoCool` in `study-context.tsx`.
 */
export const DEFAULT_SRS_AUTOMATION_RULES: readonly SrsAutomationRule[] = [
  {
    id: 'builtin_mastery_upgrade',
    builtIn: true,
    nameZh: 'R1 · 稳固掌握 → 标为已掌握',
    nameEn: 'R1 · Solid Mastery → Mark Mastered',
    descZh: '隔天连续答对「简单」3 次后，自动将关联知识点标为 5 分并卸下薄弱提权',
    descEn: 'After 3 consecutive Easy reviews across distinct study days, set concept mastery to L5 and clear boost',
    enabled: false,
    priorityGroup: 'mastery',
    trigger: 'consecutive_easy',
    threshold: 3,
    requireDistinctDays: true,
    actions: {
      setConceptMastery: 'level_5',
      clearPriorityBoost: true,
      resolveAiWeakness: true,
    },
  },
  {
    id: 'builtin_again_alert',
    builtIn: true,
    nameZh: 'R2 · 连续重来 → 异常预警',
    nameEn: 'R2 · Repeated Again → Alert Flag',
    descZh: '连续 2 次点「重来」时，自动插红旗并提高复习优先级（+2）',
    descEn: 'After 2 consecutive Again grades, attach a red flag and boost review priority (+2)',
    enabled: false,
    priorityGroup: 'alert',
    trigger: 'consecutive_again',
    threshold: 2,
    actions: {
      setFlagColor: 'red',
      boostPriorityDelta: 2,
      lowerConceptMasteryByOne: false,
    },
  },
  {
    id: 'builtin_hard_fuzzy',
    builtIn: true,
    nameZh: 'R3 · 持续困难 → 模糊待辨析',
    nameEn: 'R3 · Repeated Hard → Fuzzy Flag',
    descZh: '连续 3 次点「困难」时，自动插黄旗（不覆盖已有红旗）并提高优先级（+1）',
    descEn: 'After 3 consecutive Hard grades, attach a yellow flag (preserving red flags) and boost priority (+1)',
    enabled: false,
    priorityGroup: 'alert',
    trigger: 'consecutive_hard',
    threshold: 3,
    actions: {
      setFlagColor: 'yellow',
      protectRedFlag: true,
      boostPriorityDelta: 1,
    },
  },
  {
    id: 'builtin_leech_star',
    builtIn: true,
    nameZh: 'R4 · 老记不住的硬骨头 → 自动收星',
    nameEn: 'R4 · Stubborn Card → Auto-Star',
    descZh: '累计遗忘次数 (lapses) ≥ 4 次时，自动为该卡加上星标方便集中攻克',
    descEn: 'When cumulative lapses reach 4 or more, automatically star the card for focused drill',
    enabled: false,
    priorityGroup: 'cleanup',
    trigger: 'lapses_gte',
    threshold: 4,
    actions: {
      setStarred: true,
    },
  },
  {
    id: 'builtin_pass_autocool',
    builtIn: true,
    nameZh: 'R5 · 稳定攻克 → 卸下系统薄弱提权',
    nameEn: 'R5 · Stable Pass → Clear System Boost',
    descZh: '连续 3 次「良好」或「简单」后，自动卸下系统内部的薄弱加权（不改动你的旗帜与评分）',
    descEn: 'After 3 consecutive Good/Easy reviews, clear internal priority boost and AI weakness signals only',
    enabled: true,
    priorityGroup: 'cleanup',
    trigger: 'consecutive_pass',
    threshold: 3,
    actions: {
      clearPriorityBoost: true,
      resolveAiWeakness: true,
    },
  },
] as const;

export function normalizeSrsAutomationRules(raw: unknown): SrsAutomationRule[] {
  const byId = new Map<string, SrsAutomationRule>();
  for (const def of DEFAULT_SRS_AUTOMATION_RULES) {
    byId.set(def.id, { ...def, actions: { ...def.actions } });
  }
  const customs: SrsAutomationRule[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
      if (!id) continue;
      const builtinDef = byId.get(id);
      const threshold =
        typeof obj.threshold === 'number' && Number.isFinite(obj.threshold)
          ? Math.max(1, Math.min(20, Math.round(obj.threshold)))
          : builtinDef?.threshold ?? 3;
      const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : builtinDef?.enabled ?? false;

      if (builtinDef) {
        const rawActions =
          obj.actions && typeof obj.actions === 'object'
            ? (obj.actions as Record<string, unknown>)
            : {};
        byId.set(id, {
          ...builtinDef,
          enabled,
          threshold,
          requireDistinctDays:
            typeof obj.requireDistinctDays === 'boolean'
              ? obj.requireDistinctDays
              : builtinDef.requireDistinctDays,
          actions: {
            ...builtinDef.actions,
            ...(typeof rawActions.setFlagColor === 'string'
              ? { setFlagColor: rawActions.setFlagColor as FlagColor }
              : {}),
            ...(typeof rawActions.lowerConceptMasteryByOne === 'boolean'
              ? { lowerConceptMasteryByOne: rawActions.lowerConceptMasteryByOne }
              : {}),
          },
        });
      } else if (customs.length < MAX_CUSTOM_AUTOMATION_RULES) {
        const trigger = obj.trigger as SrsRuleTriggerKind;
        if (
          trigger !== 'consecutive_easy' &&
          trigger !== 'consecutive_again' &&
          trigger !== 'consecutive_hard' &&
          trigger !== 'lapses_gte' &&
          trigger !== 'consecutive_pass'
        ) {
          continue;
        }
        const nameZh =
          typeof obj.nameZh === 'string' && obj.nameZh.trim()
            ? obj.nameZh.trim().slice(0, 48)
            : '自定义规则';
        const rawAct =
          obj.actions && typeof obj.actions === 'object'
            ? (obj.actions as SrsAutomationRule['actions'])
            : {};
        const group: SrsRulePriorityGroup =
          obj.priorityGroup === 'alert' ||
          obj.priorityGroup === 'mastery' ||
          obj.priorityGroup === 'cleanup'
            ? obj.priorityGroup
            : trigger === 'consecutive_again' || trigger === 'consecutive_hard'
              ? 'alert'
              : trigger === 'consecutive_easy'
                ? 'mastery'
                : 'cleanup';
        customs.push({
          id,
          builtIn: false,
          nameZh,
          nameEn: typeof obj.nameEn === 'string' && obj.nameEn.trim() ? obj.nameEn.trim().slice(0, 48) : nameZh,
          descZh: typeof obj.descZh === 'string' ? obj.descZh.slice(0, 120) : '',
          descEn: typeof obj.descEn === 'string' ? obj.descEn.slice(0, 120) : '',
          enabled,
          priorityGroup: group,
          trigger,
          threshold,
          requireDistinctDays: Boolean(obj.requireDistinctDays),
          actions: {
            ...(rawAct.setFlagColor ? { setFlagColor: rawAct.setFlagColor } : {}),
            ...(rawAct.protectRedFlag ? { protectRedFlag: true } : {}),
            ...(rawAct.setStarred ? { setStarred: true } : {}),
            ...(typeof rawAct.boostPriorityDelta === 'number'
              ? { boostPriorityDelta: Math.max(0, Math.min(3, Math.round(rawAct.boostPriorityDelta))) }
              : {}),
            ...(rawAct.clearPriorityBoost ? { clearPriorityBoost: true } : {}),
            ...(rawAct.resolveAiWeakness ? { resolveAiWeakness: true } : {}),
            ...(rawAct.setConceptMastery ? { setConceptMastery: rawAct.setConceptMastery } : {}),
            ...(rawAct.lowerConceptMasteryByOne ? { lowerConceptMasteryByOne: true } : {}),
          },
        });
      }
    }
  }

  return [...Array.from(byId.values()), ...customs];
}

/**
 * Logical study day with 04:00 AM local rollover so a late-night 23:55 -> 00:05 session
 * NEVER counts as two distinct days (v4.5 T8.3).
 */
export function getLogicalStudyDayYmd(nowMs = Date.now()): string {
  const shifted = new Date(nowMs - 4 * 3_600_000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface StreakUpdateResult {
  consecutivePassCount: number; // strictly good | easy (excludes hard!)
  consecutiveEasyCount: number;
  consecutiveEasyDates: string[];
  consecutiveEasyLastAt?: number;
  consecutiveAgainCount: number;
  consecutiveHardCount: number;
}

/**
 * Updates per-card review streaks strictly according to v4.5 T8.3 rules:
 * - `consecutivePassCount`: ONLY `good | easy` (excludes `hard`).
 * - `consecutiveEasyDates`: appends a new logical day ONLY when the 04:00-shifted day changed
 *   OR elapsed time since previous easy hit is >= 12 hours.
 */
export function computeUpdatedCardStreaks(
  card: StoredFsrsCard,
  grade: ReviewGradeKey,
  nowMs: number,
): StreakUpdateResult {
  const isCleanPass = grade === 'good' || grade === 'easy';
  const consecutivePassCount = isCleanPass ? (card.consecutivePassCount ?? 0) + 1 : 0;

  let consecutiveEasyCount = 0;
  let consecutiveEasyDates: string[] = [];
  let consecutiveEasyLastAt: number | undefined;
  if (grade === 'easy') {
    consecutiveEasyCount = (card.consecutiveEasyCount ?? 0) + 1;
    const prevDates = [...(card.consecutiveEasyDates ?? [])];
    const prevLastAt = card.consecutiveEasyLastAt ?? 0;
    const logicalDay = getLogicalStudyDayYmd(nowMs);
    const prevLogicalDay = prevDates.length > 0 ? prevDates[prevDates.length - 1] : '';
    const hasElapsed12h = prevLastAt > 0 && nowMs - prevLastAt >= 12 * 3_600_000;
    if (prevDates.length === 0) {
      consecutiveEasyDates = [logicalDay];
    } else if (logicalDay !== prevLogicalDay || hasElapsed12h) {
      // Already gated by logical-day rollover (04:00) OR >=12h elapsed span;
      // append directly so a same-day >=12h session is never collapsed by a later Set() pass!
      consecutiveEasyDates = [...prevDates, logicalDay].slice(-8);
    } else {
      consecutiveEasyDates = prevDates;
    }
    consecutiveEasyLastAt = nowMs;
  }

  const consecutiveAgainCount =
    grade === 'again' ? (card.consecutiveAgainCount ?? 0) + 1 : 0;
  const consecutiveHardCount =
    grade === 'hard' ? (card.consecutiveHardCount ?? 0) + 1 : 0;

  return {
    consecutivePassCount,
    consecutiveEasyCount,
    consecutiveEasyDates,
    consecutiveEasyLastAt,
    consecutiveAgainCount,
    consecutiveHardCount,
  };
}

export interface AutomationCasFieldEntry {
  target: 'concept';
  field: 'status' | 'flagColor' | 'flagged' | 'flaggedAt' | 'weaknessSignals';
  expectedAfter: unknown;
  restoreBefore: unknown;
}

export interface AutomationEvaluationResult {
  cardPatch: Partial<StoredFsrsCard>;
  conceptPatch: Partial<ConceptProgressRecord> | null;
  casRollbackEntries: AutomationCasFieldEntry[];
  triggeredRules: Array<{ id: string; nameZh: string; nameEn: string }>;
}

const PRIORITY_RANK: Record<SrsRulePriorityGroup, number> = {
  alert: 0,
  mastery: 1,
  cleanup: 2,
};

/**
 * Deterministic priority-ordered automation engine (`alert -> mastery -> cleanup`).
 * Each field is written AT MOST ONCE per review turn; custom cards without a valid
 * `conceptId` safely skip concept-level actions; read-only cram runs skip all rules.
 */
export function evaluateSrsAutomationRules(input: {
  rules: readonly SrsAutomationRule[];
  cardBefore: StoredFsrsCard;
  streaksAfter: StreakUpdateResult;
  lapsesAfter: number;
  conceptProgressBefore: ConceptProgressRecord | null;
  hasValidLinkedConcept: boolean;
  isReadOnlyCram?: boolean;
  nowIso: string;
}): AutomationEvaluationResult {
  if (input.isReadOnlyCram) {
    return { cardPatch: {}, conceptPatch: null, casRollbackEntries: [], triggeredRules: [] };
  }

  const ordered = [...input.rules]
    .filter((r) => r.enabled)
    .sort((a, b) => PRIORITY_RANK[a.priorityGroup] - PRIORITY_RANK[b.priorityGroup]);

  const cardPatch: Partial<StoredFsrsCard> = {};
  const conceptPatch: Partial<ConceptProgressRecord> = {};
  const casRollbackEntries: AutomationCasFieldEntry[] = [];
  const triggeredRules: Array<{ id: string; nameZh: string; nameEn: string }> = [];

  // Field-level single-write locks
  const writtenCardFields = new Set<string>();
  const writtenConceptFields = new Set<string>();

  const matchesTrigger = (rule: SrsAutomationRule): boolean => {
    switch (rule.trigger) {
      case 'consecutive_easy': {
        if (input.streaksAfter.consecutiveEasyCount < rule.threshold) return false;
        if (rule.requireDistinctDays) {
          return input.streaksAfter.consecutiveEasyDates.length >= rule.threshold;
        }
        return true;
      }
      case 'consecutive_again':
        return input.streaksAfter.consecutiveAgainCount >= rule.threshold;
      case 'consecutive_hard':
        return input.streaksAfter.consecutiveHardCount >= rule.threshold;
      case 'lapses_gte':
        return input.lapsesAfter >= rule.threshold;
      case 'consecutive_pass':
        return (
          (input.cardBefore.priorityBoost ?? 0) > 0 &&
          input.streaksAfter.consecutivePassCount >= rule.threshold
        );
    }
  };

  for (const rule of ordered) {
    if (!matchesTrigger(rule)) continue;
    let appliedAny = false;
    const act = rule.actions;

    // 1. Card Flag
    if (act.setFlagColor && !writtenCardFields.has('flagColor')) {
      const prevFlag = input.cardBefore.flagColor ?? null;
      if (!(act.protectRedFlag && prevFlag === 'red') && prevFlag !== act.setFlagColor) {
        cardPatch.flagColor = act.setFlagColor;
        writtenCardFields.add('flagColor');
        appliedAny = true;
      }
    }

    // 2. Card Star
    if (act.setStarred && !writtenCardFields.has('starred')) {
      if (!input.cardBefore.starred) {
        cardPatch.starred = true;
        writtenCardFields.add('starred');
        appliedAny = true;
      }
    }

    // 3. Card Priority Boost (raise or clear)
    if (act.boostPriorityDelta && act.boostPriorityDelta > 0 && !writtenCardFields.has('priorityBoost')) {
      const nextBoost = Math.min(
        3,
        (input.cardBefore.priorityBoost ?? 0) + act.boostPriorityDelta,
      ) as 0 | 1 | 2 | 3;
      if (nextBoost !== (input.cardBefore.priorityBoost ?? 0)) {
        cardPatch.priorityBoost = nextBoost;
        cardPatch.boostUpdatedAt = input.nowIso;
        writtenCardFields.add('priorityBoost');
        appliedAny = true;
      }
    } else if (act.clearPriorityBoost && !writtenCardFields.has('priorityBoost')) {
      if ((input.cardBefore.priorityBoost ?? 0) > 0) {
        cardPatch.priorityBoost = 0;
        cardPatch.boostReasons = undefined;
        cardPatch.boostUpdatedAt = input.nowIso;
        writtenCardFields.add('priorityBoost');
        appliedAny = true;
      }
    }

    // 4. Concept-level actions (ONLY when linked to a valid concept)
    if (input.hasValidLinkedConcept) {
      const curConcept = input.conceptProgressBefore;

      // Concept Mastery upgrade/downgrade
      if (act.setConceptMastery && !writtenConceptFields.has('status')) {
        const prevStatus: MasteryStatus = curConcept?.status ?? 'unassessed';
        if (prevStatus !== act.setConceptMastery) {
          conceptPatch.status = act.setConceptMastery;
          casRollbackEntries.push({
            target: 'concept',
            field: 'status',
            expectedAfter: act.setConceptMastery,
            restoreBefore: prevStatus,
          });
          writtenConceptFields.add('status');
          appliedAny = true;
        }
      } else if (act.lowerConceptMasteryByOne && !writtenConceptFields.has('status')) {
        const prevStatus: MasteryStatus = curConcept?.status ?? 'unassessed';
        const prevScore = masteryToScore(prevStatus);
        if (prevScore > 1) {
          const nextStatus = scoreToMasteryStatus(prevScore - 1);
          conceptPatch.status = nextStatus;
          casRollbackEntries.push({
            target: 'concept',
            field: 'status',
            expectedAfter: nextStatus,
            restoreBefore: prevStatus,
          });
          writtenConceptFields.add('status');
          appliedAny = true;
        }
      }

      // Resolve active ai_* weakness signals
      if (
        act.resolveAiWeakness &&
        !writtenConceptFields.has('weaknessSignals') &&
        curConcept?.weaknessSignals &&
        curConcept.weaknessSignals.length > 0
      ) {
        let changed = false;
        const cooled = curConcept.weaknessSignals.map((sig) => {
          if (
            !sig.resolvedAt &&
            (sig.source === 'ai_misconception' || sig.source === 'ai_repeat_ask')
          ) {
            changed = true;
            return { ...sig, resolvedAt: input.nowIso };
          }
          return sig;
        });
        if (changed) {
          conceptPatch.weaknessSignals = cooled;
          casRollbackEntries.push({
            target: 'concept',
            field: 'weaknessSignals',
            expectedAfter: cooled,
            restoreBefore: curConcept.weaknessSignals,
          });
          writtenConceptFields.add('weaknessSignals');
          appliedAny = true;
        }
      }
    }

    if (appliedAny) {
      triggeredRules.push({ id: rule.id, nameZh: rule.nameZh, nameEn: rule.nameEn });
    }
  }

  return {
    cardPatch,
    conceptPatch: Object.keys(conceptPatch).length > 0 ? conceptPatch : null,
    casRollbackEntries,
    triggeredRules,
  };
}

/**
 * Field-level Compare-And-Swap (CAS) rollback for conceptProgress undo (v4.5 T8.3):
 * ONLY restores fields whose live value STILL equals `expectedAfter`, so manual user edits
 * made after the automation fired are NEVER overwritten on undo!
 */
export function applyConceptCasRollback(
  current: ConceptProgressRecord,
  entries: readonly AutomationCasFieldEntry[],
  nowIso: string,
): { next: ConceptProgressRecord; restoredFieldCount: number } {
  let next: ConceptProgressRecord = { ...current };
  let restoredFieldCount = 0;

  for (const entry of entries) {
    if (entry.target !== 'concept') continue;
    const liveVal = next[entry.field];
    const matchesExpected =
      entry.field === 'weaknessSignals'
        ? JSON.stringify(liveVal ?? null) === JSON.stringify(entry.expectedAfter ?? null)
        : liveVal === entry.expectedAfter;
    if (!matchesExpected) continue;

    if (entry.restoreBefore === undefined) {
      delete (next as unknown as Record<string, unknown>)[entry.field];
    } else {
      (next as unknown as Record<string, unknown>)[entry.field] = entry.restoreBefore;
    }
    restoredFieldCount++;
  }

  if (restoredFieldCount > 0) {
    next = { ...next, updatedAt: nowIso };
  }
  return { next, restoredFieldCount };
}
