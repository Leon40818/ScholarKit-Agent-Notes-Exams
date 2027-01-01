import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import {
  MODAL_DIALOG_SELECTOR,
  PopoverOwnerContext,
  isFilterTriggerTarget,
  isModalDialogTarget,
  usePopoverEscapeStack,
  usePopoverOwnerProvider,
  useStackedAnchoredPopover,
} from '@/lib/popover-stack';
import { cn } from '@/lib/utils';

export interface UnifiedFilterPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placement: 'top-center' | 'anchored';
  /** Required when `placement="anchored"`. */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** Horizontal anchor alignment when `placement="anchored"` (defaults to `'end'` to avoid drawer right overflow). */
  align?: 'start' | 'end';
  filterGroupId?: string;
  ariaLabel: string;
  title?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  /** Defaults to `820` for `top-center` and `272` for `anchored`. */
  maxWidthPx?: number;
  className?: string;
  'data-testid'?: string;
  children: React.ReactNode;
}

export interface FilterSectionProps {
  title: React.ReactNode;
  action?: React.ReactNode;
  /** First section omits the top hairline separator. */
  first?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Contract C10 hairline-separated filter section.
 * Zero rounded gray nested cards — relies solely on subtle top hairline dividers.
 */
export function FilterSection({
  title,
  action,
  first = false,
  className,
  children,
}: FilterSectionProps) {
  const legendText = typeof title === 'string' ? title : undefined;
  return (
    <fieldset
      className={cn(
        'm-0 min-w-0 border-0 p-0',
        !first && 'border-t border-border/65 pt-2.5',
        className,
      )}
    >
      {legendText ? <legend className="sr-only">{legendText}</legend> : null}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground">{title}</span>
        {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
      </div>
      {children}
    </fieldset>
  );
}

interface InternalPopoverProps extends UnifiedFilterPopoverProps {
  layerId: string;
}

function TopCenterFilterPopover({
  open,
  onOpenChange,
  anchorRef,
  filterGroupId,
  ariaLabel,
  title,
  headerActions,
  footer,
  maxWidthPx = 820,
  className,
  'data-testid': testId,
  children,
  layerId,
}: InternalPopoverProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const [isMobileSheet, setIsMobileSheet] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );

  const ownerContext = usePopoverOwnerProvider(layerId, panelRef);

  const closePopover = useCallback(() => {
    onOpenChangeRef.current(false);
  }, []);

  // Track responsive mobile (<640px) bottom sheet vs desktop/tablet (>=640px) top-center layer
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setIsMobileSheet(mql.matches);
    handleChange();
    mql.addEventListener?.('change', handleChange);
    return () => mql.removeEventListener?.('change', handleChange);
  }, []);

  // LIFO Escape stack registration
  usePopoverEscapeStack(open, layerId, closePopover);

  // Capture trigger focus on open & restore cleanly on close
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      previousFocusRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
      wasOpenRef.current = true;
      return;
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && !document.querySelector(MODAL_DIALOG_SELECTOR)) {
        window.requestAnimationFrame(() => {
          if (prev.isConnected) {
            prev.focus({ preventScroll: true });
          }
        });
      }
    }
  }, [open]);

  // Outside-click dismissal (ignores panel, registered nested portals, matching triggers & open modals)
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node | null;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (!targetNode) return;
      if (ownerContext.containsTarget(targetNode)) return;
      if (anchorRef?.current?.contains(targetNode)) return;
      if (isFilterTriggerTarget(targetEl, filterGroupId)) return;
      if (isModalDialogTarget(targetEl)) return;
      closePopover();
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [anchorRef, closePopover, filterGroupId, open, ownerContext]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const hasHeader = Boolean(title || headerActions);

  const panelContent = (
    <PopoverOwnerContext.Provider value={ownerContext}>
      <section
        ref={panelRef}
        data-testid={testId}
        data-placement="top-center"
        data-sk-popover="true"
        data-sk-modal-keys="true"
        data-sk-filter-popover="true"
        data-sk-filter-group={filterGroupId}
        aria-label={ariaLabel}
        style={
          isMobileSheet
            ? undefined
            : { maxWidth: `min(${maxWidthPx}px, calc(100% - 1.5rem))` }
        }
        className={cn(
          'no-print bg-surface text-foreground',
          isMobileSheet
            ? 'flex max-h-[82dvh] w-full flex-col rounded-t-2xl border-t border-border-strong shadow-2xl sk-safe-bottom'
            : 'pointer-events-auto flex w-full max-h-[calc(100dvh-88px)] flex-col rounded-xl border border-border-strong/80 shadow-2xl',
          className,
        )}
      >
        {isMobileSheet ? (
          <div className="flex shrink-0 flex-col items-center pt-2 pb-1">
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-border-strong/80" />
          </div>
        ) : null}

        {hasHeader ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
            {title ? (
              <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
                {title}
              </div>
            ) : (
              <span />
            )}
            {headerActions ? (
              <div className="flex flex-wrap items-center gap-1.5">{headerActions}</div>
            ) : null}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane px-3.5 py-3 space-y-2.5">
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-surface px-3.5 py-2.5 rounded-b-xl">
            {footer}
          </div>
        ) : null}
      </section>
    </PopoverOwnerContext.Provider>
  );

  if (isMobileSheet) {
    return createPortal(
      <div
        data-testid={testId ? `${testId}-backdrop` : undefined}
        className="no-print fixed inset-0 z-[var(--z-filter-popover)] flex flex-col justify-end bg-black/35 backdrop-blur-[1px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            closePopover();
          }
        }}
      >
        {panelContent}
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      data-testid={testId ? `${testId}-layer` : undefined}
      style={{
        top: 'calc(var(--sk-topbar-h, 3rem) + 8px)',
        left: 'var(--sk-left-sidebar-offset, 0px)',
      }}
      className="no-print pointer-events-none fixed sk-drawer-aware-fixed-top z-[var(--z-filter-popover)] flex justify-center px-3 sm:px-4"
    >
      {panelContent}
    </div>,
    document.body,
  );
}

function AnchoredFilterPopover({
  open,
  onOpenChange,
  anchorRef,
  align = 'end',
  filterGroupId,
  ariaLabel,
  title,
  headerActions,
  footer,
  maxWidthPx = 272,
  className,
  'data-testid': testId,
  children,
  layerId,
}: InternalPopoverProps) {
  const fallbackAnchorRef = useRef<HTMLElement | null>(null);
  const resolvedAnchorRef = anchorRef ?? fallbackAnchorRef;
  const panelRef = useRef<HTMLDivElement | null>(null);

  const ownerContext = usePopoverOwnerProvider(layerId, panelRef);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open,
    onOpenChange,
    layerId,
    anchorRef: resolvedAnchorRef,
    panelRef,
    preferredWidth: maxWidthPx,
    minWidth: Math.min(220, maxWidthPx),
    maxHeightCap: 360,
    estimatedHeight: 280,
    align,
    offset: 6,
    margin: 12,
    filterGroupId,
    ownerContext,
  });

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const hasHeader = Boolean(title || headerActions);

  return createPortal(
    <PopoverOwnerContext.Provider value={ownerContext}>
      <div
        ref={popoverRef}
        role="region"
        aria-label={ariaLabel}
        data-testid={testId}
        data-placement="anchored"
        data-sk-popover="true"
        data-sk-modal-keys="true"
        data-sk-filter-popover="true"
        data-sk-filter-group={filterGroupId}
        style={{
          left: position.left,
          top: position.top,
          bottom: position.bottom,
          width: `min(${maxWidthPx}px, calc(100vw - 24px))`,
          maxHeight: position.maxHeight,
        }}
        className={cn(
          'no-print fixed z-[var(--z-filter-popover)] flex flex-col overflow-hidden rounded-xl border border-border-strong/80 bg-surface text-foreground shadow-xl',
          className,
        )}
      >
        {hasHeader ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
            {title ? (
              <div className="min-w-0 truncate text-xs font-semibold text-foreground">
                {title}
              </div>
            ) : (
              <span />
            )}
            {headerActions ? (
              <div className="flex shrink-0 items-center gap-1">{headerActions}</div>
            ) : null}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane px-3 py-2.5 space-y-2.5">
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/70 bg-surface-subtle/40 px-3 py-2">
            {footer}
          </div>
        ) : null}
      </div>
    </PopoverOwnerContext.Provider>,
    document.body,
  );
}

/**
 * Contract C10 unified floating filter popover primitive.
 * - `placement="top-center"`: desktop top-centered drawer-aware Portal, auto mobile bottom sheet (<640px)
 * - `placement="anchored"`: viewport-clamped trigger-anchored Portal (default `align="end"`, 272px max width)
 * - Wraps children in `PopoverOwnerContext` and registers on `popover-stack` LIFO Escape stack so nested
 *   portals like `<SearchableMultiSelect>` never trigger parent self-dismissal.
 */
export function UnifiedFilterPopover(props: UnifiedFilterPopoverProps) {
  const reactId = useId();
  const layerId = props.filterGroupId
    ? `unified-filter:${props.filterGroupId}:${reactId}`
    : `unified-filter:${reactId}`;

  if (props.placement === 'anchored') {
    return <AnchoredFilterPopover {...props} layerId={layerId} />;
  }
  return <TopCenterFilterPopover {...props} layerId={layerId} />;
}
