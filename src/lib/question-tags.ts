import { normalizeStudyColor, type StudyColor } from './annotation-colors';

export type { StudyColor };
export { normalizeStudyColor };

/** Hard limit of custom 5-color tags attached to a single question. */
export const MAX_TAGS_PER_QUESTION = 5;

/**
 * Maximum weighted length of a question tag label:
 * - CJK / fullwidth glyphs = 2.5 (max 10 pure Chinese characters)
 * - ASCII / other glyphs   = 1.0 (max 25 pure English characters)
 */
export const MAX_TAG_WEIGHTED_LEN = 25;

/** Maximum number of popular course tags rendered in the quick picker popover. */
export const TOP_QUESTION_TAGS_LIMIT = 10;

export const CJK_CHAR_WEIGHT = 2.5;
export const DEFAULT_CHAR_WEIGHT = 1.0;

export interface QuestionTagLike {
  id: string;
  label: string;
  normalizedLabel?: string;
  color: StudyColor;
  usageCount: number;
  updatedAt?: string | number;
}

export type QuestionTagValidationError = 'empty' | 'too_long';

export interface TagLabelValidationResult {
  valid: boolean;
  cleaned: string;
  normalized: string;
  weightedLength: number;
  maxWeightedLength: number;
  reason?: QuestionTagValidationError;
}

export type TagMatchStage =
  | 'all'
  | 'exact'
  | 'prefix'
  | 'substring'
  | 'subsequence'
  | 'fuzzy';

export interface MatchedQuestionTag<T extends QuestionTagLike = QuestionTagLike> {
  tag: T;
  score: number;
  stage: TagMatchStage;
  distance?: number;
}

function isWideTagCodePoint(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Extension A
    (cp >= 0x3000 && cp <= 0x303f) || // CJK Symbols and Punctuation
    (cp >= 0xff00 && cp <= 0xffef) || // Halfwidth and Fullwidth Forms (spec: 2.5)
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0x20000 && cp <= 0x2fa1f) // CJK Extensions B–F & Compatibility Supplement
  );
}

/**
 * Strips ASCII control characters, collapses consecutive whitespace, and trims.
 */
export function sanitizeTagLabel(text: string): string {
  if (typeof text !== 'string' || !text) return '';
  return text
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonical case-insensitive key used for deduplication and matching.
 */
export function normalizeTagLabel(text: string): string {
  return sanitizeTagLabel(text).toLowerCase();
}

/**
 * Measures Unicode weighted length in exact 0.5 increments (zero IEEE-754 drift):
 * - CJK / fullwidth code points = 2.5
 * - All other code points       = 1.0
 */
export function measureTagWeightedLength(text: string): number {
  if (typeof text !== 'string' || !text) return 0;
  let halfUnits = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    halfUnits += isWideTagCodePoint(cp) ? 5 : 2;
  }
  return halfUnits / 2;
}

/**
 * Validates a candidate tag label against empty-string and weighted-length (`<= 25.0`) rules.
 */
export function validateTagLabel(text: string): TagLabelValidationResult {
  const cleaned = sanitizeTagLabel(text);
  const normalized = cleaned.toLowerCase();
  if (!cleaned) {
    return {
      valid: false,
      cleaned,
      normalized,
      weightedLength: 0,
      maxWeightedLength: MAX_TAG_WEIGHTED_LEN,
      reason: 'empty',
    };
  }
  const weightedLength = measureTagWeightedLength(cleaned);
  if (weightedLength > MAX_TAG_WEIGHTED_LEN) {
    return {
      valid: false,
      cleaned,
      normalized,
      weightedLength,
      maxWeightedLength: MAX_TAG_WEIGHTED_LEN,
      reason: 'too_long',
    };
  }
  return {
    valid: true,
    cleaned,
    normalized,
    weightedLength,
    maxWeightedLength: MAX_TAG_WEIGHTED_LEN,
  };
}

function toTimestampMs(value: string | number | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function safeUsageCount(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * Returns at most `limit` (default 10) tags sorted by `usageCount DESC`, `updatedAt DESC`,
 * then `label.length ASC` for deterministic ordering.
 */
export function getTopUsedQuestionTags<T extends QuestionTagLike>(
  tags: readonly T[],
  limit: number = TOP_QUESTION_TAGS_LIMIT,
): T[] {
  const capped = Math.max(0, Math.floor(Number.isFinite(limit) ? limit : TOP_QUESTION_TAGS_LIMIT));
  if (capped === 0 || tags.length === 0) return [];
  return [...tags]
    .sort((a, b) => {
      const usageDiff = safeUsageCount(b.usageCount) - safeUsageCount(a.usageCount);
      if (usageDiff !== 0) return usageDiff;
      const timeDiff = toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt);
      if (timeDiff !== 0) return timeDiff;
      const lenDiff = a.label.length - b.label.length;
      if (lenDiff !== 0) return lenDiff;
      return a.label.localeCompare(b.label);
    })
    .slice(0, capped);
}

/**
 * Checks whether all code points of `query` appear in `target` in order.
 */
export function isOrderedSubsequence(query: string, target: string): boolean {
  const qChars = Array.from(query);
  const tChars = Array.from(target);
  if (qChars.length === 0) return true;
  if (qChars.length > tChars.length) return false;
  let qi = 0;
  for (let ti = 0; ti < tChars.length && qi < qChars.length; ti++) {
    if (tChars[ti] === qChars[qi]) {
      qi++;
    }
  }
  return qi === qChars.length;
}

/**
 * Computes optimal string alignment (Damerau-Levenshtein with adjacent transposition)
 * over Unicode code-point arrays, short-circuiting early when the distance exceeds `maxDist`.
 */
function damerauLevenshteinChars(
  a: readonly string[],
  b: readonly string[],
  maxDist: number,
): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  let prevPrev: number[] | null = null;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = ai === b[j - 1] ? 0 : 1;
      let val = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost, // substitution
      );
      if (
        prevPrev !== null &&
        i > 1 &&
        j > 1 &&
        ai === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        const trans = prevPrev[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) {
      return maxDist + 1;
    }
    prevPrev = prev;
    prev = curr;
    curr = new Array<number>(n + 1);
  }
  return prev[n];
}

/**
 * Exact Damerau-Levenshtein (OSA) edit distance over Unicode code points.
 */
export function damerauLevenshteinDistance(a: string, b: string): number {
  const aChars = Array.from(a);
  const bChars = Array.from(b);
  return damerauLevenshteinChars(aChars, bChars, Math.max(aChars.length, bChars.length));
}

function findBestWindowFuzzyDistance(
  qChars: readonly string[],
  tChars: readonly string[],
  maxDist: number,
): number {
  // Only slide windows for queries of length >= 3 against strictly longer targets
  // so 1–2 char queries cannot trigger false-positive matches inside unrelated long tags.
  if (qChars.length < 3 || tChars.length <= qChars.length) {
    return maxDist + 1;
  }
  let best = maxDist + 1;
  const minWin = Math.max(3, qChars.length - maxDist);
  const maxWin = Math.min(tChars.length, qChars.length + maxDist);
  for (let winLen = minWin; winLen <= maxWin; winLen++) {
    const limitStart = tChars.length - winLen;
    for (let start = 0; start <= limitStart; start++) {
      const slice = tChars.slice(start, start + winLen);
      const dist = damerauLevenshteinChars(qChars, slice, best - 1);
      if (dist < best) {
        best = dist;
        if (best <= 1) return best;
      }
    }
  }
  return best;
}

/**
 * Optimal 4-stage typo-tolerant matcher for registered question tags (`usageCount > 0` only):
 * - Empty query -> returns all registered tags (`usageCount > 0`) sorted by `usageCount DESC`.
 * - Stage 1: Exact match         (score = 100)
 * - Stage 2: Prefix match        (score = 88)
 * - Stage 3: Substring match     (score = 74)
 * - Stage 4a: Ordered subsequence (score = 58)
 * - Stage 4b: Damerau-Levenshtein typo tolerance (`maxDist = len <= 4 ? 1 : 2`,
 *             full-string `45 - dist * 10`, sliding-window partial `42 - dist * 10`)
 *
 * Tie-breaker: `score DESC`, `usageCount DESC`, `label.length ASC`, `updatedAt DESC`.
 */
export function matchRegisteredQuestionTags<T extends QuestionTagLike>(
  query: string,
  tags: readonly T[],
): MatchedQuestionTag<T>[] {
  const registered = tags.filter((tag) => safeUsageCount(tag.usageCount) > 0);
  if (registered.length === 0) return [];

  const q = normalizeTagLabel(query);
  if (!q) {
    return registered
      .slice()
      .sort((a, b) => {
        const usageDiff = safeUsageCount(b.usageCount) - safeUsageCount(a.usageCount);
        if (usageDiff !== 0) return usageDiff;
        const lenDiff = a.label.length - b.label.length;
        if (lenDiff !== 0) return lenDiff;
        const timeDiff = toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt);
        if (timeDiff !== 0) return timeDiff;
        return a.label.localeCompare(b.label);
      })
      .map((tag) => ({
        tag,
        score: 100,
        stage: 'all' as const,
      }));
  }

  const qChars = Array.from(q);
  const maxDist = qChars.length <= 4 ? 1 : 2;
  const matches: MatchedQuestionTag<T>[] = [];

  for (const tag of registered) {
    const target = normalizeTagLabel(tag.normalizedLabel ?? tag.label);
    if (!target) continue;

    if (target === q) {
      matches.push({ tag, score: 100, stage: 'exact', distance: 0 });
      continue;
    }

    if (target.startsWith(q)) {
      matches.push({ tag, score: 88, stage: 'prefix' });
      continue;
    }

    if (target.includes(q)) {
      matches.push({ tag, score: 74, stage: 'substring' });
      continue;
    }

    if (isOrderedSubsequence(q, target)) {
      matches.push({ tag, score: 58, stage: 'subsequence' });
      continue;
    }

    // Require at least 2 code points before applying edit-distance fuzziness
    // so a single unmatched letter never fuzz-matches arbitrary 1-char tags.
    if (qChars.length >= 2) {
      const tChars = Array.from(target);
      const fullDist = damerauLevenshteinChars(qChars, tChars, maxDist);
      if (fullDist <= maxDist) {
        matches.push({
          tag,
          score: 45 - fullDist * 10,
          stage: 'fuzzy',
          distance: fullDist,
        });
        continue;
      }

      const winDist = findBestWindowFuzzyDistance(qChars, tChars, maxDist);
      if (winDist <= maxDist) {
        matches.push({
          tag,
          score: 42 - winDist * 10,
          stage: 'fuzzy',
          distance: winDist,
        });
      }
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const usageDiff = safeUsageCount(b.tag.usageCount) - safeUsageCount(a.tag.usageCount);
    if (usageDiff !== 0) return usageDiff;
    const lenDiff = a.tag.label.length - b.tag.label.length;
    if (lenDiff !== 0) return lenDiff;
    const timeDiff = toTimestampMs(b.tag.updatedAt) - toTimestampMs(a.tag.updatedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.tag.label.localeCompare(b.tag.label);
  });

  return matches;
}
