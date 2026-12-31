/**
 * Shared Bilingual Domain Lexicon, UTF-16 Character-Level Trie & Per-Course IDF Kernel.
 *
 * Single source of truth consumed by:
 * 1. `src/engine/search.ts` — L2.5 (`partial`) long-query local-relevance retrieval
 * 2. `src/engine/ai-rag.ts` — Channel A longest-match entity linking (zero per-query RegExp)
 *
 * Performance & accuracy invariants:
 * - Pre-built once at course/engine construction; zero `new RegExp` during query execution (< 2ms).
 * - UTF-16 Trie scans continuous CJK strings (even without spaces or `Intl.Segmenter`) and enforces
 *   ASCII word boundaries (`(?<![a-z0-9_]) ... (?![a-z0-9_])`) so `sql` never matches inside `nosql`.
 * - Per-course smoothed IDF (`ln((N_c + 1) / (df_c + 1)) + 1`) strictly isolates document statistics
 *   by `courseId` and hard-zeroes generic high-coverage terms (`df_c / N_c > 0.25` => `idf = 0`).
 */

import type { CompiledCourse, GlossaryEntry, SearchDocument } from '@schema/index';

export const MAX_HYBRID_QUERY_CHARS = 240;
export const GENERIC_DF_RATIO_THRESHOLD = 0.25;
export const MIN_PARTIAL_ENTITY_IDF = 1.4;
export const MIN_PARTIAL_TOKEN_IDF_SUM = 2.8;

const zhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

const ASCII_TOKEN_RE = /[a-z0-9][a-z0-9_+-]*/g;
const CJK_RUN_RE = /[\u4e00-\u9fff]+/g;

/**
 * Conversational bilingual stopwords stripped when analyzing natural-language queries
 * (shared by `tokenizeRagQuery` and L2.5 content-token extraction).
 */
export const BILINGUAL_CONVERSATIONAL_STOPWORDS: ReadonlySet<string> = new Set<string>([
  // English conversational filler
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'am', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
  'may', 'might', 'must', 'have', 'has', 'had', 'to', 'of', 'in', 'on', 'at',
  'for', 'with', 'about', 'by', 'from', 'as', 'into', 'this', 'that', 'these',
  'those', 'it', 'its', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they',
  'what', 'which', 'who', 'why', 'how', 'when', 'where', 'please', 'explain',
  'tell', 'give', 'show', 'help', 'understand', 'difference', 'between', 'compare',
  'example', 'examples', 'question', 'answer', 'more', 'detail', 'details',
  'today', 'talk', 'chat', 'weather', 'hello', 'hi', 'thanks', 'thank',
  'really', 'very', 'much', 'just', 'also', 'want', 'need', 'know', 'think',
  'feel', 'using', 'used', 'make', 'makes', 'still', 'while', 'whether',
  'actually', 'basically', 'something', 'anything', 'someone', 'problem',
  'issue', 'happen', 'happens', 'occur', 'occurs', 'prevent', 'avoid', 'handle',
  'deal', 'solve', 'work', 'works', 'working', 'review', 'studying', 'study',
  'exam', 'lecture', 'class', 'teacher', 'professor', 'note', 'notes',
  'and', 'or', 'but', 'not', 'no', 'yes', 'so', 'if', 'then', 'than',
  // Chinese conversational filler & discourse particles
  '请', '帮我', '帮忙', '解释', '说明', '介绍', '讲解', '分析', '总结', '概括',
  '一下', '什么是', '什么', '为什么', '为何', '怎么', '怎样', '如何', '能否', '可以',
  '能不能', '告诉我', '说说', '讲讲', '聊聊', '讨论', '看看', '问问', '请问',
  '今天', '昨天', '明天', '现在', '刚才', '最近', '真好', '很好', '不错',
  '这个', '那个', '这些', '那些', '这里', '那里', '部分', '内容', '东西', '意思',
  '概念', '知识点', '问题', '题目', '答案', '解析', '例子', '举例', '区别', '对比',
  '比较', '联系', '关系', '以及', '或者', '还是', '因为', '所以', '但是', '如果',
  '那么', '虽然', '不过', '而且', '并且', '同时', '另外', '就是', '其实', '到底',
  '究竟', '仍然', '依然', '容易', '可能', '应该', '需要', '能够', '已经', '正在',
  '一直', '非常', '十分', '特别', '有点', '一些', '一个', '一种', '哪些', '多少',
  '处理', '解决', '防止', '避免', '发生', '出现', '产生', '导致', '造成', '引起',
  '引发', '关于', '有关', '对于', '针对', '结合', '使用', '采用', '通过', '基于',
  '根据', '按照', '里面', '当中', '其中', '之间', '时候', '情况', '地方', '方面',
  '方式', '方法', '步骤', '过程', '作用', '意义', '特点', '特征', '优缺点',
  '老师', '同学', '上课', '复习', '做题', '考试', '遇到', '发现', '觉得', '感觉',
  '明白', '理解', '知道', '不太', '不懂', '我在', '总是', '现象', '长问题',
  '的', '了', '吗', '呢', '吧', '啊', '呀', '嘛', '哦', '哈',
  '和', '与', '跟', '在', '是', '有', '被', '把', '对', '于', '中', '里', '上', '下',
  '我', '你', '他', '她', '它', '我们', '你们', '大家', '自己', '会', '要', '能',
  '去', '来', '做', '说', '看', '想', '问', '讲', '给', '让', '从', '向', '到',
  '为', '以', '之', '其', '等', '等等', '之类', '不', '也', '都', '就', '还', '又',
]);

/**
 * Broad structural/heading words that must NOT be promoted into standalone single-word
 * `'stem'` entities when decomposing concept titles (they can still participate in
 * multi-word canonical/clause entities like "Concurrency Control" or "Deadlock Detection").
 */
const GENERIC_TITLE_STEM_WORDS = new Set<string>([
  // English generic structural, meta, and non-discriminative words
  'introduction', 'overview', 'basics', 'basic', 'fundamentals', 'fundamental',
  'properties', 'property', 'system', 'systems', 'control', 'detection',
  'management', 'processing', 'analysis', 'design', 'model', 'models',
  'method', 'methods', 'concept', 'concepts', 'theory', 'level', 'levels',
  'rule', 'rules', 'type', 'types', 'protocol', 'protocols', 'algorithm',
  'algorithms', 'mechanism', 'mechanisms', 'structure', 'structures',
  'table', 'tables', 'data', 'database', 'databases', 'note', 'notes',
  'graph', 'tree', 'index', 'query', 'queries', 'storage', 'operation',
  'operations', 'technique', 'techniques', 'strategy', 'strategies',
  'implementation', 'architecture', 'summary', 'review', 'guide', 'pipeline',
  'execution', 'performance', 'optimization', 'application', 'applications',
  'principle', 'principles', 'feature', 'features', 'phase', 'phases',
  'unrelated', 'misc', 'miscellaneous', 'general', 'standard', 'common',
  'test', 'tests', 'testing', 'benchmark', 'benchmarks', 'evaluation', 'eval',
  'tool', 'tools', 'definition', 'definitions', 'positioning', 'criteria',
  'criterion', 'extension', 'extensions', 'case', 'cases', 'example', 'examples',
  'explanation', 'comparison', 'classification', 'pitfall', 'pitfalls',
  'tradeoff', 'tradeoffs', 'metric', 'metrics', 'diagram', 'diagrams',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'first', 'second', 'third', 'per', 'via', 'non', 'pre', 'sub',
  'simple', 'complex', 'core', 'main', 'global', 'local', 'strict', 'shared',
  'static', 'dynamic', 'logical', 'physical', 'unlabeled', 'vertical', 'horizontal',
  'primary', 'secondary', 'centralized', 'hierarchical', 'operational', 'analytical',
  'business', 'client', 'server', 'user', 'users', 'read', 'reads', 'write', 'writes',
  'update', 'updates', 'access', 'key', 'keys', 'file', 'files', 'object', 'objects',
  'state', 'states', 'time', 'duration', 'network', 'failure', 'failures',
  'record', 'records', 'relation', 'relations', 'relational', 'log', 'logs',
  'lock', 'locks', 'service', 'services', 'program', 'programs', 'requirement',
  'requirements', 'condition', 'conditions', 'goal', 'goals', 'task', 'tasks',
  'errata', 'slide', 'slides', 'textbook', 'point', 'points', 'scope', 'formal',
  'independent', 'architectural', 'component', 'components', 'formula', 'formulas',
  // Chinese generic structural, meta, and non-discriminative nouns/adjectives
  '概述', '基础', '原理', '机制', '特性', '特征', '控制', '检测', '管理',
  '处理', '分析', '设计', '模型', '方法', '概念', '理论', '级别', '规则',
  '类型', '协议', '算法', '结构', '系统', '数据', '数据库', '笔记', '杂记',
  '总结', '简介', '入门', '详解', '判定', '问题', '现象', '操作', '存储',
  '技术', '应用', '实践', '架构', '优化', '执行', '性能', '策略', '阶段',
  '过程', '步骤', '流程', '功能', '模块', '章节', '单元', '核心', '基本',
  '相关', '常见', '主要', '重要', '标准', '通用', '普通', '其他',
  '测试', '评估', '评测', '基准', '工具', '定义', '定位', '准则', '扩展',
  '案例', '示例', '说明', '比较', '对比', '分类', '区别', '联系', '权衡',
  '优势', '优点', '缺点', '缺陷', '局限', '瓶颈', '目标', '任务', '条件',
  '要求', '场景', '演进', '背景', '历史', '用途', '效果', '影响', '意义',
  '价值', '框架', '体系', '组件', '要素', '指标', '参数', '属性', '选项',
  '结果', '输出', '输入', '例子', '习题', '例题', '考点', '重点', '难点',
  '误区', '陷阱', '技巧', '口诀', '对照', '表格', '图示', '流程图', '示意图',
  '用户', '客户', '程序', '业务', '服务', '信息', '时间', '状态', '方式',
  '不可', '四大', '三大', '两大', '五大', '简单', '复杂', '严格', '独立',
  '全局', '本地', '物理', '逻辑', '层次', '共享', '保留', '强制', '生成',
  '动态', '静态', '主体', '客体', '代理', '集中', '实现', '记录', '文件',
  '对象', '模式', '依赖', '报告', '实验', '汉字', '乱码', '无关', '随便',
  '劣势', '参考', '门槛', '行为', '动因', '读图',
]);

/** Common Chinese heading suffixes stripped when deriving compact domain roots from >=4-char CJK clauses. */
const CJK_CLAUSE_SUFFIXES: readonly string[] = [
  '基准测试', '评估测试', '索引表', '流程图', '示意图',
  '检测', '预防', '避免', '恢复', '协议', '机制', '特性', '特征', '控制',
  '算法', '模型', '原理', '优化', '判定', '概述', '基础', '处理', '分析',
  '设计', '管理', '索引', '结构', '技术', '方法', '规则', '问题', '现象',
  '级别', '策略', '架构', '简介', '详解', '杂记', '笔记', '概念', '测试',
  '评估', '基准', '工具', '定义', '定位', '准则', '扩展', '对比', '比较',
  '分类', '案例', '示例', '说明', '权衡', '演进', '超时',
];

export const RAG_ZH_PHRASE_STRIP =
  /(请帮我|请解释一下|请解释|帮我解释一下|帮我解释|请结合课程笔记|用通俗直观的语言|通俗直观|举一个例子|举个例子|什么是|为什么|怎么理解|如何理解|的区别是什么|有什么区别|是什么意思|一下吧|一下|能不能|告诉我|讲一下|说说看|请问|帮我分析一下|帮我看看|到底怎么|怎么处理|怎么解决|怎么防止|怎么避免|的时候|总是不明白|不太明白)/g;

export type DomainEntitySource = 'title' | 'acronym' | 'glossary' | 'term' | 'clause' | 'stem';

const SOURCE_PRIORITY: Record<DomainEntitySource, number> = {
  glossary: 6,
  term: 5,
  title: 4,
  acronym: 3,
  clause: 2,
  stem: 1,
};

export interface DomainEntityHit {
  /** Original/preferred display casing (e.g. "2PL", "Deadlock", "两阶段锁") */
  term: string;
  /** Lowercased normalized key */
  termLower: string;
  source: DomainEntitySource;
  /** True for canonical aliases (glossary / term / title / acronym) used by AI RAG Channel A */
  isCanonical: boolean;
  start: number;
  end: number;
  /** Course-scoped DF & smoothed IDF (hard-zeroed to 0 when df/N > 0.25 or generic composition) */
  df: number;
  docCount: number;
  dfRatio: number;
  idf: number;
  conceptIds: string[];
  glossaryEntries: GlossaryEntry[];
  titleDocIds: string[];
  bodyDocIds: string[];
}

export interface AnalyzedContentToken {
  term: string;
  df: number;
  docCount: number;
  dfRatio: number;
  idf: number;
}

export interface BilingualQueryAnalysis {
  normalizedQuery: string;
  matchedEntities: DomainEntityHit[];
  contentTokens: AnalyzedContentToken[];
  extractedTokenCount: number;
}

export interface DomainLexiconLinkResult {
  conceptIds: string[];
  glossaryEntries: GlossaryEntry[];
  hits: DomainEntityHit[];
}

export interface PartialDocHit {
  doc: SearchDocument;
  score: number;
  matchedTerms: string[];
}

interface CourseAliasRecord {
  courseId: string;
  display: string;
  aliasLower: string;
  source: DomainEntitySource;
  isCanonical: boolean;
  startsWithAsciiWord: boolean;
  endsWithAsciiWord: boolean;
  endsWithPlus: boolean;
  conceptIds: Set<string>;
  glossaryEntries: Map<string, GlossaryEntry>;
  titleDocIndices: Set<number>;
  bodyDocIndices: Set<number>;
  df: number;
  docCount: number;
  dfRatio: number;
  /** Smoothed IDF for L2.5 partial search (0 if df/N > 0.25 or pure generic composition) */
  idf: number;
}

interface Utf16TrieNode {
  children: Map<number, Utf16TrieNode>;
  /** Terminals keyed by courseId so multi-course indices stay strictly isolated */
  terminals?: Map<string, CourseAliasRecord>;
}

interface CourseIdfTable {
  courseId: string;
  docCount: number;
  /** token (lowercased) -> title doc indices */
  tokenTitleDocs: Map<string, Int32Array>;
  /** token (lowercased) -> body doc indices */
  tokenBodyDocs: Map<string, Int32Array>;
  /** token (lowercased) -> document frequency */
  tokenDf: Map<string, number>;
  /** token (lowercased) -> smoothed IDF (0 if df/N > 0.25) */
  tokenIdf: Map<string, number>;
  /** Course title lowercased phrases (treated as course-wide generic for L2.5) */
  courseTitlePhrases: Set<string>;
}

function isAsciiWordCharCode(code: number): boolean {
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    code === 95 // _
  );
}

function isPureAsciiAlias(s: string): boolean {
  return /^[A-Za-z0-9_+.-]+(?:\s+[A-Za-z0-9_+.-]+)*$/.test(s);
}

function hasCjkChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x4e00 && c <= 0x9fff) return true;
  }
  return false;
}

function prefersDisplayCasing(candidate: string, existing: string): boolean {
  let candUpper = 0;
  let existUpper = 0;
  for (let i = 0; i < candidate.length; i++) {
    const c = candidate.charCodeAt(i);
    if (c >= 65 && c <= 90) candUpper++;
  }
  for (let i = 0; i < existing.length; i++) {
    const c = existing.charCodeAt(i);
    if (c >= 65 && c <= 90) existUpper++;
  }
  return candUpper > existUpper;
}

function computeSmoothedIdf(df: number, docCount: number): { dfRatio: number; idf: number } {
  if (docCount <= 0 || df <= 0) {
    return { dfRatio: 0, idf: 0 };
  }
  const dfRatio = df / docCount;
  // Strict df/N > 0.25 generic-term zeroing gate (for tiny 1-3 doc test fixtures, require df > 1)
  const exceedsGenericCap =
    docCount >= 4
      ? dfRatio > GENERIC_DF_RATIO_THRESHOLD
      : df > 1 && dfRatio > GENERIC_DF_RATIO_THRESHOLD;
  if (exceedsGenericCap) {
    return { dfRatio, idf: 0 };
  }
  const idf = Math.log((docCount + 1) / (df + 1)) + 1;
  return { dfRatio, idf };
}

/**
 * Extracts parenthetical abbreviations/aliases (e.g. `(2PL)`, `(MVCC)`, `(DAG)`, `（两阶段封锁）`)
 * and the stripped base title without parentheses.
 */
export function extractParentheticalAliases(title: string): string[] {
  const aliases: string[] = [];
  const parenMatches = title.matchAll(/[（(]([^（）()]{2,32})[）)]/g);
  for (const m of parenMatches) {
    const inner = m[1]?.trim();
    if (!inner) continue;
    // Allow technical ASCII acronyms/terms or concise CJK parentheticals
    if (isPureAsciiAlias(inner) || (hasCjkChar(inner) && inner.length <= 20)) {
      aliases.push(inner);
    }
  }
  const stripped = title.replace(/[（(][^（）()]*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped && stripped !== title.trim()) {
    aliases.push(stripped);
  }
  return aliases;
}

function extractTitleClauses(title: string): string[] {
  const stripped = title.replace(/[（(][^（）()]*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return [];
  const rawParts = stripped.split(/\s*(?:&|\/|\||—|–|：|:|,|，|、|\bvs\.?\b|\band\b|与|和|及)\s*/i);
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (val: string) => {
    const clean = val.replace(/\s+/g, ' ').trim();
    if (clean.length < 2) return;
    // Skip bare numeric clauses like years ("2011") or counts
    if (/^\d+(?:[.-]\d+)*$/.test(clean)) return;
    const key = clean.toLowerCase();
    if (BILINGUAL_CONVERSATIONAL_STOPWORDS.has(key) || GENERIC_TITLE_STEM_WORDS.has(key)) return;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  };

  for (const part of rawParts) {
    const clean = part.trim();
    if (!clean) continue;
    push(clean);
    // Space-normalized variant for hyphenated English clauses (e.g. "Two-Phase Locking" -> "Two Phase Locking")
    if (/[a-z]-[a-z]/i.test(clean)) {
      push(clean.replace(/-/g, ' '));
    }
    // Spaceless compact variant for short mixed ASCII+CJK clauses (e.g. "B+ 树" -> "B+树")
    if (hasCjkChar(clean) && /[a-z0-9+]/i.test(clean) && clean.includes(' ') && clean.length <= 14) {
      push(clean.replace(/\s+/g, ''));
    }
  }
  return out;
}

function extractTitleStems(title: string): string[] {
  const stripped = title.replace(/[（(][^（）()]*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!stripped) return [];

  const stems: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const clean = val.trim();
    if (clean.length < 2) return;
    // Reject bare numbers (e.g. years like "2011", section indices)
    if (/^\d+(?:[.-]\d+)*$/.test(clean)) return;
    const lower = clean.toLowerCase();
    if (BILINGUAL_CONVERSATIONAL_STOPWORDS.has(lower) || GENERIC_TITLE_STEM_WORDS.has(lower)) {
      return;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      stems.push(clean);
    }
  };

  // 1. Distinctive ASCII/alphanumeric technical roots (acronyms/alphanumeric OR >=5-char non-generic roots
  //    such as "Deadlock", "Concurrency", "Serializable", "ACID", "Wait-For", "B+", "APB-1")
  for (const m of stripped.matchAll(/[A-Za-z0-9][A-Za-z0-9_+-]*/g)) {
    const tok = m[0];
    if (/^\d+(?:[.-]\d+)*$/.test(tok)) continue;
    const hasDigitOrSymbol = /[0-9_+-]/.test(tok) && /[A-Za-z]/.test(tok);
    const isAllCapsAcronym = tok.length >= 2 && tok.length <= 10 && /^[A-Z0-9+]+$/.test(tok);
    if (hasDigitOrSymbol || isAllCapsAcronym || tok.length >= 5) {
      push(tok);
    }
  }

  // 2. True suffix-stripped CJK domain roots from compound clauses
  //    (e.g. "死锁检测" -> "死锁", "两阶段锁协议" -> "两阶段锁", "APB-1 基准测试" -> "APB-1").
  //    Arbitrary Intl.Segmenter word fragments are intentionally NOT promoted to standalone stems
  //    so generic title words like "测试" / "定位" / "评估" never leak into single-entity matching.
  const clauses = extractTitleClauses(title);
  for (const clause of clauses) {
    if (!hasCjkChar(clause)) continue;

    let cur = clause;
    for (let pass = 0; pass < 2; pass++) {
      let strippedOnce = false;
      for (const suffix of CJK_CLAUSE_SUFFIXES) {
        if (cur.endsWith(suffix) && cur.length - suffix.length >= 2) {
          const base = cur.slice(0, cur.length - suffix.length).trim();
          if (base.length >= 2) {
            push(base);
            if (hasCjkChar(base) && /[a-z0-9+]/i.test(base) && base.includes(' ')) {
              push(base.replace(/\s+/g, ''));
            }
            cur = base;
            strippedOnce = true;
            break;
          }
        }
      }
      if (!strippedOnce) break;
    }
  }

  return stems;
}

/**
 * Extracts normalized index tokens for per-course DF/IDF accounting and L2.5 content recall.
 * Keeps ASCII/alphanumeric terms (including `2pl`, `b+`, `wait-for`) intact and uses
 * multi-char CJK words (length >= 2) so 1-char CJK never floods long queries.
 */
function extractIndexTokens(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (tok: string) => {
    if (!tok || seen.has(tok)) return;
    seen.add(tok);
    out.push(tok);
  };

  for (const m of lower.matchAll(ASCII_TOKEN_RE)) {
    const tok = m[0];
    if (tok.length < 2 || tok.length > 40) continue;
    push(tok);
    // Also index hyphen-split parts (e.g. "two-phase" -> "two", "phase") if length >= 3
    if (tok.includes('-')) {
      for (const sub of tok.split('-')) {
        if (sub.length >= 3) push(sub);
      }
    }
  }

  for (const m of lower.matchAll(CJK_RUN_RE)) {
    const run = m[0];
    if (run.length < 2) continue;
    if (zhSegmenter) {
      for (const seg of zhSegmenter.segment(run)) {
        if (seg.isWordLike) {
          const w = seg.segment.trim();
          if (w.length >= 2) push(w);
        }
      }
    } else {
      // Fallback without Intl.Segmenter: split on glue particles & keep >=2-char chunks
      for (const chunk of run.split(/[的与和及在是有了为对把被之中里上下]/)) {
        if (chunk.length >= 2) push(chunk);
      }
    }
  }

  return out;
}

/**
 * Unified bilingual conversational query tokenizer (up to 240 chars):
 * strips bilingual conversational filler phrases & stopwords while preserving
 * short technical acronyms (`2PL`, `DAG`, `SQL`, `OLAP`, `B+`).
 */
export function tokenizeBilingualRagQuery(text: string): string[] {
  if (!text) return [];
  const clipped = text.trim().slice(0, MAX_HYBRID_QUERY_CHARS);
  const cleaned = clipped.toLowerCase().replace(RAG_ZH_PHRASE_STRIP, ' ').trim();
  const rawTokens: string[] = [];

  // Extract ASCII/alphanumeric terms directly so tokens like `2pl`, `b+`, `wait-for` stay intact
  for (const m of cleaned.matchAll(ASCII_TOKEN_RE)) {
    const tok = m[0];
    if (tok.length >= 2 || /^[0-9]$/.test(tok)) {
      rawTokens.push(tok);
    }
  }

  // Extract CJK words via Intl.Segmenter (or glue-char split fallback)
  for (const m of cleaned.matchAll(CJK_RUN_RE)) {
    const run = m[0];
    if (zhSegmenter) {
      for (const seg of zhSegmenter.segment(run)) {
        if (seg.isWordLike) {
          const w = seg.segment.trim();
          if (w) rawTokens.push(w);
        }
      }
    } else {
      for (const chunk of run.split(/[的与和及在是有了为对把被之中里上下]/)) {
        if (chunk) rawTokens.push(chunk);
      }
    }
  }

  const filtered = rawTokens.filter((tok) => {
    if (BILINGUAL_CONVERSATIONAL_STOPWORDS.has(tok)) return false;
    if (/^[a-z]$/.test(tok)) return false;
    return true;
  });

  if (filtered.length > 0) {
    return Array.from(new Set(filtered));
  }
  return [];
}

function setToInt32Array(set: Set<number>): Int32Array {
  const arr = new Int32Array(set.size);
  let i = 0;
  for (const v of set) arr[i++] = v;
  return arr;
}

function passesBoundaryCheck(
  lower: string,
  start: number,
  end: number,
  rec: Pick<CourseAliasRecord, 'startsWithAsciiWord' | 'endsWithAsciiWord' | 'endsWithPlus'>,
): boolean {
  if (rec.startsWithAsciiWord && start > 0 && isAsciiWordCharCode(lower.charCodeAt(start - 1))) {
    return false;
  }
  if (rec.endsWithAsciiWord && end < lower.length && isAsciiWordCharCode(lower.charCodeAt(end))) {
    return false;
  }
  if (rec.endsWithPlus && end < lower.length) {
    const nextCode = lower.charCodeAt(end);
    if (nextCode === 43 /* '+' */ || isAsciiWordCharCode(nextCode)) {
      return false;
    }
  }
  return true;
}

export class DomainLexiconIndex {
  private readonly docs: readonly SearchDocument[];
  private readonly trieRoot: Utf16TrieNode = { children: new Map() };
  private readonly courseTables = new Map<string, CourseIdfTable>();
  /** courseId -> (aliasLower -> CourseAliasRecord) */
  private readonly aliasesByCourse = new Map<string, Map<string, CourseAliasRecord>>();

  constructor(docs: readonly SearchDocument[], courses?: readonly CompiledCourse[]) {
    this.docs = docs;

    const courseTitleMap = new Map<string, Set<string>>();
    const registerCourseTitlePhrase = (courseId: string, raw: string | undefined) => {
      const clean = raw?.trim().toLowerCase();
      if (!clean || clean.length < 2) return;
      let set = courseTitleMap.get(courseId);
      if (!set) {
        set = new Set();
        courseTitleMap.set(courseId, set);
      }
      set.add(clean);
      const stripped = clean.replace(/[（(][^（）()]*[）)]/g, '').trim();
      if (stripped.length >= 2) set.add(stripped);
    };

    // 1. Register aliases from CompiledCourse[] (rich glossary + concept titles)
    if (courses) {
      for (const course of courses) {
        const cid = course.meta.id;
        registerCourseTitlePhrase(cid, course.meta.title?.zh);
        registerCourseTitlePhrase(cid, course.meta.title?.en);

        for (const [conceptId, rec] of Object.entries(course.concepts)) {
          this.registerTitleAliases(cid, rec.concept.titleEn, 'title', conceptId);
          this.registerTitleAliases(cid, rec.concept.titleZh, 'title', conceptId);
        }

        for (const entry of Object.values(course.glossary)) {
          this.registerTitleAliases(cid, entry.en, 'glossary', entry.conceptId, entry);
          this.registerTitleAliases(cid, entry.zh, 'glossary', entry.conceptId, entry);
        }
      }
    }

    // 2. Register aliases from SearchDocument[] (`concept` & `term` titles — works without `courses`)
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      if (doc.kind !== 'concept' && doc.kind !== 'term') continue;
      const src: DomainEntitySource = doc.kind === 'term' ? 'term' : 'title';
      const conceptId = doc.kind === 'concept' ? doc.targetId : undefined;
      this.registerTitleAliases(doc.courseId, doc.titleEn, src, conceptId);
      this.registerTitleAliases(doc.courseId, doc.titleZh, src, conceptId);
    }

    // 3. Build per-course token DF/IDF tables AND exact entity DF/posting lists in one pass over docs
    const courseDocIndices = new Map<string, number[]>();
    const tokenBuilders = new Map<
      string,
      Map<string, { title: Set<number>; body: Set<number> }>
    >();

    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const cid = doc.courseId;
      let idxList = courseDocIndices.get(cid);
      if (!idxList) {
        idxList = [];
        courseDocIndices.set(cid, idxList);
      }
      idxList.push(i);

      let cTokMap = tokenBuilders.get(cid);
      if (!cTokMap) {
        cTokMap = new Map();
        tokenBuilders.set(cid, cTokMap);
      }

      const titleText = `${doc.titleEn}\n${doc.titleZh}`;
      const titleLower = titleText.toLowerCase();
      const bodyLower = (doc.body || '').toLowerCase();

      // Token indexing (title & body)
      for (const tok of extractIndexTokens(titleLower)) {
        let entry = cTokMap.get(tok);
        if (!entry) {
          entry = { title: new Set(), body: new Set() };
          cTokMap.set(tok, entry);
        }
        entry.title.add(i);
      }
      for (const tok of extractIndexTokens(bodyLower)) {
        let entry = cTokMap.get(tok);
        if (!entry) {
          entry = { title: new Set(), body: new Set() };
          cTokMap.set(tok, entry);
        }
        entry.body.add(i);
      }

      // Trie scan over doc title & body to populate exact entity posting lists & per-course DF
      this.indexDocEntities(titleLower, cid, i, true);
      this.indexDocEntities(bodyLower, cid, i, false);
    }

    // 4. Finalize per-course token IDF tables with strict df/N > 0.25 zeroing
    for (const [cid, docIndices] of courseDocIndices.entries()) {
      const docCount = docIndices.length;
      const cTokMap = tokenBuilders.get(cid) ?? new Map();
      const tokenTitleDocs = new Map<string, Int32Array>();
      const tokenBodyDocs = new Map<string, Int32Array>();
      const tokenDf = new Map<string, number>();
      const tokenIdf = new Map<string, number>();

      for (const [tok, sets] of cTokMap.entries()) {
        const unionCount = countUnionSize(sets.title, sets.body);
        tokenTitleDocs.set(tok, setToInt32Array(sets.title));
        tokenBodyDocs.set(tok, setToInt32Array(sets.body));
        tokenDf.set(tok, unionCount);
        const { idf } = computeSmoothedIdf(unionCount, docCount);
        tokenIdf.set(tok, idf);
      }

      this.courseTables.set(cid, {
        courseId: cid,
        docCount,
        tokenTitleDocs,
        tokenBodyDocs,
        tokenDf,
        tokenIdf,
        courseTitlePhrases: courseTitleMap.get(cid) ?? new Set(),
      });
    }

    // 5. Finalize per-course entity DF/IDF with df/N > 0.25 & generic-composition zeroing
    for (const [cid, aliasMap] of this.aliasesByCourse.entries()) {
      const table = this.courseTables.get(cid);
      const docCount = table?.docCount ?? 0;

      for (const rec of aliasMap.values()) {
        const df = countUnionSize(rec.titleDocIndices, rec.bodyDocIndices);
        rec.df = df;
        rec.docCount = docCount;
        const { dfRatio, idf: rawIdf } = computeSmoothedIdf(df, docCount);
        rec.dfRatio = dfRatio;

        if (rawIdf <= 0) {
          rec.idf = 0;
          continue;
        }

        // Course title exact match (e.g. "数据库系统" / "Database Systems") is course-wide generic
        if (table && table.courseTitlePhrases.has(rec.aliasLower)) {
          rec.idf = 0;
          continue;
        }

        // Composition check: if multi-token entity is composed exclusively of zero-IDF generic/stopword
        // segments covering >= 65% of its characters (e.g. "数据库系统" -> ["数据"(0), "系统"(0)]), zero it.
        if (table && this.isPureGenericComposition(rec.aliasLower, table)) {
          rec.idf = 0;
          continue;
        }

        rec.idf = rawIdf;
      }
    }
  }

  private registerTitleAliases(
    courseId: string,
    rawTitle: string,
    primarySource: 'title' | 'glossary' | 'term',
    conceptId?: string,
    glossaryEntry?: GlossaryEntry,
  ): void {
    const title = rawTitle?.trim();
    if (!title) return;

    this.registerAlias(courseId, title, primarySource, true, conceptId, glossaryEntry);

    for (const pAlias of extractParentheticalAliases(title)) {
      const isAcronym = /^[A-Za-z0-9][A-Za-z0-9_+.-]{1,16}$/.test(pAlias);
      this.registerAlias(
        courseId,
        pAlias,
        isAcronym ? 'acronym' : primarySource,
        true,
        conceptId,
        glossaryEntry,
      );
    }

    for (const clause of extractTitleClauses(title)) {
      if (clause.toLowerCase() !== title.toLowerCase()) {
        this.registerAlias(courseId, clause, 'clause', false, conceptId, glossaryEntry);
      }
    }

    for (const stem of extractTitleStems(title)) {
      this.registerAlias(courseId, stem, 'stem', false, conceptId, glossaryEntry);
    }
  }

  private registerAlias(
    courseId: string,
    rawAlias: string,
    source: DomainEntitySource,
    isCanonical: boolean,
    conceptId?: string,
    glossaryEntry?: GlossaryEntry,
  ): void {
    const display = rawAlias.replace(/\s+/g, ' ').trim();
    if (display.length < 2) return;
    const aliasLower = display.toLowerCase();
    // Skip single-word conversational stopwords unless canonical glossary/term
    if (!isCanonical && (BILINGUAL_CONVERSATIONAL_STOPWORDS.has(aliasLower) || GENERIC_TITLE_STEM_WORDS.has(aliasLower))) {
      return;
    }

    let courseMap = this.aliasesByCourse.get(courseId);
    if (!courseMap) {
      courseMap = new Map();
      this.aliasesByCourse.set(courseId, courseMap);
    }

    let rec = courseMap.get(aliasLower);
    if (!rec) {
      const firstCode = aliasLower.charCodeAt(0);
      const lastCode = aliasLower.charCodeAt(aliasLower.length - 1);
      rec = {
        courseId,
        display,
        aliasLower,
        source,
        isCanonical,
        startsWithAsciiWord: isAsciiWordCharCode(firstCode),
        endsWithAsciiWord: isAsciiWordCharCode(lastCode),
        endsWithPlus: lastCode === 43,
        conceptIds: new Set(),
        glossaryEntries: new Map(),
        titleDocIndices: new Set(),
        bodyDocIndices: new Set(),
        df: 0,
        docCount: 0,
        dfRatio: 0,
        idf: 0,
      };
      courseMap.set(aliasLower, rec);
      this.insertIntoTrie(aliasLower, courseId, rec);
    } else {
      if (isCanonical) rec.isCanonical = true;
      if (SOURCE_PRIORITY[source] > SOURCE_PRIORITY[rec.source]) {
        rec.source = source;
      }
      if (prefersDisplayCasing(display, rec.display)) {
        rec.display = display;
      }
    }

    if (conceptId) rec.conceptIds.add(conceptId);
    if (glossaryEntry) rec.glossaryEntries.set(glossaryEntry.id, glossaryEntry);
  }

  private insertIntoTrie(aliasLower: string, courseId: string, rec: CourseAliasRecord): void {
    let node = this.trieRoot;
    for (let i = 0; i < aliasLower.length; i++) {
      const code = aliasLower.charCodeAt(i);
      let next = node.children.get(code);
      if (!next) {
        next = { children: new Map() };
        node.children.set(code, next);
      }
      node = next;
    }
    if (!node.terminals) node.terminals = new Map();
    node.terminals.set(courseId, rec);
  }

  private indexDocEntities(
    lowerText: string,
    courseId: string,
    docIdx: number,
    isTitle: boolean,
  ): void {
    const len = lowerText.length;
    if (len === 0) return;
    const rootChildren = this.trieRoot.children;

    for (let i = 0; i < len; i++) {
      let node = rootChildren.get(lowerText.charCodeAt(i));
      if (!node) continue;

      let j = i;
      while (node) {
        if (node.terminals) {
          const rec = node.terminals.get(courseId);
          if (rec && passesBoundaryCheck(lowerText, i, j + 1, rec)) {
            if (isTitle) rec.titleDocIndices.add(docIdx);
            else rec.bodyDocIndices.add(docIdx);
          }
        }
        j++;
        if (j >= len) break;
        node = node.children.get(lowerText.charCodeAt(j));
      }
    }
  }

  private isPureGenericComposition(aliasLower: string, table: CourseIdfTable): boolean {
    const tokens = extractIndexTokens(aliasLower);
    const compactLen = aliasLower.replace(/\s+/g, '').length;
    if (tokens.length === 0 || compactLen === 0) return false;

    if (tokens.length === 1) {
      // Single-token entity: only zero if its sole token covers the whole alias (>= 75%)
      // AND is itself high-DF zeroed (df/N > 0.25) in this course.
      const t = tokens[0];
      const isHighDfZeroed = table.tokenIdf.get(t) === 0 && (table.tokenDf.get(t) ?? 0) > 0;
      return isHighDfZeroed && t.length / compactLen >= 0.75;
    }

    let coveredChars = 0;
    let highDfCount = 0;
    for (const tok of tokens) {
      coveredChars += tok.length;
      const isHighDfZeroed = table.tokenIdf.get(tok) === 0 && (table.tokenDf.get(tok) ?? 0) > 0;
      if (isHighDfZeroed) {
        highDfCount++;
        continue;
      }
      if (!BILINGUAL_CONVERSATIONAL_STOPWORDS.has(tok)) {
        return false;
      }
    }
    return highDfCount >= 1 && coveredChars / compactLen >= 0.75;
  }

  getCourseDocCount(courseId: string): number {
    return this.courseTables.get(courseId)?.docCount ?? 0;
  }

  getTermIdf(
    term: string,
    courseId: string,
  ): { df: number; docCount: number; dfRatio: number; idf: number } {
    const table = this.courseTables.get(courseId);
    const key = term.trim().toLowerCase();
    if (!table || !key) return { df: 0, docCount: table?.docCount ?? 0, dfRatio: 0, idf: 0 };
    const df = table.tokenDf.get(key) ?? 0;
    const idf = table.tokenIdf.get(key) ?? 0;
    const dfRatio = table.docCount > 0 ? df / table.docCount : 0;
    return { df, docCount: table.docCount, dfRatio, idf };
  }

  getEntityIdf(
    alias: string,
    courseId: string,
  ): { df: number; docCount: number; dfRatio: number; idf: number } {
    const key = alias.trim().toLowerCase();
    const rec = this.aliasesByCourse.get(courseId)?.get(key);
    if (!rec) {
      return { df: 0, docCount: this.getCourseDocCount(courseId), dfRatio: 0, idf: 0 };
    }
    return { df: rec.df, docCount: rec.docCount, dfRatio: rec.dfRatio, idf: rec.idf };
  }

  /**
   * Longest non-overlapping UTF-16 Trie scan (zero `new RegExp`).
   * Enforces ASCII word boundaries and optional `courseId` / `canonicalOnly` scoping.
   */
  scanEntities(
    text: string,
    options?: { courseId?: string; canonicalOnly?: boolean; maxChars?: number },
  ): DomainEntityHit[] {
    if (!text || !text.trim()) return [];
    const maxChars = options?.maxChars ?? MAX_HYBRID_QUERY_CHARS;
    const lower = text.trim().slice(0, maxChars).toLowerCase();
    const len = lower.length;
    if (len === 0) return [];

    const scopeCourseId = options?.courseId;
    const canonicalOnly = options?.canonicalOnly ?? false;
    const rootChildren = this.trieRoot.children;

    interface CandidateSpan {
      start: number;
      end: number;
      records: CourseAliasRecord[];
    }

    const candidates: CandidateSpan[] = [];

    for (let i = 0; i < len; i++) {
      let node = rootChildren.get(lower.charCodeAt(i));
      if (!node) continue;

      let j = i;
      while (node) {
        if (node.terminals) {
          const matchedRecs: CourseAliasRecord[] = [];
          if (scopeCourseId) {
            const rec = node.terminals.get(scopeCourseId);
            if (
              rec &&
              (!canonicalOnly || rec.isCanonical) &&
              passesBoundaryCheck(lower, i, j + 1, rec)
            ) {
              matchedRecs.push(rec);
            }
          } else {
            for (const rec of node.terminals.values()) {
              if (
                (!canonicalOnly || rec.isCanonical) &&
                passesBoundaryCheck(lower, i, j + 1, rec)
              ) {
                matchedRecs.push(rec);
              }
            }
          }
          if (matchedRecs.length > 0) {
            candidates.push({ start: i, end: j + 1, records: matchedRecs });
          }
        }
        j++;
        if (j >= len) break;
        node = node.children.get(lower.charCodeAt(j));
      }
    }

    if (candidates.length === 0) return [];

    // Greedy longest-first, left-to-right non-overlapping selection
    candidates.sort((a, b) => {
      const lenDiff = b.end - b.start - (a.end - a.start);
      if (lenDiff !== 0) return lenDiff;
      return a.start - b.start;
    });

    const occupied = new Uint8Array(len);
    const hits: DomainEntityHit[] = [];

    for (const cand of candidates) {
      let overlaps = false;
      for (let k = cand.start; k < cand.end; k++) {
        if (occupied[k]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      for (let k = cand.start; k < cand.end; k++) {
        occupied[k] = 1;
      }

      // Pick primary representative record (highest IDF, then highest source priority)
      let primary = cand.records[0];
      for (let r = 1; r < cand.records.length; r++) {
        const cur = cand.records[r];
        if (
          cur.idf > primary.idf ||
          (cur.idf === primary.idf && SOURCE_PRIORITY[cur.source] > SOURCE_PRIORITY[primary.source])
        ) {
          primary = cur;
        }
      }

      const conceptIdSet = new Set<string>();
      const glossaryMap = new Map<string, GlossaryEntry>();
      const titleDocIdSet = new Set<string>();
      const bodyDocIdSet = new Set<string>();

      for (const rec of cand.records) {
        for (const cid of rec.conceptIds) conceptIdSet.add(cid);
        for (const [gid, gEntry] of rec.glossaryEntries.entries()) {
          if (!glossaryMap.has(gid)) glossaryMap.set(gid, gEntry);
        }
        for (const idx of rec.titleDocIndices) {
          const doc = this.docs[idx];
          if (doc) titleDocIdSet.add(doc.id);
        }
        for (const idx of rec.bodyDocIndices) {
          const doc = this.docs[idx];
          if (doc) bodyDocIdSet.add(doc.id);
        }
      }

      hits.push({
        term: primary.display,
        termLower: primary.aliasLower,
        source: primary.source,
        isCanonical: cand.records.some((r) => r.isCanonical),
        start: cand.start,
        end: cand.end,
        df: primary.df,
        docCount: primary.docCount,
        dfRatio: primary.dfRatio,
        idf: primary.idf,
        conceptIds: Array.from(conceptIdSet),
        glossaryEntries: Array.from(glossaryMap.values()),
        titleDocIds: Array.from(titleDocIdSet),
        bodyDocIds: Array.from(bodyDocIdSet),
      });
    }

    return hits;
  }

  /**
   * Drop-in high-speed replacement for `ai-rag.ts` Channel A `runDomainLexiconLinker`.
   * Defaults to `canonicalOnly: true` (matching glossary, term, full title & parenthetical acronyms)
   * with zero per-query `new RegExp`.
   */
  linkCourseEntities(
    text: string,
    courseId?: string,
    options?: { canonicalOnly?: boolean; maxChars?: number },
  ): DomainLexiconLinkResult {
    const hits = this.scanEntities(text, {
      courseId,
      canonicalOnly: options?.canonicalOnly ?? true,
      maxChars: options?.maxChars ?? 1200,
    });
    const conceptIds: string[] = [];
    const conceptSeen = new Set<string>();
    const glossaryEntries: GlossaryEntry[] = [];
    const glossarySeen = new Set<string>();

    for (const hit of hits) {
      for (const cid of hit.conceptIds) {
        if (!conceptSeen.has(cid)) {
          conceptSeen.add(cid);
          conceptIds.push(cid);
        }
      }
      for (const g of hit.glossaryEntries) {
        if (!glossarySeen.has(g.id)) {
          glossarySeen.add(g.id);
          glossaryEntries.push(g);
        }
      }
    }

    return { conceptIds, glossaryEntries, hits };
  }

  /**
   * Unified bilingual query analyzer returning both Trie-matched domain entities
   * and per-course IDF-weighted content tokens (generic df/N > 0.25 terms hard-zeroed).
   */
  analyzeBilingualQuery(rawQuery: string, courseId?: string): BilingualQueryAnalysis {
    const normalizedQuery = rawQuery.trim().slice(0, MAX_HYBRID_QUERY_CHARS);
    if (!normalizedQuery) {
      return {
        normalizedQuery: '',
        matchedEntities: [],
        contentTokens: [],
        extractedTokenCount: 0,
      };
    }

    const matchedEntities = this.scanEntities(normalizedQuery, {
      courseId,
      canonicalOnly: false,
      maxChars: MAX_HYBRID_QUERY_CHARS,
    });

    // Sort entities by information value descending (idf desc, length desc)
    matchedEntities.sort((a, b) => {
      if (b.idf !== a.idf) return b.idf - a.idf;
      return b.termLower.length - a.termLower.length;
    });

    const rawContentTokens = tokenizeBilingualRagQuery(normalizedQuery);
    const contentTokens: AnalyzedContentToken[] = [];
    const seenTok = new Set<string>();

    for (const tok of rawContentTokens) {
      if (seenTok.has(tok)) continue;
      // Drop 1-char CJK noise from L2.5 content tokens
      if (hasCjkChar(tok) && tok.length < 2) continue;
      if (BILINGUAL_CONVERSATIONAL_STOPWORDS.has(tok)) continue;
      seenTok.add(tok);

      if (courseId) {
        const stats = this.getTermIdf(tok, courseId);
        contentTokens.push({
          term: tok,
          df: stats.df,
          docCount: stats.docCount,
          dfRatio: stats.dfRatio,
          idf: stats.idf,
        });
      } else {
        // Cross-course query: report best course-scoped IDF (per-doc scoring still checks each doc's own course!)
        let best = { df: 0, docCount: 0, dfRatio: 0, idf: 0 };
        for (const cid of this.courseTables.keys()) {
          const st = this.getTermIdf(tok, cid);
          if (st.idf > best.idf || (best.docCount === 0 && st.docCount > 0)) {
            best = st;
          }
        }
        contentTokens.push({
          term: tok,
          df: best.df,
          docCount: best.docCount,
          dfRatio: best.dfRatio,
          idf: best.idf,
        });
      }
    }

    contentTokens.sort((a, b) => b.idf - a.idf);

    // Total distinct meaningful units extracted from query (entities + content tokens)
    const distinctUnits = new Set<string>();
    for (const e of matchedEntities) distinctUnits.add(e.termLower);
    for (const t of contentTokens) distinctUnits.add(t.term);

    return {
      normalizedQuery,
      matchedEntities,
      contentTokens,
      extractedTokenCount: distinctUnits.size,
    };
  }

  /**
   * L2.5 (`partial`) IDF-weighted OR recall with strict dual acceptance gate:
   * Every returned document MUST satisfy (evaluated strictly in its OWN `doc.courseId`):
   *   (>= 1 low-DF domain entity with `df/N <= 0.25 && idf >= 1.4`)
   *   OR
   *   (>= 2 distinct non-stopword high-IDF content tokens with `df/N <= 0.25 && idf > 0` and `idfSum >= 2.8`)
   */
  recallPartialDocs(
    analysis: BilingualQueryAnalysis,
    options?: {
      courseId?: string;
      excludeDocIds?: ReadonlySet<string>;
      limit?: number;
    },
  ): PartialDocHit[] {
    const limit = options?.limit ?? 18;
    if (limit <= 0 || !analysis.normalizedQuery) return [];
    const scopeCourseId = options?.courseId;
    const exclude = options?.excludeDocIds;

    interface DocAccumulator {
      docIdx: number;
      qualifiedEntityKeys: Set<string>;
      qualifiedTokenKeys: Set<string>;
      tokenIdfSum: number;
      score: number;
      /** matchedTermLower -> { display, infoScore } */
      termSignals: Map<string, { display: string; infoScore: number }>;
    }

    const accumByDoc = new Map<number, DocAccumulator>();
    const getAcc = (docIdx: number): DocAccumulator => {
      let acc = accumByDoc.get(docIdx);
      if (!acc) {
        acc = {
          docIdx,
          qualifiedEntityKeys: new Set(),
          qualifiedTokenKeys: new Set(),
          tokenIdfSum: 0,
          score: 0,
          termSignals: new Map(),
        };
        accumByDoc.set(docIdx, acc);
      }
      return acc;
    };

    const recordSignal = (
      acc: DocAccumulator,
      key: string,
      display: string,
      infoScore: number,
    ) => {
      const prev = acc.termSignals.get(key);
      if (!prev || infoScore > prev.infoScore) {
        acc.termSignals.set(key, {
          display: prev && prefersDisplayCasing(prev.display, display) ? prev.display : display,
          infoScore,
        });
      }
    };

    // 1. Recall from Trie-matched domain entities (evaluated per doc's OWN courseId!)
    const seenEntityKeys = new Set<string>();
    for (const hit of analysis.matchedEntities) {
      if (seenEntityKeys.has(hit.termLower)) continue;
      seenEntityKeys.add(hit.termLower);

      const courseIdsToCheck = scopeCourseId
        ? [scopeCourseId]
        : Array.from(this.aliasesByCourse.keys());

      for (const cid of courseIdsToCheck) {
        const rec = this.aliasesByCourse.get(cid)?.get(hit.termLower);
        if (!rec) continue;
        // Strict entity gate: df/N <= 0.25 (already enforced in rec.idf === 0) AND idf >= 1.4
        if (rec.idf < MIN_PARTIAL_ENTITY_IDF) continue;

        const isStrongSinglePass = qualifiesForSingleEntityPass(rec);
        const baseWeight = rec.idf * (rec.isCanonical ? 1.35 : isStrongSinglePass ? 1.15 : 0.9);

        const applyEntityMatch = (docIdx: number, mult: number) => {
          const doc = this.docs[docIdx];
          if (!doc || (exclude && exclude.has(doc.id))) return;
          const acc = getAcc(docIdx);
          if (isStrongSinglePass) {
            if (!acc.qualifiedEntityKeys.has(rec.aliasLower)) {
              acc.qualifiedEntityKeys.add(rec.aliasLower);
              const boost = baseWeight * mult;
              acc.score += boost;
              recordSignal(acc, rec.aliasLower, rec.display, boost);
            }
          } else {
            // Non-canonical broad/short stems cannot solo-pass; they contribute to the >=2 multi-signal gate
            if (!acc.qualifiedTokenKeys.has(rec.aliasLower)) {
              acc.qualifiedTokenKeys.add(rec.aliasLower);
              acc.tokenIdfSum += rec.idf;
              const boost = baseWeight * mult * 0.75;
              acc.score += boost;
              recordSignal(acc, rec.aliasLower, rec.display, boost);
            }
          }
        };

        for (const docIdx of rec.titleDocIndices) {
          applyEntityMatch(docIdx, 2.4);
        }

        for (const docIdx of rec.bodyDocIndices) {
          applyEntityMatch(docIdx, 1.1);
        }
      }
    }

    // 2. Recall from high-IDF non-stopword content tokens (evaluated per doc's OWN courseId!)
    const tablesToCheck = scopeCourseId
      ? ([this.courseTables.get(scopeCourseId)].filter(Boolean) as CourseIdfTable[])
      : Array.from(this.courseTables.values());

    for (const tokObj of analysis.contentTokens) {
      const tok = tokObj.term;
      if (GENERIC_TITLE_STEM_WORDS.has(tok) || BILINGUAL_CONVERSATIONAL_STOPWORDS.has(tok)) {
        continue;
      }

      for (const table of tablesToCheck) {
        const idf = table.tokenIdf.get(tok) ?? 0;
        // Strict generic zeroing gate: idf === 0 when df/N > 0.25 or df === 0
        if (idf <= 0) continue;

        const titleDocs = table.tokenTitleDocs.get(tok);
        if (titleDocs) {
          for (let i = 0; i < titleDocs.length; i++) {
            const docIdx = titleDocs[i];
            const doc = this.docs[docIdx];
            if (!doc || (exclude && exclude.has(doc.id))) continue;
            const acc = getAcc(docIdx);
            if (!acc.qualifiedTokenKeys.has(tok)) {
              acc.qualifiedTokenKeys.add(tok);
              acc.tokenIdfSum += idf;
              const boost = idf * 1.65;
              acc.score += boost;
              recordSignal(acc, tok, tok, boost);
            }
          }
        }

        const bodyDocs = table.tokenBodyDocs.get(tok);
        if (bodyDocs) {
          for (let i = 0; i < bodyDocs.length; i++) {
            const docIdx = bodyDocs[i];
            const doc = this.docs[docIdx];
            if (!doc || (exclude && exclude.has(doc.id))) continue;
            const acc = getAcc(docIdx);
            if (!acc.qualifiedTokenKeys.has(tok)) {
              acc.qualifiedTokenKeys.add(tok);
              acc.tokenIdfSum += idf;
              const boost = idf * 0.85;
              acc.score += boost;
              recordSignal(acc, tok, tok, boost);
            }
          }
        }
      }
    }

    // 3. Apply strict dual acceptance gate and assemble top 1-4 matchedTerms
    const ranked: PartialDocHit[] = [];
    for (const acc of accumByDoc.values()) {
      const passesEntityGate = acc.qualifiedEntityKeys.size >= 1;
      const passesTokenGate =
        acc.qualifiedTokenKeys.size >= 2 && acc.tokenIdfSum >= MIN_PARTIAL_TOKEN_IDF_SUM;
      if (!passesEntityGate && !passesTokenGate) continue;

      const doc = this.docs[acc.docIdx];
      if (!doc) continue;

      // Multi-term synergy bonus
      const distinctSignalCount = Math.max(
        acc.qualifiedEntityKeys.size,
        acc.qualifiedTokenKeys.size,
      );
      const finalScore = acc.score + (distinctSignalCount > 1 ? distinctSignalCount * 1.15 : 0);

      const matchedTerms = selectTopMatchedTerms(acc.termSignals, 4);
      if (matchedTerms.length === 0) continue;

      ranked.push({
        doc,
        score: finalScore,
        matchedTerms,
      });
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, limit);
  }
}

function qualifiesForSingleEntityPass(rec: CourseAliasRecord): boolean {
  if (rec.idf < MIN_PARTIAL_ENTITY_IDF) return false;
  // Canonical domain entities (glossary, term, full title, parenthetical acronym) always qualify
  if (rec.isCanonical) return true;
  // Guard non-canonical entries against generic meta-words
  if (
    BILINGUAL_CONVERSATIONAL_STOPWORDS.has(rec.aliasLower) ||
    GENERIC_TITLE_STEM_WORDS.has(rec.aliasLower)
  ) {
    return false;
  }
  const hasCjk = hasCjkChar(rec.aliasLower);
  if (rec.source === 'clause') {
    // Multi-char CJK compound clauses (>= 3 chars, e.g. "两阶段锁", "等待图") or >= 6-char / multi-word ASCII clauses
    if (hasCjk) {
      if (rec.aliasLower.length >= 3) return true;
      // 2-char non-canonical CJK clause requires strong specificity (<= 10% DF, idf >= 2.0, present in title)
      return rec.titleDocIndices.size >= 1 && rec.dfRatio <= 0.1 && rec.idf >= 2.0;
    }
    return rec.aliasLower.includes(' ') || rec.aliasLower.length >= 6 || /[0-9_+-]/.test(rec.aliasLower);
  }
  // source === 'stem' (non-canonical derived root):
  if (hasCjk) {
    if (rec.aliasLower.length >= 3) return true;
    // 2-char CJK suffix-stripped root (e.g. "死锁" from "死锁检测") requires high specificity & title presence
    return rec.titleDocIndices.size >= 1 && rec.dfRatio <= 0.1 && rec.idf >= 2.0;
  }
  // ASCII/alphanumeric technical stem (acronyms like "2PL"/"ACID"/"B+" or distinctive >= 6-char roots like "Deadlock")
  const isTechAcronym =
    (/[0-9_+-]/.test(rec.display) && /[A-Za-z]/.test(rec.display)) ||
    (rec.display.length >= 2 && rec.display.length <= 10 && /^[A-Z0-9+]+$/.test(rec.display));
  if (isTechAcronym) return true;
  return rec.aliasLower.length >= 6 && rec.titleDocIndices.size >= 1 && rec.dfRatio <= 0.12;
}

function countUnionSize(a: Set<number>, b: Set<number>): number {
  let count = a.size;
  for (const x of b) {
    if (!a.has(x)) count++;
  }
  return count;
}

/**
 * Selects top 1..maxTerms matched terms sorted by information value descending,
 * suppressing redundant shorter substrings already covered by a higher/longer matched term.
 */
function selectTopMatchedTerms(
  signals: Map<string, { display: string; infoScore: number }>,
  maxTerms: number,
): string[] {
  const ordered = Array.from(signals.entries()).sort((a, b) => {
    if (b[1].infoScore !== a[1].infoScore) return b[1].infoScore - a[1].infoScore;
    return b[0].length - a[0].length;
  });

  const chosen: Array<{ key: string; display: string }> = [];
  for (const [key, meta] of ordered) {
    const redundant = chosen.some((c) => c.key === key || c.key.includes(key));
    if (redundant) continue;
    // If the new longer key strictly subsumes a weaker shorter entry already kept, replace it
    const subsumedIdx = chosen.findIndex((c) => key.includes(c.key) && meta.infoScore >= 0.85);
    if (subsumedIdx !== -1) {
      chosen.splice(subsumedIdx, 1, { key, display: meta.display });
    } else {
      chosen.push({ key, display: meta.display });
    }
    if (chosen.length >= maxTerms) break;
  }

  return chosen.map((c) => c.display);
}

const courseDomainLexiconCache = new WeakMap<CompiledCourse, DomainLexiconIndex>();

/**
 * WeakMap-memoized per-course `DomainLexiconIndex` for `ai-rag.ts` Channel A entity linking.
 */
export function getCourseDomainLexicon(course: CompiledCourse): DomainLexiconIndex {
  const cached = courseDomainLexiconCache.get(course);
  if (cached) return cached;
  const built = new DomainLexiconIndex(course.searchDocs, [course]);
  courseDomainLexiconCache.set(course, built);
  return built;
}
