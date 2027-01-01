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
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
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
