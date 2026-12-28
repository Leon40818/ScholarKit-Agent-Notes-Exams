import MiniSearch, { type SearchResult } from 'minisearch';
import type { SearchDocument } from '@schema/index';

const zhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

export interface SearchHitWithScore {
  doc: SearchDocument;
  score: number;
}

export interface SearchScoreOptions {
  ragMode?: boolean;
}

// Conversational bilingual stopwords stripped ONLY in RAG retrieval mode
const RAG_STOPWORDS = new Set<string>([
  // English conversational filler
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'am', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
  'may', 'might', 'must', 'have', 'has', 'had', 'to', 'of', 'in', 'on', 'at',
  'for', 'with', 'about', 'by', 'from', 'as', 'into', 'this', 'that', 'these',
  'those', 'it', 'its', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they',
  'what', 'which', 'who', 'why', 'how', 'when', 'where', 'please', 'explain',
  'tell', 'give', 'show', 'help', 'understand', 'difference', 'between', 'compare',
  'example', 'examples', 'question', 'answer', 'more', 'detail', 'details',
  // Chinese conversational filler
  '请', '帮我', '帮忙', '解释', '说明', '介绍', '讲解', '分析', '总结', '概括',
  '一下', '什么是', '什么', '为什么', '为何', '怎么', '怎样', '如何', '能否', '可以',
  '能不能', '告诉我', '说说', '讲讲', '这个', '那个', '这些', '那些', '这里', '那里',
  '部分', '内容', '东西', '意思', '概念', '知识点', '问题', '题目', '答案', '解析',
  '例子', '举例', '区别', '对比', '比较', '联系', '关系', '以及', '或者', '还是',
  '因为', '所以', '但是', '如果', '那么', '的', '了', '吗', '呢', '吧', '啊', '呀',
  '和', '与', '跟', '在', '是', '有', '被', '把', '对', '于', '中', '里', '上', '下',
  '我', '你', '他', '她', '它', '我们', '你们',
]);

const RAG_ZH_PHRASE_STRIP =
  /(请帮我|请解释一下|请解释|帮我解释一下|帮我解释|请结合课程笔记|用通俗直观的语言|通俗直观|举一个例子|举个例子|什么是|为什么|怎么理解|如何理解|的区别是什么|有什么区别|是什么意思|一下吧|一下|能不能|告诉我|讲一下|说说看|请问)/g;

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
  const cleaned = text.toLowerCase().replace(RAG_ZH_PHRASE_STRIP, ' ').trim();
  const rawTokens: string[] = [];

  if (zhSegmenter) {
    for (const seg of zhSegmenter.segment(cleaned)) {
      if (seg.isWordLike) {
        const w = seg.segment.trim();
        if (w) rawTokens.push(w);
      }
    }
  } else {
    for (const part of cleaned.split(/[\s,.;:!?()[\]{}"'`/\\|+-]+/)) {
      if (part) rawTokens.push(part);
    }
  }

  const filtered = rawTokens.filter((tok) => {
    if (RAG_STOPWORDS.has(tok)) return false;
    // Drop pure single ASCII punctuation/letters except technical digits/symbols
    if (/^[a-z]$/.test(tok)) return false;
    return true;
  });

  if (filtered.length > 0) {
    return Array.from(new Set(filtered));
  }
  return tokenizeQuery(text);
}

function toSearchDocument(result: SearchResult): SearchDocument {
  return result as unknown as SearchDocument;
}

export class BilingualSearchEngine {
  private mini: MiniSearch<SearchDocument>;

  constructor(docs: SearchDocument[]) {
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
  }

  /**
   * CommandPalette-compatible search preserving 1-char CJK hits (e.g. 锁/树/表)
   * and prefix/fuzzy interactive recall.
   */
  search(query: string, limit = 18, courseId?: string): SearchDocument[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const results = this.mini.search(trimmed) as unknown as SearchDocument[];
    const scoped = courseId
      ? results.filter((doc) => doc.courseId === courseId)
      : results;
    return scoped.slice(0, limit);
  }

  /**
   * Scored search supporting `ragMode`:
   * - Strips bilingual conversational stopwords
   * - Disables fuzzy matching on short tokens (length <= 4, e.g. 2PL, DAG, SQL, OLAP)
   *   and disables prefix matching on short ASCII acronyms (length <= 3) to avoid
   *   cross-acronym contamination.
   */
  searchWithScores(
    query: string,
    limit = 18,
    courseId?: string,
    options?: SearchScoreOptions,
  ): SearchHitWithScore[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    let results: SearchResult[];
    if (options?.ragMode) {
      const ragTokens = tokenizeRagQuery(trimmed);
      const effectiveQuery = ragTokens.join(' ').trim();
      if (!effectiveQuery) return [];
      results = this.mini.search(effectiveQuery, {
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
    } else {
      results = this.mini.search(trimmed);
    }

    const out: SearchHitWithScore[] = [];
    for (const res of results) {
      const doc = toSearchDocument(res);
      if (courseId && doc.courseId !== courseId) continue;
      out.push({ doc, score: res.score });
      if (out.length >= limit) break;
    }
    return out;
  }
}
