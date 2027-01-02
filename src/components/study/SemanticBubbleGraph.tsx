import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUpRight,
  BookOpen,
  Map as MapIcon,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  X,
} from 'lucide-react';
import type { ImportanceTier, MasteryStatus } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { loadAiConfig } from '@/engine/ai-config';
import {
  dequantizeVectorInt8,
  loadCachedVectorsForCourse,
  resolveEffectiveEmbeddingConfig,
} from '@/engine/vector-store';
import {
  CLUSTER_PALETTE,
  buildSemanticConceptNetwork,
  type SemanticNetworkEdge,
  type SemanticNetworkNode,
} from '@/lib/concept-network';
import {
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
  computeCoursePersonalWeaknessMap,
  getCourseConceptImportanceMap,
  type ConceptImportanceRecord,
  type PersonalWeaknessRecord,
} from '@/lib/concept-importance';
import { MASTERY_STATUS_META, masteryToScore } from '@/lib/mastery';
import { computeGraphHudAvoidance } from '@/lib/graph-hud-avoidance';
import {
  GraphGuideContent,
  GraphLockedNodeBar,
  GraphViewportShell,
  useNonPassiveWheel,
} from '@/components/study/GraphViewportShell';
import { Button } from '@/components/ui/button';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { useListView } from '@/hooks/useListView';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

function estimateLabelScreenMetrics(
  label: string,
  fontSizeWorld: number,
  scale: number,
): { halfW: number; h: number } {
  const effectiveFontPx = Math.max(8, fontSizeWorld * scale);
  let unitWidth = 0;
  for (let i = 0; i < label.length; i++) {
    const code = label.charCodeAt(i);
    // CJK / full-width glyphs are roughly 1.08em wide (incl. 3px stroke); ASCII is ~0.68em
    unitWidth += code > 0x2e80 ? 1.12 : 0.72;
  }
  const pxW = Math.max(effectiveFontPx * 2.2, unitWidth * effectiveFontPx) + 12;
  const pxH = effectiveFontPx * 1.45 + 6;
  return { halfW: pxW / 2, h: pxH };
}

export type BubbleSizeMetric =
  | 'importance'
  | 'exam_freq'
  | 'weakness'
  | 'hub'
  | 'gap'
  | 'downstream';
export type BubbleColorMetric = 'cluster' | 'module' | 'mastery';

export type BubbleRankingSortKey =
  | 'importance'
  | 'exam_freq'
  | 'weakness'
  | 'hub'
  | 'mastery';

export interface BubbleGraphSummary {
  displayedNodes: number;
  totalNodes: number;
  displayedEdges: number;
  clusters: Array<{ id: number; labelEn: string; labelZh: string; count: number }>;
}

export interface BubbleRankedNodeItem {
  node: SemanticNetworkNode;
  importance?: ConceptImportanceRecord;
  weakness?: PersonalWeaknessRecord;
  masteryStatus: MasteryStatus;
  masteryScore: number;
}

export interface BubbleRankingFilterOptions {
  query?: string;
  hideLowImportance?: boolean;
  tiers?: readonly ImportanceTier[];
  clusterId?: number | null;
  moduleId?: string | null;
  sortBy?: BubbleRankingSortKey;
  sortDir?: 'desc' | 'asc';
}

/**
 * Pure deterministic filter + multi-metric sorter backing the Bubble Graph Ranking Sidebar.
 */
export function filterAndSortBubbleRankingItems(
  items: readonly BubbleRankedNodeItem[],
  opts: BubbleRankingFilterOptions = {},
): BubbleRankedNodeItem[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const explicitTiers = opts.tiers && opts.tiers.length > 0 ? new Set(opts.tiers) : null;
  const hideLowSet = opts.hideLowImportance ? new Set(HIDE_LOW_IMPORTANCE_TIERS) : null;
  const sortBy: BubbleRankingSortKey = opts.sortBy ?? 'importance';
  const dir = opts.sortDir ?? (sortBy === 'mastery' ? 'asc' : 'desc');

  const filtered = items.filter((item) => {
    const tier = item.importance?.tier;
    if (explicitTiers && (!tier || !explicitTiers.has(tier))) return false;
    if (!explicitTiers && hideLowSet && (!tier || !hideLowSet.has(tier))) return false;
    if (opts.clusterId !== undefined && opts.clusterId !== null && item.node.clusterId !== opts.clusterId) {
      return false;
    }
    if (opts.moduleId && item.node.moduleId !== opts.moduleId) {
      return false;
    }
    if (q) {
      const hit =
        item.node.titleEn.toLowerCase().includes(q) ||
        item.node.titleZh.toLowerCase().includes(q) ||
        item.node.id.toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  const metricVal = (item: BubbleRankedNodeItem): number => {
    switch (sortBy) {
      case 'importance':
        return item.importance?.score ?? 0;
      case 'exam_freq':
        return (item.importance?.examQuestionCount ?? 0) * 100 + (item.importance?.examMarksTotal ?? 0);
      case 'weakness':
        return item.weakness?.score ?? 0;
      case 'hub':
        return item.node.hubScore * 100 + item.node.downstreamCount * 6;
      case 'mastery':
        // Unassessed (0) always sorts AFTER rated concepts (1..5) in both weakest-first (asc) and strongest-first (desc)
        return item.masteryScore === 0 ? (dir === 'asc' ? 5.5 : -1) : item.masteryScore;
    }
  };

  return [...filtered].sort((a, b) => {
    const va = metricVal(a);
    const vb = metricVal(b);
    if (va !== vb) {
      return dir === 'asc' ? va - vb : vb - va;
    }
    const impDiff = (b.importance?.score ?? 0) - (a.importance?.score ?? 0);
    if (impDiff !== 0) return impDiff;
    return a.node.id.localeCompare(b.node.id);
  });
}

const MASTERY_HEAT_COLORS: Record<MasteryStatus, { light: string; dark: string }> = {
  unassessed: { light: '#94A3B8', dark: '#64748B' },
  level_1: { light: '#E11D48', dark: '#FB7185' },
  level_2: { light: '#EA580C', dark: '#FB923C' },
  level_3: { light: '#D97706', dark: '#FBBF24' },
  level_4: { light: '#0284C7', dark: '#38BDF8' },
  level_5: { light: '#059669', dark: '#34D399' },
};

export interface SemanticBubbleGraphProps {
  filteredConceptIds?: ReadonlySet<string> | null;
  searchQuery?: string;
  scopeFilter?: string;
  focusTarget?: { id: string; seq: number } | null;
  sizeMetric?: BubbleSizeMetric;
  onSizeMetricChange?: (metric: BubbleSizeMetric) => void;
  colorMetric?: BubbleColorMetric;
  onColorMetricChange?: (metric: BubbleColorMetric) => void;
  edgeThreshold?: number;
  onEdgeThresholdChange?: (val: number) => void;
  rankingSortBy?: BubbleRankingSortKey;
  onRankingSortByChange?: (key: BubbleRankingSortKey) => void;
  rankingSortDir?: 'desc' | 'asc';
  onRankingSortDirChange?: (dir: 'desc' | 'asc') => void;
  showRankingSidebar?: boolean;
  onShowRankingSidebarChange?: (open: boolean) => void;
  isFullscreen?: boolean;
  externalFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onExitFullscreen?: () => void;
  onSummaryChange?: (summary: BubbleGraphSummary) => void;
}

export function SemanticBubbleGraph({
  filteredConceptIds,
  searchQuery = '',
  scopeFilter = 'all',
  focusTarget,
  sizeMetric: controlledSizeMetric,
  onSizeMetricChange,
  colorMetric: controlledColorMetric,
  onColorMetricChange,
  edgeThreshold: controlledEdgeThreshold,
  onEdgeThresholdChange,
  rankingSortBy: controlledRankingSortBy,
  onRankingSortByChange,
  rankingSortDir: controlledRankingSortDir,
  onRankingSortDirChange,
  showRankingSidebar: controlledShowRankingSidebar,
  onShowRankingSidebarChange,
  isFullscreen: controlledIsFullscreen,
  externalFullscreen = false,
  onToggleFullscreen,
  onExitFullscreen,
  onSummaryChange,
}: SemanticBubbleGraphProps) {
  const {
    activeCourse,
    theme,
    getConceptStatus,
    wrongItems,
    fsrsCards,
    conceptProgress,
    openConceptDrawer,
    openAiTutor,
    navigate,
  } = useStudy();
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';
  const isDark = theme === 'dark';

  const [internalSizeMetric, setInternalSizeMetric] = useState<BubbleSizeMetric>('importance');
  const [internalColorMetric, setInternalColorMetric] = useState<BubbleColorMetric>('cluster');
  const [internalEdgeThreshold, setInternalEdgeThreshold] = useState<number>(0.28);
  const [internalIsFullscreen, setInternalIsFullscreen] = useState(false);
  const [internalShowRankingSidebar, setInternalShowRankingSidebar] = useState(true);
  const [internalRankingSortBy, setInternalRankingSortBy] = useState<BubbleRankingSortKey>('importance');
  const [internalRankingSortDir, setInternalRankingSortDir] = useState<'desc' | 'asc'>('desc');

  const sizeMetric = controlledSizeMetric ?? internalSizeMetric;
  const setSizeMetric = useCallback(
    (next: BubbleSizeMetric) => {
      if (onSizeMetricChange) onSizeMetricChange(next);
      else setInternalSizeMetric(next);
    },
    [onSizeMetricChange],
  );

  const colorMetric = controlledColorMetric ?? internalColorMetric;
  const setColorMetric = useCallback(
    (next: BubbleColorMetric) => {
      if (onColorMetricChange) onColorMetricChange(next);
      else setInternalColorMetric(next);
    },
    [onColorMetricChange],
  );

  const edgeThreshold = controlledEdgeThreshold ?? internalEdgeThreshold;
  const setEdgeThreshold = useCallback(
    (next: number) => {
      if (onEdgeThresholdChange) onEdgeThresholdChange(next);
      else setInternalEdgeThreshold(next);
    },
    [onEdgeThresholdChange],
  );

  const rankingSortBy = controlledRankingSortBy ?? internalRankingSortBy;
  const setRankingSortBy = useCallback(
    (next: BubbleRankingSortKey) => {
      if (onRankingSortByChange) onRankingSortByChange(next);
      else setInternalRankingSortBy(next);
    },
    [onRankingSortByChange],
  );

  const rankingSortDir = controlledRankingSortDir ?? internalRankingSortDir;
  const setRankingSortDir = useCallback(
    (next: 'desc' | 'asc') => {
      if (onRankingSortDirChange) onRankingSortDirChange(next);
      else setInternalRankingSortDir(next);
    },
    [onRankingSortDirChange],
  );

  const showRankingSidebar = controlledShowRankingSidebar ?? internalShowRankingSidebar;
  const toggleRankingSidebar = useCallback(() => {
    const next = !showRankingSidebar;
    if (onShowRankingSidebarChange) onShowRankingSidebarChange(next);
    else setInternalShowRankingSidebar(next);
  }, [showRankingSidebar, onShowRankingSidebarChange]);

  const isFullscreen = controlledIsFullscreen ?? internalIsFullscreen;
  const handleToggleFullscreen = useCallback(() => {
    if (onToggleFullscreen) onToggleFullscreen();
    else setInternalIsFullscreen((v) => !v);
  }, [onToggleFullscreen]);
  const handleExitFullscreen = useCallback(() => {
    if (onExitFullscreen) onExitFullscreen();
    else setInternalIsFullscreen(false);
  }, [onExitFullscreen]);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
  const [isolateNeighborhood, setIsolateNeighborhood] = useState(false);
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>('zoom');
  const [showMinimap, setShowMinimap] = useState(true);
  const [viewportSize, setViewportSize] = useState({ w: 960, h: 580 });
  const [cachedConceptVectors, setCachedConceptVectors] = useState<
    ReadonlyMap<string, Float32Array> | undefined
  >(undefined);

  const hoverOriginRef = useRef<'canvas' | 'sidebar' | null>(null);
  const lockOriginRef = useRef<'canvas' | 'sidebar' | null>(null);
  const sidebarListRef = useRef<HTMLDivElement>(null);
  const sidebarRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Per-node manual drag overrides
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [transform, setTransform] = useState({ tx: 0, ty: 0, scale: 1 });
  const [autoPanActive, setAutoPanActive] = useState(false);
  const autoPanTimerRef = useRef<number | null>(null);
  const preIsolateTransformRef = useRef<{ tx: number; ty: number; scale: number } | null>(null);
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<SVGSVGElement>(null);
  const minimapDraggingRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const dragRef = useRef<
    | { mode: 'pan'; pointerId: number; startX: number; startY: number; origTx: number; origTy: number; moved: boolean }
    | { mode: 'node'; pointerId: number; nodeId: string; startX: number; startY: number; origX: number; origY: number; moved: boolean }
    | null
  >(null);

  // Silently upgrade lexical cosine edges to cached Tier-2 embedding vectors when available locally (0 network calls)
  useEffect(() => {
    let cancelled = false;
    const embCfg = resolveEffectiveEmbeddingConfig(loadAiConfig());
    if (!embCfg) {
      setCachedConceptVectors(undefined);
      return;
    }
    void loadCachedVectorsForCourse(activeCourse.meta.id, embCfg.fingerprint)
      .then((records) => {
        if (cancelled || records.length === 0) return;
        const map = new Map<string, Float32Array>();
        for (const rec of records) {
          const parts = rec.chunkId.split(':');
          if (parts[2] === 'concept' && parts[3]) {
            map.set(parts[3], dequantizeVectorInt8(rec.qVec, rec.scale));
          }
        }
        if (map.size >= 4) {
          setCachedConceptVectors(map);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeCourse.meta.id]);

  const network = useMemo(
    () =>
      buildSemanticConceptNetwork(
        activeCourse,
        cachedConceptVectors
          ? { semanticVectorByConceptId: cachedConceptVectors }
          : undefined,
      ),
    [activeCourse, cachedConceptVectors],
  );

  // Objective Importance (0–100, strictly from syllabus + course.exams + graph hub + depth)
  const importanceMap = useMemo(
    () => getCourseConceptImportanceMap(activeCourse),
    [activeCourse],
  );
  const hasCourseExams = useMemo(
    () => activeCourse.exams.some((ex) => ex.questions.length > 0),
    [activeCourse.exams],
  );

  // Decoupled Personal Weakness Heat (0–100, strictly from live user mistakes/lapses/mastery/AI asks)
  const personalWeaknessMap = useMemo(
    () =>
      computeCoursePersonalWeaknessMap(activeCourse, {
        wrongItems,
        fsrsCards,
        conceptProgress,
        getConceptStatus,
      }),
    [activeCourse, wrongItems, fsrsCards, conceptProgress, getConceptStatus],
  );

  // Track canvas size for accurate minimap viewport indicator
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setViewportSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen, showRankingSidebar]);

  // Reset overrides when switching courses
  useEffect(() => {
    setNodeOverrides({});
    setLockedId(null);
    setHoveredId(null);
    setIsolateNeighborhood(false);
    preIsolateTransformRef.current = null;
  }, [activeCourse.meta.id]);

  // Esc clears locked selection / isolation before allowing fullscreen exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (isolateNeighborhood || lockedId) {
        e.preventDefault();
        e.stopPropagation();
        if (isolateNeighborhood && preIsolateTransformRef.current) {
          setTransform(preIsolateTransformRef.current);
          preIsolateTransformRef.current = null;
        }
        setIsolateNeighborhood(false);
        setLockedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isolateNeighborhood, lockedId]);

  useEffect(() => {
    if (!hasCourseExams && sizeMetric === 'exam_freq') {
      setSizeMetric('importance');
    }
    if (!hasCourseExams && rankingSortBy === 'exam_freq') {
      setRankingSortBy('importance');
    }
  }, [hasCourseExams, sizeMetric, rankingSortBy]);

  // Fit full network cleanly to container viewport
  const fitFullViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.clientWidth || 960;
    const h = el.clientHeight || 580;
    const scale = Math.min(
      1.15,
      Math.max(0.35, Math.min(w / network.worldWidth, h / network.worldHeight) * 0.94),
    );
    const tx = Math.round((w - network.worldWidth * scale) / 2);
    const ty = Math.round((h - network.worldHeight * scale) / 2);
    setTransform({ tx, ty, scale });
  }, [network.worldWidth, network.worldHeight]);

  // Fit a specific set of nodes (used for neighborhood isolation auto-centering)
  const fitNodesToViewport = useCallback((targetNodes: readonly SemanticNetworkNode[]) => {
    const el = containerRef.current;
    if (!el || targetNodes.length === 0) return;
    const w = el.clientWidth || 960;
    const h = el.clientHeight || 580;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of targetNodes) {
      const pad = Math.max(44, n.baseRadius + 28);
      if (n.x - pad < minX) minX = n.x - pad;
      if (n.x + pad > maxX) maxX = n.x + pad;
      if (n.y - pad < minY) minY = n.y - pad;
      if (n.y + pad > maxY) maxY = n.y + pad;
    }
    const boxW = Math.max(180, maxX - minX);
    const boxH = Math.max(160, maxY - minY);
    // Reserve bottom space for locked node bar
    const usableH = Math.max(200, h - 84);
    const scale = Math.min(
      1.45,
      Math.max(0.45, Math.min((w - 56) / boxW, (usableH - 36) / boxH)),
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setTransform({
      scale,
      tx: Math.round(w / 2 - cx * scale),
      ty: Math.round(usableH / 2 - cy * scale + 10),
    });
  }, []);

  const maxExamQuestions = useMemo(
    () =>
      Math.max(
        1,
        ...Array.from(importanceMap.values()).map((r) => r.examQuestionCount),
      ),
    [importanceMap],
  );
  const maxDownstream = useMemo(
    () => Math.max(1, ...network.nodes.map((n) => n.downstreamCount)),
    [network.nodes],
  );

  // Parse unified scope dropdown value (topic cluster or course module)
  const parsedScope = useMemo(() => {
    if (scopeFilter.startsWith('cluster:')) {
      return { clusterId: Number(scopeFilter.slice('cluster:'.length)), moduleId: null };
    }
    if (scopeFilter.startsWith('module:')) {
      return { clusterId: null, moduleId: scopeFilter.slice('module:'.length) };
    }
    return { clusterId: null, moduleId: null };
  }, [scopeFilter]);

  // Apply unified global filters + single scope selector (zero duplicate sidebar filters)
  const visibleNodes = useMemo(() => {
    return network.nodes
      .filter((n) => {
        if (filteredConceptIds && !filteredConceptIds.has(n.id)) return false;
        if (parsedScope.clusterId !== null && n.clusterId !== parsedScope.clusterId) {
          return false;
        }
        if (parsedScope.moduleId && n.moduleId !== parsedScope.moduleId) {
          return false;
        }
        return true;
      })
      .map((n) => {
        const ov = nodeOverrides[n.id];
        return ov ? { ...n, x: ov.x, y: ov.y } : n;
      });
  }, [
    network.nodes,
    filteredConceptIds,
    parsedScope,
    nodeOverrides,
  ]);

  const visibleNodeMap = useMemo(
    () => new Map(visibleNodes.map((n) => [n.id, n])),
    [visibleNodes],
  );

  const visibleEdges = useMemo(() => {
    const inView = network.edges.filter(
      (e) =>
        e.weight >= edgeThreshold &&
        visibleNodeMap.has(e.source) &&
        visibleNodeMap.has(e.target),
    );
    // Cap per-node displayed edges at Top-4 to keep VOSviewer aesthetics crisp (no hairball)
    const countByNode = new Map<string, number>();
    const kept: SemanticNetworkEdge[] = [];
    for (const e of inView) {
      const cs = countByNode.get(e.source) ?? 0;
      const ct = countByNode.get(e.target) ?? 0;
      if (cs < 4 || ct < 4) {
        kept.push(e);
        countByNode.set(e.source, cs + 1);
        countByNode.set(e.target, ct + 1);
      }
    }
    return kept;
  }, [network.edges, edgeThreshold, visibleNodeMap]);

  // Strictly locked neighborhood isolation (never drifts on mouse hover!)
  const isolatedSubgraph = useMemo(() => {
    if (!isolateNeighborhood || !lockedId || !visibleNodeMap.has(lockedId)) return null;
    const nodeIds = new Set<string>([lockedId]);
    const edgeKeys = new Set<string>();
    for (const e of visibleEdges) {
      if (e.source === lockedId || e.target === lockedId) {
        nodeIds.add(e.source);
        nodeIds.add(e.target);
        edgeKeys.add(`${e.source}__${e.target}`);
      }
    }
    return { centerId: lockedId, nodeIds, edgeKeys };
  }, [isolateNeighborhood, lockedId, visibleEdges, visibleNodeMap]);

  const displayedNodes = useMemo(
    () =>
      isolatedSubgraph
        ? visibleNodes.filter((n) => isolatedSubgraph.nodeIds.has(n.id))
        : visibleNodes,
    [isolatedSubgraph, visibleNodes],
  );

  const displayedEdges = useMemo(
    () =>
      isolatedSubgraph
        ? visibleEdges.filter((e) => isolatedSubgraph.edgeKeys.has(`${e.source}__${e.target}`))
        : visibleEdges,
    [isolatedSubgraph, visibleEdges],
  );

  const displayedNodesRef = useRef<SemanticNetworkNode[]>(displayedNodes);
  displayedNodesRef.current = displayedNodes;

  // Report live counts and topic cluster options up to unified ConceptGraph header & filter panel
  useEffect(() => {
    if (!onSummaryChange) return;
    onSummaryChange({
      displayedNodes: displayedNodes.length,
      totalNodes: network.nodes.length,
      displayedEdges: displayedEdges.length,
      clusters: network.clusters.map((c) => ({
        id: c.id,
        labelEn: c.labelEn,
        labelZh: c.labelZh,
        count: c.nodeIds.length,
      })),
    });
  }, [
    onSummaryChange,
    displayedNodes.length,
    network.nodes.length,
    displayedEdges.length,
    network.clusters,
  ]);

  const fitViewport = useCallback(() => {
    if (isolatedSubgraph && displayedNodesRef.current.length > 0) {
      fitNodesToViewport(displayedNodesRef.current);
    } else {
      fitFullViewport();
    }
  }, [isolatedSubgraph, fitNodesToViewport, fitFullViewport]);

  // Auto-exit isolation and restore viewport if active filters hide the locked center node
  useEffect(() => {
    if (isolateNeighborhood && lockedId && !visibleNodeMap.has(lockedId)) {
      setIsolateNeighborhood(false);
      setLockedId(null);
      if (preIsolateTransformRef.current) {
        setTransform(preIsolateTransformRef.current);
        preIsolateTransformRef.current = null;
      } else {
        fitFullViewport();
      }
    }
  }, [isolateNeighborhood, lockedId, visibleNodeMap, fitFullViewport]);

  // Auto-fit when layout shell changes (course switch, fullscreen, sidebar toggle) — never overwrites user drag or isolation restore!
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      if (isolatedSubgraph && displayedNodesRef.current.length > 0) {
        fitNodesToViewport(displayedNodesRef.current);
      } else {
        fitFullViewport();
      }
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse.meta.id, isFullscreen, showRankingSidebar]);

  // Auto-center ONLY when entering isolation or switching center inside isolation;
  // exiting isolation cleanly preserves preIsolateTransformRef without fitFullViewport clobbering it!
  const isolatedCenterId = isolatedSubgraph?.centerId ?? null;
  useEffect(() => {
    if (!isolatedCenterId) return;
    const raf = window.requestAnimationFrame(() => {
      if (displayedNodesRef.current.length > 0) {
        fitNodesToViewport(displayedNodesRef.current);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isolatedCenterId, fitNodesToViewport]);

  const handleToggleIsolate = useCallback(() => {
    setIsolateNeighborhood((prev) => {
      if (!prev) {
        if (!preIsolateTransformRef.current) {
          preIsolateTransformRef.current = transform;
        }
        return true;
      }
      if (preIsolateTransformRef.current) {
        setTransform(preIsolateTransformRef.current);
        preIsolateTransformRef.current = null;
      }
      return false;
    });
  }, [transform]);

  const handleExitIsolation = useCallback(() => {
    setIsolateNeighborhood(false);
    if (preIsolateTransformRef.current) {
      setTransform(preIsolateTransformRef.current);
      preIsolateTransformRef.current = null;
    }
  }, []);

  const handleClearLocked = useCallback(() => {
    setLockedId(null);
    setIsolateNeighborhood(false);
    if (preIsolateTransformRef.current) {
      setTransform(preIsolateTransformRef.current);
      preIsolateTransformRef.current = null;
    }
  }, []);

  // Unified graph search query drives BOTH canvas highlight and ranking sidebar list
  const combinedSearchQuery = searchQuery.trim();

  // Build ranked items for the right-side interactive Ranking Sidebar (synced 100% with displayedNodes + search)
  const rankedItems = useMemo(() => {
    const baseItems: BubbleRankedNodeItem[] = displayedNodes.map((node) => {
      const masteryStatus = getConceptStatus(node.id);
      return {
        node,
        importance: importanceMap.get(node.id),
        weakness: personalWeaknessMap.get(node.id),
        masteryStatus,
        masteryScore: masteryToScore(masteryStatus),
      };
    });
    return filterAndSortBubbleRankingItems(baseItems, {
      query: combinedSearchQuery,
      sortBy: rankingSortBy,
      sortDir: rankingSortDir,
    });
  }, [
    displayedNodes,
    getConceptStatus,
    importanceMap,
    personalWeaknessMap,
    combinedSearchQuery,
    rankingSortBy,
    rankingSortDir,
  ]);

  const rankingListView = useListView({
    items: rankedItems,
    initialPageSize: 20,
  });

  // Reset pagination when filter/sort/global concept filter changes
  useEffect(() => {
    rankingListView.resetPaging();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    searchQuery,
    filteredConceptIds,
    scopeFilter,
    rankingSortBy,
    rankingSortDir,
    isolatedSubgraph?.centerId,
  ]);

  // Container-local sidebar scroll helper: adjusts ONLY the ranking list's internal scroll box
  // and NEVER calls Element.scrollIntoView (which scrolls outer document ancestors on < lg / short screens).
  const scrollRowWithinSidebar = useCallback(
    (rowEl: HTMLDivElement | undefined, behavior: ScrollBehavior = 'auto') => {
      const container = sidebarListRef.current;
      if (!rowEl || !container) return;
      if (container.scrollHeight <= container.clientHeight + 1) return;
      const containerRect = container.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      if (rowRect.top < containerRect.top) {
        const targetTop = Math.max(0, container.scrollTop + (rowRect.top - containerRect.top));
        container.scrollTo({ top: targetTop, behavior });
      } else if (rowRect.bottom > containerRect.bottom) {
        const targetTop = Math.min(
          container.scrollHeight - container.clientHeight,
          container.scrollTop + (rowRect.bottom - containerRect.bottom),
        );
        container.scrollTo({ top: targetTop, behavior });
      }
    },
    [],
  );

  // Bidirectional canvas -> sidebar scroll & pagination sync:
  // - Clicking a bubble on canvas flips the sidebar to that node's page and smoothly scrolls inside the sidebar list only.
  // - Hovering a bubble on canvas scrolls its row inside the sidebar list when present on the current page (never jumps outer page scroll).
  useEffect(() => {
    if (!showRankingSidebar || !lockedId || lockOriginRef.current !== 'canvas') return;
    const idx = rankedItems.findIndex((it) => it.node.id === lockedId);
    if (idx < 0) return;
    if (rankingListView.pageSize !== 'all') {
      const targetPage = Math.floor(idx / rankingListView.pageSize) + 1;
      if (targetPage !== rankingListView.page) {
        rankingListView.setPage(targetPage);
      }
    }
    const raf = window.requestAnimationFrame(() => {
      scrollRowWithinSidebar(sidebarRowRefs.current.get(lockedId), 'smooth');
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedId, showRankingSidebar, scrollRowWithinSidebar]);

  useEffect(() => {
    if (!showRankingSidebar || !hoveredId || hoverOriginRef.current !== 'canvas') return;
    scrollRowWithinSidebar(sidebarRowRefs.current.get(hoveredId), 'auto');
  }, [hoveredId, showRankingSidebar, scrollRowWithinSidebar]);

  const activeFocusId = hoveredId ?? lockedId;

  const focusedNeighborhood = useMemo(() => {
    if (!activeFocusId) return null;
    const neighborIds = new Set<string>([activeFocusId]);
    const incidentEdges: SemanticNetworkEdge[] = [];
    for (const e of displayedEdges) {
      if (e.source === activeFocusId) {
        neighborIds.add(e.target);
        incidentEdges.push(e);
      } else if (e.target === activeFocusId) {
        neighborIds.add(e.source);
        incidentEdges.push(e);
      }
    }
    incidentEdges.sort((a, b) => b.weight - a.weight);
    return { neighborIds, incidentEdges };
  }, [activeFocusId, displayedEdges]);

  const getBubbleRadius = useCallback(
    (node: SemanticNetworkNode): number => {
      if (sizeMetric === 'importance') {
        const s = (importanceMap.get(node.id)?.score ?? 50) / 100;
        return 12 + s * 20;
      }
      if (sizeMetric === 'exam_freq') {
        const qc = importanceMap.get(node.id)?.examQuestionCount ?? 0;
        const ratio = Math.log1p(qc) / Math.log1p(maxExamQuestions);
        return 12 + ratio * 21;
      }
      if (sizeMetric === 'weakness') {
        const w = (personalWeaknessMap.get(node.id)?.score ?? 0) / 100;
        return 12 + w * 21;
      }
      if (sizeMetric === 'hub') {
        return 13 + node.hubScore * 19;
      }
      if (sizeMetric === 'gap') {
        const score = masteryToScore(getConceptStatus(node.id));
        const gap = score === 0 ? 0.55 : (6 - score) / 5;
        return 13 + gap * 18;
      }
      const d = node.downstreamCount / maxDownstream;
      return 13 + d * 19;
    },
    [
      sizeMetric,
      importanceMap,
      maxExamQuestions,
      personalWeaknessMap,
      getConceptStatus,
      maxDownstream,
    ],
  );

  const getBubbleColor = (node: SemanticNetworkNode): string => {
    if (colorMetric === 'mastery') {
      const st = getConceptStatus(node.id);
      return isDark ? MASTERY_HEAT_COLORS[st].dark : MASTERY_HEAT_COLORS[st].light;
    }
    if (colorMetric === 'module') {
      const pal = CLUSTER_PALETTE[node.moduleOrder % CLUSTER_PALETTE.length];
      return isDark ? pal.dark : pal.light;
    }
    const pal = CLUSTER_PALETTE[node.clusterId % CLUSTER_PALETTE.length];
    return isDark ? pal.dark : pal.light;
  };

  // Zoom smoothly anchored around viewport center (or cursor point), eliminating top-left drift on +/- buttons
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const py = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    setTransform((prev) => {
      const nextScale = Math.min(2.4, Math.max(0.28, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        tx: px - (px - prev.tx) * ratio,
        ty: py - (py - prev.ty) * ratio,
      };
    });
  }, []);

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

  // Gentle Safe-Viewport Auto-Pan: nudges locked nodes out from behind fixed HUDs without changing zoom
  const nudgeNodeIntoClearViewport = useCallback(
    (node: SemanticNetworkNode) => {
      const el = containerRef.current;
      const vw = el?.clientWidth || viewportSize.w;
      const vh = el?.clientHeight || viewportSize.h;
      const barEl = el?.querySelector('[data-testid="bubble-locked-action-bar"]');
      const measuredBarHeight = barEl
        ? Math.ceil(barEl.getBoundingClientRect().height) + 16
        : undefined;
      const bubbleR = getBubbleRadius(node);
      setTransform((prev) => {
        const nodeScreenX = node.x * prev.scale + prev.tx;
        const nodeScreenY = node.y * prev.scale + prev.ty;
        const nodeBottomExtent = Math.max(24, Math.ceil((bubbleR + 25) * prev.scale));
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
    [viewportSize.w, viewportSize.h, showMinimap, triggerAutoPanTransition, getBubbleRadius],
  );

  // Re-verify safe-pan clearance after GraphLockedNodeBar mounts with its exact rendered height (idempotent)
  useEffect(() => {
    if (!lockedId || isolateNeighborhood) return;
    const node = visibleNodeMap.get(lockedId);
    if (!node) return;
    const raf = window.requestAnimationFrame(() => {
      nudgeNodeIntoClearViewport(node);
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedId, isolateNeighborhood, showMinimap, showRankingSidebar]);

  const handleNonPassiveWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      cancelAutoPanTransition();
      if (wheelMode === 'pan' && !e.ctrlKey && !e.metaKey) {
        setTransform((prev) => ({
          ...prev,
          tx: prev.tx - (e.shiftKey ? e.deltaY : e.deltaX),
          ty: prev.ty - (e.shiftKey ? 0 : e.deltaY),
        }));
        return;
      }
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      zoomAt(factor, e.clientX, e.clientY);
    },
    [wheelMode, zoomAt, cancelAutoPanTransition],
  );

  useNonPassiveWheel(containerRef, handleNonPassiveWheel);

  // Reusable focus-pan helper for both external search jumps and Ranking Sidebar row clicks
  const focusNodeOnCanvas = useCallback(
    (node: SemanticNetworkNode) => {
      setLockedId(node.id);
      // When already isolated, keep preIsolateTransformRef intact and let the isolation effect re-center the new subgraph
      if (isolateNeighborhood) return;
      const el = containerRef.current;
      const w = el?.clientWidth || viewportSize.w;
      const h = el?.clientHeight || viewportSize.h;
      triggerAutoPanTransition();
      setTransform((prev) => {
        const nextScale = Math.max(prev.scale, 1.05);
        const baseTx = Math.round(w / 2 - node.x * nextScale);
        const baseTy = Math.round(h / 2 - node.y * nextScale);
        const { panDeltaX, panDeltaY } = computeGraphHudAvoidance({
          nodeScreenX: node.x * nextScale + baseTx,
          nodeScreenY: node.y * nextScale + baseTy,
          viewportWidth: w,
          viewportHeight: h,
          showMinimap,
        });
        return {
          scale: nextScale,
          tx: baseTx + panDeltaX,
          ty: baseTy + panDeltaY,
        };
      });
    },
    [isolateNeighborhood, viewportSize.w, viewportSize.h, showMinimap, triggerAutoPanTransition],
  );

  // Sync external search Locate jumps cleanly into the bubble canvas
  useEffect(() => {
    if (!focusTarget?.id) return;
    const node = visibleNodeMap.get(focusTarget.id);
    if (!node) return;
    focusNodeOnCanvas(node);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.id, focusTarget?.seq]);

  // Combine global graph searchQuery and Ranking Sidebar live search so BOTH highlight canvas bubbles
  const effectiveSearchQuery = combinedSearchQuery.toLowerCase();
  const searchMatchIdSet = useMemo(() => {
    if (!effectiveSearchQuery) return null;
    const set = new Set<string>();
    for (const n of visibleNodes) {
      if (
        n.titleEn.toLowerCase().includes(effectiveSearchQuery) ||
        n.titleZh.toLowerCase().includes(effectiveSearchQuery) ||
        n.id.toLowerCase().includes(effectiveSearchQuery)
      ) {
        set.add(n.id);
      }
    }
    return set;
  }, [effectiveSearchQuery, visibleNodes]);

  const handlePointerDownCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-bubble-hud="true"], [data-graph-hud="true"]')) return;
    cancelAutoPanTransition();
    suppressNextClickRef.current = false;
    dragRef.current = {
      mode: 'pan',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origTx: transform.tx,
      origTy: transform.ty,
      moved: false,
    };
  };

  const handlePointerDownNode = (e: React.PointerEvent, node: SemanticNetworkNode) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    suppressNextClickRef.current = false;
    dragRef.current = {
      mode: 'node',
      pointerId: e.pointerId,
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    if (drag.mode === 'pan') {
      setTransform((prev) => ({
        ...prev,
        tx: drag.origTx + dx,
        ty: drag.origTy + dy,
      }));
    } else {
      setNodeOverrides((prev) => ({
        ...prev,
        [drag.nodeId]: {
          x: Math.round(drag.origX + dx / transform.scale),
          y: Math.round(drag.origY + dy / transform.scale),
        },
      }));
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (e && drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      suppressNextClickRef.current = true;
    }
    dragRef.current = null;
  };

  // Pinch-to-zoom touch support for tablet / mobile
  const handleTouchStartCanvas = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      dragRef.current = null;
      const [t0, t1] = [e.touches[0], e.touches[1]];
      pinchStateRef.current = {
        dist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
      };
    }
  };

  const handleTouchMoveCanvas = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2 || !pinchStateRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const [t0, t1] = [e.touches[0], e.touches[1]];
    const nextDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    if (pinchStateRef.current.dist > 8 && nextDist > 8) {
      const factor = nextDist / pinchStateRef.current.dist;
      const rect = el.getBoundingClientRect();
      const mx = (t0.clientX + t1.clientX) / 2 - rect.left;
      const my = (t0.clientY + t1.clientY) / 2 - rect.top;
      setTransform((prev) => {
        const nextScale = Math.min(2.4, Math.max(0.28, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          tx: mx - (mx - prev.tx) * ratio,
          ty: my - (my - prev.ty) * ratio,
        };
      });
      pinchStateRef.current = {
        dist: nextDist,
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
      };
    }
  };

  const handleTouchEndCanvas = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  };

  const panFromMinimapEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = minimapRef.current;
    if (!svg) return;
    cancelAutoPanTransition();
    const rect = svg.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const targetWorldX = rx * network.worldWidth;
    const targetWorldY = ry * network.worldHeight;
    setTransform((prev) => ({
      ...prev,
      tx: viewportSize.w / 2 - targetWorldX * prev.scale,
      ty: viewportSize.h / 2 - targetWorldY * prev.scale,
    }));
  };

  // Priority-ordered greedy 2D screen-space AABB collision culling guarantees ZERO overlapping labels
  const visibleLabelIds = useMemo(() => {
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    const allowed = new Set<string>();
    const ranked = [...displayedNodes].sort((a, b) => {
      const aFocus = a.id === activeFocusId ? 3 : focusedNeighborhood?.neighborIds.has(a.id) ? 2 : 0;
      const bFocus = b.id === activeFocusId ? 3 : focusedNeighborhood?.neighborIds.has(b.id) ? 2 : 0;
      if (aFocus !== bFocus) return bFocus - aFocus;
      const aImp = importanceMap.get(a.id)?.score ?? 0;
      const bImp = importanceMap.get(b.id)?.score ?? 0;
      if (bImp !== aImp) return bImp - aImp;
      if (b.hubScore !== a.hubScore) return b.hubScore - a.hubScore;
      return a.id.localeCompare(b.id);
    });

    for (const node of ranked) {
      const isFocused = node.id === activeFocusId;
      const isNeighbor = focusedNeighborhood?.neighborIds.has(node.id) ?? false;
      const isDimmed = !isolatedSubgraph && focusedNeighborhood !== null && !isNeighbor;
      if (isDimmed) continue;

      const r = getBubbleRadius(node);
      const labelText = isEn ? node.titleEn : node.titleZh;
      const shortLabel = labelText.length > 14 ? `${labelText.slice(0, 13)}…` : labelText;
      const fontSizeWorld = isFocused ? 12 : 10.5;
      const sx = transform.tx + node.x * transform.scale;
      const sy = transform.ty + (node.y + r + 13) * transform.scale;
      const { halfW, h } = estimateLabelScreenMetrics(shortLabel, fontSizeWorld, transform.scale);
      const box = {
        left: sx - halfW,
        right: sx + halfW,
        top: sy - h * 0.85,
        bottom: sy + h * 0.25,
      };

      if (!isFocused && !isolatedSubgraph) {
        let collides = false;
        for (let i = 0; i < placed.length; i++) {
          const p = placed[i];
          if (box.left < p.right && box.right > p.left && box.top < p.bottom && box.bottom > p.top) {
            collides = true;
            break;
          }
        }
        if (collides) continue;
      }

      placed.push(box);
      allowed.add(node.id);
    }
    return allowed;
  }, [
    displayedNodes,
    isolatedSubgraph,
    activeFocusId,
    focusedNeighborhood,
    importanceMap,
    transform.tx,
    transform.ty,
    transform.scale,
    isEn,
    getBubbleRadius,
  ]);

  const lockedNode = lockedId ? visibleNodeMap.get(lockedId) ?? null : null;
  const lockedTopNeighbors = useMemo(() => {
    if (!lockedId) return [];
    const list: Array<{ node: SemanticNetworkNode; edge: SemanticNetworkEdge }> = [];
    for (const e of visibleEdges) {
      const otherId = e.source === lockedId ? e.target : e.target === lockedId ? e.source : null;
      if (!otherId) continue;
      const otherNode = visibleNodeMap.get(otherId);
      if (otherNode) list.push({ node: otherNode, edge: e });
    }
    return list.sort((a, b) => b.edge.weight - a.edge.weight).slice(0, 4);
  }, [lockedId, visibleEdges, visibleNodeMap]);

  const handleAskAiExplainCluster = (targetNode?: SemanticNetworkNode) => {
    const base = targetNode ?? lockedNode;
    if (!base) return;
    const neighborIds = targetNode
      ? visibleEdges
          .filter((e) => e.source === base.id || e.target === base.id)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 4)
          .map((e) => (e.source === base.id ? e.target : e.source))
      : lockedTopNeighbors.map((n) => n.node.id);
    const pinIds = [base.id, ...neighborIds];
    const names = pinIds
      .map((cid) => {
        const rec = activeCourse.concepts[cid];
        return rec ? pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, rec.concept.titleZh) : cid;
      })
      .join(' / ');
    openAiTutor({
      conceptId: base.id,
      conceptIds: pinIds,
      sourceLabel: isEn ? `Cluster: ${base.titleEn}` : `语义星团：${base.titleZh}`,
      promptPreset: isEn
        ? `Explain how "${base.titleEn}" connects to its top related concepts (${names}), contrasting their core roles and exam boundaries.`
        : `请以「${base.titleZh}」为核心，把这组强关联知识星团（${names}）串讲清楚：它们之间是什么演进/对比关系？考试如何区分？`,
      promptModeId: 'exam_trap',
      autoSubmit: false,
      startNewThread: true,
    });
  };

  const hoveredNode = hoveredId ? visibleNodeMap.get(hoveredId) ?? null : null;
  const hoveredImp = hoveredNode ? importanceMap.get(hoveredNode.id) : undefined;
  const hoveredWeak = hoveredNode ? personalWeaknessMap.get(hoveredNode.id) : undefined;

  const rankingSidebarNode = showRankingSidebar ? (
    <aside
      data-testid="bubble-ranking-sidebar"
      aria-label={isEn ? 'Concept importance ranking sidebar' : '知识点重要度交互排行榜'}
      className={cn(
        'flex w-full flex-col overflow-hidden bg-surface text-xs lg:w-[340px] lg:shrink-0',
        isFullscreen ? 'h-[280px] max-h-[38vh] lg:h-full lg:max-h-none min-h-0' : 'h-[440px] sm:h-[480px] lg:h-[580px]',
      )}
    >
      {/* Sidebar Header (single-entry design: zero duplicate filters/search/reset controls) */}
      <div className="flex items-center justify-between gap-2 border-b border-border/75 px-3 py-2.5">
        <div className="min-w-0">
          <div className="font-semibold text-foreground truncate">
            {isEn ? 'Importance & Exam Ranking' : '知识点重要度排行'}
          </div>
          <div className="text-[10.5px] text-muted-foreground tabular-nums">
            {isEn
              ? `${rankedItems.length} shown · ${network.nodes.length} total`
              : `当前展示 ${rankedItems.length} / 共 ${network.nodes.length} 项`}
          </div>
        </div>
      </div>

      {/* Isolation Sync Banner */}
      {isolatedSubgraph && lockedNode && (
        <div
          data-testid="bubble-isolate-banner"
          className="flex items-center justify-between gap-2 border-b border-primary/25 bg-primary-soft/40 px-3 py-1.5 text-[11px]"
        >
          <span className="truncate text-foreground">
            {isEn
              ? `Neighbors of "${lockedNode.titleEn}" (${Math.max(0, isolatedSubgraph.nodeIds.size - 1)})`
              : `当前仅看「${lockedNode.titleZh}」的 ${Math.max(0, isolatedSubgraph.nodeIds.size - 1)} 个近邻`}
          </span>
          <button
            type="button"
            data-testid="bubble-isolate-restore-btn"
            onClick={handleExitIsolation}
            className="shrink-0 font-semibold text-primary underline underline-offset-2 hover:opacity-80 cursor-pointer"
          >
            {isEn ? 'Full graph' : '恢复全图'}
          </button>
        </div>
      )}

      {/* Multi-Metric Sort Bar */}
      <div className="flex items-center justify-between gap-1.5 border-b border-border/75 bg-surface-subtle/35 px-3 py-1.5">
        <div className="inline-flex min-w-0 flex-1 items-center gap-1.5">
          <span className="shrink-0 text-[10.5px] font-medium text-muted-foreground">
            {isEn ? 'Sort' : '排序'}
          </span>
          <UnifiedSelect<BubbleRankingSortKey>
            data-testid="bubble-ranking-sort"
            size="2xs"
            ariaLabel={isEn ? 'Ranking sort dimension' : '排行榜排序维度'}
            value={rankingSortBy}
            onChange={(next) => {
              setRankingSortBy(next);
              setRankingSortDir(next === 'mastery' ? 'asc' : 'desc');
            }}
            className="min-w-0 flex-1"
            preferredPopoverWidth={210}
            options={[
              {
                value: 'importance',
                label: isEn ? 'Importance Score (0–100)' : '量化重要度（0–100）',
              },
              {
                value: 'exam_freq',
                disabled: !hasCourseExams,
                label: isEn
                  ? hasCourseExams
                    ? 'Exam Frequency (Questions)'
                    : 'Exam Frequency (No exams)'
                  : hasCourseExams
                    ? '模拟卷考频（出题数）'
                    : '模拟卷考频（本课无试卷）',
              },
              {
                value: 'weakness',
                label: isEn ? 'Personal Weakness Heat' : '个人薄弱热度',
              },
              {
                value: 'hub',
                label: isEn ? 'Connection Centrality / Unlocks' : '关联中心度 / 下游带动',
              },
              {
                value: 'mastery',
                label: isEn ? 'Mastery (Weakest First)' : '掌握度（薄弱优先）',
              },
            ]}
          />
        </div>

        <button
          type="button"
          data-testid="bubble-ranking-dir-btn"
          onClick={() => setRankingSortDir(rankingSortDir === 'desc' ? 'asc' : 'desc')}
          title={rankingSortDir === 'desc' ? (isEn ? 'Descending' : '降序') : isEn ? 'Ascending' : '升序'}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {rankingSortDir === 'desc' ? (
            <ArrowDownWideNarrow className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <ArrowUpNarrowWide className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>
      </div>

      {/* Scrollable Ranked Concept Rows */}
      <div
        ref={sidebarListRef}
        className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/60 sk-scroll-pane"
      >
        {rankingListView.pageItems.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground space-y-2">
            <p className="text-xs">
              {isEn ? 'No concepts match the current graph filters.' : '当前筛选条件下暂无匹配知识点。'}
            </p>
          </div>
        ) : (
          rankingListView.pageItems.map((item, idx) => {
            const rank = rankingListView.startIndex + idx + 1;
            const imp = item.importance;
            const tierMeta = imp ? IMPORTANCE_TIER_META[imp.tier] : IMPORTANCE_TIER_META.B;
            const isHoveredRow = hoveredId === item.node.id;
            const isLockedRow = lockedId === item.node.id;
            const masteryMeta = MASTERY_STATUS_META[item.masteryStatus];

            return (
              <div
                key={item.node.id}
                ref={(el) => {
                  if (el) sidebarRowRefs.current.set(item.node.id, el);
                  else sidebarRowRefs.current.delete(item.node.id);
                }}
                data-testid={`bubble-ranking-row-${item.node.id}`}
                data-highlighted={isHoveredRow || isLockedRow ? 'true' : 'false'}
                onMouseEnter={() => {
                  hoverOriginRef.current = 'sidebar';
                  setHoveredId(item.node.id);
                }}
                onMouseLeave={() => {
                  if (hoverOriginRef.current === 'sidebar') hoverOriginRef.current = null;
                  setHoveredId((prev) => (prev === item.node.id ? null : prev));
                }}
                onClick={() => {
                  lockOriginRef.current = 'sidebar';
                  focusNodeOnCanvas(item.node);
                }}
                className={cn(
                  'group flex items-start gap-2 px-3 py-2 transition-colors cursor-pointer border-l-2',
                  isLockedRow
                    ? 'border-l-primary bg-primary-soft/35'
                    : isHoveredRow
                      ? 'border-l-primary/70 bg-surface-subtle/80'
                      : 'border-l-transparent hover:bg-surface-subtle/55',
                )}
              >
                <span className="mt-0.5 w-6 shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  #{rank}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums',
                        tierMeta.pillClass,
                      )}
                    >
                      {imp ? `${imp.tier}·${imp.score}` : 'B'}
                    </span>
                    <span
                      className="truncate text-[12px] font-medium text-foreground"
                      title={`${item.node.titleEn} · ${item.node.titleZh}`}
                    >
                      {isEn ? item.node.titleEn : item.node.titleZh}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                    {hasCourseExams && (
                      <span
                        className={cn(
                          (imp?.examQuestionCount ?? 0) > 0 && 'text-foreground/85 font-medium',
                        )}
                      >
                        {isEn
                          ? `Exam ${imp?.examQuestionCount ?? 0}Q`
                          : `考频 ${imp?.examQuestionCount ?? 0} 题`}
                      </span>
                    )}
                    <span>
                      {isEn
                        ? `Unlocks +${item.node.downstreamCount}`
                        : `解锁 +${item.node.downstreamCount}`}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-1.5 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: masteryMeta.ringCssVar }}
                      />
                      <span>{masteryMeta.compactBadgeLabel}</span>
                    </span>
                    {(item.weakness?.score ?? 0) > 0 && (
                      <span className="text-sem-warn font-medium">
                        {isEn ? `Weak ${item.weakness!.score}` : `薄弱 ${item.weakness!.score}`}
                      </span>
                    )}
                  </div>
                </div>

                {/* Compact Direct Action Buttons (Inspect Card / Module / Ask AI) */}
                <div
                  className={cn(
                    'flex shrink-0 items-center gap-0.5 transition-opacity',
                    isHoveredRow || isLockedRow
                      ? 'opacity-100'
                      : 'opacity-45 group-hover:opacity-100',
                  )}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    data-testid={`bubble-ranking-card-${item.node.id}`}
                    title={isEn ? 'Inspect concept card' : '预览知识卡'}
                    onClick={() => openConceptDrawer(item.node.id)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                  >
                    <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    data-testid={`bubble-ranking-jump-${item.node.id}`}
                    title={isEn ? 'Jump to chapter' : '跳转所属章节'}
                    onClick={() =>
                      navigate({
                        view: 'module',
                        moduleId: item.node.moduleId,
                        anchor: `concept-${item.node.id}`,
                      })
                    }
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    data-testid={`bubble-ranking-ai-${item.node.id}`}
                    title={isEn ? 'Ask AI Tutor' : 'AI 关联提问'}
                    onClick={() => handleAskAiExplainCluster(item.node)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-primary-soft/50 hover:text-primary cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Zero Silent Truncation Pagination Bar (20 / 50 / All) */}
      <ListPaginationBar
        testId="bubble-ranking-pagination"
        totalItems={rankingListView.filteredCount}
        page={rankingListView.page}
        totalPages={rankingListView.totalPages}
        pageSize={rankingListView.pageSize}
        startIndex={rankingListView.startIndex}
        endIndex={rankingListView.endIndex}
        onPageChange={rankingListView.setPage}
        onPageSizeChange={rankingListView.setPageSize}
        pageSizeOptions={[20, 50, 'all']}
        hideThreshold={20}
        className="px-3 py-2 bg-surface-subtle/30"
      />
    </aside>
  ) : null;

  return (
    <GraphViewportShell
      testId="semantic-bubble-graph"
      isFullscreen={isFullscreen}
      externalFullscreen={externalFullscreen}
      onToggleFullscreen={handleToggleFullscreen}
      onExitFullscreen={handleExitFullscreen}
      canExitFullscreenOnEscape={!lockedId && !isolateNeighborhood}
      scale={transform.scale}
      onZoomIn={() => zoomAt(1.2)}
      onZoomOut={() => zoomAt(1 / 1.2)}
      onReset100={() => {
        const el = containerRef.current;
        const w = el?.clientWidth || viewportSize.w;
        const h = el?.clientHeight || viewportSize.h;
        setTransform({
          scale: 1,
          tx: Math.round((w - network.worldWidth) / 2),
          ty: Math.round((h - network.worldHeight) / 2),
        });
      }}
      onFitView={fitViewport}
      onResetLayout={() => {
        setNodeOverrides({});
        preIsolateTransformRef.current = null;
        setIsolateNeighborhood(false);
        fitFullViewport();
      }}
      wheelMode={wheelMode}
      onToggleWheelMode={() => setWheelMode((m) => (m === 'zoom' ? 'pan' : 'zoom'))}
      showMinimap={showMinimap}
      onShowMinimap={() => setShowMinimap(true)}
      infoViewKey="cluster"
      infoViewLabel={isEn ? 'Semantic Bubble Network' : '语义关联气泡网'}
      infoTitle={
        isEn
          ? 'Semantic Bubble Network · Guide'
          : '语义关联气泡网 · 使用指南'
      }
      infoContent={
        <GraphGuideContent
          guide={
            isEn
              ? {
                  tabKey: 'cluster',
                  tabLabel: 'Semantic Bubble Network',
                  what: 'Maps every course concept as a weighted bubble network across chapter boundaries, encoding exam weight, personal weakness, centrality, and semantic link strength in one canvas.',
                  outcome:
                    'Spot high-yield hub concepts, cross-chapter confusable pairs, and personal weak hotspots at a glance so you connect ideas instead of memorizing isolated definitions.',
                  how: [
                    'Switch Bubble Size (Importance, Exam Frequency, Personal Weakness, Centrality, Mastery Gap, or Downstream Impact) and Bubble Color (Auto Topic Clusters, Chapter, or 1–5 Mastery) in the top bar; slide Link Threshold right to keep only the strongest links.',
                    'Click any bubble to lock it and inspect its bottom action bar; click Neighbors only to isolate its immediate semantic cluster (click Show Full Graph or press Esc to return).',
                    'Double-click a bubble or click Preview Card to open full notes, or click Ask AI to have the tutor contrast it with its top linked peers.',
                    'Use the top-right toolbar to zoom, toggle wheel mode, fit view, reset layout, or go fullscreen; click or drag the bottom-right minimap to jump across clusters.',
                  ],
                  details: [
                    {
                      heading: '6 Bubble Size Metrics',
                      items: [
                        {
                          label: 'Importance Score (0–100, default)',
                          description:
                            'Objective exam weight combining syllabus priority, mock exam coverage, connection centrality, and prerequisite depth.',
                        },
                        {
                          label: 'Exam Frequency',
                          description: 'Number of linked practice and mock exam questions.',
                        },
                        {
                          label: 'Personal Weakness Heat',
                          description:
                            'Combines your mistakes, flashcard lapses, low mastery ratings, and frequent AI asks.',
                        },
                        {
                          label: 'Connection Centrality',
                          description:
                            'How densely a concept bridges other concepts across the entire course.',
                        },
                        {
                          label: 'Mastery Gap',
                          description:
                            'Larger bubbles highlight concepts with lower self-rated mastery (1–5).',
                        },
                        {
                          label: 'Downstream Unlock Impact',
                          description:
                            'How many follow-up concepts depend on mastering this one first.',
                        },
                      ],
                    },
                    {
                      heading: 'S–D Tier Scale & Link Strength (0%–100%)',
                      items: [
                        {
                          label: 'S–D Tiers',
                          description:
                            'S (≥80 Must-know), A (65–79 High-yield), B (45–64 Core), C (25–44 Supporting), D (<25 Background).',
                        },
                        {
                          label: 'Link Strength (0%–100%)',
                          description:
                            'Weighted score from direct prerequisites/contrasts, shared comparison tables, worked examples, co-occurring exam questions, shared foundations, and semantic similarity.',
                        },
                      ],
                    },
                  ],
                  tips: [
                    'Desktop: drag blank canvas to pan, drag an individual bubble to rearrange, scroll to zoom; in Neighbors only mode, blank canvas clicks never exit isolation accidentally.',
                    'Tablet / Mobile: pinch with two fingers to zoom, drag with one finger to pan, tap a bubble and press Preview Card in the bottom bar.',
                  ],
                }
              : {
                  tabKey: 'cluster',
                  tabLabel: '语义关联气泡网',
                  what: '打破线性章节边界，用气泡大小、主题配色与加权连线全景呈现全课概念之间的语义关联与考频权重网络。',
                  outcome:
                    '一眼识别「考频最高、关联最密或个人最薄弱」的核心枢纽考点与跨章易混概念对，用结构化联想替代孤立死记。',
                  how: [
                    '在顶部工具条切换「气泡大小」（量化重要度 / 模拟卷考频 / 个人薄弱热度 / 关联中心度 / 掌握缺口 / 下游带动）与「气泡颜色」（自动主题分组 / 所属章节 / 1–5 掌握度），向右拖动「关联阈值」滑块可仅保留更强关联。',
                    '单击任意气泡锁定并展开底部固定操作栏，点击「仅看近邻」专注聚焦其直接关联圈（近邻模式下点空白不会误退，点「恢复全图」或按 Esc 返回）。',
                    '双击气泡或点底部「预览知识卡」展开正文，点击「AI 关联提问」让 AI 串讲它与周围强关联考点的联系与辨析。',
                    '右上角工具栏随时缩放、切换滚轮缩放/平移、全览、重置布局与全屏；拖拽空白处平移、拖拽单个气泡微调排版，或点击/拖动右下角缩略图快速跳转。',
                  ],
                  details: [
                    {
                      heading: '6 种气泡大小口径',
                      items: [
                        {
                          label: '量化重要度（0–100，默认）',
                          description:
                            '综合大纲优先级、模拟卷出现频次、关联中心度与知识链深度算出的客观重要度。',
                        },
                        {
                          label: '模拟卷出题数',
                          description: '该知识点在课程模拟卷与练习题中被考到的题目数量。',
                        },
                        {
                          label: '个人薄弱热度',
                          description:
                            '结合你的错题、闪卡遗忘、低熟练度评分与高频追问计算的个人薄弱信号。',
                        },
                        {
                          label: '关联中心度',
                          description:
                            '与全课其他知识点相互连接的紧密程度，越大说明越是承上启下的核心枢纽。',
                        },
                        {
                          label: '掌握度缺口',
                          description: '按你当前的 1–5 分自评计算，尚未吃透的考点气泡更大。',
                        },
                        {
                          label: '下游带动数',
                          description:
                            '学会它之后能直接或间接解锁的后续知识点数量，越大说明越值得优先打牢。',
                        },
                      ],
                    },
                    {
                      heading: 'S–D 五档标尺与关联度（0%–100%）',
                      items: [
                        {
                          label: 'S–D 五档重要度',
                          description:
                            'S（≥80 必考重中之重）、A（65–79 高频核心）、B（45–64 常规重点）、C（25–44 辅助延伸）、D（<25 背景了解）。',
                        },
                        {
                          label: '关联度 0%–100%',
                          description:
                            '综合先修依赖、易混对比、同对比表/同例题/同考题共现、共同前置基础与文本语义相似度计算得出。',
                        },
                      ],
                    },
                  ],
                  tips: [
                    '电脑端：拖拽空白平移、拖拽单气泡微调、滚轮缩放；全屏时按 Esc 会先取消节点锁定/近邻，再按一次才退出全屏。',
                    '平板 / 手机端：双指捏合缩放、单指拖拽平移；轻点气泡后直接点底部「预览知识卡」即可查看正文，无需双击。',
                  ],
                }
          }
        />
      }
      sidebar={rankingSidebarNode}
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Bubble Size' : '气泡大小'}
              </span>
              <UnifiedSelect<BubbleSizeMetric>
                data-testid="bubble-size-select"
                size="xs"
                ariaLabel={isEn ? 'Bubble size metric' : '气泡大小映射指标'}
                value={sizeMetric}
                onChange={setSizeMetric}
                preferredPopoverWidth={228}
                triggerClassName="bg-background"
                options={[
                  {
                    value: 'importance',
                    label: isEn ? 'Importance Score (0–100)' : '量化重要度（0–100，默认）',
                  },
                  {
                    value: 'exam_freq',
                    disabled: !hasCourseExams,
                    label: isEn
                      ? hasCourseExams
                        ? 'Exam Frequency (Questions)'
                        : 'Exam Frequency (No exams)'
                      : hasCourseExams
                        ? '模拟卷考频（出题数）'
                        : '模拟卷考频（本课无试卷）',
                  },
                  {
                    value: 'weakness',
                    label: isEn ? 'Personal Weakness Heat' : '个人薄弱热度（错题/遗忘）',
                  },
                  { value: 'hub', label: isEn ? 'Connection Centrality' : '关联中心度' },
                  { value: 'gap', label: isEn ? 'Mastery Gap' : '掌握度缺口' },
                  { value: 'downstream', label: isEn ? 'Downstream Unlock Impact' : '下游带动数' },
                ]}
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Bubble Color' : '气泡颜色'}
              </span>
              <UnifiedSelect<BubbleColorMetric>
                data-testid="bubble-color-select"
                size="xs"
                ariaLabel={isEn ? 'Bubble color metric' : '气泡颜色映射维度'}
                value={colorMetric}
                onChange={setColorMetric}
                preferredPopoverWidth={172}
                triggerClassName="bg-background"
                options={[
                  { value: 'cluster', label: isEn ? 'Auto Topic Clusters' : '自动主题分组' },
                  { value: 'module', label: isEn ? 'Course Chapter' : '所属章节' },
                  { value: 'mastery', label: isEn ? '1–5 Mastery Scale' : '1–5 掌握度热力' },
                ]}
              />
            </div>

            <label className="inline-flex items-center gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Link Threshold' : '关联阈值'}
              </span>
              <input
                type="range"
                data-testid="bubble-threshold-slider"
                min={0.14}
                max={0.72}
                step={0.02}
                value={edgeThreshold}
                onChange={(e) => setEdgeThreshold(Number(e.target.value))}
                className="h-1.5 w-24 accent-primary cursor-pointer"
              />
              <span className="w-9 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {Math.round(edgeThreshold * 100)}%
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
            {network.cycles.length > 0 && (
              <span
                data-testid="bubble-cycle-badge"
                title={
                  isEn
                    ? `Detected ${network.cycles.length} circular prerequisite loop(s): ${network.cycles.map((c) => c.join(' -> ')).join('; ')}`
                    : `检测到 ${network.cycles.length} 处知识点循环依赖：${network.cycles.map((c) => c.join(' -> ')).join('；')}`
                }
                className="inline-flex items-center gap-1 rounded-md border border-sem-warn/45 bg-sem-warn-soft/50 px-1.5 py-0.5 text-[10.5px] font-medium text-sem-warn"
              >
                <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `${network.cycles.length} loop${network.cycles.length > 1 ? 's' : ''}`
                    : `${network.cycles.length} 处循环依赖`}
                </span>
              </span>
            )}
            <span>
              {isEn
                ? `${displayedNodes.length} bubbles · ${displayedEdges.length} links · ${network.clusters.length} groups`
                : `${displayedNodes.length} 气泡 · ${displayedEdges.length} 关联 · ${network.clusters.length} 主题组`}
            </span>
            <Button
              type="button"
              size="xs"
              variant={showRankingSidebar ? 'soft' : 'outline'}
              data-testid="bubble-toggle-ranking-btn"
              onClick={toggleRankingSidebar}
              className="h-7 px-2 text-[11px]"
            >
              {showRankingSidebar ? (
                <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{isEn ? (showRankingSidebar ? 'Hide Ranking' : 'Show Ranking') : showRankingSidebar ? '收起排行' : '展开排行'}</span>
            </Button>
          </div>
        </div>
      }
    >
      {/* Interactive Semantic Bubble SVG Canvas (Non-passive wheel bound via useNonPassiveWheel) */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDownCanvas}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onTouchStart={handleTouchStartCanvas}
        onTouchMove={handleTouchMoveCanvas}
        onTouchEnd={handleTouchEndCanvas}
        onClick={(e) => {
          if ((e.target as HTMLElement | null)?.closest('[data-graph-hud="true"], [data-bubble-hud="true"]')) {
            return;
          }
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          // In neighborhood-only isolation mode, blank canvas clicks stay NO-OP to prevent drag misfires
          if (isolateNeighborhood) {
            return;
          }
          handleClearLocked();
        }}
        className={cn(
          'relative w-full overflow-hidden bg-surface-subtle/35 select-none touch-none',
          isFullscreen ? 'flex-1 min-h-0' : 'h-[440px] sm:h-[580px]',
        )}
      >
        <svg
          data-testid="semantic-bubble-svg"
          className="h-full w-full cursor-grab active:cursor-grabbing"
        >
          <g
            style={{
              transform: `translate(${transform.tx}px, ${transform.ty}px) scale(${transform.scale})`,
              transformOrigin: '0 0',
              transformBox: 'view-box',
              transition: autoPanActive
                ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
                : undefined,
            }}
          >
            {/* Soft Translucent Cluster Halos & Watermark Labels (hidden cleanly in neighborhood isolation mode) */}
            {colorMetric === 'cluster' &&
              !isolatedSubgraph &&
              network.clusters.map((cluster) => {
                const fill = isDark ? cluster.darkColorHex : cluster.colorHex;
                const dimmed =
                  focusedNeighborhood !== null &&
                  !cluster.nodeIds.some((id) => focusedNeighborhood.neighborIds.has(id));
                return (
                  <g
                    key={`cluster-${cluster.id}`}
                    style={{ opacity: dimmed ? 0.14 : 0.9, transition: 'opacity 180ms ease' }}
                  >
                    <circle
                      cx={cluster.cx}
                      cy={cluster.cy}
                      r={cluster.radius}
                      fill={fill}
                      fillOpacity={isDark ? 0.08 : 0.07}
                      stroke={fill}
                      strokeOpacity={0.22}
                      strokeDasharray="5 5"
                      strokeWidth={1.2}
                    />
                    <text
                      x={cluster.cx}
                      y={cluster.cy - cluster.radius + 18}
                      textAnchor="middle"
                      fill={fill}
                      fillOpacity={0.78}
                      fontSize={12}
                      fontWeight={600}
                      className="pointer-events-none select-none"
                    >
                      {isEn ? cluster.labelEn : cluster.labelZh}
                    </text>
                  </g>
                );
              })}

            {/* Curved Weighted Semantic Links */}
            {displayedEdges.map((edge) => {
              const s = visibleNodeMap.get(edge.source);
              const t = visibleNodeMap.get(edge.target);
              if (!s || !t) return null;
              const isHighlighted =
                isolatedSubgraph !== null ||
                (focusedNeighborhood !== null &&
                  (edge.source === activeFocusId || edge.target === activeFocusId));
              const isDimmed = !isolatedSubgraph && focusedNeighborhood !== null && !isHighlighted;
              const midX = (s.x + t.x) / 2;
              const midY = (s.y + t.y) / 2;
              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const ctrlX = midX - dy * 0.1;
              const ctrlY = midY + dx * 0.1;
              const strokeColor = isHighlighted
                ? getBubbleColor(s)
                : isDark
                  ? '#94A3B8'
                  : '#64748B';
              return (
                <path
                  key={`${edge.source}__${edge.target}`}
                  d={`M ${s.x} ${s.y} Q ${ctrlX} ${ctrlY} ${t.x} ${t.y}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isHighlighted ? 1.8 + edge.weight * 3.2 : 0.9 + edge.weight * 2.2}
                  strokeOpacity={isDimmed ? 0.06 : isHighlighted ? 0.85 : 0.25 + edge.weight * 0.3}
                  className="pointer-events-none transition-opacity duration-150"
                />
              );
            })}

            {/* Semantic Bubbles + Crisp Collision-Free Labels */}
            {displayedNodes.map((node) => {
              const r = getBubbleRadius(node);
              const fill = getBubbleColor(node);
              const isFocused = node.id === activeFocusId;
              const isNeighbor = focusedNeighborhood?.neighborIds.has(node.id) ?? false;
              const isSearchHit = searchMatchIdSet?.has(node.id) ?? false;
              const isDimmed =
                (!isolatedSubgraph && focusedNeighborhood !== null && !isNeighbor) ||
                (searchMatchIdSet !== null && !isSearchHit);
              const showLabel = visibleLabelIds.has(node.id) || isSearchHit || Boolean(isolatedSubgraph);
              const labelText = isEn ? node.titleEn : node.titleZh;
              const shortLabel = labelText.length > 14 ? `${labelText.slice(0, 13)}…` : labelText;

              return (
                <g
                  key={node.id}
                  data-testid={`bubble-node-${node.id}`}
                  transform={`translate(${node.x}, ${node.y})`}
                  style={{ opacity: isDimmed ? 0.15 : 1, transition: 'opacity 160ms ease' }}
                  onPointerEnter={() => {
                    hoverOriginRef.current = 'canvas';
                    setHoveredId(node.id);
                  }}
                  onPointerLeave={() => {
                    if (hoverOriginRef.current === 'canvas') hoverOriginRef.current = null;
                    setHoveredId((prev) => (prev === node.id ? null : prev));
                  }}
                  onPointerDown={(e) => handlePointerDownNode(e, node)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false;
                      return;
                    }
                    lockOriginRef.current = 'canvas';
                    if (isolateNeighborhood) {
                      // Clicking another neighbor inside isolation keeps preIsolateTransformRef and re-centers;
                      // clicking the locked center node stays focused (explicit Show Full Graph / Esc exits isolation).
                      if (lockedId !== node.id) {
                        setLockedId(node.id);
                      }
                      return;
                    }
                    const nextLocked = lockedId === node.id ? null : node.id;
                    setLockedId(nextLocked);
                    if (nextLocked) {
                      nudgeNodeIntoClearViewport(node);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openConceptDrawer(node.id);
                  }}
                  className="cursor-pointer"
                >
                  {isFocused && (
                    <circle
                      r={r + 6}
                      fill="none"
                      stroke={fill}
                      strokeWidth={2}
                      strokeOpacity={0.65}
                    />
                  )}
                  <circle
                    r={r}
                    fill={fill}
                    fillOpacity={isDark ? 0.85 : 0.88}
                    stroke="var(--background)"
                    strokeWidth={isFocused ? 2.6 : 1.8}
                  />
                  {showLabel && (
                    <text
                      y={r + 13}
                      textAnchor="middle"
                      fontSize={isFocused ? 12 : 10.5}
                      fontWeight={isFocused ? 700 : 500}
                      fill="var(--foreground)"
                      stroke="var(--background)"
                      strokeWidth={3}
                      paintOrder="stroke"
                      className="pointer-events-none select-none"
                    >
                      {shortLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {/* Interactive Overview Minimap (Seated flush in bottom-right corner now that zoom toolbar lives at top-right) */}
        {showMinimap && displayedNodes.length > 0 && (
          <div
            data-testid="bubble-minimap"
            data-bubble-hud="true"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="hidden sm:block absolute bottom-3 right-3 z-10 overflow-hidden rounded-xl border border-border bg-surface/94 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border/75 px-2 py-1 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapIcon className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Minimap' : '缩略图'}
              </span>
              <button
                type="button"
                onClick={() => setShowMinimap(false)}
                aria-label={isEn ? 'Hide minimap' : '收起缩略图'}
                className="hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
            <svg
              ref={minimapRef}
              width={168}
              height={104}
              viewBox={`0 0 ${network.worldWidth} ${network.worldHeight}`}
              className="block cursor-crosshair bg-surface-subtle/40"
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
            >
              {displayedNodes.map((n) => (
                <circle
                  key={`mm-${n.id}`}
                  cx={n.x}
                  cy={n.y}
                  r={Math.max(9, n.baseRadius * 0.65)}
                  fill={getBubbleColor(n)}
                  fillOpacity={0.78}
                />
              ))}
              <rect
                x={Math.max(0, -transform.tx / transform.scale)}
                y={Math.max(0, -transform.ty / transform.scale)}
                width={Math.min(network.worldWidth, viewportSize.w / transform.scale)}
                height={Math.min(network.worldHeight, viewportSize.h / transform.scale)}
                fill="var(--primary)"
                fillOpacity={0.12}
                stroke="var(--primary)"
                strokeWidth={Math.max(6, network.worldWidth * 0.006)}
                rx={12}
              />
            </svg>
          </div>
        )}

        {/* Enriched Hover Evidence Tooltip (Anchored dynamically from measured canvas width so it NEVER collides with top-right zoom toolbar) */}
        {hoveredNode && focusedNeighborhood && (
          <div
            data-testid="bubble-hover-tooltip"
            data-bubble-hud="true"
            className={cn(
              'pointer-events-none absolute left-3 z-20 rounded-xl border border-border-strong bg-surface/96 p-2.5 text-xs shadow-xl backdrop-blur-md space-y-1.5',
              viewportSize.w >= 780
                ? 'top-3 max-w-[min(330px,calc(100%-26.5rem))]'
                : 'top-14 max-w-[min(320px,calc(100%-1.5rem))]',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-foreground leading-snug">
                {isEn ? hoveredNode.titleEn : hoveredNode.titleZh}
              </div>
              {hoveredImp && (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center rounded border px-1.5 py-0.2 font-mono text-[10.5px] font-semibold tabular-nums',
                    IMPORTANCE_TIER_META[hoveredImp.tier].pillClass,
                  )}
                >
                  {hoveredImp.tier} · {hoveredImp.score}/100
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted-foreground tabular-nums">
              <span>
                {isEn
                  ? `M${hoveredNode.moduleOrder} · ${focusedNeighborhood.incidentEdges.length} links`
                  : `第 ${hoveredNode.moduleOrder} 章 · ${focusedNeighborhood.incidentEdges.length} 条关联`}
              </span>
              {hoveredImp?.hasExams && (
                <span className="font-medium text-foreground/85">
                  {isEn
                    ? `Exam: ${hoveredImp.examQuestionCount}Q / ${hoveredImp.examPaperCount}/${hoveredImp.examTotalPapers} papers`
                    : `命中 ${hoveredImp.examQuestionCount} 题 · ${hoveredImp.examPaperCount}/${hoveredImp.examTotalPapers} 套卷`}
                </span>
              )}
              {(hoveredWeak?.score ?? 0) > 0 && (
                <span className="font-medium text-sem-warn">
                  {isEn ? `Weakness ${hoveredWeak!.score}` : `个人薄弱 ${hoveredWeak!.score}`}
                </span>
              )}
            </div>
            {focusedNeighborhood.incidentEdges.slice(0, 3).map((e) => {
              const otherId = e.source === hoveredNode.id ? e.target : e.source;
              const other = visibleNodeMap.get(otherId);
              if (!other) return null;
              const evStr = e.evidences
                .slice(0, 2)
                .map((ev) => (isEn ? ev.detailEn : ev.detailZh))
                .join(' + ');
              return (
                <div
                  key={`${e.source}-${e.target}`}
                  className="rounded-md bg-surface-subtle/70 px-2 py-1 text-[10.5px] leading-snug"
                >
                  <span className="font-medium text-foreground">
                    {isEn ? other.titleEn : other.titleZh}
                  </span>{' '}
                  <span className="font-mono text-primary">
                    {isEn
                      ? `${Math.round(e.weight * 100)}% match`
                      : `关联度 ${Math.round(e.weight * 100)}%`}
                  </span>
                  <div className="text-[10px] text-muted-foreground">{evStr}</div>
                </div>
              );
            })}
          </div>
        )}

        {/* Unified Bottom 4-Action Floating Inspector Bar */}
        {lockedNode && (
          <GraphLockedNodeBar
            testId="bubble-locked-action-bar"
            minimapVisible={showMinimap}
            narrowCanvas={viewportSize.w < 960}
            title={isEn ? lockedNode.titleEn : lockedNode.titleZh}
            badgeText={
              importanceMap.get(lockedNode.id)
                ? `${importanceMap.get(lockedNode.id)!.tier} · ${importanceMap.get(lockedNode.id)!.score}`
                : undefined
            }
            badgeVariant={
              importanceMap.get(lockedNode.id)
                ? IMPORTANCE_TIER_META[importanceMap.get(lockedNode.id)!.tier].badgeVariant
                : MASTERY_STATUS_META[getConceptStatus(lockedNode.id)].badgeVariant
            }
            metaText={
              isEn
                ? `${lockedTopNeighbors.length} top related peers`
                : `最强关联 ${lockedTopNeighbors.length} 项`
            }
            subChips={lockedTopNeighbors.map(
              ({ node, edge }) =>
                `${isEn ? node.titleEn : node.titleZh} · ${Math.round(edge.weight * 100)}%`,
            )}
            onOpenCard={() => openConceptDrawer(lockedNode.id)}
            onJumpModule={() =>
              navigate({
                view: 'module',
                moduleId: lockedNode.moduleId,
                anchor: `concept-${lockedNode.id}`,
              })
            }
            isolateActive={isolateNeighborhood}
            onToggleIsolate={handleToggleIsolate}
            isolateLabelZh="仅看近邻"
            isolateLabelEn="Neighbors only"
            onAskAi={() => handleAskAiExplainCluster(lockedNode)}
            askAiLabelZh="AI 关联提问"
            askAiLabelEn="Ask AI"
            onClear={handleClearLocked}
          />
        )}
      </div>
    </GraphViewportShell>
  );
}
