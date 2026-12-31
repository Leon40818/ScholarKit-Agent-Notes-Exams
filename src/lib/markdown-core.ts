import katex from 'katex';

/**
 * Shared Safe KaTeX & GFM Table Primitives (`specs/04` §4.2 · EGM R1-P0-5 / P1-4).
 *
 * Security & Performance Guarantees:
 * - KaTeX macro-bomb DoS protection (`trust: false`, `maxSize: 10`, `maxExpand: 200`, fresh `macros: {}`).
 * - Per-card math block budget cap (`<= 80`) preventing pathological thousand-formula render stalls.
 * - Module-level O(1) LRU render cache (capacity 256, key `${displayMode}:${tex}`) for 60fps live preview typing.
 * - Linear O(n) non-backtracking GFM table row splitter & separator validator (cloze-pipe & math/code aware).
 */

export const KATEX_LRU_CACHE_CAP = 256;
export const MAX_MATH_BLOCKS_PER_CARD = 80;
export const KATEX_MAX_SIZE = 10;
export const KATEX_MAX_EXPAND = 200;

export interface MathRenderBudget {
  count: number;
  maxBlocks?: number;
}

export function createMathRenderBudget(maxBlocks: number = MAX_MATH_BLOCKS_PER_CARD): MathRenderBudget {
  return { count: 0, maxBlocks };
}

/**
 * Escapes all 5 HTML special characters (`&`, `<`, `>`, `"`, `'`).
 */
export function escapeHtml(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reverses `escapeHtml` on pre-escaped slices (e.g. before feeding raw TeX to KaTeX
 * or extracting plain text answers from pre-escaped source tokens).
 */
export function unescapeHtmlEntities(escaped: string): string {
  if (!escaped || !escaped.includes('&')) return escaped;
  return escaped
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

const katexLruCache = new Map<string, string>();

export function clearKatexRenderCache(): void {
  katexLruCache.clear();
}

export function getKatexRenderCacheSize(): number {
  return katexLruCache.size;
}

function getCachedKatex(key: string): string | undefined {
  const hit = katexLruCache.get(key);
  if (hit === undefined) return undefined;
  // Refresh LRU recency order in O(1)
  katexLruCache.delete(key);
  katexLruCache.set(key, hit);
  return hit;
}

function setCachedKatex(key: string, html: string): void {
  if (katexLruCache.has(key)) {
    katexLruCache.delete(key);
  } else if (katexLruCache.size >= KATEX_LRU_CACHE_CAP) {
    const oldestKey = katexLruCache.keys().next().value;
    if (oldestKey !== undefined) {
      katexLruCache.delete(oldestKey);
    }
  }
  katexLruCache.set(key, html);
}

/**
 * Safely renders a LaTeX expression via KaTeX with strict macro/size limits,
 * module-level LRU caching, and optional per-card math block budget capping.
 */
export function renderSafeKatex(
  tex: string,
  displayMode: boolean,
  budget?: MathRenderBudget,
): string {
  const cleanTex = typeof tex === 'string' ? tex.trim() : '';
  if (!cleanTex) return '';

  const maxAllowed = budget?.maxBlocks ?? MAX_MATH_BLOCKS_PER_CARD;
  if (budget && budget.count >= maxAllowed) {
    const fallbackRaw = displayMode ? `$$${cleanTex}$$` : `$${cleanTex}$`;
    return `<code class="sk-math-cap-fallback">${escapeHtml(fallbackRaw)}</code>`;
  }
  if (budget) {
    budget.count += 1;
  }

  const cacheKey = `${displayMode}:${cleanTex}`;
  const cached = getCachedKatex(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  let rendered: string;
  try {
    // Always pass a fresh empty `macros: {}` object so `\gdef` / `\def` never leak across expressions
    rendered = katex.renderToString(cleanTex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      maxSize: KATEX_MAX_SIZE,
      maxExpand: KATEX_MAX_EXPAND,
      macros: {},
    });
  } catch {
    rendered = `<code class="sk-math-error-fallback">${escapeHtml(cleanTex)}</code>`;
  }

  setCachedKatex(cacheKey, rendered);
  return rendered;
}

/**
 * Strict safe external link validator allowing only `https:`, `http:`, and `mailto:`.
 */
export function validateSafeMarkdownUrl(
  rawUrl: string,
): { safe: boolean; href: string; isMailto: boolean } {
  if (typeof rawUrl !== 'string') {
    return { safe: false, href: '', isMailto: false };
  }
  const cleaned = unescapeHtmlEntities(rawUrl)
    .replace(/[\u0000-\u0020\u007F-\u009F]+/g, '')
    .trim();
  if (!cleaned) {
    return { safe: false, href: '', isMailto: false };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { safe: true, href: parsed.href, isMailto: false };
    }
    if (parsed.protocol === 'mailto:') {
      return { safe: true, href: parsed.href, isMailto: true };
    }
    return { safe: false, href: '', isMailto: false };
  } catch {
    return { safe: false, href: '', isMailto: false };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Linear O(n) Non-Backtracking GFM Table Helpers
// ─────────────────────────────────────────────────────────────────────────────

export type TableCellAlign = 'left' | 'center' | 'right' | null;

/**
 * Splits a GFM table row into trimmed cells in linear O(n) time without regex backtracking.
 * Respects:
 * - Escaped pipes `\|`
 * - Inline backtick spans `` `...` ``
 * - Inline math `$...$`
 * - Colored cloze tokens `{{@red|text::hint}}` (pipes inside `{{...}}` NEVER split table columns!)
 */
export function splitGfmTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  let inMath = false;
  let clozeDepth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = i + 1 < trimmed.length ? trimmed[i + 1] : '';

    if (ch === '\\' && (next === '|' || next === '`' || next === '$' || next === '{' || next === '}')) {
      if (next === '|') {
        current += '|';
      } else {
        current += ch + next;
      }
      i += 1;
      continue;
    }

    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }

    if (!inCode) {
      if (ch === '$' && next !== '$') {
        inMath = !inMath;
        current += ch;
        continue;
      }
      if (!inMath && ch === '{' && next === '{') {
        clozeDepth += 1;
        current += '{{';
        i += 1;
        continue;
      }
      if (!inMath && clozeDepth > 0 && ch === '}' && next === '}') {
        clozeDepth -= 1;
        current += '}}';
        i += 1;
        continue;
      }
    }

    if (!inCode && !inMath && clozeDepth === 0 && ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function isValidSeparatorCell(cell: string): boolean {
  const c = cell.trim();
  if (c.length < 2) return false;
  let start = 0;
  let end = c.length;
  if (c[0] === ':') start += 1;
  if (end > start && c[end - 1] === ':') end -= 1;
  const dashLen = end - start;
  if (dashLen < 2) return false;
  for (let i = start; i < end; i++) {
    if (c.charCodeAt(i) !== 45 /* - */) return false;
  }
  return true;
}

/**
 * Linear O(n) GFM table separator validator (zero backtracking regexes).
 * Accepts standard separator lines such as `| --- | :---: | ---: |` or `--- | ---`.
 */
export function isGfmTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitGfmTableRow(trimmed);
  if (cells.length === 0) return false;
  // Single-column tables must have outer pipes (`| --- |`)
  if (cells.length === 1 && !(trimmed.startsWith('|') && trimmed.endsWith('|'))) {
    return false;
  }
  for (const cell of cells) {
    if (!isValidSeparatorCell(cell)) return false;
  }
  return true;
}

export function parseGfmTableAlignments(separatorLine: string): TableCellAlign[] {
  const cells = splitGfmTableRow(separatorLine);
  return cells.map((raw): TableCellAlign => {
    const c = raw.trim();
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

export function buildGfmTableHtml(params: {
  headers: readonly string[];
  alignments: readonly TableCellAlign[];
  rows: readonly (readonly string[])[];
  renderCellInline: (cellSource: string) => string;
}): string {
  const { headers, alignments, rows, renderCellInline } = params;
  const colCount = Math.max(headers.length, 1);

  const thHtml = headers
    .slice(0, colCount)
    .map((cell, colIdx) => {
      const align = alignments[colIdx] ?? null;
      const alignAttr = align ? ` align="${align}"` : '';
      return `<th scope="col"${alignAttr}>${renderCellInline(cell)}</th>`;
    })
    .join('');

  const bodyRowsHtml = rows
    .map((row) => {
      const tds: string[] = [];
      for (let colIdx = 0; colIdx < colCount; colIdx++) {
        const cell = row[colIdx] ?? '';
        const align = alignments[colIdx] ?? null;
        const alignAttr = align ? ` align="${align}"` : '';
        tds.push(`<td${alignAttr}>${renderCellInline(cell)}</td>`);
      }
      return `<tr>${tds.join('')}</tr>`;
    })
    .join('');

  return `<div class="sk-table-wrap"><table><thead><tr>${thHtml}</tr></thead><tbody>${bodyRowsHtml}</tbody></table></div>`;
}
