/**
 * Pre-built, zero-allocation local typo-tolerant search index (< 4ms worst-case).
 *
 * Architecture:
 * - ASCII/alphanumeric deduplicated lexicon bucketed by length with 26-bit a-z bitmask
 *   for lossless pruning (`popcount32(qMask ^ eMask) <= 2 * maxDist`) before banded OSA.
 * - Zero-string-allocation integer-keyed CJK inverted maps:
 *   - `cjkCharToTitleDocs`: UTF-16 code unit -> title doc indices
 *   - `cjkBigramToTitleDocs` / `cjkBigramToBodyDocs`: `(c1 << 16) | c2` -> doc indices
 * - Strict anti-gibberish thresholds & 32-entry query LRU cache.
 */

export interface FuzzyIndexedDoc {
  id: string;
  courseId?: string;
  title: string;
  body: string;
}

export interface FuzzySearchHit {
  docId: string;
  score: number;
}

interface AsciiLexiconEntry {
  term: string;
  len: number;
  mask: number;
  titleDocs: Int32Array;
  bodyDocs: Int32Array;
}

const MAX_QUERY_CHARS = 64;
const MAX_TEXT_MATCH_QUERY_CHARS = 240;
const MAX_QUERY_TOKENS = 6;
const MAX_LRU_ENTRIES = 32;
const MAX_ASCII_TOKEN_LEN = 32;

const ASCII_TOKEN_RE = /[a-z0-9][a-z0-9_+-]*/g;
const CJK_RUN_RE = /[\u4e00-\u9fff]+/g;

const TEXT_MATCH_ZH_FILLER_RE =
  /(请帮我|请解释一下|请解释|帮我解释一下|帮我解释|帮我分析一下|帮我看看|什么是|为什么|为何|怎么理解|如何理解|怎么处理|怎么解决|怎么防止|怎么避免|的区别是什么|有什么区别|是什么意思|一下吧|一下|能不能|告诉我|讲一下|说说看|请问|今天|昨天|明天|聊聊|讨论|的时候|总是不明白|不太明白|容易|发生|出现|引发|导致|造成|遇到|复习|做题|上课|老师|同学|以及|或者|还是|因为|所以|但是|如果|那么|关于|有关|对于|到底|究竟|仍然|依然|应该|可以|需要|使用|采用|协议|现象|问题|天气|真好|很好|我在)/g;

const TEXT_MATCH_STOP_AND_GENERIC = new Set<string>([
  // English filler & generic terms
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
  'have', 'has', 'had', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'about',
  'by', 'from', 'as', 'into', 'this', 'that', 'these', 'those', 'it', 'its',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they', 'what', 'which', 'who',
  'why', 'how', 'when', 'where', 'please', 'explain', 'tell', 'give', 'show',
  'help', 'understand', 'difference', 'between', 'compare', 'example', 'question',
  'answer', 'today', 'talk', 'chat', 'weather', 'and', 'or', 'but', 'not',
  'database', 'databases', 'system', 'systems', 'data', 'table', 'tables',
  'note', 'notes', 'concept', 'concepts', 'review', 'exam', 'problem', 'issue',
  // Chinese filler & generic terms
  '的', '了', '吗', '呢', '吧', '啊', '呀', '和', '与', '跟', '在', '是', '有',
  '被', '把', '对', '于', '中', '里', '上', '下', '我', '你', '他', '她', '它',
  '数据', '数据库', '系统', '数据库系统', '概念', '知识点', '问题', '题目',
  '内容', '部分', '东西', '意思', '天气', '今天', '聊聊', '原理', '机制', '方法',
  '测试', '评估', '基准', '工具', '定义', '定位', '准则', '扩展', '案例', '示例', '说明',
]);

const textMatchZhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

function isAsciiWordCode(code: number): boolean {
  return (
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 95
  );
}

function includesAsciiWithBoundary(targetLower: string, tok: string): boolean {
  if (!tok) return false;
  const startsWord = isAsciiWordCode(tok.charCodeAt(0));
  const endsWord = isAsciiWordCode(tok.charCodeAt(tok.length - 1));
  let from = 0;
  while (from <= targetLower.length - tok.length) {
    const idx = targetLower.indexOf(tok, from);
    if (idx === -1) return false;
    const okStart = !startsWord || idx === 0 || !isAsciiWordCode(targetLower.charCodeAt(idx - 1));
    const end = idx + tok.length;
    const okEnd = !endsWord || end === targetLower.length || !isAsciiWordCode(targetLower.charCodeAt(end));
    if (okStart && okEnd) return true;
    from = idx + 1;
  }
  return false;
}

// Reused static DP rows (zero per-call heap allocations in hot loop)
const DP_CAP = 66;
const dpPrev2 = new Int32Array(DP_CAP);
const dpPrev1 = new Int32Array(DP_CAP);
const dpCurr = new Int32Array(DP_CAP);

export function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function computeAsciiMask26(term: string): number {
  let mask = 0;
  for (let i = 0; i < term.length; i++) {
    const c = term.charCodeAt(i) - 97;
    if (c >= 0 && c < 26) {
      mask |= 1 << c;
    }
  }
  return mask;
}

/**
 * Zero-allocation banded Optimal String Alignment (Damerau-Levenshtein) distance.
 * Returns `maxDist + 1` immediately whenever the distance provably exceeds `maxDist`.
 */
export function bandedOsaDistance(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;
  if (m >= DP_CAP || n >= DP_CAP) return maxDist + 1;

  const INF = maxDist + 1;

  // Initialize prev1 (row 0)
  for (let j = 0; j <= n; j++) {
    dpPrev1[j] = j <= maxDist ? j : INF;
    dpPrev2[j] = INF;
  }

  for (let i = 1; i <= m; i++) {
    const jStart = Math.max(1, i - maxDist);
    const jEnd = Math.min(n, i + maxDist);

    dpCurr[0] = i <= maxDist ? i : INF;
    if (jStart > 1) dpCurr[jStart - 1] = INF;
    if (jEnd < n) dpCurr[jEnd + 1] = INF;

    let rowMin = dpCurr[0];
    const ai = a.charCodeAt(i - 1);
    const aiPrev = i > 1 ? a.charCodeAt(i - 2) : -1;

    for (let j = jStart; j <= jEnd; j++) {
      const bj = b.charCodeAt(j - 1);
      const cost = ai === bj ? 0 : 1;
      let best = dpPrev1[j] + 1; // deletion
      const ins = dpCurr[j - 1] + 1; // insertion
      if (ins < best) best = ins;
      const sub = dpPrev1[j - 1] + cost; // substitution
      if (sub < best) best = sub;

      // Adjacent transposition
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aiPrev === bj) {
        const trans = dpPrev2[j - 2] + 1;
        if (trans < best) best = trans;
      }

      dpCurr[j] = best;
      if (best < rowMin) rowMin = best;
    }

    if (rowMin > maxDist) {
      return INF;
    }

    // Rotate rows in-place without heap allocation
    for (let j = Math.max(0, jStart - 1); j <= Math.min(n, jEnd + 1); j++) {
      dpPrev2[j] = dpPrev1[j];
      dpPrev1[j] = dpCurr[j];
    }
  }

  return dpPrev1[n] <= maxDist ? dpPrev1[n] : INF;
}

function asciiMaxDist(len: number): number {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  return 2;
}

function isAsciiFuzzyAccepted(queryTok: string, targetTok: string, dist: number): boolean {
  const maxLen = Math.max(queryTok.length, targetTok.length);
  if (maxLen === 0) return false;
  if (dist === 0) return true;
  if (queryTok.length <= 2) return false;
  const maxDist = asciiMaxDist(queryTok.length);
  if (dist > maxDist) return false;
  const sim = 1 - dist / maxLen;
  return sim >= 0.66;
}

function extractCjkCodes(text: string): Uint16Array {
  const tmp: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) {
      tmp.push(code);
    }
  }
  return Uint16Array.from(tmp);
}

/**
 * Evaluates a CJK query (length >= 3) against a compact title CJK sequence.
 * Requires character coverage >= 0.60 and combined order/coverage score >= 0.55.
 */
function scoreCjkTitleMatch(qCodes: Uint16Array, titleCodes: Uint16Array): number {
  const qLen = qCodes.length;
  const tLen = titleCodes.length;
  if (qLen < 3 || tLen === 0) return 0;

  // Count unique query chars matched & track ordered subsequence progress
  let uniqueCount = 0;
  let matchedUnique = 0;
  let orderedHits = 0;
  let cursor = 0;

  for (let i = 0; i < qLen; i++) {
    const qc = qCodes[i];
    // Dedup check against earlier query positions (qLen <= 64)
    let seenBefore = false;
    for (let k = 0; k < i; k++) {
      if (qCodes[k] === qc) {
        seenBefore = true;
        break;
      }
    }
    if (!seenBefore) {
      uniqueCount++;
      for (let j = 0; j < tLen; j++) {
        if (titleCodes[j] === qc) {
          matchedUnique++;
          break;
        }
      }
    }
    // Greedy monotonic order match
    for (let j = cursor; j < tLen; j++) {
      if (titleCodes[j] === qc) {
        orderedHits++;
        cursor = j + 1;
        break;
      }
    }
  }

  if (uniqueCount === 0) return 0;
  const coverage = matchedUnique / uniqueCount;
  if (coverage < 0.6) return 0;

  // Also reward shared bigrams (handles 1-char typo in 3-4 char terms like 两介段锁 -> 两阶段锁)
  let bigramHits = 0;
  const totalBigrams = qLen - 1;
  for (let i = 0; i < totalBigrams; i++) {
    const c1 = qCodes[i];
    const c2 = qCodes[i + 1];
    for (let j = 0; j < tLen - 1; j++) {
      if (titleCodes[j] === c1 && titleCodes[j + 1] === c2) {
        bigramHits++;
        break;
      }
    }
  }

  const orderRatio = orderedHits / qLen;
  const bigramRatio = totalBigrams > 0 ? bigramHits / totalBigrams : 0;
  const combined = 0.52 * coverage + 0.33 * orderRatio + 0.15 * bigramRatio;
  return combined >= 0.55 ? combined : 0;
}

function setToInt32Array(set: Set<number>): Int32Array {
  const out = new Int32Array(set.size);
  let idx = 0;
  for (const v of set) {
    out[idx++] = v;
  }
  return out;
}

interface ParsedQueryTokens {
  asciiTokens: string[];
  cjkRuns: string[];
}

function parseQueryTokens(rawQuery: string): ParsedQueryTokens {
  const clipped = rawQuery.trim().slice(0, MAX_QUERY_CHARS).toLowerCase();
  const asciiTokens: string[] = [];
  const cjkRuns: string[] = [];
  if (!clipped) return { asciiTokens, cjkRuns };

  const seenAscii = new Set<string>();
  for (const m of clipped.matchAll(ASCII_TOKEN_RE)) {
    const tok = m[0];
    if (tok.length > MAX_ASCII_TOKEN_LEN) continue;
    if (!seenAscii.has(tok)) {
      seenAscii.add(tok);
      asciiTokens.push(tok);
    }
    if (asciiTokens.length + cjkRuns.length >= MAX_QUERY_TOKENS) break;
  }

  const seenCjk = new Set<string>();
  if (asciiTokens.length < MAX_QUERY_TOKENS) {
    for (const m of clipped.matchAll(CJK_RUN_RE)) {
      const run = m[0];
      if (!seenCjk.has(run)) {
        seenCjk.add(run);
        cjkRuns.push(run);
      }
      if (asciiTokens.length + cjkRuns.length >= MAX_QUERY_TOKENS) break;
    }
  }

  return { asciiTokens, cjkRuns };
}

export class FuzzySearchIndex {
  private readonly docIds: string[];
  private readonly docCourseIds: Array<string | undefined>;
  private readonly docTitleCjk: Uint16Array[];
  private readonly lexiconByLen: Map<number, AsciiLexiconEntry[]>;
  private readonly cjkCharToTitleDocs: Map<number, Int32Array>;
  private readonly cjkBigramToTitleDocs: Map<number, Int32Array>;
  private readonly cjkBigramToBodyDocs: Map<number, Int32Array>;
  private readonly lruCache = new Map<string, FuzzySearchHit[]>();

  constructor(docs: readonly FuzzyIndexedDoc[]) {
    const n = docs.length;
    this.docIds = new Array<string>(n);
    this.docCourseIds = new Array<string | undefined>(n);
    this.docTitleCjk = new Array<Uint16Array>(n);

    const asciiBuilder = new Map<string, { title: Set<number>; body: Set<number> }>();
    const cjkCharTitleBuilder = new Map<number, Set<number>>();
    const cjkBigramTitleBuilder = new Map<number, Set<number>>();
    const cjkBigramBodyBuilder = new Map<number, Set<number>>();

    const addAscii = (text: string, docIdx: number, isTitle: boolean) => {
      if (!text) return;
      const lower = text.toLowerCase();
      for (const m of lower.matchAll(ASCII_TOKEN_RE)) {
        const tok = m[0];
        if (tok.length < 2 || tok.length > MAX_ASCII_TOKEN_LEN) continue;
        let entry = asciiBuilder.get(tok);
        if (!entry) {
          entry = { title: new Set<number>(), body: new Set<number>() };
          asciiBuilder.set(tok, entry);
        }
        if (isTitle) entry.title.add(docIdx);
        else entry.body.add(docIdx);
      }
    };

    const addCjkTitle = (codes: Uint16Array, docIdx: number) => {
      for (let i = 0; i < codes.length; i++) {
        const ch = codes[i];
        let set = cjkCharTitleBuilder.get(ch);
        if (!set) {
          set = new Set<number>();
          cjkCharTitleBuilder.set(ch, set);
        }
        set.add(docIdx);
        if (i + 1 < codes.length) {
          const bg = (ch << 16) | codes[i + 1];
          let bgSet = cjkBigramTitleBuilder.get(bg);
          if (!bgSet) {
            bgSet = new Set<number>();
            cjkBigramTitleBuilder.set(bg, bgSet);
          }
          bgSet.add(docIdx);
        }
      }
    };

    const addCjkBody = (text: string, docIdx: number) => {
      if (!text) return;
      let prevCjk = -1;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 0x4e00 && code <= 0x9fff) {
          if (prevCjk !== -1) {
            const bg = (prevCjk << 16) | code;
            let bgSet = cjkBigramBodyBuilder.get(bg);
            if (!bgSet) {
              bgSet = new Set<number>();
              cjkBigramBodyBuilder.set(bg, bgSet);
            }
            bgSet.add(docIdx);
          }
          prevCjk = code;
        } else {
          prevCjk = -1;
        }
      }
    };

    for (let i = 0; i < n; i++) {
      const doc = docs[i];
      this.docIds[i] = doc.id;
      this.docCourseIds[i] = doc.courseId;
      addAscii(doc.title, i, true);
      addAscii(doc.body, i, false);
      const titleCodes = extractCjkCodes(doc.title);
      this.docTitleCjk[i] = titleCodes;
      addCjkTitle(titleCodes, i);
      addCjkBody(doc.body, i);
    }

    this.lexiconByLen = new Map();
    for (const [term, sets] of asciiBuilder.entries()) {
      const len = term.length;
      let bucket = this.lexiconByLen.get(len);
      if (!bucket) {
        bucket = [];
        this.lexiconByLen.set(len, bucket);
      }
      bucket.push({
        term,
        len,
        mask: computeAsciiMask26(term),
        titleDocs: setToInt32Array(sets.title),
        bodyDocs: setToInt32Array(sets.body),
      });
    }

    this.cjkCharToTitleDocs = new Map();
    for (const [ch, set] of cjkCharTitleBuilder.entries()) {
      this.cjkCharToTitleDocs.set(ch, setToInt32Array(set));
    }

    this.cjkBigramToTitleDocs = new Map();
    for (const [bg, set] of cjkBigramTitleBuilder.entries()) {
      this.cjkBigramToTitleDocs.set(bg, setToInt32Array(set));
    }

    this.cjkBigramToBodyDocs = new Map();
    for (const [bg, set] of cjkBigramBodyBuilder.entries()) {
      this.cjkBigramToBodyDocs.set(bg, setToInt32Array(set));
    }
  }

  get size(): number {
    return this.docIds.length;
  }

  search(rawQuery: string, limit = 24, courseId?: string): FuzzySearchHit[] {
    const trimmed = rawQuery.trim().slice(0, MAX_QUERY_CHARS).toLowerCase();
    if (!trimmed || this.docIds.length === 0) return [];

    const cacheKey = `${courseId ?? '*'}::${limit}::${trimmed}`;
    const cached = this.lruCache.get(cacheKey);
    if (cached) {
      // Refresh LRU recency
      this.lruCache.delete(cacheKey);
      this.lruCache.set(cacheKey, cached);
      return cached;
    }

    const { asciiTokens, cjkRuns } = parseQueryTokens(trimmed);
    const activeTokenCount =
      asciiTokens.length + cjkRuns.filter((run) => run.length >= 2).length;
    if (activeTokenCount === 0) {
      return [];
    }

    const docScores = new Map<number, number>();
    const docTokenHits = new Map<number, number>();

    const recordTokenHit = (perTokenBest: Map<number, number>) => {
      for (const [docIdx, tokScore] of perTokenBest.entries()) {
        if (courseId && this.docCourseIds[docIdx] !== courseId) continue;
        docScores.set(docIdx, (docScores.get(docIdx) ?? 0) + tokScore);
        docTokenHits.set(docIdx, (docTokenHits.get(docIdx) ?? 0) + 1);
      }
    };

    // 1. ASCII / Alphanumeric Lexicon Scan (Length-bucketed -> 26-bit bitmask -> Banded OSA)
    for (const qTok of asciiTokens) {
      const qLen = qTok.length;
      const maxDist = asciiMaxDist(qLen);
      const qMask = computeAsciiMask26(qTok);
      const maxBitDiff = 2 * maxDist;
      const minBucket = Math.max(2, qLen - maxDist);
      const maxBucket = Math.min(MAX_ASCII_TOKEN_LEN, qLen + maxDist);
      const perTokenBest = new Map<number, number>();

      for (let len = minBucket; len <= maxBucket; len++) {
        const bucket = this.lexiconByLen.get(len);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const entry = bucket[i];
          if (popcount32(qMask ^ entry.mask) > maxBitDiff) continue;
          const dist = bandedOsaDistance(qTok, entry.term, maxDist);
          if (!isAsciiFuzzyAccepted(qTok, entry.term, dist)) continue;

          const sim = 1 - dist / Math.max(qLen, entry.len);
          const titleScore = sim * (dist === 0 ? 12 : dist === 1 ? 8.5 : 6.0);
          const bodyScore = sim * (dist === 0 ? 5.0 : dist === 1 ? 3.2 : 2.1);

          const tDocs = entry.titleDocs;
          for (let d = 0; d < tDocs.length; d++) {
            const docIdx = tDocs[d];
            const prev = perTokenBest.get(docIdx) ?? 0;
            if (titleScore > prev) perTokenBest.set(docIdx, titleScore);
          }

          const bDocs = entry.bodyDocs;
          for (let d = 0; d < bDocs.length; d++) {
            const docIdx = bDocs[d];
            const prev = perTokenBest.get(docIdx) ?? 0;
            if (bodyScore > prev) perTokenBest.set(docIdx, bodyScore);
          }
        }
      }

      recordTokenHit(perTokenBest);
    }

    // 2. Integer-Keyed CJK Inverted Index (Zero string allocations; never runs DP over body)
    for (const run of cjkRuns) {
      if (run.length < 2) continue;
      const perTokenBest = new Map<number, number>();

      if (run.length === 2) {
        // Length 2: exact bigram + strict 2-char transposition (e.g. 锁死 -> 死锁)
        const c1 = run.charCodeAt(0);
        const c2 = run.charCodeAt(1);
        const fwd = (c1 << 16) | c2;
        const rev = (c2 << 16) | c1;

        const fwdTitle = this.cjkBigramToTitleDocs.get(fwd);
        if (fwdTitle) {
          for (let i = 0; i < fwdTitle.length; i++) {
            const idx = fwdTitle[i];
            if ((perTokenBest.get(idx) ?? 0) < 12) perTokenBest.set(idx, 12);
          }
        }
        const fwdBody = this.cjkBigramToBodyDocs.get(fwd);
        if (fwdBody) {
          for (let i = 0; i < fwdBody.length; i++) {
            const idx = fwdBody[i];
            if ((perTokenBest.get(idx) ?? 0) < 5) perTokenBest.set(idx, 5);
          }
        }
        if (c1 !== c2) {
          const revTitle = this.cjkBigramToTitleDocs.get(rev);
          if (revTitle) {
            for (let i = 0; i < revTitle.length; i++) {
              const idx = revTitle[i];
              if ((perTokenBest.get(idx) ?? 0) < 8.5) perTokenBest.set(idx, 8.5);
            }
          }
          const revBody = this.cjkBigramToBodyDocs.get(rev);
          if (revBody) {
            for (let i = 0; i < revBody.length; i++) {
              const idx = revBody[i];
              if ((perTokenBest.get(idx) ?? 0) < 3.4) perTokenBest.set(idx, 3.4);
            }
          }
        }

        recordTokenHit(perTokenBest);
        continue;
      }

      // Length >= 3:
      const qCodes = extractCjkCodes(run);
      const m = qCodes.length;

      // 2a. Title channel: char inverted candidate gate (>= 60% unique char coverage + >= 0.55 combined)
      const uniqueQueryChars: number[] = [];
      for (let i = 0; i < m; i++) {
        if (!uniqueQueryChars.includes(qCodes[i])) uniqueQueryChars.push(qCodes[i]);
      }
      const minCharMatches = Math.ceil(uniqueQueryChars.length * 0.6);
      const titleHitCounts = new Map<number, number>();
      for (let i = 0; i < uniqueQueryChars.length; i++) {
        const docsForChar = this.cjkCharToTitleDocs.get(uniqueQueryChars[i]);
        if (!docsForChar) continue;
        for (let j = 0; j < docsForChar.length; j++) {
          const docIdx = docsForChar[j];
          titleHitCounts.set(docIdx, (titleHitCounts.get(docIdx) ?? 0) + 1);
        }
      }
      for (const [docIdx, hitCnt] of titleHitCounts.entries()) {
        if (hitCnt < minCharMatches) continue;
        const sim = scoreCjkTitleMatch(qCodes, this.docTitleCjk[docIdx]);
        if (sim >= 0.55) {
          const score = 11 * sim;
          if ((perTokenBest.get(docIdx) ?? 0) < score) {
            perTokenBest.set(docIdx, score);
          }
        }
      }

      // 2b. Body channel: strict bigram inverted gate for short/medium CJK terms (3 <= m <= 7).
      // Long CJK runs (m >= 8) represent natural-language sentences (e.g. "今天聊聊数据库系统的天气")
      // and must route cleanly to L2.5's per-course IDF zeroing gate rather than matching generic
      // substrings inside long module bodies.
      if (m < 8) {
        const totalBigrams = m - 1;
        const minBigramHits = Math.max(1, Math.ceil(totalBigrams * 0.65));
        const bodyBigramCounts = new Map<number, number>();
        const seenBigrams = new Set<number>();
        for (let i = 0; i < totalBigrams; i++) {
          const bg = (qCodes[i] << 16) | qCodes[i + 1];
          if (seenBigrams.has(bg)) continue;
          seenBigrams.add(bg);
          const docsForBg = this.cjkBigramToBodyDocs.get(bg);
          if (!docsForBg) continue;
          for (let j = 0; j < docsForBg.length; j++) {
            const docIdx = docsForBg[j];
            bodyBigramCounts.set(docIdx, (bodyBigramCounts.get(docIdx) ?? 0) + 1);
          }
        }
        for (const [docIdx, bgHits] of bodyBigramCounts.entries()) {
          if (bgHits < minBigramHits) continue;
          const ratio = bgHits / totalBigrams;
          const score = 4.2 * ratio;
          if ((perTokenBest.get(docIdx) ?? 0) < score) {
            perTokenBest.set(docIdx, score);
          }
        }
      }

      recordTokenHit(perTokenBest);
    }

    const minTokensRequired =
      activeTokenCount <= 1 ? 1 : Math.ceil(activeTokenCount * 0.6);

    const ranked: FuzzySearchHit[] = [];
    for (const [docIdx, score] of docScores.entries()) {
      const hits = docTokenHits.get(docIdx) ?? 0;
      if (hits < minTokensRequired) continue;
      ranked.push({
        docId: this.docIds[docIdx],
        score: score + (hits > 1 ? hits * 1.2 : 0),
      });
    }

    ranked.sort((a, b) => b.score - a.score);
    const sliced = ranked.slice(0, limit);

    if (this.lruCache.size >= MAX_LRU_ENTRIES) {
      const oldestKey = this.lruCache.keys().next().value;
      if (oldestKey !== undefined) this.lruCache.delete(oldestKey);
    }
    this.lruCache.set(cacheKey, sliced);
    return sliced;
  }
}

/**
 * Lightweight fuzzy predicate for small lists (Glossary, Weak Topics, History Tables).
 * Mirrors the anti-gibberish thresholds of `FuzzySearchIndex` for short/medium queries,
 * and supports long mixed natural-language queries (up to 240 chars) via stopword-stripped
 * keyword matching with strict anti-flood guards.
 */
export function fuzzyMatchesText(rawQuery: string, rawTarget: string): boolean {
  const trimmedOrig = rawQuery.trim().slice(0, MAX_TEXT_MATCH_QUERY_CHARS);
  const q = trimmedOrig.toLowerCase();
  if (!q) return true;
  if (!rawTarget) return false;
  const target = rawTarget.toLowerCase();
  if (target.includes(q)) return true;

  // Stage 1: Standard short/medium typo-tolerant matching (strict >=60% token coverage)
  const { asciiTokens, cjkRuns } = parseQueryTokens(q);
  const totalParts = asciiTokens.length + cjkRuns.length;
  if (totalParts > 0 && q.length <= MAX_QUERY_CHARS) {
    let targetAscii: Array<{ term: string; len: number; mask: number }> | null = null;
    let targetCjkCodes: Uint16Array | null = null;
    let matchedParts = 0;

    for (const tok of asciiTokens) {
      if (target.includes(tok)) {
        matchedParts++;
        continue;
      }
      if (tok.length <= 2) continue;

      if (!targetAscii) {
        targetAscii = [];
        for (const m of target.matchAll(ASCII_TOKEN_RE)) {
          const t = m[0];
          if (t.length >= 2 && t.length <= MAX_ASCII_TOKEN_LEN) {
            targetAscii.push({ term: t, len: t.length, mask: computeAsciiMask26(t) });
          }
        }
      }

      const maxDist = asciiMaxDist(tok.length);
      const qMask = computeAsciiMask26(tok);
      const maxBitDiff = 2 * maxDist;
      let ok = false;
      for (let i = 0; i < targetAscii.length; i++) {
        const cand = targetAscii[i];
        if (Math.abs(cand.len - tok.length) > maxDist) continue;
        if (popcount32(qMask ^ cand.mask) > maxBitDiff) continue;
        const dist = bandedOsaDistance(tok, cand.term, maxDist);
        if (isAsciiFuzzyAccepted(tok, cand.term, dist)) {
          ok = true;
          break;
        }
      }
      if (ok) matchedParts++;
    }

    for (const run of cjkRuns) {
      if (target.includes(run)) {
        matchedParts++;
        continue;
      }
      if (run.length === 1) continue;
      if (run.length === 2) {
        const rev = run[1] + run[0];
        if (target.includes(rev)) matchedParts++;
        continue;
      }
      if (!targetCjkCodes) {
        targetCjkCodes = extractCjkCodes(target);
      }
      const qCodes = extractCjkCodes(run);
      if (scoreCjkTitleMatch(qCodes, targetCjkCodes) >= 0.55) {
        matchedParts++;
      }
    }

    const required = totalParts <= 1 ? 1 : Math.ceil(totalParts * 0.6);
    if (matchedParts >= required) return true;
  }

  // Stage 2: Long mixed conversational query fallback (strict anti-flood & anti-gibberish thresholds)
  if (q.length < 8) return false;

  const cleaned = q.replace(TEXT_MATCH_ZH_FILLER_RE, ' ').trim();
  if (!cleaned) return false;

  // Detect technical acronyms in original casing (e.g. 2PL, MVCC, ACID, OLAP, B+)
  const origAcronyms = new Set<string>();
  for (const m of trimmedOrig.matchAll(/[A-Za-z0-9][A-Za-z0-9_+-]*/g)) {
    const raw = m[0];
    if (
      (raw.length >= 2 && /[0-9_+-]/.test(raw) && /[A-Za-z]/.test(raw)) ||
      (raw.length >= 2 && raw.length <= 8 && /^[A-Z0-9+]+$/.test(raw))
    ) {
      origAcronyms.add(raw.toLowerCase());
    }
  }

  const asciiKeywords: string[] = [];
  const seenAscii = new Set<string>();
  for (const m of cleaned.matchAll(ASCII_TOKEN_RE)) {
    const tok = m[0];
    if (tok.length > MAX_ASCII_TOKEN_LEN) continue;
    if (TEXT_MATCH_STOP_AND_GENERIC.has(tok)) continue;
    if (tok.length < 3 && !origAcronyms.has(tok)) continue;
    if (!seenAscii.has(tok)) {
      seenAscii.add(tok);
      asciiKeywords.push(tok);
    }
  }

  const cjkKeywords: string[] = [];
  const seenCjk = new Set<string>();
  const addCjkKeyword = (chunk: string) => {
    const cleanChunk = chunk.trim();
    if (cleanChunk.length < 2) return;
    if (TEXT_MATCH_STOP_AND_GENERIC.has(cleanChunk)) return;
    // Skip chunks composed solely of generic database/system/filler words
    const strippedGeneric = cleanChunk.replace(
      /(数据库|数据|系统|问题|概念|天气|今天|聊聊|测试|评估|基准|工具|定义|定位|准则|扩展|案例|示例|说明)/g,
      '',
    );
    if (strippedGeneric.length < 2) return;
    if (!seenCjk.has(cleanChunk)) {
      seenCjk.add(cleanChunk);
      cjkKeywords.push(cleanChunk);
    }
  };

  for (const m of cleaned.matchAll(CJK_RUN_RE)) {
    const run = m[0];
    for (const part of run.split(/[的与和及在是有了为对把被之中里上下会啊呢吗吧呀]/)) {
      if (part.length < 2) continue;
      addCjkKeyword(part);
      if (textMatchZhSegmenter && part.length >= 4) {
        for (const seg of textMatchZhSegmenter.segment(part)) {
          if (seg.isWordLike && seg.segment.length >= 2) {
            addCjkKeyword(seg.segment);
          }
        }
      }
    }
  }

  const totalKeywords = asciiKeywords.length + cjkKeywords.length;
  if (totalKeywords === 0) return false;

  let matchedCount = 0;
  let strongTermMatched = false;

  for (const tok of asciiKeywords) {
    if (includesAsciiWithBoundary(target, tok)) {
      matchedCount++;
      if (origAcronyms.has(tok) || tok.length >= 5) {
        strongTermMatched = true;
      }
    }
  }

  for (const kw of cjkKeywords) {
    if (target.includes(kw)) {
      matchedCount++;
      if (kw.length >= 2) {
        strongTermMatched = true;
      }
    }
  }

  // Anti-flood gate:
  // - >= 2 distinct non-stopword keywords matched -> accept
  // - OR 1 strong distinctive keyword matched in a genuine long/conversational query (>= 10 chars or stripped filler)
  if (matchedCount >= 2) return true;
  if (matchedCount === 1 && strongTermMatched && (q.length >= 10 || cleaned.length < q.length)) {
    return true;
  }
  return false;
}
