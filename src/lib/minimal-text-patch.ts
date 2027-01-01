/**
 * Minimal-Edit-Script Overlay Engine for System Flashcards (`specs/04b-system-card-minimal-patch-overlay.md`).
 *
 * Hardened Guarantees (v4.8.4+):
 * 1. State-Diff Squashing: always computes the minimal edit script between immutable course baseline
 *    and the latest final text, never appending replay logs across successive edits.
 *    Example: "ABCDEF" -> "ABBBEF" -> "ABCBEF" squashes strictly to 1 op (D -> B).
 *    Reverting to baseline yields `ops = []` and clears `contentPatch` to `undefined` (0 bytes).
 * 2. Surrogate-Pair Safe Code-Point Diffing: both Stage 1 prefix/suffix trimming and Stage 2A Myers
 *    operate on intact Unicode code-point boundaries, never splitting UTF-16 surrogate pairs
 *    (Emoji / Unicode math symbols like 📌, 🔥, ℝ, 𝑥) into lone surrogates.
 * 3. High-Confidence Context & Dual-End Anchoring:
 *    - Pure insertions (`d === 0`) and short deletions (`1 <= d < 4`) carry surrogate-safe left/right
 *      context anchors (`lc`, `rc` <= 12 code units) and enforce a minimum anchor confidence threshold
 *      (>= 4 code units) to prevent false-unique mis-grafts on single letters or punctuation.
 *    - Long deletions (`d > 24`) carry dual-end anchors (`x` head <= 12 + `xt` tail <= 12) AND full
 *      deleted-slice 32-bit FNV-1a hash (`xh`) so shortened upstream sentences never cause over-deletion.
 * 4. Monotonic Non-Overlapping Rebase: maintains a strictly monotonic cursor `lastEnd` so every
 *    relocated op is bounded to `[Math.max(lastEnd, origO - 120), Math.min(base.length - d, origO + 120)]`;
 *    ambiguous, low-confidence, or overlapping ops fail safely as explicit conflicts (`partial: true`,
 *    `conflictCount > 0`) rather than corrupting text.
 * 5. Pure, deterministic, zero external dependencies, Strict-CSP & Node-safe (zero DOMParser).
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
  /**
   * Deleted baseline snippet anchor:
   * - When `1 <= d <= 24`: exact deleted baseline text.
   * - When `d > 24`: head snippet (<= 12 code units, surrogate-safe), paired with `xt` and `xh`.
   */
  x?: string;
  /** When `d > 24`: tail snippet (<= 12 code units, surrogate-safe) of the deleted baseline slice. */
  xt?: string;
  /** When `d > 24`: 8-char FNV-1a 32-bit hash of the exact deleted baseline slice. */
  xh?: string;
  /**
   * Optional left context anchor (<= 12 code units before `o`, surrogate-safe),
   * recorded when `d < 4` (pure insertions and short deletions) for high-confidence rebase.
   */
  lc?: string;
  /**
   * Optional right context anchor (<= 12 code units after `o + d`, surrogate-safe),
   * recorded when `d < 4` (pure insertions and short deletions) for high-confidence rebase.
   */
  rc?: string;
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
  /** Count of edit ops safely skipped due to rebase conflict, overlap, or low anchor confidence. */
  conflictCount: number;
}

const MAX_CHAR_DIFF_WINDOW = 4096;
const MAX_MYERS_CHAR_D = 512;
const MAX_MYERS_LINE_D = 256;
const MAX_SNIPPET_LEN = 24;
const DUAL_END_ANCHOR_LEN = 12;
const CONTEXT_ANCHOR_LEN = 12;
const MIN_STANDALONE_ANCHOR_LEN = 4;
const REBASE_WINDOW = 120;
const MAX_PATCH_OPS = 512;
const MAX_PATCH_INSERT_LEN = 12_000;

// ─────────────────────────────────────────────────────────────────────────────
// UTF-16 Surrogate-Pair Boundary Helpers
// ─────────────────────────────────────────────────────────────────────────────

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Returns true if `text` contains any unpaired UTF-16 surrogate code unit.
 */
export function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isHighSurrogate(code)) {
      if (i + 1 < text.length && isLowSurrogate(text.charCodeAt(i + 1))) {
        i++;
      } else {
        return true;
      }
    } else if (isLowSurrogate(code)) {
      return true;
    }
  }
  return false;
}

/**
 * Takes at most `maxUnits` UTF-16 code units from the start of `text` without splitting a surrogate pair.
 */
function sliceSafePrefix(text: string, maxUnits: number): string {
  if (maxUnits <= 0 || text.length === 0) return '';
  if (text.length <= maxUnits) return text;
  let end = maxUnits;
  if (
    end > 0 &&
    end < text.length &&
    isHighSurrogate(text.charCodeAt(end - 1)) &&
    isLowSurrogate(text.charCodeAt(end))
  ) {
    end--;
  }
  return text.slice(0, end);
}

/**
 * Takes at most `maxUnits` UTF-16 code units from the end of `text` without splitting a surrogate pair.
 */
function sliceSafeSuffix(text: string, maxUnits: number): string {
  if (maxUnits <= 0 || text.length === 0) return '';
  if (text.length <= maxUnits) return text;
  let start = text.length - maxUnits;
  if (
    start > 0 &&
    isHighSurrogate(text.charCodeAt(start - 1)) &&
    isLowSurrogate(text.charCodeAt(start))
  ) {
    start++;
  }
  return text.slice(start);
}

/**
 * Splits a string into atomic Unicode code-point units (keeping surrogate pairs intact)
 * along with each unit's exact UTF-16 start offset relative to `baseOffset`.
 */
function splitCodePointUnits(
  text: string,
  baseOffset: number,
): { units: string[]; offsets: number[]; endOffset: number } {
  const units: string[] = [];
  const offsets: number[] = [];
  let i = 0;
  while (i < text.length) {
    offsets.push(baseOffset + i);
    const code = text.charCodeAt(i);
    if (isHighSurrogate(code) && i + 1 < text.length && isLowSurrogate(text.charCodeAt(i + 1))) {
      units.push(text.slice(i, i + 2));
      i += 2;
    } else {
      units.push(text[i]);
      i += 1;
    }
  }
  return { units, offsets, endOffset: baseOffset + text.length };
}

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

/**
 * Attaches high-confidence rebase anchors to a normalized edit op:
 * - `d === 0` or `1 <= d < 4`: attaches surrogate-safe `lc` (left <=12) and `rc` (right <=12)
 *   alongside `x` (when `d > 0`).
 * - `4 <= d <= 24`: exact deleted snippet `x`.
 * - `d > 24`: dual-end anchors (`x` head <=12, `xt` tail <=12) + full deleted-slice hash `xh`.
 */
function buildAnchoredOp(base: string, o: number, d: number, inserted: string): MinimalEditOp | null {
  if (d === 0 && inserted.length === 0) return null;
  const deletedSlice = base.slice(o, o + d);
  if (deletedSlice === inserted) return null;

  const op: MinimalEditOp = { o, d };
  if (inserted.length > 0) {
    op.i = inserted;
  }

  if (d >= 1 && d <= MAX_SNIPPET_LEN) {
    op.x = deletedSlice;
  } else if (d > MAX_SNIPPET_LEN) {
    const head = sliceSafePrefix(deletedSlice, DUAL_END_ANCHOR_LEN);
    const tail = sliceSafeSuffix(deletedSlice, DUAL_END_ANCHOR_LEN);
    if (head.length > 0) op.x = head;
    if (tail.length > 0) op.xt = tail;
    op.xh = hashBaselineText(deletedSlice);
  }

  if (d < MIN_STANDALONE_ANCHOR_LEN) {
    const leftRaw = base.slice(Math.max(0, o - CONTEXT_ANCHOR_LEN - 1), o);
    const rightRaw = base.slice(o + d, Math.min(base.length, o + d + CONTEXT_ANCHOR_LEN + 1));
    const lc = sliceSafeSuffix(leftRaw, CONTEXT_ANCHOR_LEN);
    const rc = sliceSafePrefix(rightRaw, CONTEXT_ANCHOR_LEN);
    if (lc.length > 0) op.lc = lc;
    if (rc.length > 0) op.rc = rc;
  }

  return op;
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
    const anchored = buildAnchoredOp(base, item.o, item.d, item.i);
    if (anchored) out.push(anchored);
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
  const op = buildAnchoredOp(base, prefixLen, baseMidLen, targetMid);
  return op ? [op] : [];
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
 * Guarantees intact UTF-16 surrogate-pair boundaries across Stage 1 and Stage 2.
 */
export function computeMinimalEditOps(base: string, target: string): MinimalEditOp[] {
  if (base === target) return [];

  // Stage 1: O(min(N, M)) common prefix & suffix trimming with UTF-16 surrogate-pair alignment
  const minLen = Math.min(base.length, target.length);
  let prefixLen = 0;
  while (prefixLen < minLen && base.charCodeAt(prefixLen) === target.charCodeAt(prefixLen)) {
    prefixLen++;
  }
  if (
    prefixLen > 0 &&
    ((prefixLen < base.length &&
      isHighSurrogate(base.charCodeAt(prefixLen - 1)) &&
      isLowSurrogate(base.charCodeAt(prefixLen))) ||
      (prefixLen < target.length &&
        isHighSurrogate(target.charCodeAt(prefixLen - 1)) &&
        isLowSurrogate(target.charCodeAt(prefixLen))))
  ) {
    prefixLen--;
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
  if (
    suffixLen > 0 &&
    ((base.length - suffixLen > prefixLen &&
      isHighSurrogate(base.charCodeAt(base.length - suffixLen - 1)) &&
      isLowSurrogate(base.charCodeAt(base.length - suffixLen))) ||
      (target.length - suffixLen > prefixLen &&
        isHighSurrogate(target.charCodeAt(target.length - suffixLen - 1)) &&
        isLowSurrogate(target.charCodeAt(target.length - suffixLen))))
  ) {
    suffixLen--;
  }

  const baseMid = base.slice(prefixLen, base.length - suffixLen);
  const targetMid = target.slice(prefixLen, target.length - suffixLen);
  if (baseMid === targetMid) return [];

  const candidates: MinimalEditOp[][] = [];

  // Always include single-replace upper bound candidate
  const singleReplace = buildSingleReplaceOp(base, prefixLen, baseMid.length, targetMid);
  candidates.push(singleReplace);

  // Stage 2A: Surrogate-safe Unicode code-point Myers O(ND) on bounded core delta window
  if (baseMid.length <= MAX_CHAR_DIFF_WINDOW && targetMid.length <= MAX_CHAR_DIFF_WINDOW) {
    const baseUnits = splitCodePointUnits(baseMid, prefixLen);
    const targetUnits = splitCodePointUnits(targetMid, prefixLen);
    const charSteps = runMyersDiff(
      baseUnits.units,
      targetUnits.units,
      MAX_MYERS_CHAR_D,
      (x, y) => x === y,
    );
    if (charSteps) {
      const atoms: RawAtomEdit[] = charSteps.map((s) => {
        const offsetPos =
          s.aIdx < baseUnits.offsets.length ? baseUnits.offsets[s.aIdx] : baseUnits.endOffset;
        return s.kind === 'del'
          ? { kind: 'del', baseIndex: offsetPos, text: baseUnits.units[s.aIdx] }
          : { kind: 'ins', baseIndex: offsetPos, text: targetUnits.units[s.bIdx] };
      });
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

  // Stage 3: Round-trip identity verification + sparse-edit preservation with strict byte-size upper bound
  let best = singleReplace;
  let bestBytes = JSON.stringify(singleReplace).length;
  const singlePayloadCost = baseMid.length + targetMid.length;

  const computePayloadCost = (ops: readonly MinimalEditOp[]): number => {
    let total = 0;
    for (const op of ops) {
      total += op.d + (op.i?.length ?? 0);
    }
    return total;
  };

  for (const cand of candidates) {
    if (cand === singleReplace) continue;
    if (cand.length > MAX_PATCH_OPS) continue;
    if (applyMinimalEditOps(base, cand) !== target) continue;
    const bytes = JSON.stringify(cand).length;
    const payloadCost = computePayloadCost(cand);
    const isSparseLocalizedEdit =
      cand.length <= 4 &&
      singlePayloadCost >= 40 &&
      payloadCost * 2 <= singlePayloadCost &&
      bytes <= bestBytes + 128;

    if (bytes < bestBytes || isSparseLocalizedEdit) {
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

// ─────────────────────────────────────────────────────────────────────────────
// High-Confidence Monotonic Rebase Engine (Stage 4)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Searches `base` for a strictly unique occurrence of `needle` whose resolved edit start offset
 * `hit + targetDelta` falls within `[minTargetO, maxTargetO]`.
 * Returns `null` if zero or >= 2 valid occurrences exist.
 */
function findUniqueAnchoredOffset(
  base: string,
  needle: string,
  minTargetO: number,
  maxTargetO: number,
  targetDelta: number,
): number | null {
  if (!needle || minTargetO > maxTargetO) return null;
  const minHit = Math.max(0, minTargetO - targetDelta);
  const maxHit = Math.min(base.length - needle.length, maxTargetO - targetDelta);
  if (minHit > maxHit) return null;

  const firstHit = base.indexOf(needle, minHit);
  if (firstHit === -1 || firstHit > maxHit) return null;

  const secondHit = base.indexOf(needle, firstHit + 1);
  if (secondHit !== -1 && secondHit <= maxHit) return null;

  const resolvedO = firstHit + targetDelta;
  if (resolvedO < minTargetO || resolvedO > maxTargetO) return null;
  return resolvedO;
}

/**
 * Checks whether an exact dual-end + hash long-deletion (`d > 24`) matches `base` at `pos`.
 */
function matchesLongDeletionAt(base: string, pos: number, op: MinimalEditOp): boolean {
  if (pos < 0 || pos + op.d > base.length) return false;
  if (!op.x || !op.xt) return false;
  const candidate = base.slice(pos, pos + op.d);
  if (!candidate.startsWith(op.x) || !candidate.endsWith(op.xt)) return false;
  if (op.xh && hashBaselineText(candidate) !== op.xh) return false;
  return true;
}

/**
 * Resolves a safe monotonic offset `newO >= lastEnd` for a single `op` during rebase.
 * Returns `null` when the op cannot be verified with sufficient confidence (triggers conflict).
 */
function relocateOpMonotonic(
  base: string,
  op: MinimalEditOp,
  lastEnd: number,
): { newO: number; shifted: boolean } | null {
  const minTargetO = Math.max(lastEnd, op.o - REBASE_WINDOW);
  const maxTargetO = Math.min(base.length - op.d, op.o + REBASE_WINDOW);
  if (minTargetO > maxTargetO) return null;

  const lc = op.lc ?? '';
  const rc = op.rc ?? '';

  // Case A: Pure Insertion (`d === 0`) — anchor strictly via `lc` / `rc` context
  if (op.d === 0) {
    if (!lc && !rc) return null;

    // A1: In-place exact context verification (both sides if present)
    if (op.o >= minTargetO && op.o <= maxTargetO) {
      const leftOk = !lc || (op.o >= lc.length && base.slice(op.o - lc.length, op.o) === lc);
      const rightOk = !rc || base.slice(op.o, op.o + rc.length) === rc;
      const anchorLen = lc.length + rc.length;
      const boundaryExact =
        (!lc && op.o === 0 && rc.length >= 1) ||
        (!rc && op.o === base.length && lc.length >= 1);
      if (leftOk && rightOk && (anchorLen >= MIN_STANDALONE_ANCHOR_LEN || boundaryExact)) {
        return { newO: op.o, shifted: false };
      }
    }

    // A2: Combined dual-context drift search (`lc + rc`), requires >= 4 code units
    const combined = lc + rc;
    if (combined.length >= MIN_STANDALONE_ANCHOR_LEN) {
      const hitO = findUniqueAnchoredOffset(base, combined, minTargetO, maxTargetO, lc.length);
      if (hitO !== null) {
        return { newO: hitO, shifted: hitO !== op.o };
      }
    }

    // A3: Single-side fallback only when that single side alone meets confidence >= 4 code units,
    // and never disagrees with the opposite side if both match somewhere
    const leftHit =
      lc.length >= MIN_STANDALONE_ANCHOR_LEN
        ? findUniqueAnchoredOffset(base, lc, minTargetO, maxTargetO, lc.length)
        : null;
    const rightHit =
      rc.length >= MIN_STANDALONE_ANCHOR_LEN
        ? findUniqueAnchoredOffset(base, rc, minTargetO, maxTargetO, 0)
        : null;

    if (leftHit !== null && rightHit !== null) {
      if (leftHit === rightHit) return { newO: leftHit, shifted: leftHit !== op.o };
      return null; // Conflicting left vs right drift -> reject safely
    }
    if (leftHit !== null) return { newO: leftHit, shifted: leftHit !== op.o };
    if (rightHit !== null) return { newO: rightHit, shifted: rightHit !== op.o };
    return null;
  }

  // Case B: Short Deletion / Replacement (`1 <= d < 4`) — NEVER bare-search `x`; require context!
  if (op.d < MIN_STANDALONE_ANCHOR_LEN) {
    if (!op.x || op.x.length !== op.d) return null;

    // B1: In-place exact verification with surrounding context
    if (op.o >= minTargetO && op.o <= maxTargetO) {
      const targetOk = base.slice(op.o, op.o + op.d) === op.x;
      const leftOk = !lc || (op.o >= lc.length && base.slice(op.o - lc.length, op.o) === lc);
      const rightOk =
        !rc || base.slice(op.o + op.d, op.o + op.d + rc.length) === rc;
      const hasContext = lc.length + rc.length > 0;
      if (
        targetOk &&
        leftOk &&
        rightOk &&
        hasContext &&
        lc.length + op.x.length + rc.length >= MIN_STANDALONE_ANCHOR_LEN
      ) {
        return { newO: op.o, shifted: false };
      }
    }

    // B2: Combined `lc + x + rc` drift search
    const fullNeedle = lc + op.x + rc;
    if (lc.length + rc.length > 0 && fullNeedle.length >= MIN_STANDALONE_ANCHOR_LEN) {
      const hitO = findUniqueAnchoredOffset(base, fullNeedle, minTargetO, maxTargetO, lc.length);
      if (hitO !== null) {
        return { newO: hitO, shifted: hitO !== op.o };
      }
    }

    // B3: One-sided context + deleted text fallback (each side must contribute >= 3 chars & total >= 4)
    const leftNeedle = lc + op.x;
    const rightNeedle = op.x + rc;
    const leftHit =
      lc.length >= 3 && leftNeedle.length >= MIN_STANDALONE_ANCHOR_LEN
        ? findUniqueAnchoredOffset(base, leftNeedle, minTargetO, maxTargetO, lc.length)
        : null;
    const rightHit =
      rc.length >= 3 && rightNeedle.length >= MIN_STANDALONE_ANCHOR_LEN
        ? findUniqueAnchoredOffset(base, rightNeedle, minTargetO, maxTargetO, 0)
        : null;

    if (leftHit !== null && rightHit !== null) {
      if (leftHit === rightHit) return { newO: leftHit, shifted: leftHit !== op.o };
      return null;
    }
    if (leftHit !== null) return { newO: leftHit, shifted: leftHit !== op.o };
    if (rightHit !== null) return { newO: rightHit, shifted: rightHit !== op.o };
    return null;
  }

  // Case C: Standard Deletion (`4 <= d <= 24`) — full deleted text `x` has >= 4 code units confidence
  if (op.d <= MAX_SNIPPET_LEN) {
    if (!op.x || op.x.length !== op.d) return null;

    // In-place fast check
    if (op.o >= minTargetO && op.o <= maxTargetO && base.slice(op.o, op.o + op.d) === op.x) {
      return { newO: op.o, shifted: false };
    }

    const hitO = findUniqueAnchoredOffset(base, op.x, minTargetO, maxTargetO, 0);
    if (hitO !== null) {
      return { newO: hitO, shifted: hitO !== op.o };
    }
    return null;
  }

  // Case D: Long Deletion (`d > 24`) — dual-end (`x` head + `xt` tail) + full slice hash `xh`
  if (!op.x || !op.xt) return null;

  // D1: In-place exact dual-end + hash verification
  if (op.o >= minTargetO && op.o <= maxTargetO && matchesLongDeletionAt(base, op.o, op)) {
    return { newO: op.o, shifted: false };
  }

  // D2: Scan all occurrences of head `op.x` in `[minTargetO, maxTargetO]` and filter by tail `xt` + hash `xh`
  let matchedPos: number | null = null;
  let searchPos = minTargetO;
  while (searchPos <= maxTargetO) {
    const idx = base.indexOf(op.x, searchPos);
    if (idx === -1 || idx > maxTargetO) break;
    if (matchesLongDeletionAt(base, idx, op)) {
      if (matchedPos !== null) {
        return null; // Ambiguous (>= 2 exact full matches in window) -> conflict
      }
      matchedPos = idx;
    }
    searchPos = idx + 1;
  }

  if (matchedPos !== null) {
    return { newO: matchedPos, shifted: matchedPos !== op.o };
  }
  return null;
}

/**
 * Replays a field-level minimal patch onto `base`, with monotonic non-overlapping
 * ±120-char high-confidence anchor rebase if upstream course content changed.
 */
export function applyFieldMinimalPatch(
  base: string,
  patch: FieldMinimalPatch,
): ApplyFieldPatchResult {
  if (!patch || !Array.isArray(patch.ops) || patch.ops.length === 0) {
    return { text: base, rebased: false, partial: false, conflictCount: 0 };
  }

  // Fast path: baseline unchanged
  if (hashBaselineText(base) === patch.baseHash) {
    return {
      text: applyMinimalEditOps(base, patch.ops),
      rebased: false,
      partial: false,
      conflictCount: 0,
    };
  }

  // Rebase path: upstream course text updated; enforce strictly monotonic `lastEnd` cursor
  const relocated: MinimalEditOp[] = [];
  let lastEnd = 0;
  let rebased = false;
  let conflictCount = 0;

  for (const op of patch.ops) {
    const loc = relocateOpMonotonic(base, op, lastEnd);
    if (loc) {
      relocated.push(loc.newO === op.o ? op : { ...op, o: loc.newO });
      lastEnd = loc.newO + op.d;
      if (loc.shifted) rebased = true;
    } else {
      conflictCount++;
    }
  }

  return {
    text: applyMinimalEditOps(base, relocated),
    rebased: rebased || (relocated.length > 0 && conflictCount === 0),
    partial: conflictCount > 0,
    conflictCount,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic HTML -> Readable Markdown Baseline Extractor (Node-safe, zero DOMParser)
// ─────────────────────────────────────────────────────────────────────────────

const VALID_STUDY_CLOZE_COLORS = new Set<string>(['red', 'yellow', 'green', 'blue', 'purple']);

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&amp;/gi, '&');
}

/**
 * Decodes HTML attribute values (`data-hint`, `data-answer`), safely resolving one extra layer
 * of entity escaping produced by Node fallback sanitization (`&amp;lt;` -> `&lt;` -> `<`).
 */
function decodeHtmlAttrEntities(raw: string): string {
  const once = decodeBasicHtmlEntities(raw);
  if (/&(?:lt|gt|quot|apos|#39|nbsp|amp|#\d+|#x[0-9a-f]+);/i.test(once) && /&amp;/i.test(raw)) {
    return decodeBasicHtmlEntities(once);
  }
  return once;
}

/**
 * Finds the matching closing `</tagName>` for an opening tag ending at `openTagEnd`,
 * tracking nesting depth for arbitrary nested elements of the same tag name in O(n).
 */
function findBalancedElementClose(
  html: string,
  tagName: string,
  openTagEnd: number,
): { innerEnd: number; closeEnd: number } | null {
  const lowerTag = tagName.toLowerCase();
  const tagRe = new RegExp(`<(\\/?)${lowerTag}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = openTagEnd;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    const full = match[0];
    const isClosing = match[1] === '/';
    const isSelfClosing = !isClosing && /\/\s*>$/.test(full);
    if (isSelfClosing) continue;
    if (isClosing) {
      depth -= 1;
      if (depth === 0) {
        return { innerEnd: match.index, closeEnd: tagRe.lastIndex };
      }
    } else {
      depth += 1;
    }
  }
  return null;
}

/**
 * Replaces balanced `<tagName ...>...</tagName>` blocks matching `openTagRe` without
 * premature closing on nested tags of the same type or swallowing outer closing tags.
 */
function replaceBalancedTagBlocks(
  html: string,
  tagName: string,
  openTagRe: RegExp,
  replacer: (openTag: string, innerHtml: string) => string,
): string {
  const flags = openTagRe.flags.includes('g') ? openTagRe.flags : `${openTagRe.flags}g`;
  const scanner = new RegExp(openTagRe.source, flags);
  let out = '';
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = scanner.exec(html)) !== null) {
    if (match.index < cursor) continue;
    const openTag = match[0];
    const openEnd = scanner.lastIndex;
    const closed = findBalancedElementClose(html, tagName, openEnd);
    if (!closed) {
      continue;
    }
    out += html.slice(cursor, match.index);
    const innerHtml = html.slice(openEnd, closed.innerEnd);
    out += replacer(openTag, innerHtml);
    cursor = closed.closeEnd;
    scanner.lastIndex = cursor;
  }

  if (cursor === 0) return html;
  out += html.slice(cursor);
  return out;
}

function extractKatexAnnotationTex(innerHtml: string): string | null {
  const exact = /<annotation\b[^>]*encoding="application\/x-tex"[^>]*>([\s\S]*?)<\/annotation>/i.exec(
    innerHtml,
  );
  if (exact) {
    const tex = decodeBasicHtmlEntities(exact[1]).trim();
    if (tex) return tex;
  }
  const fallback = /<annotation\b[^>]*>([\s\S]*?)<\/annotation>/i.exec(innerHtml);
  if (fallback) {
    const tex = decodeBasicHtmlEntities(fallback[1]).trim();
    if (tex) return tex;
  }
  return null;
}

function extractClozeColorFromOpenTag(openTag: string): string | undefined {
  const attrMatch = /\bdata-cloze-color="([^"]+)"/i.exec(openTag);
  if (attrMatch) {
    const cand = attrMatch[1].trim().toLowerCase();
    if (VALID_STUDY_CLOZE_COLORS.has(cand)) return cand;
  }
  const classMatch = /\bsk-cloze-hl-(red|yellow|green|blue|purple)\b/i.exec(openTag);
  if (classMatch) {
    const cand = classMatch[1].toLowerCase();
    if (VALID_STUDY_CLOZE_COLORS.has(cand)) return cand;
  }
  return undefined;
}

function formatInlineFragmentToMarkdown(fragment: string): string {
  let out = fragment;
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, code: string) => {
    const cleaned = decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, '')).trim();
    return cleaned ? `\`${cleaned}\`` : '';
  });
  out = out.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner: string) => {
    const cleaned = inner.trim();
    return cleaned ? `**${cleaned}**` : '';
  });
  out = out.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner: string) => {
    const cleaned = inner.trim();
    return cleaned ? `*${cleaned}*` : '';
  });
  out = out.replace(/<br\s*\/?>/gi, ' ');
  out = out.replace(/<[^>]+>/g, '');
  return decodeBasicHtmlEntities(out).replace(/\s+/g, ' ').trim();
}

function formatInlinePillToken(text: string): string {
  const cleaned = decodeBasicHtmlEntities(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.includes('`')) {
    return `\`\` ${cleaned} \`\``;
  }
  return `\`${cleaned}\``;
}

function formatBlockquoteInnerToMarkdown(innerHtml: string): string {
  let work = innerHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n');
  work = work.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, code: string) => {
    const cleaned = decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, ''));
    return cleaned ? `\`${cleaned}\`` : '';
  });
  work = work.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner: string) => {
    const cleaned = inner.replace(/<[^>]+>/g, '');
    return cleaned.trim() ? `**${cleaned}**` : '';
  });
  work = work.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner: string) => {
    const cleaned = inner.replace(/<[^>]+>/g, '');
    return cleaned.trim() ? `*${cleaned}*` : '';
  });
  work = decodeBasicHtmlEntities(work.replace(/<[^>]+>/g, ''));
  const lines = work
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  return lines.map((line) => `> ${line}`).join('\n');
}

/**
 * Deterministically converts compiled study/flashcard HTML into clean, editable Markdown text:
 * - Balanced tag scanning for KaTeX blocks (`.katex-display` / `.katex`) and `.sk-cloze`
 *   so nested KaTeX `<span>` trees inside clozes NEVER close prematurely;
 * - Preserves inline KaTeX `$...$` inside clozes AND `data-cloze-color` (`{{@color|answer::hint}}`);
 * - Cleanly maps concept-card semantic blocks (`data-sk-card-title`, `data-sk-callout`,
 *   `data-sk-cue-pills`) and separates sibling pill/badge spans so tokens NEVER glue together.
 */
export function htmlToEditableMarkdown(html: string): string {
  if (!html) return '';
  let out = html;

  // Protect restored math/cloze/code/semantic-markdown tokens from subsequent tag-stripping passes
  // so decoded `<` / `>` (e.g. `n < d`, `$a < b \text{ and } c > d$`, `vector<int>`) are NEVER
  // misread as HTML tags by Step 7 tag cleanup.
  const protectedTokens: string[] = [];
  const stashToken = (value: string): string => {
    const id = protectedTokens.length;
    protectedTokens.push(value);
    return `\uE000SKTOK_${id}\uE001`;
  };
  const restoreTokens = (text: string): string => {
    if (protectedTokens.length === 0) return text;
    let cur = text;
    // Multi-pass resolves nested tokens (e.g. math/code tokens inside blockquotes or clozes)
    for (let pass = 0; pass < 6 && cur.includes('\uE000SKTOK_'); pass++) {
      cur = cur.replace(/\uE000SKTOK_(\d+)\uE001/g, (_m, idxStr: string) => {
        const idx = Number(idxStr);
        return Number.isInteger(idx) && idx >= 0 && idx < protectedTokens.length
          ? protectedTokens[idx]
          : '';
      });
    }
    return cur;
  };

  // 1. Balanced preservation of KaTeX math blocks BEFORE cloze extraction so nested KaTeX
  //    inside `.sk-cloze` cleanly becomes a protected `$...$` token without corrupting `</span>` depth.
  out = replaceBalancedTagBlocks(
    out,
    'span',
    /<span\b[^>]*class="[^"]*\bkatex-display\b[^"]*"[^>]*>/gi,
    (_openTag, innerHtml) => {
      const tex = extractKatexAnnotationTex(innerHtml);
      return tex ? `\n${stashToken(`$$\n${tex}\n$$`)}\n` : innerHtml.replace(/<[^>]+>/g, ' ');
    },
  );

  out = replaceBalancedTagBlocks(
    out,
    'span',
    /<span\b[^>]*class="[^"]*\bkatex\b(?!-)[^"]*"[^>]*>/gi,
    (_openTag, innerHtml) => {
      const tex = extractKatexAnnotationTex(innerHtml);
      return tex ? stashToken(`$${tex}$`) : innerHtml.replace(/<[^>]+>/g, ' ');
    },
  );

  // 2. Balanced preservation of `.sk-cloze` (`<span>` and `<button>`) as `{{@color|answer::hint}}`
  const convertClozeElement = (openTag: string, innerHtml: string): string => {
    const color = extractClozeColorFromOpenTag(openTag);
    const hintMatch = /\bdata-hint="([^"]*)"/i.exec(openTag);
    const answerMatch = /\bdata-answer="([^"]*)"/i.exec(openTag);
    const hint = hintMatch ? decodeHtmlAttrEntities(hintMatch[1]).trim() : '';
    const dataAnswer = answerMatch ? decodeHtmlAttrEntities(answerMatch[1]).trim() : '';
    const hasProtectedMath = innerHtml.includes('\uE000SKTOK_');
    const renderedInner = restoreTokens(formatInlineFragmentToMarkdown(innerHtml));

    // Prefer rendered inner text whenever it preserves restored KaTeX (`$...$`),
    // while keeping `data-answer` fallback compatibility for masked/placeholder inner text.
    const answer = hasProtectedMath || renderedInner.includes('$')
      ? renderedInner
      : dataAnswer || renderedInner;

    if (!answer) return '';
    const colorPrefix = color ? `@${color}|` : '';
    const hintSuffix = hint ? `::${hint}` : '';
    return stashToken(`{{${colorPrefix}${answer}${hintSuffix}}}`);
  };

  out = replaceBalancedTagBlocks(
    out,
    'span',
    /<span\b[^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*>/gi,
    convertClozeElement,
  );
  out = replaceBalancedTagBlocks(
    out,
    'button',
    /<button\b[^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*>/gi,
    convertClozeElement,
  );

  // 3. Preserve fenced code blocks & inline code early (before tag/span transforms)
  out = out.replace(
    /<pre\b[^>]*>\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_m, code: string) =>
      `\n${stashToken(`\`\`\`\n${decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, '')).trim()}\n\`\`\``)}\n`,
  );
  out = out.replace(
    /<code\b[^>]*>([\s\S]*?)<\/code>/gi,
    (_m, code: string) => stashToken(`\`${decodeBasicHtmlEntities(code.replace(/<[^>]+>/g, ''))}\``),
  );

  // 4. Concept card semantic blocks (with graceful structural fallbacks for legacy cached HTML)
  //    All decoded outputs are wrapped in `stashToken()` so literal `<` / `>` survive Step 7!
  // 4a. Primary title -> `## Title`
  const convertPrimaryTitle = (_openTag: string, innerHtml: string): string => {
    const title = formatInlineFragmentToMarkdown(innerHtml);
    return title ? `\n${stashToken(`## ${title}`)}\n\n` : '';
  };
  out = replaceBalancedTagBlocks(
    out,
    'p',
    /<p\b[^>]*\bdata-sk-card-title="primary"[^>]*>/gi,
    convertPrimaryTitle,
  );
  out = replaceBalancedTagBlocks(
    out,
    'p',
    /<p\b[^>]*class="[^"]*\btext-lg\b[^"]*\bfont-semibold\b[^"]*"[^>]*>/gi,
    convertPrimaryTitle,
  );

  // 4b. Exam Focus callout -> `> **考查重心：**...`
  const convertCalloutBlock = (_openTag: string, innerHtml: string): string => {
    const quoted = formatBlockquoteInnerToMarkdown(innerHtml);
    return quoted ? `\n${stashToken(quoted)}\n\n` : '';
  };
  out = replaceBalancedTagBlocks(
    out,
    'p',
    /<p\b[^>]*\bdata-sk-callout="focus"[^>]*>/gi,
    convertCalloutBlock,
  );
  out = replaceBalancedTagBlocks(
    out,
    'p',
    /<p\b[^>]*class="[^"]*\brounded-lg\b[^"]*\bborder\b[^"]*\bbg-surface-subtle[^"]*"[^>]*>/gi,
    convertCalloutBlock,
  );

  // 4c. Cue pills container -> `` `pill 1` · `pill 2` · `pill 3` `` (NEVER glued together)
  const convertPillContainer = (_openTag: string, innerHtml: string): string => {
    const pills: string[] = [];
    const spanRe = /<span\b[^>]*>([\s\S]*?)<\/span>/gi;
    let m: RegExpExecArray | null;
    while ((m = spanRe.exec(innerHtml)) !== null) {
      const plain = m[1].replace(/<[^>]+>/g, '');
      const token = formatInlinePillToken(plain);
      if (token) pills.push(stashToken(token));
    }
    if (pills.length === 0) {
      const fallback = formatInlineFragmentToMarkdown(innerHtml);
      return fallback ? `\n${stashToken(fallback)}\n\n` : '';
    }
    return `\n${pills.join(' · ')}\n\n`;
  };
  out = replaceBalancedTagBlocks(
    out,
    'div',
    /<div\b[^>]*\bdata-sk-cue-pills="true"[^>]*>/gi,
    convertPillContainer,
  );
  out = replaceBalancedTagBlocks(
    out,
    'div',
    /<div\b[^>]*class="[^"]*\bflex-wrap\b[^"]*\bgap-1\.5\b[^"]*"[^>]*>/gi,
    convertPillContainer,
  );

  // 4d. Standard blockquotes (e.g. round-tripping compiled `> ...` callouts)
  out = replaceBalancedTagBlocks(
    out,
    'blockquote',
    /<blockquote\b[^>]*>/gi,
    convertCalloutBlock,
  );

  // 5. Preserve rich-text study marks (5-color highlights, foreground colors, wavy, strike)
  out = replaceBalancedTagBlocks(
    out,
    'mark',
    /<mark\b[^>]*class="[^"]*\bsk-hl-(?:red|yellow|green|blue|purple)\b[^"]*"[^>]*>/gi,
    (openTag, innerHtml) => {
      const cm = /\bsk-hl-(red|yellow|green|blue|purple)\b/i.exec(openTag);
      const inner = formatInlineFragmentToMarkdown(innerHtml);
      if (!inner) return '';
      return stashToken(cm ? `==${cm[1].toLowerCase()}:${inner}==` : inner);
    },
  );
  out = replaceBalancedTagBlocks(
    out,
    'span',
    /<span\b[^>]*class="[^"]*\bsk-fg-(?:red|yellow|green|blue|purple)\b[^"]*"[^>]*>/gi,
    (openTag, innerHtml) => {
      const cm = /\bsk-fg-(red|yellow|green|blue|purple)\b/i.exec(openTag);
      const inner = formatInlineFragmentToMarkdown(innerHtml);
      if (!inner) return '';
      return stashToken(cm ? `{c:${cm[1].toLowerCase()}}${inner}{/c}` : inner);
    },
  );
  out = out.replace(
    /<u\b[^>]*class="[^"]*\bsk-md-wavy\b[^"]*"[^>]*>([\s\S]*?)<\/u>/gi,
    (_m, inner: string) => {
      const text = formatInlineFragmentToMarkdown(inner);
      return text ? stashToken(`++${text}++`) : '';
    },
  );
  out = out.replace(/<del\b[^>]*>([\s\S]*?)<\/del>/gi, (_m, inner: string) => {
    const text = formatInlineFragmentToMarkdown(inner);
    return text ? stashToken(`~~${text}~~`) : '';
  });

  // 6. Structural headings, lists, emphasis & fallback sibling pill/badge separation
  out = out.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner: string) => {
    const cleaned = inner.trim();
    return cleaned ? `**${cleaned}**` : '';
  });
  out = out.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner: string) => {
    const cleaned = inner.trim();
    return cleaned ? `*${cleaned}*` : '';
  });
  out = out.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => {
    const hashes = '#'.repeat(Math.min(4, Math.max(1, Number(lvl))));
    return `\n${hashes} ${inner.replace(/<[^>]+>/g, '').trim()}\n`;
  });
  out = out.replace(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi, (_m, attrs: string, inner: string) => {
    const cleaned = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    const checkedMatch = /\bdata-checked="(true|false)"/i.exec(attrs);
    if (checkedMatch) {
      return `\n- [${checkedMatch[1].toLowerCase() === 'true' ? 'x' : ' '}] ${cleaned}`;
    }
    return `\n- ${cleaned}`;
  });

  // Fallback separator between sibling inline-flex / rounded / badge / cue-pill `<span>` elements
  // so no adjacent badge spans ever glue together without a clear separator.
  out = out.replace(
    /<\/span>\s*(?=<span\b[^>]*(?:data-sk-cue-pill="true"|class="[^"]*(?:\binline-flex\b|\brounded(?:-[a-z0-9]+)?\b|\bbadge\b)[^"]*")[^>]*>)/gi,
    '</span> · ',
  );

  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<\/(?:p|div|section|blockquote|tr)>/gi, '\n\n');
  out = out.replace(/<hr\b[^>]*\/?>/gi, '\n---\n');

  // 7. Strip remaining tags, decode entities, restore protected math/cloze/code tokens & normalize
  out = out.replace(/<[^>]+>/g, '');
  out = decodeBasicHtmlEntities(out);
  out = restoreTokens(out);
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

function sanitizeOptionalAnchorString(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > maxLen) return undefined;
  if (hasLoneSurrogate(raw)) return undefined;
  return raw;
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
      typeof rec.i === 'string' && rec.i.length > 0 && !hasLoneSurrogate(rec.i)
        ? sliceSafePrefix(rec.i, MAX_PATCH_INSERT_LEN)
        : undefined;
    const x = sanitizeOptionalAnchorString(rec.x, MAX_SNIPPET_LEN);
    const xt = sanitizeOptionalAnchorString(rec.xt, DUAL_END_ANCHOR_LEN);
    const xh =
      typeof rec.xh === 'string' && /^[0-9a-f]{8}$/i.test(rec.xh)
        ? rec.xh.toLowerCase()
        : undefined;
    const lc = sanitizeOptionalAnchorString(rec.lc, CONTEXT_ANCHOR_LEN);
    const rc = sanitizeOptionalAnchorString(rec.rc, CONTEXT_ANCHOR_LEN);
    if (d === 0 && !i) continue;
    ops.push({
      o,
      d,
      ...(i !== undefined ? { i } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(xt !== undefined ? { xt } : {}),
      ...(xh !== undefined ? { xh } : {}),
      ...(lc !== undefined ? { lc } : {}),
      ...(rc !== undefined ? { rc } : {}),
    });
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
