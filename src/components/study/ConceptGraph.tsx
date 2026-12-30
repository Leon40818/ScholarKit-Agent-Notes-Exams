import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Filter,
  Flag,
  Focus,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Network,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { MasteryStatus } from '@schema/index';
import { useConceptFilter, useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConceptFilterBar } from '@/components/study/ConceptFilterBar';
import { SemanticBubbleGraph } from '@/components/study/SemanticBubbleGraph';
import { computeSubsetLayers } from '@/lib/concept-topology';
import { FLAG_META, type FlagColor } from '@/lib/flags';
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

function getFlagLabel(color: FlagColor, locale: UiLocale): string {
  switch (color) {
    case 'red':
      return locale === 'en' ? 'Red flag' : FLAG_META.red.label;
    case 'yellow':
      return locale === 'en' ? 'Yellow flag' : FLAG_META.yellow.label;
    case 'green':
      return locale === 'en' ? 'Green flag' : FLAG_META.green.label;
    case 'blue':
      return locale === 'en' ? 'Blue flag' : FLAG_META.blue.label;
    case 'purple':
      return locale === 'en' ? 'Purple flag' : FLAG_META.purple.label;
  }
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
    navigate,
  } = useStudy();
  const {
    filterEnabled,
    toggleFilterEnabled,
    hasConfiguredFilters,
    isConceptFilterActive,
    activeFilterFacetCount,
    filterBarOpen,
    toggleFilterBar,
    resetConceptFilter,
    matchesConceptFilter,
  } = useConceptFilter();
  const { locale, t, pickText } = useI18n();

  const canvasRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<SVGSVGElement>(null);

  // Filters & interactive selection
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [isolateNeighborhood, setIsolateNeighborhood] = useState(false);
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>('zoom');
  const [showMinimap, setShowMinimap] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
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
  const [viewportSize, setViewportSize] = useState({ w: 1024, h: 580 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origTx: number;
    origTy: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origTx: 0, origTy: 0 });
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

  // Center & zoom smoothly on a specific node
  const focusNode = useCallback(
    (nodeId: string, targetScale = 1.05) => {
      const target = nodes.find((n) => n.id === nodeId);
      const el = canvasRef.current;
      if (!target || !el) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
      setTransform({
        tx: vw / 2 - target.x * scale,
        ty: vh / 2 - target.y * scale,
        scale,
      });
    },
    [nodes],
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

  // Native non-passive wheel listener for cursor-anchored zoom or smooth 2D pan
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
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
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelMode, zoomAt]);

  // Esc clears locked selection or exits fullscreen (only when no modal dialog or ContextDrawer is above)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (drawerOpen || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (lockedId) {
        setLockedId(null);
        setIsolateNeighborhood(false);
      } else if (isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockedId, isFullscreen, drawerOpen]);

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

  const graphConceptIds = useMemo(() => nodes.map((n) => n.id), [nodes]);

  const matchedGraphCount = useMemo(
    () =>
      isConceptFilterActive
        ? nodes.filter((n) => matchesConceptFilter(n.id)).length
        : nodes.length,
    [isConceptFilterActive, nodes, matchesConceptFilter],
  );

  // Pointer drag handlers for canvas panning
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-graph-hud="true"]')) return;
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origTx: transform.tx,
      origTy: transform.ty,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.hypot(dx, dy) > 4) {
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

  const handleCanvasPointerUp = () => {
    dragStateRef.current.active = false;
    if (isDragging) {
      setIsDragging(false);
    }
  };

  // Minimap click/drag coordinate sync
  const panFromMinimapEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = minimapRef.current;
    if (!svg) return;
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

  // Viewport rect in world coordinates (for minimap)
  const vpWorldX = -transform.tx / transform.scale;
  const vpWorldY = -transform.ty / transform.scale;
  const vpWorldW = viewportSize.w / transform.scale;
  const vpWorldH = viewportSize.h / transform.scale;

  const colStep = NODE_W + COL_GAP;

  return (
    <div
      className={cn(
        'space-y-4',
        isFullscreen &&
          'fixed top-0 bottom-0 left-0 sk-drawer-aware-fixed-top z-30 flex flex-col bg-background p-4 sm:p-5 space-y-3',
      )}
    >
      {/* Header & Legend */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-primary text-xs font-medium">
            <Network className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en'
              ? `${t('nav.graph')} · Interactive Prerequisite DAG (${nodes.length} ${nodes.length === 1 ? 'node' : 'nodes'} · ${edges.length} ${edges.length === 1 ? 'edge' : 'edges'})`
              : `知识先修依赖图谱 · Interactive Prerequisite DAG (${nodes.length} 节点 · ${edges.length} 依赖边)`}
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight">
            {pickText(activeCourse.meta.title)}
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {locale === 'en'
              ? 'Drag empty canvas to pan, scroll to zoom (Shift + scroll to pan horizontally); click a node to lock its dependency chain, double-click to open the concept card.'
              : '拖拽空白处平移，滚轮缩放（Shift+滚轮横向滚动）；单击节点锁定上下游依赖链，双击打开右侧知识卡。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Dual-View Switcher: Prerequisite DAG <-> VOSviewer Semantic Bubble Cluster */}
          <div
            role="tablist"
            aria-label={locale === 'en' ? 'Knowledge graph view mode' : '知识图谱视图模式'}
            data-testid="graph-view-switcher"
            className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={graphViewMode === 'dag'}
              data-testid="graph-mode-dag"
              onClick={() => handleSelectGraphViewMode('dag')}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                graphViewMode === 'dag'
                  ? 'bg-surface font-semibold text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {locale === 'en' ? 'Prerequisite DAG' : '依赖链图 (DAG)'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={graphViewMode === 'cluster'}
              data-testid="graph-mode-cluster"
              onClick={() => handleSelectGraphViewMode('cluster')}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                graphViewMode === 'cluster'
                  ? 'bg-surface font-semibold text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {locale === 'en' ? 'Semantic Bubble Network' : '语义气泡网络 (Cluster)'}
            </button>
          </div>

          {graphViewMode === 'dag' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {MASTERY_LEVELS.map((lv) => (
                <Badge key={lv.status} variant={lv.badgeVariant}>
                  {locale === 'en'
                    ? `${lv.level}/5 · ${getMasteryShortLabel(lv.status, 'en')}`
                    : `${lv.level}分 · ${lv.label}`}
                </Badge>
              ))}
              <Badge variant="neutral">{getMasteryShortLabel('unassessed', locale)}</Badge>
            </div>
          )}
        </div>
      </div>

      {graphViewMode === 'cluster' ? (
        <SemanticBubbleGraph
          filteredConceptIds={
            isConceptFilterActive || moduleFilter !== 'all'
              ? new Set(nodes.map((n) => n.id))
              : null
          }
        />
      ) : (
      <>

      {/* Faceted Toolbar: Search + Chapter Filter + Mastery Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5 sm:px-3.5">
        {/* Left: Node Search & Module Scope */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative flex min-w-0 flex-1 items-center sm:flex-none">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleJumpSearchMatch();
                }
              }}
              placeholder={
                locale === 'en'
                  ? 'Search graph nodes (EN / ZH)...'
                  : '搜图谱节点（中/英）...'
              }
              aria-label={locale === 'en' ? 'Search graph nodes' : '搜索图谱节点'}
              className="h-9 w-full min-w-[140px] sm:h-8 sm:w-52 rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={locale === 'en' ? 'Clear search' : '清空搜索'}
                className="absolute right-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {searchQuery.trim() && (
            <Button
              size="xs"
              variant={searchMatches.length > 0 ? 'soft' : 'outline'}
              disabled={searchMatches.length === 0}
              onClick={handleJumpSearchMatch}
              className="h-9 sm:h-8 shrink-0 tabular-nums"
            >
              <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
              {searchMatches.length > 0
                ? locale === 'en'
                  ? `Locate (${searchMatches.length})`
                  : `定位 (${searchMatches.length})`
                : locale === 'en'
                  ? 'No matches'
                  : '无匹配'}
            </Button>
          )}

          {activeCourse.modules.length > 1 && (
            <select
              value={moduleFilter}
              onChange={(e) => {
                setModuleFilter(e.target.value);
                setLockedId(null);
                setIsolateNeighborhood(false);
              }}
              aria-label={locale === 'en' ? 'Filter graph by module' : '按章节筛选图谱'}
              className="h-9 sm:h-8 max-w-full min-w-0 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="all">
                {locale === 'en'
                  ? `All modules (${Object.keys(activeCourse.concepts).length})`
                  : `全部章节 (${Object.keys(activeCourse.concepts).length})`}
              </option>
              {activeCourse.modules.map((m) => (
                <option key={m.meta.id} value={m.meta.id}>
                  {m.meta.week ? `Week ${m.meta.week} · ` : ''}
                  {pickText(m.meta.title)} ({m.conceptIds.length})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Right: Segmented Dual Filter Control */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {locale === 'en'
              ? `Highlighted ${matchedGraphCount} / ${nodes.length}`
              : `高亮节点 ${matchedGraphCount} / ${nodes.length}`}
          </span>
          <div className="inline-flex h-9 sm:h-8 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
            <button
              type="button"
              data-testid="graph-filter-toggle"
              aria-expanded={filterBarOpen}
              onClick={toggleFilterBar}
              title={
                locale === 'en'
                  ? 'Toggle multi-facet filter panel (shortcut \\)'
                  : '点击展开或收起多维组合筛选面板（快捷键 \\）'
              }
              className={cn(
                'inline-flex h-full items-center gap-1 rounded-md px-2 whitespace-nowrap transition-colors cursor-pointer',
                filterBarOpen
                  ? 'bg-surface font-medium text-foreground shadow-xs ring-1 ring-border-strong'
                  : isConceptFilterActive
                    ? 'bg-surface font-medium text-foreground shadow-xs'
                    : 'text-foreground/85 hover:bg-surface hover:text-foreground',
              )}
            >
              <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{locale === 'en' ? t('topbar.filter') : '筛选'}</span>
              {activeFilterFacetCount > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums',
                    filterEnabled
                      ? 'bg-foreground text-background'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {activeFilterFacetCount}
                </span>
              )}
              {filterBarOpen ? (
                <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
              )}
            </button>

            {hasConfiguredFilters && (
              <>
                <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-border" />
                <button
                  type="button"
                  data-testid="graph-filter-enable-toggle"
                  aria-pressed={filterEnabled}
                  title={
                    filterEnabled
                      ? locale === 'en'
                        ? 'Filter active — click to pause (keeps selections)'
                        : '当前筛选已启用，点击暂停（保留已选条件）'
                      : locale === 'en'
                        ? 'Filter paused — click to resume'
                        : '当前筛选已暂停，点击重新启用'
                  }
                  onClick={toggleFilterEnabled}
                  className={cn(
                    'inline-flex h-full items-center gap-1 rounded-md px-1.5 text-[11px] whitespace-nowrap transition-colors cursor-pointer',
                    filterEnabled
                      ? 'text-foreground hover:bg-surface font-medium'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      filterEnabled ? 'bg-sem-ok' : 'bg-muted-foreground/50',
                    )}
                  />
                  <span>
                    {filterEnabled
                      ? locale === 'en'
                        ? 'Active'
                        : '已启用'
                      : locale === 'en'
                        ? 'Paused'
                        : '已暂停'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="graph-filter-reset"
                  onClick={resetConceptFilter}
                  title={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                  aria-label={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                  className="ml-0.5 inline-flex h-full w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-sem-core transition-colors cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Shared Dual-State Lightroom Filter Bar */}
      <ConceptFilterBar
        scope="course"
        conceptIds={graphConceptIds}
        className="mt-0"
      />

      {/* Interactive Infinite-Style Pan/Zoom Canvas */}
      <div
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerLeave={handleCanvasPointerUp}
        onClick={(e) => {
          if (dragStateRef.current.moved) return;
          if (e.target === e.currentTarget) {
            setLockedId(null);
            setIsolateNeighborhood(false);
          }
        }}
        className={cn(
          'sk-graph-canvas relative overflow-hidden rounded-xl border border-border select-none touch-none',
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
                <g key={`layer-${l}`}>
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
                  transform={`translate(${n.x - NODE_W / 2}, ${n.y - NODE_H / 2})`}
                  opacity={dimmed ? 0.18 : 1}
                  className="cursor-pointer transition-opacity duration-150"
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragStateRef.current.moved) return;
                    setLockedId((prev) => (prev === n.id ? null : n.id));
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
                          {flagMeta && (
                            <span
                              className={cn('inline-flex items-center', flagMeta.textClass)}
                              title={getFlagLabel(flagMeta.color, locale)}
                            >
                              <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                            </span>
                          )}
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

        {/* Bottom-Left Interactive Minimap */}
        {showMinimap && nodes.length > 0 && (
          <div
            data-graph-hud="true"
            className="absolute bottom-3 left-3 z-20 hidden sm:flex flex-col rounded-lg border border-border-strong bg-surface/92 p-2 shadow-lg backdrop-blur-sm"
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-medium">
                <MapIcon className="h-3 w-3" strokeWidth={1.75} />
                {locale === 'en'
                  ? 'Overview minimap (click / drag to pan)'
                  : '全局缩略图（点击/拖动定位）'}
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
              width={192}
              height={110}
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
              className="rounded border border-border bg-background/90 cursor-crosshair"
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

        {/* Bottom-Center Floating Locked-Node Inspector Bar */}
        {lockedNode && (
          <div
            data-graph-hud="true"
            className="absolute bottom-14 sm:bottom-3 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] sm:max-w-[92%] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-primary/35 bg-surface/96 px-3 py-2 sm:px-3.5 shadow-xl backdrop-blur-md text-xs"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">
                {pickText(
                  { en: lockedNode.titleEn, zh: lockedNode.titleZh },
                  lockedNode.titleEn,
                )}
              </span>
              <Badge
                variant={MASTERY_STATUS_META[getConceptStatus(lockedNode.id)].badgeVariant}
                className="shrink-0 tabular-nums"
              >
                {getMasteryCompactBadge(getConceptStatus(lockedNode.id), locale)}
              </Badge>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {locale === 'en'
                  ? `${upstreamSet.size} ${upstreamSet.size === 1 ? 'prerequisite' : 'prerequisites'} · ${downstreamSet.size} ${downstreamSet.size === 1 ? 'dependent' : 'dependents'}`
                  : `上游先修 ${upstreamSet.size} · 下游延伸 ${downstreamSet.size}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="xs" variant="outline" onClick={() => openConceptDrawer(lockedNode.id)}>
                <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                {locale === 'en' ? 'Preview card' : '预览知识卡'}
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() =>
                  navigate({
                    view: 'module',
                    moduleId: lockedNode.moduleId,
                    anchor: `concept-${lockedNode.id}`,
                  })
                }
              >
                {locale === 'en' ? 'Go to module' : '前往本章'}
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
              <Button
                size="xs"
                variant={isolateNeighborhood ? 'secondary' : 'outline'}
                className={cn(isolateNeighborhood && 'border-foreground/50 font-semibold')}
                onClick={() => setIsolateNeighborhood((v) => !v)}
              >
                <Focus className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isolateNeighborhood
                  ? locale === 'en'
                    ? 'Show full graph'
                    : '恢复全图'
                  : locale === 'en'
                    ? 'Neighborhood only'
                    : '仅看上下游'}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={() => {
                  setLockedId(null);
                  setIsolateNeighborhood(false);
                }}
                aria-label={locale === 'en' ? 'Clear selection' : '取消锁定'}
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
            </div>
          </div>
        )}

        {/* Bottom-Right Floating Zoom & View Controls HUD */}
        <div
          data-graph-hud="true"
          className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-lg border border-border-strong bg-surface/94 p-1 shadow-lg backdrop-blur-sm"
        >
          {!showMinimap && (
            <Button
              size="icon"
              variant="ghost"
              className="hidden sm:inline-flex h-7 w-7"
              onClick={() => setShowMinimap(true)}
              title={locale === 'en' ? 'Show minimap' : '展开缩略图'}
              aria-label={locale === 'en' ? 'Show minimap' : '展开缩略图'}
            >
              <MapIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            className="hidden md:inline-flex h-7 px-2 text-[11px]"
            onClick={() => setWheelMode((m) => (m === 'zoom' ? 'pan' : 'zoom'))}
            title={
              locale === 'en'
                ? 'Switch mouse wheel mode (Zoom vs Pan)'
                : '切换鼠标滚轮行为（滚轮缩放 vs 滚轮平移）'
            }
          >
            <Move className="h-3 w-3" strokeWidth={1.75} />
            {wheelMode === 'zoom'
              ? locale === 'en'
                ? 'Wheel: Zoom'
                : '滚轮缩放'
              : locale === 'en'
                ? 'Wheel: Pan'
                : '滚轮平移'}
          </Button>
          <div className="h-4 w-px bg-border mx-0.5 hidden md:block" />
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => zoomAt(1 / 1.2)}
            title={locale === 'en' ? 'Zoom out (-)' : '缩小 (-)'}
            aria-label={locale === 'en' ? 'Zoom out graph' : '缩小图谱'}
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
          <button
            type="button"
            onClick={() => {
              const el = canvasRef.current;
              if (!el) return;
              const scale = 1;
              const ty = Math.min(24, (el.clientHeight - worldH * scale) / 2);
              setTransform({ tx: 24, ty, scale });
            }}
            title={locale === 'en' ? 'Reset to 100% scale' : '重置为 100% 清晰比例'}
            aria-label={locale === 'en' ? 'Reset zoom to 100%' : '重置缩放为 100%'}
            className="min-w-[46px] rounded px-1.5 py-1 font-mono text-[11px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer tabular-nums"
          >
            {Math.round(transform.scale * 100)}%
          </button>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => zoomAt(1.2)}
            title={locale === 'en' ? 'Zoom in (+)' : '放大 (+)'}
            aria-label={locale === 'en' ? 'Zoom in graph' : '放大图谱'}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            onClick={fitToView}
            title={locale === 'en' ? 'Fit entire graph to view' : '缩放至整图全览'}
          >
            <Eye className="h-3 w-3" strokeWidth={1.75} />
            {locale === 'en' ? 'Fit' : '全览'}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => setIsFullscreen((v) => !v)}
            title={
              isFullscreen
                ? locale === 'en'
                  ? 'Exit fullscreen (Esc)'
                  : '退出全屏 (Esc)'
                : locale === 'en'
                  ? 'Fullscreen graph'
                  : '全屏浏览图谱'
            }
            aria-label={
              isFullscreen
                ? locale === 'en'
                  ? 'Exit fullscreen graph'
                  : '退出全屏图谱'
                : locale === 'en'
                  ? 'Toggle fullscreen graph'
                  : '切换全屏图谱'
            }
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </Button>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
