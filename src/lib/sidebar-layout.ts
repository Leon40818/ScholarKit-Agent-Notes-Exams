import type { TocItem } from '@schema/index';

export const SIDEBAR_WIDTHS_STORAGE_KEY = 'scholarkit:sidebar-widths:v1';
export const TOC_COLLAPSED_STORAGE_KEY = 'scholarkit:toc-collapsed:v1';

export const LEFT_SIDEBAR_MIN = 200;
export const LEFT_SIDEBAR_MAX = 420;
export const LEFT_SIDEBAR_DEFAULT = 256;

export const RIGHT_TOC_MIN = 196;
export const RIGHT_TOC_MAX = 400;
export const RIGHT_TOC_DEFAULT = 240;

export const MAIN_CONTENT_MIN_WIDTH = 520;

export interface SidebarWidthsState {
  leftWidth: number;
  rightTocWidth: number;
}

export interface ClampedSidebarWidths extends SidebarWidthsState {
  maxLeft: number;
  maxRight: number;
}

function clampRange(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  if (max < min) return min;
  return Math.round(Math.min(max, Math.max(min, val)));
}

/**
 * Dynamically clamps left sidebar & right TOC widths so the center reading column
 * always retains at least `MAIN_CONTENT_MIN_WIDTH` (520px), even on narrow desktop
 * viewports or when the side-by-side ContextDrawer is open.
 */
export function clampSidebarWidths(params: {
  leftWidth: number;
  rightTocWidth: number;
  viewportWidth: number;
  leftVisible: boolean;
  rightTocVisible: boolean;
  drawerWidth?: number;
  activeEdge?: 'left' | 'right';
}): ClampedSidebarWidths {
  const {
    viewportWidth,
    leftVisible,
    rightTocVisible,
    activeEdge,
  } = params;
  const safeVp = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1440;
  const safeDrawer =
    params.drawerWidth && Number.isFinite(params.drawerWidth) && params.drawerWidth > 0
      ? Math.round(params.drawerWidth)
      : 0;

  let left = clampRange(
    Number.isFinite(params.leftWidth) ? params.leftWidth : LEFT_SIDEBAR_DEFAULT,
    LEFT_SIDEBAR_MIN,
    LEFT_SIDEBAR_MAX,
  );
  let right = clampRange(
    Number.isFinite(params.rightTocWidth) ? params.rightTocWidth : RIGHT_TOC_DEFAULT,
    RIGHT_TOC_MIN,
    RIGHT_TOC_MAX,
  );

  const budgetForSidebars = Math.max(0, Math.floor(safeVp - safeDrawer - MAIN_CONTENT_MIN_WIDTH));

  const maxLeft = leftVisible
    ? Math.max(
        LEFT_SIDEBAR_MIN,
        Math.min(
          LEFT_SIDEBAR_MAX,
          budgetForSidebars - (rightTocVisible ? RIGHT_TOC_MIN : 0),
        ),
      )
    : LEFT_SIDEBAR_MAX;

  const maxRight = rightTocVisible
    ? Math.max(
        RIGHT_TOC_MIN,
        Math.min(
          RIGHT_TOC_MAX,
          budgetForSidebars - (leftVisible ? LEFT_SIDEBAR_MIN : 0),
        ),
      )
    : RIGHT_TOC_MAX;

  if (leftVisible) {
    left = clampRange(left, LEFT_SIDEBAR_MIN, maxLeft);
  }
  if (rightTocVisible) {
    right = clampRange(right, RIGHT_TOC_MIN, maxRight);
  }

  // Enforce combined budget when both sidebars are visible simultaneously
  if (leftVisible && rightTocVisible) {
    const overflow = left + right - budgetForSidebars;
    if (overflow > 0) {
      if (activeEdge === 'left') {
        // User is actively dragging the left handle: shrink right down to min first, then clamp left
        const rightShrink = Math.min(overflow, Math.max(0, right - RIGHT_TOC_MIN));
        right -= rightShrink;
        const remaining = overflow - rightShrink;
        if (remaining > 0) {
          left = Math.max(LEFT_SIDEBAR_MIN, left - remaining);
        }
      } else if (activeEdge === 'right') {
        // User is actively dragging the right handle: shrink left down to min first, then clamp right
        const leftShrink = Math.min(overflow, Math.max(0, left - LEFT_SIDEBAR_MIN));
        left -= leftShrink;
        const remaining = overflow - leftShrink;
        if (remaining > 0) {
          right = Math.max(RIGHT_TOC_MIN, right - remaining);
        }
      } else {
        // Viewport resize: shrink both proportionally above their minima
        const leftSlack = Math.max(0, left - LEFT_SIDEBAR_MIN);
        const rightSlack = Math.max(0, right - RIGHT_TOC_MIN);
        const totalSlack = leftSlack + rightSlack;
        if (totalSlack > 0) {
          const leftCut = Math.min(leftSlack, Math.round((overflow * leftSlack) / totalSlack));
          left -= leftCut;
          const rightCut = Math.min(rightSlack, overflow - leftCut);
          right -= rightCut;
        }
      }
    }
  }

  return {
    leftWidth: Math.round(left),
    rightTocWidth: Math.round(right),
    maxLeft: Math.round(maxLeft),
    maxRight: Math.round(maxRight),
  };
}

export function loadSidebarWidths(): SidebarWidthsState {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTHS_STORAGE_KEY);
    if (!raw) {
      return { leftWidth: LEFT_SIDEBAR_DEFAULT, rightTocWidth: RIGHT_TOC_DEFAULT };
    }
    const parsed = JSON.parse(raw) as Partial<SidebarWidthsState> | null;
    return {
      leftWidth: clampRange(
        typeof parsed?.leftWidth === 'number' ? parsed.leftWidth : LEFT_SIDEBAR_DEFAULT,
        LEFT_SIDEBAR_MIN,
        LEFT_SIDEBAR_MAX,
      ),
      rightTocWidth: clampRange(
        typeof parsed?.rightTocWidth === 'number' ? parsed.rightTocWidth : RIGHT_TOC_DEFAULT,
        RIGHT_TOC_MIN,
        RIGHT_TOC_MAX,
      ),
    };
  } catch {
    return { leftWidth: LEFT_SIDEBAR_DEFAULT, rightTocWidth: RIGHT_TOC_DEFAULT };
  }
}

export function saveSidebarWidths(state: SidebarWidthsState): void {
  try {
    localStorage.setItem(
      SIDEBAR_WIDTHS_STORAGE_KEY,
      JSON.stringify({
        leftWidth: clampRange(state.leftWidth, LEFT_SIDEBAR_MIN, LEFT_SIDEBAR_MAX),
        rightTocWidth: clampRange(state.rightTocWidth, RIGHT_TOC_MIN, RIGHT_TOC_MAX),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export type TocDisplayEntry =
  | {
      kind: 'orphan';
      item: TocItem;
    }
  | {
      kind: 'section';
      id: string;
      header: TocItem;
      children: TocItem[];
    };

/**
 * Groups flat module TOC items into collapsible `level === 2` sections while preserving
 * any leading items that appear before the first `level === 2` heading.
 */
export function groupModuleTocSections(toc: readonly TocItem[]): TocDisplayEntry[] {
  const entries: TocDisplayEntry[] = [];
  let currentSection: Extract<TocDisplayEntry, { kind: 'section' }> | null = null;

  for (const item of toc) {
    if (item.level <= 2) {
      currentSection = {
        kind: 'section',
        id: item.id,
        header: item,
        children: [],
      };
      entries.push(currentSection);
    } else if (currentSection) {
      currentSection.children.push(item);
    } else {
      entries.push({ kind: 'orphan', item });
    }
  }

  return entries;
}

/**
 * Finds the enclosing collapsible section ID for a given TOC item ID (or null if top-level/orphan).
 */
export function findParentTocSectionId(
  entries: readonly TocDisplayEntry[],
  itemId: string | null,
): string | null {
  if (!itemId) return null;
  for (const entry of entries) {
    if (entry.kind === 'section' && entry.children.some((child) => child.id === itemId)) {
      return entry.id;
    }
  }
  return null;
}

export function loadCollapsedTocSections(moduleKey: string): string[] {
  try {
    const raw = localStorage.getItem(TOC_COLLAPSED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    const list = parsed?.[moduleKey];
    if (!Array.isArray(list)) return [];
    return list.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function saveCollapsedTocSections(moduleKey: string, collapsedIds: readonly string[]): void {
  try {
    const raw = localStorage.getItem(TOC_COLLAPSED_STORAGE_KEY);
    const map: Record<string, string[]> =
      raw && typeof JSON.parse(raw) === 'object' && JSON.parse(raw) !== null
        ? (JSON.parse(raw) as Record<string, string[]>)
        : {};
    if (collapsedIds.length === 0) {
      delete map[moduleKey];
    } else {
      map[moduleKey] = Array.from(new Set(collapsedIds));
    }
    localStorage.setItem(TOC_COLLAPSED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
