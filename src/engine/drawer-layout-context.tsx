import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useScrollAnchorPin } from '@/hooks/useScrollAnchorPin';

export type ViewportTier = 'mobile' | 'tablet' | 'desktop';
export type TabletDrawerMode = 'overlay' | 'split';

export const DRAWER_WIDTH_KEY = 'scholarkit:drawer-width:v1';
export const DRAWER_MIN_WIDTH = 360;
export const DRAWER_TABLET_SPLIT_MIN_WIDTH = 300;
export const DRAWER_TABLET_SPLIT_MAX_WIDTH = 400;
export const DESKTOP_MIN_VP = 1280;
export const TABLET_MIN_VP = 768;
export const DRAWER_MAX_WIDTH = 1080;
export const DRAWER_DEFAULT_WIDTH = 480;
export const DRAWER_DESKTOP_MIN_VP = DESKTOP_MIN_VP;

export function getViewportTier(viewportWidth: number): ViewportTier {
  if (!Number.isFinite(viewportWidth) || viewportWidth >= DESKTOP_MIN_VP) return 'desktop';
  if (viewportWidth >= TABLET_MIN_VP) return 'tablet';
  return 'mobile';
}

export function getMaxDrawerWidth(
  viewportWidth: number,
  tabletDrawerMode: TabletDrawerMode = 'overlay',
): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return DRAWER_MAX_WIDTH;
  }
  const tier = getViewportTier(viewportWidth);
  if (tier === 'desktop') {
    return Math.max(
      460,
      Math.min(
        DRAWER_MAX_WIDTH,
        Math.floor(viewportWidth * 0.68),
        viewportWidth - 520,
      ),
    );
  }
  if (tier === 'tablet') {
    if (tabletDrawerMode === 'split') {
      return Math.min(DRAWER_TABLET_SPLIT_MAX_WIDTH, Math.floor(viewportWidth * 0.44));
    }
    return Math.min(540, Math.floor(viewportWidth * 0.85));
  }
  return Math.max(280, Math.floor(viewportWidth));
}

export interface DrawerLayoutMetrics {
  tier: ViewportTier;
  maxWidth: number;
  effectiveWidth: number;
  pushOffsetPx: number;
  mainContentWidthPx: number;
  shouldPushMain: boolean;
}

export function computeDrawerPushOffset(params: {
  drawerOpen: boolean;
  viewportWidth: number;
  requestedWidth: number;
  tabletDrawerMode?: TabletDrawerMode;
}): DrawerLayoutMetrics {
  const { drawerOpen, viewportWidth, requestedWidth } = params;
  const tabletMode: TabletDrawerMode = params.tabletDrawerMode === 'split' ? 'split' : 'overlay';
  const safeVp = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1440;
  const tier = getViewportTier(safeVp);
  const maxWidth = getMaxDrawerWidth(safeVp, tabletMode);
  const minWidth =
    tier === 'tablet' && tabletMode === 'split'
      ? Math.min(DRAWER_TABLET_SPLIT_MIN_WIDTH, maxWidth)
      : tier === 'mobile'
        ? Math.min(280, maxWidth)
        : Math.min(DRAWER_MIN_WIDTH, maxWidth);

  const clampedRequested = Number.isFinite(requestedWidth)
    ? Math.round(requestedWidth)
    : DRAWER_DEFAULT_WIDTH;
  const effectiveWidth = Math.min(maxWidth, Math.max(minWidth, clampedRequested));
  const shouldPushMain =
    drawerOpen && (tier === 'desktop' || (tier === 'tablet' && tabletMode === 'split'));
  const pushOffsetPx = shouldPushMain ? effectiveWidth : 0;
  const mainContentWidthPx = Math.max(0, Math.round(safeVp - pushOffsetPx));

  return {
    tier,
    maxWidth,
    effectiveWidth,
    pushOffsetPx,
    mainContentWidthPx,
    shouldPushMain,
  };
}

export function clampDrawerWidth(
  requested: number,
  maxAllowed: number = DRAWER_MAX_WIDTH,
): number {
  const safeMax = Math.max(
    DRAWER_TABLET_SPLIT_MIN_WIDTH,
    Math.min(DRAWER_MAX_WIDTH, maxAllowed),
  );
  const safeMin = Math.min(DRAWER_MIN_WIDTH, safeMax);
  if (!Number.isFinite(requested)) return Math.min(DRAWER_DEFAULT_WIDTH, safeMax);
  return Math.min(safeMax, Math.max(safeMin, Math.round(requested)));
}

function loadInitialDrawerWidth(): number {
  try {
    const raw = localStorage.getItem(DRAWER_WIDTH_KEY);
    if (!raw) return DRAWER_DEFAULT_WIDTH;
    const parsed = Number(raw);
    return clampDrawerWidth(parsed, DRAWER_MAX_WIDTH);
  } catch {
    return DRAWER_DEFAULT_WIDTH;
  }
}

export interface DrawerLayoutContextValue {
  drawerWidth: number;
  effectiveDrawerWidth: number;
  maxDrawerWidth: number;
  viewportWidth: number;
  viewportTier: ViewportTier;
  shouldPushMainForDrawer: boolean;
  isDrawerResizing: boolean;
  setDrawerWidth: (w: number) => void;
  setDrawerResizing: (resizing: boolean) => void;
}

const DrawerLayoutContext = createContext<DrawerLayoutContextValue | null>(null);

export function DrawerLayoutProvider({
  drawerOpen,
  tabletDrawerMode,
  children,
}: {
  drawerOpen: boolean;
  tabletDrawerMode: TabletDrawerMode;
  children: React.ReactNode;
}) {
  const [drawerWidth, setDrawerWidthState] = useState<number>(() => loadInitialDrawerWidth());
  const [isDrawerResizing, setDrawerResizing] = useState<boolean>(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const layout = useMemo(
    () =>
      computeDrawerPushOffset({
        drawerOpen,
        viewportWidth,
        requestedWidth: drawerWidth,
        tabletDrawerMode,
      }),
    [drawerOpen, viewportWidth, drawerWidth, tabletDrawerMode],
  );

  useScrollAnchorPin({
    layoutOffsetPx: layout.pushOffsetPx,
    drawerOpen,
    shouldPushMain: layout.shouldPushMain,
    viewportTier: layout.tier,
    isResizing: isDrawerResizing,
  });

  const setDrawerWidth = useCallback(
    (w: number) => {
      const clamped = clampDrawerWidth(
        w,
        getMaxDrawerWidth(window.innerWidth, tabletDrawerMode),
      );
      setDrawerWidthState(clamped);
      try {
        localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped));
      } catch {
        // ignore quota errors
      }
    },
    [tabletDrawerMode],
  );

  const value = useMemo<DrawerLayoutContextValue>(
    () => ({
      drawerWidth,
      effectiveDrawerWidth: layout.effectiveWidth,
      maxDrawerWidth: layout.maxWidth,
      viewportWidth,
      viewportTier: layout.tier,
      shouldPushMainForDrawer: layout.shouldPushMain,
      isDrawerResizing,
      setDrawerWidth,
      setDrawerResizing,
    }),
    [
      drawerWidth,
      layout.effectiveWidth,
      layout.maxWidth,
      viewportWidth,
      layout.tier,
      layout.shouldPushMain,
      isDrawerResizing,
      setDrawerWidth,
    ],
  );

  return (
    <DrawerLayoutContext.Provider value={value}>
      {children}
    </DrawerLayoutContext.Provider>
  );
}

export function useDrawerLayout(): DrawerLayoutContextValue {
  const ctx = useContext(DrawerLayoutContext);
  if (!ctx) {
    throw new Error('useDrawerLayout must be used within DrawerLayoutProvider');
  }
  return ctx;
}
