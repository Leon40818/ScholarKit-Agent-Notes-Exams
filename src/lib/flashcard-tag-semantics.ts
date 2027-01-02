import type { MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import { isPersonalFlashcard } from '@/lib/flashcard-preview';
import { masteryToScore } from '@/lib/mastery';

export type FlashcardHealthBadgeTier =
  | 'leech'
  | 'weak'
  | 'mastered'
  | 'consolidating'
  | 'new';

export type FlashcardVisualHierarchyTier = 'L1' | 'L2' | 'L3' | 'L4';

export type FlashcardSemanticTypeKey = 'concept' | 'cloze' | 'question' | 'personal';

export type FlashcardHealthIconKey =
  | 'alert-triangle'
  | 'circle-dot'
  | 'check-circle-2'
  | 'refresh-cw'
  | 'circle-dashed';

export type FlashcardTypeIconKey =
  | 'book-open'
  | 'layers'
  | 'file-question'
  | 'pen-line';

export interface FlashcardHealthBadgeMeta {
  tier: FlashcardHealthBadgeTier;
  visualTier: FlashcardVisualHierarchyTier;
  label: string;
  title: string;
  badgeClass: string;
  iconKey: FlashcardHealthIconKey;
}

export interface FlashcardTypeBadgeMeta {
  typeKey: FlashcardSemanticTypeKey;
  visualTier: 'L3';
  label: string;
  title: string;
  badgeClass: string;
  iconKey: FlashcardTypeIconKey;
}

export interface ResolveFlashcardHealthInput {
  lapses: number;
  reps?: number;
  leechFlagged?: boolean;
  leechThreshold?: number;
  masteryStatus?: MasteryStatus | null;
  masteryLevel?: number;
  isEn: boolean;
}

export interface ResolveFlashcardTypeInput {
  card: Pick<
    StoredFsrsCard,
    'id' | 'cardType' | 'sourceOrigin' | 'frontMarkdown' | 'backMarkdown'
  >;
  isEn: boolean;
  /** Optional override when caller already evaluated `isPersonalFlashcard(card)`. */
  isPersonal?: boolean;
}

/**
 * Authoritative 5-tier health/mastery visual tokens (Spec 02 §2.1).
 * Ordered strictly by learner action urgency: L1 Leech > L2 Weak / Mastered > L3 Consolidating > L4 New.
 */
export const FLASHCARD_HEALTH_BADGE_STYLE: Readonly<
  Record<
    FlashcardHealthBadgeTier,
    {
      visualTier: FlashcardVisualHierarchyTier;
      badgeClass: string;
      iconKey: FlashcardHealthIconKey;
    }
  >
> = {
  leech: {
    visualTier: 'L1',
    badgeClass:
      'border-sem-core/45 bg-sem-core/15 text-sem-core dark:border-rose-400/50 dark:bg-rose-500/20 dark:text-rose-200 font-semibold',
    iconKey: 'alert-triangle',
  },
  weak: {
    visualTier: 'L2',
    badgeClass:
      'border-sem-warn/45 bg-sem-warn-soft/80 text-amber-800 dark:border-amber-400/45 dark:bg-amber-500/18 dark:text-amber-300 font-semibold',
    iconKey: 'circle-dot',
  },
  mastered: {
    visualTier: 'L2',
    badgeClass:
      'border-sem-ok/35 bg-sem-ok-soft/65 text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/16 dark:text-emerald-300 font-medium',
    iconKey: 'check-circle-2',
  },
  consolidating: {
    visualTier: 'L3',
    badgeClass:
      'border-sky-500/30 bg-sky-500/8 text-sky-700 dark:border-sky-400/35 dark:bg-sky-400/12 dark:text-sky-300 font-medium',
    iconKey: 'refresh-cw',
  },
  new: {
    visualTier: 'L4',
    badgeClass:
      'border-border/80 bg-surface-subtle/60 text-muted-foreground font-medium',
    iconKey: 'circle-dashed',
  },
};

/**
 * Authoritative 4-type color-differentiated L3 taxonomy tokens (Spec 02 §2.1).
 * Distinct low-saturation hues (Indigo / Teal / Warm Orange / Violet) that achieve WCAG AA
 * in both Light & Dark modes without colliding with L1 Rose (leech), L2 Amber (weak), or L2 Emerald (mastered).
 */
export const FLASHCARD_TYPE_BADGE_STYLE: Readonly<
  Record<
    FlashcardSemanticTypeKey,
    {
      badgeClass: string;
      iconKey: FlashcardTypeIconKey;
    }
  >
> = {
  concept: {
    badgeClass:
      'border-indigo-500/25 bg-indigo-500/8 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-300 font-medium',
    iconKey: 'book-open',
  },
  cloze: {
    badgeClass:
      'border-teal-500/25 bg-teal-500/8 text-teal-700 dark:border-teal-400/30 dark:bg-teal-400/12 dark:text-teal-300 font-medium',
    iconKey: 'layers',
  },
  question: {
    badgeClass:
      'border-orange-500/25 bg-orange-500/8 text-orange-700 dark:border-orange-400/30 dark:bg-orange-400/12 dark:text-orange-300 font-medium',
    iconKey: 'file-question',
  },
  personal: {
    badgeClass:
      'border-violet-500/25 bg-violet-500/8 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/12 dark:text-violet-300 font-medium',
    iconKey: 'pen-line',
  },
};

/**
 * Resolves Top-Left Position #1 (Index 0) Learning Mastery / Fragility badge metadata
 * shared identically across Catalog Grid, Masonry Skim, Immersive Stage, and Detail Modal.
 *
 * Priority resolution order:
 * 1. `leech` (`lapses >= leechThreshold` or `leechFlagged`) — L1 Core
 * 2. `weak` (`masteryLevel` 1–2) — L2 Key
 * 3. `mastered` (`masteryLevel >= 4`) — L2 Key (Calm Positive)
 * 4. `consolidating` (`masteryLevel === 3` or `reps > 0`) — L3 Subtle
 * 5. `new` (`reps === 0 && masteryLevel === 0`) — L4 Muted Neutral
 */
export function resolveFlashcardHealthBadgeMeta(
  input: ResolveFlashcardHealthInput,
): FlashcardHealthBadgeMeta {
  const lapses = Math.max(0, Math.round(input.lapses || 0));
  const reps = Math.max(0, Math.round(input.reps ?? 0));
  const threshold = Math.max(2, Math.round(input.leechThreshold ?? 4));
  const level =
    typeof input.masteryLevel === 'number' && Number.isFinite(input.masteryLevel)
      ? Math.max(0, Math.min(5, Math.round(input.masteryLevel)))
      : input.masteryStatus
        ? masteryToScore(input.masteryStatus)
        : 0;
  const isLeech = Boolean(input.leechFlagged || lapses >= threshold);

  if (isLeech) {
    const style = FLASHCARD_HEALTH_BADGE_STYLE.leech;
    return {
      tier: 'leech',
      visualTier: style.visualTier,
      label:
        lapses > 0
          ? input.isEn
            ? `Lapses ×${lapses}`
            : `易忘 ×${lapses}`
          : input.isEn
            ? 'Fragile'
            : '易忘',
      title: input.isEn
        ? `High-lapse card · forgotten ${lapses} time${lapses === 1 ? '' : 's'}`
        : `高频易忘硬骨头 · 累计遗忘 ${lapses} 次`,
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  if (level >= 1 && level <= 2) {
    const style = FLASHCARD_HEALTH_BADGE_STYLE.weak;
    return {
      tier: 'weak',
      visualTier: style.visualTier,
      label: input.isEn ? `Weak ${level}/5` : `薄弱 ${level}/5`,
      title: input.isEn
        ? `Weak mastery (${level}/5) · prioritize active recall`
        : `薄弱待巩固（${level}/5）· 建议优先强化`,
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  if (level >= 4) {
    const style = FLASHCARD_HEALTH_BADGE_STYLE.mastered;
    return {
      tier: 'mastered',
      visualTier: style.visualTier,
      label: input.isEn ? 'Mastered' : '已掌握',
      title: input.isEn ? `Mastered (${level}/5)` : `已掌握（熟练度 ${level}/5）`,
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  if (level === 3 || reps > 0) {
    const style = FLASHCARD_HEALTH_BADGE_STYLE.consolidating;
    return {
      tier: 'consolidating',
      visualTier: style.visualTier,
      label: input.isEn ? 'Consolidating' : '巩固中',
      title:
        level === 3
          ? input.isEn
            ? `Consolidating (3/5)${reps > 0 ? ` · ${reps} reviews` : ''}`
            : `巩固中（熟练度 3/5${reps > 0 ? ` · 已复 ${reps} 次` : ''}）`
          : input.isEn
            ? `Consolidating · reviewed ${reps} time${reps === 1 ? '' : 's'}`
            : `巩固中 · 已复习 ${reps} 次`,
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  const style = FLASHCARD_HEALTH_BADGE_STYLE.new;
  return {
    tier: 'new',
    visualTier: style.visualTier,
    label: input.isEn ? 'New' : '待首学',
    title: input.isEn ? 'New card · not reviewed or rated yet' : '待首学 · 尚未复习或评估',
    badgeClass: style.badgeClass,
    iconKey: style.iconKey,
  };
}

/**
 * Resolves Top-Left Position #3 (Index 2) Color-Coded Card Type Taxonomy badge metadata.
 */
export function resolveFlashcardTypeBadgeMeta(
  input: ResolveFlashcardTypeInput,
): FlashcardTypeBadgeMeta {
  const isPersonal =
    input.isPersonal ?? isPersonalFlashcard(input.card as StoredFsrsCard);
  const typeKey: FlashcardSemanticTypeKey = isPersonal
    ? 'personal'
    : input.card.cardType === 'question'
      ? 'question'
      : input.card.cardType === 'cloze'
        ? 'cloze'
        : 'concept';

  const style = FLASHCARD_TYPE_BADGE_STYLE[typeKey];

  if (typeKey === 'personal') {
    const isPersonalNote = input.card.sourceOrigin === 'custom_note';
    return {
      typeKey,
      visualTier: 'L3',
      label: input.isEn ? 'Personal' : '个人',
      title: isPersonalNote
        ? input.isEn
          ? 'Personal note flashcard'
          : '个人补充闪卡'
        : input.isEn
          ? 'Personal custom flashcard'
          : '个人自建闪卡',
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  if (typeKey === 'question') {
    return {
      typeKey,
      visualTier: 'L3',
      label: input.isEn ? 'Mistake' : '错题',
      title: input.isEn ? 'Exam mistake / question drill card' : '错题 / 题型钻练闪卡',
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  if (typeKey === 'cloze') {
    return {
      typeKey,
      visualTier: 'L3',
      label: input.isEn ? 'Cloze' : '挖空',
      title: input.isEn ? 'Active cloze recall card' : '挖空主动回忆闪卡',
      badgeClass: style.badgeClass,
      iconKey: style.iconKey,
    };
  }

  return {
    typeKey: 'concept',
    visualTier: 'L3',
    label: input.isEn ? 'Concept' : '概念',
    title: input.isEn ? 'Core concept flashcard' : '核心概念闪卡',
    badgeClass: style.badgeClass,
    iconKey: style.iconKey,
  };
}

/**
 * Formats clean, borderless L4 footer telemetry without duplicating Top-Left health pills.
 */
export function formatFlashcardFooterTelemetry(input: {
  reps: number;
  lapses?: number;
  isLeech?: boolean;
  dueLabel?: string;
  isEn: boolean;
}): string {
  const reps = Math.max(0, Math.round(input.reps || 0));
  const lapses = Math.max(0, Math.round(input.lapses ?? 0));
  const rawDueLabel = input.dueLabel?.trim();
  const cleanDueLabel = rawDueLabel
    ?.replace(
      /\s*[·•]\s*(?:已复习?\s*\d+\s*次|\d+\s*次|\d+\s*rev(?:iews?)?|reviewed\s*\d+×?)\s*$/i,
      '',
    )
    .trim();

  if (rawDueLabel) {
    const schedulePart = cleanDueLabel || rawDueLabel;
    if (reps > 0) {
      if (cleanDueLabel) {
        return input.isEn
          ? `Reviewed ${reps}× · ${cleanDueLabel}`
          : `已复 ${reps} 次 · ${cleanDueLabel}`;
      }
      return input.isEn ? `Reviewed ${reps}×` : `已复 ${reps} 次`;
    }
    return schedulePart;
  }

  if (reps > 0) {
    if (!input.isLeech && lapses > 0) {
      return input.isEn
        ? `Reviewed ${reps}× · ${lapses} lapse${lapses === 1 ? '' : 's'}`
        : `已复 ${reps} 次 · 遗忘 ${lapses} 次`;
    }
    return input.isEn ? `Reviewed ${reps}×` : `已复 ${reps} 次`;
  }

  return input.isEn ? 'First study pending' : '尚未复习';
}
