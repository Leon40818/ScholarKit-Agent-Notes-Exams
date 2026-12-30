import type { CompiledCourse } from '@schema/index';

export interface CourseTopology {
  /** Canonical longest-path topological layer (0..maxLayer) per conceptId */
  layers: Map<string, number>;
  /** Concept IDs grouped by topological layer, sorted stably by moduleOrder + titleEn */
  byLayer: Map<number, string[]>;
  /** Highest topological layer index in the course */
  maxLayer: number;
  /** Validated direct prerequisite parents within the course */
  directParents: Map<string, string[]>;
  /** Validated direct downstream children (reverse prerequisites) */
  directChildren: Map<string, string[]>;
  /** Module display order lookup (`moduleId -> meta.order`) */
  moduleOrder: Map<string, number>;
  /** Concepts that co-appear in at least one ComparisonMatrix block */
  sharedComparePeers: Map<string, Set<string>>;
}

export interface TopologyNeighborhoodOptions {
  maxAncestorHops?: number;
  maxDescendantHops?: number;
  maxSharedParentSiblings?: number;
  maxSameLayerPeers?: number;
  maxDescendantsTotal?: number;
}

export interface ConceptTopologyNeighborhood {
  conceptId: string;
  layer: number;
  maxLayer: number;
  directParents: string[];
  directChildren: string[];
  /**
   * Up to 3-hop upstream evolution chain (deduplicated ordered path from oldest ancestor
   * toward the focal concept) plus all direct prerequisite parents.
   */
  ancestorChain: string[];
  /**
   * Up to 2-hop downstream evolution/extension concepts (preferring direct children
   * and cross-module evolutions).
   */
  descendantChain: string[];
  /**
   * Concepts sharing >= 1 direct prereq parent with focal concept
   * (sorted by same-module first, adjacent module next, shared-parent count desc, capped at 4).
   */
  sharedParentSiblings: string[];
  /**
   * Concepts in the SAME layer (layer >= 1) AND same moduleId (or sharing a ComparisonMatrix),
   * excluding sharedParentSiblings & focal concept, capped at 3.
   * Never dumps unrelated global same-layer nodes.
   */
  sameLayerPeers: string[];
}

const courseTopologyCache = new WeakMap<CompiledCourse, CourseTopology>();

/**
 * Canonical longest-path topological layer assignment over an arbitrary concept subset.
 * Shared as the single source of truth by both `ConceptGraph.tsx` and `ai-rag.ts`.
 */
export function computeSubsetLayers(
  course: CompiledCourse,
  selectedIds: ReadonlySet<string>,
): Map<string, number> {
  const layerMemo = new Map<string, number>();
  const visiting = new Set<string>();

  const getLayer = (id: string): number => {
    const cached = layerMemo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);

    const rec = course.concepts[id];
    const validPrereqs = (rec?.concept.prereqs ?? []).filter(
      (p) => p !== id && selectedIds.has(p) && Boolean(course.concepts[p]),
    );
    const depth =
      validPrereqs.length === 0 ? 0 : Math.max(...validPrereqs.map((p) => getLayer(p) + 1));

    visiting.delete(id);
    layerMemo.set(id, depth);
    return depth;
  };

  for (const id of selectedIds) {
    if (course.concepts[id]) {
      getLayer(id);
    }
  }

  return layerMemo;
}

/**
 * Computes and memoizes the canonical full-course DAG topology for a `CompiledCourse`.
 */
export function computeCourseTopology(course: CompiledCourse): CourseTopology {
  const cached = courseTopologyCache.get(course);
  if (cached) return cached;

  const moduleOrder = new Map<string, number>();
  for (const mod of course.modules ?? []) {
    moduleOrder.set(mod.meta.id, mod.meta.order);
  }

  const allConceptIds = new Set<string>(Object.keys(course.concepts ?? {}));
  const layers = computeSubsetLayers(course, allConceptIds);

  const directParents = new Map<string, string[]>();
  const directChildren = new Map<string, string[]>();
  const byLayer = new Map<number, string[]>();
  const sharedComparePeers = new Map<string, Set<string>>();

  const addComparePair = (a: string, b: string) => {
    if (a === b || !course.concepts[a] || !course.concepts[b]) return;
    let setA = sharedComparePeers.get(a);
    if (!setA) {
      setA = new Set<string>();
      sharedComparePeers.set(a, setA);
    }
    setA.add(b);

    let setB = sharedComparePeers.get(b);
    if (!setB) {
      setB = new Set<string>();
      sharedComparePeers.set(b, setB);
    }
    setB.add(a);
  };

  const registerCompareGroup = (ids: readonly string[]) => {
    const valid = Array.from(new Set(ids.filter((id) => Boolean(course.concepts[id]))));
    for (let i = 0; i < valid.length; i++) {
      for (let j = i + 1; j < valid.length; j++) {
        addComparePair(valid[i], valid[j]);
      }
    }
  };

  let maxLayer = 0;

  for (const cid of allConceptIds) {
    const rec = course.concepts[cid];
    const layer = layers.get(cid) ?? 0;
    if (layer > maxLayer) maxLayer = layer;

    const layerList = byLayer.get(layer);
    if (layerList) layerList.push(cid);
    else byLayer.set(layer, [cid]);

    const parents = Array.from(
      new Set(
        (rec?.concept?.prereqs ?? []).filter((p) => p !== cid && allConceptIds.has(p)),
      ),
    );
    directParents.set(cid, parents);

    if (!directChildren.has(cid)) {
      directChildren.set(cid, []);
    }
    for (const p of parents) {
      const children = directChildren.get(p);
      if (children) children.push(cid);
      else directChildren.set(p, [cid]);
    }

    for (const cmp of rec.relatedComparisons ?? []) {
      registerCompareGroup(cmp.conceptIds);
    }
  }

  for (const mod of course.modules ?? []) {
    for (const block of mod.blocks ?? []) {
      if (block.type === 'compare') {
        registerCompareGroup(block.conceptIds);
      }
    }
  }

  const compareConceptOrder = (a: string, b: string): number => {
    const recA = course.concepts[a];
    const recB = course.concepts[b];
    const modA = moduleOrder.get(recA.concept.moduleId) ?? 999;
    const modB = moduleOrder.get(recB.concept.moduleId) ?? 999;
    return modA - modB || recA.concept.titleEn.localeCompare(recB.concept.titleEn);
  };

  for (const list of byLayer.values()) {
    list.sort(compareConceptOrder);
  }
  for (const list of directParents.values()) {
    list.sort(compareConceptOrder);
  }
  for (const list of directChildren.values()) {
    list.sort(compareConceptOrder);
  }

  const built: CourseTopology = {
    layers,
    byLayer,
    maxLayer,
    directParents,
    directChildren,
    moduleOrder,
    sharedComparePeers,
  };
  courseTopologyCache.set(course, built);
  return built;
}

/**
 * Extracts the evolution chain and confusable peer neighborhood for a single concept.
 */
export function getConceptTopologyNeighborhood(
  course: CompiledCourse,
  conceptId: string,
  options?: TopologyNeighborhoodOptions,
): ConceptTopologyNeighborhood | null {
  const focalRec = course.concepts[conceptId];
  if (!focalRec) return null;

  const topology = computeCourseTopology(course);
  const focalModuleId = focalRec.concept.moduleId;
  const focalModOrder = topology.moduleOrder.get(focalModuleId) ?? 999;
  const layer = topology.layers.get(conceptId) ?? 0;

  const maxAncestorHops = Math.max(1, options?.maxAncestorHops ?? 3);
  const maxDescendantHops = Math.max(1, options?.maxDescendantHops ?? 2);
  const maxSharedParentSiblings = Math.max(0, options?.maxSharedParentSiblings ?? 4);
  const maxSameLayerPeers = Math.max(0, options?.maxSameLayerPeers ?? 3);
  const maxDescendantsTotal = Math.max(1, options?.maxDescendantsTotal ?? 6);

  const directParents = [...(topology.directParents.get(conceptId) ?? [])];
  const directChildren = [...(topology.directChildren.get(conceptId) ?? [])];
  const focalComparePeers = topology.sharedComparePeers.get(conceptId) ?? new Set<string>();

  // 1. Upstream evolution chain (up to 3 hops along the longest-path backbone + all direct parents)
  const backboneRev: string[] = [];
  const backboneVisited = new Set<string>([conceptId]);
  let cursor = conceptId;
  for (let hop = 0; hop < maxAncestorHops; hop++) {
    const parents = (topology.directParents.get(cursor) ?? []).filter(
      (p) => !backboneVisited.has(p),
    );
    if (parents.length === 0) break;
    // Choose the parent defining the longest-path backbone (highest layer first, then closest module)
    const chosen = [...parents].sort((a, b) => {
      const layerDiff = (topology.layers.get(b) ?? 0) - (topology.layers.get(a) ?? 0);
      if (layerDiff !== 0) return layerDiff;
      const modA = course.concepts[a]?.concept.moduleId ?? '';
      const modB = course.concepts[b]?.concept.moduleId ?? '';
      const distA = Math.abs((topology.moduleOrder.get(modA) ?? 999) - focalModOrder);
      const distB = Math.abs((topology.moduleOrder.get(modB) ?? 999) - focalModOrder);
      if (distA !== distB) return distA - distB;
      return (course.concepts[a]?.concept.titleEn ?? a).localeCompare(
        course.concepts[b]?.concept.titleEn ?? b,
      );
    })[0];
    backboneVisited.add(chosen);
    backboneRev.push(chosen);
    cursor = chosen;
  }

  const backboneOrdered = backboneRev.reverse();
  const ancestorSet = new Set<string>(backboneOrdered);
  for (const p of directParents) {
    ancestorSet.add(p);
  }
  // Order oldest -> newest (layer asc, backbone nodes preserved in chronological order)
  const backboneRank = new Map<string, number>();
  backboneOrdered.forEach((id, idx) => backboneRank.set(id, idx));

  const ancestorChain = Array.from(ancestorSet).sort((a, b) => {
    const layerDiff = (topology.layers.get(a) ?? 0) - (topology.layers.get(b) ?? 0);
    if (layerDiff !== 0) return layerDiff;
    const rankA = backboneRank.get(a) ?? 999;
    const rankB = backboneRank.get(b) ?? 999;
    if (rankA !== rankB) return rankA - rankB;
    const modA = topology.moduleOrder.get(course.concepts[a]?.concept.moduleId ?? '') ?? 999;
    const modB = topology.moduleOrder.get(course.concepts[b]?.concept.moduleId ?? '') ?? 999;
    return (
      modA - modB ||
      (course.concepts[a]?.concept.titleEn ?? a).localeCompare(
        course.concepts[b]?.concept.titleEn ?? b,
      )
    );
  });

  // Also track full upstream/downstream closure so DAG diamond edges never misclassify ancestors/descendants as siblings
  const allUpstream = new Set<string>(ancestorChain);
  const upQueue = [...directParents];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const p of topology.directParents.get(cur) ?? []) {
      if (p !== conceptId && !allUpstream.has(p)) {
        allUpstream.add(p);
        upQueue.push(p);
      }
    }
  }

  // 2. Downstream evolution chain (up to 2 hops, preferring direct children + cross-module evolutions)
  const scoreDescendant = (cid: string, parentLayer: number, hop: number): number => {
    const rec = course.concepts[cid];
    if (!rec) return -1000;
    const isCrossModule = rec.concept.moduleId !== focalModuleId;
    const cidLayer = topology.layers.get(cid) ?? 0;
    const isLongestStep = cidLayer === parentLayer + 1;
    const outDegree = topology.directChildren.get(cid)?.length ?? 0;
    return (
      (hop === 1 ? 100 : 0) +
      (isCrossModule ? 24 : 0) +
      (isLongestStep ? 12 : 0) +
      Math.min(outDegree, 4) * 2
    );
  };

  const sortedDirectChildren = [...directChildren].sort((a, b) => {
    const scoreDiff = scoreDescendant(b, layer, 1) - scoreDescendant(a, layer, 1);
    if (scoreDiff !== 0) return scoreDiff;
    return (course.concepts[a]?.concept.titleEn ?? a).localeCompare(
      course.concepts[b]?.concept.titleEn ?? b,
    );
  });

  const descendantChain: string[] = [];
  const descendantSeen = new Set<string>([conceptId, ...ancestorChain]);

  for (const childId of sortedDirectChildren) {
    if (descendantSeen.has(childId)) continue;
    descendantSeen.add(childId);
    descendantChain.push(childId);
    if (descendantChain.length >= maxDescendantsTotal) break;
  }

  if (maxDescendantHops >= 2 && descendantChain.length < maxDescendantsTotal) {
    const hop2Candidates = new Map<string, number>();
    for (const childId of sortedDirectChildren) {
      const childLayer = topology.layers.get(childId) ?? layer + 1;
      for (const grandId of topology.directChildren.get(childId) ?? []) {
        if (descendantSeen.has(grandId)) continue;
        const sc = scoreDescendant(grandId, childLayer, 2);
        const prev = hop2Candidates.get(grandId);
        if (prev === undefined || sc > prev) {
          hop2Candidates.set(grandId, sc);
        }
      }
    }
    const sortedHop2 = Array.from(hop2Candidates.entries())
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return (course.concepts[a[0]]?.concept.titleEn ?? a[0]).localeCompare(
          course.concepts[b[0]]?.concept.titleEn ?? b[0],
        );
      })
      .map(([id]) => id);

    for (const grandId of sortedHop2) {
      if (descendantChain.length >= maxDescendantsTotal) break;
      descendantSeen.add(grandId);
      descendantChain.push(grandId);
    }
  }

  const allDownstream = new Set<string>(descendantChain);
  const downQueue = [...directChildren];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const ch of topology.directChildren.get(cur) ?? []) {
      if (ch !== conceptId && !allDownstream.has(ch)) {
        allDownstream.add(ch);
        downQueue.push(ch);
      }
    }
  }

  // 3. Shared-Parent Siblings (same direct prereq, same-module & adjacent-module first, shared count desc, cap 4)
  const sharedParentCounts = new Map<string, number>();
  for (const parentId of directParents) {
    for (const sibId of topology.directChildren.get(parentId) ?? []) {
      if (sibId === conceptId || allUpstream.has(sibId) || allDownstream.has(sibId)) continue;
      sharedParentCounts.set(sibId, (sharedParentCounts.get(sibId) ?? 0) + 1);
    }
  }

  const sharedParentSiblings = Array.from(sharedParentCounts.entries())
    .sort(([aId, aShared], [bId, bShared]) => {
      const aMod = course.concepts[aId]?.concept.moduleId ?? '';
      const bMod = course.concepts[bId]?.concept.moduleId ?? '';
      const aSameMod = aMod === focalModuleId ? 1 : 0;
      const bSameMod = bMod === focalModuleId ? 1 : 0;
      if (bSameMod !== aSameMod) return bSameMod - aSameMod;

      const aModDist = Math.abs((topology.moduleOrder.get(aMod) ?? 999) - focalModOrder);
      const bModDist = Math.abs((topology.moduleOrder.get(bMod) ?? 999) - focalModOrder);
      const aAdj = aModDist <= 1 ? 1 : 0;
      const bAdj = bModDist <= 1 ? 1 : 0;
      if (bAdj !== aAdj) return bAdj - aAdj;

      if (bShared !== aShared) return bShared - aShared;

      const aCmp = focalComparePeers.has(aId) ? 1 : 0;
      const bCmp = focalComparePeers.has(bId) ? 1 : 0;
      if (bCmp !== aCmp) return bCmp - aCmp;

      const aLayerDist = Math.abs((topology.layers.get(aId) ?? 0) - layer);
      const bLayerDist = Math.abs((topology.layers.get(bId) ?? 0) - layer);
      if (aLayerDist !== bLayerDist) return aLayerDist - bLayerDist;

      return (course.concepts[aId]?.concept.titleEn ?? aId).localeCompare(
        course.concepts[bId]?.concept.titleEn ?? bId,
      );
    })
    .slice(0, maxSharedParentSiblings)
    .map(([id]) => id);

  const sharedSiblingSet = new Set<string>(sharedParentSiblings);

  // 4. Same-Layer Same-Module (or shared ComparisonMatrix) Peers (STRICTLY layer >= 1, never unrelated global nodes!)
  let sameLayerPeers: string[] = [];
  if (layer >= 1 && maxSameLayerPeers > 0) {
    const layerNodes = topology.byLayer.get(layer) ?? [];
    sameLayerPeers = layerNodes
      .filter((cid) => {
        if (
          cid === conceptId ||
          sharedSiblingSet.has(cid) ||
          allUpstream.has(cid) ||
          allDownstream.has(cid)
        ) {
          return false;
        }
        const rec = course.concepts[cid];
        if (!rec) return false;
        return rec.concept.moduleId === focalModuleId || focalComparePeers.has(cid);
      })
      .sort((aId, bId) => {
        const aCmp = focalComparePeers.has(aId) ? 1 : 0;
        const bCmp = focalComparePeers.has(bId) ? 1 : 0;
        if (bCmp !== aCmp) return bCmp - aCmp;

        const aSameMod = course.concepts[aId]?.concept.moduleId === focalModuleId ? 1 : 0;
        const bSameMod = course.concepts[bId]?.concept.moduleId === focalModuleId ? 1 : 0;
        if (bSameMod !== aSameMod) return bSameMod - aSameMod;

        const aSamePrio =
          course.concepts[aId]?.concept.priority === focalRec.concept.priority ? 1 : 0;
        const bSamePrio =
          course.concepts[bId]?.concept.priority === focalRec.concept.priority ? 1 : 0;
        if (bSamePrio !== aSamePrio) return bSamePrio - aSamePrio;

        return (course.concepts[aId]?.concept.titleEn ?? aId).localeCompare(
          course.concepts[bId]?.concept.titleEn ?? bId,
        );
      })
      .slice(0, maxSameLayerPeers);
  }

  return {
    conceptId,
    layer,
    maxLayer: topology.maxLayer,
    directParents,
    directChildren,
    ancestorChain,
    descendantChain,
    sharedParentSiblings,
    sameLayerPeers,
  };
}

function formatNodeLabel(
  course: CompiledCourse,
  conceptId: string,
  focalModuleId: string,
  topology: CourseTopology,
): string {
  const rec = course.concepts[conceptId];
  if (!rec) return conceptId;
  const c = rec.concept;
  const modTag =
    c.moduleId !== focalModuleId
      ? `[M${topology.moduleOrder.get(c.moduleId) ?? c.moduleId}] `
      : '';
  return `${modTag}${c.titleZh} (${c.titleEn})`;
}

/**
 * Formats a concise 3-line Chinese evolution + sibling map for AI RAG injection:
 * 1) 演进上游
 * 2) 演进下游
 * 3) 同列/同父易混对比节点
 */
export function formatTopologySummary(
  neighborhood: ConceptTopologyNeighborhood,
  course: CompiledCourse,
): string {
  const topology = computeCourseTopology(course);
  const focalRec = course.concepts[neighborhood.conceptId];
  const focalModuleId = focalRec?.concept.moduleId ?? '';
  const focalLabel = focalRec
    ? `${focalRec.concept.titleZh} (${focalRec.concept.titleEn})`
    : neighborhood.conceptId;

  // Line 1: 演进上游
  const upstreamLine =
    neighborhood.ancestorChain.length > 0
      ? `演进上游 (L${neighborhood.layer}/L${neighborhood.maxLayer})：${neighborhood.ancestorChain
          .map((id) => formatNodeLabel(course, id, focalModuleId, topology))
          .join(' → ')} → 【当前：${focalLabel}】`
      : `演进上游 (L${neighborhood.layer}/L${neighborhood.maxLayer})：无前置依赖（起点：【${focalLabel}】）`;

  // Line 2: 演进下游
  const downstreamLine =
    neighborhood.descendantChain.length > 0
      ? `演进下游：${neighborhood.descendantChain
          .map((id) => formatNodeLabel(course, id, focalModuleId, topology))
          .join(' → ')}`
      : '演进下游：暂无后续延伸节点';

  // Line 3: 同列/同父易混对比节点
  const peerLabels: string[] = [];
  for (const sid of neighborhood.sharedParentSiblings) {
    peerLabels.push(`${formatNodeLabel(course, sid, focalModuleId, topology)}[同父]`);
  }
  for (const pid of neighborhood.sameLayerPeers) {
    peerLabels.push(`${formatNodeLabel(course, pid, focalModuleId, topology)}[同列L${neighborhood.layer}]`);
  }
  const peersLine =
    peerLabels.length > 0
      ? `同列/同父易混对比节点：${peerLabels.join(' | ')}`
      : '同列/同父易混对比节点：无显著同列易混节点';

  return `${upstreamLine}\n${downstreamLine}\n${peersLine}`;
}
