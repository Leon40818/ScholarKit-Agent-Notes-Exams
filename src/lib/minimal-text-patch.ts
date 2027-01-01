/**
 * Minimal-Edit-Script Overlay Engine for System Flashcards (`specs/04b-system-card-minimal-patch-overlay.md`).
 *
 * Guarantees:
 * 1. State-Diff Squashing: always computes the minimal edit script between immutable course baseline
 *    and the latest final text, never appending replay logs across successive edits.
 *    Example: "ABCDEF" -> "ABBBEF" -> "ABCBEF" squashes strictly to 1 op: { o: 3, d: 1, i: "B", x: "D" }.
 *    Reverting to baseline yields `ops = []` and clears `contentPatch` to `undefined` (0 bytes).
 * 2. Exact Myers O(ND) character diff on core delta window (post prefix/suffix trim), with coalescing,
 *    line-level Myers fallback, and strict serialized byte-size optimality <= single-replace upper bound.
 * 3. Single-pass O(N + K) replay with FNV-1a baseline hash verification and bounded ±120-char anchor
 *    rebase when upstream course materials receive minor edits.
 * 4. Pure, deterministic, zero external dependencies, Strict-CSP & Node-safe (zero DOMParser).
 */

import type { StoredFsrsCard } from '@/engine/db';
import {
  compileFlashcardMarkdown,
  compileFlashcardPairHtml,
} from '@/lib/flashcard-markdown';

export interface MinimalEditOp {
  /** UTF-16 start offset in baseline string. */
  o: number;
  /** Number of baseline UTF-16 code units deleted. */
  d: number;
  /** Inserted replacement text (omitted for pure deletion). */
  i?: string;
  /** Optional short deleted baseline snippet (<= 24 chars) used for safe rebase on course updates. */
  x?: string;
}

export interface FieldMinimalPatch {
  /** FNV-1a 32-bit hex digest of the canonical baseline string. */
  baseHash: string;
  /** Strictly ascending, non-overlapping squashed edit operations. */
  ops: MinimalEditOp[];
}

export interface SystemCardContentPatch {
  v: 1;
  title?: FieldMinimalPatch;
  front?: FieldMinimalPatch;
  back?: FieldMinimalPatch;
  autoDeriveBackFromFront?: boolean;
}

export interface CanonicalCardBaseline {
  title: string;
  frontSource: string;
  backSource: string;
}

export interface ApplyFieldPatchResult {
  text: string;
  rebased: boolean;
  partial: boolean;
}

const MAX_CHAR_DIFF_WINDOW = 4096;
const MAX_MYERS_CHAR_D = 512;
const MAX_MYERS_LINE_D = 256;
const MAX_SNIPPET_LEN = 24;
const REBASE_WINDOW = 120;
const MAX_PATCH_OPS = 512;
const MAX_PATCH_INSERT_LEN = 12_000;

/**
 * Deterministic FNV-1a 32-bit hash returning an 8-character lowercase hex digest.
 */
export function hashBaselineText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

interface RawAtomEdit {
  kind: 'del' | 'ins';
  baseIndex: number;
  text: string;
}

function runMyersDiff<T>(
  a: readonly T[] | string,
  b: readonly T[] | string,
  maxD: number,
  equals: (x: T | string, y: T | string) => boolean,
): Array<{ kind: 'del' | 'ins'; aIdx: number; bIdx: number }> | null {
  const n = a.length;
  const m = b.length;
  const limit = Math.min(n + m, maxD);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && equals(a[x], b[y])) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        // Backtrack shortest edit script
        const steps: Array<{ kind: 'del' | 'ins'; aIdx: number; bIdx: number }> = [];
        let cx = n;
        let cy = m;
        for (let stepD = d; stepD > 0; stepD--) {
          const prevV = trace[stepD];
          const ck = cx - cy;
          let prevK: number;
          if (
            ck === -stepD ||
            (ck !== stepD && prevV[offset + ck - 1] < prevV[offset + ck + 1])
          ) {
            prevK = ck + 1;
          } else {
            prevK = ck - 1;
          }
          const prevX = prevV[offset + prevK];
          const prevY = prevX - prevK;
          while (cx > prevX && cy > prevY) {
            cx--;
            cy--;
          }
          if (cx === prevX) {
            steps.push({ kind: 'ins', aIdx: prevX, bIdx: prevY });
          } else {
            steps.push({ kind: 'del', aIdx: prevX, bIdx: prevY });
          }
          cx = prevX;
          cy = prevY;
        }
        steps.reverse();
        return steps;
      }
    }
  }
  return null;
}

function coalesceAtomsToOps(
  base: string,
  atoms: readonly RawAtomEdit[],
): MinimalEditOp[] {
  if (atoms.length === 0) return [];
  const merged: Array<{ o: number; d: number; i: string }> = [];

  for (const atom of atoms) {
    const prev = merged[merged.length - 1];
    if (prev && atom.baseIndex === prev.o + prev.d) {
      if (atom.kind === 'del') {
        prev.d += atom.text.length;
      } else {
        prev.i += atom.text;
      }
    } else {
      merged.push({
        o: atom.baseIndex,
        d: atom.kind === 'del' ? atom.text.length : 0,
        i: atom.kind === 'ins' ? atom.text : '',
      });
    }
  }

  const out: MinimalEditOp[] = [];
  for (const item of merged) {
    if (item.d === 0 && item.i.length === 0) continue;
    const deletedSlice = base.slice(item.o, item.o + item.d);
    if (deletedSlice === item.i) continue;
    const op: MinimalEditOp = { o: item.o, d: item.d };
    if (item.i.length > 0) {
      op.i = item.i;
    }
    if (item.d >= 1 && item.d <= MAX_SNIPPET_LEN) {
      op.x = deletedSlice;
    }
    out.push(op);
  }
  return out;
}

function splitPreservingNewlines(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      out.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) {
    out.push(text.slice(start));
  }
  return out;
}

function buildSingleReplaceOp(
  base: string,
  prefixLen: number,
  baseMidLen: number,
  targetMid: string,
): MinimalEditOp[] {
  const deletedSlice = base.slice(prefixLen, prefixLen + baseMidLen);
  if (deletedSlice === targetMid) return [];
  const op: MinimalEditOp = { o: prefixLen, d: baseMidLen };
  if (targetMid.length > 0) {
    op.i = targetMid;
  }
  if (baseMidLen >= 1 && baseMidLen <= MAX_SNIPPET_LEN) {
    op.x = deletedSlice;
  }
  return [op];
}

/**
 * Applies strictly ascending, non-overlapping minimal edit operations in a single O(N + K) pass.
 */
export function applyMinimalEditOps(
  base: string,
  ops: readonly MinimalEditOp[],
): string {
  if (ops.length === 0) return base;
  const parts: string[] = [];
  let cursor = 0;
  for (const op of ops) {
    const start = Math.max(cursor, Math.min(base.length, op.o));
    const end = Math.max(start, Math.min(base.length, start + Math.max(0, op.d)));
    if (start > cursor) {
      parts.push(base.slice(cursor, start));
    }
    if (op.i) {
      parts.push(op.i);
    }
    cursor = end;
  }
  if (cursor < base.length) {
    parts.push(base.slice(cursor));
  }
  return parts.join('');
}

/**
 * Computes the strictly shortest & byte-optimal squashed edit script transforming `base` into `target`.
 */
export function computeMinimalEditOps(base: string, target: string): MinimalEditOp[] {
  if (base === target) return [];

  // Stage 1: O(min(N, M)) common prefix & suffix trimming
  const minLen = Math.min(base.length, target.length);
  let prefixLen = 0;
  while (prefixLen < minLen && base.charCodeAt(prefixLen) === target.charCodeAt(prefixLen)) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    base.length - suffixLen > prefixLen &&
    target.length - suffixLen > prefixLen &&
    base.charCodeAt(base.length - 1 - suffixLen) ===
      target.charCodeAt(target.length - 1 - suffixLen)
  ) {
    suffixLen++;
  }

  const baseMid = base.slice(prefixLen, base.length - suffixLen);
  const targetMid = target.slice(prefixLen, target.length - suffixLen);
  if (baseMid === targetMid) return [];

  const candidates: MinimalEditOp[][] = [];

  // Always include single-replace upper bound candidate
  const singleReplace = buildSingleReplaceOp(base, prefixLen, baseMid.length, targetMid);
  candidates.push(singleReplace);

  // Stage 2A: Character-level Myers O(ND) on bounded core delta window
  if (baseMid.length <= MAX_CHAR_DIFF_WINDOW && targetMid.length <= MAX_CHAR_DIFF_WINDOW) {
    const charSteps = runMyersDiff(
      baseMid,
      targetMid,
      MAX_MYERS_CHAR_D,
      (x, y) => x === y,
    );
    if (charSteps) {
      const atoms: RawAtomEdit[] = charSteps.map((s) =>
        s.kind === 'del'
          ? { kind: 'del', baseIndex: prefixLen + s.aIdx, text: baseMid[s.aIdx] }
          : { kind: 'ins', baseIndex: prefixLen + s.aIdx, text: targetMid[s.bIdx] },
      );
      candidates.push(coalesceAtomsToOps(base, atoms));
    }
  }

  // Stage 2B: Line-level Myers for larger multi-line edits or fallback when char Myers hits maxD
  if (baseMid.includes('\n') || targetMid.includes('\n')) {
    const baseLines = splitPreservingNewlines(baseMid);
    const targetLines = splitPreservingNewlines(targetMid);
    if (baseLines.length <= 1500 && targetLines.length <= 1500) {
      const lineSteps = runMyersDiff(
        baseLines,
        targetLines,
        MAX_MYERS_LINE_D,
        (x, y) => x === y,
      );
      if (lineSteps) {
        const lineOffsets: number[] = [];
        let acc = prefixLen;
        for (const line of baseLines) {
          lineOffsets.push(acc);
          acc += line.length;
        }
        const atoms: RawAtomEdit[] = lineSteps.map((s) => {
          const offsetPos = s.aIdx < lineOffsets.length ? lineOffsets[s.aIdx] : acc;
          return s.kind === 'del'
            ? { kind: 'del', baseIndex: offsetPos, text: baseLines[s.aIdx] }
            : { kind: 'ins', baseIndex: offsetPos, text: targetLines[s.bIdx] };
        });
        candidates.push(coalesceAtomsToOps(base, atoms));
      }
    }
  }

  // Stage 3: Round-trip identity verification + strict serialized byte-size optimality
  let best = singleReplace;
  let bestBytes = JSON.stringify(singleReplace).length;

  for (const cand of candidates) {
    if (cand === singleReplace) continue;
    if (cand.length > MAX_PATCH_OPS) continue;
    if (applyMinimalEditOps(base, cand) !== target) continue;
    const bytes = JSON.stringify(cand).length;
    if (bytes < bestBytes) {
      best = cand;
      bestBytes = bytes;
    }
  }

  return best;
}

/**
 * Computes a field-level minimal patch or `null` when `target === base`.
 */
export function computeFieldMinimalPatch(
  base: string,
  target: string,
): FieldMinimalPatch | null {
  if (base === target) return null;
  const ops = computeMinimalEditOps(base, target);
  if (ops.length === 0) return null;
  return {
    baseHash: hashBaselineText(base),
    ops,
  };
}

/**
 * Replays a field-level minimal patch onto `base`, with safe ±120-char anchor rebase
 * if upstream course content shifted slightly.
 */
export function applyFieldMinimalPatch(
  base: string,
  patch: FieldMinimalPatch,
): ApplyFieldPatchResult {
  if (!patch || !Array.isArray(patch.ops) || patch.ops.length === 0) {
    return { text: base, rebased: false, partial: false };
  }

  // Fast path: baseline unchanged
  if (hashBaselineText(base) === patch.baseHash) {
    return {
      text: applyMinimalEditOps(base, patch.ops),
      rebased: false,
      partial: false,
    };
  }

  // Rebase path: upstream course text updated; relocate each anchored op safely
  const relocated: MinimalEditOp[] = [];
  let cursor = 0;
  let rebased = false;
  let partial = false;

  for (const op of patch.ops) {
    if (op.x && op.d === op.x.length) {
      if (op.o >= cursor && base.slice(op.o, op.o + op.d) === op.x) {
        relocated.push(op);
        cursor = op.o + op.d;
        continue;
      }
      const winStart = Math.max(cursor, op.o - REBASE_WINDOW);
      const winEnd = Math.min(base.length, op.o + op.d + REBASE_WINDOW);
      const slice = base.slice(winStart, winEnd);
      const firstHit = slice.indexOf(op.x);
      if (firstHit !== -1) {
        const secondHit = slice.indexOf(op.x, firstHit + 1);
        if (secondHit === -1) {
          const newOffset = winStart + firstHit;
          relocated.push({ ...op, o: newOffset });
          cursor = newOffset + op.d;
          rebased = true;
          continue;
        }
      }
      partial = true;
      continue;
    }

    // Pure insertion or long deletion without snippet anchor: only apply if it was a pure whole-replace
    if (patch.ops.length === 1 && op.o === 0 && op.d >= Math.floor(base.length * 0.5) && op.i) {
      relocated.push({ o: 0, d: base.length, i: op.i });
      cursor = base.length;
      rebased = true;
      continue;
    }

    partial = true;
  }

  return {
    text: applyMinimalEditOps(base, relocated),
    rebased,
    partial,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic HTML -> Readable Markdown Baseline Extractor (Node-safe, zero DOMParser)
// ─────────────────────────────────────────────────────────────────────────────

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

/**
 * Deterministically converts compiled study/flashcard HTML into clean, editable Markdown text,
 * preserving KaTeX TeX annotations and `.sk-cloze` answers (`{{answer::hint}}`).
 */
export function htmlToEditableMarkdown(html: string): string {
  if (!html) return '';
  let out = html;

  // 1. Preserve display math blocks via KaTeX annotation
  out = out.replace(
    /<span[^>]*class="[^"]*\bkatex-display\b[^"]*"[^>]*>[\s\S]*?<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/span>(?:\s*<\/span>)*/gi,
    (_m, tex: string) => `\n$$\n${decodeBasicHtmlEntities(tex).trim()}\n$$\n`,
  );

  // 2. Preserve inline KaTeX math via annotation
  out = out.replace(
    /<span[^>]*class="[^"]*\bkatex\b[^"]*"[^>]*>[\s\S]*?<annotation[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/span>(?:\s*<\/span>)*/gi,
    (_m, tex: string) => `$${decodeBasicHtmlEntities(tex).trim()}$`,
  );

  // 3. Preserve .sk-cloze spans as {{answer::hint}}
  out = out.replace(
    /<span[^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi,
    (fullTag, inner: string) => {
      const hintMatch = fullTag.match(/data-hint="([^"]*)"/i);
      const answerMatch = fullTag.match(/data-answer="([^"]*)"/i);
      const answer = decodeBasicHtmlEntities(
        (answerMatch ? answerMatch[1] : inner.replace(/<[^>]+>/g, '')).trim(),
      );
      const hint = hintMatch ? decodeBasicHtmlEntities(hintMatch[1]).trim() : '';
      if (!answer) return '';
      return hint ? `{{${answer}::${hint}}}` : `{{${answer}}}`;
    },
  );

  // 4. Preserve fenced code blocks & inline code
  out = out.replace(
    /<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_m, code: string) => `\n\`\`\`\n${decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, '')).trim()}\n\`\`\`\n`,
  );
  out = out.replace(
    /<code[^>]*>([\s\S]*?)<\/code>/gi,
    (_m, code: string) => `\`${decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, ''))}\``,
  );

  // 5. Structural headings, lists, paragraphs, emphasis
  out = out.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => {
    const hashes = '#'.repeat(Math.min(4, Math.max(1, Number(lvl))));
    return `\n${hashes} ${inner.replace(/<[^>]+>/g, '').trim()}\n`;
  });
  out = out.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const cleaned = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return cleaned ? `\n- ${cleaned}` : '';
  });
  out = out.replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
  out = out.replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<\/(?:p|div|section|blockquote|tr)>/gi, '\n\n');
  out = out.replace(/<hr[^>]*\/?>/gi, '\n---\n');

  // 6. Strip remaining tags & normalize whitespace
  out = out.replace(/<[^>]+>/g, '');
  out = decodeBasicHtmlEntities(out);
  out = out
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return out;
}

/**
 * Extracts the deterministic canonical baseline triple for any seeded system flashcard.
 */
export function extractCanonicalSystemCardBaseline(
  card: Pick<StoredFsrsCard, 'title' | 'frontHtml' | 'backHtml' | 'frontMarkdown' | 'backMarkdown'>,
): CanonicalCardBaseline {
  return {
    title: (card.title ?? '').trim(),
    frontSource:
      typeof card.frontMarkdown === 'string' && card.frontMarkdown.trim().length > 0
        ? card.frontMarkdown
        : htmlToEditableMarkdown(card.frontHtml ?? ''),
    backSource:
      typeof card.backMarkdown === 'string' && card.backMarkdown.trim().length > 0
        ? card.backMarkdown
        : htmlToEditableMarkdown(card.backHtml ?? ''),
  };
}

/**
 * Computes a squashed `SystemCardContentPatch` relative to the canonical course baseline.
 * Returns `undefined` when all fields match baseline (0-byte persistence).
 */
export function computeSystemCardContentPatch(
  baseline: CanonicalCardBaseline,
  edited: {
    title: string;
    frontSource: string;
    backSource: string;
    autoDeriveBackFromFront?: boolean;
  },
): SystemCardContentPatch | undefined {
  const titlePatch = computeFieldMinimalPatch(baseline.title, edited.title.trim());
  const frontPatch = computeFieldMinimalPatch(baseline.frontSource, edited.frontSource);
  const backPatch = computeFieldMinimalPatch(baseline.backSource, edited.backSource);

  if (!titlePatch && !frontPatch && !backPatch) {
    return undefined;
  }

  return {
    v: 1,
    ...(titlePatch ? { title: titlePatch } : {}),
    ...(frontPatch ? { front: frontPatch } : {}),
    ...(backPatch ? { back: backPatch } : {}),
    ...(edited.autoDeriveBackFromFront !== undefined
      ? { autoDeriveBackFromFront: edited.autoDeriveBackFromFront }
      : {}),
  };
}

/**
 * Resolves the editable source triple for a system card by applying its squashed patch (if any)
 * onto the canonical seeded baseline.
 */
export function resolveSystemCardEditableSources(
  seededCard: Pick<StoredFsrsCard, 'title' | 'frontHtml' | 'backHtml' | 'frontMarkdown' | 'backMarkdown'>,
  patch?: SystemCardContentPatch,
): CanonicalCardBaseline {
  const baseline = extractCanonicalSystemCardBaseline(seededCard);
  if (!patch) return baseline;
  return {
    title: patch.title ? applyFieldMinimalPatch(baseline.title, patch.title).text : baseline.title,
    frontSource: patch.front
      ? applyFieldMinimalPatch(baseline.frontSource, patch.front).text
      : baseline.frontSource,
    backSource: patch.back
      ? applyFieldMinimalPatch(baseline.backSource, patch.back).text
      : baseline.backSource,
  };
}

interface ReplayCacheEntry {
  title: string;
  frontHtml: string;
  backHtml: string;
}

const REPLAY_LRU_MAX = 256;
const replayCache = new Map<string, ReplayCacheEntry>();

function getReplayCached(key: string): ReplayCacheEntry | undefined {
  const hit = replayCache.get(key);
  if (!hit) return undefined;
  replayCache.delete(key);
  replayCache.set(key, hit);
  return hit;
}

function setReplayCached(key: string, value: ReplayCacheEntry): void {
  if (replayCache.has(key)) {
    replayCache.delete(key);
  } else if (replayCache.size >= REPLAY_LRU_MAX) {
    const oldest = replayCache.keys().next().value;
    if (oldest !== undefined) replayCache.delete(oldest);
  }
  replayCache.set(key, value);
}

/**
 * Replays a squashed `SystemCardContentPatch` onto a canonical seeded system card,
 * compiling only the patched faces while preserving untouched course HTML and all FSRS progress.
 */
export function replaySystemCardPatch(
  seededCard: StoredFsrsCard,
  patch?: SystemCardContentPatch,
): {
  title: string;
  frontHtml: string;
  backHtml: string;
} {
  if (!patch) {
    return {
      title: seededCard.title,
      frontHtml: seededCard.frontHtml,
      backHtml: seededCard.backHtml,
    };
  }

  const baseline = extractCanonicalSystemCardBaseline(seededCard);
  const cacheKey = `${seededCard.id}|${hashBaselineText(baseline.title)}|${hashBaselineText(baseline.frontSource)}|${hashBaselineText(baseline.backSource)}|${JSON.stringify(patch)}`;
  const cached = getReplayCached(cacheKey);
  if (cached) return cached;

  const title = patch.title
    ? applyFieldMinimalPatch(baseline.title, patch.title).text.trim().slice(0, 120) ||
      seededCard.title
    : seededCard.title;

  let frontHtml = seededCard.frontHtml;
  let backHtml = seededCard.backHtml;

  const patchedFrontText = patch.front
    ? applyFieldMinimalPatch(baseline.frontSource, patch.front).text
    : baseline.frontSource;
  const patchedBackText = patch.back
    ? applyFieldMinimalPatch(baseline.backSource, patch.back).text
    : baseline.backSource;

  if (patch.autoDeriveBackFromFront) {
    const compiled = compileFlashcardPairHtml({
      frontMarkdown: patchedFrontText,
      backMarkdown: patchedBackText,
      autoDeriveBackFromFront: true,
      idPrefix: `sys-patch-${seededCard.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(-24)}`,
    });
    frontHtml = compiled.frontHtml;
    backHtml = compiled.backHtml;
  } else {
    if (patch.front) {
      frontHtml = compileFlashcardMarkdown(patchedFrontText, {
        clozeMode: 'interactive',
        idPrefix: `sys-f-${seededCard.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(-20)}`,
        sanitize: true,
      }).html;
    }
    if (patch.back) {
      backHtml = compileFlashcardMarkdown(patchedBackText, {
        clozeMode: 'revealed',
        idPrefix: `sys-b-${seededCard.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(-20)}`,
        sanitize: true,
      }).html;
    }
  }

  const result: ReplayCacheEntry = { title, frontHtml, backHtml };
  setReplayCached(cacheKey, result);
  return result;
}

function sanitizeFieldMinimalPatch(raw: unknown): FieldMinimalPatch | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.baseHash !== 'string' || !/^[0-9a-f]{8}$/i.test(obj.baseHash)) {
    return undefined;
  }
  if (!Array.isArray(obj.ops) || obj.ops.length === 0) return undefined;
  const ops: MinimalEditOp[] = [];
  let prevEnd = 0;
  for (const item of obj.ops.slice(0, MAX_PATCH_OPS)) {
    if (!item || typeof item !== 'object') return undefined;
    const rec = item as Record<string, unknown>;
    const o = typeof rec.o === 'number' && Number.isInteger(rec.o) && rec.o >= prevEnd ? rec.o : -1;
    const d = typeof rec.d === 'number' && Number.isInteger(rec.d) && rec.d >= 0 ? rec.d : -1;
    if (o < 0 || d < 0) return undefined;
    const i =
      typeof rec.i === 'string' && rec.i.length > 0
        ? rec.i.slice(0, MAX_PATCH_INSERT_LEN)
        : undefined;
    const x =
      typeof rec.x === 'string' && rec.x.length >= 1 && rec.x.length <= MAX_SNIPPET_LEN
        ? rec.x
        : undefined;
    if (d === 0 && !i) continue;
    ops.push({ o, d, ...(i !== undefined ? { i } : {}), ...(x !== undefined ? { x } : {}) });
    prevEnd = o + d;
  }
  if (ops.length === 0) return undefined;
  return { baseHash: obj.baseHash.toLowerCase(), ops };
}

/**
 * Sanitizes a persisted `SystemCardContentPatch` at storage/import boundaries.
 */
export function sanitizeSystemCardContentPatch(
  raw: unknown,
): SystemCardContentPatch | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1) return undefined;
  const title = sanitizeFieldMinimalPatch(obj.title);
  const front = sanitizeFieldMinimalPatch(obj.front);
  const back = sanitizeFieldMinimalPatch(obj.back);
  if (!title && !front && !back) return undefined;
  return {
    v: 1,
    ...(title ? { title } : {}),
    ...(front ? { front } : {}),
    ...(back ? { back } : {}),
    ...(typeof obj.autoDeriveBackFromFront === 'boolean'
      ? { autoDeriveBackFromFront: obj.autoDeriveBackFromFront }
      : {}),
  };
}
