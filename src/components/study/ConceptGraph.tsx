import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Flag,
  Map as MapIcon,
  Network,
  X,
} from 'lucide-react';
import type { MasteryStatus } from '@schema/index';
import { useColorLegends, useConceptFilter, useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageSheet } from '@/components/ui/page-sheet';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  GraphInlineFilterPanel,
  type GraphClusterOption,
} from '@/components/study/GraphInlineFilterPanel';
import {
  SemanticBubbleGraph,
  type BubbleColorMetric,
  type BubbleGraphSummary,
  type BubbleRankingSortKey,
  type BubbleSizeMetric,
} from '@/components/study/SemanticBubbleGraph';
import {
  GraphGuideContent,
  GraphLockedNodeBar,
  GraphViewportShell,
  useNonPassiveWheel,
} from '@/components/study/GraphViewportShell';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { computeSubsetLayers } from '@/lib/concept-topology';
import { FLAG_META } from '@/lib/flags';
import { computeGraphHudAvoidance } from '@/lib/graph-hud-avoidance';
import { useI18n, type UiLocale } from '@/lib/i18n';
import {
  MASTERY_LEVELS,
  MASTERY_STATUS_META,
} from '@/lib/mastery';
import { cn } from '@/lib/utils';

interface GraphNode {
  id: string;
  titleEn: string;
  titleZh: string;
  moduleId: string;
  moduleOrder: number;
  moduleTitle: { en: string; zh: string };
  priority: 'core' | 'important' | 'background';
  prereqs: string[];
  layer: number;
  x: number;
  y: number;
  isExternalContext?: boolean;
}

function getMasteryShortLabel(status: MasteryStatus, locale: UiLocale): string {
  switch (status) {
    case 'level_1':
      return locale === 'en' ? 'Unfamiliar' : '生疏';
    case 'level_2':
      return locale === 'en' ? 'Weak' : '较弱';
    case 'level_3':
      return locale === 'en' ? 'Moderate' : '一般';
    case 'level_4':
      return locale === 'en' ? 'Proficient' : '较熟';
    case 'level_5':
      return locale === 'en' ? 'Mastered' : '精通';
    case 'unassessed':
    default:
      return locale === 'en' ? 'Unassessed' : '未评估';
  }
}

function getMasteryCompactBadge(status: MasteryStatus, locale: UiLocale): string {
  const meta = MASTERY_STATUS_META[status];
  if (meta.level === 0) {
    return locale === 'en' ? 'Unassessed' : '未评估';
  }
  return locale === 'en'
    ? `${meta.level}/5 ${getMasteryShortLabel(status, 'en')}`
    : meta.compactBadgeLabel;
}

const STATUS_RING: Record<MasteryStatus, string> = {
  unassessed: MASTERY_STATUS_META.unassessed.ringCssVar,
  level_1: MASTERY_STATUS_META.level_1.ringCssVar,
  level_2: MASTERY_STATUS_META.level_2.ringCssVar,
  level_3: MASTERY_STATUS_META.level_3.ringCssVar,
  level_4: MASTERY_STATUS_META.level_4.ringCssVar,
  level_5: MASTERY_STATUS_META.level_5.ringCssVar,
};

const NODE_W = 224;
const NODE_H = 82;
const COL_GAP = 64;
const ROW_GAP = 22;
const PAD_X = 48;
const PAD_Y = 56;
const MIN_SCALE = 0.22;
const MAX_SCALE = 2.2;

export function ConceptGraph() {
  const {
    activeCourse,
    getConceptStatus,
    getConceptFlag,
    isConceptCollected,
    drawerOpen,
    openConceptDrawer,
    openAiTutor,
    navigate,
  } = useStudy();
  const {
    isConceptFilterActive,
    resetConceptFilter,
    matchesConceptFilter,
  } = useConceptFilter();
  const { colorLegends } = useColorLegends();
  const { locale, t, pickText } = useI18n();

  const canvasRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<SVGSVGElement>(null);

  // Filters & interactive selection
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [bubbleScopeFilter, setBubbleScopeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [isolateNeighborhood, setIsolateNeighborhood] = useState(false);
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>('zoom');
  const [showMinimap, setShowMinimap] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Lifted Semantic Bubble visual encoding state (preserved cleanly across DAG <-> Bubble mode toggles)
  const [bubbleSizeMetric, setBubbleSizeMetric] = useState<BubbleSizeMetric>('importance');
  const [bubbleColorMetric, setBubbleColorMetric] = useState<BubbleColorMetric>('cluster');
  const [bubbleEdgeThreshold, setBubbleEdgeThreshold] = useState<number>(0.28);
  const [bubbleRankingSortBy, setBubbleRankingSortBy] = useState<BubbleRankingSortKey>('importance');
  const [bubbleRankingSortDir, setBubbleRankingSortDir] = useState<'desc' | 'asc'>('desc');
  const [showRankingSidebar, setShowRankingSidebar] = useState<boolean>(true);
  const [bubbleSummary, setBubbleSummary] = useState<BubbleGraphSummary>({
    displayedNodes: Object.keys(activeCourse.concepts).length,
    totalNodes: Object.keys(activeCourse.concepts).length,
    displayedEdges: 0,
    clusters: [],
  });

  useEffect(() => {
    setModuleFilter('all');
    setBubbleScopeFilter('all');
    setLockedId(null);
    setIsolateNeighborhood(false);
  }, [activeCourse.meta.id]);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
  const [bubbleFocusTarget, setBubbleFocusTarget] = useState<{ id: string; seq: number } | null>(null);
  const [graphViewMode, setGraphViewMode] = useState<'dag' | 'cluster'>(() => {
    try {
      const saved = window.localStorage.getItem('scholarkit:graph-view-mode:v1');
      return saved === 'cluster' ? 'cluster' : 'dag';
    } catch {
      return 'dag';
    }
  });
  const handleSelectGraphViewMode = (mode: 'dag' | 'cluster') => {
    setGraphViewMode(mode);
    try {
      window.localStorage.setItem('scholarkit:graph-view-mode:v1', mode);
    } catch {
      // ignore
    }
  };

  // Viewport transform state: world (wx, wy) -> screen (wx * scale + tx, wy * scale + ty)
  const [transform, setTransform] = useState({ tx: 24, ty: 24, scale: 1 });
  const [autoPanActive, setAutoPanActive] = useState(false);
  const autoPanTimerRef = useRef<number | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1024, h: 580 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    moved: boolean;
    startX: number;
    startY: number;
    origTx: number;
    origTy: number;
  }>({ active: false, pointerId: null, moved: false, startX: 0, startY: 0, origTx: 0, origTy: 0 });
  const minimapDraggingRef = useRef(false);

  const moduleMetaMap = useMemo(() => {
    const map = new Map<string, { order: number; title: { en: string; zh: string } }>();
    activeCourse.modules.forEach((m) => {
      map.set(m.meta.id, { order: m.meta.order, title: m.meta.title });
    });
    return map;
  }, [activeCourse.modules]);

  // Build filtered & crossing-reduced layered DAG layout
  const { nodes, edges, worldW, worldH, maxLayer } = useMemo(() => {
    const allEntries = Object.values(activeCourse.concepts);
    const fullMap = new Map(allEntries.map((e) => [e.concept.id, e]));

    // Determine active node set based on moduleFilter & optional neighborhood isolation
    let selectedIds = new Set<string>();
    const externalContextIds = new Set<string>();

    if (moduleFilter === 'all') {
      allEntries.forEach((e) => selectedIds.add(e.concept.id));
    } else {
      for (const e of allEntries) {
        if (e.concept.moduleId === moduleFilter) {
          selectedIds.add(e.concept.id);
        }
      }
      // Pull in 1-hop external prerequisites for cross-week continuity
      for (const id of Array.from(selectedIds)) {
        const rec = fullMap.get(id);
        for (const p of rec?.concept.prereqs ?? []) {
          if (fullMap.has(p) && !selectedIds.has(p)) {
            selectedIds.add(p);
            externalContextIds.add(p);
          }
        }
      }
    }

    // If locked + isolateNeighborhood is active, restrict to upstream + downstream of lockedId
    if (isolateNeighborhood && lockedId && selectedIds.has(lockedId)) {
      const keep = new Set<string>([lockedId]);
      const upQueue = [lockedId];
      while (upQueue.length) {
        const cur = upQueue.shift()!;
        const rec = fullMap.get(cur);
        for (const p of rec?.concept.prereqs ?? []) {
          if (selectedIds.has(p) && !keep.has(p)) {
            keep.add(p);
            upQueue.push(p);
          }
        }
      }
      const downQueue = [lockedId];
      while (downQueue.length) {
        const cur = downQueue.shift()!;
        for (const id of selectedIds) {
          const rec = fullMap.get(id);
          if (rec?.concept.prereqs.includes(cur) && !keep.has(id)) {
            keep.add(id);
            downQueue.push(id);
          }
        }
      }
      selectedIds = keep;
    }

    // Shared canonical longest-path topological layer assignment (matches AI RAG topology layers 1:1)
    const layerMemo = computeSubsetLayers(activeCourse, selectedIds);

    const byLayer = new Map<number, GraphNode[]>();
    for (const id of selectedIds) {
      const rec = fullMap.get(id)!;
      const c = rec.concept;
      const modInfo = moduleMetaMap.get(c.moduleId) ?? { order: 99, title: rec.moduleTitle };
      const layer = layerMemo.get(id) ?? 0;
      const list = byLayer.get(layer) ?? [];
      list.push({
        id: c.id,
        titleEn: c.titleEn,
        titleZh: c.titleZh,
        moduleId: c.moduleId,
        moduleOrder: modInfo.order,
        moduleTitle: modInfo.title,
        priority: c.priority,
        prereqs: c.prereqs.filter((p) => selectedIds.has(p)),
        layer,
        x: 0,
        y: 0,
        isExternalContext: externalContextIds.has(c.id),
      });
      byLayer.set(layer, list);
    }

    const computedMaxLayer = Math.max(0, ...Array.from(byLayer.keys()));

    // Initial order inside layer 0 by moduleOrder + title
    for (let l = 0; l <= computedMaxLayer; l++) {
      const col = byLayer.get(l);
      if (col) {
        col.sort((a, b) => a.moduleOrder - b.moduleOrder || a.titleEn.localeCompare(b.titleEn));
      }
    }

    // 2-pass barycenter crossing reduction (sort each layer by average parent rank)
    for (let pass = 0; pass < 2; pass++) {
      const rankMap = new Map<string, number>();
      for (let l = 0; l <= computedMaxLayer; l++) {
        (byLayer.get(l) ?? []).forEach((n, idx) => rankMap.set(n.id, idx));
      }
      for (let l = 1; l <= computedMaxLayer; l++) {
        const col = byLayer.get(l);
        if (!col || col.length <= 1) continue;
        col.sort((a, b) => {
          const avgA =
            a.prereqs.length > 0
              ? a.prereqs.reduce((s, p) => s + (rankMap.get(p) ?? 0), 0) / a.prereqs.length
              : a.moduleOrder * 10;
          const avgB =
            b.prereqs.length > 0
              ? b.prereqs.reduce((s, p) => s + (rankMap.get(p) ?? 0), 0) / b.prereqs.length
              : b.moduleOrder * 10;
          return avgA - avgB || a.moduleOrder - b.moduleOrder;
        });
        col.forEach((n, idx) => rankMap.set(n.id, idx));
      }
    }

    const colStep = NODE_W + COL_GAP;
    const rowStep = NODE_H + ROW_GAP;
    const maxRows = Math.max(1, ...Array.from(byLayer.values()).map((col) => col.length));
    const totalW = Math.max(720, PAD_X * 2 + (computedMaxLayer + 1) * NODE_W + computedMaxLayer * COL_GAP);
    const totalH = Math.max(400, PAD_Y * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP);

    const placed: GraphNode[] = [];
    for (let l = 0; l <= computedMaxLayer; l++) {
      const col = byLayer.get(l) ?? [];
      const colH = col.length * NODE_H + Math.max(0, col.length - 1) * ROW_GAP;
      const startY = (totalH - colH) / 2 + NODE_H / 2;
      col.forEach((n, idx) => {
        n.x = PAD_X + l * colStep + NODE_W / 2;
        n.y = startY + idx * rowStep;
        placed.push(n);
      });
    }

    const nodeMap = new Map(placed.map((n) => [n.id, n]));
    const builtEdges: Array<{ from: GraphNode; to: GraphNode }> = [];
    for (const n of placed) {
      for (const p of n.prereqs) {
        const src = nodeMap.get(p);
        if (src) builtEdges.push({ from: src, to: n });
      }
    }

    return {
      nodes: placed,
      edges: builtEdges,
      worldW: totalW,
      worldH: totalH,
      maxLayer: computedMaxLayer,
    };
  }, [activeCourse, moduleFilter, isolateNeighborhood, lockedId, moduleMetaMap]);

  // Measure canvas container for accurate fit/centering & minimap viewport box
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen]);

  // Fit entire graph into viewport
  const fitToView = useCallback(() => {
    const el = canvasRef.current;
    const vw = el ? el.clientWidth : viewportSize.w;
    const vh = el ? el.clientHeight : viewportSize.h;
    const fitScale = Math.min((vw - 32) / worldW, (vh - 32) / worldH, 1.08);
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, fitScale));
    const tx = (vw - worldW * scale) / 2;
    const ty = (vh - worldH * scale) / 2;
    setTransform({ tx, ty, scale });
  }, [viewportSize.w, viewportSize.h, worldW, worldH]);

  // Smart readable initial view: if fitting would make text tiny (< 0.72x), start at legible 0.92x anchored at roots!
  const resetToReadable = useCallback(() => {
    const el = canvasRef.current;
    const vw = el ? el.clientWidth : viewportSize.w;
    const vh = el ? el.clientHeight : viewportSize.h;
    const fitScale = Math.min((vw - 32) / worldW, (vh - 32) / worldH, 1);
    if (fitScale >= 0.72) {
      const tx = (vw - worldW * fitScale) / 2;
      const ty = (vh - worldH * fitScale) / 2;
      setTransform({ tx, ty, scale: fitScale });
    } else {
      const scale = 0.92;
      const ty = Math.min(24, (vh - worldH * scale) / 2);
      setTransform({ tx: 24, ty, scale });
    }
  }, [viewportSize.w, viewportSize.h, worldW, worldH]);

  // Re-initialize view when layout dimensions change (e.g. module filter or neighborhood switch)
  useEffect(() => {
    resetToReadable();
  }, [worldW, worldH, moduleFilter, isolateNeighborhood]);

  const cancelAutoPanTransition = useCallback(() => {
    if (autoPanTimerRef.current !== null) {
      window.clearTimeout(autoPanTimerRef.current);
      autoPanTimerRef.current = null;
    }
    setAutoPanActive(false);
  }, []);

  const triggerAutoPanTransition = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    if (autoPanTimerRef.current !== null) {
      window.clearTimeout(autoPanTimerRef.current);
    }
    setAutoPanActive(true);
    autoPanTimerRef.current = window.setTimeout(() => {
      setAutoPanActive(false);
      autoPanTimerRef.current = null;
    }, 180);
  }, []);

  useEffect(() => {
    return () => {
      if (autoPanTimerRef.current !== null) {
        window.clearTimeout(autoPanTimerRef.current);
      }
    };
  }, []);

  // Gentle Safe-Viewport Auto-Pan: nudges locked nodes clear of fixed HUDs without changing zoom scale
  const nudgeNodeIntoClearViewport = useCallback(
    (node: { x: number; y: number }) => {
      const el = canvasRef.current;
      const vw = el ? el.clientWidth : viewportSize.w;
      const vh = el ? el.clientHeight : viewportSize.h;
      const barEl = el?.querySelector('[data-testid="dag-locked-action-bar"]');
      const measuredBarHeight = barEl
        ? Math.ceil(barEl.getBoundingClientRect().height) + 16
        : undefined;
      setTransform((prev) => {
        const nodeScreenX = node.x * prev.scale + prev.tx;
        const nodeScreenY = node.y * prev.scale + prev.ty;
        const nodeBottomExtent = Math.ceil((NODE_H / 2) * prev.scale);
        const { panDeltaX, panDeltaY } = computeGraphHudAvoidance({
          nodeScreenX,
          nodeScreenY,
          viewportWidth: vw,
          viewportHeight: vh,
          showMinimap,
          bottomInspectorHeight: measuredBarHeight,
          nodeBottomExtent,
        });
        if (panDeltaX === 0 && panDeltaY === 0) return prev;
        triggerAutoPanTransition();
        return {
          ...prev,
          tx: prev.tx + panDeltaX,
          ty: prev.ty + panDeltaY,
        };
      });
    },
    [viewportSize.w, viewportSize.h, showMinimap, triggerAutoPanTransition],
  );

  // Re-verify safe-pan clearance after GraphLockedNodeBar mounts with its exact rendered height (idempotent)
  useEffect(() => {
    if (!lockedId || isolateNeighborhood) return;
    const node = nodes.find((n) => n.id === lockedId);
    if (!node) return;
    const raf = window.requestAnimationFrame(() => {
      nudgeNodeIntoClearViewport(node);
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedId, isolateNeighborhood, showMinimap]);

  // Center & zoom smoothly on a specific node
  const focusNode = useCallback(
    (nodeId: string, targetScale = 1.05) => {
      const target = nodes.find((n) => n.id === nodeId);
      const el = canvasRef.current;
      if (!target || !el) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
      const baseTx = vw / 2 - target.x * scale;
      const baseTy = vh / 2 - target.y * scale;
      const { panDeltaX, panDeltaY } = computeGraphHudAvoidance({
        nodeScreenX: target.x * scale + baseTx,
        nodeScreenY: target.y * scale + baseTy,
        viewportWidth: vw,
        viewportHeight: vh,
        showMinimap,
      });
      triggerAutoPanTransition();
      setTransform({
        tx: baseTx + panDeltaX,
        ty: baseTy + panDeltaY,
        scale,
      });
    },
    [nodes, showMinimap, triggerAutoPanTransition],
  );

  // Zoom around a viewport point (defaults to canvas center)
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const py = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    setTransform((prev) => {
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        tx: px - (px - prev.tx) * ratio,
        ty: py - (py - prev.ty) * ratio,
      };
    });
  }, []);

  // Unified non-passive wheel listener (shared with SemanticBubbleGraph via GraphViewportShell)
  const handleNonPassiveWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      cancelAutoPanTransition();
      const shouldZoom = wheelMode === 'zoom' ? !e.shiftKey : e.ctrlKey || e.metaKey;
      if (shouldZoom) {
        const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        zoomAt(zoomFactor, e.clientX, e.clientY);
      } else {
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        setTransform((prev) => ({
          ...prev,
          tx: prev.tx - dx,
          ty: prev.ty - dy,
        }));
      }
    },
    [wheelMode, zoomAt, cancelAutoPanTransition],
  );
  useNonPassiveWheel(canvasRef, handleNonPassiveWheel);

  // Esc clears locked selection first (consuming the event so fullscreen stays active), then exits fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (drawerOpen || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (lockedId) {
        e.preventDefault();
        e.stopPropagation();
        setLockedId(null);
        setIsolateNeighborhood(false);
      } else if (isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lockedId, isFullscreen, drawerOpen]);

  // Auto-exit neighborhood isolation if filters/scope hide the locked center node
  useEffect(() => {
    if (!lockedId) return;
    if (!nodes.some((n) => n.id === lockedId)) {
      setLockedId(null);
      setIsolateNeighborhood(false);
    }
  }, [lockedId, nodes]);

  // Pinch-to-zoom touch support for tablet/mobile
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const handleCanvasTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      pinchStateRef.current = {
        dist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
      };
    }
  };
  const handleCanvasTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2 || !pinchStateRef.current) return;
    const [t0, t1] = [e.touches[0], e.touches[1]];
    const nextDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    if (pinchStateRef.current.dist > 8 && nextDist > 8) {
      const factor = nextDist / pinchStateRef.current.dist;
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      zoomAt(factor, midX, midY);
      pinchStateRef.current = { dist: nextDist, midX, midY };
    }
  };
  const handleCanvasTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  };

  // Search matching nodes
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes.filter(
      (n) =>
        n.titleEn.toLowerCase().includes(q) ||
        n.titleZh.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q),
    );
  }, [nodes, searchQuery]);

  const searchMatchSet = useMemo(() => new Set(searchMatches.map((m) => m.id)), [searchMatches]);

  // Jump to next search match
  const handleJumpSearchMatch = () => {
    if (searchMatches.length === 0) return;
    const idx = searchCursor % searchMatches.length;
    const target = searchMatches[idx];
    setLockedId(target.id);
    focusNode(target.id, 1.05);
    setSearchCursor((idx + 1) % searchMatches.length);
  };

  // Active focus highlight (locked node takes precedence over hover)
  const activeFocusId = lockedId ?? hoveredId;
  const { upstreamSet, downstreamSet } = useMemo(() => {
    const up = new Set<string>();
    const down = new Set<string>();
    if (!activeFocusId) return { upstreamSet: up, downstreamSet: down };

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const upQ = [activeFocusId];
    while (upQ.length) {
      const cur = upQ.shift()!;
      const n = nodeMap.get(cur);
      for (const p of n?.prereqs ?? []) {
        if (!up.has(p)) {
          up.add(p);
          upQ.push(p);
        }
      }
    }

    const downQ = [activeFocusId];
    while (downQ.length) {
      const cur = downQ.shift()!;
      for (const e of edges) {
        if (e.from.id === cur && !down.has(e.to.id)) {
          down.add(e.to.id);
          downQ.push(e.to.id);
        }
      }
    }

    return { upstreamSet: up, downstreamSet: down };
  }, [activeFocusId, nodes, edges]);

  const allCourseConceptIds = useMemo(
    () => Object.keys(activeCourse.concepts),
    [activeCourse.concepts],
  );

  const graphConceptIds = useMemo(
    () => (graphViewMode === 'dag' ? nodes.map((n) => n.id) : allCourseConceptIds),
    [graphViewMode, nodes, allCourseConceptIds],
  );

  const matchedGraphCount = useMemo(
    () =>
      isConceptFilterActive
        ? nodes.filter((n) => matchesConceptFilter(n.id)).length
        : nodes.length,
    [isConceptFilterActive, nodes, matchesConceptFilter],
  );

  const bubbleFilteredConceptIds = useMemo(() => {
    if (!isConceptFilterActive) return null;
    return new Set(allCourseConceptIds.filter((cid) => matchesConceptFilter(cid)));
  }, [isConceptFilterActive, allCourseConceptIds, matchesConceptFilter]);

  const bubbleSearchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return allCourseConceptIds.filter((cid) => {
      if (bubbleFilteredConceptIds && !bubbleFilteredConceptIds.has(cid)) return false;
      const rec = activeCourse.concepts[cid];
      if (!rec) return false;
      return (
        rec.concept.titleEn.toLowerCase().includes(q) ||
        rec.concept.titleZh.toLowerCase().includes(q) ||
        cid.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, allCourseConceptIds, bubbleFilteredConceptIds, activeCourse.concepts]);

  const handleLocateSearchMatch = useCallback(() => {
    if (graphViewMode === 'cluster') {
      if (bubbleSearchMatches.length === 0) return;
      const targetId = bubbleSearchMatches[searchCursor % bubbleSearchMatches.length];
      setBubbleFocusTarget({ id: targetId, seq: Date.now() });
      setSearchCursor((c) => c + 1);
      return;
    }
    handleJumpSearchMatch();
  }, [graphViewMode, bubbleSearchMatches, searchCursor, handleJumpSearchMatch]);

  const handleResetAllGraphFilters = useCallback(() => {
    resetConceptFilter();
    setSearchQuery('');
    setSearchCursor(0);
    setModuleFilter('all');
    setBubbleScopeFilter('all');
  }, [resetConceptFilter]);

  // Pointer drag handlers for canvas panning (pointerId-tracked, >5px threshold, zero leave-rAF races)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-graph-hud="true"]')) return;
    cancelAutoPanTransition();
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origTx: transform.tx,
      origTy: transform.ty,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.hypot(dx, dy) > 5) {
      ds.moved = true;
      setIsDragging(true);
    }
    if (ds.moved) {
      setTransform((prev) => ({
        ...prev,
        tx: ds.origTx + dx,
        ty: ds.origTy + dy,
      }));
    }
  };

  const handleCanvasPointerUp = (e?: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (e && ds.pointerId !== null && ds.pointerId !== e.pointerId) return;
    ds.active = false;
    ds.pointerId = null;
    if (isDragging) {
      setIsDragging(false);
    }
  };

  // Minimap click/drag coordinate sync
  const panFromMinimapEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = minimapRef.current;
    if (!svg) return;
    cancelAutoPanTransition();
    const rect = svg.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const worldX = rx * worldW;
    const worldY = ry * worldH;
    setTransform((prev) => ({
      ...prev,
      tx: viewportSize.w / 2 - worldX * prev.scale,
      ty: viewportSize.h / 2 - worldY * prev.scale,
    }));
  };

  const lockedNode = lockedId ? nodes.find((n) => n.id === lockedId) ?? null : null;

  const handleAskAiExplainDagNode = () => {
    if (!lockedNode) return;
    const pinIds = Array.from(
      new Set([lockedNode.id, ...Array.from(upstreamSet).slice(0, 3), ...Array.from(downstreamSet).slice(0, 3)]),
    );
    const names = pinIds
      .map((cid) => {
        const rec = activeCourse.concepts[cid];
        return rec
          ? pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, rec.concept.titleZh)
          : cid;
      })
      .join(' / ');
    openAiTutor({
      conceptId: lockedNode.id,
      conceptIds: pinIds,
      sourceLabel: locale === 'en' ? `Path: ${lockedNode.titleEn}` : `先修脉络：${lockedNode.titleZh}`,
      promptPreset:
        locale === 'en'
          ? `Explain "${lockedNode.titleEn}" in context of its prerequisite and downstream concepts (${names}): why does it depend on the upstream ideas, and what does it unlock next?`
          : `请以「${lockedNode.titleZh}」为中心，串讲它与上下游先修/延伸知识点（${names}）的逻辑脉络：它依赖了前置知识的哪条核心结论？又为后续考点铺垫了什么？`,
      promptModeId: 'exam_trap',
      autoSubmit: false,
      startNewThread: true,
    });
  };

  // Viewport rect in world coordinates (for minimap)
  const vpWorldX = -transform.tx / transform.scale;
  const vpWorldY = -transform.ty / transform.scale;
  const vpWorldW = viewportSize.w / transform.scale;
  const vpWorldH = viewportSize.h / transform.scale;

  const colStep = NODE_W + COL_GAP;

  const showMasteryLegend = graphViewMode === 'dag' || bubbleColorMetric === 'mastery';
  const bubbleClusters: readonly GraphClusterOption[] = bubbleSummary.clusters;

  return (
    <PageSheet
      padding={isFullscreen ? 'none' : 'compact'}
      data-testid="knowledge-graph-host"
      className={cn(
        isFullscreen
          ? 'fixed inset-y-0 left-0 right-0 z-40 flex max-w-none flex-col rounded-none border-0 bg-background p-4 sm:p-5 space-y-3 shadow-none sk-drawer-aware-fixed-top'
          : 'mb-8 space-y-4',
      )}
    >
      {/* Compact Single-Row Header: Accurate Mode Counts + Dual-View Switcher + Context-Matched Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-primary text-xs font-medium tabular-nums">
            <Network className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>
              {graphViewMode === 'dag'
                ? locale === 'en'
                  ? `${t('nav.graph')} · ${nodes.length} concepts · ${edges.length} prerequisite chains`
                  : `学习先后路径 · ${nodes.length} 知识点 · ${edges.length} 条先修链`
                : locale === 'en'
                  ? `${t('nav.graph')} · ${bubbleSummary.displayedNodes} bubbles · ${bubbleSummary.displayedEdges} links · ${bubbleSummary.clusters.length} topic groups`
                  : `语义关联气泡网 · ${bubbleSummary.displayedNodes} 气泡 · ${bubbleSummary.displayedEdges} 关联 · ${bubbleSummary.clusters.length} 主题组`}
            </span>
          </div>
          {!isFullscreen && (
            <h1 className="mt-0.5 text-lg sm:text-xl font-semibold tracking-tight truncate">
              {pickText(activeCourse.meta.title)}
            </h1>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Dual-View Switcher: Prerequisite Path <-> Semantic Bubble Network */}
          <SegmentedControl<'dag' | 'cluster'>
            role="tablist"
            size="xs"
            data-testid="graph-view-switcher"
            ariaLabel={locale === 'en' ? 'Knowledge graph view mode' : '知识图谱视图模式'}
            value={graphViewMode}
            onChange={handleSelectGraphViewMode}
            items={[
              {
                id: 'dag',
                label: locale === 'en' ? 'Learning Path' : '学习先后路径',
                'data-testid': 'graph-mode-dag',
              },
              {
                id: 'cluster',
                label: locale === 'en' ? 'Semantic Bubble Network' : '语义关联气泡网',
                'data-testid': 'graph-mode-cluster',
              },
            ]}
          />

          {showMasteryLegend && (
            <div
              data-testid="graph-mastery-legend"
              className="hidden md:flex flex-wrap items-center gap-1"
            >
              {MASTERY_LEVELS.map((lv) => (
                <Badge key={lv.status} variant={lv.badgeVariant}>
                  {locale === 'en'
                    ? `${lv.level}/5`
                    : `${lv.level}分·${lv.label}`}
                </Badge>
              ))}
              <Badge variant="neutral">{getMasteryShortLabel('unassessed', locale)}</Badge>
            </div>
          )}
        </div>
      </div>

      {/* Unified C10 Carrier B In-Flow Collapsible Filter Bar (Single Search, Single Scope, Single Reset) */}
      <GraphInlineFilterPanel
        mode={graphViewMode}
        conceptIds={graphConceptIds}
        displayedCount={
          graphViewMode === 'dag' ? matchedGraphCount : bubbleSummary.displayedNodes
        }
        totalCount={
          graphViewMode === 'dag' ? nodes.length : bubbleSummary.totalNodes
        }
        searchQuery={searchQuery}
        onSearchQueryChange={(q) => {
          setSearchQuery(q);
          setSearchCursor(0);
        }}
        searchMatchCount={
          graphViewMode === 'dag' ? searchMatches.length : bubbleSearchMatches.length
        }
        onLocateNext={handleLocateSearchMatch}
        dagModuleFilter={moduleFilter}
        onDagModuleFilterChange={(next) => {
          setModuleFilter(next);
          setLockedId(null);
          setIsolateNeighborhood(false);
        }}
        bubbleScopeFilter={bubbleScopeFilter}
        onBubbleScopeFilterChange={setBubbleScopeFilter}
        bubbleClusters={bubbleClusters}
        onResetAll={handleResetAllGraphFilters}
      />

      {graphViewMode === 'cluster' ? (
        <SemanticBubbleGraph
          filteredConceptIds={bubbleFilteredConceptIds}
          searchQuery={searchQuery}
          scopeFilter={bubbleScopeFilter}
          focusTarget={bubbleFocusTarget}
          sizeMetric={bubbleSizeMetric}
          onSizeMetricChange={setBubbleSizeMetric}
          colorMetric={bubbleColorMetric}
          onColorMetricChange={setBubbleColorMetric}
          edgeThreshold={bubbleEdgeThreshold}
          onEdgeThresholdChange={setBubbleEdgeThreshold}
          rankingSortBy={bubbleRankingSortBy}
          onRankingSortByChange={setBubbleRankingSortBy}
          rankingSortDir={bubbleRankingSortDir}
          onRankingSortDirChange={setBubbleRankingSortDir}
          showRankingSidebar={showRankingSidebar}
          onShowRankingSidebarChange={setShowRankingSidebar}
          isFullscreen={isFullscreen}
          externalFullscreen
          onToggleFullscreen={() => setIsFullscreen((v) => !v)}
          onExitFullscreen={() => setIsFullscreen(false)}
          onSummaryChange={setBubbleSummary}
        />
      ) : (
      <GraphViewportShell
        testId="dag-graph-viewport-shell"
        isFullscreen={isFullscreen}
        externalFullscreen
        onToggleFullscreen={() => setIsFullscreen((v) => !v)}
        onExitFullscreen={() => setIsFullscreen(false)}
        canExitFullscreenOnEscape={!lockedId && !isolateNeighborhood}
        scale={transform.scale}
        onZoomIn={() => zoomAt(1.2)}
        onZoomOut={() => zoomAt(1 / 1.2)}
        onReset100={() => {
          const el = canvasRef.current;
          if (!el) return;
          const scale = 1;
          const ty = Math.min(24, (el.clientHeight - worldH * scale) / 2);
          setTransform({ tx: 24, ty, scale });
        }}
        onFitView={fitToView}
        wheelMode={wheelMode}
        onToggleWheelMode={() => setWheelMode((m) => (m === 'zoom' ? 'pan' : 'zoom'))}
        showMinimap={showMinimap}
        onShowMinimap={() => setShowMinimap(true)}
        infoViewKey="dag"
        infoViewLabel={locale === 'en' ? 'Learning Path' : '学习先后路径'}
        infoTitle={
          locale === 'en'
            ? 'Learning Path Map · Guide'
            : '学习先后路径 · 使用指南'
        }
        infoContent={
          <GraphGuideContent
            guide={
              locale === 'en'
                ? {
                    tabKey: 'dag',
                    tabLabel: 'Learning Path',
                    what: 'Lays out course concepts left-to-right across prerequisite layers (L1 Foundations → L2/L3 Advanced) overlaid with your live 1–5 mastery ratings.',
                    outcome:
                      'Trace every upstream foundation you need before tackling a difficult concept, see which downstream topics it unlocks, and build a clear step-by-step gap-closing order.',
                    how: [
                      'Click any concept card to lock it: blue arrows highlight upstream prerequisites to learn first, while green arrows highlight downstream concepts it unlocks.',
                      'Click Neighborhood only in the bottom bar to isolate just that dependency chain (click Show Full Graph or press Esc to return).',
                      'Double-click a card or click Preview Card to read notes, click Go to Module to jump straight to the chapter, or click Ask AI to walk through the causal chain.',
                      'Use the top-right toolbar to zoom, switch wheel mode, reset 100%, fit view, or go fullscreen; click or drag the bottom-right minimap to pan quickly.',
                    ],
                    details: [
                      {
                        heading: 'Visual Legend',
                        items: [
                          {
                            label: 'Arrow direction (L1 → L2 → L3)',
                            description:
                              'Always points from prerequisite foundations to advanced follow-ups.',
                          },
                          {
                            label: 'Left color strip (1–5 mastery)',
                            description:
                              'Red/orange = unfamiliar or weak, amber = moderate, cyan/green = proficient or mastered, gray = unassessed.',
                          },
                          {
                            label: 'Dashed border',
                            description:
                              'Indicates a cross-chapter prerequisite brought in for dependency context.',
                          },
                        ],
                      },
                    ],
                    tips: [
                      'Desktop: drag blank canvas to pan, scroll to zoom; in Neighborhood only mode, blank canvas clicks stay no-op so dragging never exits accidentally. Press Esc once to clear selection, twice to exit fullscreen.',
                      'Tablet / Mobile: pinch with two fingers to zoom, drag with one finger to pan, tap a node and press Preview Card in the bottom bar.',
                    ],
                  }
                : {
                    tabKey: 'dag',
                    tabLabel: '学习先后路径',
                    what: '按从左到右的层级列（L1 基础先修 → L2/L3 进阶延伸）展示课程概念的先修依赖脉络，并实时叠加你的 1–5 分掌握度状态。',
                    outcome:
                      '快速查清某个卡壳知识点的全部上游前置基础与下游解锁延伸，制定由浅入深、不跳步的精准补漏顺序。',
                    how: [
                      '单击任意概念卡片锁定它：蓝色连线标出需要先打牢的「上游先修」，绿色连线标出学会后可解锁的「下游延伸」。',
                      '点击底部固定操作栏的「仅看上下游」屏蔽无关节点，专注梳理这条学习路径（点「恢复全图」或按 Esc 退出）。',
                      '双击卡片或点底部「预览知识卡」速览正文，点「前往本章」直达笔记原位，或点「AI 关联提问」让 AI 串讲上下游因果链。',
                      '右上角工具栏随时缩放、切换滚轮缩放/平移、100%、全览与全屏；点击或拖动右下角缩略图快速跳转全局区域。',
                    ],
                    details: [
                      {
                        heading: '图例与卡片标记',
                        items: [
                          {
                            label: '连线方向与层级列（L1 → L2 → L3）',
                            description:
                              '箭头始终由先修基础指向进阶延伸；左侧为地基概念，右侧为高阶综合考点。',
                          },
                          {
                            label: '卡片左侧色条（1–5 掌握度）',
                            description:
                              '红/橙表示生疏或较弱、琥珀表示一般、蓝/绿表示较熟或精通、灰色表示尚未自评。',
                          },
                          {
                            label: '虚线边框',
                            description:
                              '表示筛选单章时自动补全的跨章节前置基础概念，帮助你理解上下文依赖。',
                          },
                        ],
                      },
                    ],
                    tips: [
                      '电脑端：拖拽空白平移、滚轮缩放；仅看上下游模式下点空白不会误退，全屏时首次按 Esc 仅解除锁定，再按一次才退出全屏。',
                      '平板 / 手机端：双指捏合缩放、单指拖拽平移；轻点节点后直接点底部「预览知识卡」查看正文，无需双击。',
                    ],
                  }
            }
          />
        }
      >

      {/* Interactive Infinite-Style Pan/Zoom Canvas */}
      <div
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onTouchStart={handleCanvasTouchStart}
        onTouchMove={handleCanvasTouchMove}
        onTouchEnd={handleCanvasTouchEnd}
        onClick={(e) => {
          if (dragStateRef.current.moved) {
            dragStateRef.current.moved = false;
            return;
          }
          const target = e.target as Element | null;
          if (target?.closest('[data-graph-hud="true"]')) return;
          if (target?.closest('[data-graph-node="true"]')) return;
          // Spec 05 §1.1: In neighborhood-only isolation mode, blank canvas clicks stay NO-OP
          // to prevent accidental exits while panning/dragging. Use bottom "Show Full Graph" or Esc.
          if (isolateNeighborhood) return;
          if (
            e.target === e.currentTarget ||
            target?.tagName.toLowerCase() === 'svg' ||
            Boolean(target?.closest('svg'))
          ) {
            setLockedId(null);
            setIsolateNeighborhood(false);
          }
        }}
        className={cn(
          'sk-graph-canvas relative overflow-hidden select-none touch-none',
          isFullscreen ? 'flex-1 min-h-0' : 'h-[min(70vh,660px)] min-h-[480px]',
          isDragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        {/* Transformed World SVG */}
        <div
          style={{
            transform: `translate3d(${transform.tx}px, ${transform.ty}px, 0) scale(${transform.scale})`,
            transformOrigin: '0 0',
            width: worldW,
            height: worldH,
            transition: autoPanActive
              ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
          }}
          className="pointer-events-none"
        >
          <svg
            width={worldW}
            height={worldH}
            viewBox={`0 0 ${worldW} ${worldH}`}
            className="block overflow-visible pointer-events-auto"
          >
            <defs>
              <marker
                id="sk-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--border-strong)" />
              </marker>
              <marker
                id="sk-arrow-up"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--primary)" />
              </marker>
              <marker
                id="sk-arrow-down"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--sem-ok)" />
              </marker>
            </defs>

            {/* Subtle Layer Guide Columns */}
            {Array.from({ length: maxLayer + 1 }, (_, l) => {
              const colX = PAD_X + l * colStep - 12;
              return (
                <g key={`layer-${l}`} pointerEvents="none">
                  <rect
                    x={colX}
                    y={14}
                    width={NODE_W + 24}
                    height={worldH - 28}
                    rx={12}
                    fill={l % 2 === 0 ? 'var(--surface)' : 'transparent'}
                    opacity={l % 2 === 0 ? 0.35 : 0}
                  />
                  <text
                    x={colX + (NODE_W + 24) / 2}
                    y={32}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="var(--muted-foreground)"
                    opacity={0.75}
                  >
                    {l === 0
                      ? locale === 'en'
                        ? 'L1 · Foundations'
                        : 'L1 · 基础先修'
                      : `L${l + 1}`}
                  </text>
                </g>
              );
            })}

            {/* Dependency Edges */}
            {edges.map((e) => {
              const x1 = e.from.x + NODE_W / 2;
              const y1 = e.from.y;
              const x2 = e.to.x - NODE_W / 2 - 2;
              const y2 = e.to.y;
              const midX = (x1 + x2) / 2;

              const isUpstreamEdge =
                Boolean(activeFocusId) &&
                (e.to.id === activeFocusId || upstreamSet.has(e.to.id)) &&
                upstreamSet.has(e.from.id);
              const isDownstreamEdge =
                Boolean(activeFocusId) &&
                (e.from.id === activeFocusId || downstreamSet.has(e.from.id)) &&
                downstreamSet.has(e.to.id);
              const isHighlighted = isUpstreamEdge || isDownstreamEdge;

              const dimmed =
                Boolean(activeFocusId && !isHighlighted) ||
                (isConceptFilterActive &&
                  !matchesConceptFilter(e.from.id) &&
                  !matchesConceptFilter(e.to.id));

              const stroke = isUpstreamEdge
                ? 'var(--primary)'
                : isDownstreamEdge
                  ? 'var(--sem-ok)'
                  : 'var(--border-strong)';
              const markerEnd = isUpstreamEdge
                ? 'url(#sk-arrow-up)'
                : isDownstreamEdge
                  ? 'url(#sk-arrow-down)'
                  : 'url(#sk-arrow)';

              return (
                <path
                  key={`${e.from.id}->${e.to.id}`}
                  d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isHighlighted ? 2.4 : 1.4}
                  opacity={dimmed ? 0.14 : 0.88}
                  markerEnd={markerEnd}
                />
              );
            })}

            {/* Concept Nodes */}
            {nodes.map((n) => {
              const status = getConceptStatus(n.id);
              const flagColor = getConceptFlag(n.id);
              const flagMeta = flagColor ? FLAG_META[flagColor] : null;
              const ringColor = STATUS_RING[status];
              const matchesFilter = !isConceptFilterActive || matchesConceptFilter(n.id);
              const matchesSearch = searchQuery.trim() ? searchMatchSet.has(n.id) : true;
              const inFocusChain =
                !activeFocusId ||
                n.id === activeFocusId ||
                upstreamSet.has(n.id) ||
                downstreamSet.has(n.id);

              const isSelected = n.id === lockedId;
              const isHovered = n.id === hoveredId;
              const isUpstream = upstreamSet.has(n.id);
              const isDownstream = downstreamSet.has(n.id);

              const dimmed =
                !inFocusChain ||
                !matchesFilter ||
                (Boolean(searchQuery.trim()) && !matchesSearch);

              let borderColor = 'var(--border-strong)';
              let borderWidth = 1.25;
              if (isSelected || isHovered) {
                borderColor = 'var(--primary)';
                borderWidth = 2.4;
              } else if (searchQuery.trim() && matchesSearch) {
                borderColor = 'var(--primary)';
                borderWidth = 2.2;
              } else if (isUpstream) {
                borderColor = 'var(--primary)';
                borderWidth = 1.9;
              } else if (isDownstream) {
                borderColor = 'var(--sem-ok)';
                borderWidth = 1.9;
              }

              return (
                <g
                  key={n.id}
                  data-graph-node="true"
                  transform={`translate(${n.x - NODE_W / 2}, ${n.y - NODE_H / 2})`}
                  opacity={dimmed ? 0.18 : 1}
                  className="cursor-pointer transition-opacity duration-150"
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragStateRef.current.moved) {
                      dragStateRef.current.moved = false;
                      return;
                    }
                    if (lockedId === n.id) {
                      // In neighborhood isolation, keep center locked so we never leak lockedId=null && isolateNeighborhood=true
                      if (isolateNeighborhood) return;
                      setLockedId(null);
                      setIsolateNeighborhood(false);
                      return;
                    }
                    setLockedId(n.id);
                    if (!isolateNeighborhood) {
                      nudgeNodeIntoClearViewport(n);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openConceptDrawer(n.id);
                  }}
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={10}
                    fill="var(--surface)"
                    stroke={borderColor}
                    strokeWidth={borderWidth}
                    strokeDasharray={n.isExternalContext ? '5 3' : undefined}
                  />
                  <rect width={5.5} height={NODE_H} rx={2.75} fill={ringColor} />
                  <foreignObject x={12} y={7} width={NODE_W - 20} height={NODE_H - 14}>
                    <div className="flex h-full flex-col justify-center overflow-hidden text-left">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[10px] font-medium text-muted-foreground">
                          {n.isExternalContext
                            ? locale === 'en'
                              ? `Cross-module · ${pickText(n.moduleTitle)}`
                              : `跨章先修 · ${pickText(n.moduleTitle)}`
                            : pickText(n.moduleTitle)}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {flagMeta && (() => {
                            const flagTooltip = formatStudyColorTooltip(
                              'flag',
                              flagMeta.color,
                              colorLegends,
                              locale,
                            );
                            return (
                              <span
                                className={cn('inline-flex items-center', flagMeta.textClass)}
                                title={flagTooltip}
                                aria-label={flagTooltip}
                              >
                                <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                              </span>
                            );
                          })()}
                          {isConceptCollected(n.id) && (
                            <span
                              className="inline-flex items-center text-primary"
                              title={locale === 'en' ? 'Bookmarked' : '已收藏'}
                            >
                              <Bookmark className="h-2.5 w-2.5" strokeWidth={1.75} />
                            </span>
                          )}
                          {MASTERY_STATUS_META[status].level > 0 && (
                            <span
                              className={cn(
                                'font-mono text-[9.5px] font-semibold tabular-nums',
                                MASTERY_STATUS_META[status].textClass,
                              )}
                            >
                              {MASTERY_STATUS_META[status].level}/5
                            </span>
                          )}
                          {n.priority === 'core' && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-sem-core"
                              title={locale === 'en' ? 'Core' : '核心'}
                            />
                          )}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[12.5px] font-semibold leading-snug text-foreground line-clamp-2">
                        {locale === 'en' ? n.titleEn : n.titleZh}
                      </div>
                      {n.titleEn !== n.titleZh && (
                        <div className="mt-0.5 truncate text-[10.5px] leading-tight text-muted-foreground">
                          {locale === 'en' ? n.titleZh : n.titleEn}
                        </div>
                      )}
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Empty State Overlay when no nodes exist in the active scope */}
        {nodes.length === 0 && (
          <div
            data-graph-hud="true"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/75 p-6 text-center backdrop-blur-xs"
          >
            <Network className="h-6 w-6 text-muted-foreground" strokeWidth={1.75} />
            <p className="text-sm font-medium text-foreground">
              {locale === 'en'
                ? 'No concept nodes in this scope'
                : '当前范围内暂无知识节点'}
            </p>
            <p className="text-xs text-muted-foreground">
              {locale === 'en'
                ? 'Try switching to all modules or clearing active filters.'
                : '可切换至全部章节或重置当前筛选条件。'}
            </p>
            {moduleFilter !== 'all' && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  setModuleFilter('all');
                  setLockedId(null);
                  setIsolateNeighborhood(false);
                }}
              >
                {locale === 'en' ? 'Show all modules' : '查看全部章节'}
              </Button>
            )}
          </div>
        )}

        {/* Bottom-Right Interactive Minimap (Seated flush in bottom-right corner now that zoom toolbar lives at top-right) */}
        {showMinimap && nodes.length > 0 && (
          <div
            data-testid="dag-minimap"
            data-graph-hud="true"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="hidden sm:flex absolute bottom-3 right-3 z-10 flex-col overflow-hidden rounded-xl border border-border bg-surface/94 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border/75 px-2 py-1 text-[10px] text-muted-foreground">
              <span
                className="inline-flex items-center gap-1 font-medium"
                title={
                  locale === 'en'
                    ? 'Overview minimap (click / drag to pan)'
                    : '全局缩略图（点击或拖动快速定位）'
                }
              >
                <MapIcon className="h-3 w-3" strokeWidth={1.75} />
                {locale === 'en' ? 'Minimap' : '缩略图'}
              </span>
              <button
                type="button"
                onClick={() => setShowMinimap(false)}
                className="hover:text-foreground cursor-pointer"
                aria-label={locale === 'en' ? 'Hide minimap' : '收起缩略图'}
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
            <svg
              ref={minimapRef}
              width={168}
              height={104}
              viewBox={`0 0 ${worldW} ${worldH}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={(e) => {
                e.stopPropagation();
                minimapDraggingRef.current = true;
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                panFromMinimapEvent(e);
              }}
              onPointerMove={(e) => {
                if (!minimapDraggingRef.current) return;
                e.stopPropagation();
                panFromMinimapEvent(e);
              }}
              onPointerUp={(e) => {
                minimapDraggingRef.current = false;
                if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
                  (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                }
              }}
              className="block bg-surface-subtle/40 cursor-crosshair"
            >
              {nodes.map((n) => (
                <rect
                  key={n.id}
                  x={n.x - NODE_W / 2}
                  y={n.y - NODE_H / 2}
                  width={NODE_W}
                  height={NODE_H}
                  rx={12}
                  fill={n.id === lockedId ? 'var(--primary)' : STATUS_RING[getConceptStatus(n.id)]}
                  opacity={!isConceptFilterActive || matchesConceptFilter(n.id) ? 0.85 : 0.2}
                />
              ))}
              {/* Live Viewport Box */}
              <rect
                x={vpWorldX}
                y={vpWorldY}
                width={vpWorldW}
                height={vpWorldH}
                fill="var(--primary)"
                fillOpacity={0.12}
                stroke="var(--primary)"
                strokeWidth={Math.max(worldW, worldH) * 0.008}
                rx={14}
              />
            </svg>
          </div>
        )}

        {/* Bottom-Center Unified 4-Action Floating Locked-Node Inspector Bar (includes Ask AI) */}
        {lockedNode && (
          <GraphLockedNodeBar
            testId="dag-locked-action-bar"
            minimapVisible={showMinimap}
            narrowCanvas={viewportSize.w < 960}
            title={pickText(
              { en: lockedNode.titleEn, zh: lockedNode.titleZh },
              lockedNode.titleEn,
            )}
            badgeText={getMasteryCompactBadge(getConceptStatus(lockedNode.id), locale)}
            badgeVariant={MASTERY_STATUS_META[getConceptStatus(lockedNode.id)].badgeVariant}
            metaText={
              locale === 'en'
                ? `${upstreamSet.size} prereq · ${downstreamSet.size} next`
                : `上游先修 ${upstreamSet.size} · 下游延伸 ${downstreamSet.size}`
            }
            onOpenCard={() => openConceptDrawer(lockedNode.id)}
            onJumpModule={() =>
              navigate({
                view: 'module',
                moduleId: lockedNode.moduleId,
                anchor: `concept-${lockedNode.id}`,
              })
            }
            isolateActive={isolateNeighborhood}
            onToggleIsolate={() => setIsolateNeighborhood((v) => !v)}
            isolateLabelZh="仅看上下游"
            isolateLabelEn="Neighborhood only"
            onAskAi={handleAskAiExplainDagNode}
            askAiLabelZh="AI 关联提问"
            askAiLabelEn="Ask AI"
            onClear={() => {
              setLockedId(null);
              setIsolateNeighborhood(false);
            }}
          />
        )}
      </div>
      </GraphViewportShell>
      )}
    </PageSheet>
  );
}
