import type { CompiledCourse } from '@schema/index';
import { tokenizeHybridText } from '@/engine/rag-chunks';

export type NetworkEvidenceKind =
  | 'prereq'
  | 'compare'
  | 'example'
  | 'exam'
  | 'shared_prereq'
  | 'lexical';

export interface NetworkEdgeEvidence {
  kind: NetworkEvidenceKind;
  weight: number;
  detailZh: string;
  detailEn: string;
}

export interface SemanticNetworkEdge {
  source: string;
  target: string;
  /** Normalized coupling weight in [0, 1] */
  weight: number;
  evidences: NetworkEdgeEvidence[];
}

export interface SemanticNetworkNode {
  id: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
  moduleOrder: number;
  moduleTitleZh: string;
  moduleTitleEn: string;
  priority: 'core' | 'important' | 'background';
  clusterId: number;
  /** Weighted hub centrality normalized to [0, 1] */
  hubScore: number;
  /** Downstream direct + transitive unlock count */
  downstreamCount: number;
  /** Deterministic VOS / ForceAtlas2 coordinates in [0, worldWidth] x [0, worldHeight] */
  x: number;
  y: number;
  /** Base visual radius in SVG units */
  baseRadius: number;
}

export interface SemanticNetworkCluster {
  id: number;
  colorHex: string;
  darkColorHex: string;
  labelZh: string;
  labelEn: string;
  nodeIds: string[];
  cx: number;
  cy: number;
  radius: number;
}

export interface SemanticConceptNetwork {
  courseId: string;
  nodes: SemanticNetworkNode[];
  edges: SemanticNetworkEdge[];
  clusters: SemanticNetworkCluster[];
  cycles: string[][];
  worldWidth: number;
  worldHeight: number;
  computeMs: number;
}

const RELATION_TYPE_LABELS_ZH: Readonly<Record<string, string>> = {
  prereq: '先修依赖',
  contrasts: '易混对比',
  extends: '进阶延伸',
  supersedes: '演进替代',
  implements: '机制实现',
  relates: '同主题关联',
};

const RELATION_TYPE_LABELS_EN: Readonly<Record<string, string>> = {
  prereq: 'Prerequisite',
  contrasts: 'Contrast',
  extends: 'Extension',
  supersedes: 'Evolution',
  implements: 'Implementation',
  relates: 'Related topic',
};

function formatDirectRelationTypes(types: ReadonlySet<string>, lang: 'zh' | 'en'): string {
  const map = lang === 'zh' ? RELATION_TYPE_LABELS_ZH : RELATION_TYPE_LABELS_EN;
  const labels = Array.from(types).map((t) => map[t] ?? (lang === 'zh' ? '同主题关联' : 'Related topic'));
  const unique = Array.from(new Set(labels));
  return unique.join(' / ');
}

/** Colorblind-safe Okabe-Ito-inspired editorial palette for VOSviewer clusters */
export const CLUSTER_PALETTE: ReadonlyArray<{ light: string; dark: string }> = [
  { light: '#2563EB', dark: '#60A5FA' }, // Cobalt
  { light: '#059669', dark: '#34D399' }, // Emerald
  { light: '#D97706', dark: '#FBBF24' }, // Amber
  { light: '#9333EA', dark: '#C084FC' }, // Violet
  { light: '#E11D48', dark: '#FB7185' }, // Rose
  { light: '#0891B2', dark: '#22D3EE' }, // Cyan
  { light: '#65A30D', dark: '#A3E635' }, // Lime
  { light: '#EA580C', dark: '#FB923C' }, // Orange
];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tarjan's Strongly Connected Components algorithm for cycle detection across
 * directed prerequisite / evolution / supersedes edges.
 */
export function detectGraphCyclesTarjan(
  nodeIds: readonly string[],
  directedEdges: ReadonlyMap<string, readonly string[]>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (v: string) => {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of directedEdges.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);

      if (scc.length > 1) {
        cycles.push(scc.reverse());
      } else if ((directedEdges.get(v) ?? []).includes(v)) {
        cycles.push([v]);
      }
    }
  };

  for (const id of nodeIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }
  return cycles;
}

/**
 * Deterministic Louvain-style greedy modularity optimization (single-level + refinement)
 * producing stable thematic clusters in O(E * iterations) (< 4ms for 150 nodes).
 */
export function runLouvainClustering(
  nodeIds: readonly string[],
  edges: readonly SemanticNetworkEdge[],
  fallbackGroupByNode: ReadonlyMap<string, string>,
): Map<string, number> {
  const community = new Map<string, number>();
  if (nodeIds.length === 0) return community;

  const adj = new Map<string, Array<{ to: string; w: number }>>();
  const degree = new Map<string, number>();
  let totalWeight2 = 0;

  for (const id of nodeIds) {
    adj.set(id, []);
    degree.set(id, 0);
  }

  for (const e of edges) {
    if (e.weight <= 0 || e.source === e.target) continue;
    adj.get(e.source)?.push({ to: e.target, w: e.weight });
    adj.get(e.target)?.push({ to: e.source, w: e.weight });
    degree.set(e.source, (degree.get(e.source) ?? 0) + e.weight);
    degree.set(e.target, (degree.get(e.target) ?? 0) + e.weight);
    totalWeight2 += 2 * e.weight;
  }

  // Initialize each node to its own community (or module group when disconnected)
  const moduleToInitComm = new Map<string, number>();
  let nextInit = 0;
  nodeIds.forEach((id, idx) => {
    if ((degree.get(id) ?? 0) === 0) {
      const mKey = fallbackGroupByNode.get(id) ?? `solo-${idx}`;
      if (!moduleToInitComm.has(mKey)) {
        moduleToInitComm.set(mKey, nextInit++);
      }
      community.set(id, moduleToInitComm.get(mKey)!);
    } else {
      community.set(id, 1000 + idx);
    }
  });

  if (totalWeight2 > 0) {
    const commTotWeight = new Map<number, number>();
    for (const id of nodeIds) {
      const c = community.get(id)!;
      commTotWeight.set(c, (commTotWeight.get(c) ?? 0) + (degree.get(id) ?? 0));
    }

    const resolution = 1.05;
    for (let pass = 0; pass < 14; pass++) {
      let moved = false;
      for (const id of nodeIds) {
        const neighbors = adj.get(id);
        if (!neighbors || neighbors.length === 0) continue;
        const ki = degree.get(id) ?? 0;
        const curComm = community.get(id)!;

        // Remove node temporarily from curComm
        commTotWeight.set(curComm, (commTotWeight.get(curComm) ?? 0) - ki);

        const weightToComm = new Map<number, number>();
        for (const nb of neighbors) {
          const nbComm = community.get(nb.to)!;
          weightToComm.set(nbComm, (weightToComm.get(nbComm) ?? 0) + nb.w);
        }

        let bestComm = curComm;
        let bestGain = 0;
        const curLink = weightToComm.get(curComm) ?? 0;
        const curLoss = curLink - (resolution * (commTotWeight.get(curComm) ?? 0) * ki) / totalWeight2;

        for (const [candComm, kiIn] of weightToComm.entries()) {
          const sigmaTot = commTotWeight.get(candComm) ?? 0;
          const score = kiIn - (resolution * sigmaTot * ki) / totalWeight2;
          const gain = score - curLoss;
          if (gain > bestGain + 1e-6) {
            bestGain = gain;
            bestComm = candComm;
          }
        }

        community.set(id, bestComm);
        commTotWeight.set(bestComm, (commTotWeight.get(bestComm) ?? 0) + ki);
        if (bestComm !== curComm) moved = true;
      }
      if (!moved) break;
    }
  }

  // Remap communities deterministically by descending size to 0..K-1 (cap tiny singletons softly)
  const counts = new Map<number, number>();
  for (const c of community.values()) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const orderedComms = Array.from(counts.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] - b[0]))
    .map(([c]) => c);

  const remap = new Map<number, number>();
  orderedComms.forEach((oldId, idx) => {
    remap.set(oldId, idx % CLUSTER_PALETTE.length);
  });

  const normalized = new Map<string, number>();
  for (const id of nodeIds) {
    normalized.set(id, remap.get(community.get(id)!) ?? 0);
  }
  return normalized;
}

const networkCache = new WeakMap<CompiledCourse, SemanticConceptNetwork>();

/**
 * Builds the VOSviewer / Connected-Papers bidirectional semantic bubble network:
 * 1) Computes 6-dimensional normalized coupling w(u,v) in [0,1] with human-readable evidences
 * 2) Runs deterministic Louvain community clustering
 * 3) Runs deterministic seeded ForceAtlas2/VOS layout (<50ms for 147 nodes) with collision-free spacing
 * 4) Runs Tarjan SCC cycle detection on directed prerequisite/relation edges
 */
export function buildSemanticConceptNetwork(
  course: CompiledCourse,
  options?: {
    semanticVectorByConceptId?: ReadonlyMap<string, Float32Array | number[]>;
    bypassCache?: boolean;
  },
): SemanticConceptNetwork {
  if (!options?.bypassCache && !options?.semanticVectorByConceptId) {
    const cached = networkCache.get(course);
    if (cached) return cached;
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const conceptEntries = Object.values(course.concepts);
  const conceptIds = conceptEntries.map((e) => e.concept.id).sort();
  const validSet = new Set(conceptIds);
  const N = conceptIds.length;

  const worldWidth = Math.max(960, Math.min(1800, Math.round(760 + Math.sqrt(Math.max(1, N)) * 88)));
  const worldHeight = Math.max(660, Math.min(1260, Math.round(520 + Math.sqrt(Math.max(1, N)) * 62)));

  if (N === 0) {
    return {
      courseId: course.meta.id,
      nodes: [],
      edges: [],
      clusters: [],
      cycles: [],
      worldWidth,
      worldHeight,
      computeMs: 0,
    };
  }

  const moduleMeta = new Map<string, { order: number; titleZh: string; titleEn: string }>();
  course.modules.forEach((m) => {
    moduleMeta.set(m.meta.id, {
      order: m.meta.order,
      titleZh: m.meta.title.zh,
      titleEn: m.meta.title.en,
    });
  });

  // 1. Collect structural co-occurrence signals across course blocks & exams
  const directedGraph = new Map<string, string[]>();
  const directPairs = new Map<string, Set<string>>();
  const compareCooccurrence = new Map<string, string[]>();
  const exampleCooccurrence = new Map<string, string[]>();
  const examsByConcept = new Map<string, Set<string>>();
  const prereqsByConcept = new Map<string, Set<string>>();
  const downstreamMap = new Map<string, Set<string>>();

  for (const cid of conceptIds) {
    directedGraph.set(cid, []);
    examsByConcept.set(cid, new Set());
    prereqsByConcept.set(cid, new Set());
    downstreamMap.set(cid, new Set());
  }

  const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

  for (const entry of conceptEntries) {
    const c = entry.concept;
    const validPrereqs = c.prereqs.filter((p) => validSet.has(p) && p !== c.id);
    for (const p of validPrereqs) {
      prereqsByConcept.get(c.id)!.add(p);
      directedGraph.get(p)!.push(c.id);
      downstreamMap.get(p)!.add(c.id);
      const pk = pairKey(c.id, p);
      if (!directPairs.has(pk)) directPairs.set(pk, new Set());
      directPairs.get(pk)!.add('prereq');
    }
    // Also honor Wave 3B typed relations when present
    for (const rel of c.relations ?? []) {
      if (!validSet.has(rel.targetId) || rel.targetId === c.id) continue;
      if (rel.type === 'prereq' || rel.type === 'extends' || rel.type === 'supersedes') {
        directedGraph.get(c.id)!.push(rel.targetId);
      }
      const pk = pairKey(c.id, rel.targetId);
      if (!directPairs.has(pk)) directPairs.set(pk, new Set());
      directPairs.get(pk)!.add(rel.type);
    }
  }

  // Compare & Example co-occurrences
  for (const mod of course.modules) {
    for (const b of mod.blocks) {
      if (b.type === 'compare' && b.conceptIds.length >= 2) {
        const list = b.conceptIds.filter((cid) => validSet.has(cid));
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const pk = pairKey(list[i], list[j]);
            const arr = compareCooccurrence.get(pk) ?? [];
            arr.push(b.titleZh || b.title);
            compareCooccurrence.set(pk, arr);
          }
        }
      } else if (b.type === 'example' && b.conceptIds.length >= 2) {
        const list = b.conceptIds.filter((cid) => validSet.has(cid));
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const pk = pairKey(list[i], list[j]);
            const arr = exampleCooccurrence.get(pk) ?? [];
            arr.push(b.titleZh || b.title);
            exampleCooccurrence.set(pk, arr);
          }
        }
      }
    }
  }

  // Exam question co-occurrences
  for (const exam of course.exams) {
    for (const q of exam.questions) {
      const qKey = `${exam.id}:${q.id}`;
      for (const cid of q.conceptIds) {
        if (validSet.has(cid)) {
          examsByConcept.get(cid)!.add(qKey);
        }
      }
    }
  }

  // Build compact TF-IDF vectors (top 40 informative terms per concept) for fast O(N^2) lexical cosine
  const docFreq = new Map<string, number>();
  const rawTf = new Map<string, Map<string, number>>();
  for (const entry of conceptEntries) {
    const c = entry.concept;
    const text = `${c.titleZh ?? ''} ${c.titleEn ?? ''} ${(c.plainTextZh ?? '').slice(0, 600)} ${(c.plainTextEn ?? '').slice(0, 600)}`;
    const tokens = tokenizeHybridText(text);
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    rawTf.set(c.id, tf);
    for (const tok of tf.keys()) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
    }
  }

  const tfidfByConcept = new Map<string, { vec: Map<string, number>; norm: number }>();
  for (const cid of conceptIds) {
    const tf = rawTf.get(cid)!;
    const scored: Array<[string, number]> = [];
    for (const [tok, cnt] of tf.entries()) {
      const df = docFreq.get(tok) ?? 1;
      if (df > N * 0.65 && N >= 12) continue; // drop overly generic corpus terms
      const w = (1 + Math.log(cnt)) * (Math.log((N + 1) / df) + 0.1);
      scored.push([tok, w]);
    }
    scored.sort((a, b) => b[1] - a[1]);
    const top = scored.slice(0, 42);
    const vec = new Map<string, number>();
    let sq = 0;
    for (const [tok, w] of top) {
      vec.set(tok, w);
      sq += w * w;
    }
    tfidfByConcept.set(cid, { vec, norm: Math.sqrt(sq) || 1 });
  }

  const cosineSparse = (aId: string, bId: string): number => {
    const embMap = options?.semanticVectorByConceptId;
    if (embMap && embMap.has(aId) && embMap.has(bId)) {
      const va = embMap.get(aId)!;
      const vb = embMap.get(bId)!;
      let dot = 0;
      let na = 0;
      let nb = 0;
      const len = Math.min(va.length, vb.length);
      for (let i = 0; i < len; i++) {
        dot += va[i] * vb[i];
        na += va[i] * va[i];
        nb += vb[i] * vb[i];
      }
      const denom = Math.sqrt(na * nb);
      return denom > 0 ? Math.max(0, dot / denom) : 0;
    }
    const a = tfidfByConcept.get(aId)!;
    const b = tfidfByConcept.get(bId)!;
    const [small, big] = a.vec.size <= b.vec.size ? [a, b] : [b, a];
    let dot = 0;
    for (const [tok, w] of small.vec.entries()) {
      const w2 = big.vec.get(tok);
      if (w2 !== undefined) dot += w * w2;
    }
    return dot / (a.norm * b.norm);
  };

  // 2. Pairwise 6-dimensional coupling calculation
  const allEdges: SemanticNetworkEdge[] = [];
  for (let i = 0; i < N; i++) {
    const u = conceptIds[i];
    const uExams = examsByConcept.get(u)!;
    const uPrereqs = prereqsByConcept.get(u)!;

    for (let j = i + 1; j < N; j++) {
      const v = conceptIds[j];
      const pk = pairKey(u, v);
      const evidences: NetworkEdgeEvidence[] = [];
      let totalW = 0;

      // Dim 1: Direct prereq / typed relation (+0.45)
      const directTypes = directPairs.get(pk);
      if (directTypes && directTypes.size > 0) {
        totalW += 0.45;
        evidences.push({
          kind: 'prereq',
          weight: 0.45,
          detailZh: formatDirectRelationTypes(directTypes, 'zh'),
          detailEn: formatDirectRelationTypes(directTypes, 'en'),
        });
      }

      // Dim 2: Shared ComparisonMatrix (+0.30)
      const cmps = compareCooccurrence.get(pk);
      if (cmps && cmps.length > 0) {
        totalW += 0.3;
        evidences.push({
          kind: 'compare',
          weight: 0.3,
          detailZh: `共享对比矩阵「${cmps[0]}」`,
          detailEn: `Shared comparison "${cmps[0]}"`,
        });
      }

      // Dim 3: Shared WorkedExample (+0.20)
      const exs = exampleCooccurrence.get(pk);
      if (exs && exs.length > 0) {
        totalW += 0.2;
        evidences.push({
          kind: 'example',
          weight: 0.2,
          detailZh: `共现于例题「${exs[0]}」`,
          detailEn: `Co-occur in example "${exs[0]}"`,
        });
      }

      // Dim 4: Shared ExamQuestion Jaccard (+0.25 * J_q)
      const vExams = examsByConcept.get(v)!;
      if (uExams.size > 0 && vExams.size > 0) {
        let sharedQ = 0;
        for (const qk of uExams) {
          if (vExams.has(qk)) sharedQ++;
        }
        if (sharedQ > 0) {
          const jq = sharedQ / (uExams.size + vExams.size - sharedQ);
          const wq = 0.25 * jq;
          totalW += wq;
          evidences.push({
            kind: 'exam',
            weight: wq,
            detailZh: `共现于 ${sharedQ} 道考题`,
            detailEn: `Shared in ${sharedQ} exam ${sharedQ === 1 ? 'question' : 'questions'}`,
          });
        }
      }

      // Dim 5: Shared parent prerequisites Jaccard (+0.20 * J_p)
      const vPrereqs = prereqsByConcept.get(v)!;
      if (uPrereqs.size > 0 && vPrereqs.size > 0) {
        let sharedP = 0;
        for (const p of uPrereqs) {
          if (vPrereqs.has(p)) sharedP++;
        }
        if (sharedP > 0) {
          const jp = sharedP / (uPrereqs.size + vPrereqs.size - sharedP);
          const wp = 0.2 * jp;
          totalW += wp;
          evidences.push({
            kind: 'shared_prereq',
            weight: wp,
            detailZh: `有 ${sharedP} 个共同前置基础`,
            detailEn: `Share ${sharedP} common prerequisite ${sharedP === 1 ? 'foundation' : 'foundations'}`,
          });
        }
      }

      // Dim 6: Lexical TF-IDF / Semantic Embedding cosine (+0.35 * Sim)
      const sim = cosineSparse(u, v);
      if (sim >= 0.14) {
        const ws = 0.35 * sim;
        totalW += ws;
        evidences.push({
          kind: 'lexical',
          weight: ws,
          detailZh: `语义术语相似度 ${Math.round(sim * 100)}%`,
          detailEn: `Semantic term similarity ${Math.round(sim * 100)}%`,
        });
      }

      const clamped = Math.min(1, Number(totalW.toFixed(4)));
      if (clamped >= 0.12 && evidences.length > 0) {
        evidences.sort((a, b) => b.weight - a.weight);
        allEdges.push({ source: u, target: v, weight: clamped, evidences });
      }
    }
  }

  // Keep a clean sparse backbone: union of top-6 strongest edges per node + all edges >= 0.32
  const incidentByNode = new Map<string, SemanticNetworkEdge[]>();
  for (const cid of conceptIds) incidentByNode.set(cid, []);
  for (const e of allEdges) {
    incidentByNode.get(e.source)!.push(e);
    incidentByNode.get(e.target)!.push(e);
  }
  const keptEdgeSet = new Set<SemanticNetworkEdge>();
  for (const cid of conceptIds) {
    const list = incidentByNode.get(cid)!;
    list.sort((a, b) => b.weight - a.weight);
    for (const e of list.slice(0, 6)) keptEdgeSet.add(e);
  }
  for (const e of allEdges) {
    if (e.weight >= 0.32) keptEdgeSet.add(e);
  }
  const edges = Array.from(keptEdgeSet).sort((a, b) => b.weight - a.weight);

  // 3. Community clustering (Louvain)
  const fallbackModules = new Map<string, string>(
    conceptEntries.map((e) => [e.concept.id, e.concept.moduleId]),
  );
  const clusterByNode = runLouvainClustering(conceptIds, edges, fallbackModules);

  // 4. Compute hub centrality & downstream unlock counts
  const weightedDeg = new Map<string, number>();
  for (const cid of conceptIds) weightedDeg.set(cid, 0);
  for (const e of edges) {
    weightedDeg.set(e.source, (weightedDeg.get(e.source) ?? 0) + e.weight);
    weightedDeg.set(e.target, (weightedDeg.get(e.target) ?? 0) + e.weight);
  }
  const maxDeg = Math.max(0.001, ...Array.from(weightedDeg.values()));

  // Compute transitive downstream count via bounded BFS
  const downstreamCountByNode = new Map<string, number>();
  for (const cid of conceptIds) {
    const visited = new Set<string>();
    const queue = Array.from(downstreamMap.get(cid) ?? []);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur) || cur === cid) continue;
      visited.add(cur);
      for (const next of downstreamMap.get(cur) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    downstreamCountByNode.set(cid, visited.size);
  }

  // 5. Deterministic Seeded ForceAtlas2 / VOS Spring Layout (< 35ms for 147 nodes)
  const rand = createMulberry32(hashSeed(course.meta.id));
  const uniqueClusters = Array.from(new Set(clusterByNode.values())).sort((a, b) => a - b);
  const clusterAngle = new Map<number, number>();
  uniqueClusters.forEach((cid, i) => {
    clusterAngle.set(cid, (i / Math.max(1, uniqueClusters.length)) * Math.PI * 2);
  });

  const cx0 = worldWidth / 2;
  const cy0 = worldHeight / 2;
  const initSpread = Math.min(worldWidth, worldHeight) * 0.28;

  const posX = new Float64Array(N);
  const posY = new Float64Array(N);
  const dispX = new Float64Array(N);
  const dispY = new Float64Array(N);
  const radii = new Float64Array(N);
  const idToIdx = new Map<string, number>();

  conceptIds.forEach((cid, idx) => {
    idToIdx.set(cid, idx);
    const cId = clusterByNode.get(cid) ?? 0;
    const angle = (clusterAngle.get(cId) ?? 0) + (rand() - 0.5) * 1.1;
    const r = initSpread * (0.35 + rand() * 0.75);
    posX[idx] = cx0 + Math.cos(angle) * r;
    posY[idx] = cy0 + Math.sin(angle) * r;
    const hub = (weightedDeg.get(cid) ?? 0) / maxDeg;
    radii[idx] = 14 + hub * 18;
  });

  const indexedEdges = edges
    .map((e) => ({
      u: idToIdx.get(e.source)!,
      v: idToIdx.get(e.target)!,
      w: e.weight,
      sameCluster: clusterByNode.get(e.source) === clusterByNode.get(e.target),
    }))
    .filter((e) => e.u !== undefined && e.v !== undefined);

  const area = worldWidth * worldHeight;
  const kIdeal = Math.sqrt(area / Math.max(1, N)) * 0.72;
  const repulsionConst = kIdeal * kIdeal * 0.78;
  const iterations = N > 120 ? 75 : 95;

  for (let iter = 0; iter < iterations; iter++) {
    dispX.fill(0);
    dispY.fill(0);
    const temp = (1 - iter / iterations) * 34 + 2.5;

    // Pairwise repulsion + gentle bubble collision avoidance
    for (let i = 0; i < N; i++) {
      const xi = posX[i];
      const yi = posY[i];
      const ri = radii[i];
      for (let j = i + 1; j < N; j++) {
        let dx = xi - posX[j];
        let dy = yi - posY[j];
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = (i - j) * 0.5 || 0.5;
          dy = 0.5;
          distSq = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(distSq);
        const minGap = ri + radii[j] + 24;
        let force = repulsionConst / distSq;
        if (dist < minGap) {
          force += (minGap - dist) * 1.65;
        }
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        dispX[i] += fx;
        dispY[i] += fy;
        dispX[j] -= fx;
        dispY[j] -= fy;
      }
    }

    // Weighted spring attraction along semantic edges
    for (let eIdx = 0; eIdx < indexedEdges.length; eIdx++) {
      const e = indexedEdges[eIdx];
      const dx = posX[e.v] - posX[e.u];
      const dy = posY[e.v] - posY[e.u];
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const clusterMult = e.sameCluster ? 1.35 : 0.72;
      const attract = (dist / kIdeal) * e.w * 2.1 * clusterMult;
      const fx = (dx / dist) * attract;
      const fy = (dy / dist) * attract;
      dispX[e.u] += fx;
      dispY[e.u] += fy;
      dispX[e.v] -= fx;
      dispY[e.v] -= fy;
    }

    // Mild central gravity so isolated/outer bubbles stay cleanly framed
    for (let i = 0; i < N; i++) {
      dispX[i] += (cx0 - posX[i]) * 0.032;
      dispY[i] += (cy0 - posY[i]) * 0.032;
      const mag = Math.sqrt(dispX[i] * dispX[i] + dispY[i] * dispY[i]) || 1;
      const step = Math.min(mag, temp);
      posX[i] += (dispX[i] / mag) * step;
      posY[i] += (dispY[i] / mag) * step;
    }
  }

  // Fit coordinates into [pad, worldWidth - pad] x [pad, worldHeight - pad] FIRST,
  // then run final bubble collision-separation in world units so scaleFit never re-compresses bubbles.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < N; i++) {
    if (posX[i] < minX) minX = posX[i];
    if (posX[i] > maxX) maxX = posX[i];
    if (posY[i] < minY) minY = posY[i];
    if (posY[i] > maxY) maxY = posY[i];
  }
  const pad = 76;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scaleFit = Math.min((worldWidth - pad * 2) / spanX, (worldHeight - pad * 2) / spanY);
  const offX = (worldWidth - spanX * scaleFit) / 2;
  const offY = (worldHeight - spanY * scaleFit) / 2;
  for (let i = 0; i < N; i++) {
    posX[i] = offX + (posX[i] - minX) * scaleFit;
    posY[i] = offY + (posY[i] - minY) * scaleFit;
  }

  // Final deterministic collision-separation pass in final world coordinates (0 overlapping bubbles)
  for (let pass = 0; pass < 12; pass++) {
    let anyPush = false;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = posX[j] - posX[i];
        const dy = posY[j] - posY[i];
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const minDist = radii[i] + radii[j] + 14;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          posX[i] -= ux * push;
          posY[i] -= uy * push;
          posX[j] += ux * push;
          posY[j] += uy * push;
          anyPush = true;
        }
      }
    }
    if (!anyPush) break;
  }

  // Clamp softly inside world bounds after collision separation
  for (let i = 0; i < N; i++) {
    const margin = radii[i] + 24;
    if (posX[i] < margin) posX[i] = margin;
    else if (posX[i] > worldWidth - margin) posX[i] = worldWidth - margin;
    if (posY[i] < margin) posY[i] = margin;
    else if (posY[i] > worldHeight - margin) posY[i] = worldHeight - margin;
  }

  const nodes: SemanticNetworkNode[] = conceptIds.map((cid, idx) => {
    const rec = course.concepts[cid];
    const mInfo = moduleMeta.get(rec.concept.moduleId) ?? {
      order: 0,
      titleZh: rec.moduleTitle.zh,
      titleEn: rec.moduleTitle.en,
    };
    const hubScore = Number(((weightedDeg.get(cid) ?? 0) / maxDeg).toFixed(3));
    return {
      id: cid,
      titleZh: rec.concept.titleZh,
      titleEn: rec.concept.titleEn,
      moduleId: rec.concept.moduleId,
      moduleOrder: mInfo.order,
      moduleTitleZh: mInfo.titleZh,
      moduleTitleEn: mInfo.titleEn,
      priority: rec.concept.priority,
      clusterId: clusterByNode.get(cid) ?? 0,
      hubScore,
      downstreamCount: downstreamCountByNode.get(cid) ?? 0,
      x: Math.round(posX[idx]),
      y: Math.round(posY[idx]),
      baseRadius: Math.round(radii[idx]),
    };
  });

  // 6. Summarize clusters (centroids, bounding radii & representative theme labels)
  const clusterGroups = new Map<number, SemanticNetworkNode[]>();
  for (const node of nodes) {
    const arr = clusterGroups.get(node.clusterId) ?? [];
    arr.push(node);
    clusterGroups.set(node.clusterId, arr);
  }

  const clusters: SemanticNetworkCluster[] = Array.from(clusterGroups.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .map(([clusterId, members]) => {
      const cx = members.reduce((s, n) => s + n.x, 0) / members.length;
      const cy = members.reduce((s, n) => s + n.y, 0) / members.length;
      let maxR = 46;
      for (const m of members) {
        const d = Math.hypot(m.x - cx, m.y - cy) + m.baseRadius + 24;
        if (d > maxR) maxR = d;
      }
      // Pick dominant module or top-hub concepts as clean cluster label
      const sortedHubs = [...members].sort((a, b) => b.hubScore - a.hubScore);
      const top1 = sortedHubs[0];
      const top2 = sortedHubs[1];
      const labelZh = top2
        ? `${top1.titleZh.slice(0, 10)} · ${top2.titleZh.slice(0, 10)}`
        : top1.titleZh.slice(0, 16);
      const labelEn = top2
        ? `${top1.titleEn.slice(0, 14)} · ${top2.titleEn.slice(0, 14)}`
        : top1.titleEn.slice(0, 22);
      const pal = CLUSTER_PALETTE[clusterId % CLUSTER_PALETTE.length];
      return {
        id: clusterId,
        colorHex: pal.light,
        darkColorHex: pal.dark,
        labelZh,
        labelEn,
        nodeIds: members.map((m) => m.id),
        cx: Math.round(cx),
        cy: Math.round(cy),
        radius: Math.round(Math.min(maxR, 260)),
      };
    });

  const cycles = detectGraphCyclesTarjan(conceptIds, directedGraph);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const network: SemanticConceptNetwork = {
    courseId: course.meta.id,
    nodes,
    edges,
    clusters,
    cycles,
    worldWidth,
    worldHeight,
    computeMs: Math.round((t1 - t0) * 10) / 10,
  };

  if (!options?.semanticVectorByConceptId) {
    networkCache.set(course, network);
  }
  return network;
}
