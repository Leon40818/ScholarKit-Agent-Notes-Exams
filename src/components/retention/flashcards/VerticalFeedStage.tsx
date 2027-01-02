import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  CircleDot,
  Edit3,
  EyeOff,
  FileQuestion,
  Flag,
  Layers,
  Lightbulb,
  MessageSquare,
  MoreHorizontal,
  PauseCircle,
  PenLine,
  RefreshCw,
  RotateCcw,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import type { CompiledConceptBlock, MasteryStatus } from '@schema/index';
import type { ConceptAnnotationRecord, StoredFsrsCard } from '@/engine/db';
import type { GradePreview, ReviewGradeKey } from '@/engine/fsrs';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META } from '@/lib/flags';
import {
  resolveFlashcardHealthBadgeMeta,
  resolveFlashcardTypeBadgeMeta,
  type FlashcardHealthIconKey,
  type FlashcardTypeIconKey,
} from '@/lib/flashcard-tag-semantics';
import {
  normalizeFlashcardRailLayout,
  resolveRailTrackSplit,
  resolveVisibleRailBuckets,
  type FlashcardHorizontalRailStyle,
  type FlashcardRailActionId,
  type FlashcardRailIconShape,
  type FlashcardRailLayoutConfig,
  type FlashcardVerticalRailStyle,
  type QuickNextRating,
} from '@/lib/fsrs-session';
import { Button } from '@/components/ui/button';
import { RadialMasteryRing } from '@/components/ui/radial-mastery-ring';
import { FlashcardCardFace } from './FlashcardCardFace';
import { cn } from '@/lib/utils';

const FEED_HEALTH_ICONS: Record<FlashcardHealthIconKey, typeof AlertTriangle> = {
  'alert-triangle': AlertTriangle,
  'circle-dot': CircleDot,
  'check-circle-2': CheckCircle2,
  'refresh-cw': RefreshCw,
  'circle-dashed': CircleDashed,
};

const FEED_TYPE_ICONS: Record<FlashcardTypeIconKey, typeof BookOpen> = {
  'book-open': BookOpen,
  layers: Layers,
  'file-question': FileQuestion,
  'pen-line': PenLine,
};

const LEGACY_CARD_TYPE_BADGE_LABELS = new Set<string>([
  'Personal Note',
  '个人补充',
  'Personal Cloze',
  '个人挖空',
  'Wrong Item',
  '错题回炉',
  'Cloze Recall',
  '挖空回忆',
  'Core Concept',
  '核心概念',
]);

export interface VerticalFeedStageProps {
  card: StoredFsrsCard;
  nextCardPreviewTitle?: string | null;
  linkedConcept: CompiledConceptBlock | null;
  cardHeaderNode: React.ReactNode;
  frontHtml: string;
  backHtml: string;
  flipped: boolean;
  isEn: boolean;
  gradePreviews: readonly GradePreview[];
  quickNextRating: QuickNextRating;
  railLayout?: FlashcardRailLayoutConfig;
  conceptMasteryStatus?: MasteryStatus | null;
  leechThreshold?: number;
  resolvedMnemonic?: string;
  annotations: readonly ConceptAnnotationRecord[];
  /** Unified 5-step backtrack count (0..5). */
  undoAvailableCount: number;
  onToggleFlip: () => void;
  onRate: (grade: ReviewGradeKey) => void;
  /** Advance to next card using configured quickNextRating (available on both front and back). */
  onQuickNext: () => void;
  /** Return to previous card and clear its rating (up to 5 steps; available on both front and back). */
  onBacktrackPrev: () => void;
  onOpenFlagPicker: () => void;
  flagAnchorRef?: React.RefObject<HTMLButtonElement | null>;
  onToggleStar: () => void;
  onOpenAnnotations: () => void;
  onEditMnemonic: () => void;
  onOpenOriginCard?: () => void;
  onChangeConceptMastery?: (next: MasteryStatus) => void;
  onEditTags: () => void;
  onBuryToday: () => void;
  onSuspendCard: () => void;
  onEditCard: () => void;
  onDeleteCard: () => void;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  extraOverlayNode?: React.ReactNode;
  externalBodyScrollRef?: React.RefObject<HTMLDivElement | null>;
  /**
   * Optional DOM mount slot inside FlashcardSession's unified sticky top header.
   * When provided and `dockPosition === 'top'`, the horizontal rectangular ribbon portals
   * directly into that sticky bar and no duplicate non-sticky top dock renders here.
   */
  topRailPortalTarget?: HTMLElement | null;
}

interface FeedRailActionDescriptor {
  id: FlashcardRailActionId;
  testId: string;
  label: string;
  title: string;
  icon: React.ReactNode;
  active?: boolean;
  activeCircleClass?: string;
  danger?: boolean;
  badgeCount?: number;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

const SWIPE_DEADZONE_PX = 14;
const SWIPE_TRIGGER_PX = 60;
const TRANSITION_GUARD_MS = 220;
const TRAY_TOUCH_MOVE_GUARD_PX = 8;

function getQuickNextLabel(rating: QuickNextRating, isEn: boolean): string {
  switch (rating) {
    case 'easy':
      return isEn ? 'Easy' : '简单';
    case 'hard':
      return isEn ? 'Hard' : '困难';
    case 'skip':
      return isEn ? 'Skip' : '仅跳过';
    default:
      return isEn ? 'Good' : '良好';
  }
}

/**
 * Unified Horizontal Immersive Flashcard Stage (v4.8.8 Multi-Style Sticky Rail & 4-Tier Width):
 * - Single horizontal card scaled by `--sk-flashcard-card-max-width` across narrow/standard/wide/full tiers
 * - Vertical rail (`left` | `right`): hairline-free circular single/double/staggered-honeycomb & compact-rect styles
 * - Horizontal rail (`top` | `bottom`): compact rectangular toolbar buttons co-docked in sticky topbar or sticky bottom dock
 * - Concentric 5-sector `<RadialMasteryRing>` integrated seamlessly across circular and rectangular rail geometries
 * - Narrow viewport (`<840px`) auxiliary action bar placed BELOW the hero card & 4-rating tray for thumb ergonomics
 */
export function VerticalFeedStage({
  card,
  nextCardPreviewTitle,
  linkedConcept,
  cardHeaderNode,
  frontHtml,
  backHtml,
  flipped,
  isEn,
  gradePreviews,
  quickNextRating,
  railLayout,
  conceptMasteryStatus,
  leechThreshold = 4,
  resolvedMnemonic,
  annotations,
  undoAvailableCount,
  onToggleFlip,
  onRate,
  onQuickNext,
  onBacktrackPrev,
  onOpenFlagPicker,
  flagAnchorRef,
  onToggleStar,
  onOpenAnnotations,
  onEditMnemonic,
  onOpenOriginCard,
  onChangeConceptMastery,
  onEditTags,
  onBuryToday,
  onSuspendCard,
  onEditCard,
  onDeleteCard,
  moreOpen,
  onMoreOpenChange,
  extraOverlayNode,
  externalBodyScrollRef,
  topRailPortalTarget,
}: VerticalFeedStageProps) {
  const { colorLegends } = useColorLegends();
  const locale = isEn ? 'en' : 'zh-CN';

  const stageRef = useRef<HTMLDivElement>(null);
  const internalBodyScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = externalBodyScrollRef ?? internalBodyScrollRef;
  const transitionLockUntilRef = useRef<number>(0);

  // > 8px touch-move anti-mis-tap guard for the back-face 4-rating tray
  const trayTouchGuardRef = useRef<{
    startY: number;
    startX: number;
    movedBeyondThreshold: boolean;
    suppressClickUntil: number;
  }>({
    startY: 0,
    startX: 0,
    movedBeyondThreshold: false,
    suppressClickUntil: 0,
  });

  const [pullOffsetX, setPullOffsetX] = useState(0);
  const [spoilerConfirmOpen, setSpoilerConfirmOpen] = useState(false);

  const touchStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lockedHorizontal: boolean;
    aborted: boolean;
  } | null>(null);

  // Reset transient card-local states when switching cards or flipping (NOTE: preserves persistent `moreOpen`!)
  useEffect(() => {
    setSpoilerConfirmOpen(false);
    setPullOffsetX(0);
  }, [card.id, flipped]);

  // In whole-page flow mode, gently return viewport near the top of the new card when switching cards
  const prevCardIdRef = useRef<string>(card.id);
  useEffect(() => {
    if (prevCardIdRef.current === card.id) return;
    prevCardIdRef.current = card.id;
    if (typeof window === 'undefined' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.top < 56) {
      window.scrollTo({
        top: Math.max(0, window.scrollY + rect.top - 72),
        behavior: 'auto',
      });
    }
  }, [card.id]);

  // Horizontal touch swipe engine: Left -> Quick Next (front & back), Right -> Backtrack Prev (front & back)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touchStateRef.current = null;
        return;
      }
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        touchStateRef.current = null;
        return;
      }
      touchStateRef.current = {
        active: true,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        lockedHorizontal: false,
        aborted: false,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const ts = touchStateRef.current;
      if (!ts || !ts.active || ts.aborted || e.touches.length !== 1) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        ts.aborted = true;
        setPullOffsetX(0);
        return;
      }
      const dx = e.touches[0].clientX - ts.startX;
      const dy = e.touches[0].clientY - ts.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (!ts.lockedHorizontal) {
        if (absDx < SWIPE_DEADZONE_PX && absDy < SWIPE_DEADZONE_PX) return;
        if (absDx <= absDy * 1.25) {
          ts.aborted = true;
          return;
        }
        ts.lockedHorizontal = true;
      }

      e.preventDefault();
      const clamped = Math.max(-110, Math.min(110, dx * 0.65));
      setPullOffsetX(clamped);
    };

    const onTouchEnd = (e: TouchEvent) => {
      const ts = touchStateRef.current;
      touchStateRef.current = null;
      if (!ts || !ts.lockedHorizontal || ts.aborted) {
        setPullOffsetX(0);
        return;
      }
      const endX = e.changedTouches[0]?.clientX ?? ts.startX;
      const dx = endX - ts.startX;
      setPullOffsetX(0);

      const now = Date.now();
      if (now < transitionLockUntilRef.current) return;

      if (dx <= -SWIPE_TRIGGER_PX) {
        transitionLockUntilRef.current = now + TRANSITION_GUARD_MS;
        onQuickNext();
      } else if (dx >= SWIPE_TRIGGER_PX) {
        transitionLockUntilRef.current = now + TRANSITION_GUARD_MS;
        onBacktrackPrev();
      }
    };

    const onTouchCancel = () => {
      touchStateRef.current = null;
      setPullOffsetX(0);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [onQuickNext, onBacktrackPrev]);

  const goodPreview = gradePreviews.find((g) => g.key === 'good');
  const againPreview = gradePreviews.find((g) => g.key === 'again');
  const hardPreview = gradePreviews.find((g) => g.key === 'hard');
  const easyPreview = gradePreviews.find((g) => g.key === 'easy');
  const visibleUndoSteps = Math.min(5, undoAvailableCount);
  const flagMeta = card.flagColor ? FLAG_META[card.flagColor] : null;
  const quickNextLabel = getQuickNextLabel(quickNextRating, isEn);

  const flagTooltipText = useMemo(() => {
    if (card.flagColor) {
      return formatStudyColorTooltip(
        'flag',
        card.flagColor,
        colorLegends,
        locale,
        isEn ? 'Choose flag color or clear (F / 6–0)' : '选择 5 色标旗或取消 (F / 6–0)',
      );
    }
    return isEn ? 'Flag card (F / 6–0)' : '标记旗帜 (F / 6–0)';
  }, [card.flagColor, colorLegends, isEn, locale]);

  const handleAnnotationsClick = () => {
    if (!flipped && annotations.length > 0) {
      setSpoilerConfirmOpen((v) => !v);
      return;
    }
    onOpenAnnotations();
  };

  const hasOriginAction = Boolean(onOpenOriginCard);
  const hasMasteryAction = Boolean(
    onChangeConceptMastery &&
      conceptMasteryStatus !== null &&
      conceptMasteryStatus !== undefined,
  );
  const hasTags = Boolean(card.deckTags && card.deckTags.length > 0);

  const actionCatalog = useMemo<
    Partial<Record<FlashcardRailActionId, FeedRailActionDescriptor>>
  >(
    () => ({
      flag: {
        id: 'flag',
        testId: 'feed-rail-flag',
        label: isEn ? 'Flag' : '标旗',
        title: flagTooltipText,
        icon: (
          <Flag
            className={cn('h-4 w-4', flagMeta?.textClass, card.flagColor && 'fill-current')}
            strokeWidth={1.75}
          />
        ),
        active: Boolean(card.flagColor),
        activeCircleClass: flagMeta?.badgeClass,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onOpenFlagPicker();
        },
      },
      star: {
        id: 'star',
        testId: 'feed-rail-star',
        label: isEn ? 'Star' : '收藏',
        title: card.starred
          ? isEn
            ? 'Starred (S)'
            : '已收藏星标 (S)'
          : isEn
            ? 'Star card (S)'
            : '收藏星标 (S)',
        icon: (
          <Star
            className={cn('h-4 w-4', card.starred && 'fill-current')}
            strokeWidth={1.75}
          />
        ),
        active: Boolean(card.starred),
        activeCircleClass: 'border-sem-warn/45 bg-sem-warn-soft/75 text-sem-warn',
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onToggleStar();
        },
      },
      notes: {
        id: 'notes',
        testId: 'feed-rail-notes',
        label: isEn ? 'Notes' : '批注',
        title: isEn
          ? `Concept annotations (${annotations.length})`
          : `知识点批注 (${annotations.length})`,
        icon: <MessageSquare className="h-4 w-4" strokeWidth={1.75} />,
        active: annotations.length > 0,
        activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
        badgeCount: annotations.length > 0 ? annotations.length : undefined,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          handleAnnotationsClick();
        },
      },
      mnemonic: {
        id: 'mnemonic',
        testId: 'feed-rail-mnemonic',
        label: isEn ? 'Cue' : '口诀',
        title: isEn ? 'Add or edit mnemonic cue' : '添加或编辑速记口诀',
        icon: <Lightbulb className="h-4 w-4" strokeWidth={1.75} />,
        active: Boolean(resolvedMnemonic),
        activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onEditMnemonic();
        },
      },
      ...(hasOriginAction && onOpenOriginCard
        ? {
            origin: {
              id: 'origin' as const,
              testId: 'feed-rail-origin',
              label: isEn ? 'Card' : '原卡',
              title: isEn ? 'Open source knowledge card' : '查看原知识卡',
              icon: <BookOpen className="h-4 w-4" strokeWidth={1.75} />,
              onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                e.currentTarget.blur();
                onOpenOriginCard();
              },
            },
          }
        : {}),
      tags: {
        id: 'tags',
        testId: 'feed-rail-tags',
        label: isEn ? 'Tags' : '标签',
        title: isEn ? 'Edit deck tags' : '编辑分组标签',
        icon: <Tag className="h-4 w-4" strokeWidth={1.75} />,
        active: hasTags,
        activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
        badgeCount: hasTags ? card.deckTags?.length : undefined,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onEditTags();
        },
      },
      bury: {
        id: 'bury',
        testId: 'feed-rail-bury',
        label: isEn ? 'Skip' : '跳过',
        title: isEn ? 'Skip card for today (bury)' : '今天先跳过此卡',
        icon: <EyeOff className="h-4 w-4" strokeWidth={1.75} />,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onBuryToday();
        },
      },
      suspend: {
        id: 'suspend',
        testId: 'feed-rail-suspend',
        label: isEn ? 'Pause' : '暂停',
        title: isEn ? 'Suspend card from queue' : '暂停此闪卡',
        icon: <PauseCircle className="h-4 w-4" strokeWidth={1.75} />,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onSuspendCard();
        },
      },
      edit: {
        id: 'edit',
        testId: 'feed-rail-edit',
        label: isEn ? 'Edit' : '编辑',
        title: isEn
          ? 'Edit card details, mnemonic, tags & content'
          : '编辑闪卡详情、口诀、标签与正文',
        icon: <Edit3 className="h-4 w-4" strokeWidth={1.75} />,
        active: Boolean(card.contentPatch),
        activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onEditCard();
        },
      },
      delete: {
        id: 'delete',
        testId: 'feed-rail-delete',
        label: isEn ? 'Delete' : '删除',
        title: isEn ? 'Delete flashcard' : '删除此闪卡',
        icon: <Trash2 className="h-4 w-4" strokeWidth={1.75} />,
        danger: true,
        onClick: (e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onDeleteCard();
        },
      },
    }),
    [
      annotations.length,
      card.contentPatch,
      card.deckTags?.length,
      card.flagColor,
      card.starred,
      flagMeta?.badgeClass,
      flagMeta?.textClass,
      flagTooltipText,
      hasOriginAction,
      hasTags,
      isEn,
      onBuryToday,
      onDeleteCard,
      onEditCard,
      onEditMnemonic,
      onEditTags,
      onOpenFlagPicker,
      onOpenOriginCard,
      onSuspendCard,
      onToggleStar,
      resolvedMnemonic,
    ],
  );

  const availableIds = useMemo(() => {
    const set = new Set<FlashcardRailActionId>(
      Object.keys(actionCatalog) as FlashcardRailActionId[],
    );
    if (hasMasteryAction) set.add('mastery');
    return set;
  }, [actionCatalog, hasMasteryAction]);

  const normalizedRailLayout = useMemo(
    () => normalizeFlashcardRailLayout(railLayout),
    [railLayout],
  );
  const dockPosition = normalizedRailLayout.dockPosition ?? 'right';
  const isHorizontalDock = dockPosition === 'top' || dockPosition === 'bottom';
  const isLeftDock = dockPosition === 'left';
  const verticalStyle: FlashcardVerticalRailStyle =
    normalizedRailLayout.verticalStyle ??
    (normalizedRailLayout.expandMode === 'split' ? 'circle-staggered' : 'circle-single');
  const horizontalStyle: FlashcardHorizontalRailStyle =
    normalizedRailLayout.horizontalStyle ?? 'rect-ribbon';
  const railIconShape: FlashcardRailIconShape = normalizedRailLayout.iconShape ?? 'square';
  const iconStripRadiusClass = railIconShape === 'circle' ? 'rounded-full' : 'rounded-lg';
  const masteryIconStripRadiusClass =
    railIconShape === 'circle' ? '[&>button]:!rounded-full' : '[&>button]:!rounded-lg';
  const activeRailStyle = isHorizontalDock ? horizontalStyle : verticalStyle;
  const expandMode = isHorizontalDock
    ? horizontalStyle === 'rect-double'
      ? 'split'
      : 'single'
    : verticalStyle === 'circle-double' || verticalStyle === 'circle-staggered'
      ? 'split'
      : 'single';

  const cardHealthMeta = useMemo(
    () =>
      resolveFlashcardHealthBadgeMeta({
        lapses: card.lapses,
        reps: card.reps,
        leechFlagged: card.leechFlagged,
        leechThreshold,
        masteryStatus: conceptMasteryStatus,
        isEn,
      }),
    [card.lapses, card.reps, card.leechFlagged, leechThreshold, conceptMasteryStatus, isEn],
  );
  const cardTypeMeta = useMemo(
    () => resolveFlashcardTypeBadgeMeta({ card, isEn }),
    [card, isEn],
  );

  const renderNormalizedCardHeader = () => {
    const HealthIcon = FEED_HEALTH_ICONS[cardHealthMeta.iconKey];
    const TypeIcon = FEED_TYPE_ICONS[cardTypeMeta.iconKey];
    const healthBadgeNode = (
      <span
        data-testid="feed-card-health-badge"
        data-health-tier={cardHealthMeta.tier}
        data-visual-tier={cardHealthMeta.visualTier}
        title={cardHealthMeta.title}
        className={cn(
          'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap tabular-nums',
          cardHealthMeta.badgeClass,
        )}
      >
        <HealthIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>{cardHealthMeta.label}</span>
      </span>
    );
    const typeBadgeNode = (
      <span
        data-testid="feed-card-type-badge"
        data-card-type-taxonomy={cardTypeMeta.typeKey}
        title={cardTypeMeta.title}
        className={cn(
          'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap',
          cardTypeMeta.badgeClass,
        )}
      >
        <TypeIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>{cardTypeMeta.label}</span>
      </span>
    );

    if (React.isValidElement<{ children?: React.ReactNode }>(cardHeaderNode)) {
      const importanceNodes: React.ReactNode[] = [];
      const trailingNodes: React.ReactNode[] = [];
      React.Children.toArray(cardHeaderNode.props.children).forEach((child) => {
        if (React.isValidElement<Record<string, unknown>>(child)) {
          if (child.props['data-testid'] === 'flashcard-importance-badge') {
            importanceNodes.push(child);
            return;
          }
          if (
            typeof child.props.children === 'string' &&
            LEGACY_CARD_TYPE_BADGE_LABELS.has(child.props.children.trim())
          ) {
            return;
          }
        }
        trailingNodes.push(child);
      });
      return (
        <div
          data-testid="feed-card-header-bar"
          className="flex flex-wrap items-center gap-1.5"
        >
          {importanceNodes}
          {healthBadgeNode}
          {typeBadgeNode}
          {trailingNodes}
        </div>
      );
    }

    return (
      <div
        data-testid="feed-card-header-bar"
        className="flex flex-wrap items-center gap-1.5"
      >
        {healthBadgeNode}
        {typeBadgeNode}
        {cardHeaderNode}
      </div>
    );
  };

  const { pinned: pinnedIds, more: moreIds } = useMemo(
    () => resolveVisibleRailBuckets(normalizedRailLayout, availableIds),
    [normalizedRailLayout, availableIds],
  );

  const trackSplit = useMemo(
    () =>
      resolveRailTrackSplit({
        pinnedIds,
        moreIds,
        moreOpen,
        dockPosition,
        expandMode,
      }),
    [pinnedIds, moreIds, moreOpen, dockPosition, expandMode],
  );

  const pullProgress = Math.min(1, Math.abs(pullOffsetX) / (SWIPE_TRIGGER_PX * 0.65));

  const handleTrayTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    trayTouchGuardRef.current.startY = touch.clientY;
    trayTouchGuardRef.current.startX = touch.clientX;
    trayTouchGuardRef.current.movedBeyondThreshold = false;
  };

  const handleTrayTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const dx = Math.abs(touch.clientX - trayTouchGuardRef.current.startX);
    const dy = Math.abs(touch.clientY - trayTouchGuardRef.current.startY);
    if (dx > TRAY_TOUCH_MOVE_GUARD_PX || dy > TRAY_TOUCH_MOVE_GUARD_PX) {
      trayTouchGuardRef.current.movedBeyondThreshold = true;
      trayTouchGuardRef.current.suppressClickUntil = Date.now() + 360;
    }
  };

  const handleTrayTouchEnd = () => {
    if (trayTouchGuardRef.current.movedBeyondThreshold) {
      trayTouchGuardRef.current.suppressClickUntil = Date.now() + 360;
    }
  };

  const handleRateFromTray = (
    e: React.MouseEvent<HTMLButtonElement>,
    grade: ReviewGradeKey,
  ) => {
    if (
      trayTouchGuardRef.current.movedBeyondThreshold ||
      Date.now() < trayTouchGuardRef.current.suppressClickUntil
    ) {
      e.preventDefault();
      e.stopPropagation();
      trayTouchGuardRef.current.movedBeyondThreshold = false;
      return;
    }
    e.currentTarget.blur();
    onRate(grade);
  };

  const ratingPills: ReadonlyArray<{
    key: ReviewGradeKey;
    testId: string;
    symbol: React.ReactNode;
    label: string;
    dueLabel: string;
    className: string;
  }> = [
    {
      key: 'again',
      testId: 'feed-rate-again',
      symbol: <span aria-hidden="true">↺</span>,
      label: isEn ? 'Again' : '重来',
      dueLabel: againPreview?.nextDueLabel ?? '',
      className:
        'border-sem-core/40 bg-sem-core-soft/30 text-sem-core hover:bg-sem-core-soft/60',
    },
    {
      key: 'hard',
      testId: 'feed-rate-hard',
      symbol: <span aria-hidden="true">~</span>,
      label: isEn ? 'Hard' : '困难',
      dueLabel: hardPreview?.nextDueLabel ?? '',
      className:
        'border-sem-warn/40 bg-sem-warn-soft/30 text-sem-warn hover:bg-sem-warn-soft/60',
    },
    {
      key: 'good',
      testId: 'feed-rate-good',
      symbol: <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />,
      label: isEn ? 'Good' : '良好',
      dueLabel: goodPreview?.nextDueLabel ?? '',
      className:
        'border-sem-ok/55 bg-sem-ok-soft/65 text-sem-ok font-semibold ring-1 ring-sem-ok/25 hover:bg-sem-ok-soft/90',
    },
    {
      key: 'easy',
      testId: 'feed-rate-easy',
      symbol: <span aria-hidden="true">✦</span>,
      label: isEn ? 'Easy' : '简单',
      dueLabel: easyPreview?.nextDueLabel ?? '',
      className:
        'border-primary/40 bg-primary-soft/35 text-primary hover:bg-primary-soft/65',
    },
  ];

  const renderVerticalCircleAction = (id: FlashcardRailActionId) => {
    if (id === 'mastery') {
      if (!hasMasteryAction || !onChangeConceptMastery || !conceptMasteryStatus) return null;
      return (
        <RadialMasteryRing
          key="mastery"
          variant="circle"
          value={conceptMasteryStatus}
          onSelect={onChangeConceptMastery}
          isEn={isEn}
          testId="feed-rail-mastery"
        />
      );
    }
    const item = actionCatalog[id];
    if (!item) return null;
    return (
      <button
        key={item.id}
        ref={item.id === 'flag' ? flagAnchorRef : undefined}
        type="button"
        data-testid={item.testId}
        title={item.title}
        aria-label={item.title}
        aria-pressed={item.active}
        onClick={item.onClick}
        className="group flex w-12 max-w-12 shrink-0 flex-col items-center gap-0.5 select-none cursor-pointer focus:outline-none"
      >
        <span
          className={cn(
            'relative inline-flex h-10 w-10 [@media(max-height:780px)]:h-9 [@media(max-height:780px)]:w-9 items-center justify-center rounded-full border shadow-xs transition-colors',
            'group-focus-visible:ring-2 group-focus-visible:ring-ring',
            item.danger
              ? 'border-border/80 bg-surface text-sem-core group-hover:border-sem-core/45 group-hover:bg-sem-core-soft/40'
              : item.active
                ? (item.activeCircleClass ??
                  'border-primary/45 bg-primary-soft/65 text-primary')
                : 'border-border/80 bg-surface text-foreground group-hover:border-primary/45 group-hover:bg-surface-subtle',
          )}
        >
          {item.icon}
          {item.badgeCount !== undefined && item.badgeCount > 0 ? (
            <span className="pointer-events-none absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9.5px] font-semibold leading-none text-primary-foreground shadow-xs">
              {item.badgeCount > 99 ? '99+' : item.badgeCount}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            'w-full truncate text-center text-[10px] leading-tight transition-colors',
            item.danger
              ? 'text-sem-core/85 group-hover:text-sem-core'
              : item.active
                ? 'font-semibold text-foreground'
                : 'text-muted-foreground group-hover:text-foreground',
          )}
        >
          {item.label}
        </span>
      </button>
    );
  };

  const renderVerticalRectAction = (id: FlashcardRailActionId) => {
    if (id === 'mastery') {
      if (!hasMasteryAction || !onChangeConceptMastery || !conceptMasteryStatus) return null;
      return (
        <span
          key="mastery"
          className={cn(
            'inline-flex w-[88px] shrink-0 items-center [&>button]:h-8 [&>button]:w-full [&>button]:justify-start [&>button]:gap-1.5 [&>button]:px-2 [&>button]:text-xs [&>button]:shadow-xs',
            conceptMasteryStatus === 'unassessed' &&
              '[&>button[aria-expanded=false]]:border-border/80 [&>button[aria-expanded=false]]:bg-surface [&>button[aria-expanded=false]]:text-foreground [&>button[aria-expanded=false]]:hover:border-primary/45 [&>button[aria-expanded=false]]:hover:bg-surface-subtle',
          )}
        >
          <RadialMasteryRing
            variant="compact"
            value={conceptMasteryStatus}
            onSelect={onChangeConceptMastery}
            isEn={isEn}
            testId="feed-rail-mastery"
          />
        </span>
      );
    }
    const item = actionCatalog[id];
    if (!item) return null;
    return (
      <button
        key={item.id}
        ref={item.id === 'flag' ? flagAnchorRef : undefined}
        type="button"
        data-testid={item.testId}
        title={item.title}
        aria-label={item.title}
        aria-pressed={item.active}
        onClick={item.onClick}
        className={cn(
          'relative inline-flex h-8 w-[88px] shrink-0 items-center justify-start gap-1.5 rounded-lg border px-2 text-xs font-medium shadow-xs transition-colors select-none cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          item.danger
            ? 'border-border/80 bg-surface text-sem-core hover:border-sem-core/45 hover:bg-sem-core-soft/40'
            : item.active
              ? (item.activeCircleClass ?? 'border-primary/45 bg-primary-soft/65 text-primary')
              : 'border-border/80 bg-surface text-foreground hover:border-primary/45 hover:bg-surface-subtle',
        )}
      >
        <span className="shrink-0">{item.icon}</span>
        <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
        {item.badgeCount !== undefined && item.badgeCount > 0 ? (
          <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-primary px-1 font-mono text-[9.5px] font-semibold leading-none text-primary-foreground">
            {item.badgeCount > 99 ? '99+' : item.badgeCount}
          </span>
        ) : null}
      </button>
    );
  };

  const renderVerticalIconStripAction = (id: FlashcardRailActionId) => {
    if (id === 'mastery') {
      if (!hasMasteryAction || !onChangeConceptMastery || !conceptMasteryStatus) return null;
      return (
        <span
          key="mastery"
          className={cn(
            'inline-flex shrink-0 items-center [&>button]:h-9 [&>button]:w-9 [&>button]:px-0 [&>button]:gap-0 [&>button]:shadow-xs',
            masteryIconStripRadiusClass,
            conceptMasteryStatus === 'unassessed' &&
              '[&>button[aria-expanded=false]]:border-border/80 [&>button[aria-expanded=false]]:bg-surface [&>button[aria-expanded=false]]:text-foreground [&>button[aria-expanded=false]]:hover:border-primary/45 [&>button[aria-expanded=false]]:hover:bg-surface-subtle',
          )}
        >
          <RadialMasteryRing
            variant="compact"
            value={conceptMasteryStatus}
            onSelect={onChangeConceptMastery}
            isEn={isEn}
            label=""
            testId="feed-rail-mastery"
          />
        </span>
      );
    }
    const item = actionCatalog[id];
    if (!item) return null;
    return (
      <button
        key={item.id}
        ref={item.id === 'flag' ? flagAnchorRef : undefined}
        type="button"
        data-testid={item.testId}
        title={item.title}
        aria-label={item.title}
        aria-pressed={item.active}
        onClick={item.onClick}
        className={cn(
          'relative inline-flex h-9 w-9 shrink-0 items-center justify-center border shadow-xs transition-colors select-none cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          iconStripRadiusClass,
          item.danger
            ? 'border-border/80 bg-surface text-sem-core hover:border-sem-core/45 hover:bg-sem-core-soft/40'
            : item.active
              ? (item.activeCircleClass ?? 'border-primary/45 bg-primary-soft/65 text-primary')
              : 'border-border/80 bg-surface text-foreground hover:border-primary/45 hover:bg-surface-subtle',
        )}
      >
        <span className="shrink-0">{item.icon}</span>
        {item.badgeCount !== undefined && item.badgeCount > 0 ? (
          <span className="pointer-events-none absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground shadow-xs">
            {item.badgeCount > 99 ? '99+' : item.badgeCount}
          </span>
        ) : item.active ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-current opacity-85"
          />
        ) : null}
      </button>
    );
  };

  const renderHorizontalRectAction = (id: FlashcardRailActionId) => {
    const isIconOnly = horizontalStyle === 'icon-strip';
    if (id === 'mastery') {
      if (!hasMasteryAction || !onChangeConceptMastery || !conceptMasteryStatus) return null;
      return (
        <span
          key="mastery"
          className={cn(
            'inline-flex shrink-0 items-center [&>button]:h-8 [&>button]:shadow-xs',
            isIconOnly
              ? cn('[&>button]:w-8 [&>button]:px-0 [&>button]:gap-0', masteryIconStripRadiusClass)
              : '[&>button]:px-2.5 [&>button]:text-xs [&>button]:gap-1.5',
            conceptMasteryStatus === 'unassessed' &&
              '[&>button[aria-expanded=false]]:border-border/80 [&>button[aria-expanded=false]]:bg-surface [&>button[aria-expanded=false]]:text-foreground [&>button[aria-expanded=false]]:hover:border-primary/45 [&>button[aria-expanded=false]]:hover:bg-surface-subtle',
          )}
        >
          <RadialMasteryRing
            variant="compact"
            value={conceptMasteryStatus}
            onSelect={onChangeConceptMastery}
            isEn={isEn}
            label={isIconOnly ? '' : undefined}
            testId="feed-rail-mastery"
          />
        </span>
      );
    }
    const item = actionCatalog[id];
    if (!item) return null;
    return (
      <button
        key={item.id}
        ref={item.id === 'flag' ? flagAnchorRef : undefined}
        type="button"
        data-testid={item.testId}
        title={item.title}
        aria-label={item.title}
        aria-pressed={item.active}
        onClick={item.onClick}
        className={cn(
          'relative inline-flex h-8 shrink-0 items-center justify-center border shadow-xs transition-colors select-none cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isIconOnly
            ? cn('w-8 px-0', iconStripRadiusClass)
            : 'gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap',
          item.danger
            ? 'border-border/80 bg-surface text-sem-core hover:border-sem-core/45 hover:bg-sem-core-soft/40'
            : item.active
              ? (item.activeCircleClass ?? 'border-primary/45 bg-primary-soft/65 text-primary')
              : 'border-border/80 bg-surface text-foreground hover:border-primary/45 hover:bg-surface-subtle',
        )}
      >
        <span className="shrink-0">{item.icon}</span>
        {!isIconOnly && <span>{item.label}</span>}
        {item.badgeCount !== undefined && item.badgeCount > 0 ? (
          isIconOnly ? (
            <span className="pointer-events-none absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground shadow-xs">
              {item.badgeCount > 99 ? '99+' : item.badgeCount}
            </span>
          ) : (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9.5px] font-semibold leading-none text-primary-foreground">
              {item.badgeCount > 99 ? '99+' : item.badgeCount}
            </span>
          )
        ) : isIconOnly && item.active ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-current opacity-85"
          />
        ) : null}
      </button>
    );
  };

  const renderMobileAction = (id: FlashcardRailActionId) => {
    if (id === 'mastery') {
      if (!hasMasteryAction || !onChangeConceptMastery || !conceptMasteryStatus) return null;
      return (
        <RadialMasteryRing
          key="mastery"
          variant="compact"
          value={conceptMasteryStatus}
          onSelect={onChangeConceptMastery}
          isEn={isEn}
          testId="feed-mobile-mastery"
        />
      );
    }
    const item = actionCatalog[id];
    if (!item) return null;
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`feed-mobile-${item.id}`}
        title={item.title}
        aria-label={item.title}
        aria-pressed={item.active}
        onClick={item.onClick}
        className={cn(
          'relative inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-2 text-[11px] transition-colors select-none cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          item.danger
            ? 'text-sem-core hover:bg-sem-core-soft/45'
            : item.active
              ? (item.activeCircleClass ?? 'bg-primary-soft/65 text-primary font-semibold')
              : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
        )}
      >
        <span className="shrink-0">{item.icon}</span>
        <span className="hidden @[440px]:inline truncate">{item.label}</span>
        {item.badgeCount !== undefined && item.badgeCount > 0 ? (
          <span className="inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground">
            {item.badgeCount > 99 ? '99+' : item.badgeCount}
          </span>
        ) : null}
      </button>
    );
  };

  const renderDesktopMoreButton = (
    variant: 'vertical-circle' | 'vertical-rect' | 'vertical-icon-strip' | 'horizontal-rect',
  ) => {
    const isIconOnly =
      variant === 'vertical-icon-strip' ||
      (variant === 'horizontal-rect' && horizontalStyle === 'icon-strip');
    if (
      variant === 'vertical-rect' ||
      variant === 'vertical-icon-strip' ||
      variant === 'horizontal-rect'
    ) {
      return (
        <button
          type="button"
          data-testid="feed-rail-more"
          aria-expanded={false}
          title={isEn ? 'Expand more actions' : '展开更多操作'}
          aria-label={isEn ? 'Expand more actions' : '展开更多操作'}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onMoreOpenChange(true);
          }}
          className={cn(
            'inline-flex shrink-0 items-center border border-border/80 bg-surface text-xs font-medium text-muted-foreground shadow-xs transition-colors hover:border-primary/45 hover:bg-surface-subtle hover:text-foreground select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            variant === 'vertical-icon-strip'
              ? cn('h-9 w-9 justify-center px-0', iconStripRadiusClass)
              : variant === 'vertical-rect'
                ? 'h-8 w-[88px] justify-start gap-1.5 rounded-lg px-2'
                : isIconOnly
                  ? cn('h-8 w-8 justify-center px-0', iconStripRadiusClass)
                  : 'h-8 justify-center gap-1.5 rounded-lg px-2.5 whitespace-nowrap',
          )}
        >
          <MoreHorizontal className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          {!isIconOnly && <span>{isEn ? 'More' : '更多'}</span>}
        </button>
      );
    }
    return (
      <button
        type="button"
        data-testid="feed-rail-more"
        aria-expanded={false}
        title={isEn ? 'Expand more actions' : '展开更多操作'}
        aria-label={isEn ? 'Expand more actions' : '展开更多操作'}
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onMoreOpenChange(true);
        }}
        className="group flex w-12 max-w-12 shrink-0 flex-col items-center gap-0.5 select-none cursor-pointer focus:outline-none"
      >
        <span className="inline-flex h-10 w-10 [@media(max-height:780px)]:h-9 [@media(max-height:780px)]:w-9 items-center justify-center rounded-full border border-border/80 bg-surface text-foreground shadow-xs transition-colors group-hover:border-primary/45 group-hover:bg-surface-subtle group-focus-visible:ring-2 group-focus-visible:ring-ring">
          <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
        </span>
        <span className="w-full truncate text-center text-[10px] leading-tight text-muted-foreground group-hover:text-foreground">
          {isEn ? 'More' : '更多'}
        </span>
      </button>
    );
  };

  const renderDesktopCollapseButton = (
    variant: 'vertical-circle' | 'vertical-rect' | 'vertical-icon-strip' | 'horizontal-rect',
  ) => {
    const isIconOnly =
      variant === 'vertical-icon-strip' ||
      (variant === 'horizontal-rect' && horizontalStyle === 'icon-strip');
    const CollapseIcon =
      !isHorizontalDock && trackSplit.isSplitActive
        ? isLeftDock
          ? ChevronRight
          : ChevronLeft
        : isHorizontalDock && expandMode === 'single'
          ? ChevronLeft
          : ChevronUp;

    if (
      variant === 'vertical-rect' ||
      variant === 'vertical-icon-strip' ||
      variant === 'horizontal-rect'
    ) {
      return (
        <button
          type="button"
          data-testid="feed-rail-more-collapse"
          aria-expanded={true}
          title={isEn ? 'Collapse extra actions' : '收起更多操作'}
          aria-label={isEn ? 'Collapse extra actions' : '收起更多操作'}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onMoreOpenChange(false);
          }}
          className={cn(
            'inline-flex shrink-0 items-center border border-border-strong bg-surface-subtle text-xs font-medium text-muted-foreground shadow-xs transition-colors hover:border-primary/45 hover:text-foreground select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            variant === 'vertical-icon-strip'
              ? cn('h-9 w-9 justify-center px-0', iconStripRadiusClass)
              : variant === 'vertical-rect'
                ? 'h-8 w-[88px] justify-start gap-1.5 rounded-lg px-2'
                : isIconOnly
                  ? cn('h-8 w-8 justify-center px-0', iconStripRadiusClass)
                  : 'h-8 justify-center gap-1 rounded-lg px-2.5 whitespace-nowrap',
          )}
        >
          <CollapseIcon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          {!isIconOnly && <span>{isEn ? 'Fold' : '收起'}</span>}
        </button>
      );
    }

    return (
      <button
        type="button"
        data-testid="feed-rail-more-collapse"
        aria-expanded={true}
        title={isEn ? 'Collapse extra actions' : '收起更多操作'}
        aria-label={isEn ? 'Collapse extra actions' : '收起更多操作'}
        onClick={(e) => {
          e.stopPropagation();
          e.currentTarget.blur();
          onMoreOpenChange(false);
        }}
        className="group flex w-12 max-w-12 shrink-0 flex-col items-center gap-0.5 select-none cursor-pointer focus:outline-none"
      >
        <span className="inline-flex h-10 w-10 [@media(max-height:780px)]:h-9 [@media(max-height:780px)]:w-9 items-center justify-center rounded-full border border-border-strong bg-surface-subtle text-muted-foreground shadow-xs transition-colors group-hover:border-primary/45 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring">
          <CollapseIcon className="h-4 w-4" strokeWidth={1.75} />
        </span>
        <span className="w-full truncate text-center text-[10px] leading-tight text-muted-foreground group-hover:text-foreground">
          {isEn ? 'Fold' : '收起'}
        </span>
      </button>
    );
  };

  const renderDesktopUndoButton = (
    variant: 'vertical-circle' | 'vertical-rect' | 'vertical-icon-strip' | 'horizontal-rect',
  ) => {
    const isIconOnly =
      variant === 'vertical-icon-strip' ||
      (variant === 'horizontal-rect' && horizontalStyle === 'icon-strip');
    const undoTitle =
      visibleUndoSteps > 0
        ? isEn
          ? `Previous card & clear rating (${visibleUndoSteps}/5, ← / K)`
          : `回到上一题并清空评分（余 ${visibleUndoSteps}/5，← / K）`
        : isEn
          ? 'No previous card to restore (max 5 steps)'
          : '暂无可撤回的上一题（最多记忆 5 步）';
    const undoAriaLabel =
      visibleUndoSteps > 0
        ? isEn
          ? `Undo (${visibleUndoSteps}/5)`
          : `撤回 (${visibleUndoSteps}/5)`
        : isEn
          ? 'Undo unavailable'
          : '暂无可撤回步骤';

    if (
      variant === 'vertical-rect' ||
      variant === 'vertical-icon-strip' ||
      variant === 'horizontal-rect'
    ) {
      return (
        <div
          data-testid="feed-flow-pill"
          className={cn(
            'shrink-0 flex items-center justify-center',
            (variant === 'vertical-rect' || variant === 'vertical-icon-strip') && 'w-full pt-1',
          )}
        >
          <button
            type="button"
            data-testid="feed-flow-up-btn"
            disabled={visibleUndoSteps === 0}
            onClick={(e) => {
              e.currentTarget.blur();
              onBacktrackPrev();
            }}
            title={undoTitle}
            aria-label={undoAriaLabel}
            className={cn(
              'relative inline-flex shrink-0 items-center border text-xs font-medium shadow-xs transition-colors select-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              variant === 'vertical-icon-strip'
                ? cn('h-9 w-9 justify-center px-0', iconStripRadiusClass)
                : variant === 'vertical-rect'
                  ? 'h-8 w-[88px] justify-start gap-1.5 rounded-lg px-2'
                  : isIconOnly
                    ? cn('h-8 w-8 justify-center px-0', iconStripRadiusClass)
                    : 'h-8 justify-center gap-1.5 rounded-lg px-2.5 whitespace-nowrap',
              visibleUndoSteps > 0
                ? 'border-border/80 bg-surface text-foreground hover:border-primary/45 hover:bg-surface-subtle hover:text-primary'
                : 'border-border/70 bg-surface text-muted-foreground',
            )}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            {!isIconOnly && <span>{isEn ? 'Undo' : '撤回'}</span>}
            {visibleUndoSteps > 0 && (
              <span
                data-testid="feed-flow-undo-badge"
                className={cn(
                  'inline-flex h-4 min-w-[20px] items-center justify-center rounded-full border border-border bg-surface-subtle px-1 font-mono text-[9px] font-semibold leading-none text-foreground tabular-nums',
                  isIconOnly && 'pointer-events-none absolute -top-1 -right-1.5 shadow-xs',
                )}
              >
                {visibleUndoSteps}/5
              </span>
            )}
          </button>
        </div>
      );
    }

    return (
      <div
        data-testid="feed-flow-pill"
        className="shrink-0 flex w-full flex-col items-center justify-center pt-1"
      >
        <button
          type="button"
          data-testid="feed-flow-up-btn"
          disabled={visibleUndoSteps === 0}
          onClick={(e) => {
            e.currentTarget.blur();
            onBacktrackPrev();
          }}
          title={undoTitle}
          aria-label={undoAriaLabel}
          className="group flex w-12 max-w-12 shrink-0 flex-col items-center gap-0.5 select-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
        >
          <span
            className={cn(
              'relative inline-flex h-10 w-10 [@media(max-height:780px)]:h-9 [@media(max-height:780px)]:w-9 items-center justify-center rounded-full border shadow-xs transition-colors',
              'group-focus-visible:ring-2 group-focus-visible:ring-ring',
              visibleUndoSteps > 0
                ? 'border-border/80 bg-surface text-foreground group-hover:border-primary/45 group-hover:bg-surface-subtle group-hover:text-primary'
                : 'border-border/70 bg-surface text-muted-foreground',
            )}
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
            {visibleUndoSteps > 0 && (
              <span
                data-testid="feed-flow-undo-badge"
                className="pointer-events-none absolute -top-1 -right-1.5 inline-flex h-4 min-w-[20px] items-center justify-center rounded-full border border-border bg-surface-subtle px-1 font-mono text-[9px] font-semibold leading-none text-foreground tabular-nums shadow-xs"
              >
                {visibleUndoSteps}/5
              </span>
            )}
          </span>
          <span className="w-full truncate text-center text-[10px] leading-tight text-muted-foreground transition-colors group-hover:text-foreground">
            {isEn ? 'Undo' : '撤回'}
          </span>
        </button>
      </div>
    );
  };

  // Desktop / Landscape Tablet (@container >= 840px): Vertical Rail (`right` or `left`, 5 hairline-free styles)
  const isVerticalCompactRect = !isHorizontalDock && verticalStyle === 'compact-rect';
  const isVerticalIconStrip = !isHorizontalDock && verticalStyle === 'icon-strip';
  const isVerticalStaggered =
    !isHorizontalDock && trackSplit.isSplitActive && verticalStyle === 'circle-staggered';
  const verticalRailWidthClass = isVerticalIconStrip
    ? 'w-11'
    : isVerticalCompactRect
      ? 'w-[96px]'
      : isVerticalStaggered
        ? 'w-[100px]'
        : trackSplit.isSplitActive
          ? 'w-[104px]'
          : 'w-14';

  const renderVerticalDesktopRail = () => {
    const isSplit = trackSplit.isSplitActive;
    const itemVariant = isVerticalIconStrip
      ? 'vertical-icon-strip'
      : isVerticalCompactRect
        ? 'vertical-rect'
        : 'vertical-circle';
    const renderItem = isVerticalIconStrip
      ? renderVerticalIconStripAction
      : isVerticalCompactRect
        ? renderVerticalRectAction
        : renderVerticalCircleAction;
    const colWidthClass = isVerticalIconStrip
      ? 'w-9'
      : isVerticalCompactRect
        ? 'w-[88px]'
        : 'w-12';
    const colGapClass =
      isVerticalIconStrip || isVerticalCompactRect
        ? 'gap-1.5'
        : 'gap-2 [@media(max-height:780px)]:gap-1.5';

    const primaryColumn = (
      <div className={cn('flex shrink-0 flex-col items-center', colWidthClass, colGapClass)}>
        {trackSplit.primaryIds.map((id) => renderItem(id))}
        {!isSplit && moreIds.length > 0 && !moreOpen && renderDesktopMoreButton(itemVariant)}
        {!isSplit && moreIds.length > 0 && moreOpen && (
          <>
            {pinnedIds.length > 0 && (
              <div
                data-testid="feed-rail-more-divider"
                aria-hidden="true"
                className="my-0.5 h-1 w-1 shrink-0 rounded-full bg-border-strong/75"
              />
            )}
            <div
              data-testid="feed-rail-more-items"
              className={cn('flex shrink-0 flex-col items-center', colWidthClass, colGapClass)}
            >
              {moreIds.map((id) => renderItem(id))}
            </div>
            {renderDesktopCollapseButton(itemVariant)}
          </>
        )}
      </div>
    );

    const secondaryColumn = isSplit ? (
      <div
        data-testid={trackSplit.splitFromPinned ? 'feed-rail-split-secondary' : 'feed-rail-more-items'}
        className={cn(
          'flex shrink-0 flex-col items-center',
          colWidthClass,
          colGapClass,
          isVerticalStaggered && 'mt-[28px]',
        )}
      >
        {trackSplit.secondaryIds.map((id) => renderItem(id))}
        {!trackSplit.splitFromPinned && renderDesktopCollapseButton(itemVariant)}
      </div>
    ) : null;

    return (
      <aside
        data-testid="feed-single-axis-rail"
        data-dock-position={dockPosition}
        data-expand-mode={expandMode}
        data-rail-style={verticalStyle}
        data-rail-icon-shape={railIconShape}
        data-split-active={isSplit ? 'true' : 'false'}
        aria-label={isEn ? 'Flashcard action rail' : '闪卡操作轨'}
        className={cn(
          'hidden @[840px]:flex sticky top-16 self-start max-h-[calc(100dvh-5.5rem)] shrink-0 flex-col items-center justify-between gap-2 py-1',
          verticalRailWidthClass,
        )}
      >
        {/* Hairline-Free Vertical Action Cluster (NO popover box, NO shortcut blocking) */}
        <div className="flex flex-1 min-h-0 w-full items-start justify-center overflow-y-auto overflow-x-hidden py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {isSplit ? (
            <div
              className={cn(
                'flex items-start justify-center',
                isVerticalStaggered ? 'gap-x-1' : 'gap-x-1.5',
                isLeftDock ? 'flex-row-reverse' : 'flex-row',
              )}
            >
              {trackSplit.primaryIds.length > 0 && primaryColumn}
              {secondaryColumn}
            </div>
          ) : (
            primaryColumn
          )}
        </div>

        {/* Hairline-Free Bottom Undo Button */}
        {renderDesktopUndoButton(itemVariant)}
      </aside>
    );
  };

  // Desktop / Landscape Tablet (@container >= 840px): Horizontal Rectangular Toolbar (`top` or `bottom`)
  const renderHorizontalDesktopRail = (surface: 'top-sticky' | 'bottom-dock') => {
    const isSplit = trackSplit.isSplitActive;
    const isIconOnly = horizontalStyle === 'icon-strip';
    const rowGapClass = isIconOnly ? 'gap-1' : 'gap-1.5';

    return (
      <aside
        data-testid="feed-single-axis-rail"
        data-dock-position={dockPosition}
        data-expand-mode={expandMode}
        data-rail-style={horizontalStyle}
        data-rail-icon-shape={railIconShape}
        data-split-active={isSplit ? 'true' : 'false'}
        aria-label={isEn ? 'Flashcard horizontal action rail' : '闪卡横向操作轨'}
        className={cn(
          'mx-auto flex w-full max-w-[var(--sk-flashcard-card-max-width,880px)] items-center justify-center',
          surface === 'top-sticky' ? 'py-0.5' : 'py-0',
        )}
      >
        {isSplit ? (
          <div className="flex w-full min-w-0 flex-col items-center gap-1.5">
            {trackSplit.primaryIds.length > 0 && (
              <div className={cn('flex w-full flex-wrap items-center justify-center', rowGapClass)}>
                {trackSplit.primaryIds.map((id) => renderHorizontalRectAction(id))}
                {renderDesktopUndoButton('horizontal-rect')}
              </div>
            )}
            <div
              data-testid={
                trackSplit.splitFromPinned ? 'feed-rail-split-secondary' : 'feed-rail-more-items'
              }
              className={cn('flex w-full flex-wrap items-center justify-center', rowGapClass)}
            >
              {trackSplit.secondaryIds.map((id) => renderHorizontalRectAction(id))}
              {!trackSplit.splitFromPinned && renderDesktopCollapseButton('horizontal-rect')}
              {trackSplit.primaryIds.length === 0 && renderDesktopUndoButton('horizontal-rect')}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'flex w-full min-w-0 flex-wrap items-center justify-center',
              rowGapClass,
            )}
          >
            {pinnedIds.map((id) => renderHorizontalRectAction(id))}
            {moreIds.length > 0 && !moreOpen && renderDesktopMoreButton('horizontal-rect')}
            {moreIds.length > 0 && moreOpen && (
              <>
                <span
                  data-testid="feed-rail-more-items"
                  className="contents"
                >
                  {moreIds.map((id) => renderHorizontalRectAction(id))}
                </span>
                {renderDesktopCollapseButton('horizontal-rect')}
              </>
            )}
            {renderDesktopUndoButton('horizontal-rect')}
          </div>
        )}
      </aside>
    );
  };

  const topStickyPortalNode =
    dockPosition === 'top' && topRailPortalTarget
      ? createPortal(
          <div
            data-testid="flashcard-desktop-action-rail"
            data-dock-position="top"
            data-rail-style={horizontalStyle}
            className="w-full"
          >
            {renderHorizontalDesktopRail('top-sticky')}
          </div>,
          topRailPortalTarget,
        )
      : null;

  return (
    <div
      data-testid="flashcard-horizontal-stage"
      data-rail-dock={dockPosition}
      data-rail-expand={expandMode}
      data-rail-style={activeRailStyle}
      data-rail-icon-shape={railIconShape}
      className="@container relative flex w-full flex-col gap-2.5 pb-6"
    >
      {/* Portaled Top Sticky Ribbon inside FlashcardSession unified sticky header (zero duplication) */}
      {topStickyPortalNode}

      {/* Standalone fallback Sticky Top Dock ONLY when rendered outside FlashcardSession (topRailPortalTarget omitted) */}
      {dockPosition === 'top' && topRailPortalTarget === undefined && (
        <div
          data-testid="flashcard-desktop-action-rail"
          data-dock-position="top"
          data-rail-style={horizontalStyle}
          data-rail-icon-shape={railIconShape}
          className="hidden @[840px]:block sticky top-[var(--sk-topbar-h,0px)] z-20 w-full border-b border-border/70 bg-background/92 py-1.5 backdrop-blur-md"
        >
          {renderHorizontalDesktopRail('top-sticky')}
        </div>
      )}

      {/* Main Horizontal Immersive Stage: Optional Vertical Rail (`left` / `right`) + Flow Hero Card */}
      <div
        className={cn(
          'mx-auto flex w-full max-w-[var(--sk-flashcard-stage-max-width,1080px)] items-stretch justify-center gap-3.5',
          !isHorizontalDock && isLeftDock && 'flex-row-reverse',
        )}
      >
        {/* Optical Balance Spacer on Wide Viewports when Vertical Rail is Active (keeps Hero Card optically centered) */}
        {!isHorizontalDock && (
          <div
            aria-hidden="true"
            className={cn(
              'hidden shrink-0',
              isVerticalIconStrip
                ? '@[980px]:block w-11'
                : isVerticalCompactRect
                  ? '@[1060px]:block w-[96px]'
                  : isVerticalStaggered
                    ? '@[1080px]:block w-[100px]'
                    : trackSplit.isSplitActive
                      ? '@[1100px]:block w-[104px]'
                      : '@[1000px]:block w-14',
            )}
          />
        )}

        {/* Hero Horizontal Card Container (natural page flow driven by --sk-flashcard-card-max-width) */}
        <div className="relative flex min-w-0 flex-1 max-w-[var(--sk-flashcard-card-max-width,880px)] flex-col">
          <div
            ref={stageRef}
            data-testid="feed-hero-card"
            style={{
              transform: pullOffsetX !== 0 ? `translate3d(${pullOffsetX}px, 0, 0)` : undefined,
              transition:
                pullOffsetX !== 0
                  ? 'none'
                  : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="relative flex min-h-[380px] flex-col rounded-2xl border border-border-strong/80 bg-surface shadow-sm"
          >
            {/* Card Header (Synced with shared 5-tier flashcard-tag-semantics) */}
            <div className="shrink-0 rounded-t-2xl border-b border-border/70 bg-surface-subtle/45 px-4 py-2.5">
              {renderNormalizedCardHeader()}
            </div>

            {extraOverlayNode}

            {/* Spoiler-Guard Confirmation Bar when clicking Notes before flipping */}
            {spoilerConfirmOpen && !flipped && (
              <div
                data-testid="feed-notes-spoiler-guard"
                className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sem-warn/35 bg-sem-warn-soft/45 px-4 py-2 text-xs"
              >
                <span className="text-foreground">
                  {isEn
                    ? 'Opening notes before flipping may reveal the answer.'
                    : '翻面前查看批注可能会提前剧透答案'}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={() => {
                      setSpoilerConfirmOpen(false);
                      onToggleFlip();
                    }}
                  >
                    {isEn ? 'Flip first' : '先翻面'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setSpoilerConfirmOpen(false);
                      onOpenAnnotations();
                    }}
                  >
                    {isEn ? 'Open anyway' : '仍要查看'}
                  </Button>
                </div>
              </div>
            )}

            {/* Shared Bidirectional Front/Back Content Face in Whole-Page Flow Mode */}
            <FlashcardCardFace
              card={card}
              linkedConcept={linkedConcept}
              frontHtml={frontHtml}
              backHtml={backHtml}
              flipped={flipped}
              isEn={isEn}
              resolvedMnemonic={resolvedMnemonic}
              annotations={annotations}
              enableTapToFlip
              scrollMode="flow"
              onToggleFlip={onToggleFlip}
              onOpenAnnotations={onOpenAnnotations}
              bodyScrollRef={bodyScrollRef}
              className="flex-1"
            />

            {/* Compact Bottom Breathing Hint (Horizontal Swipe Live Feedback & Flip/Navigation Reminder) */}
            <div
              data-testid="feed-bottom-runway-hint"
              className="shrink-0 flex items-center justify-center gap-2 rounded-b-2xl border-t border-border/50 bg-surface-subtle/20 px-4 py-1.5 text-[11px] text-muted-foreground select-none"
            >
              {pullOffsetX !== 0 ? (
                <span className="font-medium text-primary tabular-nums">
                  {pullOffsetX < 0
                    ? pullProgress >= 1
                      ? isEn
                        ? `Release for Next (${quickNextLabel})`
                        : `松手切下一题（自动：${quickNextLabel}）`
                      : isEn
                        ? 'Swipe left for next card...'
                        : '继续向左滑动切下一题…'
                    : pullProgress >= 1
                      ? visibleUndoSteps > 0
                        ? isEn
                          ? 'Release for Previous card (clears rating)'
                          : '松手回上一题（自动清空评分）'
                        : isEn
                          ? 'Already at earliest 5-step card'
                          : '已到达最近 5 步记忆起点'
                      : isEn
                        ? 'Swipe right for previous card...'
                        : '继续向右滑动回上一题…'}
                </span>
              ) : (
                <span className="opacity-80 text-center">
                  {flipped
                    ? isEn
                      ? `Tap card or Space/Enter to flip back · 1–4 rate & next · ←/K prev · →/J next (${quickNextLabel})`
                      : `点击卡片空白处或按 Space/Enter 翻回正面 · 1–4 评分自动下一题 · ←/K 上一题 · →/J 下一题（${quickNextLabel}）`
                    : isEn
                      ? `Tap card or Space/Enter to flip · ←/K prev · →/J or swipe next (${quickNextLabel})`
                      : `点击卡片空白处或按 Space/Enter 翻面 · ←/K 或右滑上一题 · →/J 或左滑下一题（${quickNextLabel}）`}
                </span>
              )}
            </div>
          </div>

          {/* 8px Next-Card Peek Edge */}
          {nextCardPreviewTitle && (
            <div
              data-testid="feed-next-card-peek"
              aria-hidden="true"
              className="mx-3 mt-1.5 h-2 rounded-b-xl border border-t-0 border-border/75 bg-surface-subtle/75 shadow-xs"
              title={nextCardPreviewTitle}
            />
          )}

          {/* Unflipped Sticky Bottom Action Dock when dockPosition === 'bottom' (always reachable on long cards) */}
          {!flipped && dockPosition === 'bottom' && (
            <div
              data-testid="feed-bottom-sticky-dock"
              className="sticky bottom-3 z-20 mx-auto mt-3 hidden @[840px]:flex w-full max-w-[var(--sk-flashcard-card-max-width,880px)] flex-col items-center gap-1 rounded-2xl border border-border-strong/80 bg-surface/95 px-3 py-2 shadow-lg backdrop-blur-md sk-safe-bottom animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
            >
              <div
                data-testid="flashcard-desktop-action-rail"
                data-dock-position="bottom"
                data-rail-style={horizontalStyle}
                className="w-full"
              >
                {renderHorizontalDesktopRail('bottom-dock')}
              </div>
            </div>
          )}

          {/* Dedicated Bottom Sticky Floating Dock for 4 Mastery Rating Buttons (co-docks bottom horizontal action strip when flipped) */}
          {flipped && (
            <div
              data-testid="feed-back-split-bar"
              onTouchStart={handleTrayTouchStart}
              onTouchMove={handleTrayTouchMove}
              onTouchEnd={handleTrayTouchEnd}
              className="sticky bottom-3 z-20 mx-auto mt-3 w-full max-w-[var(--sk-flashcard-card-max-width,880px)] rounded-2xl border border-border-strong/80 bg-surface/95 px-3 py-2.5 shadow-lg backdrop-blur-md sk-safe-bottom animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none space-y-2"
            >
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                {ratingPills.map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    data-testid={pill.testId}
                    onClick={(e) => handleRateFromTray(e, pill.key)}
                    className={cn(
                      'inline-flex h-9 min-w-0 items-center justify-center gap-1 rounded-xl border px-1.5 sm:px-2.5 text-[11px] font-medium transition-colors select-none cursor-pointer',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      pill.className,
                    )}
                  >
                    {pill.symbol}
                    <span className="truncate">{pill.label}</span>
                    {pill.dueLabel ? (
                      <span className="hidden @[440px]:inline shrink-0 font-mono text-[10px] opacity-80 tabular-nums">
                        · {pill.dueLabel}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              {dockPosition === 'bottom' && (
                <div
                  data-testid="flashcard-desktop-action-rail"
                  data-dock-position="bottom"
                  data-rail-style={horizontalStyle}
                  className="hidden @[840px]:block pt-0.5"
                >
                  {renderHorizontalDesktopRail('bottom-dock')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Desktop / Landscape Tablet (@container >= 840px): Vertical Rail (`right` or `left`) */}
        {!isHorizontalDock && renderVerticalDesktopRail()}
      </div>

      {/* Narrow / Portrait Tablet & Mobile (@container < 840px): Thumb-Zone Auxiliary Bar BELOW Hero Card & 4-Rating Tray */}
      <div
        data-testid="feed-mobile-bottom-tools"
        role="toolbar"
        aria-label={isEn ? 'Flashcard bottom tools' : '闪卡底部辅助操作栏'}
        className="@[840px]:hidden mx-auto flex w-full max-w-[var(--sk-flashcard-card-max-width,880px)] flex-col gap-1.5 rounded-xl border border-border bg-surface px-2 py-1.5"
      >
        <div className="flex w-full items-center justify-between gap-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
            {pinnedIds.map((id) => renderMobileAction(id))}
            {moreIds.length > 0 && (
              <button
                type="button"
                data-testid="feed-mobile-more"
                aria-expanded={moreOpen}
                title={moreOpen ? (isEn ? 'Collapse more' : '收起更多') : isEn ? 'More actions' : '更多操作'}
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onMoreOpenChange(!moreOpen);
                }}
                className={cn(
                  'inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] transition-colors select-none cursor-pointer',
                  moreOpen
                    ? 'bg-primary-soft/65 text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                )}
              >
                {moreOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                ) : (
                  <MoreHorizontal className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                )}
                <span className="hidden @[440px]:inline">
                  {moreOpen ? (isEn ? 'Fold' : '收起') : isEn ? 'More' : '更多'}
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="feed-mobile-undo-btn"
            disabled={visibleUndoSteps === 0}
            onClick={(e) => {
              e.currentTarget.blur();
              onBacktrackPrev();
            }}
            title={
              visibleUndoSteps > 0
                ? isEn
                  ? `Previous card & undo rating (${visibleUndoSteps}/5)`
                  : `上一题并清空评分（${visibleUndoSteps}/5）`
                : isEn
                  ? 'No previous card (5-step memory)'
                  : '暂无可回退的上一题（最多 5 步）'
            }
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border/80 bg-surface-subtle/45 px-2 text-[10.5px] font-medium text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.85} />
            <span className="tabular-nums whitespace-nowrap">
              {isEn ? `Prev ${visibleUndoSteps}/5` : `撤回 ${visibleUndoSteps}/5`}
            </span>
          </button>
        </div>

        {/* Hairline-Separated In-Flow Secondary Actions Below Primary Mobile Row (0px card overlap, zero shortcut blocking) */}
        {moreOpen && moreIds.length > 0 && (
          <div
            data-testid="feed-mobile-more-row"
            className="flex flex-wrap items-center gap-1 border-t border-border/75 pt-1.5"
          >
            {moreIds.map((id) => renderMobileAction(id))}
          </div>
        )}
      </div>
    </div>
  );
}
