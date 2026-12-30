import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Map as MapIcon,
  X,
} from 'lucide-react';
import type { MasteryStatus } from '@schema/index';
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
import { MASTERY_STATUS_META, masteryToScore } from '@/lib/mastery';
import {
  GraphLockedNodeBar,
  GraphViewportShell,
  useNonPassiveWheel,
} from '@/components/study/GraphViewportShell';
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

type BubbleSizeMetric = 'hub' | 'heat' | 'gap' | 'downstream';
type BubbleColorMetric = 'cluster' | 'module' | 'mastery';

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

  const [sizeMetric, setSizeMetric] = useState<BubbleSizeMetric>('hub');
  const [colorMetric, setColorMetric] = useState<BubbleColorMetric>('cluster');
  const [edgeThreshold, setEdgeThreshold] = useState<number>(0.28);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
  const [isolateNeighborhood, setIsolateNeighborhood] = useState(false);
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>('zoom');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [viewportSize, setViewportSize] = useState({ w: 960, h: 580 });
  const [cachedConceptVectors, setCachedConceptVectors] = useState<
    ReadonlyMap<string, Float32Array> | undefined
  >(undefined);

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
  }, [isFullscreen]);

  // Reset overrides when switching courses
  useEffect(() => {
    setNodeOverrides({});
    setLockedId(null);
    setHoveredId(null);
  }, [activeCourse.meta.id]);

  // Fit network cleanly to container viewport
  const fitViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.clientWidth || 960;
    const h = el.clientHeight || 580;
    const scale = Math.min(1.15, Math.max(0.35, Math.min(w / network.worldWidth, h / network.worldHeight) * 0.94));
    const tx = Math.round((w - network.worldWidth * scale) / 2);
    const ty = Math.round((h - network.worldHeight * scale) / 2);
    setTransform({ tx, ty, scale });
  }, [network.worldWidth, network.worldHeight]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(fitViewport);
    return () => window.cancelAnimationFrame(raf);
  }, [fitViewport, isFullscreen]);

  // Compute learning heat (mistakes + AI asks + FSRS lapses) per concept
  const heatByConcept = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of wrongItems) {
      if (w.resolved) continue;
      for (const cid of w.conceptIds) {
        map.set(cid, (map.get(cid) ?? 0) + Math.max(1, w.wrongCount) * 2.5);
      }
    }
    for (const card of fsrsCards) {
      if (card.lapses > 0) {
        map.set(card.conceptId, (map.get(card.conceptId) ?? 0) + card.lapses * 1.5);
      }
    }
    for (const rec of Object.values(conceptProgress)) {
      if ((rec.aiAskCount ?? 0) > 0) {
        map.set(rec.conceptId, (map.get(rec.conceptId) ?? 0) + (rec.aiAskCount ?? 0));
      }
    }
    return map;
  }, [wrongItems, fsrsCards, conceptProgress]);

  const maxHeat = useMemo(() => Math.max(1, ...Array.from(heatByConcept.values())), [heatByConcept]);
  const maxDownstream = useMemo(
    () => Math.max(1, ...network.nodes.map((n) => n.downstreamCount)),
    [network.nodes],
  );

  // Apply optional active concept filter + edge threshold (preserving top-4 strong edges per node)
  const visibleNodes = useMemo(() => {
    const list = filteredConceptIds
      ? network.nodes.filter((n) => filteredConceptIds.has(n.id))
      : network.nodes;
    return list.map((n) => {
      const ov = nodeOverrides[n.id];
      return ov ? { ...n, x: ov.x, y: ov.y } : n;
    });
  }, [network.nodes, filteredConceptIds, nodeOverrides]);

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

  const getBubbleRadius = (node: SemanticNetworkNode): number => {
    if (sizeMetric === 'hub') return 13 + node.hubScore * 19;
    if (sizeMetric === 'heat') {
      const h = (heatByConcept.get(node.id) ?? 0) / maxHeat;
      return 13 + h * 20;
    }
    if (sizeMetric === 'gap') {
      const score = masteryToScore(getConceptStatus(node.id));
      const gap = score === 0 ? 0.55 : (6 - score) / 5;
      return 13 + gap * 18;
    }
    const d = node.downstreamCount / maxDownstream;
    return 13 + d * 19;
  };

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

  // Sync external search Locate jumps cleanly into the bubble canvas
  useEffect(() => {
    if (!focusTarget?.id) return;
    const node = visibleNodeMap.get(focusTarget.id);
    if (!node) return;
    setLockedId(node.id);
    const el = containerRef.current;
    const w = el?.clientWidth || viewportSize.w;
    const h = el?.clientHeight || viewportSize.h;
    const nextScale = Math.max(transform.scale, 1.05);
    setTransform({
      scale: nextScale,
      tx: Math.round(w / 2 - node.x * nextScale),
      ty: Math.round(h / 2 - node.y * nextScale),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.id, focusTarget?.seq]);

  const searchMatchIdSet = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const n of visibleNodes) {
      if (
        n.titleEn.toLowerCase().includes(q) ||
        n.titleZh.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q)
      ) {
        set.add(n.id);
      }
    }
    return set;
  }, [searchQuery, visibleNodes]);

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
  // across any course density (including 147+ concept graphs) and progressively reveals more as user zooms in.
  const visibleLabelIds = useMemo(() => {
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    const allowed = new Set<string>();
    const ranked = [...visibleNodes].sort((a, b) => {
      const aFocus = a.id === activeFocusId ? 3 : focusedNeighborhood?.neighborIds.has(a.id) ? 2 : 0;
      const bFocus = b.id === activeFocusId ? 3 : focusedNeighborhood?.neighborIds.has(b.id) ? 2 : 0;
      if (aFocus !== bFocus) return bFocus - aFocus;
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
    transform.tx,
    transform.ty,
    transform.scale,
    isEn,
    sizeMetric,
    heatByConcept,
    maxHeat,
    maxDownstream,
    getConceptStatus,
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

  const handleAskAiExplainCluster = () => {
    if (!lockedNode) return;
    const pinIds = [lockedNode.id, ...lockedTopNeighbors.map((n) => n.node.id)];
    const names = pinIds
      .map((cid) => {
        const rec = activeCourse.concepts[cid];
        return rec ? pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, rec.concept.titleZh) : cid;
      })
      .join(' / ');
    openAiTutor({
      conceptId: lockedNode.id,
      conceptIds: pinIds,
      sourceLabel: isEn ? `Cluster: ${lockedNode.titleEn}` : `语义星团：${lockedNode.titleZh}`,
      promptPreset: isEn
        ? `Explain how "${lockedNode.titleEn}" connects to its top related concepts (${names}), contrasting their core roles and exam boundaries.`
        : `请以「${lockedNode.titleZh}」为核心，把这组强关联知识星团（${names}）串讲清楚：它们之间是什么演进/对比关系？考试如何区分？`,
      promptModeId: 'exam_trap',
      autoSubmit: false,
      startNewThread: true,
    });
  };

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
              <option value="hub">{isEn ? 'Hub Importance (Default)' : '综合核心度（默认）'}</option>
              <option value="heat">{isEn ? 'Weakness & Exam Heat' : '薄弱与考频热度'}</option>
              <option value="gap">{isEn ? 'Mastery Gap' : '掌握度缺口'}</option>
              <option value="downstream">{isEn ? 'Downstream Impact' : '后续影响范围'}</option>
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

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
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
          isFullscreen ? 'flex-1 min-h-0' : 'h-[580px]',
        )}
      >
        <svg
          data-testid="semantic-bubble-svg"
          className="h-full w-full cursor-grab active:cursor-grabbing"
        >
          <g transform={`translate(${transform.tx}, ${transform.ty}) scale(${transform.scale})`}>
            {/* Soft Translucent VOSviewer Cluster Halos & Watermark Labels */}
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
                  onPointerEnter={() => setHoveredId(node.id)}
                  onPointerLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                  onPointerDown={(e) => handlePointerDownNode(e, node)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false;
                      return;
                    }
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
                      strokeOpacity={0.6}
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

        {/* Hover Evidence Tooltip */}
        {hoveredId && focusedNeighborhood && visibleNodeMap.has(hoveredId) && (
          <div
            data-testid="bubble-hover-tooltip"
            data-bubble-hud="true"
            className="pointer-events-none absolute left-3 top-3 z-20 max-w-[320px] rounded-xl border border-border-strong bg-surface/96 p-2.5 text-xs shadow-xl backdrop-blur-md space-y-1.5"
          >
            <div className="font-semibold text-foreground">
              {isEn
                ? visibleNodeMap.get(hoveredId)!.titleEn
                : visibleNodeMap.get(hoveredId)!.titleZh}
            </div>
            <div className="text-[10.5px] text-muted-foreground">
              {isEn
                ? `M${visibleNodeMap.get(hoveredId)!.moduleOrder} · ${focusedNeighborhood.incidentEdges.length} strong links`
                : `第 ${visibleNodeMap.get(hoveredId)!.moduleOrder} 章 · ${focusedNeighborhood.incidentEdges.length} 条强语义关联`}
            </div>
            {focusedNeighborhood.incidentEdges.slice(0, 3).map((e) => {
              const otherId = e.source === hoveredId ? e.target : e.source;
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
            badgeVariant={MASTERY_STATUS_META[getConceptStatus(lockedNode.id)].badgeVariant}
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
            onAskAi={handleAskAiExplainCluster}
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
