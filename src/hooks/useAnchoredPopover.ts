import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as React from 'react';

export interface AnchoredPopoverPosition {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  listMaxHeight: number;
  placement: 'bottom' | 'top';
}

export interface UseAnchoredPopoverOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional externally owned anchor ref (if omitted, hook returns its own anchorRef). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  preferredWidth?: number;
  minWidth?: number;
  estimatedHeight?: number;
  listChromeHeight?: number;
  align?: 'end' | 'start';
  offset?: number;
  margin?: number;
  restoreFocus?: boolean;
}

export interface UseAnchoredPopoverResult {
  anchorRef: React.RefObject<HTMLDivElement | null>;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  position: AnchoredPopoverPosition;
  reposition: () => boolean;
  popoverProps: {
    'data-sk-popover': 'true';
    style: React.CSSProperties;
  };
}

const MODAL_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

/**
 * Shared viewport-aware portal popover hook:
 * - Viewport edge clamping + automatic top/bottom flip
 * - Outside pointerdown dismissal
 * - Capture-phase Escape dismissal (keeps underlying ContextDrawer open, yields to modal dialogs)
 * - Automatic close when anchor scrolls outside viewport
 * - Focus restoration to triggering control on close
 * - Always stamps `data-sk-popover="true"` so keyboard guards (Flashcards/Exam/AppShell) ignore keys while open
 */
export function useAnchoredPopover({
  open,
  onOpenChange,
  anchorRef: externalAnchorRef,
  preferredWidth = 264,
  minWidth = 212,
  estimatedHeight = 270,
  listChromeHeight = 136,
  align = 'end',
  offset = 6,
  margin = 8,
  restoreFocus = true,
}: UseAnchoredPopoverOptions): UseAnchoredPopoverResult {
  const internalAnchorRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const [position, setPosition] = useState<AnchoredPopoverPosition>({
    left: 12,
    top: 64,
    width: preferredWidth,
    listMaxHeight: 208,
    placement: 'bottom',
  });

  const getAnchorEl = useCallback((): HTMLElement | null => {
    return externalAnchorRef ? externalAnchorRef.current : internalAnchorRef.current;
  }, [externalAnchorRef]);

  const reposition = useCallback((): boolean => {
    const el = getAnchorEl();
    if (!el || typeof window === 'undefined') return false;
    const rect = el.getBoundingClientRect();

    // Auto-close when anchor has scrolled completely out of the viewport
    if (
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth
    ) {
      return false;
    }

    const width = Math.min(
      preferredWidth,
      Math.max(Math.min(minWidth, window.innerWidth - margin * 2), window.innerWidth - margin * 2),
    );
    const idealLeft = align === 'start' ? rect.left : rect.right - width;
    const left = Math.round(
      Math.min(window.innerWidth - width - margin, Math.max(margin, idealLeft)),
    );

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const available = openUp ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.max(96, Math.min(220, Math.floor(available - listChromeHeight)));

    if (openUp) {
      setPosition({
        left,
        bottom: Math.round(window.innerHeight - rect.top + offset),
        width,
        listMaxHeight,
        placement: 'top',
      });
    } else {
      setPosition({
        left,
        top: Math.round(rect.bottom + offset),
        width,
        listMaxHeight,
        placement: 'bottom',
      });
    }
    return true;
  }, [align, estimatedHeight, getAnchorEl, listChromeHeight, margin, minWidth, offset, preferredWidth]);

  // Capture trigger focus on open & restore on close
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) {
        previousFocusRef.current = active;
      } else {
        previousFocusRef.current = null;
      }
      wasOpenRef.current = true;
      return;
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      if (restoreFocus && previousFocusRef.current) {
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (
          prev.isConnected &&
          !document.querySelector(MODAL_DIALOG_SELECTOR)
        ) {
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

  // Position synchronously before first paint when opening to eliminate 1-frame flash
  useLayoutEffect(() => {
    if (!open) return;
    reposition();
  }, [open, reposition]);

  // Outside click, capture-phase Escape, and scroll/resize repositioning
  useEffect(() => {
    if (!open) return;
    reposition();

    const onPointerDown = (e: PointerEvent) => {
      const targetNode = e.target as Node;
      const anchorEl = getAnchorEl();
      if (anchorEl?.contains(targetNode) || popoverRef.current?.contains(targetNode)) {
        return;
      }
      onOpenChange(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector(MODAL_DIALOG_SELECTOR)) return;
      e.preventDefault();
      e.stopPropagation();
      onOpenChange(false);
    };

    const onViewportChange = (e: Event) => {
      if (e.type === 'scroll' && popoverRef.current?.contains(e.target as Node)) {
        return;
      }
      if (!reposition()) {
        onOpenChange(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [getAnchorEl, onOpenChange, open, reposition]);

  const popoverProps: UseAnchoredPopoverResult['popoverProps'] = {
    'data-sk-popover': 'true',
    style: {
      left: position.left,
      top: position.top,
      bottom: position.bottom,
      width: position.width,
    },
  };

  return {
    anchorRef: internalAnchorRef,
    popoverRef,
    position,
    reposition,
    popoverProps,
  };
}
