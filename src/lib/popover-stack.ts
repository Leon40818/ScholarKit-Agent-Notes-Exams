import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type * as React from 'react';

export const MODAL_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

export const FILTER_TRIGGER_ATTR = 'data-sk-filter-trigger';
export const FILTER_GROUP_ATTR = 'data-sk-filter-group';

export type DescendantNodeGetter = () => Node | null;

export interface PopoverOwnerContextValue {
  ownerId: string;
  /**
   * Register a descendant portal container ref or getter so outside-click checks
   * in parent popovers treat clicks inside nested portals as inside-clicks.
   * Returns a cleanup function.
   */
  registerDescendantRef: (
    refOrGetter: React.RefObject<Node | null> | DescendantNodeGetter,
  ) => () => void;
  /** True when target belongs to this popover panel or any registered descendant portal. */
  containsTarget: (target: Node | null) => boolean;
}

export const PopoverOwnerContext = createContext<PopoverOwnerContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// ---------------------------------------------------------------------------
// Global Single-Point LIFO Escape Stack
// ---------------------------------------------------------------------------

interface PopoverStackEntry {
  id: string;
  onClose: () => void;
  getAnchorEl?: () => HTMLElement | null;
}

const popoverStack: PopoverStackEntry[] = [];
let escapeListenerAttached = false;

function hasBlockingModalDialog(entry: PopoverStackEntry): boolean {
  if (typeof document === 'undefined') return false;
  const openDialogs = document.querySelectorAll(MODAL_DIALOG_SELECTOR);
  if (openDialogs.length === 0) return false;
  const anchorEl = entry.getAnchorEl?.() ?? null;
  if (!anchorEl) return true;
  // Yield whenever any open modal dialog does NOT contain this layer's anchor
  // (e.g. a modal opened over a top-level filter popover). If the popover was
  // opened from inside the topmost modal dialog itself, allow Esc to pop the popover first.
  const topDialog = openDialogs[openDialogs.length - 1];
  return !topDialog.contains(anchorEl);
}

function handleGlobalCaptureEscape(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.key !== 'Escape') return;
  if (popoverStack.length === 0) return;

  const top = popoverStack[popoverStack.length - 1];
  if (!top) return;
  if (hasBlockingModalDialog(top)) return;

  e.preventDefault();
  e.stopPropagation();
  top.onClose();
}

function syncEscapeListener(): void {
  if (typeof window === 'undefined') return;
  if (popoverStack.length > 0 && !escapeListenerAttached) {
    window.addEventListener('keydown', handleGlobalCaptureEscape, true);
    escapeListenerAttached = true;
  } else if (popoverStack.length === 0 && escapeListenerAttached) {
    window.removeEventListener('keydown', handleGlobalCaptureEscape, true);
    escapeListenerAttached = false;
  }
}

/**
 * Push a dismissible popover layer onto the LIFO Escape stack.
 * Re-pushing an existing id moves it to the top of the stack.
 * Returns an idempotent unregister function.
 */
export function pushPopoverLayer(
  id: string,
  onClose: () => void,
  options?: { getAnchorEl?: () => HTMLElement | null },
): () => void {
  const existingIdx = popoverStack.findIndex((item) => item.id === id);
  if (existingIdx !== -1) {
    popoverStack.splice(existingIdx, 1);
  }
  const entry: PopoverStackEntry = {
    id,
    onClose,
    getAnchorEl: options?.getAnchorEl,
  };
  popoverStack.push(entry);
  syncEscapeListener();

  return () => {
    const idx = popoverStack.indexOf(entry);
    if (idx !== -1) {
      popoverStack.splice(idx, 1);
      syncEscapeListener();
    }
  };
}

export function removePopoverLayer(id: string): void {
  const idx = popoverStack.findIndex((item) => item.id === id);
  if (idx !== -1) {
    popoverStack.splice(idx, 1);
    syncEscapeListener();
  }
}

export function getTopPopoverLayerId(): string | null {
  return popoverStack.length > 0 ? popoverStack[popoverStack.length - 1].id : null;
}

export function getPopoverStackSnapshot(): readonly string[] {
  return popoverStack.map((item) => item.id);
}

/** Test/reset helper to clear stack cleanly. */
export function clearPopoverStack(): void {
  popoverStack.length = 0;
  syncEscapeListener();
}

/**
 * Register an open popover on the global LIFO Escape stack.
 * Keeps the latest `onClose` via ref so callback identity changes never churn stack order.
 */
export function usePopoverEscapeStack(
  open: boolean,
  id: string,
  onClose: () => void,
  options?: { getAnchorEl?: () => HTMLElement | null },
): void {
  const onCloseRef = useRef(onClose);
  const getAnchorElRef = useRef(options?.getAnchorEl);

  onCloseRef.current = onClose;
  getAnchorElRef.current = options?.getAnchorEl;

  useEffect(() => {
    if (!open) return;
    return pushPopoverLayer(id, () => onCloseRef.current(), {
      getAnchorEl: () => getAnchorElRef.current?.() ?? null,
    });
  }, [id, open]);
}

// ---------------------------------------------------------------------------
// Parent/Child Popover Owner Context (Nested Portal Outside-Click Immunity)
// ---------------------------------------------------------------------------

function toNodeGetter(
  refOrGetter: React.RefObject<Node | null> | DescendantNodeGetter,
): DescendantNodeGetter {
  return typeof refOrGetter === 'function' ? refOrGetter : () => refOrGetter.current;
}

/**
 * Create a `PopoverOwnerContextValue` for a parent popover container.
 * Automatically cascades registrations upward when nested inside another owner.
 */
export function usePopoverOwnerProvider(
  ownerId: string,
  ownPanelRef: React.RefObject<Node | null>,
): PopoverOwnerContextValue {
  const parentOwner = useContext(PopoverOwnerContext);
  const descendantsRef = useRef<Set<DescendantNodeGetter>>(new Set());

  const registerDescendantRef = useCallback(
    (refOrGetter: React.RefObject<Node | null> | DescendantNodeGetter) => {
      const getter = toNodeGetter(refOrGetter);
      descendantsRef.current.add(getter);
      const unregisterParent = parentOwner?.registerDescendantRef(getter);
      return () => {
        descendantsRef.current.delete(getter);
        unregisterParent?.();
      };
    },
    [parentOwner],
  );

  const containsTarget = useCallback(
    (target: Node | null): boolean => {
      if (!target) return false;
      if (ownPanelRef.current?.contains(target)) return true;
      for (const getNode of descendantsRef.current) {
        if (getNode()?.contains(target)) return true;
      }
      return false;
    },
    [ownPanelRef],
  );

  return useMemo<PopoverOwnerContextValue>(
    () => ({
      ownerId,
      registerDescendantRef,
      containsTarget,
    }),
    [containsTarget, ownerId, registerDescendantRef],
  );
}

export function usePopoverOwner(): PopoverOwnerContextValue | null {
  return useContext(PopoverOwnerContext);
}

/**
 * Register a nested portal container (e.g. SearchableMultiSelect listbox) with its
 * nearest parent `PopoverOwnerContext` while open so clicking inside the nested portal
 * never triggers outside-click dismissal of the parent popover.
 */
export function useRegisterPopoverDescendant(
  active: boolean,
  panelRef: React.RefObject<Node | null>,
): void {
  const parentOwner = useContext(PopoverOwnerContext);

  useIsomorphicLayoutEffect(() => {
    if (!active || !parentOwner) return;
    return parentOwner.registerDescendantRef(panelRef);
  }, [active, panelRef, parentOwner]);
}

// ---------------------------------------------------------------------------
// Outside-Click Target Guards
// ---------------------------------------------------------------------------

export function isModalDialogTarget(target: Element | null): boolean {
  if (!target) return false;
  return Boolean(target.closest(MODAL_DIALOG_SELECTOR));
}

export function isFilterTriggerTarget(
  target: Element | null,
  filterGroupId?: string,
): boolean {
  if (!target) return false;
  if (target.closest('[data-filter-popover-keep="true"]')) return true;

  const triggerEl = target.closest(`[${FILTER_TRIGGER_ATTR}="true"]`);
  if (!triggerEl) return false;

  if (!filterGroupId) return true;
  const triggerGroup = triggerEl.getAttribute(FILTER_GROUP_ATTR);
  return triggerGroup === filterGroupId;
}

// ---------------------------------------------------------------------------
// Stacked Anchored Portal Popover Positioning Hook
// ---------------------------------------------------------------------------

export interface StackedAnchoredPosition {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export interface UseStackedAnchoredPopoverOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  layerId: string;
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Optional externally created ref for the floating panel container. */
  panelRef?: React.RefObject<HTMLDivElement | null>;
  preferredWidth?: number;
  minWidth?: number;
  maxHeightCap?: number;
  estimatedHeight?: number;
  align?: 'start' | 'end';
  offset?: number;
  margin?: number;
  filterGroupId?: string;
  restoreFocus?: boolean;
  /** Optional owner context value so outside-click also respects nested descendants. */
  ownerContext?: PopoverOwnerContextValue;
}

export interface UseStackedAnchoredPopoverResult {
  popoverRef: React.RefObject<HTMLDivElement | null>;
  position: StackedAnchoredPosition;
  reposition: () => boolean;
}

/**
 * Viewport-aware anchored Portal positioning integrated with:
 * - Global LIFO `popover-stack` Escape dismissal
 * - `PopoverOwnerContext` nested descendant portal immunity
 * - Matching `data-sk-filter-trigger` exclusion to prevent double-toggle
 * - Automatic viewport clamping, top/bottom flip, scroll tracking & focus restoration
 */
export function useStackedAnchoredPopover({
  open,
  onOpenChange,
  layerId,
  anchorRef,
  panelRef: externalPanelRef,
  preferredWidth = 272,
  minWidth = 212,
  maxHeightCap = 360,
  estimatedHeight = 280,
  align = 'end',
  offset = 6,
  margin = 12,
  filterGroupId,
  restoreFocus = true,
  ownerContext,
}: UseStackedAnchoredPopoverOptions): UseStackedAnchoredPopoverResult {
  const internalPopoverRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = externalPanelRef ?? internalPopoverRef;
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const [position, setPosition] = useState<StackedAnchoredPosition>({
    left: margin,
    top: 64,
    width: preferredWidth,
    maxHeight: maxHeightCap,
    placement: 'bottom',
  });

  const reposition = useCallback((): boolean => {
    const el = anchorRef.current;
    if (!el || typeof window === 'undefined') return false;
    const rect = el.getBoundingClientRect();

    if (
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth
    ) {
      return false;
    }

    const availableWidth = Math.max(160, window.innerWidth - margin * 2);
    const width = Math.min(preferredWidth, Math.max(Math.min(minWidth, availableWidth), availableWidth));
    const idealLeft = align === 'start' ? rect.left : rect.right - width;
    const left = Math.round(
      Math.min(window.innerWidth - width - margin, Math.max(margin, idealLeft)),
    );

    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - offset - 16);
    const spaceAbove = Math.max(0, rect.top - offset - 16);
    const openUp = spaceBelow < Math.min(estimatedHeight, maxHeightCap) && spaceAbove > spaceBelow;
    const availableHeight = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(maxHeightCap, Math.floor(availableHeight)));

    if (openUp) {
      setPosition({
        left,
        bottom: Math.round(window.innerHeight - rect.top + offset),
        width,
        maxHeight,
        placement: 'top',
      });
    } else {
      setPosition({
        left,
        top: Math.round(rect.bottom + offset),
        width,
        maxHeight,
        placement: 'bottom',
      });
    }
    return true;
  }, [align, anchorRef, estimatedHeight, margin, maxHeightCap, minWidth, offset, preferredWidth]);

  // LIFO Escape stack registration
  usePopoverEscapeStack(
    open,
    layerId,
    () => onOpenChangeRef.current(false),
    { getAnchorEl: () => anchorRef.current },
  );

  // Register with parent PopoverOwnerContext if nested inside another popover
  useRegisterPopoverDescendant(open, popoverRef);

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
      if (restoreFocus && previousFocusRef.current) {
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev.isConnected && !document.querySelector(MODAL_DIALOG_SELECTOR)) {
          const active = document.activeElement;
          const shouldRestore =
            !active ||
            active === document.body ||
            popoverRef.current?.contains(active);
          if (shouldRestore) {
            window.requestAnimationFrame(() => {
              if (prev.isConnected) {
                prev.focus({ preventScroll: true });
              }
            });
          }
        }
      }
    }
  }, [open, restoreFocus]);

  // Synchronously position before first paint
  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    reposition();
  }, [open, reposition]);

  // Outside click & viewport reposition listeners
  useEffect(() => {
    if (!open) return;
    reposition();

    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node | null;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (!targetNode) return;
      if (popoverRef.current?.contains(targetNode)) return;
      if (ownerContext?.containsTarget(targetNode)) return;
      if (anchorRef.current?.contains(targetNode)) return;
      if (isFilterTriggerTarget(targetEl, filterGroupId)) return;
      const modalDialogEl = targetEl?.closest(MODAL_DIALOG_SELECTOR) ?? null;
      if (modalDialogEl && (!anchorRef.current || !modalDialogEl.contains(anchorRef.current))) {
        return;
      }
      onOpenChangeRef.current(false);
    };

    const onViewportChange = (e: Event) => {
      if (e.type === 'scroll' && e.target instanceof Node) {
        if (popoverRef.current?.contains(e.target)) return;
        if (ownerContext?.containsTarget(e.target)) return;
      }
      if (!reposition()) {
        onOpenChangeRef.current(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [anchorRef, filterGroupId, open, ownerContext, reposition]);

  return {
    popoverRef,
    position,
    reposition,
  };
}
