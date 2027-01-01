import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type * as React from 'react';
import { RotateCcw } from 'lucide-react';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import { useI18n } from '@/lib/i18n';
import {
  MODAL_DIALOG_SELECTOR,
  PopoverOwnerContext,
  usePopoverEscapeStack,
  usePopoverOwnerProvider,
} from '@/lib/popover-stack';
import { cn } from '@/lib/utils';

export interface InlineCollapsibleFilterBarProps {
  /** Controlled open state of the inline collapsible filter body. */
  open: boolean;
  /** Callback fired when the collapsible body expands or collapses. */
  onOpenChange: (open: boolean) => void;
  /** Accessible label for the filter `<section>` container. */
  ariaLabel?: string;
  /**
   * Primary always-visible top-row content (e.g. queue scope pills, compact unit selector,
   * core-importance quick toggle).
   */
  collapsedBar?: React.ReactNode;
  /**
   * Optional trailing control slot on the always-visible top row.
   * When omitted, `<InlineCollapsibleFilterBar>` renders a standard trailing control cluster
   * using `summary`, `<UnifiedFilterTrigger variant="inline-expand" activeCount={hiddenActiveCount} />`,
   * and an optional reset button (`totalActiveCount > 0 && onReset`).
   * Pass a custom `ReactNode` (or `null`) to take full manual control of the trailing cluster.
   */
  collapsedActions?: React.ReactNode;
  /** Optional secondary strip rendered directly below the collapsed bar (e.g. active removable chips). */
  activeChipsBar?: React.ReactNode;
  /** Optional live hit-count summary displayed in the built-in trailing cluster. */
  summary?: React.ReactNode;
  summaryTestId?: string;
  /**
   * Count of active filter rules located inside the hidden/collapsible section.
   * Displayed on the built-in `<UnifiedFilterTrigger variant="inline-expand" />` badge so
   * collapsed-row quick filters are never double-counted.
   */
  hiddenActiveCount?: number;
  /**
   * Total count of active filter rules across both collapsed and expanded zones.
   * Controls built-in "Reset all" visibility when `onReset` is provided.
   */
  totalActiveCount?: number;
  /** Optional callback to clear all active filters. */
  onReset?: () => void;
  resetLabel?: React.ReactNode;
  resetTestId?: string;
  /** Optional custom collapsed label for the built-in `<UnifiedFilterTrigger>`. */
  triggerLabel?: React.ReactNode;
  /** Optional custom expanded label for the built-in `<UnifiedFilterTrigger>`. */
  expandedTriggerLabel?: React.ReactNode;
  triggerShortcutHint?: string;
  triggerTitle?: string;
  triggerAriaLabel?: string;
  triggerSize?: 'xs' | 'sm';
  triggerTestId?: string;
  /** Optional ref to the expand/collapse trigger button for focus restoration after `Escape` close. */
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  /** Optional filter group identifier stamped to `data-sk-filter-group` and Escape stack layer id. */
  filterGroupId?: string;
  /**
   * Optional footer rendered at the bottom of the expanded panel.
   * When omitted (`undefined`), renders a compact footer ONLY when `footerSummary`/`summary`
   * or an active `onReset` action is present (no redundant collapse button — the top-right
   * `<UnifiedFilterTrigger variant="inline-expand" />` is the single collapse entry).
   * Pass `null` to suppress the footer completely.
   */
  footer?: React.ReactNode;
  footerSummary?: React.ReactNode;
  /**
   * Visual surface treatment (Contract C12 / Gestalt Implied Boundary Law):
   * - `'card'` (default): standalone rounded bordered card surface.
   * - `'flat'`: canvas-first borderless implied-boundary band (`bg-transparent rounded-none`,
   *   zero outer horizontal hairlines when collapsed; single subtle internal `border-t border-border/55`
   *   strictly between the primary pill row and expanded multi-row facet body).
   */
  surface?: 'card' | 'flat';
  className?: string;
  collapsedRowClassName?: string;
  bodyClassName?: string;
  'data-testid'?: string;
  collapsedRowTestId?: string;
  panelTestId?: string;
  /** Expanded filter groups (typically `<FilterSection>` blocks). */
  children: React.ReactNode;
}

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Contract C10 Carrier B — Pure prop-driven in-flow dual-state collapsible filter bar
 * for full-page study workbenches (e.g. `FlashcardSession`).
 *
 * Key invariants:
 * - Single clean surface shell: `rounded-xl border border-border bg-surface transition-colors @container`
 *   with zero floating drop shadow and zero nested gray sub-boxes.
 * - Zero layout-thrashing collapse via CSS Grid `grid-template-rows: 0fr -> 1fr` (`duration-200 ease-out`).
 * - Keyboard A11y & focus ring protection: stamps `inert={!open || undefined}` and `aria-hidden={!open}`
 *   when closed, and switches inner `overflow-hidden` to `overflow-visible` once settled open
 *   (immediately under `prefers-reduced-motion: reduce`) so `focus-visible:ring-2` halos and nested
 *   controls are never clipped.
 * - Wraps content in `PopoverOwnerContext` and integrates with `usePopoverEscapeStack` for deterministic
 *   LIFO `Escape` dismissal (nested `<SearchableMultiSelect>` closes first, then the expanded filter bar).
 */
export function InlineCollapsibleFilterBar({
  open,
  onOpenChange,
  ariaLabel,
  collapsedBar,
  collapsedActions,
  activeChipsBar,
  summary,
  summaryTestId,
  hiddenActiveCount = 0,
  totalActiveCount = 0,
  onReset,
  resetLabel,
  resetTestId,
  triggerLabel,
  expandedTriggerLabel,
  triggerShortcutHint,
  triggerTitle,
  triggerAriaLabel,
  triggerSize = 'xs',
  triggerTestId,
  triggerRef: externalTriggerRef,
  filterGroupId,
  footer,
  footerSummary,
  surface = 'card',
  className,
  collapsedRowClassName,
  bodyClassName,
  'data-testid': testId,
  collapsedRowTestId,
  panelTestId,
  children,
}: InlineCollapsibleFilterBarProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const reactId = useId();
  const panelDomId = `inline-filter-panel-${reactId}`;
  const layerId = filterGroupId
    ? `inline-filter:${filterGroupId}:${reactId}`
    : `inline-filter:${reactId}`;

  const rootRef = useRef<HTMLElement | null>(null);
  const internalTriggerRef = useRef<HTMLButtonElement | null>(null);
  const resolvedTriggerRef = externalTriggerRef ?? internalTriggerRef;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const ownerContext = usePopoverOwnerProvider(layerId, rootRef);

  // Track whether the 200ms open transition has finished so inner overflow can safely become visible.
  // Synchronously clamp to false whenever `open` is false so collapse clipping takes effect on frame 0.
  const [settledOpen, setSettledOpen] = useState<boolean>(() => open && prefersReducedMotionNow());

  useEffect(() => {
    if (!open) {
      setSettledOpen(false);
      return;
    }
    if (prefersReducedMotionNow()) {
      setSettledOpen(true);
      return;
    }
    setSettledOpen(false);
    // Fallback timer guarantees overflow-visible even in headless/JSDOM or background tabs where transitionend may not fire
    const timer = window.setTimeout(() => {
      setSettledOpen(true);
    }, 230);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open]);

  const isOverflowVisible = open && settledOpen;

  const handleEscapeClose = useCallback(() => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focusWasInside = Boolean(active && rootRef.current?.contains(active));
    onOpenChangeRef.current(false);

    if (
      focusWasInside &&
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      !document.querySelector(MODAL_DIALOG_SELECTOR)
    ) {
      const targetBtn =
        resolvedTriggerRef.current ??
        rootRef.current?.querySelector<HTMLElement>('[data-sk-filter-trigger="true"]') ??
        null;
      if (targetBtn) {
        window.requestAnimationFrame(() => {
          if (targetBtn.isConnected) {
            targetBtn.focus({ preventScroll: true });
          }
        });
      }
    }
  }, [resolvedTriggerRef]);

  usePopoverEscapeStack(open, layerId, handleEscapeClose, {
    getAnchorEl: () => resolvedTriggerRef.current ?? rootRef.current,
  });

  const handleToggle = useCallback(() => {
    onOpenChangeRef.current(!open);
  }, [open]);

  const resolvedResetText = resetLabel ?? (isEn ? 'Reset all' : '全部重置');
  const hasCustomCollapsedActions = collapsedActions !== undefined;
  const hasCustomFooter = footer !== undefined;
  const resolvedFooterSummary = footerSummary ?? summary ?? null;
  const showDefaultReset = totalActiveCount > 0 && Boolean(onReset);
  const showDefaultFooter = Boolean(resolvedFooterSummary) || showDefaultReset;

  const isFlat = surface === 'flat';

  return (
    <PopoverOwnerContext.Provider value={ownerContext}>
      <section
        ref={rootRef}
        aria-label={ariaLabel ?? (isEn ? 'Filter controls' : '筛选栏')}
        data-testid={testId}
        data-sk-inline-filter="true"
        data-sk-filter-group={filterGroupId}
        data-surface={surface}
        data-state={open ? 'open' : 'closed'}
        data-hidden-active-count={hiddenActiveCount}
        data-total-active-count={totalActiveCount}
        className={cn(
          'no-print text-foreground transition-colors @container',
          isFlat
            ? 'rounded-none bg-transparent'
            : 'rounded-xl border border-border bg-surface',
          className,
        )}
      >
        {/* Always-Visible Collapsed Bar */}
        <div
          data-testid={collapsedRowTestId}
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 text-xs',
            isFlat ? 'px-0.5 py-1.5' : 'px-3 py-2',
            collapsedRowClassName,
          )}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {collapsedBar}
          </div>

          {hasCustomCollapsedActions ? (
            collapsedActions ? (
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {collapsedActions}
              </div>
            ) : null
          ) : (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {summary ? (
                <span
                  data-testid={summaryTestId}
                  className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
                >
                  {summary}
                </span>
              ) : null}

              <UnifiedFilterTrigger
                variant="inline-expand"
                open={open}
                onToggle={handleToggle}
                activeCount={hiddenActiveCount}
                collapsedLabel={triggerLabel}
                expandedLabel={expandedTriggerLabel}
                shortcutHint={triggerShortcutHint}
                title={triggerTitle}
                ariaLabel={triggerAriaLabel}
                ariaControls={panelDomId}
                size={triggerSize}
                filterGroupId={filterGroupId}
                triggerRef={resolvedTriggerRef}
                data-testid={triggerTestId}
              />

              {totalActiveCount > 0 && onReset ? (
                <button
                  type="button"
                  data-testid={resetTestId}
                  onClick={onReset}
                  className={cn(
                    'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground whitespace-nowrap transition-colors cursor-pointer',
                    'hover:bg-surface-subtle hover:text-sem-core',
                    'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                >
                  <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{resolvedResetText}</span>
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* Optional Active Filter Chips Strip */}
        {activeChipsBar ? (
          <div
            className={cn(
              'text-xs',
              isFlat ? 'px-0.5 pt-1 pb-1.5' : 'border-t border-border/60 px-3 py-1.5',
            )}
          >
            {activeChipsBar}
          </div>
        ) : null}

        {/* Smooth CSS Grid 0fr -> 1fr Collapsible Body */}
        <div
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && open && e.propertyName.includes('grid')) {
              setSettledOpen(true);
            }
          }}
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div
            id={panelDomId}
            data-testid={panelTestId}
            inert={!open || undefined}
            aria-hidden={!open}
            className={cn(
              'min-h-0',
              isOverflowVisible ? 'overflow-visible' : 'overflow-hidden',
            )}
          >
            <div
              className={cn(
                'space-y-2.5',
                isFlat
                  ? cn(
                      'mt-2.5 border-t px-0.5 pt-3 pb-2',
                      open ? 'border-border/55' : 'border-transparent',
                    )
                  : 'border-t border-border/70 px-3.5 py-3',
                bodyClassName,
              )}
            >
              {children}
            </div>

            {hasCustomFooter ? (
              footer ? (
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 border-t py-2',
                    isFlat
                      ? cn('px-0.5', open ? 'border-border/55' : 'border-transparent')
                      : 'border-border/70 px-3.5 rounded-b-xl',
                  )}
                >
                  {footer}
                </div>
              ) : null
            ) : showDefaultFooter ? (
              <div
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 border-t py-2',
                  isFlat
                    ? cn('px-0.5', open ? 'border-border/55' : 'border-transparent')
                    : 'border-border/70 px-3.5 rounded-b-xl',
                )}
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                  {resolvedFooterSummary}
                </div>
                {showDefaultReset && onReset ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onReset}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground transition-colors cursor-pointer',
                        'hover:bg-surface-subtle hover:text-sem-core',
                        'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      )}
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{resolvedResetText}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </PopoverOwnerContext.Provider>
  );
}
