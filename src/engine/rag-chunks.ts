import type {
  CompiledBilingualBlock,
  CompiledCalloutBlock,
  CompiledCompareBlock,
  CompiledConceptBlock,
  CompiledCourse,
  CompiledExampleBlock,
  CompiledProseBlock,
} from '@schema/index';
import { getConceptTopologyNeighborhood } from '@/lib/concept-topology';

export type RagChunkBlockType =
  | 'concept'
  | 'compare'
  | 'example'
  | 'callout'
  | 'prose'
  | 'bilingual'
  | 'user_note';

export interface PassageChunk {
  chunkId: string;
  courseId: string;
  moduleId: string;
  moduleTitleZh: string;
  moduleTitleEn: string;
  blockId: string;
  blockType: RagChunkBlockType;
  conceptId?: string;
  conceptIds: string[];
  title: string;
  titleEn?: string;
  textEn: string;
  textZh: string;
  combinedText: string;
  contentHash: string;
  prevChunkId?: string;
  nextChunkId?: string;
}

export interface SourceCitationItem {
  /** 1-based source number matching `[S1]`, `[S2]`, ... */
  num: number;
  label: string;
  kind: RagChunkBlockType | 'glossary' | 'question';
  moduleId: string;
  blockId?: string;
  conceptId?: string;
  /** Short 2–3 line preview shown on hover tooltip */
  excerpt: string;
}

export interface RankedPassageHit {
  chunk: PassageChunk;
  bm25Score: number;
  graphBoost: number;
  vectorScore: number;
  finalScore: number;
}

export interface HybridRetrievalResult {
  hits: RankedPassageHit[];
  lowConfidence: boolean;
  topRawBm25: number;
  usedVectorFusion: boolean;
}

function stripHtmlSimple(html: string | undefined): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Deterministic FNV-1a 32-bit hex digest for incremental Tier-2 vector caching. */
export function computeContentHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const ENGLISH_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'into', 'than', 'then',
  'when', 'what', 'which', 'how', 'why', 'who', 'about', 'their', 'there',
]);

function stemEnglishToken(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4 && !word.endsWith('ses')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

/**
 * 3-Layer Hybrid Tokenizer:
 * 1) CJK character bigrams (with 1-char fallback)
 * 2) English lowercased + lightweight Porter-style stemming
 * 3) Code/camelCase/snake_case/kebab-case identifier splitting (e.g. `WriteAheadLog` -> `write`, `ahead`, `log`)
 */
export function tokenizeHybridText(text: string): string[] {
  if (!text) return [];
  const tokens: string[] = [];

  // Layer 3 + Layer 2: code identifiers & Latin/numeric words
  for (const match of text.matchAll(/[A-Za-z][A-Za-z0-9_+-]*|\d+(?:\.\d+)?/g)) {
    const raw = match[0];
    const lower = raw.toLowerCase();
    if (lower.length >= 2 && !ENGLISH_STOPWORDS.has(lower)) {
      tokens.push(stemEnglishToken(lower));
    }
    // Split camelCase / snake_case / kebab-case sub-parts
    const parts = raw
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[_\-+/.\s]+/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length >= 2 && !ENGLISH_STOPWORDS.has(p));
    if (parts.length > 1) {
      for (const part of parts) {
        tokens.push(stemEnglishToken(part));
      }
    }
  }

  // Layer 1: CJK bigrams
  for (const match of text.matchAll(/[\u4e00-\u9fff]+/g)) {
    const seg = match[0];
    if (seg.length === 1) {
      tokens.push(seg);
    } else {
      for (let i = 0; i < seg.length - 1; i++) {
        tokens.push(seg.slice(i, i + 2));
      }
    }
  }

  return tokens;
}

function buildCompareText(block: CompiledCompareBlock): { en: string; zh: string } {
  const enLines: string[] = [block.titleEn || block.title];
  const zhLines: string[] = [block.titleZh || block.title];
  if (block.headers.length > 0) {
    enLines.push(block.headers.join(' | '));
  }
  if (block.headersZh && block.headersZh.length > 0) {
    zhLines.push(block.headersZh.join(' | '));
  }
  for (const row of block.rows) {
    const enCells = row.cellsHtml.map((h) => stripHtmlSimple(h)).filter(Boolean);
    const zhCells = (row.cellsZhHtml ?? []).map((h) => stripHtmlSimple(h)).filter(Boolean);
    if (enCells.length > 0) enLines.push(`${row.dimension}: ${enCells.join(' ; ')}`);
    if (zhCells.length > 0) zhLines.push(`${row.dimensionZh || row.dimension}: ${zhCells.join(' ; ')}`);
  }
  return { en: enLines.join('\n').trim(), zh: zhLines.join('\n').trim() };
}

function buildExampleText(block: CompiledExampleBlock): { en: string; zh: string } {
  const enParts: string[] = [block.titleEn || block.title];
  const zhParts: string[] = [block.titleZh || block.title];
  if (block.introHtml) enParts.push(stripHtmlSimple(block.introHtml));
  if (block.introZhHtml) zhParts.push(stripHtmlSimple(block.introZhHtml));
  for (const step of block.steps ?? []) {
    enParts.push(`Step ${step.index} ${step.label}: ${stripHtmlSimple(step.bodyHtml)}`);
    if (step.bodyZhHtml) {
      zhParts.push(`步骤 ${step.index} ${step.labelZh || step.label}: ${stripHtmlSimple(step.bodyZhHtml)}`);
    }
  }
  if (block.bodyHtml) enParts.push(stripHtmlSimple(block.bodyHtml));
  if (block.bodyZhHtml) zhParts.push(stripHtmlSimple(block.bodyZhHtml));
  return {
    en: enParts.filter(Boolean).join('\n').trim(),
    zh: zhParts.filter(Boolean).join('\n').trim(),
  };
}

function buildCalloutText(block: CompiledCalloutBlock): { en: string; zh: string } {
  const enText = [block.titleEn || block.title, stripHtmlSimple(block.bodyHtml)].filter(Boolean).join('\n').trim();
  const zhText = [block.titleZh || block.title, stripHtmlSimple(block.bodyZhHtml)].filter(Boolean).join('\n').trim();
  return { en: enText, zh: zhText };
}

function buildConceptText(block: CompiledConceptBlock): { en: string; zh: string } {
  const en = block.plainTextEn || stripHtmlSimple(block.enHtml);
  const zh = block.plainTextZh || stripHtmlSimple(block.zhHtml);
  return { en: en.trim(), zh: zh.trim() };
}

function buildBilingualText(block: CompiledBilingualBlock): { en: string; zh: string } {
  return {
    en: stripHtmlSimple(block.enHtml),
    zh: stripHtmlSimple(block.zhHtml),
  };
}

function buildProseText(block: CompiledProseBlock): { en: string; zh: string } {
  const text = stripHtmlSimple(block.html);
  const hasCjk = /[\u4e00-\u9fff]/.test(text);
  return hasCjk ? { en: '', zh: text } : { en: text, zh: '' };
}

/**
 * Extracts ALL searchable study passages from every module (including `concept`,
 * `compare`, `example`, `callout`, `prose`, and `bilingual`), preserving sibling
 * neighbor pointers (`prevChunkId`/`nextChunkId`) for parent-child context centering.
 */
export function extractCoursePassageChunks(course: CompiledCourse): PassageChunk[] {
  const chunks: PassageChunk[] = [];
  const courseId = course.meta.id;
  const seenConceptChunks = new Set<string>();

  for (const mod of course.modules) {
    const modId = mod.meta.id;
    const modChunksStart = chunks.length;
    let lastConceptIdInMod: string | undefined;

    for (const block of mod.blocks) {
      if (block.type === 'heading' || block.type === 'diagram') continue;

      let title = '';
      let titleEn: string | undefined;
      let textEn = '';
      let textZh = '';
      let conceptId: string | undefined;
      let conceptIds: string[] = [];

      if (block.type === 'concept') {
        const res = buildConceptText(block);
        title = block.titleZh || block.titleEn;
        titleEn = block.titleEn;
        textEn = res.en;
        textZh = res.zh;
        conceptId = block.id;
        conceptIds = [block.id];
        lastConceptIdInMod = block.id;
        seenConceptChunks.add(block.id);
      } else if (block.type === 'compare') {
        const res = buildCompareText(block);
        title = block.titleZh || block.title;
        titleEn = block.titleEn || block.title;
        textEn = res.en;
        textZh = res.zh;
        conceptIds = (block.conceptIds ?? []).filter((cid) => Boolean(course.concepts[cid]));
        conceptId = conceptIds[0] ?? lastConceptIdInMod;
      } else if (block.type === 'example') {
        const res = buildExampleText(block);
        title = block.titleZh || block.title;
        titleEn = block.titleEn || block.title;
        textEn = res.en;
        textZh = res.zh;
        conceptIds = (block.conceptIds ?? []).filter((cid) => Boolean(course.concepts[cid]));
        conceptId = conceptIds[0] ?? lastConceptIdInMod;
      } else if (block.type === 'callout') {
        const res = buildCalloutText(block);
        title = block.titleZh || block.title || block.variant;
        titleEn = block.titleEn || block.title;
        textEn = res.en;
        textZh = res.zh;
        conceptId = lastConceptIdInMod;
        conceptIds = lastConceptIdInMod ? [lastConceptIdInMod] : [];
      } else if (block.type === 'bilingual') {
        const res = buildBilingualText(block);
        title = `${mod.meta.title.zh} · 讲义段落`;
        titleEn = `${mod.meta.title.en} · Section`;
        textEn = res.en;
        textZh = res.zh;
        conceptId = lastConceptIdInMod;
        conceptIds = lastConceptIdInMod ? [lastConceptIdInMod] : [];
      } else if (block.type === 'prose') {
        const res = buildProseText(block);
        title = `${mod.meta.title.zh} · 正文`;
        titleEn = `${mod.meta.title.en} · Prose`;
        textEn = res.en;
        textZh = res.zh;
        conceptId = lastConceptIdInMod;
        conceptIds = lastConceptIdInMod ? [lastConceptIdInMod] : [];
      }

      const combinedText = [title, titleEn && titleEn !== title ? titleEn : '', textZh, textEn]
        .filter(Boolean)
        .join('\n')
        .trim();
      if (combinedText.length < 8) continue;

      const chunkId = `${courseId}:${modId}:${block.type}:${block.id}`;
      chunks.push({
        chunkId,
        courseId,
        moduleId: modId,
        moduleTitleZh: mod.meta.title.zh,
        moduleTitleEn: mod.meta.title.en,
        blockId: block.id,
        blockType: block.type,
        conceptId,
        conceptIds,
        title,
        titleEn,
        textEn,
        textZh,
        combinedText,
        contentHash: computeContentHash(combinedText),
      });
    }

    // Link sibling prev/next pointers within the module for parent-child neighbor centering
    for (let i = modChunksStart; i < chunks.length; i++) {
      if (i > modChunksStart) chunks[i].prevChunkId = chunks[i - 1].chunkId;
      if (i < chunks.length - 1) chunks[i].nextChunkId = chunks[i + 1].chunkId;
    }
  }

  // Fallback for exam-sliced / minimal test courses where concepts live in `course.concepts` without module blocks
  for (const [cid, rec] of Object.entries(course.concepts)) {
    if (seenConceptChunks.has(cid)) continue;
    const res = buildConceptText(rec.concept);
    const title = rec.concept.titleZh || rec.concept.titleEn;
    const titleEn = rec.concept.titleEn;
    const combinedText = [title, titleEn !== title ? titleEn : '', res.zh, res.en]
      .filter(Boolean)
      .join('\n')
      .trim();
    if (combinedText.length < 4) continue;
    chunks.push({
      chunkId: `${courseId}:${rec.concept.moduleId}:concept:${cid}`,
      courseId,
      moduleId: rec.concept.moduleId,
      moduleTitleZh: rec.moduleTitle.zh,
      moduleTitleEn: rec.moduleTitle.en,
      blockId: cid,
      blockType: 'concept',
      conceptId: cid,
      conceptIds: [cid],
      title,
      titleEn,
      textEn: res.en,
      textZh: res.zh,
      combinedText,
      contentHash: computeContentHash(combinedText),
    });
  }

  return chunks;
}

/**
 * Extracts user-authored handwritten notes and AI concept annotations into `user_note`
 * `PassageChunk` entries so Tier-2 semantic vector indexing & hybrid retrieval also recall
 * personal notes and annotations.
 */
export function buildUserNotePassageChunks(
  course: CompiledCourse,
  conceptProgress: Readonly<
    Record<
      string,
      {
        conceptId: string;
        userNote?: string;
        note?: string;
        annotations?: ReadonlyArray<{
          id: string;
          quote?: string;
          question?: string;
          answerExcerpt: string;
        }>;
      }
    >
  >,
): PassageChunk[] {
  const courseId = course.meta.id;
  const out: PassageChunk[] = [];
  for (const rec of Object.values(conceptProgress)) {
    const conceptRec = course.concepts[rec.conceptId];
    if (!conceptRec) continue;
    const modId = conceptRec.concept.moduleId;
    const titleZh = conceptRec.concept.titleZh || conceptRec.concept.titleEn;
    const titleEn = conceptRec.concept.titleEn;

    const noteText = (rec.userNote ?? rec.note ?? '').trim();
    if (noteText.length >= 6) {
      const combined = `${titleZh} ${titleEn} 个人笔记\n${noteText}`;
      out.push({
        chunkId: `${courseId}:${modId}:user_note:note:${rec.conceptId}`,
        courseId,
        moduleId: modId,
        moduleTitleZh: conceptRec.moduleTitle.zh,
        moduleTitleEn: conceptRec.moduleTitle.en,
        blockId: rec.conceptId,
        blockType: 'user_note',
        conceptId: rec.conceptId,
        conceptIds: [rec.conceptId],
        title: `${titleZh} · 个人笔记`,
        titleEn: `${titleEn} · Personal Note`,
        textEn: '',
        textZh: noteText,
        combinedText: combined,
        contentHash: computeContentHash(combined),
      });
    }

    for (const ann of rec.annotations ?? []) {
      const body = [ann.quote, ann.question, ann.answerExcerpt].filter(Boolean).join('\n').trim();
      if (body.length < 6) continue;
      const combined = `${titleZh} ${titleEn} 个人批注\n${body}`;
      out.push({
        chunkId: `${courseId}:${modId}:user_note:ann:${rec.conceptId}:${ann.id}`,
        courseId,
        moduleId: modId,
        moduleTitleZh: conceptRec.moduleTitle.zh,
        moduleTitleEn: conceptRec.moduleTitle.en,
        blockId: rec.conceptId,
        blockType: 'user_note',
        conceptId: rec.conceptId,
        conceptIds: [rec.conceptId],
        title: `${titleZh} · 批注`,
        titleEn: `${titleEn} · Annotation`,
        textEn: '',
        textZh: body,
        combinedText: combined,
        contentHash: computeContentHash(combined),
      });
    }
  }
  return out;
}

interface IndexedChunkDoc {
  chunk: PassageChunk;
  tf: Map<string, number>;
  tokenSet: Set<string>;
  length: number;
}

function indexSinglePassageChunk(chunk: PassageChunk): IndexedChunkDoc {
  const titleTokens = tokenizeHybridText(`${chunk.title} ${chunk.titleEn ?? ''}`);
  const bodyTokens = tokenizeHybridText(`${chunk.textZh} ${chunk.textEn}`);
  const tf = new Map<string, number>();
  // Give title tokens 2.2x weight in BM25+ term frequency
  for (const t of titleTokens) {
    tf.set(t, (tf.get(t) ?? 0) + 2.2);
  }
  for (const t of bodyTokens) {
    tf.set(t, (tf.get(t) ?? 0) + 1);
  }
  const tokenSet = new Set(tf.keys());
  const length = titleTokens.length + bodyTokens.length;
  return { chunk, tf, tokenSet, length };
}

export interface UserNoteMiniIndex {
  signature: string;
  docs: IndexedChunkDoc[];
  df: Map<string, number>;
  chunkById: Map<string, PassageChunk>;
}

const userNoteMiniIndexCache = new Map<string, UserNoteMiniIndex>();
const MAX_NOTE_MINI_INDEX_CACHE = 12;

/**
 * Lightweight memoized mini-index for `user_note` extraChunks keyed by `(courseId, contentHashes)`
 * so repeated queries / tool calls never re-tokenize unchanged personal notes.
 */
export function getMemoizedUserNoteMiniIndex(
  courseId: string,
  extraChunks: readonly PassageChunk[],
): UserNoteMiniIndex {
  const signature = extraChunks.map((c) => `${c.chunkId}:${c.contentHash}`).join('|');
  const cacheKey = `${courseId}::${signature}`;
  const hit = userNoteMiniIndexCache.get(cacheKey);
  if (hit) {
    userNoteMiniIndexCache.delete(cacheKey);
    userNoteMiniIndexCache.set(cacheKey, hit);
    return hit;
  }

  const docs: IndexedChunkDoc[] = [];
  const df = new Map<string, number>();
  const chunkById = new Map<string, PassageChunk>();
  for (const chunk of extraChunks) {
    const doc = indexSinglePassageChunk(chunk);
    docs.push(doc);
    chunkById.set(chunk.chunkId, chunk);
    for (const term of doc.tokenSet) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const built: UserNoteMiniIndex = { signature, docs, df, chunkById };
  if (userNoteMiniIndexCache.size >= MAX_NOTE_MINI_INDEX_CACHE) {
    const oldest = userNoteMiniIndexCache.keys().next().value;
    if (oldest !== undefined) userNoteMiniIndexCache.delete(oldest);
  }
  userNoteMiniIndexCache.set(cacheKey, built);
  return built;
}

/**
 * Pure offline BM25+ inverted index with multi-hop graph diffusion & MMR diversity selection.
 */
export class CoursePassageIndex {
  readonly chunks: PassageChunk[];
  readonly chunkById: Map<string, PassageChunk>;
  private readonly docs: IndexedChunkDoc[];
  private readonly df: Map<string, number>;
  private readonly avgLen: number;
  private readonly course: CompiledCourse;

  constructor(course: CompiledCourse) {
    this.course = course;
    this.chunks = extractCoursePassageChunks(course);
    this.chunkById = new Map(this.chunks.map((c) => [c.chunkId, c]));
    this.df = new Map();
    this.docs = [];

    let totalLen = 0;
    for (const chunk of this.chunks) {
      const doc = indexSinglePassageChunk(chunk);
      for (const term of doc.tokenSet) {
        this.df.set(term, (this.df.get(term) ?? 0) + 1);
      }
      totalLen += doc.length;
      this.docs.push(doc);
    }
    this.avgLen = this.docs.length > 0 ? totalLen / this.docs.length : 1;
  }

  /**
   * Executes BM25+ lexical scoring + optional multi-hop graph diffusion + optional
   * Tier 1/2 semantic vector RRF fusion + MMR deduplication + low-confidence guard.
   * Supports `extraChunks` (`user_note` chunks) via memoized `UserNoteMiniIndex` so
   * personal notes participate equally in BM25+, vector RRF, and downstream Rerank.
   */
  retrieve(
    query: string,
    options?: {
      topK?: number;
      focusConceptIds?: ReadonlySet<string>;
      semanticScores?: ReadonlyMap<string, number>;
      extraChunks?: readonly PassageChunk[];
      allowGraphDiffusion?: boolean;
      mmrLambda?: number;
    },
  ): HybridRetrievalResult {
    const topK = options?.topK ?? 8;
    const mmrLambda = options?.mmrLambda ?? 0.72;
    const allowGraphDiffusion = options?.allowGraphDiffusion !== false;
    const queryTokens = Array.from(new Set(tokenizeHybridText(query)));

    const uniqueExtraChunks = (options?.extraChunks ?? []).filter(
      (ch) => !this.chunkById.has(ch.chunkId),
    );
    const noteMini =
      uniqueExtraChunks.length > 0
        ? getMemoizedUserNoteMiniIndex(this.course.meta.id, uniqueExtraChunks)
        : null;
    const allDocs =
      noteMini && noteMini.docs.length > 0 ? [...this.docs, ...noteMini.docs] : this.docs;

    const N = allDocs.length;
    if (N === 0) {
      return { hits: [], lowConfidence: true, topRawBm25: 0, usedVectorFusion: false };
    }

    const effectiveAvgLen =
      this.docs.length > 0
        ? this.avgLen
        : Math.max(
            1,
            allDocs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, allDocs.length),
          );

    const k1 = 1.5;
    const b = 0.75;
    const delta = 0.5; // BM25+ lower-bound shift preventing long-doc starvation

    const bm25Scores = new Map<string, number>();
    let topRawBm25 = 0;
    let bestMatchedTermCount = 0;

    if (queryTokens.length > 0) {
      for (const doc of allDocs) {
        let score = 0;
        let matchedTerms = 0;
        for (const qt of queryTokens) {
          const f = doc.tf.get(qt);
          if (!f) continue;
          matchedTerms++;
          const docFreq =
            (this.df.get(qt) ?? 0) + (noteMini ? (noteMini.df.get(qt) ?? 0) : 0) || 1;
          const idf = Math.log((N + 1) / docFreq) + 0.1;
          const norm = 1 - b + (b * doc.length) / Math.max(1, effectiveAvgLen);
          score += idf * (((f * (k1 + 1)) / (f + k1 * norm)) + delta);
        }
        if (score > 0) {
          bm25Scores.set(doc.chunk.chunkId, score);
          if (score > topRawBm25) topRawBm25 = score;
          if (matchedTerms > bestMatchedTermCount) bestMatchedTermCount = matchedTerms;
        }
      }
    }

    const sortedBm25 = Array.from(bm25Scores.entries()).sort((a, b2) => b2[1] - a[1]);

    // Top-3 Multi-hop typed graph diffusion over prerequisite & shared-parent topology
    // (strictly tie-break / gentle boost ONLY on chunks that already have lexical or vector evidence!)
    const graphBoostByConcept = new Map<string, number>();
    if (allowGraphDiffusion) {
      const topSeedConcepts: string[] = [];
      if (options?.focusConceptIds) {
        for (const cid of options.focusConceptIds) {
          if (this.course.concepts[cid]) topSeedConcepts.push(cid);
        }
      }
      for (const [chunkId] of sortedBm25.slice(0, 6)) {
        const ch = this.chunkById.get(chunkId) ?? noteMini?.chunkById.get(chunkId);
        if (ch?.conceptId && !topSeedConcepts.includes(ch.conceptId)) {
          topSeedConcepts.push(ch.conceptId);
        }
        if (topSeedConcepts.length >= 4) break;
      }

      for (const seedCid of topSeedConcepts.slice(0, 3)) {
        const topo = getConceptTopologyNeighborhood(this.course, seedCid, {
          maxAncestorHops: 2,
          maxDescendantHops: 2,
          maxSharedParentSiblings: 3,
          maxSameLayerPeers: 2,
        });
        if (!topo) continue;
        for (const cid of topo.directParents) {
          graphBoostByConcept.set(cid, Math.max(graphBoostByConcept.get(cid) ?? 0, 0.35));
        }
        for (const cid of topo.directChildren) {
          graphBoostByConcept.set(cid, Math.max(graphBoostByConcept.get(cid) ?? 0, 0.25));
        }
        for (const cid of topo.sharedParentSiblings) {
          graphBoostByConcept.set(cid, Math.max(graphBoostByConcept.get(cid) ?? 0, 0.3));
        }
        for (const cid of topo.ancestorChain) {
          graphBoostByConcept.set(cid, Math.max(graphBoostByConcept.get(cid) ?? 0, 0.18));
        }
      }
    }

    // Optional Tier 1/2 semantic vector RRF fusion
    const semanticScores = options?.semanticScores;
    const usedVectorFusion = Boolean(semanticScores && semanticScores.size > 0);
    const vectorRankMap = new Map<string, number>();
    if (usedVectorFusion && semanticScores) {
      const validChunkIds = new Set(allDocs.map((d) => d.chunk.chunkId));
      const rankedVec = Array.from(semanticScores.entries())
        .filter(([cid, s]) => validChunkIds.has(cid) && Number.isFinite(s) && s > 0.25)
        .sort((a, b2) => b2[1] - a[1]);
      rankedVec.forEach(([cid], i) => vectorRankMap.set(cid, i + 1));
    }

    const bm25RankMap = new Map<string, number>();
    sortedBm25.forEach(([cid], i) => bm25RankMap.set(cid, i + 1));

    // Hybrid RRF (k = 60, alpha = 0.55 vector / 0.45 bm25)
    const RRF_K = 60;
    const ALPHA_BM25 = 0.45;
    const ALPHA_VECTOR = 0.55;
    const candidates: Array<{
      doc: IndexedChunkDoc;
      bm25Score: number;
      graphBoost: number;
      vectorScore: number;
      rawScore: number;
    }> = [];

    for (const doc of allDocs) {
      const cid = doc.chunk.chunkId;
      const bm25Score = bm25Scores.get(cid) ?? 0;
      const bm25Rank = bm25RankMap.get(cid);
      const vecRank = vectorRankMap.get(cid);
      const vectorScore = semanticScores?.get(cid) ?? 0;

      // R1 FIX: NEVER admit zero-relevance chunks (`bm25Score === 0 && vecRank === undefined`) solely via graphBoost!
      if (bm25Score === 0 && vecRank === undefined) continue;

      let graphBoost = 0;
      if (allowGraphDiffusion) {
        for (const conceptId of doc.chunk.conceptIds) {
          const gb = graphBoostByConcept.get(conceptId) ?? 0;
          if (gb > graphBoost) graphBoost = gb;
        }
      }

      let fused = 0;
      if (bm25Rank !== undefined) fused += ALPHA_BM25 / (RRF_K + bm25Rank);
      if (vecRank !== undefined) fused += ALPHA_VECTOR / (RRF_K + vecRank);
      if (topRawBm25 > 0 && bm25Score > 0) {
        fused += 0.008 * (bm25Score / topRawBm25);
      }
      fused += graphBoost * 0.006;

      candidates.push({
        doc,
        bm25Score,
        graphBoost,
        vectorScore,
        rawScore: fused,
      });
    }

    candidates.sort((a, b2) => b2.rawScore - a.rawScore);
    const pool = candidates.slice(0, Math.max(topK * 3, 24));

    // MMR Diversity Re-ranking to prevent redundant near-duplicate blocks
    const selected: RankedPassageHit[] = [];
    const selectedDocs: IndexedChunkDoc[] = [];
    const remaining = [...pool];
    const maxRaw = pool[0]?.rawScore || 1;

    while (selected.length < topK && remaining.length > 0) {
      let bestIdx = 0;
      let bestMmr = -Infinity;

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const normRel = cand.rawScore / maxRaw;
        let maxSim = 0;
        for (const chosen of selectedDocs) {
          let overlap = 0;
          for (const tok of cand.doc.tokenSet) {
            if (chosen.tokenSet.has(tok)) overlap++;
          }
          const union = cand.doc.tokenSet.size + chosen.tokenSet.size - overlap;
          const jaccard = union > 0 ? overlap / union : 0;
          if (jaccard > maxSim) maxSim = jaccard;
        }
        const mmr = mmrLambda * normRel - (1 - mmrLambda) * maxSim;
        if (mmr > bestMmr) {
          bestMmr = mmr;
          bestIdx = i;
        }
      }

      const [picked] = remaining.splice(bestIdx, 1);
      selectedDocs.push(picked.doc);
      selected.push({
        chunk: picked.doc.chunk,
        bm25Score: picked.bm25Score,
        graphBoost: picked.graphBoost,
        vectorScore: picked.vectorScore,
        finalScore: picked.rawScore,
      });
    }

    const bestVec = selected.reduce((m, h) => Math.max(m, h.vectorScore), 0);
    const hasFocus = Boolean(options?.focusConceptIds && options.focusConceptIds.size > 0);
    const bestTermCoverage =
      queryTokens.length > 0 ? bestMatchedTermCount / queryTokens.length : 0;
    const lowConfidence =
      !hasFocus &&
      queryTokens.length > 0 &&
      bestVec < 0.35 &&
      (topRawBm25 < 1.2 ||
        (queryTokens.length >= 6 && bestMatchedTermCount <= 1) ||
        (queryTokens.length >= 4 && bestTermCoverage < 0.16 && topRawBm25 < 3.5));

    return {
      hits: selected,
      lowConfidence,
      topRawBm25,
      usedVectorFusion,
    };
  }
}

const passageIndexCache = new WeakMap<CompiledCourse, CoursePassageIndex>();

export function getCoursePassageIndex(course: CompiledCourse): CoursePassageIndex {
  let index = passageIndexCache.get(course);
  if (!index) {
    index = new CoursePassageIndex(course);
    passageIndexCache.set(course, index);
  }
  return index;
}

/**
 * Parent-Child / Query-Centered Excerpt Windowing:
 * Instead of blindly truncating from index 0, centers the window around the highest
 * density of query term hits so middle/late paragraphs are never clipped off.
 */
export function centerExcerptAroundQuery(
  text: string,
  query: string,
  maxChars: number,
): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 40) return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;

  const terms = Array.from(
    new Set(
      query
        .toLowerCase()
        .split(/[\s,，。？！?!()[\]：:]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    ),
  );

  if (terms.length === 0) {
    return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
  }

  const lower = clean.toLowerCase();
  const hitPositions: number[] = [];
  for (const term of terms) {
    let from = 0;
    let count = 0;
    while (count < 4) {
      const idx = lower.indexOf(term, from);
      if (idx === -1) break;
      hitPositions.push(idx);
      from = idx + term.length;
      count++;
    }
  }

  if (hitPositions.length === 0) {
    return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
  }

  hitPositions.sort((a, b) => a - b);
  // Find position with maximum neighbor hits within a half-window
  let bestAnchor = hitPositions[0];
  let bestDensity = 0;
  const half = Math.floor(maxChars * 0.45);
  for (const pos of hitPositions) {
    let density = 0;
    for (const p2 of hitPositions) {
      if (Math.abs(p2 - pos) <= half) density++;
    }
    if (density > bestDensity) {
      bestDensity = density;
      bestAnchor = pos;
    }
  }

  let start = Math.max(0, bestAnchor - Math.floor(maxChars * 0.35));
  let end = Math.min(clean.length, start + maxChars);
  if (end - start < maxChars && start > 0) {
    start = Math.max(0, end - maxChars);
  }

  // Snap to newline or sentence boundary when close
  if (start > 0) {
    const nl = clean.lastIndexOf('\n', start + 24);
    if (nl >= Math.max(0, start - 32) && nl < bestAnchor) {
      start = nl + 1;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}
