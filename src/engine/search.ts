import MiniSearch, { type SearchResult } from 'minisearch';
import type { CompiledCourse, SearchDocument } from '@schema/index';
import { FuzzySearchIndex } from '@/lib/fuzzy-search';
import {
  DomainLexiconIndex,
  MAX_HYBRID_QUERY_CHARS,
  tokenizeBilingualRagQuery,
  type BilingualQueryAnalysis,
} from './domain-lexicon';

const zhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

const MAX_RICH_LRU_ENTRIES = 32;

export type SearchMatchTier = 'exact' | 'fuzzy' | 'partial' | 'semantic';

export interface SearchHitWithScore {
  doc: SearchDocument;
  score: number;
  matchTier?: SearchMatchTier;
  matchedTerms?: string[];
}

export interface RichSearchHit {
  doc: SearchDocument;
  score: number;
  matchTier: 'exact' | 'fuzzy' | 'partial';
  /** Provided only when `matchTier === 'partial'`: top 1–4 matched terms ordered by information value */
  matchedTerms?: string[];
}

export interface SearchScoreOptions {
  ragMode?: boolean;
}

export function tokenizeQuery(text: string): string[] {
  if (!text) return [];
  const normalized = text.toLowerCase().trim();
  const tokens: string[] = [];
  if (zhSegmenter) {
    for (const seg of zhSegmenter.segment(normalized)) {
      if (seg.isWordLike) {
        const w = seg.segment.trim();
        if (w) {
          tokens.push(w);
          if (/[\u4e00-\u9fff]/.test(w) && w.length > 1) {
            for (const ch of w) tokens.push(ch);
          }
        }
      }
    }
  } else {
    for (const part of normalized.split(/[\s,.;:!?()[\]{}"'`/\\|+-]+/)) {
      if (part) tokens.push(part);
    }
  }
  return tokens;
}

/**
 * RAG-mode tokenizer: strips conversational bilingual stopwords without splitting
 * CJK words into single-character noise when multi-character content tokens exist,
 * while preserving short technical acronyms like 2PL, DAG, SQL, OLAP.
 */
export function tokenizeRagQuery(text: string): string[] {
  if (!text) return [];
  const filtered = tokenizeBilingualRagQuery(text);
  if (filtered.length > 0) {
    return filtered;
  }
  return tokenizeQuery(text);
}

function tokenizeL1ExactQuery(text: string): string[] {
  if (!text) return [];
  const normalized = text.toLowerCase().trim();
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (tok: string) => {
    if (tok && !seen.has(tok)) {
      seen.add(tok);
      tokens.push(tok);
    }
  };
  if (zhSegmenter) {
    for (const seg of zhSegmenter.segment(normalized)) {
      if (seg.isWordLike) {
        push(seg.segment.trim());
      }
    }
  } else {
    for (const part of normalized.split(/[\s,.;:!?()[\]{}"'`/\\|+-]+/)) {
      push(part);
    }
  }
  return tokens.length > 0 ? tokens : tokenizeQuery(normalized);
}

/**
 * Verifies that any multi-character CJK run in an L1 exact query actually appears
 * contiguously in the document (or decomposes cleanly into multi-char words that
 * each appear contiguously). Prevents transposed/scrambled CJK typos like `锁死`
 * or `据数库表` from being misclassified as L1 `exact` instead of L2 `fuzzy`.
 */
function passesL1CjkOrderCheck(doc: SearchDocument, cjkMultiRuns: readonly string[]): boolean {
  if (cjkMultiRuns.length === 0) return true;
  const hay = `${doc.titleZh}\n${doc.titleEn}\n${doc.body}`;
  for (const run of cjkMultiRuns) {
    if (hay.includes(run)) continue;
    if (zhSegmenter) {
      const segs: string[] = [];
      for (const s of zhSegmenter.segment(run)) {
        if (s.isWordLike) {
          const w = s.segment.trim();
          if (w) segs.push(w);
        }
      }
      if (segs.length >= 2 && segs.every((w) => w.length >= 2 && hay.includes(w))) {
        continue;
      }
    }
    return false;
  }
  return true;
}

function toSearchDocument(result: SearchResult): SearchDocument {
  return result as unknown as SearchDocument;
}

export class BilingualSearchEngine {
  private mini: MiniSearch<SearchDocument>;
  private fuzzyIndex: FuzzySearchIndex;
  private domainLexicon: DomainLexiconIndex;
  private docById: Map<string, SearchDocument>;
  private richLruCache = new Map<string, RichSearchHit[]>();

  constructor(docs: SearchDocument[], courses?: readonly CompiledCourse[]) {
    this.mini = new MiniSearch<SearchDocument>({
      fields: ['titleEn', 'titleZh', 'body'],
      storeFields: [
        'id',
        'kind',
        'courseId',
        'targetId',
        'moduleId',
        'examId',
        'titleEn',
        'titleZh',
        'body',
        'priority',
      ],
      tokenize: tokenizeQuery,
      searchOptions: {
        boost: { titleEn: 3.5, titleZh: 3.5, body: 1 },
        prefix: true,
        fuzzy: 0.2,
      },
    });
    this.mini.addAll(docs);
    this.docById = new Map(docs.map((d) => [d.id, d]));
    this.fuzzyIndex = new FuzzySearchIndex(
      docs.map((d) => ({
        id: d.id,
        courseId: d.courseId,
        title: `${d.titleEn} ${d.titleZh}`,
        body: d.body,
      })),
    );
    this.domainLexicon = new DomainLexiconIndex(docs, courses);
  }

  /** Exposes the shared pre-built domain lexicon & per-course IDF kernel (reusable by AI RAG). */
  getDomainLexicon(): DomainLexiconIndex {
    return this.domainLexicon;
  }

  /** Convenience bilingual query analyzer backed by the shared UTF-16 Trie & per-course IDF table. */
  analyzeQuery(query: string, courseId?: string): BilingualQueryAnalysis {
    return this.domainLexicon.analyzeBilingualQuery(query, courseId);
  }

  /**
   * Three-tier offline search (paired with L3 semantic fusion in `vector-store.ts`):
   * - Tier 1 (`exact`): MiniSearch exact/prefix recall (preserves 1-char CJK like 锁/树/表)
   * - Tier 2 (`fuzzy`): Pre-built bitmask/integer-keyed local typo tolerance (< 4ms worst-case)
   * - Tier 2.5 (`partial`): Shared UTF-16 Trie + per-course IDF long-query local-relevance recall,
   *   strictly gated by `l1Count === 0 && l2Count < 3` (never floods exact filter queries).
   */
  searchRich(query: string, limit = 18, courseId?: string): RichSearchHit[] {
    const trimmed = query.trim().slice(0, MAX_HYBRID_QUERY_CHARS);
    if (!trimmed) return [];

    const cacheKey = `${courseId ?? '*'}::${limit}::${trimmed}`;
    const cached = this.richLruCache.get(cacheKey);
    if (cached) {
      this.richLruCache.delete(cacheKey);
      this.richLruCache.set(cacheKey, cached);
      return cached.slice();
    }

    // L1: Exact & prefix hits first (AND across query tokens + contiguous CJK run check
    // preserves 1-char CJK like 锁/树/表 and hyphenated English like Wait-For while letting
    // CJK transpositions like 锁死 fall cleanly into L2 fuzzy with the 拼写相近 badge)
    const cjkMultiRuns = trimmed.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
    const exactRaw = this.mini.search(trimmed, {
      tokenize: tokenizeL1ExactQuery,
      boost: { titleEn: 3.5, titleZh: 3.5, body: 1 },
      prefix: true,
      fuzzy: false,
      combineWith: 'AND',
    });

    const hits: RichSearchHit[] = [];
    const seen = new Set<string>();
    let l1Count = 0;

    for (const res of exactRaw) {
      const doc = toSearchDocument(res);
      if (courseId && doc.courseId !== courseId) continue;
      if (seen.has(doc.id)) continue;
      if (!passesL1CjkOrderCheck(doc, cjkMultiRuns)) continue;
      seen.add(doc.id);
      l1Count++;
      hits.push({ doc, score: res.score, matchTier: 'exact' });
      if (hits.length >= limit) break;
    }

    // L2: Local typo-tolerant fallback/supplement (strict anti-gibberish thresholds)
    let l2Count = 0;
    if (hits.length < limit) {
      const fuzzyHits = this.fuzzyIndex.search(trimmed, limit + seen.size, courseId);
      for (const fh of fuzzyHits) {
        if (seen.has(fh.docId)) continue;
        const doc = this.docById.get(fh.docId);
        if (!doc) continue;
        if (courseId && doc.courseId !== courseId) continue;
        seen.add(doc.id);
        l2Count++;
        hits.push({ doc, score: fh.score, matchTier: 'fuzzy' });
        if (hits.length >= limit) break;
      }
    }

    // L2.5: Partial-relevance recall for long/mixed queries — STRICT activation gate:
    // ONLY fires when `l1Count === 0 && l2Count < 3` (NEVER `hits.length < limit`!).
    if (l1Count === 0 && l2Count < 3 && hits.length < limit) {
      const analysis = this.domainLexicon.analyzeBilingualQuery(trimmed, courseId);
      if (trimmed.length >= 6 || analysis.extractedTokenCount >= 2) {
        const partialHits = this.domainLexicon.recallPartialDocs(analysis, {
          courseId,
          excludeDocIds: seen,
          limit: limit - hits.length,
        });
        for (const ph of partialHits) {
          if (seen.has(ph.doc.id)) continue;
          seen.add(ph.doc.id);
          hits.push({
            doc: ph.doc,
            score: ph.score,
            matchTier: 'partial',
            matchedTerms: ph.matchedTerms,
          });
          if (hits.length >= limit) break;
        }
      }
    }

    if (this.richLruCache.size >= MAX_RICH_LRU_ENTRIES) {
      const oldestKey = this.richLruCache.keys().next().value;
      if (oldestKey !== undefined) this.richLruCache.delete(oldestKey);
    }
    this.richLruCache.set(cacheKey, hits);
    return hits.slice();
  }

  /**
   * CommandPalette-compatible search preserving 1-char CJK hits (e.g. 锁/树/表)
   * and prefix/fuzzy/partial interactive recall.
   */
  search(query: string, limit = 18, courseId?: string): SearchDocument[] {
    return this.searchRich(query, limit, courseId).map((h) => h.doc);
  }

  /**
   * Pre-computes a Set of matched conceptIds for a filter query once per keystroke
   * so ConceptFilterBar avoids redundant per-card fuzzy scans.
   * Safe against L2.5 flooding because L2.5 only activates when `l1Count === 0 && l2Count < 3`.
   */
  getMatchedConceptIds(query: string, courseId?: string): Set<string> {
    const out = new Set<string>();
    const trimmed = query.trim();
    if (!trimmed) return out;
    const hits = this.searchRich(trimmed, 240, courseId);
    for (const hit of hits) {
      if (hit.doc.kind === 'concept' || hit.doc.kind === 'term') {
        out.add(hit.doc.targetId);
      }
    }
    return out;
  }

  /**
   * Scored search supporting `ragMode`:
   * - Strips bilingual conversational stopwords
   * - STRICTLY bypasses L2 (`fuzzy`) AND L2.5 (`partial`) when `ragMode === true`
   *   (prevents short acronyms like 2PL->SQL or DAG->RAG cross-contamination).
   */
  searchWithScores(
    query: string,
    limit = 18,
    courseId?: string,
    options?: SearchScoreOptions,
  ): SearchHitWithScore[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    if (options?.ragMode) {
      const ragTokens = tokenizeRagQuery(trimmed);
      const effectiveQuery = ragTokens.join(' ').trim();
      if (!effectiveQuery) return [];
      const results = this.mini.search(effectiveQuery, {
        tokenize: tokenizeRagQuery,
        boost: { titleEn: 3.5, titleZh: 3.5, body: 1 },
        fuzzy: (term: string) => (term.length <= 4 ? false : 0.2),
        prefix: (term: string) => {
          // Exact match for short ASCII/digit acronyms like 2PL, DAG, SQL, ACID
          if (/^[a-z0-9_+.-]+$/.test(term) && term.length <= 4) {
            return false;
          }
          return true;
        },
        combineWith: 'OR',
      });

      const out: SearchHitWithScore[] = [];
      for (const res of results) {
        const doc = toSearchDocument(res);
        if (courseId && doc.courseId !== courseId) continue;
        out.push({ doc, score: res.score, matchTier: 'exact' });
        if (out.length >= limit) break;
      }
      return out;
    }

    return this.searchRich(trimmed, limit, courseId);
  }
}
