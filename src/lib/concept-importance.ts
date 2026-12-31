import type { CompiledConceptBlock, CompiledCourse, ImportanceTier, MasteryStatus, Priority } from '@schema/index';
import type { ConceptProgressRecord, StoredFsrsCard, WrongItemRecord } from '@/engine/db';
import { buildSemanticConceptNetwork } from '@/lib/concept-network';
import type { UiLocale } from '@/lib/i18n';
import { masteryToScore } from '@/lib/mastery';

export type { ImportanceTier };

/**
 * Pure tier mapper kept local to frontend runtime so `src/` never value-imports `@schema/index`
 * (keeping Zod authoring schemas out of client/portable bundles).
 */
export function importanceScoreToTier(score: number): ImportanceTier {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped >= 85) return 'S';
  if (clamped >= 70) return 'A';
  if (clamped >= 55) return 'B';
  if (clamped >= 40) return 'C';
  return 'D';
}

export const IMPORTANCE_TIERS: readonly ImportanceTier[] = ['S', 'A', 'B', 'C', 'D'];
export const HIDE_LOW_IMPORTANCE_TIERS: readonly ImportanceTier[] = ['S', 'A', 'B'];
export const CORE_FOCUS_IMPORTANCE_TIERS: readonly ImportanceTier[] = ['S', 'A'];

export interface ImportanceTierMeta {
  tier: ImportanceTier;
  minScore: number;
  maxScore: number;
  rangeLabel: string;
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  badgeVariant: 'core' | 'warn' | 'primary' | 'neutral';
  dotClass: string;
  pillClass: string;
}

export const IMPORTANCE_TIER_META: Record<ImportanceTier, ImportanceTierMeta> = {
  S: {
    tier: 'S',
    minScore: 85,
    maxScore: 100,
    rangeLabel: '85–100',
    labelZh: 'S · 必考核心',
    labelEn: 'S · Must-Know Core',
    shortZh: 'S 必考',
    shortEn: 'S Core',
    badgeVariant: 'core',
    dotClass: 'bg-sem-core',
    pillClass: 'border-sem-core/45 bg-sem-core-soft/65 text-sem-core',
  },
  A: {
    tier: 'A',
    minScore: 70,
    maxScore: 84,
    rangeLabel: '70–84',
    labelZh: 'A · 高频重点',
    labelEn: 'A · High-Yield',
    shortZh: 'A 重点',
    shortEn: 'A High',
    badgeVariant: 'warn',
    dotClass: 'bg-sem-warn',
    pillClass: 'border-sem-warn/45 bg-sem-warn-soft/65 text-sem-warn',
  },
  B: {
    tier: 'B',
    minScore: 55,
    maxScore: 69,
    rangeLabel: '55–69',
    labelZh: 'B · 常规常考',
    labelEn: 'B · Standard',
    shortZh: 'B 常规',
    shortEn: 'B Std',
    badgeVariant: 'primary',
    dotClass: 'bg-primary',
    pillClass: 'border-primary/40 bg-primary-soft/60 text-primary',
  },
  C: {
    tier: 'C',
    minScore: 40,
    maxScore: 54,
    rangeLabel: '40–54',
    labelZh: 'C · 补充细节',
    labelEn: 'C · Supplementary',
    shortZh: 'C 补充',
    shortEn: 'C Supp',
    badgeVariant: 'neutral',
    dotClass: 'bg-sem-neutral',
    pillClass: 'border-border bg-surface-subtle text-muted-foreground',
  },
  D: {
    tier: 'D',
    minScore: 0,
    maxScore: 39,
    rangeLabel: '0–39',
    labelZh: 'D · 低重要度',
    labelEn: 'D · Low Priority',
    shortZh: 'D 低优',
    shortEn: 'D Low',
    badgeVariant: 'neutral',
    dotClass: 'bg-muted-foreground/50',
    pillClass: 'border-border/80 bg-surface-subtle/60 text-muted-foreground',
  },
};

export interface ConceptImportanceBreakdown {
  basePts: number;
  maxBasePts: number;
  examPts: number;
  maxExamPts: number;
  topologyPts: number;
  maxTopologyPts: number;
  depthPts: number;
  maxDepthPts: number;
}

export interface ConceptImportanceRecord {
  conceptId: string;
  /** Objective, transparent 0–100 importance score (100% decoupled from personal mistakes). */
  score: number;
  tier: ImportanceTier;
  hasExams: boolean;
  explicitImportance?: number;
  breakdown: ConceptImportanceBreakdown;
  /** Total distinct exam questions referencing this concept across all mock exams. */
  examQuestionCount: number;
  /** Number of distinct exam papers covering this concept. */
  examPaperCount: number;
  /** Total exam papers in this course. */
  examTotalPapers: number;
  /** Total marks allocated across questions referencing this concept. */
  examMarksTotal: number;
  /** Transitive downstream concepts unlocked by this concept. */
  downstreamCount: number;
  /** Semantic hub centrality in [0, 1]. */
  hubScore: number;
  /** Number of comparison matrices referencing this concept. */
  compareCount: number;
  /** Number of worked examples referencing this concept. */
  exampleCount: number;
  /** Number of precision cloze items on this concept. */
  clozeCount: number;
  /** Richness count of formula / diagram / code / table / bullet signals (0..4). */
  richMediaSignals: number;
}

export interface PersonalWeaknessInput {
  unresolvedWrongHits: number;
  fsrsLapses: number;
  masteryStatus: MasteryStatus;
  aiAskCount: number;
  activeWeaknessSignals?: number;
}

export interface PersonalWeaknessRecord {
  conceptId: string;
  /** Personal urgency / weakness score in [0, 100], completely separate from Objective Importance. */
  score: number;
  unresolvedWrongCount: number;
  unresolvedWrongHits: number;
  lapses: number;
  aiAskCount: number;
  masteryScore: number;
  activeWeaknessSignals: number;
}

const HIGH_SIGNAL_REASON_RE =
  /exam|pitfall|trap|must|core|high[- ]?yield|critical|必考|高频|易错|核心|重点|常考|陷阱/i;
const KATEX_RE = /class="[^"]*\bkatex\b(?!-)/i;
const DIAGRAM_RE = /sk-inline-diagram|<svg(?:\s[^>]*)?>/i;
const CODE_RE = /<pre(?:\s[^>]*)?>/i;
const TABLE_RE = /<table(?:\s[^>]*)?>/i;
const LI_TAG_RE = /<li(?:\s[^>]*)?>/gi;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function computeRawBasePts(concept: CompiledConceptBlock): number {
  if (typeof concept.importance === 'number' && Number.isFinite(concept.importance)) {
    return clamp(Math.round(clamp(concept.importance, 0, 100) * 0.3), 0, 30);
  }
  const priorityBase: Record<Priority, number> = {
    core: 25,
    important: 15,
    background: 5,
  };
  const base = priorityBase[concept.priority] ?? 15;
  let bonus = 0;
  const reason = concept.reason?.trim() ?? '';
  if (reason.length > 0) bonus += 2;
  if (concept.memoryAnchor?.trim()) bonus += 2;
  if (HIGH_SIGNAL_REASON_RE.test(reason) || Boolean(concept.sourceRef?.trim())) {
    bonus += 1;
  }
  return clamp(base + Math.min(5, bonus), 0, 30);
}

const importanceCache = new WeakMap<CompiledCourse, Map<string, ConceptImportanceRecord>>();

/**
 * Pure, deterministic, WeakMap-cached 0–100 Quantified Concept Importance Engine.
 *
 * Strictly objective (ZERO personal mistakes/lapses/AI asks mixed in):
 * - With exams (100 pts): Syllabus/Author (30) + Mock Exam Empirical Coverage (35) + Graph Hub (20) + Pedagogical Density (15)
 * - Without exams (100 pts): Gracefully re-normalized across Syllabus/Author (46) + Graph Hub (31) + Pedagogical Density (23)
 */
export function getCourseConceptImportanceMap(
  course: CompiledCourse,
): ReadonlyMap<string, ConceptImportanceRecord> {
  const cached = importanceCache.get(course);
  if (cached) return cached;

  const conceptIds = Object.keys(course.concepts ?? {});
  const result = new Map<string, ConceptImportanceRecord>();
  if (conceptIds.length === 0) {
    importanceCache.set(course, result);
    return result;
  }

  const validSet = new Set(conceptIds);
  const exams = course.exams ?? [];
  const totalExamQuestions = exams.reduce((acc, ex) => acc + (ex.questions?.length ?? 0), 0);
  const hasExams = exams.length > 0 && totalExamQuestions > 0;
  const examTotalPapers = exams.length;

  // 1. Empirical mock exam coverage strictly from `course.exams`
  const examQuestionsByConcept = new Map<string, Set<string>>();
  const examPapersByConcept = new Map<string, Set<string>>();
  const examMarksByConcept = new Map<string, number>();
  for (const cid of conceptIds) {
    examQuestionsByConcept.set(cid, new Set());
    examPapersByConcept.set(cid, new Set());
    examMarksByConcept.set(cid, 0);
  }

  for (const exam of exams) {
    for (const q of exam.questions ?? []) {
      const qKey = `${exam.id}:${q.id}`;
      const uniqCids = new Set(q.conceptIds ?? []);
      for (const cid of uniqCids) {
        if (!validSet.has(cid)) continue;
        const qSet = examQuestionsByConcept.get(cid)!;
        if (!qSet.has(qKey)) {
          qSet.add(qKey);
          examPapersByConcept.get(cid)!.add(exam.id);
          examMarksByConcept.set(cid, (examMarksByConcept.get(cid) ?? 0) + (q.marks || 0));
        }
      }
    }
  }

  let maxExamQ = 0;
  let maxExamMarks = 0;
  for (const cid of conceptIds) {
    const qc = examQuestionsByConcept.get(cid)!.size;
    const mk = examMarksByConcept.get(cid) ?? 0;
    if (qc > maxExamQ) maxExamQ = qc;
    if (mk > maxExamMarks) maxExamMarks = mk;
  }

  // 2. Structural hub & transitive downstream unlock counts from deterministic semantic network
  const network = buildSemanticConceptNetwork(course);
  const nodeById = new Map(network.nodes.map((n) => [n.id, n]));
  let maxDownstream = 0;
  for (const n of network.nodes) {
    if (n.downstreamCount > maxDownstream) maxDownstream = n.downstreamCount;
  }

  // 3. Pedagogical density counts (comparisons + worked examples)
  const compareCountByConcept = new Map<string, number>();
  const exampleCountByConcept = new Map<string, number>();
  for (const mod of course.modules ?? []) {
    for (const block of mod.blocks ?? []) {
      if (block.type === 'compare') {
        for (const cid of new Set(block.conceptIds ?? [])) {
          if (validSet.has(cid)) {
            compareCountByConcept.set(cid, (compareCountByConcept.get(cid) ?? 0) + 1);
          }
        }
      } else if (block.type === 'example') {
        for (const cid of new Set(block.conceptIds ?? [])) {
          if (validSet.has(cid)) {
            exampleCountByConcept.set(cid, (exampleCountByConcept.get(cid) ?? 0) + 1);
          }
        }
      }
    }
  }

  // Cap exam normalization denominators (8 Qs / 28 marks) so a single outlier summary card
  // referenced by 15+ questions never compresses 4-paper high-yield core topics out of S-tier.
  const denomQ = Math.max(3, Math.min(8, maxExamQ));
  const denomMarks = Math.max(10, Math.min(28, maxExamMarks));
  // Cap transitive downstream reference at 12 so foundational hub concepts unlocking >=10 concepts
  // aren't compressed by a single course root node with 80+ transitive descendants.
  const denomDown = Math.max(3, Math.min(12, maxDownstream));

  for (const cid of conceptIds) {
    const rec = course.concepts[cid];
    const concept = rec.concept;
    const rawBase = computeRawBasePts(concept);

    const examQuestionCount = examQuestionsByConcept.get(cid)!.size;
    const examPaperCount = examPapersByConcept.get(cid)!.size;
    const examMarksTotal = Number((examMarksByConcept.get(cid) ?? 0).toFixed(1));

    let rawExam = 0;
    if (hasExams && examQuestionCount > 0) {
      const qNorm = Math.min(1, Math.log1p(examQuestionCount) / Math.log1p(denomQ));
      const paperNorm = examTotalPapers > 0 ? examPaperCount / examTotalPapers : 0;
      const marksNorm = Math.min(1, Math.log1p(examMarksTotal) / Math.log1p(denomMarks));
      rawExam = clamp(Math.round(qNorm * 16 + paperNorm * 11 + marksNorm * 8), 0, 35);
    }

    const netNode = nodeById.get(cid);
    const downstreamCount = netNode?.downstreamCount ?? 0;
    const hubScore = netNode?.hubScore ?? 0;
    const downNorm = Math.min(1, Math.log1p(downstreamCount) / Math.log1p(denomDown));
    const hubNorm = Math.sqrt(clamp(hubScore, 0, 1));
    const rawTopology = clamp(Math.round(downNorm * 11 + hubNorm * 9), 0, 20);

    const compareCount = Math.max(
      compareCountByConcept.get(cid) ?? 0,
      rec.relatedComparisons?.length ?? 0,
    );
    const exampleCount = exampleCountByConcept.get(cid) ?? 0;
    const clozeCount = concept.clozeItems?.length ?? 0;
    const combinedHtml = `${concept.enHtml ?? ''}\n${concept.zhHtml ?? ''}`;
    const primaryBullets = Math.max(
      ((concept.enHtml ?? '').match(LI_TAG_RE) ?? []).length,
      ((concept.zhHtml ?? '').match(LI_TAG_RE) ?? []).length,
    );
    let richMediaSignals = 0;
    if (KATEX_RE.test(combinedHtml)) richMediaSignals++;
    if (DIAGRAM_RE.test(combinedHtml)) richMediaSignals++;
    if (CODE_RE.test(combinedHtml)) richMediaSignals++;
    if (TABLE_RE.test(combinedHtml)) richMediaSignals++;
    if (primaryBullets >= 3) richMediaSignals++;
    richMediaSignals = Math.min(4, richMediaSignals);

    const comparePts = Math.min(4, compareCount * 2);
    const examplePts = Math.min(3, exampleCount * 2);
    const clozePts = Math.min(4, clozeCount >= 3 ? 4 : clozeCount >= 2 ? 3 : clozeCount >= 1 ? 2 : 0);
    const rawDepth = clamp(comparePts + examplePts + clozePts + richMediaSignals, 0, 15);

    let breakdown: ConceptImportanceBreakdown;
    let score: number;
    if (hasExams) {
      breakdown = {
        basePts: rawBase,
        maxBasePts: 30,
        examPts: rawExam,
        maxExamPts: 35,
        topologyPts: rawTopology,
        maxTopologyPts: 20,
        depthPts: rawDepth,
        maxDepthPts: 15,
      };
      score = clamp(rawBase + rawExam + rawTopology + rawDepth, 0, 100);
    } else {
      // Gracefully re-normalize 30:20:15 (sum 65) onto full 0..100 scale (46 + 31 + 23 = 100)
      const basePts = clamp(Math.round((rawBase / 30) * 46), 0, 46);
      const topologyPts = clamp(Math.round((rawTopology / 20) * 31), 0, 31);
      const depthPts = clamp(Math.round((rawDepth / 15) * 23), 0, 23);
      breakdown = {
        basePts,
        maxBasePts: 46,
        examPts: 0,
        maxExamPts: 0,
        topologyPts,
        maxTopologyPts: 31,
        depthPts,
        maxDepthPts: 23,
      };
      score = clamp(basePts + topologyPts + depthPts, 0, 100);
    }

    const tier = importanceScoreToTier(score);
    result.set(cid, {
      conceptId: cid,
      score,
      tier,
      hasExams,
      ...(typeof concept.importance === 'number' && Number.isFinite(concept.importance)
        ? { explicitImportance: clamp(Math.round(concept.importance), 0, 100) }
        : {}),
      breakdown,
      examQuestionCount,
      examPaperCount,
      examTotalPapers,
      examMarksTotal,
      downstreamCount,
      hubScore,
      compareCount,
      exampleCount,
      clozeCount,
      richMediaSignals,
    });
  }

  importanceCache.set(course, result);
  return result;
}

export function getConceptImportance(
  course: CompiledCourse,
  conceptId: string,
): ConceptImportanceRecord | undefined {
  return getCourseConceptImportanceMap(course).get(conceptId);
}

export function formatImportanceEvidenceTooltip(
  rec: ConceptImportanceRecord,
  locale: UiLocale,
): string {
  const isEn = locale === 'en';
  const meta = IMPORTANCE_TIER_META[rec.tier];
  const b = rec.breakdown;
  const header = `${isEn ? meta.labelEn : meta.labelZh} (${rec.score}/100)`;
  const dims: string[] = [];
  dims.push(
    isEn
      ? `Syllabus & Priority: ${b.basePts}/${b.maxBasePts}${rec.explicitImportance !== undefined ? ` (authored ${rec.explicitImportance})` : ''}`
      : `大纲权重：${b.basePts}/${b.maxBasePts}${rec.explicitImportance !== undefined ? `（显式标注 ${rec.explicitImportance}）` : ''}`,
  );
  if (rec.hasExams) {
    dims.push(
      isEn
        ? `Mock Exam Coverage: ${b.examPts}/${b.maxExamPts} (${rec.examQuestionCount} Qs across ${rec.examPaperCount}/${rec.examTotalPapers} papers, ${rec.examMarksTotal} marks)`
        : `模拟卷考频：${b.examPts}/${b.maxExamPts}（命中 ${rec.examQuestionCount} 题 · 覆盖 ${rec.examPaperCount}/${rec.examTotalPapers} 套卷 · 共 ${rec.examMarksTotal} 分）`,
    );
  }
  dims.push(
    isEn
      ? `Knowledge Graph Hub: ${b.topologyPts}/${b.maxTopologyPts} (unlocks ${rec.downstreamCount}, hub ${Math.round(rec.hubScore * 100)}%)`
      : `关联中心度：${b.topologyPts}/${b.maxTopologyPts}（解锁下游 ${rec.downstreamCount} 项 · 中心度 ${Math.round(rec.hubScore * 100)}%）`,
  );
  dims.push(
    isEn
      ? `Pedagogical Density: ${b.depthPts}/${b.maxDepthPts} (${rec.compareCount} compare · ${rec.exampleCount} examples · ${rec.clozeCount} cloze)`
      : `教学密度：${b.depthPts}/${b.maxDepthPts}（${rec.compareCount} 辨析 · ${rec.exampleCount} 例题 · ${rec.clozeCount} 挖空）`,
  );
  return `${header}\n${dims.join('\n')}`;
}

/**
 * Pure helper for Personal Urgency / Weakness Score (0–100), completely decoupled from Objective Importance.
 */
export function computePersonalWeaknessScore(input: PersonalWeaknessInput): number {
  const wrongPts =
    input.unresolvedWrongHits > 0
      ? clamp(Math.round((Math.log1p(input.unresolvedWrongHits) / Math.log1p(6)) * 40), 0, 40)
      : 0;
  const lapsePts =
    input.fsrsLapses > 0
      ? clamp(Math.round((Math.log1p(input.fsrsLapses) / Math.log1p(6)) * 25), 0, 25)
      : 0;
  const masteryScore = masteryToScore(input.masteryStatus);
  const masteryPtsMap: Record<number, number> = {
    0: 0,
    1: 25,
    2: 19,
    3: 11,
    4: 3,
    5: 0,
  };
  const masteryPts = masteryPtsMap[masteryScore] ?? 0;
  const aiPts =
    input.aiAskCount > 0
      ? clamp(Math.round((Math.log1p(input.aiAskCount) / Math.log1p(5)) * 10), 0, 10)
      : 0;
  const manualWeakPts = (input.activeWeaknessSignals ?? 0) > 0 ? 12 : 0;

  return clamp(wrongPts + lapsePts + masteryPts + aiPts + manualWeakPts, 0, 100);
}

export function computeCoursePersonalWeaknessMap(
  course: CompiledCourse,
  state: {
    wrongItems: readonly WrongItemRecord[];
    fsrsCards: readonly StoredFsrsCard[];
    conceptProgress: Readonly<Record<string, ConceptProgressRecord>>;
    getConceptStatus: (conceptId: string) => MasteryStatus;
  },
): Map<string, PersonalWeaknessRecord> {
  const conceptIds = Object.keys(course.concepts ?? {});
  const wrongCountByConcept = new Map<string, number>();
  const wrongHitsByConcept = new Map<string, number>();
  for (const w of state.wrongItems) {
    if (w.resolved) continue;
    for (const cid of w.conceptIds) {
      wrongCountByConcept.set(cid, (wrongCountByConcept.get(cid) ?? 0) + 1);
      wrongHitsByConcept.set(
        cid,
        (wrongHitsByConcept.get(cid) ?? 0) + Math.max(1, w.wrongCount || 1),
      );
    }
  }

  const lapsesByConcept = new Map<string, number>();
  for (const card of state.fsrsCards) {
    if (card.conceptId && card.lapses > 0) {
      lapsesByConcept.set(card.conceptId, (lapsesByConcept.get(card.conceptId) ?? 0) + card.lapses);
    }
  }

  const map = new Map<string, PersonalWeaknessRecord>();
  for (const cid of conceptIds) {
    const progress = state.conceptProgress[cid];
    const unresolvedWrongCount = wrongCountByConcept.get(cid) ?? 0;
    const unresolvedWrongHits = wrongHitsByConcept.get(cid) ?? 0;
    const lapses = lapsesByConcept.get(cid) ?? 0;
    const aiAskCount = progress?.aiAskCount ?? 0;
    const activeWeaknessSignals = (progress?.weaknessSignals ?? []).filter(
      (s) => !s.resolvedAt,
    ).length;
    const masteryStatus = state.getConceptStatus(cid);
    const masteryScore = masteryToScore(masteryStatus);

    const score = computePersonalWeaknessScore({
      unresolvedWrongHits,
      fsrsLapses: lapses,
      masteryStatus,
      aiAskCount,
      activeWeaknessSignals,
    });

    map.set(cid, {
      conceptId: cid,
      score,
      unresolvedWrongCount,
      unresolvedWrongHits,
      lapses,
      aiAskCount,
      masteryScore,
      activeWeaknessSignals,
    });
  }
  return map;
}
