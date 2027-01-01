import { useLayoutEffect, useRef } from 'react';

export interface ScrollAnchorSample {
  element: HTMLElement;
  withinRatio: number;
  readingLineY: number;
  initialScrollTop: number;
}

const ANCHOR_CANDIDATE_SELECTOR = [
  '.sk-prose p',
  '.sk-prose li',
  '.sk-prose blockquote',
  '.sk-prose pre',
  '.sk-prose tr',
  '.sk-prose h2',
  '.sk-prose h3',
  '.sk-prose h4',
  '[data-anchor-heading="true"]',
  '[id^="concept-"] > header',
  '[data-concept-id] > header',
  '[data-block-id]',
  '[id^="concept-"]',
].join(', ');

/**
 * Pure helper to compute exact vertical scroll compensation so the reading anchor
 * stays pinned at `readingLineY` after a synchronous horizontal layout reflow.
 */
export function computeAnchorCompensationDelta(input: {
  rectTop: number;
  rectHeight: number;
  withinRatio: number;
  readingLineY: number;
}): number {
  const safeHeight = Math.max(0, input.rectHeight);
  const clampedRatio = Math.min(1, Math.max(0, input.withinRatio));
  const currentTargetY = input.rectTop + clampedRatio * safeHeight;
  const delta = currentTargetY - input.readingLineY;
  return Number.isFinite(delta) ? delta : 0;
}

function getActiveScrollContainer(): {
  kind: 'element' | 'window';
  element: HTMLElement | null;
  getScrollTop: () => number;
  setScrollTopInstant: (top: number) => void;
  viewportTop: number;
  viewportHeight: number;
} {
  const splitPane = document.querySelector<HTMLElement>(
    '[data-testid="media-split-content-pane"]',
  );
  if (splitPane) {
    const rect = splitPane.getBoundingClientRect();
    return {
      kind: 'element',
      element: splitPane,
      getScrollTop: () => splitPane.scrollTop,
      setScrollTopInstant: (top: number) => {
        splitPane.scrollTop = Math.max(0, top);
      },
      viewportTop: rect.top,
      viewportHeight: Math.max(120, rect.height),
    };
  }
  return {
    kind: 'window',
    element: null,
    getScrollTop: () => window.scrollY || document.documentElement.scrollTop || 0,
    setScrollTopInstant: (top: number) => {
      window.scrollTo({
        top: Math.max(0, top),
        behavior: 'instant' as ScrollBehavior,
      });
    },
    viewportTop: 0,
    viewportHeight: window.innerHeight || 800,
  };
}

function isInsideDrawerOrOverlay(el: HTMLElement): boolean {
  if (
    el.closest(
      '[data-testid="context-drawer"], [role="dialog"], [role="alertdialog"], nav, [data-testid="app-topbar"]',
    )
  ) {
    return true;
  }
  // Exclude ONLY top-level app chrome <header>, NEVER card/module <header> inside <main>
  const enclosingHeader = el.closest('header');
  if (enclosingHeader && !enclosingHeader.closest('main')) {
    return true;
  }
  return false;
}

/**
 * Samples the finest visible content block intersecting (or nearest to) the reading line
 * inside the primary reading pane.
 */
export function captureReadingAnchor(): ScrollAnchorSample | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  const scroller = getActiveScrollContainer();
  const initialScrollTop = scroller.getScrollTop();
  if (initialScrollTop < 16) return null;

  const readingLineY =
    scroller.viewportTop + Math.min(136, Math.max(64, Math.round(scroller.viewportHeight * 0.16)));

  const root: ParentNode =
    scroller.element ??
    document.querySelector<HTMLElement>('main') ??
    document.querySelector<HTMLElement>('.sk-drawer-aware-main') ??
    document.body;

  if (!root) return null;

  const candidates = root.querySelectorAll<HTMLElement>(ANCHOR_CANDIDATE_SELECTOR);
  let bestFineIntersecting: { el: HTMLElement; height: number; rect: DOMRect } | null = null;
  let bestIntersecting: { el: HTMLElement; height: number; rect: DOMRect } | null = null;
  let bestNearest: { el: HTMLElement; dist: number; rect: DOMRect } | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (isInsideDrawerOrOverlay(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.height < 8 || rect.width < 40) continue;
    if (rect.bottom < scroller.viewportTop || rect.top > scroller.viewportTop + scroller.viewportHeight) {
      continue;
    }

    if (rect.top <= readingLineY && rect.bottom >= readingLineY) {
      // Strongly prefer fine-grained blocks (paragraphs / list items / headings / card headers <= 220px)
      // over tall multi-column concept containers whose internal height shifts nonlinearly across @container breakpoints.
      if (rect.height <= 220) {
        if (!bestFineIntersecting || rect.height < bestFineIntersecting.height) {
          bestFineIntersecting = { el, height: rect.height, rect };
        }
      }
      if (!bestIntersecting || rect.height < bestIntersecting.height) {
        bestIntersecting = { el, height: rect.height, rect };
      }
    } else {
      const dist = Math.min(
        Math.abs(rect.top - readingLineY),
        Math.abs(rect.bottom - readingLineY),
      );
      if (!bestNearest || dist < bestNearest.dist) {
        bestNearest = { el, dist, rect };
      }
    }
  }

  const chosen = bestFineIntersecting ?? bestIntersecting ?? bestNearest;
  if (!chosen) return null;

  const withinRatio = Math.min(
    1,
    Math.max(0, (readingLineY - chosen.rect.top) / Math.max(1, chosen.rect.height)),
  );

  return {
    element: chosen.el,
    withinRatio,
    readingLineY,
    initialScrollTop,
  };
}

export interface UseScrollAnchorPinOptions {
  /** Key value representing the layout geometry that causes main-column reflow (e.g. pushOffsetPx). */
  layoutOffsetPx: number;
  /** Whether the right drawer is open. */
  drawerOpen: boolean;
  /** Whether the main column is pushed by the drawer. */
  shouldPushMain: boolean;
  /** Responsive viewport tier attribute synced in the same layout pass. */
  viewportTier: string;
  /** True while user is actively dragging the resize handle — locks the same anchor across frames. */
  isResizing: boolean;
}

/**
 * Applies `--sk-drawer-offset` and drawer DOM attributes inside a single synchronous
 * `useLayoutEffect`, compensating vertical scroll BEFORE browser paint so opening,
 * closing, or dragging the right drawer produces zero reading-position drift (`<= 2px`).
 */
export function useScrollAnchorPin(options: UseScrollAnchorPinOptions): void {
  const { layoutOffsetPx, drawerOpen, shouldPushMain, viewportTier, isResizing } = options;
  const prevOffsetRef = useRef<number | null>(null);
  const pinnedDragAnchorRef = useRef<ScrollAnchorSample | null>(null);
  const preCommitAnchorRef = useRef<ScrollAnchorSample | null>(null);

  // CRITICAL REACT TIMING FIX:
  // Capture the reading anchor during Render — BEFORE React commits sibling/child DOM
  // mutations (e.g. AppShell mounting/unmounting the 240px right TOC `<aside>` when
  // `drawerOpen` toggles). Sampling inside `useLayoutEffect` runs AFTER DOM commit,
  // where an old `--sk-drawer-offset` + newly mounted TOC transiently double-crushes the
  // main column and corrupts anchor measurements on drawer close.
  if (
    typeof document !== 'undefined' &&
    prevOffsetRef.current !== null &&
    prevOffsetRef.current !== layoutOffsetPx
  ) {
    if (isResizing && pinnedDragAnchorRef.current?.element.isConnected) {
      preCommitAnchorRef.current = pinnedDragAnchorRef.current;
    } else {
      const snapped = captureReadingAnchor();
      preCommitAnchorRef.current = snapped;
      if (isResizing && snapped) {
        pinnedDragAnchorRef.current = snapped;
      }
    }
  }

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const prevOffset = prevOffsetRef.current;
    const offsetChanged = prevOffset !== null && prevOffset !== layoutOffsetPx;

    // 1. Consume the pre-commit anchor (or fallback capture if unavailable)
    let anchor: ScrollAnchorSample | null = null;
    if (offsetChanged) {
      if (preCommitAnchorRef.current?.element.isConnected) {
        anchor = preCommitAnchorRef.current;
      } else if (isResizing && pinnedDragAnchorRef.current?.element.isConnected) {
        anchor = pinnedDragAnchorRef.current;
      } else {
        anchor = captureReadingAnchor();
        if (isResizing && anchor) {
          pinnedDragAnchorRef.current = anchor;
        }
      }
      preCommitAnchorRef.current = null;
    } else if (!isResizing) {
      pinnedDragAnchorRef.current = null;
      preCommitAnchorRef.current = null;
    }

    // 2. Mutate layout attributes & CSS variable synchronously before paint
    html.style.setProperty('--sk-drawer-offset', `${layoutOffsetPx}px`);
    html.setAttribute('data-drawer-open', drawerOpen ? 'true' : 'false');
    html.setAttribute('data-viewport-tier', viewportTier);
    html.setAttribute('data-drawer-mode', shouldPushMain ? 'push' : 'overlay');
    html.setAttribute('data-drawer-push', shouldPushMain ? 'true' : 'false');
    prevOffsetRef.current = layoutOffsetPx;

    // 3. Synchronously read final reflowed rect and apply instant scroll compensation before first paint
    if (anchor && anchor.element.isConnected) {
      const scroller = getActiveScrollContainer();
      const newRect = anchor.element.getBoundingClientRect();
      const delta = computeAnchorCompensationDelta({
        rectTop: newRect.top,
        rectHeight: newRect.height,
        withinRatio: anchor.withinRatio,
        readingLineY: anchor.readingLineY,
      });
      if (Math.abs(delta) >= 0.5) {
        scroller.setScrollTopInstant(scroller.getScrollTop() + delta);
      }
    }
  }, [layoutOffsetPx, drawerOpen, shouldPushMain, viewportTier, isResizing]);

  useLayoutEffect(() => {
    if (!isResizing) {
      pinnedDragAnchorRef.current = null;
    }
  }, [isResizing]);

  useLayoutEffect(() => {
    return () => {
      if (typeof document === 'undefined') return;
      const html = document.documentElement;
      html.style.setProperty('--sk-drawer-offset', '0px');
      html.removeAttribute('data-drawer-open');
      html.removeAttribute('data-drawer-resizing');
      html.removeAttribute('data-viewport-tier');
      html.removeAttribute('data-drawer-mode');
      html.removeAttribute('data-drawer-push');
    };
  }, []);
}

/**
 * Keeps the user's current reading anchor vertically pinned (`<= 2px` drift) while
 * dragging or toggling desktop left/right resizable sidebars.
 */
export function useSidebarWidthAnchorPin(
  totalSidebarWidthPx: number,
  isResizing: boolean,
): void {
  const prevWidthRef = useRef<number | null>(null);
  const pinnedDragAnchorRef = useRef<ScrollAnchorSample | null>(null);
  const preCommitAnchorRef = useRef<ScrollAnchorSample | null>(null);

  if (
    typeof document !== 'undefined' &&
    prevWidthRef.current !== null &&
    prevWidthRef.current !== totalSidebarWidthPx
  ) {
    if (isResizing && pinnedDragAnchorRef.current?.element.isConnected) {
      preCommitAnchorRef.current = pinnedDragAnchorRef.current;
    } else {
      const snapped = captureReadingAnchor();
      preCommitAnchorRef.current = snapped;
      if (isResizing && snapped) {
        pinnedDragAnchorRef.current = snapped;
      }
    }
  }

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const prevWidth = prevWidthRef.current;
    const changed = prevWidth !== null && prevWidth !== totalSidebarWidthPx;
    prevWidthRef.current = totalSidebarWidthPx;

    if (!changed) {
      if (!isResizing) {
        pinnedDragAnchorRef.current = null;
        preCommitAnchorRef.current = null;
      }
      return;
    }

    const anchor =
      preCommitAnchorRef.current?.element.isConnected
        ? preCommitAnchorRef.current
        : isResizing && pinnedDragAnchorRef.current?.element.isConnected
          ? pinnedDragAnchorRef.current
          : null;
    preCommitAnchorRef.current = null;

    if (anchor && anchor.element.isConnected) {
      const scroller = getActiveScrollContainer();
      const newRect = anchor.element.getBoundingClientRect();
      const delta = computeAnchorCompensationDelta({
        rectTop: newRect.top,
        rectHeight: newRect.height,
        withinRatio: anchor.withinRatio,
        readingLineY: anchor.readingLineY,
      });
      if (Math.abs(delta) >= 0.5) {
        scroller.setScrollTopInstant(scroller.getScrollTop() + delta);
      }
    }
  }, [totalSidebarWidthPx, isResizing]);

  useLayoutEffect(() => {
    if (!isResizing) {
      pinnedDragAnchorRef.current = null;
    }
  }, [isResizing]);
}
