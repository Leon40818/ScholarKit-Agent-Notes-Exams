import type { MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import {
  clampRequestRetention,
  deserializeCard,
  estimateCardRetrievability,
  getCardQueueState,
  previewCardGrades,
  type GradePreview,
  type ReviewGradeKey,
} from '@/engine/fsrs';
import { formatRelativeDue } from '@/lib/utils';
import type { FlagColor } from '@/lib/flags';
import { isWeakMastery } from '@/lib/mastery';
import type { AutomationCasFieldEntry } from '@/lib/srs-automation-rules';
import {
  computeAdaptiveSchedule,
  validateCustomFormulaSandbox,
  type SchedulingMode,
} from '@/lib/srs-formula';

export const FSRS_DECK_SETTINGS_KEY = 'scholarkit:fsrs-deck-settings:v1';
export const FSRS_DAILY_NEW_TRACKER_KEY = 'scholarkit:fsrs-daily-new:v1';
export const FLASHCARD_UI_PREFS_KEY = 'scholarkit:flashcard-ui-prefs:v1';
export const MAX_FSRS_UNDO_STACK = 10;

export type FlashcardViewMode = 'standard' | 'vertical_feed';

export interface FlashcardUiPrefs {
  viewMode: FlashcardViewMode;
  feedGuideSeen?: boolean;
}

export const DEFAULT_FLASHCARD_UI_PREFS: FlashcardUiPrefs = {
  viewMode: 'standard',
  feedGuideSeen: false,
};

export function normalizeFlashcardUiPrefs(raw: unknown): FlashcardUiPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FLASHCARD_UI_PREFS };
  const obj = raw as Record<string, unknown>;
  return {
    viewMode: obj.viewMode === 'vertical_feed' ? 'vertical_feed' : 'standard',
    feedGuideSeen: Boolean(obj.feedGuideSeen),
  };
}

export function loadFlashcardUiPrefs(): FlashcardUiPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_FLASHCARD_UI_PREFS };
  try {
    const raw = window.localStorage.getItem(FLASHCARD_UI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_FLASHCARD_UI_PREFS };
    return normalizeFlashcardUiPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FLASHCARD_UI_PREFS };
  }
}

export function saveFlashcardUiPrefsLocal(prefs: FlashcardUiPrefs): FlashcardUiPrefs {
  const norm = normalizeFlashcardUiPrefs(prefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FLASHCARD_UI_PREFS_KEY, JSON.stringify(norm));
    } catch {
      // ignore storage errors
    }
  }
  return norm;
}

export type QuickNextRating = 'good' | 'easy' | 'hard' | 'skip';

export const FLASHCARD_RAIL_ACTION_IDS = [
  'flag',
  'star',
  'notes',
  'mnemonic',
  'origin',
  'mastery',
  'tags',
  'bury',
  'suspend',
  'edit',
  'delete',
] as const;

export type FlashcardRailActionId = (typeof FLASHCARD_RAIL_ACTION_IDS)[number];

export type FlashcardRailDockPosition = 'right' | 'left' | 'top' | 'bottom';
export type FlashcardRailExpandMode = 'single' | 'split';

export type FlashcardVerticalRailStyle =
  | 'circle-single'
  | 'circle-double'
  | 'circle-staggered'
  | 'compact-rect'
  | 'icon-strip';

export type FlashcardHorizontalRailStyle =
  | 'rect-ribbon'
  | 'rect-double'
  | 'icon-strip';

export type FlashcardRailIconShape = 'square' | 'circle';

export interface FlashcardRailLayoutConfig {
  /** Ordered list of all 11 standard flashcard actions. */
  order: FlashcardRailActionId[];
  /** Actions toggled hidden via the eye switch (never rendered on rail or mobile bar). */
  hiddenIds: FlashcardRailActionId[];
  /**
   * Divider slot index in `[0, order.length]`:
   * visible items with index < moreDividerIndex render pinned directly;
   * visible items with index >= moreDividerIndex fold into "More".
   * Setting `moreDividerIndex === order.length` (or hiding all below it) yields 0 items in More.
   */
  moreDividerIndex: number;
  /** Dock position on desktop/tablet (`@[840px]`): vertical (`right`/`left`) or horizontal (`top`/`bottom`). Default `'right'`. */
  dockPosition?: FlashcardRailDockPosition;
  /** Expansion layout mode: `'single'` (1 col/row) or `'split'` (compact 2 cols/rows). Kept in sync with active rail style. */
  expandMode?: FlashcardRailExpandMode;
  /** Vertical dock visual style (`left` | `right`). Default derived from `expandMode` (`'circle-staggered'` when `'split'`, else `'circle-single'`). */
  verticalStyle?: FlashcardVerticalRailStyle;
  /** Horizontal dock visual style (`top` | `bottom`). Default `'rect-ribbon'`. */
  horizontalStyle?: FlashcardHorizontalRailStyle;
  /** Minimal icon-strip button geometry (`'square'` = rounded-lg | `'circle'` = rounded-full). Default `'square'`. */
  iconShape?: FlashcardRailIconShape;
}

/** Semantic alias matching Spec 03 terminology. */
export type FlashcardActionRailConfig = FlashcardRailLayoutConfig;

export const DEFAULT_FLASHCARD_RAIL_LAYOUT: FlashcardRailLayoutConfig = {
  order: [...FLASHCARD_RAIL_ACTION_IDS],
  hiddenIds: [],
  moreDividerIndex: 5,
  dockPosition: 'right',
  expandMode: 'single',
  verticalStyle: 'circle-single',
  horizontalStyle: 'rect-ribbon',
  iconShape: 'square',
};

const VALID_RAIL_ACTION_SET = new Set<string>(FLASHCARD_RAIL_ACTION_IDS);

function isValidVerticalRailStyle(v: unknown): v is FlashcardVerticalRailStyle {
  return (
    v === 'circle-single' ||
    v === 'circle-double' ||
    v === 'circle-staggered' ||
    v === 'compact-rect' ||
    v === 'icon-strip'
  );
}

function isValidHorizontalRailStyle(v: unknown): v is FlashcardHorizontalRailStyle {
  return v === 'rect-ribbon' || v === 'rect-double' || v === 'icon-strip';
}

function isValidRailIconShape(v: unknown): v is FlashcardRailIconShape {
  return v === 'square' || v === 'circle';
}

/** Derives canonical legacy `expandMode` (`'single' | 'split'`) from the active orientation style. */
export function deriveExpandModeFromRailStyle(
  dockPosition: FlashcardRailDockPosition,
  verticalStyle: FlashcardVerticalRailStyle,
  horizontalStyle: FlashcardHorizontalRailStyle,
): FlashcardRailExpandMode {
  if (dockPosition === 'top' || dockPosition === 'bottom') {
    return horizontalStyle === 'rect-double' ? 'split' : 'single';
  }
  return verticalStyle === 'circle-double' || verticalStyle === 'circle-staggered'
    ? 'split'
    : 'single';
}

export function normalizeFlashcardRailLayout(raw: unknown): FlashcardRailLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      order: [...DEFAULT_FLASHCARD_RAIL_LAYOUT.order],
      hiddenIds: [],
      moreDividerIndex: DEFAULT_FLASHCARD_RAIL_LAYOUT.moreDividerIndex,
      dockPosition: DEFAULT_FLASHCARD_RAIL_LAYOUT.dockPosition,
      expandMode: DEFAULT_FLASHCARD_RAIL_LAYOUT.expandMode,
      verticalStyle: DEFAULT_FLASHCARD_RAIL_LAYOUT.verticalStyle,
      horizontalStyle: DEFAULT_FLASHCARD_RAIL_LAYOUT.horizontalStyle,
      iconShape: DEFAULT_FLASHCARD_RAIL_LAYOUT.iconShape,
    };
  }
  const obj = raw as Record<string, unknown>;
  const seen = new Set<FlashcardRailActionId>();
  const order: FlashcardRailActionId[] = [];
  if (Array.isArray(obj.order)) {
    for (const item of obj.order) {
      if (typeof item === 'string' && VALID_RAIL_ACTION_SET.has(item)) {
        const id = item as FlashcardRailActionId;
        if (!seen.has(id)) {
          seen.add(id);
          order.push(id);
        }
      }
    }
  }
  for (const fallbackId of FLASHCARD_RAIL_ACTION_IDS) {
    if (!seen.has(fallbackId)) {
      seen.add(fallbackId);
      order.push(fallbackId);
    }
  }

  const hiddenSet = new Set<FlashcardRailActionId>();
  if (Array.isArray(obj.hiddenIds)) {
    for (const item of obj.hiddenIds) {
      if (typeof item === 'string' && VALID_RAIL_ACTION_SET.has(item)) {
        hiddenSet.add(item as FlashcardRailActionId);
      }
    }
  }

  const rawDivider =
    typeof obj.moreDividerIndex === 'number' && Number.isFinite(obj.moreDividerIndex)
      ? Math.round(obj.moreDividerIndex)
      : DEFAULT_FLASHCARD_RAIL_LAYOUT.moreDividerIndex;
  const moreDividerIndex = Math.max(0, Math.min(order.length, rawDivider));

  const dockPosition: FlashcardRailDockPosition =
    obj.dockPosition === 'left' ||
    obj.dockPosition === 'right' ||
    obj.dockPosition === 'top' ||
    obj.dockPosition === 'bottom'
      ? obj.dockPosition
      : 'right';

  const rawExpandMode: FlashcardRailExpandMode | undefined =
    obj.expandMode === 'split' || obj.expandMode === 'single' ? obj.expandMode : undefined;
  const rawVerticalStyle: FlashcardVerticalRailStyle | undefined = isValidVerticalRailStyle(
    obj.verticalStyle,
  )
    ? obj.verticalStyle
    : undefined;
  const rawHorizontalStyle: FlashcardHorizontalRailStyle | undefined = isValidHorizontalRailStyle(
    obj.horizontalStyle,
  )
    ? obj.horizontalStyle
    : undefined;

  const isHorizontal = dockPosition === 'top' || dockPosition === 'bottom';

  let verticalStyle: FlashcardVerticalRailStyle =
    rawVerticalStyle ?? (rawExpandMode === 'split' ? 'circle-staggered' : 'circle-single');
  let horizontalStyle: FlashcardHorizontalRailStyle =
    rawHorizontalStyle ??
    (isHorizontal && rawExpandMode === 'split' ? 'rect-double' : 'rect-ribbon');

  let expandMode: FlashcardRailExpandMode;
  if (rawExpandMode === undefined) {
    expandMode = deriveExpandModeFromRailStyle(dockPosition, verticalStyle, horizontalStyle);
  } else {
    const derived = deriveExpandModeFromRailStyle(dockPosition, verticalStyle, horizontalStyle);
    if (derived === rawExpandMode) {
      expandMode = rawExpandMode;
    } else {
      // Honor explicit expandMode overrides (e.g. legacy `{ ...DEFAULT_FLASHCARD_RAIL_LAYOUT, expandMode: 'split' }`)
      expandMode = rawExpandMode;
      if (isHorizontal) {
        horizontalStyle = rawExpandMode === 'split' ? 'rect-double' : 'rect-ribbon';
      } else {
        verticalStyle = rawExpandMode === 'split' ? 'circle-staggered' : 'circle-single';
      }
    }
  }

  const iconShape: FlashcardRailIconShape = isValidRailIconShape(obj.iconShape)
    ? obj.iconShape
    : 'square';

  return {
    order,
    hiddenIds: Array.from(hiddenSet),
    moreDividerIndex,
    dockPosition,
    expandMode,
    verticalStyle,
    horizontalStyle,
    iconShape,
  };
}

/** Semantic alias matching Spec 03 / Spec 05 naming. */
export const normalizeFlashcardActionRailConfig = normalizeFlashcardRailLayout;

export interface RailTrackSplitResult {
  isSplitActive: boolean;
  primaryIds: FlashcardRailActionId[];
  secondaryIds: FlashcardRailActionId[];
  /** True when all-pinned actions auto-split into 2 balanced tracks (0 items in More). */
  splitFromPinned: boolean;
}

/**
 * Resolves single vs. compact 2-track (2-column vertical / 2-row horizontal) distribution
 * consistently across VerticalFeedStage and DeckSettingsDialog live previews.
 */
export function resolveRailTrackSplit(params: {
  pinnedIds: readonly FlashcardRailActionId[];
  moreIds: readonly FlashcardRailActionId[];
  moreOpen: boolean;
  dockPosition: FlashcardRailDockPosition;
  expandMode: FlashcardRailExpandMode;
}): RailTrackSplitResult {
  const { pinnedIds, moreIds, moreOpen, dockPosition, expandMode } = params;
  const isHorizontal = dockPosition === 'top' || dockPosition === 'bottom';
  if (expandMode === 'split') {
    if (moreIds.length > 0 && moreOpen) {
      return {
        isSplitActive: true,
        primaryIds: [...pinnedIds],
        secondaryIds: [...moreIds],
        splitFromPinned: false,
      };
    }
    const autoSplitThreshold = isHorizontal ? 7 : 6;
    if (moreIds.length === 0 && pinnedIds.length > autoSplitThreshold) {
      const splitAt = Math.ceil(pinnedIds.length / 2);
      return {
        isSplitActive: true,
        primaryIds: pinnedIds.slice(0, splitAt),
        secondaryIds: pinnedIds.slice(splitAt),
        splitFromPinned: true,
      };
    }
  }
  return {
    isSplitActive: false,
    primaryIds: [...pinnedIds],
    secondaryIds: moreOpen ? [...moreIds] : [],
    splitFromPinned: false,
  };
}

export function resolveVisibleRailBuckets(
  layout: FlashcardRailLayoutConfig | undefined,
  availableIds?: ReadonlySet<FlashcardRailActionId>,
): {
  pinned: FlashcardRailActionId[];
  more: FlashcardRailActionId[];
} {
  const norm = normalizeFlashcardRailLayout(layout);
  const hiddenSet = new Set<FlashcardRailActionId>(norm.hiddenIds);
  const pinned: FlashcardRailActionId[] = [];
  const more: FlashcardRailActionId[] = [];

  for (let i = 0; i < norm.order.length; i++) {
    const id = norm.order[i];
    if (hiddenSet.has(id)) continue;
    if (availableIds && !availableIds.has(id)) continue;
    if (i < norm.moreDividerIndex) {
      pinned.push(id);
    } else {
      more.push(id);
    }
  }
  return { pinned, more };
}

export interface FsrsDeckSettings {
  requestRetention: number; // 0.80..0.95 (default 0.90)
  dailyNewLimit: number; // default 20
  learnAheadMinutes: number; // default 20 (Anki Learn Ahead)
  learningStepsMinutes: number[]; // strictly < 1440 (default [1, 10])
  buryRelatedClozeSiblings: boolean; // default true
  leechThreshold: number; // default 4
  /** Unified v4.5 scheduling mode: 'cram' (exam adaptive) | 'long_term' (score exponential) | 'fsrs' (smart curve). */
  schedulingMode?: SchedulingMode;
  /** Default action executed by quick-next navigation (Right/J/swipe left). Defaults to 'good'. */
  quickNextRating?: QuickNextRating;
  customFormulaEnabled?: boolean;
  customFormula?: string;
  /** Customizable single-axis flashcard action rail visibility, order & More divider position (v4.8.4 W4-T4). */
  railLayout?: FlashcardRailLayoutConfig;
}

export const DEFAULT_FSRS_DECK_SETTINGS: FsrsDeckSettings = {
  requestRetention: 0.9,
  dailyNewLimit: 20,
  learnAheadMinutes: 20,
  learningStepsMinutes: [1, 10],
  buryRelatedClozeSiblings: true,
  leechThreshold: 4,
  schedulingMode: 'fsrs',
  quickNextRating: 'good',
  customFormulaEnabled: false,
  customFormula: '',
  railLayout: DEFAULT_FLASHCARD_RAIL_LAYOUT,
};

export interface FsrsUndoEntry {
  cardId: string;
  previousCard: StoredFsrsCard;
  reviewLogId?: string;
  wasNewCard: boolean;
  buriedSiblingSnapshots: Array<{ id: string; previousBuriedUntilDate?: string }>;
  dailyStatDelta?: {
    date: string;
    fsrsReviewed: number;
    fsrsPassed: number;
    fsrsAgain: number;
  };
  conceptId?: string;
  automationRollback?: AutomationCasFieldEntry[];
  triggeredRuleLabels?: string[];
  createdAt: number;
}

export interface FilteredCramCriteria {
  minLapses?: number;
  maxRetrievability?: number;
  weakMasteryOnly?: boolean;
  wrongItemsOnly?: boolean;
  flagColors?: FlagColor[];
  starredOnly?: boolean;
  dueWithinDays?: number;
  deckTag?: string;
  conceptIds?: string[];
  /** Anki-style switch: when false, cram reviews NEVER mutate underlying cardJson / dueAt / reps / lapses. */
  rescheduleLongTerm: boolean;
}

export interface DualTrackQueueResult {
  /** Ready cards ordered: due learning (red) -> due review (green) -> capped new (blue) -> learn-ahead red. */
  queue: StoredFsrsCard[];
  counts: {
    newReady: number; // Blue
    learningActive: number; // Red (ready + waiting intra-day)
    reviewReady: number; // Green
  };
  /** Earliest future timestamp (epoch ms) when a waiting short-term learning card becomes ready. */
  nextWakeupAtMs: number | null;
  /** True when the front card is pulled via Anki Learn Ahead buffer. */
  frontIsLearnAhead: boolean;
}

export interface CardMaturityBreakdown {
  total: number;
  newCount: number;
  learningCount: number;
  youngCount: number; // stability < 21d
  matureCount: number; // stability >= 21d
  suspendedCount: number;
  leechCount: number;
}

export function getLocalYmd(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeFsrsDeckSettings(raw: unknown): FsrsDeckSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FSRS_DECK_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const dailyNewLimit =
    typeof obj.dailyNewLimit === 'number' && Number.isFinite(obj.dailyNewLimit)
      ? Math.max(0, Math.min(500, Math.round(obj.dailyNewLimit)))
      : DEFAULT_FSRS_DECK_SETTINGS.dailyNewLimit;
  const learnAheadMinutes =
    typeof obj.learnAheadMinutes === 'number' && Number.isFinite(obj.learnAheadMinutes)
      ? Math.max(0, Math.min(60, Math.round(obj.learnAheadMinutes)))
      : DEFAULT_FSRS_DECK_SETTINGS.learnAheadMinutes;
  const leechThreshold =
    typeof obj.leechThreshold === 'number' && Number.isFinite(obj.leechThreshold)
      ? Math.max(2, Math.min(20, Math.round(obj.leechThreshold)))
      : DEFAULT_FSRS_DECK_SETTINGS.leechThreshold;
  let learningStepsMinutes = DEFAULT_FSRS_DECK_SETTINGS.learningStepsMinutes;
  if (Array.isArray(obj.learningStepsMinutes)) {
    const valid = obj.learningStepsMinutes
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n >= 1 && n < 1440)
      .map((n) => Math.round(n));
    if (valid.length > 0) learningStepsMinutes = valid.slice(0, 4);
  }
  const schedulingMode: SchedulingMode =
    obj.schedulingMode === 'cram' || obj.schedulingMode === 'long_term' || obj.schedulingMode === 'fsrs'
      ? obj.schedulingMode
      : 'fsrs';
  const quickNextRating: QuickNextRating =
    obj.quickNextRating === 'good' ||
    obj.quickNextRating === 'easy' ||
    obj.quickNextRating === 'hard' ||
    obj.quickNextRating === 'skip'
      ? obj.quickNextRating
      : 'good';
  const rawFormula = typeof obj.customFormula === 'string' ? obj.customFormula.trim().slice(0, 256) : '';
  const formulaValid = rawFormula ? validateCustomFormulaSandbox(rawFormula).ok : false;
  const customFormulaEnabled = Boolean(obj.customFormulaEnabled && formulaValid);

  return {
    requestRetention: clampRequestRetention(
      typeof obj.requestRetention === 'number' ? obj.requestRetention : undefined,
    ),
    dailyNewLimit,
    learnAheadMinutes,
    learningStepsMinutes,
    buryRelatedClozeSiblings:
      typeof obj.buryRelatedClozeSiblings === 'boolean'
        ? obj.buryRelatedClozeSiblings
        : DEFAULT_FSRS_DECK_SETTINGS.buryRelatedClozeSiblings,
    leechThreshold,
    schedulingMode,
    quickNextRating,
    customFormulaEnabled,
    customFormula: formulaValid ? rawFormula : '',
    railLayout: normalizeFlashcardRailLayout(obj.railLayout),
  };
}

export function loadFsrsDeckSettings(courseId: string): FsrsDeckSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_FSRS_DECK_SETTINGS };
  try {
    const raw = window.localStorage.getItem(FSRS_DECK_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_FSRS_DECK_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizeFsrsDeckSettings(parsed[courseId]);
  } catch {
    return { ...DEFAULT_FSRS_DECK_SETTINGS };
  }
}

export function saveFsrsDeckSettings(courseId: string, settings: FsrsDeckSettings): FsrsDeckSettings {
  const normalized = normalizeFsrsDeckSettings(settings);
  if (typeof window === 'undefined') return normalized;
  try {
    const raw = window.localStorage.getItem(FSRS_DECK_SETTINGS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    all[courseId] = normalized;
    window.localStorage.setItem(FSRS_DECK_SETTINGS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
  return normalized;
}

const memoryDailyNewMap: Record<string, { date: string; count: number }> = {};

export function loadDailyNewStudiedCount(
  courseId: string,
  todayYmd = getLocalYmd(),
  options?: { memoryOnly?: boolean },
): number {
  if (options?.memoryOnly || typeof window === 'undefined') {
    const entry = memoryDailyNewMap[courseId];
    return entry && entry.date === todayYmd ? Math.max(0, entry.count) : 0;
  }
  try {
    const raw = window.localStorage.getItem(FSRS_DAILY_NEW_TRACKER_KEY);
    if (!raw) return 0;
    const all = JSON.parse(raw) as Record<string, { date: string; count: number }>;
    const entry = all[courseId];
    if (!entry || entry.date !== todayYmd) return 0;
    return Math.max(0, Number(entry.count) || 0);
  } catch {
    return 0;
  }
}

export function updateDailyNewStudiedCount(
  courseId: string,
  delta: number,
  todayYmd = getLocalYmd(),
  options?: { memoryOnly?: boolean },
): number {
  const prev = loadDailyNewStudiedCount(courseId, todayYmd, options);
  const next = Math.max(0, prev + delta);
  memoryDailyNewMap[courseId] = { date: todayYmd, count: next };
  if (!options?.memoryOnly && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(FSRS_DAILY_NEW_TRACKER_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, { date: string; count: number }>) : {};
      all[courseId] = { date: todayYmd, count: next };
      window.localStorage.setItem(FSRS_DAILY_NEW_TRACKER_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }
  return next;
}

export function isCardSuspended(card: StoredFsrsCard): boolean {
  return Boolean(card.suspended ?? card.paused);
}

export function isCardBuriedToday(card: StoredFsrsCard, todayYmd = getLocalYmd()): boolean {
  return Boolean(card.buriedUntilDate && card.buriedUntilDate >= todayYmd);
}

/**
 * Computes the intra-day short-term learning due timestamp after rating.
 * Keeps short-term learning/relearning steps strictly < 1 day (`1m -> 10m` default)
 * while preserving ts-fsrs long-term UTC scheduling for graduated reviews.
 */
export function computeShortTermLearningDueAt(
  grade: ReviewGradeKey,
  prevState: 'new' | 'learning' | 'review' | 'relearning',
  nextFsrsDueAtMs: number,
  nowMs: number,
  learningStepsMinutes: number[] = DEFAULT_FSRS_DECK_SETTINGS.learningStepsMinutes,
): number | undefined {
  const step1Min = Math.max(1, Math.min(60, learningStepsMinutes[0] ?? 1));
  const step2Min = Math.max(step1Min, Math.min(180, learningStepsMinutes[1] ?? 10));

  if (grade === 'again') {
    // Immediate short-term re-queue after step1Min (default 1m), capped below ts-fsrs due
    return Math.min(nextFsrsDueAtMs, nowMs + step1Min * 60_000);
  }
  if (grade === 'hard' && (prevState === 'new' || prevState === 'learning' || prevState === 'relearning')) {
    const hardMin = Math.max(step1Min, Math.round((step1Min + step2Min) / 2));
    return Math.min(nextFsrsDueAtMs, nowMs + hardMin * 60_000);
  }
  if (grade === 'good' && prevState === 'new' && learningStepsMinutes.length >= 2) {
    // Second intra-day consolidation step (default 10m) before graduating to multi-day FSRS
    const candidate = nowMs + step2Min * 60_000;
    if (candidate < nowMs + 86_400_000) {
      return Math.min(nextFsrsDueAtMs, candidate);
    }
  }
  // If ts-fsrs itself scheduled an intra-day short-term interval (< 20h), respect it on the short-term rail
  if (nextFsrsDueAtMs > nowMs && nextFsrsDueAtMs - nowMs < 20 * 3_600_000) {
    return nextFsrsDueAtMs;
  }
  return undefined;
}

/**
 * Dual-track Anki-grade FSRS queue builder:
 * - Track A (Long-term): UTC dueAt from ts-fsrs v6 (survives shutdown/offline days)
 * - Track B (Intra-day): Short-term learning/relearning cards reflow automatically via
 *   single wakeup timer + Anki Learn Ahead buffer (default 20 min).
 */
export function buildDualTrackFsrsQueue(
  cards: StoredFsrsCard[],
  options: {
    nowMs: number;
    settings?: Partial<FsrsDeckSettings>;
    newStudiedToday?: number;
    todayYmd?: string;
    includeBoostedUpcomingHours?: number;
  },
): DualTrackQueueResult {
  const nowMs = options.nowMs;
  const settings = normalizeFsrsDeckSettings(options.settings);
  const todayYmd = options.todayYmd ?? getLocalYmd(nowMs);
  const newStudiedToday = Math.max(0, options.newStudiedToday ?? 0);
  const remainingNewBudget = Math.max(0, settings.dailyNewLimit - newStudiedToday);
  const learnAheadCutoffMs = nowMs + settings.learnAheadMinutes * 60_000;
  const boostedCutoffMs =
    (options.includeBoostedUpcomingHours ?? 0) > 0
      ? nowMs + (options.includeBoostedUpcomingHours ?? 0) * 3_600_000
      : nowMs;

  const learningDueNow: Array<{ card: StoredFsrsCard; due: number }> = [];
  const learningInAheadWindow: Array<{ card: StoredFsrsCard; due: number }> = [];
  const learningLaterToday: Array<{ card: StoredFsrsCard; due: number }> = [];
  const reviewDueNow: StoredFsrsCard[] = [];
  const newPool: StoredFsrsCard[] = [];

  for (const card of cards) {
    if (isCardSuspended(card)) continue;
    if (isCardBuriedToday(card, todayYmd)) continue;

    const state = getCardQueueState(card.cardJson);
    const hasShortTermDue =
      typeof card.learningDueAt === 'number' &&
      Number.isFinite(card.learningDueAt) &&
      card.learningDueAt < nowMs + 20 * 3_600_000;

    if (hasShortTermDue || state === 'learning' || state === 'relearning') {
      const effectiveDue = hasShortTermDue ? card.learningDueAt! : card.dueAt;
      if (effectiveDue <= nowMs) {
        learningDueNow.push({ card, due: effectiveDue });
      } else if (effectiveDue <= learnAheadCutoffMs) {
        learningInAheadWindow.push({ card, due: effectiveDue });
      } else if (effectiveDue < nowMs + 20 * 3_600_000) {
        learningLaterToday.push({ card, due: effectiveDue });
      }
      continue;
    }

    if (state === 'new') {
      newPool.push(card);
      continue;
    }

    // Review state (long-term track)
    if (
      card.dueAt <= nowMs ||
      ((card.priorityBoost ?? 0) > 0 && card.dueAt <= boostedCutoffMs)
    ) {
      reviewDueNow.push(card);
    }
  }

  learningDueNow.sort((a, b) => a.due - b.due);
  learningInAheadWindow.sort((a, b) => a.due - b.due);
  learningLaterToday.sort((a, b) => a.due - b.due);

  // Sort reviews by priorityBoost desc, then overdue earliest first
  reviewDueNow.sort((a, b) => {
    const boostDiff = (b.priorityBoost ?? 0) - (a.priorityBoost ?? 0);
    if (boostDiff !== 0) return boostDiff;
    return a.dueAt - b.dueAt;
  });

  // Sort new cards by priorityBoost desc, then dueAt asc
  newPool.sort((a, b) => {
    const boostDiff = (b.priorityBoost ?? 0) - (a.priorityBoost ?? 0);
    if (boostDiff !== 0) return boostDiff;
    return a.dueAt - b.dueAt;
  });
  const cappedNew = newPool.slice(0, remainingNewBudget);

  // Primary ready queue: due learning -> due review -> capped new -> Learn Ahead learning cards
  const primaryQueue: StoredFsrsCard[] = [
    ...learningDueNow.map((x) => x.card),
    ...reviewDueNow,
    ...cappedNew,
  ];
  const frontIsLearnAhead = primaryQueue.length === 0 && learningInAheadWindow.length > 0;
  const queue: StoredFsrsCard[] = [
    ...primaryQueue,
    ...learningInAheadWindow.map((x) => x.card),
  ];

  // Determine earliest wakeup timer target among waiting short-term learning cards
  let nextWakeupAtMs: number | null = null;
  if (learningInAheadWindow.length > 0) {
    nextWakeupAtMs = learningInAheadWindow[0].due;
  }
  if (learningLaterToday.length > 0) {
    const candidate = learningLaterToday[0].due;
    if (nextWakeupAtMs === null || candidate < nextWakeupAtMs) {
      nextWakeupAtMs = candidate;
    }
  }

  return {
    queue,
    counts: {
      newReady: cappedNew.length,
      learningActive:
        learningDueNow.length + learningInAheadWindow.length + learningLaterToday.length,
      reviewReady: reviewDueNow.length,
    },
    nextWakeupAtMs,
    frontIsLearnAhead,
  };
}

/**
 * Filters cards for a custom high-frequency filtered cram deck.
 */
export function filterCardsForCramDeck(
  cards: StoredFsrsCard[],
  criteria: FilteredCramCriteria,
  helpers: {
    nowMs?: number;
    getConceptStatus?: (conceptId: string) => MasteryStatus;
    wrongConceptIds?: Set<string>;
  } = {},
): StoredFsrsCard[] {
  const nowMs = helpers.nowMs ?? Date.now();
  const conceptSet =
    criteria.conceptIds && criteria.conceptIds.length > 0 ? new Set(criteria.conceptIds) : null;
  const flagSet =
    criteria.flagColors && criteria.flagColors.length > 0 ? new Set(criteria.flagColors) : null;
  const dueCutoffMs =
    criteria.dueWithinDays && criteria.dueWithinDays > 0
      ? nowMs + criteria.dueWithinDays * 86_400_000
      : null;

  return cards
    .filter((card) => {
      if (isCardSuspended(card)) return false;
      if (conceptSet && (!card.conceptId || !conceptSet.has(card.conceptId))) return false;
      if (criteria.minLapses !== undefined && card.lapses < criteria.minLapses) return false;
      if (criteria.maxRetrievability !== undefined) {
        const r = estimateCardRetrievability(card.cardJson, nowMs);
        if (r === null || r >= criteria.maxRetrievability) return false;
      }
      if (criteria.weakMasteryOnly) {
        const status = helpers.getConceptStatus?.(card.conceptId) ?? 'unassessed';
        if (!isWeakMastery(status)) return false;
      }
      if (criteria.wrongItemsOnly) {
        const isWrongCard =
          card.cardType === 'question' ||
          Boolean(card.conceptId && helpers.wrongConceptIds?.has(card.conceptId));
        if (!isWrongCard) return false;
      }
      if (flagSet && (!card.flagColor || !flagSet.has(card.flagColor))) return false;
      if (criteria.starredOnly && !card.starred) return false;
      if (dueCutoffMs !== null && card.dueAt > dueCutoffMs) return false;
      if (criteria.deckTag && !(card.deckTags ?? []).includes(criteria.deckTag)) return false;
      return true;
    })
    .sort((a, b) => {
      // Highest priority/lapses/urgency first
      const lapseDiff = b.lapses - a.lapses;
      if (lapseDiff !== 0) return lapseDiff;
      const boostDiff = (b.priorityBoost ?? 0) - (a.priorityBoost ?? 0);
      if (boostDiff !== 0) return boostDiff;
      return a.dueAt - b.dueAt;
    });
}

/**
 * Pure non-mutating cram rating step when `rescheduleLongTerm === false`:
 * Guarantees underlying StoredFsrsCard (cardJson, dueAt, reps, lapses) is untouched.
 */
export function advanceCramQueueWithoutReschedule(
  queue: StoredFsrsCard[],
  grade: ReviewGradeKey,
): StoredFsrsCard[] {
  if (queue.length === 0) return [];
  const [head, ...rest] = queue;
  if (grade === 'again') {
    // Re-insert near front (after 2 cards) for immediate intra-cram reinforcement
    const insertAt = Math.min(2, rest.length);
    return [...rest.slice(0, insertAt), head, ...rest.slice(insertAt)];
  }
  if (grade === 'hard') {
    // Re-insert at the end of the cram queue
    return [...rest, head];
  }
  // 'good' or 'easy' graduates out of this cram pass without touching FSRS DB state
  return rest;
}

export function pushUndoEntry(
  stack: FsrsUndoEntry[],
  entry: FsrsUndoEntry,
): FsrsUndoEntry[] {
  return [entry, ...stack].slice(0, MAX_FSRS_UNDO_STACK);
}

export function previewDualTrackGrades(
  cardOrJson: string | StoredFsrsCard,
  now = new Date(),
  settings?: Partial<FsrsDeckSettings>,
  examDateTime?: string,
): GradePreview[] {
  const norm = normalizeFsrsDeckSettings(settings);
  const cardJson = typeof cardOrJson === 'string' ? cardOrJson : cardOrJson.cardJson;
  const prevState = getCardQueueState(cardJson);
  const nowMs = now.getTime();
  const basePreviews = previewCardGrades(deserializeCard(cardJson), now, norm.requestRetention);
  const mode = norm.schedulingMode ?? 'fsrs';

  if (
    typeof cardOrJson !== 'string' &&
    (mode !== 'fsrs' || norm.customFormulaEnabled || (prevState === 'new'))
  ) {
    return basePreviews.map((g) => {
      const sched = computeAdaptiveSchedule({
        card: cardOrJson,
        grade: g.key,
        mode,
        nowMs,
        requestRetention: norm.requestRetention,
        examDateTime,
        customFormula: norm.customFormula,
        customFormulaEnabled: norm.customFormulaEnabled,
      });
      const shortDue =
        mode === 'fsrs' && !norm.customFormulaEnabled
          ? computeShortTermLearningDueAt(
              g.key,
              prevState,
              sched.dueAt,
              nowMs,
              norm.learningStepsMinutes,
            )
          : sched.learningDueAt;
      const effectiveDue = shortDue ?? sched.dueAt;
      return {
        ...g,
        dueAt: effectiveDue,
        nextDueLabel: formatRelativeDue(effectiveDue, nowMs),
      };
    });
  }

  return basePreviews.map((g) => {
    const shortDue = computeShortTermLearningDueAt(
      g.key,
      prevState,
      g.dueAt,
      nowMs,
      norm.learningStepsMinutes,
    );
    const effectiveDue = shortDue ?? g.dueAt;
    return {
      ...g,
      dueAt: effectiveDue,
      nextDueLabel: formatRelativeDue(effectiveDue, nowMs),
    };
  });
}

export function computeCardMaturityBreakdown(
  cards: StoredFsrsCard[],
  leechThreshold = DEFAULT_FSRS_DECK_SETTINGS.leechThreshold,
): CardMaturityBreakdown {
  let newCount = 0;
  let learningCount = 0;
  let youngCount = 0;
  let matureCount = 0;
  let suspendedCount = 0;
  let leechCount = 0;

  for (const card of cards) {
    if (card.leechFlagged || card.lapses >= leechThreshold) {
      leechCount++;
    }
    if (isCardSuspended(card)) {
      suspendedCount++;
      continue;
    }
    const state = getCardQueueState(card.cardJson);
    if (state === 'new') {
      newCount++;
    } else if (state === 'learning' || state === 'relearning') {
      learningCount++;
    } else {
      let stability = 0;
      try {
        const parsed = deserializeCard(card.cardJson);
        stability = Number(parsed.stability ?? 0);
      } catch {
        stability = 0;
      }
      if (stability >= 21) matureCount++;
      else youngCount++;
    }
  }

  return {
    total: cards.length,
    newCount,
    learningCount,
    youngCount,
    matureCount,
    suspendedCount,
    leechCount,
  };
}
