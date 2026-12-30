import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUpRight,
  BookOpen,
  EyeOff,
  Map as MapIcon,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ImportanceTier, MasteryStatus } from '@schema/index';
import { useStudy } from '@/engine/study-context';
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
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
  computeCoursePersonalWeaknessMap,
  getCourseConceptImportanceMap,
  type ConceptImportanceRecord,
  type PersonalWeaknessRecord,
} from '@/lib/concept-importance';
import { MASTERY_STATUS_META, masteryToScore } from '@/lib/mastery';
import {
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
type BubbleColorMetric = 'cluster' | 'module' | 'mastery';

export type BubbleRankingSortKey =
  | 'importance'
  | 'exam_freq'
  | 'weakness'
  | 'hub'
  | 'mastery';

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

function sameTiers(a: readonly ImportanceTier[], b: readonly ImportanceTier[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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

export function SemanticBubbleGraph({
  filteredConceptIds,
  searchQuery = '',
  focusTarget,
}: {
  filteredConceptIds?: ReadonlySet<string> | null;
  searchQuery?: string;
  focusTarget?: { id: string; seq: number } | null;
}) {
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

  const [sizeMetric, setSizeMetric] = useState<BubbleSizeMetric>('importance');
  const [colorMetric, setColorMetric] = useState<BubbleColorMetric>('cluster');
  const [edgeThreshold, setEdgeThreshold] = useState<number>(0.28);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
  const [isolateNeighborhood, setIsolateNeighborhood] = useState(false);
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>('zoom');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [showRankingSidebar, setShowRankingSidebar] = useState(true);
  const [viewportSize, setViewportSize] = useState({ w: 960, h: 580 });
  const [cachedConceptVectors, setCachedConceptVectors] = useState<
    ReadonlyMap<string, Float32Array> | undefined
  >(undefined);

  // Ranking Sidebar filters & sort state (single source of truth: sidebarTiers covers both Hide Low S–B and custom tier toggles)
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarTiers, setSidebarTiers] = useState<ImportanceTier[]>([]);
  const [sidebarGroupFilter, setSidebarGroupFilter] = useState<string>('all');
  const [rankingSortBy, setRankingSortBy] = useState<BubbleRankingSortKey>('importance');
  const [rankingSortDir, setRankingSortDir] = useState<'desc' | 'asc'>('desc');
  const hoverOriginRef = useRef<'canvas' | 'sidebar' | null>(null);
  const lockOriginRef = useRef<'canvas' | 'sidebar' | null>(null);
  const sidebarRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Per-node manual drag overrides
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [transform, setTransform] = useState({ tx: 0, ty: 0, scale: 1 });
  const containerRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<SVGSVGElement>(null);
  const minimapDraggingRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const dragRef = useRef<
    | { mode: 'pan'; startX: number; startY: number; origTx: number; origTy: number; moved: boolean }
    | { mode: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number; moved: boolean }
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
    setSidebarSearch('');
    setSidebarTiers([]);
    setSidebarGroupFilter('all');
  }, [activeCourse.meta.id]);

  useEffect(() => {
    if (!hasCourseExams && sizeMetric === 'exam_freq') {
      setSizeMetric('importance');
    }
    if (!hasCourseExams && rankingSortBy === 'exam_freq') {
      setRankingSortBy('importance');
    }
  }, [hasCourseExams, sizeMetric, rankingSortBy]);

  // Fit network cleanly to container viewport
  const fitViewport = useCallback(() => {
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

  useEffect(() => {
    const raf = window.requestAnimationFrame(fitViewport);
    return () => window.cancelAnimationFrame(raf);
  }, [fitViewport, isFullscreen, showRankingSidebar]);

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

  // Parse sidebar cluster/module dropdown value
  const parsedSidebarGroup = useMemo(() => {
    if (sidebarGroupFilter.startsWith('cluster:')) {
      return { clusterId: Number(sidebarGroupFilter.slice('cluster:'.length)), moduleId: null };
    }
    if (sidebarGroupFilter.startsWith('module:')) {
      return { clusterId: null, moduleId: sidebarGroupFilter.slice('module:'.length) };
    }
    return { clusterId: null, moduleId: null };
  }, [sidebarGroupFilter]);

  const isHideLowImportanceActive = sameTiers(sidebarTiers, HIDE_LOW_IMPORTANCE_TIERS);

  const effectiveSidebarTierSet = useMemo<ReadonlySet<ImportanceTier> | null>(() => {
    if (sidebarTiers.length > 0) return new Set(sidebarTiers);
    return null;
  }, [sidebarTiers]);

  // Apply BOTH global filteredConceptIds AND synchronized sidebar filters (hide low importance / tiers / group)
  const visibleNodes = useMemo(() => {
    return network.nodes
      .filter((n) => {
        if (filteredConceptIds && !filteredConceptIds.has(n.id)) return false;
        if (effectiveSidebarTierSet) {
          const tier = importanceMap.get(n.id)?.tier;
          if (!tier || !effectiveSidebarTierSet.has(tier)) return false;
        }
        if (parsedSidebarGroup.clusterId !== null && n.clusterId !== parsedSidebarGroup.clusterId) {
          return false;
        }
        if (parsedSidebarGroup.moduleId && n.moduleId !== parsedSidebarGroup.moduleId) {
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
    effectiveSidebarTierSet,
    importanceMap,
    parsedSidebarGroup,
    nodeOverrides,
  ]);

  const visibleNodeMap = useMemo(
    () => new Map(visibleNodes.map((n) => [n.id, n])),
    [visibleNodes],
  );

  // Combine global graph searchQuery and Ranking Sidebar live search so canvas AND ranking rows stay 100% synced
  const combinedSearchQuery = (sidebarSearch.trim() || searchQuery.trim());

  // Build ranked items for the right-side interactive Ranking Sidebar (synced 100% with visibleNodes + combined search)
  const rankedItems = useMemo(() => {
    const baseItems: BubbleRankedNodeItem[] = visibleNodes.map((node) => {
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
    visibleNodes,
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
    sidebarSearch,
    searchQuery,
    filteredConceptIds,
    sidebarTiers,
    sidebarGroupFilter,
    rankingSortBy,
    rankingSortDir,
  ]);

  // Bidirectional canvas -> sidebar scroll & pagination sync:
  // - Clicking a bubble on canvas flips the sidebar to that node's page and smoothly scrolls it into view.
  // - Hovering a bubble on canvas scrolls its row into view when present on the current page (never jumps during sidebar hover).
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
      sidebarRowRefs.current.get(lockedId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedId, showRankingSidebar]);

  useEffect(() => {
    if (!showRankingSidebar || !hoveredId || hoverOriginRef.current !== 'canvas') return;
    const rowEl = sidebarRowRefs.current.get(hoveredId);
    if (rowEl) {
      rowEl.scrollIntoView({ block: 'nearest' });
    }
  }, [hoveredId, showRankingSidebar]);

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

  const activeFocusId = hoveredId ?? lockedId;

  const focusedNeighborhood = useMemo(() => {
    if (!activeFocusId) return null;
    const neighborIds = new Set<string>([activeFocusId]);
    const incidentEdges: SemanticNetworkEdge[] = [];
    for (const e of visibleEdges) {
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
  }, [activeFocusId, visibleEdges]);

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

  const handleNonPassiveWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      const el = containerRef.current;
      if (!el) return;
      if (wheelMode === 'pan' && !e.ctrlKey && !e.metaKey) {
        setTransform((prev) => ({
          ...prev,
          tx: prev.tx - (e.shiftKey ? e.deltaY : e.deltaX),
          ty: prev.ty - (e.shiftKey ? 0 : e.deltaY),
        }));
        return;
      }
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setTransform((prev) => {
        const nextScale = Math.min(2.4, Math.max(0.28, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          tx: mx - (mx - prev.tx) * ratio,
          ty: my - (my - prev.ty) * ratio,
        };
      });
    },
    [wheelMode],
  );

  useNonPassiveWheel(containerRef, handleNonPassiveWheel);

  // Reusable focus-pan helper for both external search jumps and Ranking Sidebar row clicks
  const focusNodeOnCanvas = useCallback(
    (node: SemanticNetworkNode) => {
      setLockedId(node.id);
      const el = containerRef.current;
      const w = el?.clientWidth || viewportSize.w;
      const h = el?.clientHeight || viewportSize.h;
      setTransform((prev) => {
        const nextScale = Math.max(prev.scale, 1.05);
        return {
          scale: nextScale,
          tx: Math.round(w / 2 - node.x * nextScale),
          ty: Math.round(h / 2 - node.y * nextScale),
        };
      });
    },
    [viewportSize.w, viewportSize.h],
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
    dragRef.current = {
      mode: 'pan',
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
    dragRef.current = {
      mode: 'node',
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
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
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

  const handlePointerUp = () => {
    if (dragRef.current?.moved) {
      suppressNextClickRef.current = true;
      window.requestAnimationFrame(() => {
        suppressNextClickRef.current = false;
      });
    }
    dragRef.current = null;
  };

  const panFromMinimapEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = minimapRef.current;
    if (!svg) return;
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
    const ranked = [...visibleNodes].sort((a, b) => {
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
      const isDimmed = focusedNeighborhood !== null && !isNeighbor;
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

      if (!isFocused) {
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
    visibleNodes,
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

  const hasSidebarFilters =
    Boolean(sidebarSearch.trim()) ||
    sidebarTiers.length > 0 ||
    sidebarGroupFilter !== 'all';

  const resetSidebarFilters = () => {
    setSidebarSearch('');
    setSidebarTiers([]);
    setSidebarGroupFilter('all');
  };

  const toggleSidebarTier = (tier: ImportanceTier) => {
    setSidebarTiers((prev) => {
      const next = prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier];
      return IMPORTANCE_TIERS.filter((t) => next.includes(t));
    });
  };

  const toggleHideLowImportance = () => {
    setSidebarTiers((prev) =>
      sameTiers(prev, HIDE_LOW_IMPORTANCE_TIERS) ? [] : [...HIDE_LOW_IMPORTANCE_TIERS],
    );
  };

  const hoveredNode = hoveredId ? visibleNodeMap.get(hoveredId) ?? null : null;
  const hoveredImp = hoveredNode ? importanceMap.get(hoveredNode.id) : undefined;
  const hoveredWeak = hoveredNode ? personalWeaknessMap.get(hoveredNode.id) : undefined;

  const rankingSidebarNode = showRankingSidebar ? (
    <aside
      data-testid="bubble-ranking-sidebar"
      aria-label={isEn ? 'Concept importance ranking sidebar' : '知识点重要度交互排行榜'}
      className={cn(
        'flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface text-xs lg:w-[340px] lg:shrink-0',
        isFullscreen ? 'h-[280px] max-h-[38vh] lg:h-full lg:max-h-none min-h-0' : 'h-[440px] sm:h-[480px] lg:h-[580px]',
      )}
    >
      {/* Sidebar Header */}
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
        {hasSidebarFilters && (
          <button
            type="button"
            data-testid="bubble-ranking-reset-btn"
            onClick={resetSidebarFilters}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft/40 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Reset' : '重置'}
          </button>
        )}
      </div>

      {/* Live Search + Hide Low Importance + Tier Chips + Group Filter */}
      <div className="space-y-2 border-b border-border/75 px-3 py-2">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted-foreground"
            strokeWidth={1.75}
          />
          <input
            type="text"
            data-testid="bubble-ranking-search"
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            placeholder={isEn ? 'Search concept (highlights bubbles)...' : '搜索知识点（同步高亮气泡）…'}
            className="h-7 w-full rounded-md border border-border bg-surface-subtle/40 pl-7 pr-6 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          {sidebarSearch && (
            <button
              type="button"
              onClick={() => setSidebarSearch('')}
              aria-label={isEn ? 'Clear search' : '清空搜索'}
              className="absolute right-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <button
            type="button"
            data-testid="bubble-hide-low-importance-btn"
            aria-pressed={isHideLowImportanceActive}
            onClick={toggleHideLowImportance}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
              isHideLowImportanceActive
                ? 'border-primary bg-primary-soft/65 text-primary'
                : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
            )}
          >
            <EyeOff className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Hide Low (C/D)' : '隐藏低重要度 (C/D)'}</span>
          </button>

          <select
            data-testid="bubble-ranking-group-select"
            aria-label={isEn ? 'Filter by cluster or chapter' : '按主题组或章节筛选'}
            value={sidebarGroupFilter}
            onChange={(e) => setSidebarGroupFilter(e.target.value)}
            className="h-6 max-w-[155px] rounded-md border border-border bg-background px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
          >
            <option value="all">{isEn ? 'All groups / chapters' : '全部主题 / 章节'}</option>
            <optgroup label={isEn ? 'Topic Clusters' : '自动主题分组'}>
              {network.clusters.map((c) => (
                <option key={`c-${c.id}`} value={`cluster:${c.id}`}>
                  {(isEn ? c.labelEn : c.labelZh).slice(0, 18)} ({c.nodeIds.length})
                </option>
              ))}
            </optgroup>
            <optgroup label={isEn ? 'Course Chapters' : '所属章节'}>
              {activeCourse.modules.map((m) => (
                <option key={`m-${m.meta.id}`} value={`module:${m.meta.id}`}>
                  {m.meta.week ? `W${m.meta.week} ` : `U${m.meta.order} `}
                  {pickText(m.meta.title).slice(0, 16)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        {/* 5-Tier S/A/B/C/D Compact Chips */}
        <div className="flex flex-wrap items-center gap-1">
          {IMPORTANCE_TIERS.map((tier) => {
            const meta = IMPORTANCE_TIER_META[tier];
            const active = sidebarTiers.includes(tier);
            return (
              <button
                key={tier}
                type="button"
                data-testid={`bubble-ranking-tier-${tier}`}
                aria-pressed={active}
                title={`${isEn ? meta.labelEn : meta.labelZh} (${meta.rangeLabel})`}
                onClick={() => toggleSidebarTier(tier)}
                className={cn(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                  active
                    ? meta.pillClass
                    : 'border-border bg-surface-subtle/50 text-muted-foreground hover:text-foreground',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
                <span>{tier}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Metric Sort Bar */}
      <div className="flex items-center justify-between gap-1.5 border-b border-border/75 bg-surface-subtle/35 px-3 py-1.5">
        <label className="inline-flex min-w-0 flex-1 items-center gap-1.5">
          <span className="shrink-0 text-[10.5px] font-medium text-muted-foreground">
            {isEn ? 'Sort' : '排序'}
          </span>
          <select
            data-testid="bubble-ranking-sort"
            value={rankingSortBy}
            onChange={(e) => {
              const next = e.target.value as BubbleRankingSortKey;
              setRankingSortBy(next);
              setRankingSortDir(next === 'mastery' ? 'asc' : 'desc');
            }}
            className="h-6 min-w-0 flex-1 rounded border border-border bg-surface px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
          >
            <option value="importance">
              {isEn ? 'Importance Score (0–100)' : '量化重要度（0–100）'}
            </option>
            <option value="exam_freq" disabled={!hasCourseExams}>
              {isEn
                ? hasCourseExams
                  ? 'Exam Frequency (Questions)'
                  : 'Exam Frequency (No exams)'
                : hasCourseExams
                  ? '模拟卷考频（出题数）'
                  : '模拟卷考频（本课无试卷）'}
            </option>
            <option value="weakness">
              {isEn ? 'Personal Weakness Heat' : '个人薄弱热度'}
            </option>
            <option value="hub">
              {isEn ? 'Graph Hub / Unlocks' : '图谱枢纽 / 后续解锁'}
            </option>
            <option value="mastery">
              {isEn ? 'Mastery (Weakest First)' : '掌握度（薄弱优先）'}
            </option>
          </select>
        </label>

        <button
          type="button"
          data-testid="bubble-ranking-dir-btn"
          onClick={() => setRankingSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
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
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/60 sk-scroll-pane">
        {rankingListView.pageItems.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground space-y-2">
            <p className="text-xs">
              {isEn ? 'No concepts match current sidebar filters.' : '当前筛选条件下暂无匹配知识点。'}
            </p>
            {hasSidebarFilters && (
              <Button size="xs" variant="outline" onClick={resetSidebarFilters}>
                {isEn ? 'Reset Filters' : '重置筛选'}
              </Button>
            )}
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
      onToggleFullscreen={() => setIsFullscreen((v) => !v)}
      onExitFullscreen={() => setIsFullscreen(false)}
      scale={transform.scale}
      onZoomIn={() => setTransform((p) => ({ ...p, scale: Math.min(2.4, p.scale * 1.2) }))}
      onZoomOut={() => setTransform((p) => ({ ...p, scale: Math.max(0.28, p.scale * 0.82) }))}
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
        setIsolateNeighborhood(false);
        fitViewport();
      }}
      wheelMode={wheelMode}
      onToggleWheelMode={() => setWheelMode((m) => (m === 'zoom' ? 'pan' : 'zoom'))}
      showMinimap={showMinimap}
      onShowMinimap={() => setShowMinimap(true)}
      sidebar={rankingSidebarNode}
      toolbar={
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Bubble Size' : '气泡大小'}
              </span>
              <select
                data-testid="bubble-size-select"
                value={sizeMetric}
                onChange={(e) => setSizeMetric(e.target.value as BubbleSizeMetric)}
                className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                <option value="importance">
                  {isEn ? 'Importance Score (0–100, Default)' : '量化重要度（0–100，默认）'}
                </option>
                <option value="exam_freq" disabled={!hasCourseExams}>
                  {isEn
                    ? hasCourseExams
                      ? 'Exam Frequency (Questions)'
                      : 'Exam Frequency (No mock exams)'
                    : hasCourseExams
                      ? '模拟卷考频（出题数）'
                      : '模拟卷考频（本课无试卷）'}
                </option>
                <option value="weakness">
                  {isEn ? 'Personal Weakness Heat' : '个人薄弱热度（错题/遗忘）'}
                </option>
                <option value="hub">{isEn ? 'Graph Hub Centrality' : '图谱枢纽度'}</option>
                <option value="gap">{isEn ? 'Mastery Gap' : '掌握度缺口'}</option>
                <option value="downstream">
                  {isEn ? 'Downstream Unlock Impact' : '后续解锁影响'}
                </option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Bubble Color' : '气泡颜色'}
              </span>
              <select
                data-testid="bubble-color-select"
                value={colorMetric}
                onChange={(e) => setColorMetric(e.target.value as BubbleColorMetric)}
                className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                <option value="cluster">{isEn ? 'Auto Topic Clusters' : '自动主题分组'}</option>
                <option value="module">{isEn ? 'Course Chapter' : '所属章节'}</option>
                <option value="mastery">{isEn ? '1–5 Mastery Scale' : '1–5 掌握度热力'}</option>
              </select>
            </label>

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
              <span className="w-8 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {edgeThreshold.toFixed(2)}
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
                ? `${visibleNodes.length} bubbles · ${visibleEdges.length} links · ${network.clusters.length} groups`
                : `${visibleNodes.length} 气泡 · ${visibleEdges.length} 关联 · ${network.clusters.length} 主题组`}
            </span>
            <Button
              type="button"
              size="xs"
              variant={showRankingSidebar ? 'soft' : 'outline'}
              data-testid="bubble-toggle-ranking-btn"
              onClick={() => setShowRankingSidebar((v) => !v)}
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
        onPointerLeave={handlePointerUp}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          setLockedId(null);
          setIsolateNeighborhood(false);
        }}
        className={cn(
          'relative w-full overflow-hidden rounded-2xl border border-border bg-surface-subtle/40 select-none touch-none',
          isFullscreen ? 'flex-1 min-h-0' : 'h-[440px] sm:h-[580px]',
        )}
      >
        <svg
          data-testid="semantic-bubble-svg"
          className="h-full w-full cursor-grab active:cursor-grabbing"
        >
          <g transform={`translate(${transform.tx}, ${transform.ty}) scale(${transform.scale})`}>
            {/* Soft Translucent Cluster Halos & Watermark Labels */}
            {colorMetric === 'cluster' &&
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
            {visibleEdges.map((edge) => {
              const s = visibleNodeMap.get(edge.source);
              const t = visibleNodeMap.get(edge.target);
              if (!s || !t) return null;
              const isHighlighted =
                focusedNeighborhood !== null &&
                (edge.source === activeFocusId || edge.target === activeFocusId);
              const isDimmed = focusedNeighborhood !== null && !isHighlighted;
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
            {visibleNodes.map((node) => {
              const r = getBubbleRadius(node);
              const fill = getBubbleColor(node);
              const isFocused = node.id === activeFocusId;
              const isNeighbor = focusedNeighborhood?.neighborIds.has(node.id) ?? false;
              const isSearchHit = searchMatchIdSet?.has(node.id) ?? false;
              if (isolateNeighborhood && lockedId && focusedNeighborhood && !isNeighbor) {
                return null;
              }
              const isDimmed =
                (focusedNeighborhood !== null && !isNeighbor) ||
                (searchMatchIdSet !== null && !isSearchHit);
              const showLabel = visibleLabelIds.has(node.id) || isSearchHit;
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
                    setLockedId((prev) => (prev === node.id ? null : node.id));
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

        {/* Interactive Overview Minimap (Click / Drag to Pan) */}
        {showMinimap && !lockedNode && visibleNodes.length > 0 && (
          <div
            data-testid="bubble-minimap"
            data-bubble-hud="true"
            className="hidden sm:block absolute bottom-14 right-3 z-10 overflow-hidden rounded-xl border border-border bg-surface/94 shadow-lg backdrop-blur-md"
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
              {visibleNodes.map((n) => (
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

        {/* Enriched Hover Evidence Tooltip (Importance Score + Exam Coverage + Semantic Link Evidences) */}
        {hoveredNode && focusedNeighborhood && (
          <div
            data-testid="bubble-hover-tooltip"
            data-bubble-hud="true"
            className="pointer-events-none absolute left-3 top-3 z-20 max-w-[330px] rounded-xl border border-border-strong bg-surface/96 p-2.5 text-xs shadow-xl backdrop-blur-md space-y-1.5"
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
                  <span className="font-mono text-primary">({e.weight.toFixed(2)})</span>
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
              ({ node, edge }) => `${isEn ? node.titleEn : node.titleZh} · ${edge.weight.toFixed(2)}`,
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
            onToggleIsolate={() => setIsolateNeighborhood((v) => !v)}
            isolateLabelZh="仅看近邻"
            isolateLabelEn="Neighbors only"
            onAskAi={() => handleAskAiExplainCluster(lockedNode)}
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
  );
}
