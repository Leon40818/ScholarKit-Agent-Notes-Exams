/**
 * Pure-string, Node-safe concept flashcard recall cue extractor (zero DOMParser, zero spoilers).
 *
 * Design invariants:
 * - Single-counts KaTeX equations via `/class="[^"]*\bkatex\b(?!-)/g` (immune to `.katex-mathml/.katex-html` double-counting).
 * - Never leaks cloze answers or verbatim body definitions onto the flashcard front.
 * - Surfaces non-spoiler structural hints whenever >= 1 real structural signal exists, while guarding trivial 1-line notes.
 * - Full ZH/EN bilingual localization so live UI language toggles update flashcard cues immediately.
 */

import type { CompiledConceptBlock } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import type { UiLocale } from '@/lib/i18n';
import { replaySystemCardPatch } from '@/lib/minimal-text-patch';

export interface ConceptRecallCues {
  examFocus?: string;
  bulletCount: number;
  formulaCount: number;
  hasCodeBlock: boolean;
  hasTable: boolean;
  hasDiagram: boolean;
  clozeCount: number;
  prereqCount: number;
  subHeadingCount: number;
  /** Compact non-spoiler structural checklist items (empty only for trivial 1-line notes). */
  structureHints: string[];
  /** Actionable non-spoiler recall prompts guiding active retrieval. */
  prompts: string[];
}

const KATEX_SPAN_RE = /class="[^"]*\bkatex\b(?!-)/gi;
const LI_TAG_RE = /<li(?:\s[^>]*)?>/gi;
const CODE_BLOCK_RE = /<pre(?:\s[^>]*)?>/i;
const TABLE_TAG_RE = /<table(?:\s[^>]*)?>/i;
const DIAGRAM_RE = /sk-inline-diagram|<svg(?:\s[^>]*)?>/i;
const HEADING_RE = /<h[3-6](?:\s[^>]*)?>([\s\S]*?)<\/h[3-6]>/gi;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts structured, non-spoiler active-recall cues from a compiled concept using pure string scanning.
 */
export function extractConceptRecallCues(
  concept: CompiledConceptBlock,
  locale: UiLocale = 'zh-CN',
): ConceptRecallCues {
  const isEn = locale === 'en';
  const primaryHtml = isEn
    ? (concept.enHtml || '').trim() || (concept.zhHtml || '').trim()
    : (concept.zhHtml || '').trim() || (concept.enHtml || '').trim();
  const fallbackHtml = isEn
    ? (concept.zhHtml || '').trim()
    : (concept.enHtml || '').trim();
  const structureScanHtml = (concept.enHtml || '').trim() || (concept.zhHtml || '').trim();
  const combinedHtml = `${concept.enHtml || ''}\n${concept.zhHtml || ''}`;

  // Count KaTeX formulas on the primary language side to avoid EN+ZH double-counting
  const formulaCount = (structureScanHtml.match(KATEX_SPAN_RE) ?? []).length;
  const bulletCount = Math.max(
    (structureScanHtml.match(LI_TAG_RE) ?? []).length,
    ((concept.zhHtml || '').match(LI_TAG_RE) ?? []).length,
  );
  const hasCodeBlock = CODE_BLOCK_RE.test(combinedHtml);
  const hasTable = TABLE_TAG_RE.test(combinedHtml);
  const hasDiagram = DIAGRAM_RE.test(combinedHtml);
  const clozeCount = concept.clozeItems?.length ?? 0;
  const prereqCount = concept.prereqs?.length ?? 0;

  // Extract short sub-heading labels (if any) without leaking answers; fallback to alternate language side if needed
  const extractSubHeadings = (html: string): string[] => {
    const out: string[] = [];
    let hMatch: RegExpExecArray | null;
    HEADING_RE.lastIndex = 0;
    while ((hMatch = HEADING_RE.exec(html)) !== null) {
      const label = stripTags(hMatch[1]).slice(0, 48);
      if (label && label.length >= 2 && !out.includes(label)) {
        out.push(label);
      }
      if (out.length >= 4) break;
    }
    return out;
  };
  let subHeadings = extractSubHeadings(primaryHtml);
  if (subHeadings.length < 2 && fallbackHtml && fallbackHtml !== primaryHtml) {
    const altHeadings = extractSubHeadings(fallbackHtml);
    if (altHeadings.length > subHeadings.length) {
      subHeadings = altHeadings;
    }
  }

  // Guard trivial 1-line notes (bulletCount < 2 && formulaCount === 0 && !hasTable && !hasDiagram && !hasCodeBlock && subHeadings.length < 2)
  const hasBodyStructure =
    bulletCount >= 2 ||
    subHeadings.length >= 2 ||
    formulaCount >= 1 ||
    hasTable ||
    hasDiagram ||
    hasCodeBlock;

  const structuralSignals: string[] = [];
  if (bulletCount >= 2) {
    const capped = Math.min(bulletCount, 12);
    structuralSignals.push(
      isEn ? `Includes ~${capped} key points` : `含 ${capped} 条核心要点`,
    );
  }
  if (subHeadings.length >= 2) {
    structuralSignals.push(
      isEn ? `Covers ${subHeadings.length} key aspects` : `分 ${subHeadings.length} 个方面`,
    );
  }
  if (formulaCount >= 1) {
    structuralSignals.push(
      isEn
        ? `Includes ${formulaCount} core ${formulaCount === 1 ? 'formula' : 'formulas'}`
        : `含 ${formulaCount} 处核心公式/推导`,
    );
  }
  if (hasTable) {
    structuralSignals.push(isEn ? 'Includes comparison table' : '含对比辨析表');
  }
  if (hasDiagram) {
    structuralSignals.push(isEn ? 'Includes structural diagram' : '含结构/流程图示');
  }
  if (hasCodeBlock) {
    structuralSignals.push(isEn ? 'Includes code implementation' : '含代码/伪代码实现');
  }
  if (hasBodyStructure && prereqCount >= 1) {
    structuralSignals.push(
      isEn
        ? `Builds on ${prereqCount} ${prereqCount === 1 ? 'prerequisite' : 'prerequisites'}`
        : `衔接 ${prereqCount} 个先修知识点`,
    );
  }

  const structureHints = hasBodyStructure && structuralSignals.length >= 1 ? structuralSignals.slice(0, 4) : [];

  const prompts: string[] = [];
  prompts.push(
    isEn
      ? 'Restate the core definition and the problem it solves in your own words'
      : '用自己的话复述它的核心定义与解决的问题',
  );
  if (formulaCount >= 1) {
    prompts.push(
      isEn
        ? 'Write down the key formula/conditions from memory and explain each symbol'
        : '尝试默写关键公式或成立条件，并说明各符号含义',
    );
  } else if (hasTable) {
    prompts.push(
      isEn
        ? 'Contrast it with confusable concepts and state the exact decision boundary'
        : '说出它与易混淆概念的核心区别与适用边界',
    );
  } else if (hasCodeBlock) {
    prompts.push(
      isEn
        ? 'Walk through the core execution steps, edge cases, and complexity/cost'
        : '口述关键执行步骤、边界条件与复杂度/代价',
    );
  } else if (bulletCount >= 2) {
    prompts.push(
      isEn
        ? `Recall all ${Math.min(bulletCount, 12)} core points, required conditions, and typical counterexamples`
        : `按条回忆 ${Math.min(bulletCount, 12)} 个关键机制、必要条件与典型反例`,
    );
  } else {
    prompts.push(
      isEn
        ? 'Give one typical use case or a common exam pitfall'
        : '举出一个典型应用场景或常见易错陷阱',
    );
  }

  if (subHeadings.length > 0 && prompts.length < 3) {
    prompts.push(
      isEn
        ? `Check coverage: ${subHeadings.slice(0, 3).join(' / ')}`
        : `检查是否涵盖：${subHeadings.slice(0, 3).join(' / ')}`,
    );
  }

  const examFocus = concept.reason?.trim() ? concept.reason.trim().slice(0, 140) : undefined;

  return {
    ...(examFocus ? { examFocus } : {}),
    bulletCount,
    formulaCount,
    hasCodeBlock,
    hasTable,
    hasDiagram,
    clozeCount,
    prereqCount,
    subHeadingCount: subHeadings.length,
    structureHints,
    prompts: prompts.slice(0, 3),
  };
}

/**
 * Builds the non-spoiler structured concept flashcard front HTML.
 * Wraps cue checklists inside `[data-sk-recall-cues="true"]` so mature cards can collapse cues by default.
 */
export function buildConceptCardFrontHtml(
  concept: CompiledConceptBlock,
  locale: UiLocale = 'zh-CN',
): string {
  const isEn = locale === 'en';
  const cues = extractConceptRecallCues(concept, locale);
  const titleEn = escapeHtml(concept.titleEn || '');
  const titleZh = escapeHtml(concept.titleZh || '');
  const primaryTitle = isEn ? titleEn || titleZh : titleZh || titleEn;
  const secondaryTitle = isEn
    ? titleZh && titleZh !== primaryTitle
      ? titleZh
      : ''
    : titleEn && titleEn !== primaryTitle
      ? titleEn
      : '';

  const focusHtml = cues.examFocus
    ? `<p data-sk-callout="focus" class="mt-2 rounded-lg border border-border/70 bg-surface-subtle/60 px-2.5 py-1.5 text-xs text-muted-foreground"><strong class="font-medium text-foreground">${isEn ? 'Exam Focus: ' : '考查重心：'}</strong>${escapeHtml(cues.examFocus)}</p>`
    : '';

  const hintsHtml =
    cues.structureHints.length > 0
      ? `<div data-sk-cue-pills="true" class="mt-2 flex flex-wrap gap-1.5">${cues.structureHints
          .map(
            (h) =>
              `<span data-sk-cue-pill="true" class="inline-flex items-center rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] text-muted-foreground">${escapeHtml(h)}</span>`,
          )
          .join('')}</div>`
      : '';

  const promptsHtml =
    cues.prompts.length > 0
      ? `<ul class="mt-2 space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground list-disc">${cues.prompts
          .map((p) => `<li>${escapeHtml(p)}</li>`)
          .join('')}</ul>`
      : '';

  return [
    `<p data-sk-kicker="concept" class="text-xs font-medium text-primary">${isEn ? 'Concept Active Recall' : '概念主动回忆'}</p>`,
    `<p data-sk-card-title="primary" class="mt-1 text-lg font-semibold leading-snug text-foreground">${primaryTitle}</p>`,
    secondaryTitle
      ? `<p data-sk-card-subtitle="secondary" class="mt-0.5 text-sm text-muted-foreground">${secondaryTitle}</p>`
      : '',
    `<div data-sk-recall-cues="true" class="mt-2.5">`,
    focusHtml,
    hintsHtml,
    promptsHtml,
    `</div>`,
  ]
    .filter(Boolean)
    .join('');
}

/**
 * Hot-refreshes a persisted seeded system flashcard (`concept` or `cloze`) against latest compiled
 * course HTML while replaying any squashed `contentPatch` and 100% preserving all personal FSRS
 * scheduling state, flags, stars, mnemonics, boost metadata, and soft-delete tombstone (`deletedAt`).
 */
export function mergeSeededSystemCardPreservingProgress(
  existing: StoredFsrsCard,
  seeded: StoredFsrsCard,
): StoredFsrsCard {
  if (existing.id !== seeded.id) {
    return existing;
  }
  const replayed = existing.contentPatch
    ? replaySystemCardPatch(seeded, existing.contentPatch)
    : {
        title: seeded.title,
        frontHtml: seeded.frontHtml,
        backHtml: seeded.backHtml,
      };
  if (
    existing.frontHtml === replayed.frontHtml &&
    existing.backHtml === replayed.backHtml &&
    existing.title === replayed.title &&
    existing.moduleId === seeded.moduleId
  ) {
    return existing;
  }
  return {
    ...existing,
    title: replayed.title,
    moduleId: seeded.moduleId,
    moduleIds: seeded.moduleIds,
    frontHtml: replayed.frontHtml,
    backHtml: replayed.backHtml,
  };
}

/**
 * Backward-compatible concept-card wrapper around `mergeSeededSystemCardPreservingProgress`.
 */
export function mergeSeededConceptCardPreservingProgress(
  existing: StoredFsrsCard,
  seeded: StoredFsrsCard,
): StoredFsrsCard {
  if (existing.cardType !== 'concept' || existing.id !== seeded.id) {
    return existing;
  }
  return mergeSeededSystemCardPreservingProgress(existing, seeded);
}
