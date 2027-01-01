import type {
  AnnotationTextAnchor,
  AnnotationUnderlineColor,
  ConceptAnnotationRecord,
} from '@/engine/db';
import {
  formatStudyColorTooltip,
  loadColorLegendsMirror,
  normalizeStudyColor,
  type StudyColor,
  type StudyColorLegends,
} from '@/lib/annotation-colors';
import type { UiLocale } from '@/lib/i18n';
import {
  selectNonOverlappingInlineClozeSpans,
  type CustomInlineClozeRecord,
  type DetectedSelectionHighlight,
  type DetectedSystemCloze,
} from '@/lib/inline-clozes';
import {
  HIGHLIGHT_COLOR_STYLES,
  type TextHighlightColor,
  type TextHighlightRecord,
} from '@/lib/text-highlights';

export interface HighlightSpanInput {
  id: string;
  color: TextHighlightColor;
  start: number;
  end: number;
}

export interface AnnotationSpanInput {
  id: string;
  color: AnnotationUnderlineColor;
  start: number;
  end: number;
  createdAt: string;
}

export interface CustomClozeSpanInput {
  id: string;
  start: number;
  end: number;
  hint?: string;
  preservedHighlightColor?: StudyColor;
  createdAt: string;
}

export interface DecorationBadgeSpec {
  groupIds: string[];
  count: number;
  primaryColor: StudyColor;
}

export interface MergedDecorationSegment {
  start: number;
  end: number;
  hlId?: string;
  hlColor?: StudyColor;
  annIds: string[];
  waveColor?: StudyColor;
  customClozeId?: string;
  customClozeHint?: string;
  customClozePreservedColor?: StudyColor;
  effectiveHlColor?: StudyColor;
  trailingBadge?: DecorationBadgeSpec;
}

export interface AnnotationCluster {
  start: number;
  end: number;
  ids: string[];
  primaryColor: StudyColor;
}

const CLUSTER_MAX_GAP = 24;
const SMALL_BLOCK_CLUSTER_LEN = 220;

const BLOCK_SELECTOR = 'p, li, td, th, blockquote';
// Hard-skip blocks that must NEVER enter text offset calculation (hidden MathML, fenced code, UI chrome)
const HARD_SKIP_ANCESTOR_SELECTOR =
  'script, style, pre, .katex-mathml, input, textarea, select, .sk-ann-badge, .no-print';
// Inline atomic elements whose text participates in block offset alignment (so quotes & custom clozes spanning
// `.sk-term`, inline `<code>`, or `.katex` math match cleanly!) while their inner TextNodes are NEVER split.
const IMMUTABLE_INLINE_SELECTOR = 'code, .sk-term, .katex, button:not(.sk-cloze)';

// ─────────────────────────────────────────────────────────────────────────────
// Generic Binary Heap for O(K log K) Active-Set Sweep-Line
// ─────────────────────────────────────────────────────────────────────────────

class BinaryHeap<T> {
  private readonly data: T[] = [];
  private readonly compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  get size(): number {
    return this.data.length;
  }

  peek(): T | undefined {
    return this.data[0];
  }

  push(item: T): void {
    this.data.push(item);
    this.siftUp(this.data.length - 1);
  }

  pop(): T | undefined {
    const n = this.data.length;
    if (n === 0) return undefined;
    const top = this.data[0];
    const last = this.data.pop()!;
    if (n > 1) {
      this.data[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(idx: number): void {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.compare(this.data[i], this.data[parent]) < 0) {
        const tmp = this.data[i];
        this.data[i] = this.data[parent];
        this.data[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  private siftDown(idx: number): void {
    const n = this.data.length;
    let i = idx;
    while (true) {
      let best = i;
      const left = (i << 1) + 1;
      const right = left + 1;
      if (left < n && this.compare(this.data[left], this.data[best]) < 0) {
        best = left;
      }
      if (right < n && this.compare(this.data[right], this.data[best]) < 0) {
        best = right;
      }
      if (best !== i) {
        const tmp = this.data[i];
        this.data[i] = this.data[best];
        this.data[best] = tmp;
        i = best;
      } else {
        break;
      }
    }
  }
}

interface NormalizedHlSpan {
  order: number;
  id: string;
  color: StudyColor;
  start: number;
  end: number;
}

interface NormalizedAnnSpan {
  order: number;
  id: string;
  color: StudyColor;
  start: number;
  end: number;
  len: number;
  createdAt: string;
}

interface NormalizedClozeSpan {
  id: string;
  start: number;
  end: number;
  hint?: string;
  preservedHighlightColor?: StudyColor;
  createdAt: string;
}

type SweepEvent =
  | { pos: number; kind: 0; target: 'hl_leave'; span: NormalizedHlSpan }
  | { pos: number; kind: 0; target: 'ann_leave'; span: NormalizedAnnSpan }
  | { pos: number; kind: 0; target: 'cloze_leave'; span: NormalizedClozeSpan }
  | { pos: number; kind: 1; target: 'hl_enter'; span: NormalizedHlSpan }
  | { pos: number; kind: 1; target: 'ann_enter'; span: NormalizedAnnSpan }
  | { pos: number; kind: 1; target: 'cloze_enter'; span: NormalizedClozeSpan }
  | { pos: number; kind: 2; target: 'checkpoint' };

/**
 * True O(K log K) active-set sweep-line segmentation merging highlights, wavy excerpt annotations,
 * and deterministic non-overlapping custom inline clozes within a single text block into atomic
 * spans + geometric cluster trailing badges.
 *
 * Conflict & composition rules:
 * - All input colors normalize losslessly via `normalizeStudyColor` (`'rose' -> 'red'`, `'violet' -> 'purple'`).
 * - Highlights, wavy underlines, and custom clozes compose orthogonally.
 * - Overlapping custom clozes resolve deterministically (longest span wins; tie-break by newest `createdAt`).
 * - Nested/overlapping wavy underlines resolve by "precision first" (shortest span wins; tie-break by newest `createdAt`).
 * - `effectiveHlColor = seg.hlColor ?? seg.customClozePreservedColor`.
 */
export function computeMergedDecorationSpans(
  blockLength: number,
  highlights: readonly HighlightSpanInput[],
  annotations: readonly AnnotationSpanInput[],
  customClozes: readonly CustomClozeSpanInput[] = [],
): { segments: MergedDecorationSegment[]; clusters: AnnotationCluster[] } {
  const validHls: NormalizedHlSpan[] = [];
  for (let i = 0; i < highlights.length; i++) {
    const h = highlights[i];
    if (h.start >= 0 && h.end > h.start && h.end <= blockLength) {
      const color = normalizeStudyColor(h.color);
      if (color) {
        validHls.push({
          order: i,
          id: h.id,
          color,
          start: h.start,
          end: h.end,
        });
      }
    }
  }

  const validAnns: NormalizedAnnSpan[] = [];
  for (let i = 0; i < annotations.length; i++) {
    const a = annotations[i];
    if (a.start >= 0 && a.end > a.start && a.end <= blockLength) {
      const color = normalizeStudyColor(a.color) ?? 'blue';
      validAnns.push({
        order: i,
        id: a.id,
        color,
        start: a.start,
        end: a.end,
        len: a.end - a.start,
        createdAt: a.createdAt,
      });
    }
  }

  const rawClozes: NormalizedClozeSpan[] = [];
  for (const c of customClozes) {
    if (c.start >= 0 && c.end > c.start && c.end <= blockLength) {
      const preserved = normalizeStudyColor(c.preservedHighlightColor) ?? undefined;
      rawClozes.push({
        id: c.id,
        start: c.start,
        end: c.end,
        ...(c.hint ? { hint: c.hint } : {}),
        ...(preserved ? { preservedHighlightColor: preserved } : {}),
        createdAt: c.createdAt,
      });
    }
  }
  const validClozes = selectNonOverlappingInlineClozeSpans(rawClozes);

  if (validHls.length === 0 && validAnns.length === 0 && validClozes.length === 0) {
    return { segments: [], clusters: [] };
  }

  // 1. Build geometric annotation clusters in O(K log K) (single linear pass after sort)
  const sortedAnns = [...validAnns].sort(
    (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
  );
  const clusters: AnnotationCluster[] = [];
  if (sortedAnns.length > 0) {
    if (blockLength <= SMALL_BLOCK_CLUSTER_LEN) {
      const start = sortedAnns[0].start;
      let end = sortedAnns[0].end;
      let latest = sortedAnns[0];
      const idSet = new Set<string>();
      for (const a of sortedAnns) {
        if (a.end > end) end = a.end;
        if (a.createdAt.localeCompare(latest.createdAt) > 0) latest = a;
        idSet.add(a.id);
      }
      clusters.push({ start, end, ids: Array.from(idSet), primaryColor: latest.color });
    } else {
      let curStart = sortedAnns[0].start;
      let curEnd = sortedAnns[0].end;
      let curLatest = sortedAnns[0];
      let curIdSet = new Set<string>([sortedAnns[0].id]);

      for (let i = 1; i < sortedAnns.length; i++) {
        const next = sortedAnns[i];
        if (next.start <= curEnd + CLUSTER_MAX_GAP) {
          if (next.end > curEnd) curEnd = next.end;
          if (next.createdAt.localeCompare(curLatest.createdAt) > 0) curLatest = next;
          curIdSet.add(next.id);
        } else {
          clusters.push({
            start: curStart,
            end: curEnd,
            ids: Array.from(curIdSet),
            primaryColor: curLatest.color,
          });
          curStart = next.start;
          curEnd = next.end;
          curLatest = next;
          curIdSet = new Set<string>([next.id]);
        }
      }
      clusters.push({
        start: curStart,
        end: curEnd,
        ids: Array.from(curIdSet),
        primaryColor: curLatest.color,
      });
    }
  }

  // Map cluster end offset -> badge spec
  const badgeAtEnd = new Map<number, DecorationBadgeSpec>();
  for (const cl of clusters) {
    const existing = badgeAtEnd.get(cl.end);
    if (existing) {
      const mergedIds = Array.from(new Set([...existing.groupIds, ...cl.ids]));
      badgeAtEnd.set(cl.end, {
        groupIds: mergedIds,
        count: mergedIds.length,
        primaryColor: cl.primaryColor,
      });
    } else {
      badgeAtEnd.set(cl.end, {
        groupIds: cl.ids,
        count: cl.ids.length,
        primaryColor: cl.primaryColor,
      });
    }
  }

  // 2. Build sweep-line events & sort in O(K log K)
  const events: SweepEvent[] = [];
  for (const h of validHls) {
    events.push({ pos: h.start, kind: 1, target: 'hl_enter', span: h });
    events.push({ pos: h.end, kind: 0, target: 'hl_leave', span: h });
  }
  for (const a of validAnns) {
    events.push({ pos: a.start, kind: 1, target: 'ann_enter', span: a });
    events.push({ pos: a.end, kind: 0, target: 'ann_leave', span: a });
  }
  for (const c of validClozes) {
    events.push({ pos: c.start, kind: 1, target: 'cloze_enter', span: c });
    events.push({ pos: c.end, kind: 0, target: 'cloze_leave', span: c });
  }
  for (const badgeEndPos of badgeAtEnd.keys()) {
    events.push({ pos: badgeEndPos, kind: 2, target: 'checkpoint' });
  }

  events.sort((a, b) => a.pos - b.pos || a.kind - b.kind);

  // Active sets with lazy-deletion heaps:
  // - Highlights: latest input order wins (matches legacy last-matching highlight rule)
  const activeHlOrders = new Set<number>();
  const hlHeap = new BinaryHeap<NormalizedHlSpan>((a, b) => b.order - a.order);

  // - Annotations: shortest span wins; ties break by newest createdAt, then order
  const activeAnnOrders = new Set<number>();
  const annHeap = new BinaryHeap<NormalizedAnnSpan>((a, b) => {
    if (a.len !== b.len) return a.len - b.len;
    const tsCmp = b.createdAt.localeCompare(a.createdAt);
    if (tsCmp !== 0) return tsCmp;
    return a.order - b.order;
  });
  const activeAnnIdCounts = new Map<string, number>();
  let annIdsDirty = false;
  let cachedAnnIds: string[] = [];

  // - Non-overlapping custom clozes: at most 1 active at any offset
  let activeCloze: NormalizedClozeSpan | null = null;

  const getTopHl = (): NormalizedHlSpan | undefined => {
    while (hlHeap.size > 0) {
      const top = hlHeap.peek()!;
      if (activeHlOrders.has(top.order)) return top;
      hlHeap.pop();
    }
    return undefined;
  };

  const getTopAnn = (): NormalizedAnnSpan | undefined => {
    while (annHeap.size > 0) {
      const top = annHeap.peek()!;
      if (activeAnnOrders.has(top.order)) return top;
      annHeap.pop();
    }
    return undefined;
  };

  const getActiveAnnIds = (): string[] => {
    if (activeAnnIdCounts.size === 0) return [];
    if (annIdsDirty) {
      cachedAnnIds = Array.from(activeAnnIdCounts.keys());
      annIdsDirty = false;
    }
    return cachedAnnIds;
  };

  const segments: MergedDecorationSegment[] = [];
  let ei = 0;
  const totalEvents = events.length;

  while (ei < totalEvents) {
    const pos = events[ei].pos;
    while (ei < totalEvents && events[ei].pos === pos) {
      const ev = events[ei];
      if (ev.target === 'hl_leave') {
        activeHlOrders.delete(ev.span.order);
      } else if (ev.target === 'ann_leave') {
        if (activeAnnOrders.delete(ev.span.order)) {
          const prevCount = activeAnnIdCounts.get(ev.span.id) ?? 0;
          if (prevCount <= 1) {
            activeAnnIdCounts.delete(ev.span.id);
            annIdsDirty = true;
          } else {
            activeAnnIdCounts.set(ev.span.id, prevCount - 1);
          }
        }
      } else if (ev.target === 'cloze_leave') {
        if (activeCloze && activeCloze.id === ev.span.id) {
          activeCloze = null;
        }
      } else if (ev.target === 'hl_enter') {
        activeHlOrders.add(ev.span.order);
        hlHeap.push(ev.span);
      } else if (ev.target === 'ann_enter') {
        activeAnnOrders.add(ev.span.order);
        annHeap.push(ev.span);
        const prevCount = activeAnnIdCounts.get(ev.span.id) ?? 0;
        activeAnnIdCounts.set(ev.span.id, prevCount + 1);
        if (prevCount === 0) {
          annIdsDirty = true;
        }
      } else if (ev.target === 'cloze_enter') {
        activeCloze = ev.span;
      }
      ei++;
    }

    if (ei >= totalEvents) break;
    const nextPos = events[ei].pos;
    if (nextPos <= pos) continue;

    const topHl = getTopHl();
    const topAnn = getTopAnn();
    const annIds = topAnn ? getActiveAnnIds() : [];
    const trailingBadge = badgeAtEnd.get(nextPos);

    if (!topHl && annIds.length === 0 && !activeCloze && !trailingBadge) {
      continue;
    }

    if (trailingBadge) {
      badgeAtEnd.delete(nextPos);
    }

    const effectiveHlColor = topHl?.color ?? activeCloze?.preservedHighlightColor;

    segments.push({
      start: pos,
      end: nextPos,
      ...(topHl ? { hlId: topHl.id, hlColor: topHl.color } : {}),
      annIds: annIds.length > 0 ? annIds.slice() : [],
      ...(topAnn ? { waveColor: topAnn.color } : {}),
      ...(activeCloze
        ? {
            customClozeId: activeCloze.id,
            ...(activeCloze.hint ? { customClozeHint: activeCloze.hint } : {}),
            ...(activeCloze.preservedHighlightColor
              ? { customClozePreservedColor: activeCloze.preservedHighlightColor }
              : {}),
          }
        : {}),
      ...(effectiveHlColor ? { effectiveHlColor } : {}),
      ...(trailingBadge ? { trailingBadge } : {}),
    });
  }

  return { segments, clusters };
}

/**
 * Finds best match offset for `quote` inside `haystack`, disambiguating repeated short
 * phrases (e.g. "ACID", "T1") via optional `prefixContext` and `suffixContext`, while
 * optionally skipping excluded ranges (e.g. unsuppressed system clozes).
 */
export function findContextualMatchRange(
  haystack: string,
  quote: string,
  prefixContext?: string,
  suffixContext?: string,
  excludedRanges?: ReadonlyArray<{ start: number; end: number }>,
): { start: number; end: number } | null {
  const needle = quote.trim();
  if (!needle || haystack.length < needle.length) return null;

  const isExcluded = (s: number, e: number): boolean => {
    if (!excludedRanges || excludedRanges.length === 0) return false;
    return excludedRanges.some((r) => s < r.end && e > r.start);
  };

  const candidates: number[] = [];
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    if (!isExcluded(idx, idx + needle.length)) {
      candidates.push(idx);
    }
    from = idx + 1;
    if (candidates.length >= 24) break;
  }

  if (candidates.length === 0) {
    // Fallback: normalized whitespace match for multi-node or soft-wrapped selections
    const normNeedle = needle.replace(/\s+/g, ' ');
    if (normNeedle.length >= 4) {
      let compactFrom = 0;
      while (compactFrom <= haystack.length - normNeedle.length) {
        const compactIdx = haystack.indexOf(normNeedle, compactFrom);
        if (compactIdx === -1) break;
        if (!isExcluded(compactIdx, compactIdx + normNeedle.length)) {
          return { start: compactIdx, end: compactIdx + normNeedle.length };
        }
        compactFrom = compactIdx + 1;
      }
    }
    return null;
  }

  if (candidates.length === 1 || (!prefixContext && !suffixContext)) {
    return { start: candidates[0], end: candidates[0] + needle.length };
  }

  const pNorm = (prefixContext ?? '').trim();
  const sNorm = (suffixContext ?? '').trim();
  let bestIdx = candidates[0];
  let bestScore = -1;

  for (const idx of candidates) {
    let score = 0;
    if (pNorm) {
      const before = haystack.slice(Math.max(0, idx - pNorm.length - 8), idx);
      if (before.endsWith(pNorm)) score += pNorm.length * 3;
      else if (before.includes(pNorm.slice(-Math.min(10, pNorm.length)))) score += 10;
    }
    if (sNorm) {
      const after = haystack.slice(
        idx + needle.length,
        Math.min(haystack.length, idx + needle.length + sNorm.length + 8),
      );
      if (after.startsWith(sNorm)) score += sNorm.length * 3;
      else if (after.includes(sNorm.slice(0, Math.min(10, sNorm.length)))) score += 10;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return { start: bestIdx, end: bestIdx + needle.length };
}

/**
 * Resolves the text anchor(s) of an annotation applicable to a specific rendered language column.
 * Strictly honors the "no guessed translation" principle: an English-only anchor never renders
 * inside a Chinese column, and dual-anchored annotations render cleanly on whichever column is active.
 */
export function resolveAnchorForLangSide(
  ann: ConceptAnnotationRecord,
  langSide?: 'en' | 'zh',
): { quote: string; prefixContext?: string; suffixContext?: string } | null {
  const scope = ann.scope ?? (ann.quote || ann.anchors?.length ? 'excerpt' : 'concept');
  if (scope !== 'excerpt') return null;

  if (ann.anchors && ann.anchors.length > 0) {
    if (langSide) {
      const matched = ann.anchors.find((a) => a.lang === langSide);
      if (!matched) return null;
      return {
        quote: matched.quote,
        prefixContext: matched.prefixContext,
        suffixContext: matched.suffixContext,
      };
    }
    return {
      quote: ann.anchors[0].quote,
      prefixContext: ann.anchors[0].prefixContext,
      suffixContext: ann.anchors[0].suffixContext,
    };
  }

  if (!ann.quote) return null;
  if (langSide && ann.anchorLang && ann.anchorLang !== langSide) {
    return null;
  }
  return {
    quote: ann.quote,
    prefixContext: ann.prefixContext,
    suffixContext: ann.suffixContext,
  };
}

interface IndexedTextNode {
  node: Text;
  start: number;
  end: number;
  insideSystemCloze: boolean;
  systemClozeHost: Element | null;
  immutableHost: Element | null;
}

/**
 * Stage 2 text collector: NEVER skips `.sk-cloze` text nodes regardless of `masked`
 * so `fullText` offsets remain 100% invariant across `masked === true` and `masked === false`.
 */
function collectSafeTextNodes(root: Node): IndexedTextNode[] {
  if (typeof document === 'undefined') return [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(HARD_SKIP_ANCESTOR_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.nodeValue && node.nodeValue.length > 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  const out: IndexedTextNode[] = [];
  let cursor = 0;
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const len = cur.nodeValue?.length ?? 0;
    if (len > 0) {
      const systemClozeHost = cur.parentElement?.closest('.sk-cloze') ?? null;
      const immutableHost = systemClozeHost
        ? null
        : (cur.parentElement?.closest(IMMUTABLE_INLINE_SELECTOR) ?? null);
      out.push({
        node: cur,
        start: cursor,
        end: cursor + len,
        insideSystemCloze: systemClozeHost !== null,
        systemClozeHost,
        immutableHost,
      });
      cursor += len;
    }
    cur = walker.nextNode() as Text | null;
  }
  return out;
}

function createAnnotationBadgeElement(
  spec: DecorationBadgeSpec,
  legends: StudyColorLegends,
  locale: UiLocale,
): HTMLSpanElement {
  const isEn = locale === 'en';
  const badge = document.createElement('span');
  badge.className = 'sk-ann-badge no-print';
  badge.setAttribute('role', 'button');
  badge.setAttribute('tabindex', '0');
  badge.setAttribute('data-sk-ann-group', spec.groupIds.join(' '));
  badge.setAttribute('data-count', String(spec.count));
  badge.setAttribute('data-color', spec.primaryColor);
  badge.setAttribute('data-badge-label', String(spec.count));
  const tooltip = formatStudyColorTooltip(
    'underline',
    spec.primaryColor,
    legends,
    locale,
    isEn ? `${spec.count} annotation(s)` : `共 ${spec.count} 条批注`,
  );
  badge.title = tooltip;
  badge.setAttribute(
    'aria-label',
    isEn
      ? `${tooltip} — View ${spec.count} annotation(s) on this excerpt`
      : `${tooltip} · 查看该处 ${spec.count} 条划词批注`,
  );
  return badge;
}

function formatHighlightTitle(
  color: StudyColor,
  legends: StudyColorLegends,
  locale: UiLocale,
): string {
  const base = formatStudyColorTooltip('highlight', color, legends, locale);
  return locale === 'en'
    ? `${base} · Alt+Click or double-click to remove`
    : `${base} · Alt+点击或双击移除`;
}

function formatWaveTitle(
  waveColor: StudyColor,
  hlColor: StudyColor | undefined,
  legends: StudyColorLegends,
  locale: UiLocale,
): string {
  const wavePart = formatStudyColorTooltip('underline', waveColor, legends, locale);
  const prefix = hlColor
    ? `${formatStudyColorTooltip('highlight', hlColor, legends, locale)} / ${wavePart}`
    : wavePart;
  return locale === 'en'
    ? `${prefix} · Click to open linked annotation(s)`
    : `${prefix} · 点击查看划词批注`;
}

function decorateBlockElement(
  blockEl: Node,
  highlights: readonly TextHighlightRecord[],
  annSpecs: ReadonlyArray<{
    id: string;
    color: StudyColor;
    createdAt: string;
    quote: string;
    prefixContext?: string;
    suffixContext?: string;
  }>,
  customClozes: readonly CustomInlineClozeRecord[],
  legends: StudyColorLegends,
  locale: UiLocale,
): void {
  const isEn = locale === 'en';
  const textNodes = collectSafeTextNodes(blockEl);
  if (textNodes.length === 0) return;

  const fullText = textNodes.map((t) => t.node.nodeValue ?? '').join('');
  if (!fullText.trim()) return;

  // Record unsuppressed system `.sk-cloze` character intervals so custom clozes NEVER nest inside them
  const systemClozeRanges: Array<{ start: number; end: number }> = [];
  for (const tn of textNodes) {
    if (tn.insideSystemCloze) {
      const last = systemClozeRanges[systemClozeRanges.length - 1];
      if (last && last.end === tn.start) {
        last.end = tn.end;
      } else {
        systemClozeRanges.push({ start: tn.start, end: tn.end });
      }
    }
  }

  // Record atomic immutableHost (`.katex`, `code`, `.sk-term`) full spans for whole-node wrapping
  const immutableHostBounds = new Map<Element, { start: number; end: number }>();
  for (const tn of textNodes) {
    if (!tn.immutableHost) continue;
    const prev = immutableHostBounds.get(tn.immutableHost);
    if (prev) {
      prev.start = Math.min(prev.start, tn.start);
      prev.end = Math.max(prev.end, tn.end);
    } else {
      immutableHostBounds.set(tn.immutableHost, { start: tn.start, end: tn.end });
    }
  }

  const hlInputs: HighlightSpanInput[] = [];
  for (const hl of highlights) {
    const m = findContextualMatchRange(fullText, hl.text, hl.prefixContext, hl.suffixContext);
    if (m) {
      hlInputs.push({ id: hl.id, color: hl.color, start: m.start, end: m.end });
    }
  }

  const annInputs: AnnotationSpanInput[] = [];
  for (const ann of annSpecs) {
    const m = findContextualMatchRange(fullText, ann.quote, ann.prefixContext, ann.suffixContext);
    if (m) {
      annInputs.push({
        id: ann.id,
        color: ann.color,
        start: m.start,
        end: m.end,
        createdAt: ann.createdAt,
      });
    }
  }

  const customClozeCandidates: CustomClozeSpanInput[] = [];
  for (const cc of customClozes) {
    const m = findContextualMatchRange(
      fullText,
      cc.text,
      cc.prefixContext,
      cc.suffixContext,
      systemClozeRanges,
    );
    if (!m) continue;

    // Expand boundary cleanly across any partially overlapped atomic immutableHost (`.katex`, `code`, `.sk-term`)
    let adjStart = m.start;
    let adjEnd = m.end;
    for (const bounds of immutableHostBounds.values()) {
      if (adjStart < bounds.end && adjEnd > bounds.start) {
        adjStart = Math.min(adjStart, bounds.start);
        adjEnd = Math.max(adjEnd, bounds.end);
      }
    }
    // Re-check zero overlap with unsuppressed system clozes after immutableHost alignment
    if (systemClozeRanges.some((r) => adjStart < r.end && adjEnd > r.start)) {
      continue;
    }

    customClozeCandidates.push({
      id: cc.id,
      start: adjStart,
      end: adjEnd,
      ...(cc.hint ? { hint: cc.hint } : {}),
      ...(cc.preservedHighlightColor
        ? { preservedHighlightColor: cc.preservedHighlightColor }
        : {}),
      createdAt: cc.createdAt,
    });
  }

  if (
    hlInputs.length === 0 &&
    annInputs.length === 0 &&
    customClozeCandidates.length === 0
  ) {
    return;
  }

  const resolvedCustomClozes = selectNonOverlappingInlineClozeSpans(customClozeCandidates);
  const { segments } = computeMergedDecorationSpans(
    fullText.length,
    hlInputs,
    annInputs,
    resolvedCustomClozes,
  );
  if (segments.length === 0) return;

  const badgedHostSet = new Set<Element>();

  // Pass A: Apply non-nested atomic spans per TextNode in reverse order (safe against offset shift)
  for (let ni = textNodes.length - 1; ni >= 0; ni--) {
    const tn = textNodes[ni];
    const overlapping = segments.filter((seg) => seg.end > tn.start && seg.start < tn.end);
    if (overlapping.length === 0) continue;

    // Unsuppressed system `.sk-cloze`: NEVER split inner TextNodes or wrap inside another `.sk-cloze`
    if (tn.insideSystemCloze && tn.systemClozeHost) {
      const host = tn.systemClozeHost;
      const annSeg = overlapping.find((s) => s.annIds.length > 0 && s.waveColor);
      if (annSeg && annSeg.waveColor) {
        host.classList.add(`sk-ann-wave-${annSeg.waveColor}`);
        const prevIds = (host.getAttribute('data-sk-ann-ids') ?? '').split(/\s+/).filter(Boolean);
        const mergedIds = Array.from(new Set([...prevIds, ...annSeg.annIds]));
        host.setAttribute('data-sk-ann-ids', mergedIds.join(' '));
      }
      const hlSeg = overlapping.find((s) => s.hlColor);
      if (hlSeg?.hlColor && !host.hasAttribute('data-cloze-color')) {
        host.classList.add(`sk-cloze-hl-${hlSeg.hlColor}`);
        host.setAttribute('data-cloze-color', hlSeg.hlColor);
      }
      const tailSeg = overlapping.find(
        (s) => s.trailingBadge && s.end <= tn.end && s.end > tn.start,
      );
      if (tailSeg?.trailingBadge && host.parentNode && !badgedHostSet.has(host)) {
        badgedHostSet.add(host);
        host.parentNode.insertBefore(
          createAnnotationBadgeElement(tailSeg.trailingBadge, legends, locale),
          host.nextSibling,
        );
      }
      continue;
    }

    // Atomic immutable inline hosts (`.katex`, `code`, `.sk-term`): NEVER split inner TextNodes;
    // mark whole host for outer `.sk-cloze.sk-user-cloze` wrapping when covered by a custom cloze!
    if (tn.immutableHost) {
      const host = tn.immutableHost;
      const uClozeSeg = overlapping.find((s) => s.customClozeId);
      if (uClozeSeg?.customClozeId) {
        host.setAttribute('data-sk-ucloze-target', uClozeSeg.customClozeId);
      }
      const annSeg = overlapping.find((s) => s.annIds.length > 0 && s.waveColor);
      if (annSeg && annSeg.waveColor) {
        host.classList.add(`sk-ann-wave-${annSeg.waveColor}`);
        const prevIds = (host.getAttribute('data-sk-ann-ids') ?? '').split(/\s+/).filter(Boolean);
        const mergedIds = Array.from(new Set([...prevIds, ...annSeg.annIds]));
        host.setAttribute('data-sk-ann-ids', mergedIds.join(' '));
        if (!host.getAttribute('title')) {
          host.setAttribute('title', formatWaveTitle(annSeg.waveColor, annSeg.hlColor, legends, locale));
        }
      } else if (!uClozeSeg) {
        const hlSeg = overlapping.find((s) => s.hlId && s.hlColor);
        if (hlSeg?.hlId && hlSeg.hlColor) {
          host.classList.add(`sk-hl-${hlSeg.hlColor}`);
          host.setAttribute('data-sk-hl-id', hlSeg.hlId);
          host.setAttribute('data-sk-highlight-id', hlSeg.hlId);
          host.setAttribute('data-sk-highlight-color', hlSeg.hlColor);
          if (!host.getAttribute('title')) {
            host.setAttribute('title', formatHighlightTitle(hlSeg.hlColor, legends, locale));
          }
        }
      }
      const tailSeg = overlapping.find(
        (s) => s.trailingBadge && s.end <= tn.end && s.end > tn.start,
      );
      if (tailSeg?.trailingBadge && host.parentNode && !badgedHostSet.has(host)) {
        badgedHostSet.add(host);
        host.parentNode.insertBefore(
          createAnnotationBadgeElement(tailSeg.trailingBadge, legends, locale),
          host.nextSibling,
        );
      }
      continue;
    }

    const raw = tn.node.nodeValue ?? '';
    const frag = document.createDocumentFragment();
    let localPos = 0;

    for (const seg of overlapping) {
      const segStart = Math.max(0, seg.start - tn.start);
      const segEnd = Math.min(raw.length, seg.end - tn.start);
      if (segEnd <= segStart) continue;

      if (segStart > localPos) {
        frag.appendChild(document.createTextNode(raw.slice(localPos, segStart)));
      }

      const span = document.createElement('span');
      const classes: string[] = [];

      if (seg.customClozeId) {
        // Outer `.sk-cloze.sk-user-cloze` wrapper will carry `.sk-cloze-hl-${effectiveHlColor}`
        span.setAttribute('data-sk-ucloze-target', seg.customClozeId);
        if (seg.hlId && seg.hlColor) {
          span.setAttribute('data-sk-ucloze-hl-id', seg.hlId);
          span.setAttribute('data-sk-ucloze-hl-color', seg.hlColor);
        }
      } else if (seg.hlId && seg.hlColor) {
        classes.push(HIGHLIGHT_COLOR_STYLES[seg.hlColor].markClass);
        span.setAttribute('data-sk-hl-id', seg.hlId);
        span.setAttribute('data-sk-highlight-id', seg.hlId);
        span.setAttribute('data-sk-highlight-color', seg.hlColor);
      }

      if (seg.annIds.length > 0 && seg.waveColor) {
        classes.push(`sk-ann-wave-${seg.waveColor}`);
        span.setAttribute('data-sk-ann-ids', seg.annIds.join(' '));
      }

      if (classes.length > 0) {
        span.className = classes.join(' ');
      }

      if (seg.annIds.length > 0 && seg.waveColor) {
        span.title = formatWaveTitle(seg.waveColor, seg.hlColor, legends, locale);
      } else if (!seg.customClozeId && seg.hlId && seg.hlColor) {
        span.title = formatHighlightTitle(seg.hlColor, legends, locale);
      }

      span.textContent = raw.slice(segStart, segEnd);
      frag.appendChild(span);

      // Attach clipboard-clean ::after badge ONLY at the exact tail node of the cluster
      if (seg.trailingBadge && seg.end === tn.start + segEnd) {
        frag.appendChild(createAnnotationBadgeElement(seg.trailingBadge, legends, locale));
      }

      localPos = segEnd;
    }

    if (localPos < raw.length) {
      frag.appendChild(document.createTextNode(raw.slice(localPos)));
    }

    tn.node.parentNode?.replaceChild(frag, tn.node);
  }

  // Pass B: Wrap each non-overlapping custom inline cloze (including whole `.katex` / `code` / `.sk-term`
  // atomic hosts!) into a single outer `<span role="button" class="sk-cloze sk-user-cloze ...">`
  if (resolvedCustomClozes.length > 0 && 'querySelectorAll' in blockEl) {
    const queryRoot = blockEl as ParentNode;
    for (const ucloze of resolvedCustomClozes) {
      const targets = Array.from(
        queryRoot.querySelectorAll<HTMLElement>(`[data-sk-ucloze-target="${ucloze.id}"]`),
      );
      if (targets.length === 0) continue;

      let underlyingHlId: string | undefined;
      let underlyingHlColor: StudyColor | undefined;
      for (const tEl of targets) {
        const hid = tEl.getAttribute('data-sk-ucloze-hl-id');
        const hcol = normalizeStudyColor(tEl.getAttribute('data-sk-ucloze-hl-color'));
        if (hid && hcol && !underlyingHlColor) {
          underlyingHlId = hid;
          underlyingHlColor = hcol;
        }
        tEl.removeAttribute('data-sk-ucloze-target');
        tEl.removeAttribute('data-sk-ucloze-hl-id');
        tEl.removeAttribute('data-sk-ucloze-hl-color');
      }

      const effectiveHlColor = underlyingHlColor ?? ucloze.preservedHighlightColor;
      const firstTarget = targets[0];
      const lastTarget = targets[targets.length - 1];
      if (!firstTarget.parentNode || !lastTarget.parentNode) continue;

      const wrapper = document.createElement('span');
      const wrapperClasses = ['sk-cloze', 'sk-user-cloze'];
      if (effectiveHlColor) {
        wrapperClasses.push(`sk-cloze-hl-${effectiveHlColor}`);
        wrapper.setAttribute('data-cloze-color', effectiveHlColor);
      }
      wrapper.className = wrapperClasses.join(' ');
      wrapper.setAttribute('role', 'button');
      wrapper.setAttribute('tabindex', '0');
      wrapper.setAttribute('data-user-cloze-id', ucloze.id);
      if (ucloze.hint) {
        wrapper.setAttribute('data-hint', ucloze.hint);
      }
      if (underlyingHlId && underlyingHlColor) {
        wrapper.setAttribute('data-sk-hl-id', underlyingHlId);
        wrapper.setAttribute('data-sk-highlight-id', underlyingHlId);
        wrapper.setAttribute('data-sk-highlight-color', underlyingHlColor);
      }
      if (effectiveHlColor) {
        const colorTip = formatStudyColorTooltip('highlight', effectiveHlColor, legends, locale);
        wrapper.title = isEn
          ? `${colorTip} · Custom cloze (click to toggle mask, select text to remove)`
          : `${colorTip} · 个人挖空（点击切换显示/遮挡，划选文字可删除挖空）`;
      }

      try {
        const range = document.createRange();
        range.setStartBefore(firstTarget);
        range.setEndAfter(lastTarget);
        const extracted = range.extractContents();
        wrapper.appendChild(extracted);
        range.insertNode(wrapper);
      } catch {
        // Fallback if nodes somehow sit in disconnected trees
        firstTarget.parentNode.insertBefore(wrapper, firstTarget);
        for (const tEl of targets) {
          wrapper.appendChild(tEl);
        }
      }
    }
  }
}

export type ClozeVisibilityMode = 'all' | 'custom_only' | 'none';

/**
 * Canonical annotation ordering across the entire app:
 * Pinned annotations always lead (newest pinned first), followed by unpinned items sorted by recency.
 */
export function sortAnnotationsPinnedFirst<
  T extends Pick<ConceptAnnotationRecord, 'pinned' | 'updatedAt' | 'createdAt'>,
>(annotations: readonly T[]): T[] {
  return [...annotations].sort((a, b) => {
    const pa = a.pinned ? 1 : 0;
    const pb = b.pinned ? 1 : 0;
    if (pb !== pa) return pb - pa;
    return (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);
  });
}

export interface DecorateHtmlOffscreenOptions {
  highlights?: readonly TextHighlightRecord[];
  annotations?: readonly ConceptAnnotationRecord[];
  customClozes?: readonly CustomInlineClozeRecord[];
  suppressedClozeIds?: ReadonlySet<string> | readonly string[];
  /** Controls visibility of system & custom clozes while strictly preserving highlights & annotations. */
  clozeVisibilityMode?: ClozeVisibilityMode;
  colorLegends?: StudyColorLegends | null;
  langSide?: 'en' | 'zh';
  masked?: boolean;
  isEn?: boolean;
}

/**
 * 4-stage offscreen `<template>` decoration engine powering `<RichHtml>` (v4.8 §3.1):
 * - Stage 0: Flatten suppressed system `.sk-cloze[data-cloze-id]` into `<span data-sk-suppressed-cloze-id="...">`.
 * - Stage 1: Append `.sk-cloze-dismiss-btn` (`×`) for desktop hover dismissal on unsuppressed system clozes.
 * - Stage 2: Offset-invariant `collectSafeTextNodes` + deterministic non-overlapping custom clozes +
 *   whole-node `immutableHost` wrapping + true O(K log K) active-set sweep-line + 5-color legend tooltips.
 */
export function decorateHtmlOffscreen(
  safeHtml: string,
  options: DecorateHtmlOffscreenOptions,
): string {
  if (!safeHtml || typeof document === 'undefined') return safeHtml;
  const isEn = Boolean(options.isEn);
  const locale: UiLocale = isEn ? 'en' : 'zh-CN';
  const legends = options.colorLegends ?? loadColorLegendsMirror();

  const highlights = (options.highlights ?? []).filter(
    (hl) => !options.langSide || !hl.lang || hl.lang === options.langSide,
  );

  const annSpecs: Array<{
    id: string;
    color: StudyColor;
    createdAt: string;
    quote: string;
    prefixContext?: string;
    suffixContext?: string;
  }> = [];

  for (const ann of options.annotations ?? []) {
    const resolved = resolveAnchorForLangSide(ann, options.langSide);
    if (!resolved || resolved.quote.length < 2) continue;
    const defaultColor: StudyColor =
      ann.origin === 'ai' || ann.origin === 'ai_edited' ? 'purple' : 'blue';
    const normalizedColor = normalizeStudyColor(ann.underlineColor) ?? defaultColor;
    annSpecs.push({
      id: ann.id,
      color: normalizedColor,
      createdAt: ann.createdAt,
      quote: resolved.quote,
      prefixContext: resolved.prefixContext,
      suffixContext: resolved.suffixContext,
    });
  }

  const clozeVisibilityMode: ClozeVisibilityMode = options.clozeVisibilityMode ?? 'all';
  const hideAllSystemClozes = clozeVisibilityMode !== 'all';
  const hideAllCustomClozes = clozeVisibilityMode === 'none';

  const customClozes = hideAllCustomClozes
    ? []
    : (options.customClozes ?? []).filter(
        (cc) => !options.langSide || cc.lang === options.langSide,
      );

  const suppressedSet: ReadonlySet<string> =
    options.suppressedClozeIds instanceof Set
      ? options.suppressedClozeIds
      : Array.isArray(options.suppressedClozeIds)
        ? new Set(options.suppressedClozeIds)
        : new Set();

  const hasSystemClozeMarkup = safeHtml.includes('sk-cloze');

  if (
    highlights.length === 0 &&
    annSpecs.length === 0 &&
    customClozes.length === 0 &&
    !hasSystemClozeMarkup
  ) {
    return safeHtml;
  }

  const tpl = document.createElement('template');
  tpl.innerHTML = safeHtml;
  const root = tpl.content;

  // Stage 0: Flatten suppressed OR mode-hidden system clozes (preserves inner text for highlights & annotations!)
  if (hasSystemClozeMarkup) {
    const sysClozes = Array.from(root.querySelectorAll<HTMLElement>('.sk-cloze[data-cloze-id]'));
    for (const el of sysClozes) {
      const clozeId = el.getAttribute('data-cloze-id')?.trim();
      if (!clozeId) continue;

      if (hideAllSystemClozes || suppressedSet.has(clozeId)) {
        const flatSpan = document.createElement('span');
        if (suppressedSet.has(clozeId)) {
          flatSpan.setAttribute('data-sk-suppressed-cloze-id', clozeId);
        } else {
          flatSpan.setAttribute('data-sk-hidden-sys-cloze-id', clozeId);
        }
        while (el.firstChild) {
          flatSpan.appendChild(el.firstChild);
        }
        el.parentNode?.replaceChild(flatSpan, el);
      }
    }
  }

  // Stage 2: Block-scoped O(K log K) decoration sweep-line
  if (highlights.length > 0 || annSpecs.length > 0 || customClozes.length > 0) {
    const blocks = Array.from(root.querySelectorAll(BLOCK_SELECTOR)).filter(
      (el) => !el.closest(HARD_SKIP_ANCESTOR_SELECTOR),
    );

    if (blocks.length > 0) {
      // Decorate innermost block elements first (avoid double-decorating nested li > p)
      const leafBlocks = blocks.filter(
        (el) => !blocks.some((other) => other !== el && el.contains(other)),
      );
      for (const blk of leafBlocks) {
        decorateBlockElement(blk, highlights, annSpecs, customClozes, legends, locale);
      }
    } else {
      decorateBlockElement(root, highlights, annSpecs, customClozes, legends, locale);
    }
  }

  return tpl.innerHTML;
}

// ─────────────────────────────────────────────────────────────────────────────
// Single-Pass Bilingual Selection Capture + Highlight & System-Cloze Scanner (v4.8 §4.1)
// ─────────────────────────────────────────────────────────────────────────────

function resolveNodeBilingualLang(node: Node | null): 'en' | 'zh' | null {
  if (!node) return null;
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (!el) return null;
  const tagged = el.closest('[data-bilingual-cell], [data-bilingual-part]');
  if (!tagged) return null;
  const val =
    tagged.getAttribute('data-bilingual-cell') ?? tagged.getAttribute('data-bilingual-part');
  return val === 'en' || val === 'zh' ? val : null;
}

function sliceTextNodeByRange(textNode: Text, range: Range): string {
  const full = textNode.nodeValue ?? '';
  if (!full) return '';
  let start = 0;
  let end = full.length;
  if (textNode === range.startContainer) start = range.startOffset;
  if (textNode === range.endContainer) end = range.endOffset;
  if (end <= start) return '';
  return full.slice(start, end);
}

const SELECTION_SKIP_SELECTOR =
  '.sk-ann-badge, .sk-cloze-dismiss-btn, .katex-mathml, .no-print, script, style';

function getContextAroundNode(
  textNode: Text,
  offset: number,
  side: 'prefix' | 'suffix',
): string | undefined {
  const val = textNode.nodeValue ?? '';
  const blockScope =
    textNode.parentElement?.closest(
      'p, li, td, th, blockquote, [data-bilingual-cell], [data-bilingual-part]',
    ) ?? null;

  if (side === 'prefix') {
    let acc = val.slice(0, offset);
    if (acc.trim().length < 24 && blockScope && typeof document !== 'undefined') {
      const walker = document.createTreeWalker(blockScope, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          const p = n.parentElement;
          if (!p || p.closest(SELECTION_SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const preceding: string[] = [];
      let cur = walker.nextNode() as Text | null;
      while (cur && cur !== textNode) {
        if (cur.nodeValue) preceding.push(cur.nodeValue);
        cur = walker.nextNode() as Text | null;
      }
      if (preceding.length > 0) {
        acc = `${preceding.join('')}${acc}`;
      }
    }
    const clean = acc.replace(/\s+/g, ' ').trim();
    return clean ? clean.slice(-24) : undefined;
  }

  let acc = val.slice(offset);
  if (acc.trim().length < 24 && blockScope && typeof document !== 'undefined') {
    const walker = document.createTreeWalker(blockScope, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest(SELECTION_SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let seenTarget = false;
    let cur = walker.nextNode() as Text | null;
    while (cur) {
      if (cur === textNode) {
        seenTarget = true;
      } else if (seenTarget && cur.nodeValue) {
        acc += cur.nodeValue;
        if (acc.length >= 48) break;
      }
      cur = walker.nextNode() as Text | null;
    }
  }
  const clean = acc.replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, 24) : undefined;
}

interface ActiveHlMeta {
  highlightId: string;
  color: StudyColor;
}

interface ActiveSysClozeMeta {
  clozeId: string;
  hint?: string;
}

interface ActiveCustomClozeMeta {
  userClozeId: string;
  hint?: string;
}

export interface DetectedCustomCloze {
  userClozeId: string;
  text: string;
  hint?: string;
  start: number;
  end: number;
}

/**
 * Streaming single-pass text normalizer & exact offset accumulator (`O(N)`, zero post-pass `indexOf`).
 * Collapses consecutive whitespace and inserts block-boundary spaces on the fly so every accumulated
 * `[start, end)` highlight and system-cloze offset matches `acc.text.slice(start, end)` 100% identically.
 */
class LangSelectionAccumulator {
  text = '';
  private readonly maxChars: number;
  private pendingSpace = false;
  private prevBlock: Element | null = null;

  first: { node: Text; startOffset: number } | null = null;
  last: { node: Text; endOffset: number } | null = null;

  private openHl: {
    highlightId: string;
    color: StudyColor;
    start: number;
    end: number;
  } | null = null;
  readonly highlights: DetectedSelectionHighlight[] = [];

  private openCloze: {
    clozeId: string;
    hint?: string;
    start: number;
    end: number;
  } | null = null;
  readonly systemClozes: DetectedSystemCloze[] = [];

  private openCustomCloze: {
    userClozeId: string;
    hint?: string;
    start: number;
    end: number;
  } | null = null;
  readonly customClozes: DetectedCustomCloze[] = [];

  constructor(maxChars: number = 600) {
    this.maxChars = maxChars;
  }

  private flushHighlight(): void {
    if (this.openHl && this.openHl.end > this.openHl.start) {
      this.highlights.push({
        highlightId: this.openHl.highlightId,
        color: this.openHl.color,
        text: this.text.slice(this.openHl.start, this.openHl.end),
        start: this.openHl.start,
        end: this.openHl.end,
      });
    }
    this.openHl = null;
  }

  private flushSystemCloze(): void {
    if (this.openCloze && this.openCloze.end > this.openCloze.start) {
      this.systemClozes.push({
        clozeId: this.openCloze.clozeId,
        text: this.text.slice(this.openCloze.start, this.openCloze.end),
        ...(this.openCloze.hint ? { hint: this.openCloze.hint } : {}),
        start: this.openCloze.start,
        end: this.openCloze.end,
      });
    }
    this.openCloze = null;
  }

  private flushCustomCloze(): void {
    if (this.openCustomCloze && this.openCustomCloze.end > this.openCustomCloze.start) {
      this.customClozes.push({
        userClozeId: this.openCustomCloze.userClozeId,
        text: this.text.slice(this.openCustomCloze.start, this.openCustomCloze.end),
        ...(this.openCustomCloze.hint ? { hint: this.openCustomCloze.hint } : {}),
        start: this.openCustomCloze.start,
        end: this.openCustomCloze.end,
      });
    }
    this.openCustomCloze = null;
  }

  appendNodeSlice(
    node: Text,
    startOff: number,
    endOff: number,
    rawSlice: string,
    block: Element | null,
    hlMeta: ActiveHlMeta | null,
    clozeMeta: ActiveSysClozeMeta | null,
    customClozeMeta: ActiveCustomClozeMeta | null = null,
  ): void {
    if (!rawSlice) return;
    if (!this.first) this.first = { node, startOffset: startOff };
    this.last = { node, endOffset: endOff };

    if (this.prevBlock !== null && block !== this.prevBlock && this.text.length > 0) {
      this.pendingSpace = true;
    }
    this.prevBlock = block;

    if (this.openHl && this.openHl.highlightId !== hlMeta?.highlightId) {
      this.flushHighlight();
    }
    if (this.openCloze && this.openCloze.clozeId !== clozeMeta?.clozeId) {
      this.flushSystemCloze();
    }
    if (this.openCustomCloze && this.openCustomCloze.userClozeId !== customClozeMeta?.userClozeId) {
      this.flushCustomCloze();
    }

    for (let i = 0; i < rawSlice.length; i++) {
      const ch = rawSlice[i];
      if (/\s/.test(ch)) {
        if (this.text.length > 0) {
          this.pendingSpace = true;
        }
        continue;
      }

      if (this.pendingSpace) {
        if (this.text.length + 1 >= this.maxChars) {
          this.pendingSpace = false;
          break;
        }
        this.text += ' ';
        this.pendingSpace = false;
      }

      if (this.text.length >= this.maxChars) {
        break;
      }

      const charPos = this.text.length;
      this.text += ch;
      const afterPos = this.text.length;

      if (hlMeta) {
        if (!this.openHl) {
          this.openHl = {
            highlightId: hlMeta.highlightId,
            color: hlMeta.color,
            start: charPos,
            end: afterPos,
          };
        } else {
          this.openHl.end = afterPos;
        }
      }

      if (clozeMeta) {
        if (!this.openCloze) {
          this.openCloze = {
            clozeId: clozeMeta.clozeId,
            hint: clozeMeta.hint,
            start: charPos,
            end: afterPos,
          };
        } else {
          this.openCloze.end = afterPos;
        }
      }

      if (customClozeMeta) {
        if (!this.openCustomCloze) {
          this.openCustomCloze = {
            userClozeId: customClozeMeta.userClozeId,
            hint: customClozeMeta.hint,
            start: charPos,
            end: afterPos,
          };
        } else {
          this.openCustomCloze.end = afterPos;
        }
      }
    }
  }

  finalize(): void {
    this.flushHighlight();
    this.flushSystemCloze();
    this.flushCustomCloze();
  }
}

function dedupeDetectedHighlights(
  items: readonly DetectedSelectionHighlight[],
  maxLen: number,
): DetectedSelectionHighlight[] {
  const byId = new Map<string, DetectedSelectionHighlight>();
  for (const item of items) {
    if (item.start < 0 || item.end <= item.start || item.end > maxLen) continue;
    const prev = byId.get(item.highlightId);
    if (!prev) {
      byId.set(item.highlightId, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.start - b.start || a.end - b.end);
}

function dedupeDetectedSystemClozes(
  items: readonly DetectedSystemCloze[],
  maxLen: number,
): DetectedSystemCloze[] {
  const byId = new Map<string, DetectedSystemCloze>();
  for (const item of items) {
    if (item.start < 0 || item.end <= item.start || item.end > maxLen) continue;
    if (!byId.has(item.clozeId)) {
      byId.set(item.clozeId, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.start - b.start || a.end - b.end);
}

function dedupeDetectedCustomClozes(
  items: readonly DetectedCustomCloze[],
  maxLen: number,
): DetectedCustomCloze[] {
  const byId = new Map<string, DetectedCustomCloze>();
  for (const item of items) {
    if (item.start < 0 || item.end <= item.start || item.end > maxLen) continue;
    if (!byId.has(item.userClozeId)) {
      byId.set(item.userClozeId, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.start - b.start || a.end - b.end);
}

export interface BilingualSelectionExtraction {
  cleanText: string;
  anchors: AnnotationTextAnchor[];
  primaryLang?: 'en' | 'zh';
  lang?: 'en' | 'zh';
  prefixContext?: string;
  suffixContext?: string;
  detectedHighlights: DetectedSelectionHighlight[];
  detectedSystemClozes: DetectedSystemCloze[];
  detectedCustomClozes: DetectedCustomCloze[];
}

/**
 * Single-pass bilingual selection extractor (`specs/04` §4.1):
 * During the exact same `TreeWalker` traversal that builds `cleanText`, extracts:
 * - `lang` / `primaryLang` (`'en' | 'zh'`), `prefixContext`, `suffixContext`, `anchors`
 * - `detectedHighlights` (`DetectedSelectionHighlight[]`) with exact `[start, end)` offsets
 * - `detectedSystemClozes` (`DetectedSystemCloze[]`) with exact `[start, end)` offsets
 * Defeats CSS Grid DOM interleaving (`Row0-EN -> Row0-ZH -> Row1-EN -> Row1-ZH`) with zero second-pass `indexOf`.
 */
export function extractBilingualSelectionAnchors(
  range: Range,
  fallbackRoot?: Element | null,
): BilingualSelectionExtraction {
  const rawFallback = range.toString().replace(/\s+/g, ' ').trim();
  if (typeof document === 'undefined' || !rawFallback) {
    return {
      cleanText: rawFallback,
      anchors: [],
      detectedHighlights: [],
      detectedSystemClozes: [],
      detectedCustomClozes: [],
    };
  }

  const startLang = resolveNodeBilingualLang(range.startContainer);
  const endLang = resolveNodeBilingualLang(range.endContainer);

  const common = range.commonAncestorContainer;
  const walkRoot =
    common.nodeType === 1 ? common : (common.parentElement ?? fallbackRoot ?? document.body);

  const enAcc = new LangSelectionAccumulator(600);
  const zhAcc = new LangSelectionAccumulator(600);
  const neutralAcc = new LangSelectionAccumulator(800);

  const resolveBlockContainer = (textNode: Text): Element | null =>
    textNode.parentElement?.closest(
      'p, li, td, th, blockquote, [data-bilingual-row], [data-bilingual-cell], [data-bilingual-part]',
    ) ?? null;

  const resolveNodeHighlightMeta = (textNode: Text): ActiveHlMeta | null => {
    const el = textNode.parentElement?.closest<HTMLElement>(
      '[data-sk-hl-id], [data-sk-highlight-id]',
    );
    if (!el) return null;
    const highlightId =
      el.getAttribute('data-sk-hl-id') ?? el.getAttribute('data-sk-highlight-id');
    const color = normalizeStudyColor(el.getAttribute('data-sk-highlight-color'));
    if (!highlightId || !color) return null;
    return { highlightId, color };
  };

  const resolveNodeSysClozeMeta = (textNode: Text): ActiveSysClozeMeta | null => {
    const el = textNode.parentElement?.closest<HTMLElement>('.sk-cloze[data-cloze-id]');
    if (!el) return null;
    const clozeId = el.getAttribute('data-cloze-id')?.trim();
    if (!clozeId) return null;
    const hint = el.getAttribute('data-hint')?.trim() || undefined;
    return { clozeId, ...(hint ? { hint } : {}) };
  };

  const resolveNodeCustomClozeMeta = (textNode: Text): ActiveCustomClozeMeta | null => {
    const el = textNode.parentElement?.closest<HTMLElement>('.sk-cloze[data-user-cloze-id]');
    if (!el) return null;
    const userClozeId = el.getAttribute('data-user-cloze-id')?.trim();
    if (!userClozeId) return null;
    const hint = el.getAttribute('data-hint')?.trim() || undefined;
    return { userClozeId, ...(hint ? { hint } : {}) };
  };

  const walker = document.createTreeWalker(walkRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(SELECTION_SKIP_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      try {
        return range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      } catch {
        return NodeFilter.FILTER_SKIP;
      }
    },
  });

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const slice = sliceTextNodeByRange(cur, range);
    if (slice) {
      const nodeLang = resolveNodeBilingualLang(cur) ?? startLang ?? endLang;
      const startOff = cur === range.startContainer ? range.startOffset : 0;
      const endOff = cur === range.endContainer ? range.endOffset : (cur.nodeValue?.length ?? 0);
      const block = resolveBlockContainer(cur);
      const hlMeta = resolveNodeHighlightMeta(cur);
      const clozeMeta = resolveNodeSysClozeMeta(cur);
      const customClozeMeta = resolveNodeCustomClozeMeta(cur);

      if (nodeLang === 'en') {
        enAcc.appendNodeSlice(cur, startOff, endOff, slice, block, hlMeta, clozeMeta, customClozeMeta);
      } else if (nodeLang === 'zh') {
        zhAcc.appendNodeSlice(cur, startOff, endOff, slice, block, hlMeta, clozeMeta, customClozeMeta);
      } else {
        neutralAcc.appendNodeSlice(cur, startOff, endOff, slice, block, hlMeta, clozeMeta, customClozeMeta);
      }
    }
    cur = walker.nextNode() as Text | null;
  }

  enAcc.finalize();
  zhAcc.finalize();
  neutralAcc.finalize();

  // Case 1: Same-column selection (single or multi-row in CSS Grid) -> strictly keep only startLang!
  if (startLang && endLang && startLang === endLang) {
    const acc = startLang === 'en' ? enAcc : zhAcc;
    if (acc.text) {
      const prefixContext = acc.first
        ? getContextAroundNode(acc.first.node, acc.first.startOffset, 'prefix')
        : undefined;
      const suffixContext = acc.last
        ? getContextAroundNode(acc.last.node, acc.last.endOffset, 'suffix')
        : undefined;
      const anchor: AnnotationTextAnchor = {
        lang: startLang,
        quote: acc.text,
        prefixContext,
        suffixContext,
      };
      return {
        cleanText: acc.text,
        anchors: [anchor],
        primaryLang: startLang,
        lang: startLang,
        prefixContext,
        suffixContext,
        detectedHighlights: dedupeDetectedHighlights(acc.highlights, acc.text.length),
        detectedSystemClozes: dedupeDetectedSystemClozes(acc.systemClozes, acc.text.length),
        detectedCustomClozes: dedupeDetectedCustomClozes(acc.customClozes, acc.text.length),
      };
    }
  }

  // Case 2: Cross-column drag (e.g. EN -> ZH) or single-sided anchor
  const anchors: AnnotationTextAnchor[] = [];
  const enPrefix = enAcc.first
    ? getContextAroundNode(enAcc.first.node, enAcc.first.startOffset, 'prefix')
    : undefined;
  const enSuffix = enAcc.last
    ? getContextAroundNode(enAcc.last.node, enAcc.last.endOffset, 'suffix')
    : undefined;
  const zhPrefix = zhAcc.first
    ? getContextAroundNode(zhAcc.first.node, zhAcc.first.startOffset, 'prefix')
    : undefined;
  const zhSuffix = zhAcc.last
    ? getContextAroundNode(zhAcc.last.node, zhAcc.last.endOffset, 'suffix')
    : undefined;

  if (enAcc.text) {
    anchors.push({
      lang: 'en',
      quote: enAcc.text,
      prefixContext: enPrefix,
      suffixContext: enSuffix,
    });
  }
  if (zhAcc.text) {
    anchors.push({
      lang: 'zh',
      quote: zhAcc.text,
      prefixContext: zhPrefix,
      suffixContext: zhSuffix,
    });
  }

  if (anchors.length === 2) {
    const combinedText = `${enAcc.text}\n${zhAcc.text}`.slice(0, 800);
    const zhShift = enAcc.text.length + 1;
    const mergedHighlights = dedupeDetectedHighlights(
      [
        ...enAcc.highlights,
        ...zhAcc.highlights.map((h) => ({
          ...h,
          start: h.start + zhShift,
          end: h.end + zhShift,
        })),
      ],
      combinedText.length,
    );
    const mergedClozes = dedupeDetectedSystemClozes(
      [
        ...enAcc.systemClozes,
        ...zhAcc.systemClozes.map((c) => ({
          ...c,
          start: c.start + zhShift,
          end: c.end + zhShift,
        })),
      ],
      combinedText.length,
    );
    const mergedCustomClozes = dedupeDetectedCustomClozes(
      [
        ...enAcc.customClozes,
        ...zhAcc.customClozes.map((c) => ({
          ...c,
          start: c.start + zhShift,
          end: c.end + zhShift,
        })),
      ],
      combinedText.length,
    );
    const resolvedLang = startLang ?? 'en';
    return {
      cleanText: combinedText,
      anchors,
      primaryLang: resolvedLang,
      lang: resolvedLang,
      prefixContext: resolvedLang === 'en' ? enPrefix : zhPrefix,
      suffixContext: resolvedLang === 'en' ? enSuffix : zhSuffix,
      detectedHighlights: mergedHighlights,
      detectedSystemClozes: mergedClozes,
      detectedCustomClozes: mergedCustomClozes,
    };
  }

  if (anchors.length === 1) {
    const singleLang = anchors[0].lang;
    const acc = singleLang === 'en' ? enAcc : zhAcc;
    return {
      cleanText: anchors[0].quote,
      anchors,
      primaryLang: singleLang,
      lang: singleLang,
      prefixContext: anchors[0].prefixContext,
      suffixContext: anchors[0].suffixContext,
      detectedHighlights: dedupeDetectedHighlights(acc.highlights, acc.text.length),
      detectedSystemClozes: dedupeDetectedSystemClozes(acc.systemClozes, acc.text.length),
      detectedCustomClozes: dedupeDetectedCustomClozes(acc.customClozes, acc.text.length),
    };
  }

  // Case 3: Non-bilingual region (e.g. single-column prose / exam / callout)
  const inferredLang = startLang ?? endLang ?? undefined;
  const cleanNeutral = neutralAcc.text || rawFallback.slice(0, 800);
  const neutralPrefix = neutralAcc.first
    ? getContextAroundNode(neutralAcc.first.node, neutralAcc.first.startOffset, 'prefix')
    : undefined;
  const neutralSuffix = neutralAcc.last
    ? getContextAroundNode(neutralAcc.last.node, neutralAcc.last.endOffset, 'suffix')
    : undefined;

  return {
    cleanText: cleanNeutral,
    anchors: inferredLang
      ? [
          {
            lang: inferredLang,
            quote: cleanNeutral.slice(0, 600),
            prefixContext: neutralPrefix,
            suffixContext: neutralSuffix,
          },
        ]
      : [],
    primaryLang: inferredLang,
    lang: inferredLang,
    prefixContext: neutralPrefix,
    suffixContext: neutralSuffix,
    detectedHighlights: dedupeDetectedHighlights(neutralAcc.highlights, cleanNeutral.length),
    detectedSystemClozes: dedupeDetectedSystemClozes(neutralAcc.systemClozes, cleanNeutral.length),
    detectedCustomClozes: dedupeDetectedCustomClozes(neutralAcc.customClozes, cleanNeutral.length),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Zero-Rerender Direct-DOM Annotation Pulse Controller (Desktop Hover + 2.4s Touch)
// ─────────────────────────────────────────────────────────────────────────────

let activePulseTimer: number | null = null;
let activePulseElements: HTMLElement[] = [];

export function clearAnnotationPulse(): void {
  if (activePulseTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activePulseTimer);
    activePulseTimer = null;
  }
  for (const el of activePulseElements) {
    el.classList.remove('sk-ann-pulse');
  }
  activePulseElements = [];
}

/**
 * Applies `.sk-ann-pulse` directly to DOM spans carrying `annotationId` (0 React re-renders).
 * Uses `CSS.escape()` on attribute token matching so arbitrary IDs can never break selectors.
 */
export function pulseAnnotationInDom(
  annotationId: string | null,
  options?: {
    conceptId?: string;
    durationMs?: number;
    scrollIntoView?: boolean;
  },
): boolean {
  if (typeof document === 'undefined') return false;
  clearAnnotationPulse();
  if (!annotationId) return false;

  const escapedId =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(annotationId)
      : annotationId.replace(/["\\]/g, '\\$&');

  const scopeRoot: ParentNode =
    options?.conceptId
      ? document.querySelector<HTMLElement>(
          `[data-concept-id="${typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(options.conceptId) : options.conceptId}"]`,
        ) ?? document
      : document;

  const allMatches = Array.from(
    scopeRoot.querySelectorAll<HTMLElement>(`[data-sk-ann-ids~="${escapedId}"]`),
  );
  // Filter to actually rendered/visible spans (ignores hidden="until-found" collapsed blocks)
  const matches = allMatches.filter((el) => {
    if (el.closest('[hidden]')) return false;
    return typeof el.getClientRects === 'function' ? el.getClientRects().length > 0 : true;
  });
  if (matches.length === 0) return false;

  for (const el of matches) {
    el.classList.add('sk-ann-pulse');
  }
  activePulseElements = matches;

  if (options?.scrollIntoView) {
    matches[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  if (options?.durationMs && options.durationMs > 0 && typeof window !== 'undefined') {
    activePulseTimer = window.setTimeout(() => {
      clearAnnotationPulse();
    }, options.durationMs);
  }

  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Zero-Rerender Direct-DOM Cloze Pulse Controller (Cloze Manager Hover Locate)
// ─────────────────────────────────────────────────────────────────────────────

let activeClozePulseTimer: number | null = null;
let activeClozePulseElements: HTMLElement[] = [];

export function clearClozePulse(): void {
  if (activeClozePulseTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeClozePulseTimer);
    activeClozePulseTimer = null;
  }
  for (const el of activeClozePulseElements) {
    el.classList.remove('sk-cloze-pulse');
  }
  activeClozePulseElements = [];
}

/**
 * Applies `.sk-cloze-pulse` breathing animation directly onto a system or custom cloze span in DOM.
 */
export function pulseClozeInDom(
  kind: 'system' | 'custom',
  clozeId: string | null,
  options?: {
    conceptId?: string;
    durationMs?: number;
    scrollIntoView?: boolean;
  },
): boolean {
  if (typeof document === 'undefined') return false;
  clearClozePulse();
  if (!clozeId) return false;

  const esc = (raw: string) =>
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(raw)
      : raw.replace(/["\\]/g, '\\$&');

  const scopeRoot: ParentNode =
    options?.conceptId
      ? document.querySelector<HTMLElement>(`[data-concept-id="${esc(options.conceptId)}"]`) ??
        document
      : document;

  const selector =
    kind === 'system'
      ? `[data-cloze-id="${esc(clozeId)}"], [data-sk-suppressed-cloze-id="${esc(clozeId)}"]`
      : `[data-user-cloze-id="${esc(clozeId)}"]`;

  const matches = Array.from(scopeRoot.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.closest('[hidden]')) return false;
    return typeof el.getClientRects === 'function' ? el.getClientRects().length > 0 : true;
  });
  if (matches.length === 0) return false;

  for (const el of matches) {
    el.classList.add('sk-cloze-pulse');
  }
  activeClozePulseElements = matches;

  if (options?.scrollIntoView) {
    matches[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  if (options?.durationMs && options.durationMs > 0 && typeof window !== 'undefined') {
    activeClozePulseTimer = window.setTimeout(() => {
      clearClozePulse();
    }, options.durationMs);
  }

  return true;
}
