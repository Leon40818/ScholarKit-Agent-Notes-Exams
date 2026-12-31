import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Info,
  Lightbulb,
  MessageSquare,
  MoreHorizontal,
  RotateCcw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { CompiledConceptBlock } from '@schema/index';
import type { ConceptAnnotationRecord, StoredFsrsCard } from '@/engine/db';
import type { GradePreview, ReviewGradeKey } from '@/engine/fsrs';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META } from '@/lib/flags';
import { Button } from '@/components/ui/button';
import { FlashcardCardFace } from './FlashcardCardFace';
import { cn } from '@/lib/utils';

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
  resolvedMnemonic?: string;
  annotations: readonly ConceptAnnotationRecord[];
  undoAvailableCount: number; // capped visual display up to 5 for swipe-back
  showFirstTimeBanner: boolean;
  onDismissFirstTimeBanner: () => void;
  onFlipToBack: () => void;
  onFlipToFront: () => void;
  onRate: (grade: ReviewGradeKey) => void;
  onUndoSwipe: () => void;
  onToggleFlag: () => void;
  onToggleStar: () => void;
  onOpenAnnotations: () => void;
  onEditMnemonic: () => void;
  onOpenOriginCard?: () => void;
  onEditPersonalCard?: () => void;
  onOpenMoreActions: () => void;
  onOpenDeckSettings?: () => void;
  moreMenuNode?: React.ReactNode;
  extraOverlayNode?: React.ReactNode;
  guideOpen: boolean;
  onGuideOpenChange: (open: boolean) => void;
  externalBodyScrollRef?: React.RefObject<HTMLDivElement | null>;
}

interface FeedRailActionDescriptor {
  id: 'flag' | 'star' | 'notes' | 'mnemonic' | 'origin' | 'more';
  testId: string;
  label: string;
  title: string;
  icon: React.ReactNode;
  active?: boolean;
  activeCircleClass?: string;
  badgeCount?: number;
  lowFrequencyFoldable?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

const SWIPE_DEADZONE_PX = 12;
const SWIPE_TRIGGER_PX = 60;
const TRANSITION_GUARD_MS = 220;
const TRAY_TOUCH_MOVE_GUARD_PX = 8;

function isShortViewportNow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(max-height: 780px)').matches;
}

/**
 * Mode B: Streaming-Aligned Single-Axis Vertical Flashcard Flow (v4.8 V48-6)
 * - Uncompressed hero card width (`max-w-[820px]` inside `max-w-[900px]` stage, reclaiming ~96px)
 * - Desktop / Landscape (`@container >= 840px`) single-axis `w-14` (`56px`) right rail with zero outer box:
 *   all circular action buttons and the bottom vertical dual-button flow pill share the exact `w-12` centerline
 * - Short-viewport compact density (`@media (max-height: 780px)`): `h-9 w-9`, `gap-1.5`, folding `口诀` & `原卡`
 *   into `更多 (···)` so only 4 top buttons remain with zero vertical collision
 * - Front face preserves clean empty bottom runway + 8px next-card peek; Back face reveals a dedicated
 *   `shrink-0` 4-rating tray (`重来 / 困难 / 良好 / 简单`) with `> 8px` vertical swipe anti-mis-tap guard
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
  resolvedMnemonic,
  annotations,
  undoAvailableCount,
  showFirstTimeBanner,
  onDismissFirstTimeBanner,
  onFlipToBack,
  onFlipToFront,
  onRate,
  onUndoSwipe,
  onToggleFlag,
  onToggleStar,
  onOpenAnnotations,
  onEditMnemonic,
  onOpenOriginCard,
  onEditPersonalCard,
  onOpenMoreActions,
  moreMenuNode,
  extraOverlayNode,
  guideOpen,
  onGuideOpenChange,
  externalBodyScrollRef,
}: VerticalFeedStageProps) {
  const { colorLegends } = useColorLegends();
  const locale = isEn ? 'en' : 'zh-CN';

  const stageRef = useRef<HTMLDivElement>(null);
  const internalBodyScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = externalBodyScrollRef ?? internalBodyScrollRef;
  const transitionLockUntilRef = useRef<number>(0);

  // > 8px vertical touch-move anti-mis-tap guard for the back-face 4-rating tray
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

  const [pullOffsetY, setPullOffsetY] = useState(0);
  const [spoilerConfirmOpen, setSpoilerConfirmOpen] = useState(false);
  const [isShortViewport, setIsShortViewport] = useState<boolean>(isShortViewportNow);

  const touchStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startedAtTop: boolean;
    startedAtBottom: boolean;
    isScrollable: boolean;
    lockedVertical: boolean;
    aborted: boolean;
  } | null>(null);

  // Track @media (max-height: 780px) so low-frequency rail buttons fold into More cleanly
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-height: 780px)');
    const sync = () => setIsShortViewport(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      mql.removeEventListener?.('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  // Reset spoiler confirm & pull visual when switching cards or flipping
  useEffect(() => {
    setSpoilerConfirmOpen(false);
    setPullOffsetY(0);
  }, [card.id, flipped]);

  // Temporarily disable overscroll-behavior-y on documentElement while Vertical Feed is mounted
  // to prevent mobile pull-to-refresh from wiping the session undo stack
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prev = document.documentElement.style.overscrollBehaviorY;
    document.documentElement.style.overscrollBehaviorY = 'none';
    return () => {
      document.documentElement.style.overscrollBehaviorY = prev;
    };
  }, []);

  // Native non-passive touch listeners for reliable Lift-and-Pull 2-stage guard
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
      const scroller = bodyScrollRef.current;
      const scrollTop = scroller ? scroller.scrollTop : 0;
      const scrollBottom = scroller
        ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        : 0;
      const isScrollable = Boolean(scroller && scroller.scrollHeight > scroller.clientHeight + 4);
      touchStateRef.current = {
        active: true,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startedAtTop: scrollTop <= 2,
        startedAtBottom: scrollBottom <= 2,
        isScrollable,
        lockedVertical: false,
        aborted: false,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const ts = touchStateRef.current;
      if (!ts || !ts.active || ts.aborted || e.touches.length !== 1) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        ts.aborted = true;
        setPullOffsetY(0);
        return;
      }
      const dx = e.touches[0].clientX - ts.startX;
      const dy = e.touches[0].clientY - ts.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (!ts.lockedVertical) {
        if (absDy < SWIPE_DEADZONE_PX && absDx < SWIPE_DEADZONE_PX) return;
        if (absDy <= absDx * 1.25) {
          ts.aborted = true;
          return;
        }
        // Lift-and-Pull 2-stage guard: MUST start at scroll boundary
        const swipingUp = dy < 0;
        const swipingDown = dy > 0;
        if (swipingUp && !ts.startedAtBottom) {
          ts.aborted = true;
          return;
        }
        if (swipingDown && !ts.startedAtTop) {
          ts.aborted = true;
          return;
        }
        ts.lockedVertical = true;
      }

      e.preventDefault();
      const clamped = Math.max(-96, Math.min(96, dy * 0.6));
      setPullOffsetY(clamped);
    };

    const onTouchEnd = (e: TouchEvent) => {
      const ts = touchStateRef.current;
      touchStateRef.current = null;
      if (!ts || !ts.lockedVertical || ts.aborted) {
        setPullOffsetY(0);
        return;
      }
      const endY = e.changedTouches[0]?.clientY ?? ts.startY;
      const dy = endY - ts.startY;
      setPullOffsetY(0);

      if (dy <= -SWIPE_TRIGGER_PX) {
        const now = Date.now();
        if (now < transitionLockUntilRef.current) return;
        transitionLockUntilRef.current = now + TRANSITION_GUARD_MS;
        if (!flipped) onFlipToBack();
        else onRate('good');
      } else if (dy >= SWIPE_TRIGGER_PX) {
        if (flipped) {
          onFlipToFront();
        } else if (undoAvailableCount > 0) {
          onUndoSwipe();
        }
      }
    };

    const onTouchCancel = () => {
      touchStateRef.current = null;
      setPullOffsetY(0);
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
  }, [flipped, undoAvailableCount, onFlipToBack, onFlipToFront, onRate, onUndoSwipe]);

  const goodPreview = gradePreviews.find((g) => g.key === 'good');
  const againPreview = gradePreviews.find((g) => g.key === 'again');
  const hardPreview = gradePreviews.find((g) => g.key === 'hard');
  const easyPreview = gradePreviews.find((g) => g.key === 'easy');
  const visibleUndoSteps = Math.min(5, undoAvailableCount);
  const flagMeta = card.flagColor ? FLAG_META[card.flagColor] : null;

  const flagTooltipText = useMemo(() => {
    if (card.flagColor) {
      return formatStudyColorTooltip(
        'flag',
        card.flagColor,
        colorLegends,
        locale,
        isEn ? 'Click to clear (F / 6–0)' : '点击取消 (F / 6–0)',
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

  const allActionItems: FeedRailActionDescriptor[] = [
    {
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
        onToggleFlag();
      },
    },
    {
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
        onToggleStar();
      },
    },
    {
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
        handleAnnotationsClick();
      },
    },
    {
      id: 'mnemonic',
      testId: 'feed-rail-mnemonic',
      label: isEn ? 'Cue' : '口诀',
      title: isEn ? 'Add or edit mnemonic cue' : '添加或编辑速记口诀',
      icon: <Lightbulb className="h-4 w-4" strokeWidth={1.75} />,
      active: Boolean(resolvedMnemonic),
      activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
      lowFrequencyFoldable: true,
      onClick: (e) => {
        e.stopPropagation();
        onEditMnemonic();
      },
    },
    ...(onOpenOriginCard
      ? [
          {
            id: 'origin' as const,
            testId: 'feed-rail-origin',
            label: isEn ? 'Card' : '原卡',
            title: isEn ? 'Open source knowledge card' : '查看原知识卡',
            icon: <BookOpen className="h-4 w-4" strokeWidth={1.75} />,
            lowFrequencyFoldable: true,
            onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
              e.stopPropagation();
              onOpenOriginCard();
            },
          },
        ]
      : []),
    {
      id: 'more',
      testId: 'feed-rail-more',
      label: isEn ? 'More' : '更多',
      title: isEn ? 'More card actions' : '更多操作（标旗选色 / 标签 / 编辑等）',
      icon: <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />,
      active: Boolean(moreMenuNode),
      activeCircleClass: 'border-primary/45 bg-primary-soft/55 text-primary',
      onClick: (e) => {
        e.stopPropagation();
        onOpenMoreActions();
      },
    },
  ];

  // Under @media (max-height: 780px), fold low-frequency `口诀` & `原卡` into `更多 (···)`
  // so strictly 4 top buttons remain (`标旗 / 收藏 / 批注 / 更多`) with generous vertical clearance.
  const desktopRailItems = isShortViewport
    ? allActionItems.filter((item) => !item.lowFrequencyFoldable)
    : allActionItems;

  const pullProgress = Math.min(1, Math.abs(pullOffsetY) / (SWIPE_TRIGGER_PX * 0.6));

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
    const dy = Math.abs(touch.clientY - trayTouchGuardRef.current.startY);
    if (dy > TRAY_TOUCH_MOVE_GUARD_PX) {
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

  return (
    <div
      data-testid="flashcard-vertical-feed-stage"
      className="@container relative flex w-full flex-col gap-2"
    >
      {/* First-Time Dismissible Onboarding Strip */}
      {showFirstTimeBanner && (
        <div
          data-testid="flashcard-feed-first-banner"
          className="mx-auto flex w-full max-w-[900px] flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary-soft/35 px-3.5 py-2 text-xs text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
            <span>
              {isEn
                ? 'Vertical Flow: Tap front or swipe up (↓ / Space) to flip & rate Good; swipe down (↑) to return or undo. All 4 rating pills appear cleanly at the bottom after flipping.'
                : '刷卡流模式：轻点正面或向上轻滑（↓ / 空格）翻面并标「良好」进入下一张；向下滑（↑）回正面或撤回上一题；翻面后卡片底栏可直接点选完整 4 档评分。'}
            </span>
          </span>
          <button
            type="button"
            onClick={onDismissFirstTimeBanner}
            className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 cursor-pointer"
          >
            {isEn ? 'Got it' : '知道了'}
          </button>
        </div>
      )}

      {/* Narrow / Portrait Tablet & Mobile (@container < 840px): Non-Swapping Compact Top Auxiliary Row */}
      <div
        data-testid="feed-mobile-top-tools"
        role="toolbar"
        aria-label={isEn ? 'Flashcard tools' : '闪卡辅助工具栏'}
        className="@[840px]:hidden flex w-full items-center justify-between gap-1 rounded-xl border border-border bg-surface px-1.5 py-1"
      >
        <div className="flex min-w-0 flex-1 items-center justify-around gap-0.5">
          {allActionItems.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`feed-mobile-${item.id}`}
              title={item.title}
              aria-label={item.title}
              aria-pressed={item.active}
              onClick={item.onClick}
              className={cn(
                'relative inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] transition-colors select-none cursor-pointer',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                item.active
                  ? (item.activeCircleClass ?? 'bg-primary-soft/65 text-primary font-semibold')
                  : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              <span className="shrink-0">{item.icon}</span>
              <span className="hidden @[480px]:inline truncate">{item.label}</span>
              {item.badgeCount !== undefined && item.badgeCount > 0 ? (
                <span className="inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground">
                  {item.badgeCount > 99 ? '99+' : item.badgeCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* Top-Right Compact Back/Undo Micro-Button */}
        <button
          type="button"
          data-testid="feed-mobile-undo-btn"
          disabled={!flipped && visibleUndoSteps === 0}
          onClick={() => {
            if (flipped) onFlipToFront();
            else if (visibleUndoSteps > 0) onUndoSwipe();
          }}
          title={
            flipped
              ? isEn
                ? 'Return to front (↑)'
                : '回到正面（↑）'
              : visibleUndoSteps > 0
                ? isEn
                  ? `Undo previous card (${visibleUndoSteps}/5)`
                  : `撤回上一题（${visibleUndoSteps}/5）`
                : isEn
                  ? 'No previous card to undo'
                  : '暂无可撤回的上一题'
          }
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border/80 bg-surface-subtle/45 px-2 text-[10.5px] font-medium text-foreground transition-colors hover:border-primary/45 hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {flipped ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          ) : (
            <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.85} />
          )}
          <span className="tabular-nums whitespace-nowrap">
            {flipped
              ? isEn
                ? 'Front'
                : '回正面'
              : isEn
                ? `Undo ${visibleUndoSteps}`
                : `撤回 ${visibleUndoSteps}`}
          </span>
        </button>
      </div>

      {/* Main Streaming-Aligned Feed Stage: Hero Card (max-w-[820px]) + Single-Axis 56px Rail */}
      <div className="mx-auto flex w-full max-w-[900px] items-stretch justify-center gap-3.5">
        {/* Hero Card Container (100% width on <840px, up to 820px on desktop) */}
        <div className="relative flex min-w-0 flex-1 max-w-[820px] flex-col">
          <div
            ref={stageRef}
            data-testid="feed-hero-card"
            style={{
              transform: pullOffsetY !== 0 ? `translate3d(0, ${pullOffsetY}px, 0)` : undefined,
              transition:
                pullOffsetY !== 0
                  ? 'none'
                  : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="relative flex h-[min(68dvh,590px)] min-h-[488px] [@media(max-height:780px)]:min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border-strong/80 bg-surface shadow-sm"
          >
            {/* Card Header */}
            <div className="shrink-0 border-b border-border/70 bg-surface-subtle/45 px-4 py-2.5">
              {cardHeaderNode}
            </div>

            {/* Inline More Menu (includes folded 口诀/原卡 on <=780px height & 编辑此个人闪卡 for custom cards) */}
            {moreMenuNode ? (
              <div className="shrink-0">
                {moreMenuNode}
                {(isShortViewport || onEditPersonalCard) && (
                  <div className="hidden">
                    {/* Note: FlashcardSession passes unified actions inside moreMenuNode; fallback bar below if custom moreMenuNode omits folded items */}
                  </div>
                )}
              </div>
            ) : null}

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
                      onFlipToBack();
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

            {/* Shared Front/Back Content Face */}
            <FlashcardCardFace
              card={card}
              linkedConcept={linkedConcept}
              frontHtml={frontHtml}
              backHtml={backHtml}
              flipped={flipped}
              isEn={isEn}
              resolvedMnemonic={resolvedMnemonic}
              annotations={annotations}
              enableTapFrontToFlip
              onFlipToBack={onFlipToBack}
              onOpenAnnotations={onOpenAnnotations}
              bodyScrollRef={bodyScrollRef}
            />

            {/* Back-Face Dedicated 4-Rating Tray (`feed-back-split-bar`, hidden on front face!) */}
            {flipped && (
              <div
                data-testid="feed-back-split-bar"
                onTouchStart={handleTrayTouchStart}
                onTouchMove={handleTrayTouchMove}
                onTouchEnd={handleTrayTouchEnd}
                className="shrink-0 border-t border-border/70 bg-surface-subtle/35 px-3 py-2 sm:px-4 sk-safe-bottom animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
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
              </div>
            )}

            {/* Empty Bottom Runway Breathing Hint (preserved on front face; subtle swipe reminder on back) */}
            <div
              data-testid="feed-bottom-runway-hint"
              className="shrink-0 flex items-center justify-center gap-2 border-t border-border/50 bg-surface-subtle/20 px-4 py-2 text-[11.5px] text-muted-foreground select-none"
            >
              {pullOffsetY !== 0 ? (
                <span className="font-medium text-primary tabular-nums">
                  {pullOffsetY < 0
                    ? pullProgress >= 1
                      ? flipped
                        ? isEn
                          ? 'Release to rate Good & Next'
                          : '松手标为「良好」进入下一张'
                        : isEn
                          ? 'Release to flip card'
                          : '松手翻面查看解析'
                      : isEn
                        ? 'Keep pulling up...'
                        : '继续向上轻拉…'
                    : pullProgress >= 1
                      ? flipped
                        ? isEn
                          ? 'Release to return to front'
                          : '松手返回正面'
                        : isEn
                          ? 'Release to undo previous card'
                          : '松手撤回上一题'
                      : isEn
                        ? 'Pull down to go back...'
                        : '向下拉动回退…'}
                </span>
              ) : (
                <span className="opacity-75 text-center">
                  {flipped
                    ? isEn
                      ? `Tap a rating above, or swipe up / press ↓ / Space for Good (${goodPreview?.nextDueLabel ?? ''})`
                      : `可点选上方 4 档评分，或向上轻滑 / 按 ↓ / 空格标为「良好 · ${goodPreview?.nextDueLabel ?? ''}」`
                    : isEn
                      ? 'Tap card or swipe up (↓ / Space) to flip'
                      : '轻点卡片或向上轻滑（↓ / 空格）翻面'}
                </span>
              )}
            </div>
          </div>

          {/* 8px Next-Card Peek Edge at Bottom of Runway */}
          {nextCardPreviewTitle && (
            <div
              data-testid="feed-next-card-peek"
              aria-hidden="true"
              className="mx-3 mt-1.5 h-2 rounded-b-xl border border-t-0 border-border/75 bg-surface-subtle/75 shadow-xs"
              title={nextCardPreviewTitle}
            />
          )}
        </div>

        {/* Desktop / Landscape Tablet (@container >= 840px): Single-Axis 56px (`w-14`) Rail */}
        <aside
          data-testid="feed-single-axis-rail"
          aria-label={isEn ? 'Flashcard single-axis controls' : '闪卡单轴操作轨'}
          className="hidden @[840px]:flex h-[min(68dvh,590px)] min-h-[488px] [@media(max-height:780px)]:min-h-[420px] w-14 shrink-0 flex-col items-center justify-between py-1"
        >
          {/* Top Interaction Cluster: strictly centered on exact `w-12` axis */}
          <div className="flex w-12 flex-col items-center gap-2 [@media(max-height:780px)]:gap-1.5">
            {desktopRailItems.map((item) => (
              <button
                key={item.id}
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
                    item.active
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
                    item.active
                      ? 'font-semibold text-foreground'
                      : 'text-muted-foreground group-hover:text-foreground',
                  )}
                >
                  {item.label}
                </span>
              </button>
            ))}
          </div>

          {/* Bottom Vertical Dual-Button Flow Pill: strictly aligned on exact same `w-12` centerline */}
          <div
            data-testid="feed-flow-pill"
            className="mt-auto flex w-12 max-w-12 shrink-0 flex-col overflow-hidden rounded-2xl border border-border-strong/80 bg-surface shadow-sm divide-y divide-border/70"
          >
            {/* Upper Button ∧ (`feed-flow-up-btn`): 48px high; Back -> ChevronUp + 回正面; Front -> RotateCcw + 撤回 N/5 */}
            <button
              type="button"
              data-testid="feed-flow-up-btn"
              disabled={!flipped && visibleUndoSteps === 0}
              onClick={() => {
                if (flipped) onFlipToFront();
                else if (visibleUndoSteps > 0) onUndoSwipe();
              }}
              title={
                flipped
                  ? isEn
                    ? 'Return to front (↑)'
                    : '回到正面（↑）'
                  : visibleUndoSteps > 0
                    ? isEn
                      ? `Undo previous card (${visibleUndoSteps}/5, ↑)`
                      : `撤回上一题（余 ${visibleUndoSteps}/5，↑）`
                    : isEn
                      ? 'No previous card to undo'
                      : '暂无可撤回的上一题'
              }
              className="flex h-12 w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-medium text-foreground transition-colors hover:bg-surface-subtle hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {flipped ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
              )}
              <span className="w-full truncate text-center text-[9.5px] leading-none tabular-nums">
                {flipped
                  ? isEn
                    ? 'Front'
                    : '回正面'
                  : isEn
                    ? `${visibleUndoSteps}/5`
                    : `撤回 ${visibleUndoSteps}/5`}
              </span>
            </button>

            {/* Lower Button ∨ (`feed-flow-down-btn`): 52px high; Front -> 翻面; Back -> soft green 良好 + interval */}
            <button
              type="button"
              data-testid="feed-flow-down-btn"
              onClick={() => {
                if (!flipped) onFlipToBack();
                else onRate('good');
              }}
              title={
                flipped
                  ? isEn
                    ? `Good (${goodPreview?.nextDueLabel ?? ''}) & Next (↓ / Space)`
                    : `良好（${goodPreview?.nextDueLabel ?? ''}）并下一题（↓ / 空格）`
                  : isEn
                    ? 'Flip card (↓ / Space)'
                    : '翻面查看解析（↓ / 空格）'
              }
              className={cn(
                'flex h-[52px] w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                flipped
                  ? 'bg-sem-ok-soft/60 text-sem-ok hover:bg-sem-ok-soft/85'
                  : 'bg-primary-soft/30 text-primary hover:bg-primary-soft/55',
              )}
            >
              <span className="w-full truncate text-center leading-none">
                {flipped ? (isEn ? 'Good' : '良好') : isEn ? 'Flip' : '翻面'}
              </span>
              {flipped && goodPreview?.nextDueLabel ? (
                <span className="w-full truncate text-center font-mono text-[9px] leading-none opacity-85 tabular-nums">
                  {goodPreview.nextDueLabel}
                </span>
              ) : null}
              <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            </button>
          </div>
        </aside>
      </div>

      {/* ⓘ Feed Mode Guide Dialog */}
      {guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="flashcard-feed-guide-backdrop"
            data-sk-popover="true"
            data-sk-modal-keys="true"
            className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1.5px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) onGuideOpenChange(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={isEn ? 'Flashcard Modes & Gesture Guide' : '闪卡双模式与操作指引'}
              data-testid="flashcard-feed-guide-dialog"
              className="w-full max-w-lg rounded-2xl border border-border-strong bg-surface shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Info className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  <span>
                    {isEn ? 'Flashcard Modes & Gesture Guide' : '闪卡双模式与手势使用指引'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onGuideOpenChange(false)}
                  aria-label={isEn ? 'Close guide' : '关闭指引'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="p-4 text-xs leading-relaxed text-foreground/90 space-y-3">
                <section className="space-y-1">
                  <h3 className="font-semibold text-foreground">
                    {isEn ? '1. Unified Forward / Back Directions' : '1. 统一方向直觉（零反向）'}
                  </h3>
                  <ul className="list-disc pl-4 space-y-1">
                    <li>
                      <strong>
                        {isEn
                          ? 'Advance (Flip / Good & Next)'
                          : '向前推进（翻面 / 良好并下一张）'}
                      </strong>
                      ：
                      {isEn
                        ? ' Swipe UP (or tap front blank area), click ∨ on the right rail, or press ↓ / Space.'
                        : ' 手指向上轻滑（或正面轻点空白处）、点右侧 ∨、或按 ↓ / 空格。'}
                    </li>
                    <li>
                      <strong>
                        {isEn ? 'Go Back (Back to Front / Undo)' : '向回流转（回正面 / 撤回上一题）'}
                      </strong>
                      ：
                      {isEn
                        ? ' Swipe DOWN, click ∧ on the right rail, or press ↑ (Ctrl+Z undoes anytime).'
                        : ' 手指向下轻滑、点右侧 ∧、或按 ↑（随时按 Ctrl+Z 也可撤回）。'}
                    </li>
                    <li>
                      <strong>
                        {isEn
                          ? '4-Grade Rating Tray (Again / Hard / Good / Easy)'
                          : '翻面后完整 4 档评分托盘'}
                      </strong>
                      ：
                      {isEn
                        ? ' After flipping, tap Again / Hard / Good / Easy in the bottom tray or press keys 1 / 2 / 3 / 4.'
                        : ' 翻面后卡片底栏柔和浮现「重来 / 困难 / 良好 / 简单」4 枚轻胶囊，键盘按 1 / 2 / 3 / 4 同样生效。'}
                    </li>
                  </ul>
                </section>
                <section className="space-y-1">
                  <h3 className="font-semibold text-foreground">
                    {isEn ? '2. Why the Front Runway Is Empty' : '2. 为什么正面底部留空？'}
                  </h3>
                  <p className="text-muted-foreground">
                    {isEn
                      ? 'Keeping the front bottom clear removes button clutter and leaves an unobstructed thumb zone for upward swiping (with an 8px peek of the next card underneath).'
                      : '正面隐藏 4 按钮墙让阅读视野更宽阔清爽，也给单手拇指上滑留出自然起步区，底边微露的 8px 下一卡边缘提示随时上滑切卡。'}
                  </p>
                </section>
                <section className="space-y-1">
                  <h3 className="font-semibold text-foreground">
                    {isEn
                      ? '3. Anti-Accidental Scroll & Swipe Guard'
                      : '3. 长卡与托盘防误触保护'}
                  </h3>
                  <p className="text-muted-foreground">
                    {isEn
                      ? 'Scrolling a long card never accidentally flips or grades it — lift at the boundary and pull once more. Swiping >8px over the bottom tray also blocks accidental rating taps.'
                      : '长卡片滚动到底/顶后松手再拉才切卡；手指在底栏纵向滑动超过 8px 时自动拦截点击，上滑切卡绝不误触评分按钮。'}
                  </p>
                </section>
              </div>
              <div className="flex justify-end border-t border-border bg-surface-subtle/35 px-4 py-2.5">
                <Button size="xs" variant="default" onClick={() => onGuideOpenChange(false)}>
                  {isEn ? 'Start Studying' : '开始刷卡'}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
