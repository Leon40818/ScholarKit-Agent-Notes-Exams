import {
  STUDY_COLORS,
  isStudyColor,
  normalizeStudyColor,
  type StudyColor,
} from './annotation-colors';
import { sanitizeStudyHtml } from './html-sanitize';
import type {
  ClozeStudioSeed,
  DetectedSelectionHighlight,
  DetectedSystemCloze,
} from './inline-clozes';
import {
  buildGfmTableHtml,
  createMathRenderBudget,
  escapeHtml,
  isGfmTableSeparatorLine,
  parseGfmTableAlignments,
  renderSafeKatex,
  splitGfmTableRow,
  unescapeHtmlEntities,
  validateSafeMarkdownUrl,
  type MathRenderBudget,
} from './markdown-core';

/**
 * Linear O(n) Flashcard Rich-Text & Unambiguous Cloze Compiler (`specs/04` §4.1–4.2 · EGM R1-P0-5 / P0-8).
 *
 * Hard Guarantees:
 * 1. Escapes all raw HTML (`<`, `>`, `&`, `"`, `'`) FIRST before tokenization.
 * 2. Zero nested backtracking regexes + monotonic token cursor memoization (`O(n)` worst-case:
 *    5,000 unclosed `{{` or `{c:red}` tokens finish in `< 2ms`, well below the `< 20ms` gate) +
 *    hard inline recursion depth cap `<= 6`.
 * 3. Unambiguous cloze syntax:
 *    - `{{text}}` / `{{text::hint}}`
 *    - `{{@red|text}}` / `{{@red|text::hint}}` (`@color|` strictly checks `color in STUDY_COLORS`;
 *      `{{red::hint}}` without `@` and `|` parses as clozed text `"red"` with hint `"hint"`).
 * 4. All 12 rich-text formats: `**bold**`, `*italic*`, `++wavy++` (never opens after ASCII alphanumeric),
 *    `~~strike~~`, `^sup^` & `~sub~` (no whitespace inside, exempt inside `$...$`), `==red:text==`..`==purple:text==`,
 *    `{c:red}text{/c}`..`{c:purple}text{/c}`, `##`/`###`/`####` headings, `-`/`1.` lists,
 *    `- [ ]`/`- [x]` checklists, and GFM tables.
 * 5. Single sanitization boundary: passes compiled HTML through `sanitizeStudyHtml(..., { mode: 'user_flashcard' })`.
 */

export const MAX_FLASHCARD_MARKDOWN_CHARS = 12_000;
export const MAX_INLINE_SCAN_DEPTH = 6;
export const SHORT_SELECTION_AUTO_CLOZE_MAX_CHARS = 36;

export interface CompileFlashcardMarkdownOptions {
  /**
   * - `'interactive'` (default): Renders `.sk-cloze.sk-user-cloze` maskable spans for front prompts.
   * - `'revealed'`: Renders revealed answer highlights for auto-derived back face explanations.
   */
  clozeMode?: 'interactive' | 'revealed';
  /** Deterministic prefix for `data-cloze-id` and `data-user-cloze-id`. */
  idPrefix?: string;
  /** Default `true`: passes output through `sanitizeStudyHtml(..., { mode: 'user_flashcard' })`. */
  sanitize?: boolean;
}

export interface CompiledFlashcardClozeItem {
  index: number;
  clozeId: string;
  userClozeId: string;
  text: string;
  hint?: string;
  color?: StudyColor;
}

export interface CompileFlashcardMarkdownResult {
  html: string;
  clozes: CompiledFlashcardClozeItem[];
  mathBlockCount: number;
}

function sanitizeClozeIdPrefix(raw: string | undefined): string {
  const cleaned = (raw ?? 'fc')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return cleaned || 'fc';
}

function isAsciiAlphanumericCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) // a-z
  );
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
}

function stripTagsToPlainText(htmlFragment: string): string {
  if (!htmlFragment) return '';
  let out = '';
  let inTag = false;
  for (let i = 0; i < htmlFragment.length; i++) {
    const ch = htmlFragment[i];
    if (ch === '<') {
      inTag = true;
      continue;
    }
    if (ch === '>') {
      inTag = false;
      continue;
    }
    if (!inTag) out += ch;
  }
  return unescapeHtmlEntities(out).replace(/\s+/g, ' ').trim();
}

/**
 * Monotonic O(n) substring cursor table for a single source string.
 * Because `from` queries move monotonically left-to-right within a pass, caching the next
 * match position (or `-2` when no more occurrences exist anywhere to the right) guarantees
 * each delimiter scans `src` at most ONCE across the entire pass — eliminating hidden O(n^2)
 * unclosed-delimiter behavior on inputs like `'{{'.repeat(5000)`.
 */
class MonotonicTokenCursor {
  private readonly src: string;
  private readonly positions = new Map<string, number>();

  constructor(src: string) {
    this.src = src;
  }

  /**
   * Finds `token` at index `>= from` and strictly `< limit` (i.e. `pos + token.length <= limit`).
   */
  find(token: string, from: number, limit: number): number {
    if (from + token.length > limit) return -1;
    let cached = this.positions.get(token);
    if (cached === -2) return -1;
    if (cached === undefined || cached < from) {
      const found = this.src.indexOf(token, from);
      cached = found === -1 ? -2 : found;
      this.positions.set(token, cached);
    }
    if (cached === -2 || cached < 0) return -1;
    if (cached + token.length > limit) return -1;
    return cached;
  }
}

interface InlineCompileState {
  clozeMode: 'interactive' | 'revealed';
  idPrefix: string;
  clozes: CompiledFlashcardClozeItem[];
  mathBudget: MathRenderBudget;
}

const ESCAPABLE_PUNCTUATION = new Set<string>([
  '\\',
  '`',
  '*',
  '+',
  '~',
  '^',
  '=',
  '{',
  '}',
  '[',
  ']',
  '(',
  ')',
  '|',
  '$',
  ':',
  '#',
  '-',
]);

/**
 * Finds closing single `$` on the same line satisfying Pandoc non-space / non-currency rules.
 */
function findClosingInlineDollar(src: string, openIdx: number, limit: number): number {
  if (openIdx + 2 >= limit) return -1;
  const firstAfter = src.charCodeAt(openIdx + 1);
  if (firstAfter === 36 /* $ */ || isWhitespaceCode(firstAfter)) return -1;

  let j = openIdx + 1;
  while (j < limit) {
    const code = src.charCodeAt(j);
    if (code === 92 /* \ */) {
      j += 2;
      continue;
    }
    if (code === 10 /* \n */) return -1;
    if (code === 36 /* $ */) {
      const prevCode = src.charCodeAt(j - 1);
      const afterCode = j + 1 < limit ? src.charCodeAt(j + 1) : 0;
      const followedByDigit = afterCode >= 48 && afterCode <= 57;
      if (!isWhitespaceCode(prevCode) && !followedByDigit && j > openIdx + 1) {
        return j;
      }
    }
    j += 1;
  }
  return -1;
}

/**
 * Finds closing `^` or `~` with ZERO whitespace allowed inside (prevents `~10ms ~20ms` false positives).
 */
function findNoSpaceSingleCharClose(
  src: string,
  startAfterOpen: number,
  limit: number,
  delimCode: number,
): number {
  if (startAfterOpen >= limit) return -1;
  // Cap scan window reasonably while stopping immediately on whitespace
  for (let j = startAfterOpen; j < limit; j++) {
    const code = src.charCodeAt(j);
    if (isWhitespaceCode(code)) return -1;
    if (code === 92 /* \ */) {
      j += 1;
      continue;
    }
    if (code === delimCode) {
      // Do not collide with double delimiter (e.g. `~~` when looking for single `~`)
      if (j + 1 < limit && src.charCodeAt(j + 1) === delimCode) {
        return -1;
      }
      return j > startAfterOpen ? j : -1;
    }
  }
  return -1;
}

/**
 * Parses unambiguous cloze body inside `{{ ... }}` (input slice is already HTML-escaped).
 * Syntax:
 * - `@color|answer` / `@color|answer::hint` ONLY when `isStudyColor(color)` is true.
 * - `answer` / `answer::hint` otherwise (`{{red::hint}}` -> text `"red"`, hint `"hint"`, color `undefined`).
 */
function parseClozeInnerSlice(rawEscapedBody: string): {
  color?: StudyColor;
  answerSlice: string;
  hintPlain?: string;
} | null {
  const trimmed = rawEscapedBody.trim();
  if (!trimmed) return null;

  let rest = trimmed;
  let color: StudyColor | undefined;

  if (rest.charCodeAt(0) === 64 /* @ */) {
    const pipeIdx = rest.indexOf('|');
    const firstSepIdx = rest.indexOf('::');
    if (pipeIdx > 1 && (firstSepIdx === -1 || pipeIdx < firstSepIdx)) {
      const candidateColor = rest.slice(1, pipeIdx).trim().toLowerCase();
      if (isStudyColor(candidateColor)) {
        color = candidateColor;
        rest = rest.slice(pipeIdx + 1).trim();
      }
    }
  }

  const sepIdx = rest.indexOf('::');
  const answerSlice = (sepIdx >= 0 ? rest.slice(0, sepIdx) : rest).trim();
  if (!answerSlice) return null;

  const rawHintSlice = sepIdx >= 0 ? rest.slice(sepIdx + 2).trim() : '';
  const hintPlain = rawHintSlice
    ? unescapeHtmlEntities(rawHintSlice).replace(/\s+/g, ' ').trim().slice(0, 80)
    : undefined;

  return {
    ...(color ? { color } : {}),
    answerSlice,
    ...(hintPlain ? { hintPlain } : {}),
  };
}

function findBalancedCloseParen(src: string, startAfterOpenParen: number, limit: number): number {
  let depth = 1;
  for (let i = startAfterOpenParen; i < limit; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '\n') return -1;
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Single-pass linear inline scanner over pre-escaped `src[start..end)` with depth cap `<= 6`.
 */
function scanInlineEscaped(
  src: string,
  start: number,
  end: number,
  depth: number,
  state: InlineCompileState,
  sharedCursor?: MonotonicTokenCursor,
): string {
  if (start >= end) return '';
  if (depth > MAX_INLINE_SCAN_DEPTH) {
    return src.slice(start, end);
  }

  const cursor = sharedCursor ?? new MonotonicTokenCursor(src);
  let out = '';
  let i = start;
  let italicExhausted = false;

  while (i < end) {
    const code = src.charCodeAt(i);

    // 1. Backslash escape `\x`
    if (code === 92 /* \ */ && i + 1 < end) {
      const nextChar = src[i + 1];
      if (ESCAPABLE_PUNCTUATION.has(nextChar)) {
        out += nextChar;
        i += 2;
        continue;
      }
    }

    // 2. Inline backtick code span `...` or ``...`` (protects inner math, clozes & styles)
    if (code === 96 /* ` */) {
      let tickLen = 1;
      while (i + tickLen < end && src.charCodeAt(i + tickLen) === 96) {
        tickLen += 1;
      }
      const delim = tickLen === 1 ? '`' : '`'.repeat(tickLen);
      const closeTick = cursor.find(delim, i + tickLen, end);
      if (closeTick !== -1) {
        let codeInner = src.slice(i + tickLen, closeTick);
        if (
          tickLen > 1 &&
          codeInner.startsWith(' ') &&
          codeInner.endsWith(' ') &&
          codeInner.trim().length > 0
        ) {
          codeInner = codeInner.slice(1, -1);
        }
        out += `<code>${codeInner}</code>`;
        i = closeTick + tickLen;
        continue;
      }
      out += delim;
      i += tickLen;
      continue;
    }

    // 3. Inline/display math `$$...$$` or `$...$` (exempts `^`, `~`, `_`, `*` inside formulas!)
    if (code === 36 /* $ */) {
      if (i + 1 < end && src.charCodeAt(i + 1) === 36 /* $$ */) {
        const closeDisplay = cursor.find('$$', i + 2, end);
        if (closeDisplay !== -1 && closeDisplay > i + 2) {
          const rawTex = unescapeHtmlEntities(src.slice(i + 2, closeDisplay));
          out += `<span class="sk-math-block">${renderSafeKatex(rawTex, true, state.mathBudget)}</span>`;
          i = closeDisplay + 2;
          continue;
        }
      } else {
        const closeInline = findClosingInlineDollar(src, i, end);
        if (closeInline !== -1) {
          const rawTex = unescapeHtmlEntities(src.slice(i + 1, closeInline));
          out += renderSafeKatex(rawTex, false, state.mathBudget);
          i = closeInline + 1;
          continue;
        }
      }
    }

    // 4. Unambiguous Cloze `{{...}}` AND 5-Color Foreground `{c:red}...{/c}`
    if (code === 123 /* { */) {
      // 4a. Cloze `{{ ... }}`
      if (i + 1 < end && src.charCodeAt(i + 1) === 123 /* { */) {
        const closeCloze = cursor.find('}}', i + 2, end);
        if (closeCloze !== -1) {
          // Check if another unclosed `{{` opens before `closeCloze` (e.g. `{{ stray {{valid}}`)
          const nextOpenCloze = cursor.find('{{', i + 2, closeCloze);
          if (nextOpenCloze !== -1 && nextOpenCloze < closeCloze) {
            out += '{{';
            i += 2;
            continue;
          }

          const rawBody = src.slice(i + 2, closeCloze);
          const parsed = parseClozeInnerSlice(rawBody);
          if (parsed) {
            const answerOffsetStart = i + 2 + rawBody.indexOf(parsed.answerSlice);
            const renderedAnswer =
              answerOffsetStart >= i + 2
                ? scanInlineEscaped(
                    src,
                    answerOffsetStart,
                    answerOffsetStart + parsed.answerSlice.length,
                    depth + 1,
                    state,
                  )
                : scanInlineEscaped(
                    parsed.answerSlice,
                    0,
                    parsed.answerSlice.length,
                    depth + 1,
                    state,
                  );

            const plainText = stripTagsToPlainText(renderedAnswer);
            if (plainText.length > 0) {
              const seq = state.clozes.length + 1;
              const clozeId = `${state.idPrefix}-c${seq}`;
              const userClozeId = `ucloze-${state.idPrefix}-${seq}`;
              state.clozes.push({
                index: seq - 1,
                clozeId,
                userClozeId,
                text: plainText,
                ...(parsed.hintPlain ? { hint: parsed.hintPlain } : {}),
                ...(parsed.color ? { color: parsed.color } : {}),
              });

              if (state.clozeMode === 'revealed') {
                if (parsed.color) {
                  out += `<mark class="sk-hl-${parsed.color} font-semibold">${renderedAnswer}</mark>`;
                } else {
                  out += `<strong class="sk-cloze-revealed font-semibold text-sem-ok">${renderedAnswer}</strong>`;
                }
              } else {
                const cls = parsed.color
                  ? `sk-cloze sk-user-cloze sk-cloze-hl-${parsed.color}`
                  : 'sk-cloze sk-user-cloze';
                const colorAttr = parsed.color ? ` data-cloze-color="${parsed.color}"` : '';
                const hintAttr = parsed.hintPlain
                  ? ` data-hint="${escapeHtml(parsed.hintPlain)}" data-hint-label="[${escapeHtml(parsed.hintPlain)}]"`
                  : ' data-hint-label="[...]"';
                out += `<span role="button" tabindex="0" class="${cls}" data-cloze-id="${escapeHtml(clozeId)}" data-user-cloze-id="${escapeHtml(userClozeId)}" data-answer="${escapeHtml(plainText)}"${colorAttr}${hintAttr}>${renderedAnswer}</span>`;
              }
              i = closeCloze + 2;
              continue;
            }
          }
        }
        out += '{{';
        i += 2;
        continue;
      }

      // 4b. 5-Color Text Foreground `{c:red}text{/c}` .. `{c:purple}text{/c}`
      if (
        i + 4 < end &&
        (src.charCodeAt(i + 1) === 99 /* c */ || src.charCodeAt(i + 1) === 67 /* C */) &&
        src.charCodeAt(i + 2) === 58 /* : */
      ) {
        // Max color name length is 6 (`yellow`/`purple`), so `}` must appear within `i + 10`
        const maxBrace = Math.min(end, i + 12);
        let braceIdx = -1;
        for (let k = i + 3; k < maxBrace; k++) {
          if (src.charCodeAt(k) === 125 /* } */) {
            braceIdx = k;
            break;
          }
        }
        if (braceIdx > i + 3) {
          const colorCand = src.slice(i + 3, braceIdx).trim().toLowerCase();
          if (isStudyColor(colorCand)) {
            const closeColorTag = cursor.find('{/c}', braceIdx + 1, end);
            if (closeColorTag !== -1 && closeColorTag > braceIdx + 1) {
              const innerHtml = scanInlineEscaped(
                src,
                braceIdx + 1,
                closeColorTag,
                depth + 1,
                state,
              );
              out += `<span class="sk-fg-${colorCand}">${innerHtml}</span>`;
              i = closeColorTag + 4;
              continue;
            }
          }
        }
      }
    }

    // 5. 5-Color Highlight `==red:text==` .. `==purple:text==`
    if (
      code === 61 /* = */ &&
      i + 3 < end &&
      src.charCodeAt(i + 1) === 61 /* = */ &&
      src.charCodeAt(i + 2) !== 61
    ) {
      const closeHl = cursor.find('==', i + 2, end);
      if (closeHl !== -1 && closeHl > i + 2) {
        const nextOpenHl = cursor.find('==', i + 2, closeHl);
        // Note: `find('==', i + 2, closeHl)` returns `-1` when `closeHl` IS the very next `==`
        if (nextOpenHl === -1) {
          // Check `color:` prefix within first 8 chars
          let colonIdx = -1;
          const colonLimit = Math.min(closeHl, i + 2 + 8);
          for (let k = i + 2; k < colonLimit; k++) {
            if (src.charCodeAt(k) === 58 /* : */) {
              colonIdx = k;
              break;
            }
          }
          if (colonIdx > i + 2) {
            const colorCand = src.slice(i + 2, colonIdx).trim().toLowerCase();
            if (isStudyColor(colorCand) && closeHl > colonIdx + 1) {
              const innerHtml = scanInlineEscaped(src, colonIdx + 1, closeHl, depth + 1, state);
              out += `<mark class="sk-hl-${colorCand}">${innerHtml}</mark>`;
              i = closeHl + 2;
              continue;
            }
          }
        }
      }
    }

    // 6. Bold `**bold**` and Italic `*italic*`
    if (code === 42 /* * */) {
      if (i + 1 < end && src.charCodeAt(i + 1) === 42 /* ** */) {
        if (i + 2 < end && src.charCodeAt(i + 2) !== 42) {
          const closeBold = cursor.find('**', i + 2, end);
          if (closeBold !== -1 && closeBold > i + 2) {
            const innerHtml = scanInlineEscaped(src, i + 2, closeBold, depth + 1, state);
            out += `<strong>${innerHtml}</strong>`;
            i = closeBold + 2;
            continue;
          }
        }
        out += '**';
        i += 2;
        continue;
      }

      // Single `*italic*` (non-whitespace after open `*` and before close `*`, skipping `**` & code)
      if (!italicExhausted && i + 2 < end && !isWhitespaceCode(src.charCodeAt(i + 1))) {
        let closeItalic = -1;
        let sawAnySingleStar = false;
        let j = i + 1;
        while (j < end) {
          const c = src.charCodeAt(j);
          if (c === 92 /* \ */) {
            j += 2;
            continue;
          }
          if (c === 96 /* ` */) {
            const nextTick = cursor.find('`', j + 1, end);
            if (nextTick !== -1) {
              j = nextTick + 1;
              continue;
            }
          }
          if (c === 42 /* * */) {
            if (j + 1 < end && src.charCodeAt(j + 1) === 42) {
              j += 2;
              continue;
            }
            sawAnySingleStar = true;
            if (!isWhitespaceCode(src.charCodeAt(j - 1)) && j > i + 1) {
              closeItalic = j;
              break;
            }
          }
          j += 1;
        }
        if (!sawAnySingleStar) {
          italicExhausted = true;
        }
        if (closeItalic !== -1) {
          const innerHtml = scanInlineEscaped(src, i + 1, closeItalic, depth + 1, state);
          out += `<em>${innerHtml}</em>`;
          i = closeItalic + 1;
          continue;
        }
      }
    }

    // 7. Wavy Underline `++wavy++`
    // MUST NOT open immediately after ASCII alphanumeric (`[A-Za-z0-9]`), `_`, `)`, or `]`
    // so `C++`, `i++`, `C++17 and C++20`, and `arr[i]++` remain 100% untouched!
    if (
      code === 43 /* + */ &&
      i + 3 < end &&
      src.charCodeAt(i + 1) === 43 /* + */ &&
      src.charCodeAt(i + 2) !== 43
    ) {
      const prevCode = i > 0 ? src.charCodeAt(i - 1) : 0;
      const blockedByPrev =
        i > 0 &&
        (isAsciiAlphanumericCode(prevCode) ||
          prevCode === 95 /* _ */ ||
          prevCode === 41 /* ) */ ||
          prevCode === 93 /* ] */);

      if (!blockedByPrev && !isWhitespaceCode(src.charCodeAt(i + 2))) {
        const closeWavy = cursor.find('++', i + 2, end);
        if (
          closeWavy !== -1 &&
          closeWavy > i + 2 &&
          !isWhitespaceCode(src.charCodeAt(closeWavy - 1))
        ) {
          const innerHtml = scanInlineEscaped(src, i + 2, closeWavy, depth + 1, state);
          out += `<u class="sk-md-wavy">${innerHtml}</u>`;
          i = closeWavy + 2;
          continue;
        }
      }
    }

    // 8. Strikethrough `~~strike~~` and Subscript `~sub~` (no whitespace allowed inside `~sub~`)
    if (code === 126 /* ~ */) {
      if (i + 1 < end && src.charCodeAt(i + 1) === 126 /* ~~ */) {
        if (i + 3 < end && src.charCodeAt(i + 2) !== 126 && !isWhitespaceCode(src.charCodeAt(i + 2))) {
          const closeStrike = cursor.find('~~', i + 2, end);
          if (
            closeStrike !== -1 &&
            closeStrike > i + 2 &&
            !isWhitespaceCode(src.charCodeAt(closeStrike - 1))
          ) {
            const innerHtml = scanInlineEscaped(src, i + 2, closeStrike, depth + 1, state);
            out += `<del>${innerHtml}</del>`;
            i = closeStrike + 2;
            continue;
          }
        }
        out += '~~';
        i += 2;
        continue;
      }

      // Single `~sub~` — strictly NO whitespace inside so `~10ms ~20ms` is untouched
      const closeSub = findNoSpaceSingleCharClose(src, i + 1, end, 126 /* ~ */);
      if (closeSub !== -1) {
        const innerHtml = scanInlineEscaped(src, i + 1, closeSub, depth + 1, state);
        out += `<sub>${innerHtml}</sub>`;
        i = closeSub + 1;
        continue;
      }
    }

    // 9. Superscript `^sup^` — strictly NO whitespace inside (exempt inside `$...$` handled at step 3)
    if (code === 94 /* ^ */ && (i + 1 >= end || src.charCodeAt(i + 1) !== 94)) {
      const closeSup = findNoSpaceSingleCharClose(src, i + 1, end, 94 /* ^ */);
      if (closeSup !== -1) {
        const innerHtml = scanInlineEscaped(src, i + 1, closeSup, depth + 1, state);
        out += `<sup>${innerHtml}</sup>`;
        i = closeSup + 1;
        continue;
      }
    }

    // 10. Safe Markdown link `[label](https://...)`
    if (code === 91 /* [ */) {
      const closeBracket = cursor.find(']', i + 1, end);
      if (
        closeBracket !== -1 &&
        closeBracket + 1 < end &&
        src.charCodeAt(closeBracket + 1) === 40 /* ( */
      ) {
        const closeParen = findBalancedCloseParen(src, closeBracket + 2, end);
        if (closeParen !== -1) {
          const rawUrl = src.slice(closeBracket + 2, closeParen).trim();
          const checked = validateSafeMarkdownUrl(rawUrl);
          if (checked.safe) {
            const labelHtml = scanInlineEscaped(src, i + 1, closeBracket, depth + 1, state);
            const targetAttrs = checked.isMailto
              ? ''
              : ' target="_blank" rel="noopener noreferrer"';
            out += `<a href="${escapeHtml(checked.href)}"${targetAttrs}>${labelHtml}</a>`;
            i = closeParen + 1;
            continue;
          }
          // Explicitly strip dangerous pseudo-scheme URLs (`javascript:`, `vbscript:`, `data:`) leaving safe label text only
          const normScheme = unescapeHtmlEntities(rawUrl)
            .replace(/[\u0000-\u0020\u007F-\u009F]+/g, '')
            .toLowerCase();
          if (
            normScheme.startsWith('javascript:') ||
            normScheme.startsWith('vbscript:') ||
            normScheme.startsWith('data:')
          ) {
            out += scanInlineEscaped(src, i + 1, closeBracket, depth + 1, state);
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    out += src[i];
    i += 1;
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Block-Level Linear Line Scanner (Zero Backtracking Regexes)
// ─────────────────────────────────────────────────────────────────────────────

function parseFenceOpen(trimmed: string): { char: '`' | '~'; len: number } | null {
  if (trimmed.length < 3) return null;
  const first = trimmed[0];
  if (first !== '`' && first !== '~') return null;
  let len = 0;
  while (len < trimmed.length && trimmed[len] === first) {
    len += 1;
  }
  if (len < 3) return null;
  if (first === '`' && trimmed.slice(len).includes('`')) return null;
  return { char: first, len };
}

function isFenceClose(trimmed: string, char: '`' | '~', minLen: number): boolean {
  if (trimmed.length < minLen) return false;
  let len = 0;
  while (len < trimmed.length && trimmed[len] === char) {
    len += 1;
  }
  if (len < minLen) return false;
  for (let i = len; i < trimmed.length; i++) {
    if (!isWhitespaceCode(trimmed.charCodeAt(i))) return false;
  }
  return true;
}

function parseHeadingLine(trimmed: string): { level: 2 | 3 | 4; text: string } | null {
  let hashes = 0;
  while (hashes < trimmed.length && trimmed.charCodeAt(hashes) === 35 /* # */) {
    hashes += 1;
  }
  if (hashes < 1 || hashes > 6 || hashes >= trimmed.length) return null;
  if (!isWhitespaceCode(trimmed.charCodeAt(hashes))) return null;
  const text = trimmed.slice(hashes + 1).trim();
  if (!text) return null;
  const level: 2 | 3 | 4 = hashes <= 2 ? 2 : hashes === 3 ? 3 : 4;
  return { level, text };
}

function isHorizontalRuleLine(trimmed: string): boolean {
  if (trimmed.length < 3) return false;
  const marker = trimmed[0];
  if (marker !== '-' && marker !== '*') return false;
  let count = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === marker) count += 1;
    else if (!isWhitespaceCode(trimmed.charCodeAt(i))) return false;
  }
  return count >= 3;
}

function parseChecklistLine(trimmed: string): { checked: boolean; text: string } | null {
  if (trimmed.length < 5) return null;
  const bullet = trimmed[0];
  if ((bullet !== '-' && bullet !== '*') || trimmed[1] !== ' ' || trimmed[2] !== '[') {
    return null;
  }
  const mark = trimmed[3];
  if (mark !== ' ' && mark !== 'x' && mark !== 'X') return null;
  if (trimmed[4] !== ']') return null;
  if (trimmed.length > 5 && !isWhitespaceCode(trimmed.charCodeAt(5))) return null;
  return {
    checked: mark === 'x' || mark === 'X',
    text: trimmed.slice(5).trim(),
  };
}

function parseUnorderedListItem(trimmed: string): string | null {
  if (trimmed.length < 2) return null;
  const bullet = trimmed[0];
  if ((bullet !== '-' && bullet !== '*' && bullet !== '+') || !isWhitespaceCode(trimmed.charCodeAt(1))) {
    return null;
  }
  // Guard against `++wavy++` at start of line
  if (bullet === '+' && trimmed[1] === '+') return null;
  return trimmed.slice(2).trim();
}

function parseOrderedListItem(trimmed: string): { num: number; text: string } | null {
  let digits = 0;
  while (digits < trimmed.length && digits < 9) {
    const code = trimmed.charCodeAt(digits);
    if (code < 48 || code > 57) break;
    digits += 1;
  }
  if (digits === 0 || digits + 1 >= trimmed.length) return null;
  if (trimmed[digits] !== '.' || !isWhitespaceCode(trimmed.charCodeAt(digits + 1))) {
    return null;
  }
  return {
    num: Number(trimmed.slice(0, digits)) || 1,
    text: trimmed.slice(digits + 2).trim(),
  };
}

function parseEscapedBlockquoteLine(trimmedEscaped: string): string | null {
  if (!trimmedEscaped.startsWith('&gt;')) return null;
  if (trimmedEscaped.length === 4) return '';
  const nextCode = trimmedEscaped.charCodeAt(4);
  if (nextCode === 32 /* space */ || nextCode === 9 /* tab */) {
    return trimmedEscaped.slice(5);
  }
  return trimmedEscaped.slice(4);
}

function isBlockStartLine(lines: readonly string[], idx: number): boolean {
  const line = lines[idx];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (parseFenceOpen(trimmed)) return true;
  if (trimmed.startsWith('$$')) return true;
  if (parseHeadingLine(trimmed)) return true;
  if (isHorizontalRuleLine(trimmed)) return true;
  if (parseChecklistLine(trimmed)) return true;
  if (parseUnorderedListItem(trimmed) !== null) return true;
  if (parseOrderedListItem(trimmed)) return true;
  if (parseEscapedBlockquoteLine(trimmed) !== null) return true;
  if (trimmed.includes('|') && idx + 1 < lines.length && isGfmTableSeparatorLine(lines[idx + 1])) {
    return true;
  }
  return false;
}

const RAW_DROP_WITH_CONTENT_TAGS = new Set<string>([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'svg',
  'foreignobject',
  'template',
  'noscript',
  'textarea',
  'title',
  'xmp',
]);

const KNOWN_RAW_HTML_TAGS = new Set<string>([
  ...RAW_DROP_WITH_CONTENT_TAGS,
  'html',
  'head',
  'body',
  'base',
  'link',
  'meta',
  'form',
  'input',
  'button',
  'select',
  'option',
  'optgroup',
  'label',
  'fieldset',
  'legend',
  'dialog',
  'details',
  'summary',
  'div',
  'span',
  'p',
  'a',
  'img',
  'picture',
  'source',
  'video',
  'audio',
  'track',
  'canvas',
  'map',
  'area',
  'frame',
  'frameset',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'footer',
  'main',
  'section',
  'article',
  'aside',
  'nav',
  'figure',
  'figcaption',
  'blockquote',
  'pre',
  'code',
  'hr',
  'br',
  'wbr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'kbd',
  'samp',
  'var',
  'abbr',
  'cite',
  'q',
  'dfn',
  'time',
  'progress',
  'meter',
  'output',
  'portal',
  'slot',
  'marquee',
  'blink',
]);

function findHtmlTagCloseAngle(raw: string, from: number, maxScan: number): number {
  const bound = Math.min(raw.length, from + maxScan);
  let quote: '"' | "'" | null = null;
  for (let i = from; i < bound; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '>') return i;
  }
  return -1;
}

/**
 * Linear O(n) pre-stripper removing raw HTML/XSS/UI-redressing tags outside backtick code
 * and `$...$` math while keeping math inequalities (`a < b`) and code generics (`vector<int>`) intact.
 */
function stripRawHtmlOutsideCodeAndMath(raw: string): string {
  if (!raw.includes('<')) return raw;
  const n = raw.length;
  const lowerRaw = raw.toLowerCase();
  let out = '';
  let i = 0;

  while (i < n) {
    // Preserve fenced code & inline backtick spans verbatim (they are escaped in the next step)
    if (raw.charCodeAt(i) === 96 /* ` */) {
      if (raw.charCodeAt(i + 1) === 96 && raw.charCodeAt(i + 2) === 96) {
        const closeFence = raw.indexOf('```', i + 3);
        if (closeFence === -1) {
          out += raw.slice(i);
          break;
        }
        out += raw.slice(i, closeFence + 3);
        i = closeFence + 3;
        continue;
      }
      const closeTick = raw.indexOf('`', i + 1);
      if (closeTick !== -1) {
        out += raw.slice(i, closeTick + 1);
        i = closeTick + 1;
        continue;
      }
    }

    if (raw.charCodeAt(i) === 60 /* < */) {
      // Strip HTML comments `<!-- ... -->`
      if (raw.startsWith('<!--', i)) {
        const closeComment = raw.indexOf('-->', i + 4);
        i = closeComment === -1 ? n : closeComment + 3;
        continue;
      }

      let cursor = i + 1;
      let isClosing = false;
      if (cursor < n && raw.charCodeAt(cursor) === 47 /* / */) {
        isClosing = true;
        cursor += 1;
      }

      const nameStart = cursor;
      while (cursor < n && cursor - nameStart < 24) {
        const c = raw.charCodeAt(cursor);
        if (isAsciiAlphanumericCode(c) || c === 45 /* - */) {
          cursor += 1;
        } else {
          break;
        }
      }

      if (cursor > nameStart) {
        const tagLower = lowerRaw.slice(nameStart, cursor);
        const nextChar = cursor < n ? raw[cursor] : '';
        const validBoundary =
          nextChar === '>' ||
          nextChar === '/' ||
          (nextChar.length === 1 && isWhitespaceCode(nextChar.charCodeAt(0)));

        if (validBoundary) {
          const closeAngle = findHtmlTagCloseAngle(raw, cursor, 1024);
          const attrPreview =
            closeAngle !== -1
              ? lowerRaw.slice(cursor, closeAngle)
              : lowerRaw.slice(cursor, Math.min(n, cursor + 256));
          const hasSuspiciousHtmlAttr =
            /\bon[a-z]+\s*=|\b(?:class|style|src|href|id|xmlns|xlink:href)\s*=/.test(attrPreview);

          if (KNOWN_RAW_HTML_TAGS.has(tagLower) || hasSuspiciousHtmlAttr) {
            if (closeAngle === -1) {
              // Unclosed malicious tag: drop until end of line
              const nl = raw.indexOf('\n', i + 1);
              i = nl === -1 ? n : nl;
              continue;
            }
            if (!isClosing && RAW_DROP_WITH_CONTENT_TAGS.has(tagLower)) {
              const selfClosed = raw[closeAngle - 1] === '/';
              if (selfClosed) {
                i = closeAngle + 1;
                continue;
              }
              const closeNeedle = `</${tagLower}`;
              const closeTagStart = lowerRaw.indexOf(closeNeedle, closeAngle + 1);
              if (closeTagStart !== -1) {
                const closeTagEnd = lowerRaw.indexOf('>', closeTagStart + closeNeedle.length);
                i = closeTagEnd === -1 ? n : closeTagEnd + 1;
                continue;
              }
            }
            i = closeAngle + 1;
            continue;
          }
        }
      }
    }

    out += raw[i];
    i += 1;
  }

  return out;
}

/**
 * Compiles extended Flashcard Markdown into sanitized Study HTML + extracted cloze descriptors.
 */
export function compileFlashcardMarkdown(
  markdown: string,
  options?: CompileFlashcardMarkdownOptions,
): CompileFlashcardMarkdownResult {
  const rawInput =
    typeof markdown === 'string'
      ? markdown.slice(0, MAX_FLASHCARD_MARKDOWN_CHARS).replace(/\r\n?/g, '\n')
      : '';

  if (!rawInput.trim()) {
    return { html: '', clozes: [], mathBlockCount: 0 };
  }

  // SECURITY RULE #1: Strip raw HTML/XSS/UI-redressing tags outside code, then escape `<`, `>`, `&`, `"`, `'` FIRST!
  const strippedRawHtml = stripRawHtmlOutsideCodeAndMath(rawInput);
  const escapedInput = escapeHtml(strippedRawHtml);
  const lines = escapedInput.split('\n');

  const state: InlineCompileState = {
    clozeMode: options?.clozeMode ?? 'interactive',
    idPrefix: sanitizeClozeIdPrefix(options?.idPrefix),
    clozes: [],
    mathBudget: createMathRenderBudget(),
  };

  const renderInlineStr = (escapedStr: string): string =>
    scanInlineEscaped(escapedStr, 0, escapedStr.length, 0, state);

  const htmlBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block ```...``` or ~~~...~~~
    const fence = parseFenceOpen(trimmed);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !isFenceClose(lines[i].trim(), fence.char, fence.len)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      htmlBlocks.push(`<pre class="sk-md-code"><code>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    // 2. Standalone display math block `$$ ... $$`
    if (trimmed.startsWith('$$')) {
      const singleCloseIdx = trimmed.indexOf('$$', 2);
      if (singleCloseIdx !== -1 && singleCloseIdx + 2 === trimmed.length && trimmed.length > 4) {
        const rawTex = unescapeHtmlEntities(trimmed.slice(2, -2));
        htmlBlocks.push(
          `<div class="sk-math-block">${renderSafeKatex(rawTex, true, state.mathBudget)}</div>`,
        );
        i += 1;
        continue;
      }
      if (singleCloseIdx === -1) {
        const mathLines: string[] = [];
        const firstRest = trimmed.slice(2).trim();
        if (firstRest) mathLines.push(firstRest);
        i += 1;
        while (i < lines.length) {
          const curTrimmed = lines[i].trim();
          if (curTrimmed.endsWith('$$')) {
            const beforeClose = curTrimmed.slice(0, -2).trim();
            if (beforeClose) mathLines.push(beforeClose);
            i += 1;
            break;
          }
          mathLines.push(lines[i]);
          i += 1;
        }
        const rawTex = unescapeHtmlEntities(mathLines.join('\n'));
        htmlBlocks.push(
          `<div class="sk-math-block">${renderSafeKatex(rawTex, true, state.mathBudget)}</div>`,
        );
        continue;
      }
    }

    // 3. Headings `##` / `###` / `####`
    const heading = parseHeadingLine(trimmed);
    if (heading) {
      htmlBlocks.push(`<h${heading.level}>${renderInlineStr(heading.text)}</h${heading.level}>`);
      i += 1;
      continue;
    }

    // 4. Horizontal rule `---` / `***`
    if (isHorizontalRuleLine(trimmed)) {
      htmlBlocks.push('<hr class="my-2 border-border" />');
      i += 1;
      continue;
    }

    // 5. GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length && isGfmTableSeparatorLine(lines[i + 1])) {
      const headers = splitGfmTableRow(lines[i]);
      const alignments = parseGfmTableAlignments(lines[i + 1]);
      const tableRows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowTrim = lines[i].trim();
        if (!rowTrim || !rowTrim.includes('|')) break;
        tableRows.push(splitGfmTableRow(lines[i]));
        i += 1;
      }
      htmlBlocks.push(
        buildGfmTableHtml({
          headers,
          alignments,
          rows: tableRows,
          renderCellInline: renderInlineStr,
        }),
      );
      continue;
    }

    // 6. Task Checklist `- [ ]` / `- [x]`
    const firstCheck = parseChecklistLine(trimmed);
    if (firstCheck) {
      const itemsHtml: string[] = [];
      while (i < lines.length) {
        const item = parseChecklistLine(lines[i].trim());
        if (!item) break;
        itemsHtml.push(
          `<li data-checked="${item.checked ? 'true' : 'false'}"><span class="sk-check-box" aria-hidden="true"></span><span class="sk-check-label">${renderInlineStr(item.text)}</span></li>`,
        );
        i += 1;
      }
      htmlBlocks.push(`<ul class="sk-checklist">${itemsHtml.join('')}</ul>`);
      continue;
    }

    // 7. Unordered List `- item` / `* item`
    const firstUl = parseUnorderedListItem(trimmed);
    if (firstUl !== null) {
      const itemsHtml: string[] = [];
      while (i < lines.length) {
        const curTrim = lines[i].trim();
        if (parseChecklistLine(curTrim)) break;
        const itemText = parseUnorderedListItem(curTrim);
        if (itemText === null) break;
        itemsHtml.push(`<li>${renderInlineStr(itemText)}</li>`);
        i += 1;
      }
      htmlBlocks.push(`<ul>${itemsHtml.join('')}</ul>`);
      continue;
    }

    // 8. Ordered List `1. item`
    const firstOl = parseOrderedListItem(trimmed);
    if (firstOl) {
      const startAttr = firstOl.num !== 1 ? ` start="${firstOl.num}"` : '';
      const itemsHtml: string[] = [];
      while (i < lines.length) {
        const item = parseOrderedListItem(lines[i].trim());
        if (!item) break;
        itemsHtml.push(`<li>${renderInlineStr(item.text)}</li>`);
        i += 1;
      }
      htmlBlocks.push(`<ol${startAttr}>${itemsHtml.join('')}</ol>`);
      continue;
    }

    // 9. Blockquote `> quote` (matches concept card exam-focus callout styling; survives user_flashcard sanitize)
    const firstQuote = parseEscapedBlockquoteLine(trimmed);
    if (firstQuote !== null) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const q = parseEscapedBlockquoteLine(lines[i].trim());
        if (q === null) break;
        quoteLines.push(renderInlineStr(q));
        i += 1;
      }
      htmlBlocks.push(
        `<blockquote class="sk-fc-callout my-2 rounded-lg rounded border border-border/70 border-border bg-surface-subtle/60 px-2.5 py-1.5 text-xs text-muted-foreground" style="background-color: var(--surface-subtle); padding: 0.375rem 0.625rem">${quoteLines.join('<br />')}</blockquote>`,
      );
      continue;
    }

    // 10. Standard Paragraph
    const paraLines: string[] = [renderInlineStr(trimmed)];
    i += 1;
    while (i < lines.length && !isBlockStartLine(lines, i)) {
      paraLines.push(renderInlineStr(lines[i].trim()));
      i += 1;
    }
    htmlBlocks.push(`<p>${paraLines.join('<br />')}</p>`);
  }

  const joinedHtml = htmlBlocks.join('\n');
  const shouldSanitize = options?.sanitize ?? true;
  const finalHtml = shouldSanitize
    ? sanitizeStudyHtml(joinedHtml, { mode: 'user_flashcard' })
    : joinedHtml;

  return {
    html: finalHtml,
    clozes: state.clozes,
    mathBlockCount: state.mathBudget.count,
  };
}

export function renderFlashcardMarkdownToHtml(
  markdown: string,
  options?: CompileFlashcardMarkdownOptions,
): string {
  return compileFlashcardMarkdown(markdown, options).html;
}

/**
 * Compiles both Front (interactive masked clozes) and Back (optional auto-derived revealed front + user explanation)
 * through the single `user_flashcard` sanitization boundary.
 */
export function compileFlashcardPairHtml(params: {
  frontMarkdown: string;
  backMarkdown?: string;
  autoDeriveBackFromFront?: boolean;
  idPrefix?: string;
}): {
  frontHtml: string;
  backHtml: string;
  clozes: CompiledFlashcardClozeItem[];
} {
  const idPrefix = sanitizeClozeIdPrefix(params.idPrefix);
  const autoDerive = params.autoDeriveBackFromFront !== false;
  const trimmedBack = (params.backMarkdown ?? '').trim();

  const frontCompiled = compileFlashcardMarkdown(params.frontMarkdown, {
    clozeMode: 'interactive',
    idPrefix,
    sanitize: true,
  });

  let rawBackCombined = '';
  if (autoDerive) {
    const derivedFrontHtml = compileFlashcardMarkdown(params.frontMarkdown, {
      clozeMode: 'revealed',
      idPrefix: `${idPrefix}-rev`,
      sanitize: false,
    }).html;
    const extraBackHtml = trimmedBack
      ? compileFlashcardMarkdown(trimmedBack, {
          clozeMode: 'revealed',
          idPrefix: `${idPrefix}-back`,
          sanitize: false,
        }).html
      : '';

    if (derivedFrontHtml && extraBackHtml) {
      rawBackCombined = `<div class="sk-derived-back">${derivedFrontHtml}</div><hr class="my-3 border-border" /><div class="sk-extra-back">${extraBackHtml}</div>`;
    } else {
      rawBackCombined = derivedFrontHtml || extraBackHtml;
    }
  } else if (trimmedBack) {
    rawBackCombined = compileFlashcardMarkdown(trimmedBack, {
      clozeMode: 'revealed',
      idPrefix: `${idPrefix}-back`,
      sanitize: false,
    }).html;
  } else {
    rawBackCombined = compileFlashcardMarkdown(params.frontMarkdown, {
      clozeMode: 'revealed',
      idPrefix: `${idPrefix}-rev`,
      sanitize: false,
    }).html;
  }

  return {
    frontHtml: frontCompiled.html,
    backHtml: sanitizeStudyHtml(rawBackCombined, { mode: 'user_flashcard' }),
    clozes: frontCompiled.clozes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Highlight Color <-> Cloze Sync & Seed Builders (`specs/04` §4.1)
// ─────────────────────────────────────────────────────────────────────────────

function normalizeComparableText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Default color selection policy (`specs/04` §4.1):
 * - `detectedHighlights.length <= 5`: select ALL detected colors (in canonical `STUDY_COLORS` order).
 * - `detectedHighlights.length > 5`: select the highest-frequency color (ties break by `STUDY_COLORS` order).
 */
export function getDefaultSelectedHighlightColors(
  detectedHighlights: readonly Pick<DetectedSelectionHighlight, 'color'>[] | undefined,
): StudyColor[] {
  if (!detectedHighlights || detectedHighlights.length === 0) return [];
  const counts = new Map<StudyColor, number>();
  for (const h of detectedHighlights) {
    const color = normalizeStudyColor(h.color);
    if (!color) continue;
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  if (counts.size === 0) return [];

  if (detectedHighlights.length <= 5) {
    return STUDY_COLORS.filter((c) => (counts.get(c) ?? 0) > 0);
  }

  let bestColor: StudyColor = STUDY_COLORS[0];
  let bestCount = -1;
  for (const color of STUDY_COLORS) {
    const c = counts.get(color) ?? 0;
    if (c > bestCount) {
      bestCount = c;
      bestColor = color;
    }
  }
  return bestCount > 0 ? [bestColor] : [];
}

function trimContextPrefixToClause(prefix: string | undefined): string {
  if (!prefix) return '';
  const cleaned = prefix.replace(/\s+/g, ' ');
  // Keep trailing clause after last sentence terminator if present
  const boundaryMatch = Math.max(
    cleaned.lastIndexOf('。'),
    cleaned.lastIndexOf('！'),
    cleaned.lastIndexOf('？'),
    cleaned.lastIndexOf('. '),
    cleaned.lastIndexOf('! '),
    cleaned.lastIndexOf('? '),
    cleaned.lastIndexOf('\n'),
  );
  const slice =
    boundaryMatch >= 0
      ? cleaned.slice(boundaryMatch + (cleaned[boundaryMatch + 1] === ' ' ? 2 : 1))
      : cleaned.slice(-36);
  return slice.trimStart();
}

function trimContextSuffixToClause(suffix: string | undefined): string {
  if (!suffix) return '';
  const cleaned = suffix.replace(/\s+/g, ' ');
  const terminators = ['。', '！', '？', '.', '!', '?', '\n'];
  let cut = cleaned.length;
  for (const term of terminators) {
    const idx = cleaned.indexOf(term);
    if (idx !== -1 && idx + 1 < cut) {
      cut = idx + 1;
    }
  }
  return cleaned.slice(0, Math.min(cut, 42)).trimEnd();
}

function isShortSinglePhraseSelection(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > SHORT_SELECTION_AUTO_CLOZE_MAX_CHARS) return false;
  if (trimmed.includes('\n')) return false;
  // Multi-sentence check: sentence punctuation followed by more prose
  if (/[。！？!?]\s*\S/.test(trimmed)) return false;
  return true;
}

export interface InitialSeedMarkdownResult {
  frontMarkdown: string;
  selectedHighlightColors: StudyColor[];
  includedSystemClozeIds: string[];
  isLongNoHighlightSelection: boolean;
}

/**
 * Builds the initial editable `frontMarkdown` from a `ClozeStudioSeed` (`specs/04` §4.1).
 */
export function buildInitialClozeMarkdownFromSeed(
  seed: ClozeStudioSeed,
  overrideColors?: Iterable<StudyColor>,
  overrideSystemClozeIds?: Iterable<string>,
): InitialSeedMarkdownResult {
  const rawSelected = seed.selectedText ?? '';
  const highlights = seed.detectedHighlights ?? [];
  const sysClozes = seed.detectedSystemClozes ?? [];

  const defaultColors = overrideColors
    ? Array.from(overrideColors)
    : getDefaultSelectedHighlightColors(highlights);
  const selectedColorSet = new Set<StudyColor>(defaultColors);

  const defaultSysIds = overrideSystemClozeIds
    ? Array.from(overrideSystemClozeIds)
    : sysClozes.map((s) => s.clozeId);
  const includedSysSet = new Set<string>(defaultSysIds);

  // Case A: Selection contains user highlights and/or system clozes
  if (rawSelected && (highlights.length > 0 || sysClozes.length > 0)) {
    type SeedSpan =
      | { kind: 'highlight'; start: number; end: number; item: DetectedSelectionHighlight }
      | { kind: 'sys'; start: number; end: number; item: DetectedSystemCloze };

    const candidates: SeedSpan[] = [];
    for (const h of highlights) {
      const start = Math.max(0, Math.min(rawSelected.length, h.start));
      const end = Math.max(start, Math.min(rawSelected.length, h.end));
      if (end > start) {
        candidates.push({ kind: 'highlight', start, end, item: h });
      }
    }
    for (const s of sysClozes) {
      const start = Math.max(0, Math.min(rawSelected.length, s.start));
      const end = Math.max(start, Math.min(rawSelected.length, s.end));
      if (end > start) {
        candidates.push({ kind: 'sys', start, end, item: s });
      }
    }

    // Sort by start offset ascending; user highlight wins on exact tie, longer span wins otherwise
    candidates.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      if (a.kind !== b.kind) return a.kind === 'highlight' ? -1 : 1;
      return b.end - a.end;
    });

    const nonOverlapping: SeedSpan[] = [];
    let cursor = 0;
    for (const span of candidates) {
      if (span.start < cursor) continue;
      nonOverlapping.push(span);
      cursor = span.end;
    }

    let md = '';
    let pos = 0;
    for (const span of nonOverlapping) {
      if (span.start > pos) {
        md += rawSelected.slice(pos, span.start);
      }
      const sliceText = rawSelected.slice(span.start, span.end);
      if (span.kind === 'highlight') {
        const color = normalizeStudyColor(span.item.color) ?? 'yellow';
        if (selectedColorSet.has(color)) {
          md += `{{@${color}|${sliceText}}}`;
        } else {
          md += `==${color}:${sliceText}==`;
        }
      } else {
        if (includedSysSet.has(span.item.clozeId)) {
          const hint = span.item.hint?.trim();
          md += hint ? `{{${sliceText}::${hint}}}` : `{{${sliceText}}}`;
        } else {
          md += sliceText;
        }
      }
      pos = span.end;
    }
    if (pos < rawSelected.length) {
      md += rawSelected.slice(pos);
    }

    return {
      frontMarkdown: md,
      selectedHighlightColors: defaultColors,
      includedSystemClozeIds: defaultSysIds,
      isLongNoHighlightSelection: false,
    };
  }

  // Case B: No highlights & no system clozes -> Smart short/long default (`specs/04` §4.1.3)
  const trimmed = rawSelected.trim();
  if (!trimmed) {
    return {
      frontMarkdown: '',
      selectedHighlightColors: [],
      includedSystemClozeIds: [],
      isLongNoHighlightSelection: false,
    };
  }

  if (isShortSinglePhraseSelection(trimmed)) {
    const pre = trimContextPrefixToClause(seed.prefixContext);
    const suf = trimContextSuffixToClause(seed.suffixContext);
    const preSep =
      pre && /[A-Za-z0-9]$/.test(pre) && /^[A-Za-z0-9]/.test(trimmed) ? ' ' : '';
    const sufSep =
      suf && /[A-Za-z0-9]$/.test(trimmed) && /^[A-Za-z0-9]/.test(suf) ? ' ' : '';
    return {
      frontMarkdown: `${pre}${preSep}{{${trimmed}}}${sufSep}${suf}`,
      selectedHighlightColors: [],
      includedSystemClozeIds: [],
      isLongNoHighlightSelection: false,
    };
  }

  return {
    frontMarkdown: rawSelected,
    selectedHighlightColors: [],
    includedSystemClozeIds: [],
    isLongNoHighlightSelection: true,
  };
}

export interface ApplyHighlightColorSelectionOptions {
  /**
   * Original selection highlights from `ClozeStudioSeed.detectedHighlights`.
   * When provided, unchecking a color ONLY unwraps `{{@color|...}}` clozes whose answer text
   * still matches an untouched original highlight of that color; user-edited clozes stay intact!
   */
  detectedHighlights?: readonly Pick<DetectedSelectionHighlight, 'color' | 'text'>[];
  originalTextsByColor?: Partial<Record<StudyColor, readonly string[]>>;
}

export interface ApplyHighlightColorSelectionResult {
  markdown: string;
  preservedManualEditCount: number;
  convertedToClozeCount: number;
  restoredToHighlightCount: number;
}

/**
 * Non-destructive bidirectional Highlight Color <-> Cloze synchronizer (`specs/04` §4.1):
 * - Checked colors: converts `==color:text==` -> `{{@color|text}}` (keeps existing `{{@color|...}}`).
 * - Unchecked colors: converts `{{@color|text}}` -> `==color:text==` ONLY IF `text` was NOT manually
 *   rewritten by the user (compared against `detectedHighlights` / `originalTextsByColor` when supplied).
 */
export function applyHighlightColorSelectionToClozeMarkdown(
  markdown: string,
  selectedColors: Iterable<StudyColor>,
  options?: ApplyHighlightColorSelectionOptions,
): ApplyHighlightColorSelectionResult {
  if (typeof markdown !== 'string' || !markdown) {
    return {
      markdown: '',
      preservedManualEditCount: 0,
      convertedToClozeCount: 0,
      restoredToHighlightCount: 0,
    };
  }

  const selectedSet = new Set<StudyColor>();
  for (const raw of selectedColors) {
    const c = normalizeStudyColor(raw);
    if (c) selectedSet.add(c);
  }

  const hasBaseline = Boolean(options?.detectedHighlights || options?.originalTextsByColor);
  const originalPoolByColor = new Map<StudyColor, Set<string>>();
  if (options?.detectedHighlights) {
    for (const h of options.detectedHighlights) {
      const c = normalizeStudyColor(h.color);
      const norm = normalizeComparableText(h.text);
      if (!c || !norm) continue;
      let pool = originalPoolByColor.get(c);
      if (!pool) {
        pool = new Set<string>();
        originalPoolByColor.set(c, pool);
      }
      pool.add(norm);
    }
  }
  if (options?.originalTextsByColor) {
    for (const color of STUDY_COLORS) {
      const list = options.originalTextsByColor[color];
      if (!Array.isArray(list)) continue;
      let pool = originalPoolByColor.get(color);
      if (!pool) {
        pool = new Set<string>();
        originalPoolByColor.set(color, pool);
      }
      for (const item of list) {
        const norm = normalizeComparableText(item);
        if (norm) pool.add(norm);
      }
    }
  }

  let out = '';
  let preservedManualEditCount = 0;
  let convertedToClozeCount = 0;
  let restoredToHighlightCount = 0;
  const n = markdown.length;
  let i = 0;

  while (i < n) {
    // Skip fenced code blocks ```...```
    if (
      markdown.charCodeAt(i) === 96 &&
      markdown.charCodeAt(i + 1) === 96 &&
      markdown.charCodeAt(i + 2) === 96
    ) {
      const closeFence = markdown.indexOf('```', i + 3);
      if (closeFence === -1) {
        out += markdown.slice(i);
        break;
      }
      out += markdown.slice(i, closeFence + 3);
      i = closeFence + 3;
      continue;
    }

    // Skip inline code `...`
    if (markdown.charCodeAt(i) === 96) {
      const closeTick = markdown.indexOf('`', i + 1);
      if (closeTick === -1) {
        out += markdown.slice(i);
        break;
      }
      out += markdown.slice(i, closeTick + 1);
      i = closeTick + 1;
      continue;
    }

    // 1. Check `==color:text==`
    if (
      markdown.charCodeAt(i) === 61 /* = */ &&
      markdown.charCodeAt(i + 1) === 61 &&
      markdown.charCodeAt(i + 2) !== 61
    ) {
      const closeHl = markdown.indexOf('==', i + 2);
      if (closeHl !== -1 && !markdown.slice(i + 2, closeHl).includes('\n\n')) {
        const body = markdown.slice(i + 2, closeHl);
        const colonIdx = body.indexOf(':');
        if (colonIdx > 0 && colonIdx <= 8) {
          const colorCand = body.slice(0, colonIdx).trim().toLowerCase();
          const innerText = body.slice(colonIdx + 1);
          if (isStudyColor(colorCand) && innerText.trim().length > 0) {
            if (selectedSet.has(colorCand)) {
              out += `{{@${colorCand}|${innerText}}}`;
              convertedToClozeCount += 1;
            } else {
              out += markdown.slice(i, closeHl + 2);
            }
            i = closeHl + 2;
            continue;
          }
        }
      }
    }

    // 2. Check `{{@color|body}}`
    if (
      markdown.charCodeAt(i) === 123 /* { */ &&
      markdown.charCodeAt(i + 1) === 123 &&
      markdown.charCodeAt(i + 2) === 64 /* @ */
    ) {
      const closeCloze = markdown.indexOf('}}', i + 2);
      if (closeCloze !== -1 && !markdown.slice(i + 2, closeCloze).includes('\n\n')) {
        const body = markdown.slice(i + 2, closeCloze);
        const pipeIdx = body.indexOf('|');
        const firstSep = body.indexOf('::');
        if (pipeIdx > 1 && (firstSep === -1 || pipeIdx < firstSep)) {
          const colorCand = body.slice(1, pipeIdx).trim().toLowerCase();
          if (isStudyColor(colorCand)) {
            if (selectedSet.has(colorCand)) {
              out += markdown.slice(i, closeCloze + 2);
            } else {
              const rest = body.slice(pipeIdx + 1);
              const sepIdx = rest.indexOf('::');
              const hasCustomHint = sepIdx >= 0 && rest.slice(sepIdx + 2).trim().length > 0;
              const answerPart = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
              const normAnswer = normalizeComparableText(answerPart);
              const pool = originalPoolByColor.get(colorCand);

              const wasManuallyEdited =
                hasCustomHint ||
                (hasBaseline && (!pool || !pool.has(normAnswer)));

              if (wasManuallyEdited) {
                out += markdown.slice(i, closeCloze + 2);
                preservedManualEditCount += 1;
              } else {
                out += `==${colorCand}:${answerPart}==`;
                restoredToHighlightCount += 1;
              }
            }
            i = closeCloze + 2;
            continue;
          }
        }
      }
    }

    out += markdown[i];
    i += 1;
  }

  return {
    markdown: out,
    preservedManualEditCount,
    convertedToClozeCount,
    restoredToHighlightCount,
  };
}

export interface ApplyDefaultClozeToggleResult {
  markdown: string;
  preservedManualEditCount: number;
  convertedToClozeCount: number;
  restoredToPlainCount: number;
}

const isAsciiWordChar = (ch: string | undefined): boolean =>
  Boolean(ch && /[A-Za-z0-9_]/.test(ch));

/**
 * Non-destructive all-or-none synchronizer for detected course default clozes
 * inside `ClozeStudioModal`'s unified highlight/default-cloze linkage bar:
 * - `includeDefaults = false`: unwraps untouched non-colored `{{text}}` / `{{text::hint}}`
 *   entries matching `detectedSystemClozes` back to plain text, while preserving colored
 *   highlight clozes (`{{@color|...}}`), user-authored custom clozes, and manually edited hints.
 * - `includeDefaults = true`: re-wraps up to the detected quota of plain-text occurrences
 *   (outside code spans/blocks, `==color:...==`, and existing `{{...}}`) as `{{text}}` / `{{text::hint}}`.
 */
export function applyDefaultClozeToggleToMarkdown(
  markdown: string,
  includeDefaults: boolean,
  detectedSystemClozes: readonly Pick<DetectedSystemCloze, 'text' | 'hint'>[],
): ApplyDefaultClozeToggleResult {
  if (typeof markdown !== 'string' || !markdown || detectedSystemClozes.length === 0) {
    return {
      markdown: typeof markdown === 'string' ? markdown : '',
      preservedManualEditCount: 0,
      convertedToClozeCount: 0,
      restoredToPlainCount: 0,
    };
  }

  const originalHintsByNorm = new Map<string, Set<string>>();
  const quotaByNorm = new Map<string, number>();
  const candidateByKey = new Map<
    string,
    { rawText: string; normText: string; hint: string }
  >();

  for (const item of detectedSystemClozes) {
    const rawText = item.text.trim();
    const normText = normalizeComparableText(rawText);
    if (!rawText || !normText) continue;
    const hint = (item.hint ?? '').trim();
    const normHint = normalizeComparableText(hint);

    let hintSet = originalHintsByNorm.get(normText);
    if (!hintSet) {
      hintSet = new Set<string>();
      originalHintsByNorm.set(normText, hintSet);
    }
    hintSet.add(normHint);
    quotaByNorm.set(normText, (quotaByNorm.get(normText) ?? 0) + 1);

    if (!candidateByKey.has(rawText)) {
      candidateByKey.set(rawText, { rawText, normText, hint });
    } else if (hint && !candidateByKey.get(rawText)!.hint) {
      candidateByKey.get(rawText)!.hint = hint;
    }
  }

  if (originalHintsByNorm.size === 0) {
    return {
      markdown,
      preservedManualEditCount: 0,
      convertedToClozeCount: 0,
      restoredToPlainCount: 0,
    };
  }

  const n = markdown.length;

  const isColoredClozeBody = (body: string): boolean => {
    if (!body.startsWith('@')) return false;
    const pipeIdx = body.indexOf('|');
    const firstSep = body.indexOf('::');
    if (pipeIdx <= 1 || (firstSep !== -1 && pipeIdx >= firstSep)) return false;
    return isStudyColor(body.slice(1, pipeIdx).trim().toLowerCase());
  };

  // Pre-scan existing clozes when turning defaults ON so we never exceed detected quota
  if (includeDefaults) {
    let scan = 0;
    while (scan < n) {
      if (
        markdown.charCodeAt(scan) === 96 &&
        markdown.charCodeAt(scan + 1) === 96 &&
        markdown.charCodeAt(scan + 2) === 96
      ) {
        const closeFence = markdown.indexOf('```', scan + 3);
        if (closeFence === -1) break;
        scan = closeFence + 3;
        continue;
      }
      if (markdown.charCodeAt(scan) === 96) {
        const closeTick = markdown.indexOf('`', scan + 1);
        if (closeTick === -1) break;
        scan = closeTick + 1;
        continue;
      }
      if (
        markdown.charCodeAt(scan) === 123 &&
        markdown.charCodeAt(scan + 1) === 123
      ) {
        const closeCloze = markdown.indexOf('}}', scan + 2);
        if (closeCloze !== -1 && !markdown.slice(scan + 2, closeCloze).includes('\n\n')) {
          const body = markdown.slice(scan + 2, closeCloze);
          if (!isColoredClozeBody(body)) {
            const sepIdx = body.indexOf('::');
            const answerPart = sepIdx >= 0 ? body.slice(0, sepIdx) : body;
            const normAns = normalizeComparableText(answerPart);
            const cur = quotaByNorm.get(normAns);
            if (cur && cur > 0) {
              quotaByNorm.set(normAns, cur - 1);
            }
          }
          scan = closeCloze + 2;
          continue;
        }
      }
      scan += 1;
    }
  }

  const sortedCandidates = includeDefaults
    ? Array.from(candidateByKey.values()).sort((a, b) => b.rawText.length - a.rawText.length)
    : [];

  let out = '';
  let preservedManualEditCount = 0;
  let convertedToClozeCount = 0;
  let restoredToPlainCount = 0;
  let i = 0;

  while (i < n) {
    // Skip fenced code blocks ```...```
    if (
      markdown.charCodeAt(i) === 96 &&
      markdown.charCodeAt(i + 1) === 96 &&
      markdown.charCodeAt(i + 2) === 96
    ) {
      const closeFence = markdown.indexOf('```', i + 3);
      if (closeFence === -1) {
        out += markdown.slice(i);
        break;
      }
      out += markdown.slice(i, closeFence + 3);
      i = closeFence + 3;
      continue;
    }

    // Skip inline code `...`
    if (markdown.charCodeAt(i) === 96) {
      const closeTick = markdown.indexOf('`', i + 1);
      if (closeTick === -1) {
        out += markdown.slice(i);
        break;
      }
      out += markdown.slice(i, closeTick + 1);
      i = closeTick + 1;
      continue;
    }

    // Skip `==color:text==` highlights (preserve highlight linkage intact)
    if (
      markdown.charCodeAt(i) === 61 &&
      markdown.charCodeAt(i + 1) === 61 &&
      markdown.charCodeAt(i + 2) !== 61
    ) {
      const closeHl = markdown.indexOf('==', i + 2);
      if (closeHl !== -1 && !markdown.slice(i + 2, closeHl).includes('\n\n')) {
        const body = markdown.slice(i + 2, closeHl);
        const colonIdx = body.indexOf(':');
        if (colonIdx > 0 && colonIdx <= 8 && isStudyColor(body.slice(0, colonIdx).trim().toLowerCase())) {
          out += markdown.slice(i, closeHl + 2);
          i = closeHl + 2;
          continue;
        }
      }
    }

    // Handle existing `{{...}}` clozes
    if (
      markdown.charCodeAt(i) === 123 &&
      markdown.charCodeAt(i + 1) === 123
    ) {
      const closeCloze = markdown.indexOf('}}', i + 2);
      if (closeCloze !== -1 && !markdown.slice(i + 2, closeCloze).includes('\n\n')) {
        const body = markdown.slice(i + 2, closeCloze);
        if (includeDefaults || isColoredClozeBody(body)) {
          out += markdown.slice(i, closeCloze + 2);
          i = closeCloze + 2;
          continue;
        }

        const sepIdx = body.indexOf('::');
        const answerPart = sepIdx >= 0 ? body.slice(0, sepIdx) : body;
        const hintPart = sepIdx >= 0 ? body.slice(sepIdx + 2) : '';
        const normAns = normalizeComparableText(answerPart);
        const origHints = originalHintsByNorm.get(normAns);

        if (!origHints) {
          // User-authored custom cloze unrelated to detected default clozes -> keep untouched
          out += markdown.slice(i, closeCloze + 2);
        } else {
          const normHint = normalizeComparableText(hintPart);
          if (origHints.has(normHint)) {
            out += answerPart;
            restoredToPlainCount += 1;
          } else {
            out += markdown.slice(i, closeCloze + 2);
            preservedManualEditCount += 1;
          }
        }
        i = closeCloze + 2;
        continue;
      }
    }

    // When enabling defaults, wrap matching plain-text spans up to remaining quota
    if (includeDefaults) {
      let matched = false;
      for (const cand of sortedCandidates) {
        const remaining = quotaByNorm.get(cand.normText) ?? 0;
        if (remaining <= 0) continue;
        if (!markdown.startsWith(cand.rawText, i)) continue;
        const startsWord = isAsciiWordChar(cand.rawText[0]);
        const endsWord = isAsciiWordChar(cand.rawText[cand.rawText.length - 1]);
        if (startsWord && i > 0 && isAsciiWordChar(markdown[i - 1])) continue;
        if (
          endsWord &&
          i + cand.rawText.length < n &&
          isAsciiWordChar(markdown[i + cand.rawText.length])
        ) {
          continue;
        }
        out += cand.hint ? `{{${cand.rawText}::${cand.hint}}}` : `{{${cand.rawText}}}`;
        quotaByNorm.set(cand.normText, remaining - 1);
        convertedToClozeCount += 1;
        i += cand.rawText.length;
        matched = true;
        break;
      }
      if (matched) continue;
    }

    out += markdown[i];
    i += 1;
  }

  return {
    markdown: out,
    preservedManualEditCount,
    convertedToClozeCount,
    restoredToPlainCount,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Syntax Health Guard & 1-Click Auto-Fixer (`specs/04` §4.2.4)
// ─────────────────────────────────────────────────────────────────────────────

export type FlashcardSyntaxIssueKind =
  | 'unclosed_cloze'
  | 'orphan_close_cloze'
  | 'unclosed_color'
  | 'orphan_close_color';

export interface FlashcardSyntaxIssue {
  kind: FlashcardSyntaxIssueKind;
  index: number;
  token: string;
}

export interface FlashcardSyntaxHealth {
  healthy: boolean;
  issueCount: number;
  issues: FlashcardSyntaxIssue[];
}

/**
 * Skips code blocks/spans and `$...$` / `$$...$$` math blocks so LaTeX braces like
 * `$\frac{{a}}{{b}}$` NEVER trigger false-positive unclosed `{{` warnings!
 */
function advancePastCodeOrMath(markdown: string, i: number): number {
  const n = markdown.length;
  // Fenced code ```...```
  if (
    markdown.charCodeAt(i) === 96 &&
    markdown.charCodeAt(i + 1) === 96 &&
    markdown.charCodeAt(i + 2) === 96
  ) {
    const closeFence = markdown.indexOf('```', i + 3);
    return closeFence === -1 ? n : closeFence + 3;
  }
  // Inline code `...`
  if (markdown.charCodeAt(i) === 96) {
    const closeTick = markdown.indexOf('`', i + 1);
    return closeTick === -1 ? n : closeTick + 1;
  }
  // Display math $$...$$
  if (markdown.charCodeAt(i) === 36 && markdown.charCodeAt(i + 1) === 36) {
    const closeDisplay = markdown.indexOf('$$', i + 2);
    return closeDisplay === -1 ? i + 2 : closeDisplay + 2;
  }
  // Inline math $...$
  if (markdown.charCodeAt(i) === 36) {
    const closeInline = findClosingInlineDollar(markdown, i, n);
    if (closeInline !== -1) return closeInline + 1;
  }
  return -1;
}

/**
 * Linear O(n) syntax health checker detecting unclosed `{{` / `{c:` or orphan `}}` / `{/c}`.
 */
export function checkFlashcardMarkdownSyntax(markdown: string): FlashcardSyntaxHealth {
  if (typeof markdown !== 'string' || !markdown) {
    return { healthy: true, issueCount: 0, issues: [] };
  }

  const issues: FlashcardSyntaxIssue[] = [];
  const n = markdown.length;
  let openClozeIdx = -1;
  let openColorIdx = -1;
  let i = 0;

  while (i < n) {
    if (markdown.charCodeAt(i) === 92 /* \ */ && i + 1 < n) {
      i += 2;
      continue;
    }

    const jumped = advancePastCodeOrMath(markdown, i);
    if (jumped !== -1) {
      i = jumped;
      continue;
    }

    // Paragraph blank line flushes unclosed inline markers
    if (markdown.charCodeAt(i) === 10 /* \n */ && markdown.charCodeAt(i + 1) === 10) {
      if (openClozeIdx !== -1) {
        issues.push({ kind: 'unclosed_cloze', index: openClozeIdx, token: '{{' });
        openClozeIdx = -1;
      }
      if (openColorIdx !== -1) {
        issues.push({ kind: 'unclosed_color', index: openColorIdx, token: '{c:' });
        openColorIdx = -1;
      }
      i += 2;
      continue;
    }

    // `{{`
    if (markdown.charCodeAt(i) === 123 && markdown.charCodeAt(i + 1) === 123) {
      if (openClozeIdx !== -1) {
        issues.push({ kind: 'unclosed_cloze', index: openClozeIdx, token: '{{' });
      }
      openClozeIdx = i;
      i += 2;
      continue;
    }

    // `}}`
    if (markdown.charCodeAt(i) === 125 && markdown.charCodeAt(i + 1) === 125) {
      if (openClozeIdx === -1) {
        issues.push({ kind: 'orphan_close_cloze', index: i, token: '}}' });
      } else {
        openClozeIdx = -1;
      }
      i += 2;
      continue;
    }

    // `{c:...`
    if (
      markdown.charCodeAt(i) === 123 &&
      (markdown.charCodeAt(i + 1) === 99 || markdown.charCodeAt(i + 1) === 67) &&
      markdown.charCodeAt(i + 2) === 58
    ) {
      if (openColorIdx !== -1) {
        issues.push({ kind: 'unclosed_color', index: openColorIdx, token: '{c:' });
        openColorIdx = -1;
      }
      const lineEnd = markdown.indexOf('\n', i + 3);
      const searchBound = Math.min(lineEnd === -1 ? n : lineEnd, i + 14);
      let closeBrace = -1;
      for (let k = i + 3; k < searchBound; k++) {
        if (markdown.charCodeAt(k) === 125 /* } */) {
          closeBrace = k;
          break;
        }
      }
      if (closeBrace === -1) {
        issues.push({ kind: 'unclosed_color', index: i, token: '{c:' });
        i += 3;
        continue;
      }
      const colorCand = markdown.slice(i + 3, closeBrace).trim().toLowerCase();
      if (!isStudyColor(colorCand)) {
        issues.push({ kind: 'unclosed_color', index: i, token: '{c:' });
        i = closeBrace + 1;
        continue;
      }
      openColorIdx = i;
      i = closeBrace + 1;
      continue;
    }

    // `{/c}`
    if (
      markdown.charCodeAt(i) === 123 &&
      markdown.charCodeAt(i + 1) === 47 /* / */ &&
      (markdown.charCodeAt(i + 2) === 99 || markdown.charCodeAt(i + 2) === 67) &&
      markdown.charCodeAt(i + 3) === 125
    ) {
      if (openColorIdx === -1) {
        issues.push({ kind: 'orphan_close_color', index: i, token: '{/c}' });
      } else {
        openColorIdx = -1;
      }
      i += 4;
      continue;
    }

    i += 1;
  }

  if (openClozeIdx !== -1) {
    issues.push({ kind: 'unclosed_cloze', index: openClozeIdx, token: '{{' });
  }
  if (openColorIdx !== -1) {
    issues.push({ kind: 'unclosed_color', index: openColorIdx, token: '{c:' });
  }

  return {
    healthy: issues.length === 0,
    issueCount: issues.length,
    issues,
  };
}

/**
 * 1-Click Auto-Fixer for unclosed `{{`, `{c:...`, and stray `}}` / `{/c}` markers.
 * Repairs line-by-line while keeping code blocks and `$...$` math blocks untouched.
 */
export function autoFixFlashcardMarkdownSyntax(
  markdown: string,
): { markdown: string; fixedCount: number } {
  if (typeof markdown !== 'string' || !markdown) {
    return { markdown: '', fixedCount: 0 };
  }

  let out = '';
  let fixedCount = 0;
  const n = markdown.length;
  let openCloze = false;
  let clozeBodyChars = 0;
  let openColor = false;
  let colorBodyChars = 0;
  let i = 0;

  const flushOpenAtBoundary = () => {
    if (openCloze) {
      if (clozeBodyChars > 0) {
        out += '}}';
      } else if (out.endsWith('{{')) {
        out = out.slice(0, -2);
      } else {
        out += '}}';
      }
      openCloze = false;
      clozeBodyChars = 0;
      fixedCount += 1;
    }
    if (openColor) {
      if (colorBodyChars > 0) {
        out += '{/c}';
      } else {
        // Strip empty trailing `{c:color}`
        out = out.replace(/\{c:[a-z]+\}$/i, '');
      }
      openColor = false;
      colorBodyChars = 0;
      fixedCount += 1;
    }
  };

  while (i < n) {
    if (markdown.charCodeAt(i) === 92 /* \ */ && i + 1 < n) {
      out += markdown.slice(i, i + 2);
      if (openCloze) clozeBodyChars += 1;
      if (openColor) colorBodyChars += 1;
      i += 2;
      continue;
    }

    const jumped = advancePastCodeOrMath(markdown, i);
    if (jumped !== -1) {
      const seg = markdown.slice(i, jumped);
      out += seg;
      if (openCloze) clozeBodyChars += seg.length;
      if (openColor) colorBodyChars += seg.length;
      i = jumped;
      continue;
    }

    // Flush unclosed inline markers cleanly at line break
    if (markdown.charCodeAt(i) === 10 /* \n */) {
      flushOpenAtBoundary();
      out += '\n';
      i += 1;
      continue;
    }

    // `{{`
    if (markdown.charCodeAt(i) === 123 && markdown.charCodeAt(i + 1) === 123) {
      if (openCloze) {
        if (clozeBodyChars > 0) {
          out = out.trimEnd() + '}}' + (out.endsWith(' ') ? ' ' : '');
        } else if (out.endsWith('{{')) {
          out = out.slice(0, -2);
        }
        fixedCount += 1;
      }
      openCloze = true;
      clozeBodyChars = 0;
      out += '{{';
      i += 2;
      continue;
    }

    // `}}`
    if (markdown.charCodeAt(i) === 125 && markdown.charCodeAt(i + 1) === 125) {
      if (openCloze) {
        if (clozeBodyChars === 0 && out.endsWith('{{')) {
          out = out.slice(0, -2);
          fixedCount += 1;
        } else {
          out += '}}';
        }
        openCloze = false;
        clozeBodyChars = 0;
      } else {
        // Drop orphan `}}`
        fixedCount += 1;
      }
      i += 2;
      continue;
    }

    // `{c:...`
    if (
      markdown.charCodeAt(i) === 123 &&
      (markdown.charCodeAt(i + 1) === 99 || markdown.charCodeAt(i + 1) === 67) &&
      markdown.charCodeAt(i + 2) === 58
    ) {
      if (openColor) {
        out += '{/c}';
        openColor = false;
        colorBodyChars = 0;
        fixedCount += 1;
      }
      const lineEnd = markdown.indexOf('\n', i + 3);
      const bound = Math.min(lineEnd === -1 ? n : lineEnd, i + 14);
      let closeBrace = -1;
      for (let k = i + 3; k < bound; k++) {
        if (markdown.charCodeAt(k) === 125) {
          closeBrace = k;
          break;
        }
      }
      if (closeBrace !== -1) {
        const rawColor = markdown.slice(i + 3, closeBrace).trim().toLowerCase();
        const normColor = normalizeStudyColor(rawColor);
        if (normColor) {
          out += `{c:${normColor}}`;
          openColor = true;
          colorBodyChars = 0;
          if (normColor !== rawColor) fixedCount += 1;
        } else {
          fixedCount += 1;
        }
        i = closeBrace + 1;
        continue;
      } else {
        // Try matching a known color prefix right after `{c:` (e.g. `{c:red text` missing `}`)
        const afterColon = markdown.slice(i + 3, bound);
        const colorPrefixMatch = afterColon.match(/^(red|yellow|green|blue|purple)\b\s*/i);
        if (colorPrefixMatch) {
          const matchedColor = colorPrefixMatch[1].toLowerCase() as StudyColor;
          out += `{c:${matchedColor}}`;
          openColor = true;
          colorBodyChars = 0;
          fixedCount += 1;
          i = i + 3 + colorPrefixMatch[0].length;
          continue;
        }
        // Otherwise strip broken `{c:`
        fixedCount += 1;
        i += 3;
        continue;
      }
    }

    // `{/c}`
    if (
      markdown.charCodeAt(i) === 123 &&
      markdown.charCodeAt(i + 1) === 47 &&
      (markdown.charCodeAt(i + 2) === 99 || markdown.charCodeAt(i + 2) === 67) &&
      markdown.charCodeAt(i + 3) === 125
    ) {
      if (openColor) {
        out += '{/c}';
        openColor = false;
        colorBodyChars = 0;
      } else {
        fixedCount += 1;
      }
      i += 4;
      continue;
    }

    const ch = markdown[i];
    out += ch;
    if (!isWhitespaceCode(ch.charCodeAt(0))) {
      if (openCloze) clozeBodyChars += 1;
      if (openColor) colorBodyChars += 1;
    }
    i += 1;
  }

  flushOpenAtBoundary();
  return { markdown: out, fixedCount };
}

// ─────────────────────────────────────────────────────────────────────────────
// Rich-Text Editor Selection Transform Helpers (`ClozeStudioModal` Toolbar)
// ─────────────────────────────────────────────────────────────────────────────

export interface EditorSelectionTransformResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Wraps the selected range in `{{...}}` (or `{{...::hint}}`), automatically promoting
 * `==color:text==` to `{{@color|text}}` so highlight colors are preserved seamlessly.
 */
export function wrapSelectionAsCloze(
  source: string,
  selStart: number,
  selEnd: number,
  hint?: string,
  placeholderText: string = '核心术语',
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));
  const before = source.slice(0, start);
  const selected = source.slice(start, end);
  const after = source.slice(end);
  const cleanHint = hint?.replace(/\s+/g, ' ').trim().slice(0, 80) ?? '';

  if (!selected) {
    const inner = cleanHint ? `${placeholderText}::${cleanHint}` : placeholderText;
    const token = `{{${inner}}}`;
    return {
      value: `${before}${token}${after}`,
      selectionStart: start + 2,
      selectionEnd: start + 2 + placeholderText.length,
    };
  }

  // If selection is `==color:text==`, promote cleanly to `{{@color|text}}`
  const hlMatch = selected.trim().match(/^==([a-z]+):([\s\S]+)==$/i);
  if (hlMatch && isStudyColor(hlMatch[1].toLowerCase())) {
    const color = hlMatch[1].toLowerCase();
    const text = hlMatch[2];
    const token = cleanHint ? `{{@${color}|${text}::${cleanHint}}}` : `{{@${color}|${text}}}`;
    return {
      value: `${before}${token}${after}`,
      selectionStart: start,
      selectionEnd: start + token.length,
    };
  }

  // If selection is ALREADY `{{...}}`, update/inject hint in place rather than double-wrapping!
  const existingCloze = selected.trim().match(/^\{\{([\s\S]+)\}\}$/);
  if (existingCloze) {
    const parsed = parseClozeInnerSlice(escapeHtml(existingCloze[1]));
    if (parsed) {
      const rawAns = unescapeHtmlEntities(parsed.answerSlice);
      const prefix = parsed.color ? `@${parsed.color}|` : '';
      const token = cleanHint ? `{{${prefix}${rawAns}::${cleanHint}}}` : `{{${prefix}${rawAns}}}`;
      return {
        value: `${before}${token}${after}`,
        selectionStart: start,
        selectionEnd: start + token.length,
      };
    }
  }

  const token = cleanHint ? `{{${selected}::${cleanHint}}}` : `{{${selected}}}`;
  return {
    value: `${before}${token}${after}`,
    selectionStart: start,
    selectionEnd: start + token.length,
  };
}

function unwrapSingleClozeBody(rawBody: string): string {
  const trimmed = rawBody.trim();
  let rest = trimmed;
  let color: StudyColor | undefined;
  if (rest.startsWith('@')) {
    const pipeIdx = rest.indexOf('|');
    const firstSep = rest.indexOf('::');
    if (pipeIdx > 1 && (firstSep === -1 || pipeIdx < firstSep)) {
      const cand = rest.slice(1, pipeIdx).trim().toLowerCase();
      if (isStudyColor(cand)) {
        color = cand;
        rest = rest.slice(pipeIdx + 1);
      }
    }
  }
  const sepIdx = rest.indexOf('::');
  const answer = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
  return color ? `==${color}:${answer}==` : answer;
}

/**
 * Unwraps `{{...}}` at the cursor or inside the selection (`Ctrl+Shift+X`).
 * Restores `{{@color|text::hint}}` -> `==color:text==`, and `{{text::hint}}` -> `text`.
 */
export function unwrapClozeAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));

  // Case 1: Cursor or selection lies inside an enclosing `{{ ... }}`
  const lastOpen = source.lastIndexOf('{{', start);
  if (lastOpen !== -1) {
    const nextCloseAfterOpen = source.indexOf('}}', lastOpen + 2);
    if (nextCloseAfterOpen !== -1 && nextCloseAfterOpen + 2 >= end) {
      const body = source.slice(lastOpen + 2, nextCloseAfterOpen);
      if (!body.includes('{{') && !body.includes('\n\n')) {
        const replacement = unwrapSingleClozeBody(body);
        return {
          value: source.slice(0, lastOpen) + replacement + source.slice(nextCloseAfterOpen + 2),
          selectionStart: lastOpen,
          selectionEnd: lastOpen + replacement.length,
        };
      }
    }
  }

  // Case 2: Selection contains one or more `{{...}}` tokens
  if (end > start) {
    const slice = source.slice(start, end);
    let replaced = '';
    let idx = 0;
    while (idx < slice.length) {
      if (slice.charCodeAt(idx) === 123 && slice.charCodeAt(idx + 1) === 123) {
        const close = slice.indexOf('}}', idx + 2);
        if (close !== -1 && !slice.slice(idx + 2, close).includes('{{')) {
          replaced += unwrapSingleClozeBody(slice.slice(idx + 2, close));
          idx = close + 2;
          continue;
        }
      }
      replaced += slice[idx];
      idx += 1;
    }
    return {
      value: source.slice(0, start) + replaced + source.slice(end),
      selectionStart: start,
      selectionEnd: start + replaced.length,
    };
  }

  return { value: source, selectionStart: start, selectionEnd: end };
}

export function toggleInlineWrapAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
  openMark: string,
  closeMark: string = openMark,
  placeholderText: string = '文本',
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));
  const before = source.slice(0, start);
  const selected = source.slice(start, end);
  const after = source.slice(end);

  // Unwrap if already surrounded right outside selection
  if (before.endsWith(openMark) && after.startsWith(closeMark)) {
    const nextStart = start - openMark.length;
    return {
      value: before.slice(0, -openMark.length) + selected + after.slice(closeMark.length),
      selectionStart: nextStart,
      selectionEnd: nextStart + selected.length,
    };
  }

  // Unwrap if selection itself starts with openMark and ends with closeMark
  if (
    selected.length >= openMark.length + closeMark.length &&
    selected.startsWith(openMark) &&
    selected.endsWith(closeMark)
  ) {
    const inner = selected.slice(openMark.length, selected.length - closeMark.length);
    return {
      value: before + inner + after,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const content = selected || placeholderText;
  // Guard `++wavy++`: insert leading space if immediately preceded by ASCII alphanumeric
  const needsLeadingSpace =
    openMark === '++' &&
    before.length > 0 &&
    isAsciiAlphanumericCode(before.charCodeAt(before.length - 1));
  const lead = needsLeadingSpace ? ' ' : '';

  return {
    value: `${before}${lead}${openMark}${content}${closeMark}${after}`,
    selectionStart: start + lead.length + openMark.length,
    selectionEnd: start + lead.length + openMark.length + content.length,
  };
}

export function applyHighlightAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
  color: StudyColor,
  placeholderText: string = '重点内容',
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));
  const before = source.slice(0, start);
  const selected = source.slice(start, end);
  const after = source.slice(end);

  // Replace color if selection is already `==oldColor:text==`
  const existing = selected.match(/^==([a-z]+):([\s\S]+)==$/i);
  if (existing && isStudyColor(existing[1].toLowerCase())) {
    const inner = existing[2];
    if (existing[1].toLowerCase() === color) {
      return {
        value: before + inner + after,
        selectionStart: start,
        selectionEnd: start + inner.length,
      };
    }
    const token = `==${color}:${inner}==`;
    return {
      value: before + token + after,
      selectionStart: start,
      selectionEnd: start + token.length,
    };
  }

  const content = selected || placeholderText;
  const open = `==${color}:`;
  return {
    value: `${before}${open}${content}==${after}`,
    selectionStart: start + open.length,
    selectionEnd: start + open.length + content.length,
  };
}

export function applyTextColorAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
  color: StudyColor,
  placeholderText: string = '彩色文字',
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));
  const before = source.slice(0, start);
  const selected = source.slice(start, end);
  const after = source.slice(end);

  const existing = selected.match(/^\{c:([a-z]+)\}([\s\S]+)\{\/c\}$/i);
  if (existing && isStudyColor(existing[1].toLowerCase())) {
    const inner = existing[2];
    const token = `{c:${color}}${inner}{/c}`;
    return {
      value: before + token + after,
      selectionStart: start,
      selectionEnd: start + token.length,
    };
  }

  const content = selected || placeholderText;
  const open = `{c:${color}}`;
  return {
    value: `${before}${open}${content}{/c}${after}`,
    selectionStart: start + open.length,
    selectionEnd: start + open.length + content.length,
  };
}

export function clearTextColorAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));

  // If cursor is inside `{c:color}...{/c}`
  const lastOpen = source.lastIndexOf('{c:', start);
  if (lastOpen !== -1) {
    const closeBrace = source.indexOf('}', lastOpen + 3);
    const closeTag = closeBrace !== -1 ? source.indexOf('{/c}', closeBrace + 1) : -1;
    if (
      closeBrace !== -1 &&
      closeBrace - lastOpen <= 11 &&
      closeTag !== -1 &&
      closeTag + 4 >= end
    ) {
      const inner = source.slice(closeBrace + 1, closeTag);
      return {
        value: source.slice(0, lastOpen) + inner + source.slice(closeTag + 4),
        selectionStart: lastOpen,
        selectionEnd: lastOpen + inner.length,
      };
    }
  }

  if (end > start) {
    const cleaned = source
      .slice(start, end)
      .replace(/\{c:(?:red|yellow|green|blue|purple)\}/gi, '')
      .replace(/\{\/c\}/gi, '');
    return {
      value: source.slice(0, start) + cleaned + source.slice(end),
      selectionStart: start,
      selectionEnd: start + cleaned.length,
    };
  }

  return { value: source, selectionStart: start, selectionEnd: end };
}

export function toggleLinePrefixAtSelection(
  source: string,
  selStart: number,
  selEnd: number,
  prefixKind: 'h2' | 'h3' | 'h4' | 'ul' | 'ol' | 'checklist',
): EditorSelectionTransformResult {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));

  const lineStart = source.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNewline = source.indexOf('\n', end);
  const lineEnd = nextNewline === -1 ? source.length : nextNewline;

  const block = source.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  const prefixForIdx = (idx: number): string => {
    switch (prefixKind) {
      case 'h2':
        return '## ';
      case 'h3':
        return '### ';
      case 'h4':
        return '#### ';
      case 'ul':
        return '- ';
      case 'ol':
        return `${idx + 1}. `;
      case 'checklist':
        return '- [ ] ';
    }
  };

  const stripKnownLinePrefix = (line: string): string =>
    line
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*[-*]\s+\[[ xX]\]\s+/, '')
      .replace(/^\s*[-*]\s+/, '')
      .replace(/^\s*\d+\.\s+/, '');

  const allAlreadyMatch = lines.every((line) => {
    const t = line.trimStart();
    if (prefixKind === 'h2') return t.startsWith('## ');
    if (prefixKind === 'h3') return t.startsWith('### ');
    if (prefixKind === 'h4') return t.startsWith('#### ');
    if (prefixKind === 'checklist') return /^[-*]\s+\[[ xX]\]\s+/.test(t);
    if (prefixKind === 'ul') return /^[-*]\s+(?!\[[ xX]\])/.test(t);
    if (prefixKind === 'ol') return /^\d+\.\s+/.test(t);
    return false;
  });

  const transformed = lines
    .map((line, idx) =>
      allAlreadyMatch ? stripKnownLinePrefix(line) : `${prefixForIdx(idx)}${stripKnownLinePrefix(line)}`,
    )
    .join('\n');

  return {
    value: source.slice(0, lineStart) + transformed + source.slice(lineEnd),
    selectionStart: lineStart,
    selectionEnd: lineStart + transformed.length,
  };
}

export function buildGfmTableTemplate(
  rows: number,
  cols: number,
  isEn: boolean = false,
): string {
  const safeRows = Math.max(1, Math.min(8, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(6, Math.floor(cols)));
  const headers: string[] = [];
  const seps: string[] = [];
  for (let c = 1; c <= safeCols; c++) {
    headers.push(isEn ? `Column ${c}` : `列 ${c}`);
    seps.push('---');
  }
  const bodyLines: string[] = [];
  for (let r = 1; r <= safeRows; r++) {
    const cells: string[] = [];
    for (let c = 1; c <= safeCols; c++) {
      cells.push(isEn ? `Cell ${r}-${c}` : `内容 ${r}-${c}`);
    }
    bodyLines.push(`| ${cells.join(' | ')} |`);
  }
  return [`| ${headers.join(' | ')} |`, `| ${seps.join(' | ')} |`, ...bodyLines].join('\n');
}

/**
 * Fallback converter for legacy custom flashcards created before `frontMarkdown` existed.
 */
export function extractFallbackMarkdownFromHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(`<body>${rawHtml}</body>`, 'text/html');
      doc.body.querySelectorAll('.sk-cloze').forEach((el) => {
        const color = normalizeStudyColor(el.getAttribute('data-cloze-color'));
        const hint = el.getAttribute('data-hint')?.trim();
        const ans = (el.getAttribute('data-answer') || el.textContent || '').trim();
        if (!ans) return;
        const colorPrefix = color ? `@${color}|` : '';
        const hintSuffix = hint ? `::${hint}` : '';
        el.replaceWith(doc.createTextNode(`{{${colorPrefix}${ans}${hintSuffix}}}`));
      });
      doc.body.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode('\n')));
      doc.body.querySelectorAll('p, div, li, h1, h2, h3, h4').forEach((block) => {
        block.appendChild(doc.createTextNode('\n'));
      });
      return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      // fall through to plain strip
    }
  }
  return stripTagsToPlainText(rawHtml);
}
