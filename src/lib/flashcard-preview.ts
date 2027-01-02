import type { ImportanceTier, MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import { getCardQueueState } from '@/engine/fsrs';
import { isCardSuspended } from '@/lib/fsrs-session';
import { masteryToScore } from '@/lib/mastery';

export function isPersonalFlashcard(card: StoredFsrsCard): boolean {
  return (
    card.sourceOrigin === 'custom_cloze' ||
    card.sourceOrigin === 'custom_note' ||
    card.id.includes(':custom:') ||
    Boolean(card.frontMarkdown)
  );
}

export type FlashcardCatalogSortMode =
  | 'recommended'
  | 'importance_desc'
  | 'weakest_first'
  | 'lapses_desc'
  | 'personal_first';

const TIER_WEIGHT: Record<ImportanceTier, number> = {
  S: 5,
  A: 4,
  B: 3,
  C: 2,
  D: 1,
};

function decodeBasicHtmlEntities(raw: string): string {
  const decodeOnce = (str: string) =>
    str
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : '';
      })
      .replace(/&#(\d+);/g, (_m, dec: string) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : '';
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&hellip;/gi, '…')
      .replace(/&amp;/gi, '&');
  // Second pass cleanly resolves double-escaped entities like `&amp;#x26;` -> `&`
  return decodeOnce(decodeOnce(raw));
}

/**
 * Replaces rendered KaTeX blocks with their clean LaTeX annotation while stripping the
 * entire nested `<span class="katex-html">...</span>` visual layer (handling nested spans).
 */
function stripKatexToLatexText(html: string): string {
  // 1) Replace every `<span class="katex-mathml">...<annotation>TEX</annotation>...</span>` with ` TEX `
  let out = html.replace(
    /<span[^>]*class="[^"]*\bkatex-mathml\b[^"]*"[^>]*>[\s\S]*?<annotation[^>]*>([\s\S]*?)<\/annotation>[\s\S]*?<\/span>/gi,
    (_m, tex: string) => ` ${tex.trim()} `,
  );

  // 2) Strip balanced `<span class="katex-html"...>...</span>` blocks (may contain arbitrary nested spans)
  const startRe = /<span\b[^>]*class="[^"]*\bkatex-html\b[^"]*"[^>]*>/gi;
  let result = '';
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = startRe.exec(out)) !== null) {
    if (m.index < cursor) continue;
    result += out.slice(cursor, m.index);
    let depth = 1;
    let pos = startRe.lastIndex;
    const tagRe = /<\/?span\b[^>]*>/gi;
    tagRe.lastIndex = pos;
    let tm: RegExpExecArray | null;
    while (depth > 0 && (tm = tagRe.exec(out)) !== null) {
      if (tm[0].startsWith('</')) {
        depth -= 1;
      } else {
        depth += 1;
      }
      pos = tagRe.lastIndex;
    }
    cursor = pos;
    startRe.lastIndex = cursor;
  }
  result += out.slice(cursor);
  return result;
}

/**
 * Extracts a spoiler-free plain-text excerpt of a flashcard's FRONT face for catalog cards.
 * - Replaces all cloze blanks (`{{answer::hint}}`, `{{@color|answer}}`, `.sk-cloze`) with
 *   `[hint]` or `[ ___ ]` so answers are NEVER leaked in the browsing grid.
 * - Strips KaTeX duplicate visual spans (keeping readable annotation text where available)
 *   and collapses whitespace so CSS `line-clamp-3` cleanly appends an ellipsis on long prompts.
 */
export function extractFlashcardFrontExcerpt(
  card: Pick<StoredFsrsCard, 'frontMarkdown' | 'frontHtml' | 'title'>,
  maxChars = 220,
): string {
  let text = '';

  if (card.frontMarkdown && card.frontMarkdown.trim()) {
    text = card.frontMarkdown
      // Replace cloze syntax `{{@color|ans::hint}}` or `{{ans::hint}}` or `{{ans}}` without leaking answers
      .replace(/\{\{(?:@[a-z]+\|)?([^}]+?)\}\}/gi, (_m, inner: string) => {
        const sep = inner.indexOf('::');
        if (sep >= 0) {
          const hint = inner.slice(sep + 2).trim();
          if (hint) return `[${hint}]`;
        }
        return '[ ___ ]';
      })
      // Unwrap highlight `==color:text==` and text color `[color:text]`
      .replace(/==[a-z]+:([\s\S]*?)==/gi, '$1')
      .replace(/\[(?:red|yellow|green|blue|purple):([\s\S]*?)\]/gi, '$1')
      // Strip fenced code markers and markdown decorators while keeping content
      .replace(/```[a-z0-9_-]*\n?/gi, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/(\*\*|\*|~~|\+\+)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (card.frontHtml && card.frontHtml.trim()) {
    let html = card.frontHtml;
    // Remove style/script/svg blocks first
    html = html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
    // Replace KaTeX rendered blocks with their LaTeX annotation (avoids doubled MathML + HTML gibberish)
    html = stripKatexToLatexText(html);
    // Replace any `.sk-cloze` span/button with spoiler-free placeholder (`[hint]` or `[ ___ ]`)
    html = html.replace(
      /<(span|button)\b([^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*)>[\s\S]*?<\/\1>/gi,
      (_m, _tag: string, attrs: string) => {
        const hintMatch = /\bdata-hint="([^"]+)"/i.exec(attrs);
        const hint = hintMatch?.[1] ? decodeBasicHtmlEntities(hintMatch[1]).trim() : '';
        return hint ? ` [${hint}] ` : ' [ ___ ] ';
      },
    );
    text = decodeBasicHtmlEntities(html.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!text) {
    text = card.title.trim();
  }

  if (text.length > maxChars) {
    return `${text.slice(0, Math.max(20, maxChars - 1)).trimEnd()}…`;
  }
  return text;
}

/**
 * Extracts a clean, formula-readable plain-text excerpt of a flashcard's BACK (answer) face
 * for the Pre-Exam Infinite Masonry Skim mode.
 * - Keeps revealed cloze answers intact (unlike `extractFlashcardFrontExcerpt`).
 * - Replaces rendered KaTeX blocks with their LaTeX annotation to avoid duplicated MathML/HTML text.
 * - Normalizes list/paragraph boundaries and appends a trailing ellipsis (`…`) when truncated.
 */
export function extractFlashcardBackExcerpt(
  card: Pick<StoredFsrsCard, 'backHtml' | 'frontMarkdown' | 'frontHtml' | 'title'>,
  maxChars = 320,
): { text: string; truncated: boolean } {
  let text = '';

  if (card.backHtml && card.backHtml.trim()) {
    let html = card.backHtml
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
    // Replace KaTeX blocks with clean LaTeX annotation
    html = stripKatexToLatexText(html);
    // Preserve natural phrasing across paragraphs / list items / breaks
    html = html
      .replace(/<\s*br\s*\/?>/gi, ' · ')
      .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, ' · ')
      .replace(/<[^>]+>/g, ' ');
    text = decodeBasicHtmlEntities(html)
      .replace(/(?:\s*·\s*){2,}/g, ' · ')
      .replace(/^\s*·\s*|\s*·\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (card.frontMarkdown && card.frontMarkdown.trim()) {
    // Reveal cloze answers cleanly from markdown fallback
    text = card.frontMarkdown
      .replace(/\{\{(?:@[a-z]+\|)?([^}]+?)\}\}/gi, (_m, inner: string) => {
        const sep = inner.indexOf('::');
        return (sep >= 0 ? inner.slice(0, sep) : inner).trim();
      })
      .replace(/==[a-z]+:([\s\S]*?)==/gi, '$1')
      .replace(/\[(?:red|yellow|green|blue|purple):([\s\S]*?)\]/gi, '$1')
      .replace(/```[a-z0-9_-]*\n?/gi, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/(\*\*|\*|~~|\+\+)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!text) {
    text = extractFlashcardFrontExcerpt(card, maxChars);
  }

  if (text.length > maxChars) {
    return {
      text: `${text.slice(0, Math.max(24, maxChars - 1)).trimEnd()}…`,
      truncated: true,
    };
  }
  return { text, truncated: false };
}

export interface FlashcardBackContentBlock {
  kind: 'headline' | 'bullet' | 'paragraph';
  text: string;
}

export interface FlashcardStructuredBackPreview {
  blocks: FlashcardBackContentBlock[];
  truncated: boolean;
  density: 'compact' | 'medium' | 'rich';
}

/**
 * Extracts structured paragraphs & bullet items from a flashcard's back face so the
 * Pre-Exam Masonry Skim view reflects true organic height variation (short crisp cards,
 * medium bullet cards, and tall rich explanation cards with soft overflow truncation).
 */
export function extractFlashcardBackBlocks(
  card: Pick<StoredFsrsCard, 'cardType' | 'backHtml' | 'frontMarkdown' | 'frontHtml' | 'title'>,
  options: { maxBlocks?: number; maxChars?: number } = {},
): FlashcardStructuredBackPreview {
  const maxBlocks = options.maxBlocks ?? 5;
  const maxChars = options.maxChars ?? 560;
  const rawBlocks: FlashcardBackContentBlock[] = [];

  if (card.backHtml && card.backHtml.trim()) {
    let html = card.backHtml
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
    html = stripKatexToLatexText(html);

    // Split on structural block tags while keeping list items distinct from paragraphs
    const blockRe = /<(li|p|h[1-6]|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    const seen = new Set<string>();
    while ((m = blockRe.exec(html)) !== null) {
      const tag = m[1].toLowerCase();
      const inner = decodeBasicHtmlEntities(
        m[2]
          .replace(/<\s*br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, ' '),
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (!inner) continue;
      const dedupeKey = inner.slice(0, 80);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const isClozeLeadAnswer =
        rawBlocks.length === 0 &&
        card.cardType === 'cloze' &&
        tag === 'p' &&
        inner.length <= 96;
      const kind: FlashcardBackContentBlock['kind'] =
        isClozeLeadAnswer || tag.startsWith('h')
          ? 'headline'
          : tag === 'li'
            ? 'bullet'
            : 'paragraph';
      rawBlocks.push({ kind, text: inner });
    }
  } else if (card.frontMarkdown && card.frontMarkdown.trim()) {
    const lines = card.frontMarkdown
      .replace(/\{\{(?:@[a-z]+\|)?([^}]+?)\}\}/gi, (_m, inner: string) => {
        const sep = inner.indexOf('::');
        return (sep >= 0 ? inner.slice(0, sep) : inner).trim();
      })
      .replace(/==[a-z]+:([\s\S]*?)==/gi, '$1')
      .replace(/\[(?:red|yellow|green|blue|purple):([\s\S]*?)\]/gi, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|\*|~~|\+\+)/g, '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^[-*+•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
        rawBlocks.push({ kind: 'bullet', text: line.replace(/^(?:[-*+•]|\d+\.)\s+/, '').trim() });
      } else {
        rawBlocks.push({ kind: 'paragraph', text: line.replace(/^#{1,6}\s+/, '').trim() });
      }
    }
  }

  if (rawBlocks.length === 0) {
    const fallback = extractFlashcardBackExcerpt(card, maxChars);
    const blocks: FlashcardBackContentBlock[] = fallback.text
      ? [{ kind: 'paragraph', text: fallback.text }]
      : [];
    return {
      blocks,
      truncated: fallback.truncated,
      density: fallback.text.length <= 90 ? 'compact' : fallback.text.length <= 240 ? 'medium' : 'rich',
    };
  }

  const out: FlashcardBackContentBlock[] = [];
  let usedChars = 0;
  let truncated = false;

  for (let i = 0; i < rawBlocks.length; i++) {
    if (out.length >= maxBlocks) {
      truncated = true;
      break;
    }
    const blk = rawBlocks[i];
    const remaining = maxChars - usedChars;
    if (remaining <= 24) {
      truncated = true;
      break;
    }
    if (blk.text.length > remaining) {
      out.push({
        kind: blk.kind,
        text: `${blk.text.slice(0, Math.max(20, remaining - 1)).trimEnd()}…`,
      });
      usedChars = maxChars;
      truncated = true;
      break;
    }
    out.push(blk);
    usedChars += blk.text.length;
  }

  const density: FlashcardStructuredBackPreview['density'] =
    out.length <= 1 && usedChars <= 100
      ? 'compact'
      : out.length <= 3 && usedChars <= 260
        ? 'medium'
        : 'rich';

  return { blocks: out, truncated, density };
}

/**
 * Extracts spoiler-free structured blocks from a flashcard's FRONT face for Masonry Skim
 * "Hide Answers (Self-Check)" mode so front-only cards retain organic multi-paragraph
 * height variation instead of collapsing into a uniform 3-line grid.
 */
export function extractFlashcardFrontBlocks(
  card: Pick<StoredFsrsCard, 'frontHtml' | 'frontMarkdown' | 'title' | 'cardType'>,
  opts?: { maxBlocks?: number; maxChars?: number },
): FlashcardStructuredBackPreview {
  const maxBlocks = opts?.maxBlocks ?? 6;
  const maxChars = opts?.maxChars ?? 520;
  const rawBlocks: FlashcardBackContentBlock[] = [];

  if (card.frontMarkdown && card.frontMarkdown.trim()) {
    const sanitized = card.frontMarkdown
      .replace(/\{\{(?:@[a-z]+\|)?([^}]+?)\}\}/gi, (_m, inner: string) => {
        const sep = inner.indexOf('::');
        if (sep >= 0) {
          const hint = inner.slice(sep + 2).trim();
          if (hint) return `[${hint}]`;
        }
        return '[ ___ ]';
      })
      .replace(/==[a-z]+:([\s\S]*?)==/gi, '$1')
      .replace(/\[(?:red|yellow|green|blue|purple):([\s\S]*?)\]/gi, '$1')
      .replace(/```[a-z0-9_-]*\n?/gi, '\n')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|\*|~~|\+\+)/g, '');

    const lines = sanitized
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (/^#{1,6}\s+/.test(line)) {
        rawBlocks.push({ kind: 'headline', text: line.replace(/^#{1,6}\s+/, '').trim() });
      } else if (/^[-*+•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
        rawBlocks.push({
          kind: 'bullet',
          text: line.replace(/^(?:[-*+•]|\d+\.)\s+/, '').trim(),
        });
      } else {
        rawBlocks.push({ kind: 'paragraph', text: line });
      }
    }
  } else if (card.frontHtml && card.frontHtml.trim()) {
    let html = card.frontHtml
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
    html = stripKatexToLatexText(html);
    html = html.replace(
      /<(span|button)\b([^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*)>[\s\S]*?<\/\1>/gi,
      (_m, _tag: string, attrs: string) => {
        const hintMatch = /\bdata-hint="([^"]+)"/i.exec(attrs);
        const hint = hintMatch?.[1] ? decodeBasicHtmlEntities(hintMatch[1]).trim() : '';
        return hint ? ` [${hint}] ` : ' [ ___ ] ';
      },
    );

    const blockRe = /<(h[1-6]|p|li|blockquote|div|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    const seen = new Set<string>();
    let match: RegExpExecArray | null;
    while ((match = blockRe.exec(html)) !== null) {
      const tag = match[1].toLowerCase();
      // Skip wrapper divs that still contain inner block tags so we don't duplicate parent + child
      if (tag === 'div' && /<(?:h[1-6]|p|li|blockquote|div|ul|ol|table)\b/i.test(match[2])) {
        continue;
      }
      const inner = decodeBasicHtmlEntities(
        match[2]
          .replace(/<br\s*\/?>/gi, ' · ')
          .replace(/<[^>]+>/g, ' '),
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (!inner) continue;
      // Avoid repeating the card title verbatim as the very first block
      if (rawBlocks.length === 0 && inner === card.title.trim()) continue;
      const dedupeKey = inner.slice(0, 80);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const kind: FlashcardBackContentBlock['kind'] = tag.startsWith('h')
        ? 'headline'
        : tag === 'li'
          ? 'bullet'
          : 'paragraph';
      rawBlocks.push({ kind, text: inner });
    }
  }

  if (rawBlocks.length === 0) {
    const fallback = extractFlashcardFrontExcerpt(card, maxChars);
    if (!fallback) {
      return { blocks: [], truncated: false, density: 'compact' };
    }
    const truncated = fallback.endsWith('…');
    return {
      blocks: [{ kind: 'paragraph', text: fallback }],
      truncated,
      density: fallback.length <= 100 ? 'compact' : fallback.length <= 240 ? 'medium' : 'rich',
    };
  }

  const out: FlashcardBackContentBlock[] = [];
  let usedChars = 0;
  let truncated = false;

  for (let i = 0; i < rawBlocks.length; i++) {
    if (out.length >= maxBlocks) {
      truncated = true;
      break;
    }
    const blk = rawBlocks[i];
    const remaining = maxChars - usedChars;
    if (remaining <= 24) {
      truncated = true;
      break;
    }
    if (blk.text.length > remaining) {
      out.push({
        kind: blk.kind,
        text: `${blk.text.slice(0, Math.max(20, remaining - 1)).trimEnd()}…`,
      });
      usedChars = maxChars;
      truncated = true;
      break;
    }
    out.push(blk);
    usedChars += blk.text.length;
  }

  const density: FlashcardStructuredBackPreview['density'] =
    out.length <= 1 && usedChars <= 100
      ? 'compact'
      : out.length <= 3 && usedChars <= 260
        ? 'medium'
        : 'rich';

  return { blocks: out, truncated, density };
}

/** Supported equal-width column counts for the Pre-Exam Masonry Waterfall (up to 5 cols on wide/full viewports). */
export type MasonryColumnCount = 1 | 2 | 3 | 4 | 5;

/**
 * Strictly equal-width column templates for the Pre-Exam Masonry Waterfall.
 * Every column receives identical pixel width while per-column deterministic height seeds
 * and real content density drive the organic staggered vertical cadence.
 */
export const MASONRY_COLUMN_TEMPLATES: Record<MasonryColumnCount, string> = {
  1: 'repeat(1, minmax(0, 1fr))',
  2: 'repeat(2, minmax(0, 1fr))',
  3: 'repeat(3, minmax(0, 1fr))',
  4: 'repeat(4, minmax(0, 1fr))',
  5: 'repeat(5, minmax(0, 1fr))',
};

/** Independent deterministic per-column seed salts so each column develops its own height rhythm. */
const MASONRY_COLUMN_SEED_SALTS = [
  0x9e3779b1,
  0x85ebca6b,
  0xc2b2ae35,
  0x27d4eb2f,
  0x165667b1,
] as const;

function fnv1a32(input: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Avalanche mix
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

export interface ColumnSeededMasonryProfile {
  /** Independent per-column seed salt used for deterministic height modulation. */
  columnSeed: number;
  /** Normalized deterministic factor in [0, 1] for this (card, column) pair. */
  heightFactor: number;
  /** Dual-side back maximum height in rem (1.5x ceiling up to 33rem = 528px). */
  maxBackHeightRem: number;
  /** Dual-side back structured block budget. */
  maxBackBlocks: number;
  /** Dual-side back character budget. */
  maxBackChars: number;
  /** Front-only self-check maximum height in rem (prevents grid collapse). */
  maxFrontHeightRem: number;
  /** Front-only structured block budget. */
  maxFrontBlocks: number;
  /** Front-only character budget. */
  maxFrontChars: number;
  /** Subtle per-card bottom breathing offset (0–16px) to break horizontal baseline lockstep. */
  extraBottomPadPx: number;
}

export interface MasonryWeightTelemetry {
  cardId: string;
  colIdx: number;
  importanceTier?: ImportanceTier;
  lapses?: number;
  reps?: number;
  masteryLevel?: number; // 1..5 (0 or undefined treated as unassessed)
  boosted?: boolean;
  starred?: boolean;
  flagged?: boolean;
  leechThreshold?: number;
  contentLength?: number; // combined front+back char length
  isCompactCloze?: boolean;
}

export type MasonryVisualWeight = 'hero' | 'elevated' | 'standard' | 'compact';

export type MasonryPrimaryDriver = 'fragility' | 'weakness' | 'intent' | 'roi' | 'mastered';

export interface MasonryWeightBreakdown {
  /** Layer 1: Personal memory fragility = lapseBurden + masteryDelta (-18..+62). */
  personalFragility: number;
  /** Layer 2: Exam importance ROI after mastery attenuation (0..20). */
  effectiveImportance: number;
  /** Layer 3: Explicit learner curation intent (boost/flag/star, 0..16). */
  curationIntent: number;
  /** Layer 4: Deterministic anti-alignment micro-jitter (-6..+6). */
  jitter: number;
  /** Dominant business reason behind this card's visual weight tier. */
  primaryDriver: MasonryPrimaryDriver;
}

export interface WeightedMasonryProfile {
  /** Deterministic 32-bit hash unique to (cardId, colIdx, telemetryBucket). */
  seed: number;
  /** Independent per-column seed salt used for cross-column rhythm independence. */
  columnSeed: number;
  /** Normalized deterministic factor in [0, 1] driving within-tier organic height stagger. */
  heightFactor: number;
  /** Normalized visual priority score in [0, 100] from learning telemetry + controlled jitter. */
  weightScore: number;
  /** 4-tier visual prominence bucket driving vertical scale & subtle emphasis. */
  weightTier: MasonryVisualWeight;
  /** Transparent learner-first 4-layer weight decomposition for telemetry, debugging & tooltips. */
  weightBreakdown: MasonryWeightBreakdown;
  /** Front face maximum height in rem (8.0..18.5rem; respects unclipped floor). */
  frontMaxHeightRem: number;
  /** Back face maximum height in rem (10.5..34.5rem; dramatic organic variance). */
  backMaxHeightRem: number;
  /** Dual-side card minimum height in rem (8.25..21.5rem) ensuring unmistakable rhythm. */
  cardMinHeightRem: number;
  /** Front-only card minimum height in rem (6.75..16.0rem) preventing flat grid collapse. */
  frontOnlyMinHeightRem: number;
  /** Subtle breathing padding class scaled for high-weight hero cards vs compact mastered cards. */
  frontPaddingClass: string;
  /** Subtle Von Restorff left-edge emphasis class for hero/leech cards without noisy colored fills. */
  accentRingClass: string;
  /** Legacy-compatible alias equal to `backMaxHeightRem`. */
  maxBackHeightRem: number;
  /** Legacy-compatible alias equal to `frontMaxHeightRem`. */
  maxFrontHeightRem: number;
  /** Dual-side back structured block budget. */
  maxBackBlocks: number;
  /** Dual-side back character budget. */
  maxBackChars: number;
  /** Front-only structured block budget. */
  maxFrontBlocks: number;
  /** Front-only character budget. */
  maxFrontChars: number;
  /** Subtle per-card bottom breathing offset (px) to break horizontal baseline lockstep. */
  extraBottomPadPx: number;
}

const MASONRY_IMPORTANCE_WEIGHT: Record<ImportanceTier, number> = {
  S: 20,
  A: 14,
  B: 8,
  C: 3,
  D: 0,
};

/**
 * Computes a learner-first deterministic per-card masonry profile (`v4.8.9`):
 * - Layer 1 (~62%): Personal memory fragility — diminishing lapse burden + leech boost
 *   (0..38) + mastery deficit (-18..+24). Personal forgetting risk always outranks static tags.
 * - Layer 2 (~20%): Exam importance ROI (S=20, A=14, B=8, C=3, D=0, unknown=6) gated by
 *   mastery attenuation (0.35x when L4/L5 with 0 lapses; 0.6x when L4/L5 with prior lapses
 *   non-leech; 1.0x when unmastered/leech) so mastered S-tier drops cleanly into `compact`.
 * - Layer 3 (~12-16%): Explicit learner curation intent capped at 16 (boost=10, flag=7, star=4).
 * - Layer 4 (~6%): Deterministic per-card/column FNV-1a micro-jitter (`[-6, +6]`) plus subtle
 *   content length nudge (`0..3`) to break horizontal alignment without inverting priority tiers.
 */
export function computeWeightedMasonryProfile(
  telemetry: MasonryWeightTelemetry,
): WeightedMasonryProfile {
  const safeCardId = typeof telemetry.cardId === 'string' ? telemetry.cardId : String(telemetry.cardId ?? '');
  const rawColIdx = Number.isFinite(telemetry.colIdx) ? Math.floor(telemetry.colIdx) : 0;
  const safeCol = Math.abs(rawColIdx) % MASONRY_COLUMN_SEED_SALTS.length;
  const columnSeed = MASONRY_COLUMN_SEED_SALTS[safeCol];
  const rawLapses =
    typeof telemetry.lapses === 'number' && Number.isFinite(telemetry.lapses)
      ? telemetry.lapses
      : 0;
  const lapses = Math.max(0, Math.floor(rawLapses));
  const rawLeechThreshold =
    typeof telemetry.leechThreshold === 'number' && Number.isFinite(telemetry.leechThreshold)
      ? telemetry.leechThreshold
      : 4;
  const leechThreshold = Math.max(1, Math.floor(rawLeechThreshold));
  const isLeech = lapses >= leechThreshold;
  const masteryLevel =
    typeof telemetry.masteryLevel === 'number' && Number.isFinite(telemetry.masteryLevel)
      ? Math.max(0, Math.min(5, Math.round(telemetry.masteryLevel)))
      : 0;

  // Layer 1 (~62%): Personal memory fragility (diminishing lapse curve + leech + mastery deficit)
  const lapseCurve =
    lapses === 0
      ? 0
      : lapses === 1
        ? 10
        : lapses === 2
          ? 19
          : Math.min(27, 19 + (lapses - 2) * 4);
  const lapseBurden = lapseCurve + (isLeech ? 11 : 0); // 0..38
  const masteryDelta =
    masteryLevel === 1
      ? 24
      : masteryLevel === 2
        ? 16
        : masteryLevel === 0
          ? 10
          : masteryLevel === 3
            ? 6
            : masteryLevel === 4
              ? -10
              : -18;
  const personalFragility = lapseBurden + masteryDelta; // -18..+62

  // Layer 2 (~20%): Exam importance ROI with mastery attenuation gate
  const rawImportance =
    telemetry.importanceTier && telemetry.importanceTier in MASONRY_IMPORTANCE_WEIGHT
      ? MASONRY_IMPORTANCE_WEIGHT[telemetry.importanceTier]
      : 6;
  const masteryAttenuation =
    masteryLevel >= 4 && !isLeech && lapses === 0
      ? 0.35
      : masteryLevel >= 4 && lapses > 0 && !isLeech
        ? 0.6
        : 1.0;
  const effectiveImportance = Math.round(rawImportance * masteryAttenuation); // 0..20

  // Layer 3 (~12-16%): Explicit user curation intent
  const curationIntent = Math.min(
    16,
    (telemetry.boosted ? 10 : 0) + (telemetry.flagged ? 7 : 0) + (telemetry.starred ? 4 : 0),
  );

  // Layer 4 (~6%): Subtle content richness nudge (0..3) & deterministic micro-jitter ([-6, +6])
  const safeContentLength =
    typeof telemetry.contentLength === 'number' && Number.isFinite(telemetry.contentLength)
      ? Math.max(0, telemetry.contentLength)
      : 0;
  const contentNudge =
    safeContentLength > 180
      ? Math.min(3, Math.floor((safeContentLength - 180) / 240))
      : 0;

  // Per-card + per-column deterministic FNV-1a hashes so identical telemetry still staggers organically
  const telemetryBucket = [
    telemetry.importanceTier ?? 'N',
    `L${Math.min(9, lapses)}`,
    `M${Math.max(0, Math.min(5, masteryLevel))}`,
    `B${telemetry.boosted ? 1 : 0}`,
    `F${telemetry.flagged ? 1 : 0}`,
    `S${telemetry.starred ? 1 : 0}`,
  ].join(':');
  const seed = fnv1a32(`${safeCardId}::col-${safeCol}::${telemetryBucket}`, columnSeed);
  const hJitter = fnv1a32(`${safeCardId}::col-${safeCol}::salt`, columnSeed ^ 0x517cc1b7);
  const hHeight = fnv1a32(`${safeCardId}::col-${safeCol}::height`, columnSeed ^ 0x9e3779b9);
  const hPad = fnv1a32(`${safeCardId}::col-${safeCol}::pad`, columnSeed ^ 0xa5a5a5a5);

  const jitter = (hJitter % 13) - 6; // [-6, +6]
  const rawScore =
    18 + personalFragility + effectiveImportance + curationIntent + contentNudge + jitter;
  const weightScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  const primaryDriver: MasonryPrimaryDriver = (() => {
    if (masteryLevel >= 4 && !isLeech && lapses === 0 && curationIntent < 10) {
      return 'mastered';
    }
    if (
      isLeech ||
      (lapseBurden > 0 &&
        lapseBurden >= Math.max(masteryDelta, effectiveImportance, curationIntent))
    ) {
      return 'fragility';
    }
    if (
      curationIntent > 0 &&
      curationIntent >= Math.max(lapseBurden, Math.max(0, masteryDelta), effectiveImportance)
    ) {
      return 'intent';
    }
    if (masteryLevel >= 1 && masteryLevel <= 2 && masteryDelta >= effectiveImportance) {
      return 'weakness';
    }
    if (effectiveImportance > 0 && effectiveImportance >= Math.max(0, masteryDelta)) {
      return 'roi';
    }
    if (masteryDelta > 0) {
      return 'weakness';
    }
    return 'mastered';
  })();

  const weightBreakdown: MasonryWeightBreakdown = {
    personalFragility,
    effectiveImportance,
    curationIntent,
    jitter,
    primaryDriver,
  };

  const weightTier: MasonryVisualWeight =
    weightScore >= 68
      ? 'hero'
      : weightScore >= 45
        ? 'elevated'
        : weightScore >= 22
          ? 'standard'
          : 'compact';

  const tierRange =
    weightTier === 'hero'
      ? [68, 100]
      : weightTier === 'elevated'
        ? [45, 67]
        : weightTier === 'standard'
          ? [22, 44]
          : [0, 21];
  const tierProgress = Math.max(
    0,
    Math.min(1, (weightScore - tierRange[0]) / Math.max(1, tierRange[1] - tierRange[0])),
  );
  const hashHeightFactor = (hHeight % 1000) / 999;
  const heightFactor = Number(
    Math.max(0, Math.min(1, hashHeightFactor * 0.78 + tierProgress * 0.22)).toFixed(4),
  );
  const padFactor = (hPad % 1000) / 999;

  let frontMaxHeightRem: number;
  let backMaxHeightRem: number;
  let cardMinHeightRem: number;
  let frontOnlyMinHeightRem: number;
  let frontPaddingClass: string;
  let accentRingClass: string;
  let maxBackBlocks: number;
  let maxBackChars: number;
  let maxFrontBlocks: number;
  let maxFrontChars: number;
  let extraBottomPadPx: number;

  switch (weightTier) {
    case 'hero': {
      backMaxHeightRem = Number((26.5 + heightFactor * 8.0).toFixed(1)); // 26.5..34.5rem
      frontMaxHeightRem = Number((14.0 + heightFactor * 4.5).toFixed(1)); // 14.0..18.5rem
      cardMinHeightRem = Number((17.5 + heightFactor * 4.0).toFixed(2)); // 17.5..21.5rem
      frontOnlyMinHeightRem = Number((12.5 + heightFactor * 3.5).toFixed(2)); // 12.5..16.0rem
      frontPaddingClass = 'p-4.5';
      accentRingClass = isLeech
        ? 'border-l-[3px] border-l-sem-core/75 shadow-[inset_0_1px_0_rgba(244,63,94,0.06)]'
        : 'border-l-[3px] border-l-primary/70 shadow-[inset_0_1px_0_rgba(59,130,246,0.05)]';
      maxBackBlocks = 6 + Math.round(heightFactor * 3); // 6..9
      maxBackChars = Math.round(760 + heightFactor * 440); // 760..1200
      maxFrontBlocks = 5 + Math.round(heightFactor * 2); // 5..7
      maxFrontChars = Math.round(440 + heightFactor * 260); // 440..700
      extraBottomPadPx = Math.round(6 + padFactor * 12); // 6..18px
      break;
    }
    case 'elevated': {
      backMaxHeightRem = Number((20.0 + heightFactor * 6.0).toFixed(1)); // 20.0..26.0rem
      frontMaxHeightRem = Number((11.5 + heightFactor * 3.0).toFixed(1)); // 11.5..14.5rem
      cardMinHeightRem = Number((13.5 + heightFactor * 3.5).toFixed(2)); // 13.5..17.0rem
      frontOnlyMinHeightRem = Number((10.0 + heightFactor * 2.5).toFixed(2)); // 10.0..12.5rem
      frontPaddingClass = 'p-3.5';
      accentRingClass = isLeech ? 'border-l-[3px] border-l-sem-core/70' : '';
      maxBackBlocks = 5 + Math.round(heightFactor * 2); // 5..7
      maxBackChars = Math.round(520 + heightFactor * 300); // 520..820
      maxFrontBlocks = 4 + Math.round(heightFactor * 2); // 4..6
      maxFrontChars = Math.round(320 + heightFactor * 200); // 320..520
      extraBottomPadPx = Math.round(4 + padFactor * 10); // 4..14px
      break;
    }
    case 'standard': {
      backMaxHeightRem = Number((14.5 + heightFactor * 5.0).toFixed(1)); // 14.5..19.5rem
      frontMaxHeightRem = Number((9.5 + heightFactor * 2.5).toFixed(1)); // 9.5..12.0rem
      cardMinHeightRem = Number((10.5 + heightFactor * 3.0).toFixed(2)); // 10.5..13.5rem
      frontOnlyMinHeightRem = Number((8.25 + heightFactor * 2.0).toFixed(2)); // 8.25..10.25rem
      frontPaddingClass = 'p-3.5';
      accentRingClass = '';
      maxBackBlocks = 3 + Math.round(heightFactor * 2); // 3..5
      maxBackChars = Math.round(340 + heightFactor * 220); // 340..560
      maxFrontBlocks = 3 + Math.round(heightFactor * 1); // 3..4
      maxFrontChars = Math.round(220 + heightFactor * 140); // 220..360
      extraBottomPadPx = Math.round(2 + padFactor * 8); // 2..10px
      break;
    }
    case 'compact': {
      backMaxHeightRem = Number((10.5 + heightFactor * 3.5).toFixed(1)); // 10.5..14.0rem
      frontMaxHeightRem = Number((8.0 + heightFactor * 1.5).toFixed(1)); // 8.0..9.5rem
      cardMinHeightRem = Number((8.25 + heightFactor * 2.0).toFixed(2)); // 8.25..10.25rem
      frontOnlyMinHeightRem = Number((6.75 + heightFactor * 1.25).toFixed(2)); // 6.75..8.0rem
      frontPaddingClass = 'p-3';
      accentRingClass = '';
      maxBackBlocks = 2 + Math.round(heightFactor * 1); // 2..3
      maxBackChars = Math.round(200 + heightFactor * 120); // 200..320
      maxFrontBlocks = 2 + Math.round(heightFactor * 1); // 2..3
      maxFrontChars = Math.round(150 + heightFactor * 90); // 150..240
      extraBottomPadPx = Math.round(padFactor * 6); // 0..6px
      break;
    }
  }

  return {
    seed,
    columnSeed,
    heightFactor,
    weightScore,
    weightTier,
    weightBreakdown,
    frontMaxHeightRem,
    backMaxHeightRem,
    cardMinHeightRem,
    frontOnlyMinHeightRem,
    frontPaddingClass,
    accentRingClass,
    maxBackHeightRem: backMaxHeightRem,
    maxFrontHeightRem: frontMaxHeightRem,
    maxBackBlocks,
    maxBackChars,
    maxFrontBlocks,
    maxFrontChars,
    extraBottomPadPx,
  };
}

/**
 * Computes a deterministic, flicker-free masonry profile using an independent seed per column.
 * Maximum expanded back height is scaled 1.5x from the legacy 22rem ceiling to 33rem (528px).
 * Kept for backward compatibility; prefer `computeWeightedMasonryProfile` for telemetry-weighted cards.
 */
export function computeColumnSeededMasonryProfile(
  cardId: string,
  columnIndex: number,
  isCompactCloze: boolean,
): ColumnSeededMasonryProfile {
  const safeColIdx = Number.isFinite(columnIndex) ? Math.floor(columnIndex) : 0;
  const safeCol = Math.abs(safeColIdx) % MASONRY_COLUMN_SEED_SALTS.length;
  const columnSeed = MASONRY_COLUMN_SEED_SALTS[safeCol];
  const h1 = fnv1a32(`${cardId}#col${safeCol}`, columnSeed);
  const h2 = fnv1a32(`${cardId}#pad${safeCol}`, columnSeed ^ 0xa5a5a5a5);

  const heightFactor = Number(((h1 % 1000) / 999).toFixed(4));
  const padFactor = (h2 % 1000) / 999;

  // Dual-side back ceilings: non-compact cards span 19.0..33.0rem (1.5x of legacy 22rem)
  const maxBackHeightRem = isCompactCloze
    ? Number((14.5 + heightFactor * 10.0).toFixed(1)) // 14.5rem .. 24.5rem
    : Number((19.0 + heightFactor * 14.0).toFixed(1)); // 19.0rem .. 33.0rem

  const maxBackBlocks = isCompactCloze
    ? 3 + Math.round(heightFactor * 3) // 3 .. 6
    : 4 + Math.round(heightFactor * 5); // 4 .. 9

  const maxBackChars = isCompactCloze
    ? Math.round(280 + heightFactor * 420) // 280 .. 700
    : Math.round(440 + heightFactor * 740); // 440 .. 1180

  // Front-only self-check ceilings: wide dynamic range so front-only view never collapses into equal rows
  const maxFrontHeightRem = isCompactCloze
    ? Number((9.5 + heightFactor * 8.0).toFixed(1)) // 9.5rem .. 17.5rem
    : Number((13.0 + heightFactor * 10.0).toFixed(1)); // 13.0rem .. 23.0rem

  const maxFrontBlocks = isCompactCloze
    ? 2 + Math.round(heightFactor * 3) // 2 .. 5
    : 3 + Math.round(heightFactor * 4); // 3 .. 7

  const maxFrontChars = isCompactCloze
    ? Math.round(180 + heightFactor * 240) // 180 .. 420
    : Math.round(280 + heightFactor * 400); // 280 .. 680

  const extraBottomPadPx = Math.round(padFactor * 16); // 0 .. 16px

  return {
    columnSeed,
    heightFactor,
    maxBackHeightRem,
    maxBackBlocks,
    maxBackChars,
    maxFrontHeightRem,
    maxFrontBlocks,
    maxFrontChars,
    extraBottomPadPx,
  };
}

/**
 * Greedy shortest-column-first packer for explicit multi-column masonry layouts.
 * Preserves natural left-to-right reading order on the top row and keeps column bottoms
 * balanced yet organically staggered.
 */
export function distributeMasonryColumns<T>(
  items: readonly T[],
  columnCount: number,
  estimateHeightPx: (item: T, columnIndex: number) => number,
): Array<Array<{ item: T; index: number }>> {
  const cols = Math.max(1, Math.min(5, Math.floor(columnCount)));
  const columns: Array<Array<{ item: T; index: number }>> = Array.from({ length: cols }, () => []);
  const heights = new Array<number>(cols).fill(0);

  for (let i = 0; i < items.length; i++) {
    let bestCol = 0;
    for (let c = 1; c < cols; c++) {
      if (heights[c] < heights[bestCol]) {
        bestCol = c;
      }
    }
    const item = items[i];
    columns[bestCol].push({ item, index: i });
    const est = Math.max(60, estimateHeightPx(item, bestCol));
    heights[bestCol] += est + 14;
  }

  return columns;
}

export function formatCardDueSummary(
  card: StoredFsrsCard,
  nowMs: number,
  isEn: boolean,
): { label: string; tone: 'new' | 'learning' | 'due' | 'scheduled' | 'paused' } {
  if (isCardSuspended(card)) {
    return { label: isEn ? 'Paused' : '已暂停', tone: 'paused' };
  }
  const state = getCardQueueState(card.cardJson);
  if (state === 'new' && card.reps === 0) {
    return { label: isEn ? 'New card' : '未学新卡', tone: 'new' };
  }
  if (state === 'learning' || state === 'relearning') {
    return {
      label: isEn ? `Learning · ${card.reps} rev` : `巩固中 · ${card.reps}次`,
      tone: 'learning',
    };
  }
  const diffMs = card.dueAt - nowMs;
  if (diffMs <= 0) {
    return {
      label: isEn ? `Due now · ${card.reps} rev` : `待复习 · 已复${card.reps}次`,
      tone: 'due',
    };
  }
  const hours = diffMs / 3_600_000;
  if (hours < 24) {
    const h = Math.max(1, Math.round(hours));
    return {
      label: isEn ? `In ${h}h · ${card.reps} rev` : `${h}小时后 · 已复${card.reps}次`,
      tone: 'scheduled',
    };
  }
  const days = Math.max(1, Math.round(hours / 24));
  return {
    label: isEn ? `In ${days}d · ${card.reps} rev` : `${days}天后 · 已复${card.reps}次`,
    tone: 'scheduled',
  };
}

export function sortCatalogFlashcards(
  cards: readonly StoredFsrsCard[],
  sortMode: FlashcardCatalogSortMode,
  deps: {
    getImportanceScore: (conceptId?: string) => number;
    getImportanceTier: (conceptId?: string) => ImportanceTier | undefined;
    getConceptStatus: (conceptId: string) => MasteryStatus | null;
  },
): StoredFsrsCard[] {
  if (sortMode === 'recommended') {
    return [...cards];
  }
  const indexed = cards.map((card, idx) => ({ card, idx }));
  indexed.sort((a, b) => {
    if (sortMode === 'importance_desc') {
      const ta = a.card.conceptId ? deps.getImportanceTier(a.card.conceptId) : undefined;
      const tb = b.card.conceptId ? deps.getImportanceTier(b.card.conceptId) : undefined;
      const wa = ta ? TIER_WEIGHT[ta] : 0;
      const wb = tb ? TIER_WEIGHT[tb] : 0;
      if (wb !== wa) return wb - wa;
      const sa = deps.getImportanceScore(a.card.conceptId);
      const sb = deps.getImportanceScore(b.card.conceptId);
      if (sb !== sa) return sb - sa;
      return a.idx - b.idx;
    }
    if (sortMode === 'weakest_first') {
      const ma = a.card.conceptId
        ? (() => {
            const st = deps.getConceptStatus(a.card.conceptId);
            return st ? masteryToScore(st) : 0;
          })()
        : 3;
      const mb = b.card.conceptId
        ? (() => {
            const st = deps.getConceptStatus(b.card.conceptId);
            return st ? masteryToScore(st) : 0;
          })()
        : 3;
      // Unassessed (0) after weak rated (1-2), before strong (4-5)
      const rank = (m: number) => (m === 0 ? 3.2 : m);
      if (rank(ma) !== rank(mb)) return rank(ma) - rank(mb);
      if (b.card.lapses !== a.card.lapses) return b.card.lapses - a.card.lapses;
      return a.idx - b.idx;
    }
    if (sortMode === 'lapses_desc') {
      if (b.card.lapses !== a.card.lapses) return b.card.lapses - a.card.lapses;
      return b.card.reps - a.card.reps || a.idx - b.idx;
    }
    if (sortMode === 'personal_first') {
      const pa = isPersonalFlashcard(a.card) ? 1 : 0;
      const pb = isPersonalFlashcard(b.card) ? 1 : 0;
      if (pb !== pa) return pb - pa;
      return (b.card.updatedAt || '').localeCompare(a.card.updatedAt || '') || a.idx - b.idx;
    }
    return a.idx - b.idx;
  });
  return indexed.map((item) => item.card);
}
