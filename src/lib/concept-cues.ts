/**
 * Pure-string, Node-safe concept flashcard recall cue extractor (zero DOMParser, zero spoilers).
 *
 * Design invariants:
 * - Single-counts KaTeX equations via `/class="[^"]*\bkatex\b(?!-)/g` (immune to `.katex-mathml/.katex-html` double-counting).
 * - Never leaks cloze answers or verbatim body definitions onto the flashcard front.
 * - Never fabricates artificial counts on short cards (< 2 structural signals).
 */

import type { CompiledConceptBlock } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';

export interface ConceptRecallCues {
  examFocus?: string;
  bulletCount: number;
  formulaCount: number;
  hasCodeBlock: boolean;
  hasTable: boolean;
  hasDiagram: boolean;
  clozeCount: number;
  prereqCount: number;
  /** Compact non-spoiler structural checklist items (empty for very short < 2-structure notes). */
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
export function extractConceptRecallCues(concept: CompiledConceptBlock): ConceptRecallCues {
  const primaryHtml = (concept.enHtml || '').trim() || (concept.zhHtml || '').trim();
  const combinedHtml = `${concept.enHtml || ''}\n${concept.zhHtml || ''}`;

  // Count KaTeX formulas on the primary language side to avoid EN+ZH double-counting
  const formulaCount = (primaryHtml.match(KATEX_SPAN_RE) ?? []).length;
  const bulletCount = (primaryHtml.match(LI_TAG_RE) ?? []).length;
  const hasCodeBlock = CODE_BLOCK_RE.test(combinedHtml);
  const hasTable = TABLE_TAG_RE.test(combinedHtml);
  const hasDiagram = DIAGRAM_RE.test(combinedHtml);
  const clozeCount = concept.clozeItems?.length ?? 0;
  const prereqCount = concept.prereqs?.length ?? 0;

  // Extract short sub-heading labels (if any) without leaking answers
  const subHeadings: string[] = [];
  let hMatch: RegExpExecArray | null;
  HEADING_RE.lastIndex = 0;
  while ((hMatch = HEADING_RE.exec(primaryHtml)) !== null) {
    const label = stripTags(hMatch[1]).slice(0, 48);
    if (label && label.length >= 2 && !subHeadings.includes(label)) {
      subHeadings.push(label);
    }
    if (subHeadings.length >= 3) break;
  }

  // Count distinct structural features so short notes (< 2 structures) never show forced counters
  const structuralSignals: string[] = [];
  if (bulletCount >= 2) {
    structuralSignals.push(`核心要点约 ${Math.min(bulletCount, 12)} 条`);
  }
  if (formulaCount >= 1) {
    structuralSignals.push(`含 ${formulaCount} 处核心公式/推导`);
  }
  if (hasTable) {
    structuralSignals.push('含关键维度对比表');
  }
  if (hasDiagram) {
    structuralSignals.push('含结构/流程图示');
  }
  if (hasCodeBlock) {
    structuralSignals.push('含代码/伪代码实现');
  }
  if (prereqCount >= 1) {
    structuralSignals.push(`衔接 ${prereqCount} 个先修知识点`);
  }

  const structureHints = structuralSignals.length >= 2 ? structuralSignals.slice(0, 4) : [];

  const prompts: string[] = [];
  prompts.push('用自己的话复述它的核心定义与解决的问题');
  if (formulaCount >= 1) {
    prompts.push('尝试默写关键公式或成立条件，并说明各符号含义');
  } else if (hasTable) {
    prompts.push('说出它与易混淆概念的核心区别与适用边界');
  } else if (hasCodeBlock) {
    prompts.push('口述关键执行步骤、边界条件与复杂度/代价');
  } else if (bulletCount >= 2) {
    prompts.push('按条回忆关键机制、必要条件与典型反例');
  } else {
    prompts.push('举出一个典型应用场景或常见易错陷阱');
  }

  if (subHeadings.length > 0 && prompts.length < 3) {
    prompts.push(`检查是否涵盖：${subHeadings.join(' / ')}`);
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
    structureHints,
    prompts: prompts.slice(0, 3),
  };
}

/**
 * Builds the non-spoiler structured concept flashcard front HTML.
 * Wraps cue checklists inside `[data-sk-recall-cues="true"]` so mature cards can collapse cues by default.
 */
export function buildConceptCardFrontHtml(concept: CompiledConceptBlock): string {
  const cues = extractConceptRecallCues(concept);
  const titleEn = escapeHtml(concept.titleEn || '');
  const titleZh = escapeHtml(concept.titleZh || '');
  const focusHtml = cues.examFocus
    ? `<p class="mt-2 rounded-lg border border-border/70 bg-surface-subtle/60 px-2.5 py-1.5 text-xs text-muted-foreground"><strong class="font-medium text-foreground">考查重心：</strong>${escapeHtml(cues.examFocus)}</p>`
    : '';

  const hintsHtml =
    cues.structureHints.length > 0
      ? `<div class="mt-2 flex flex-wrap gap-1.5">${cues.structureHints
          .map(
            (h) =>
              `<span class="inline-flex items-center rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] text-muted-foreground">${escapeHtml(h)}</span>`,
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
    `<p class="text-xs font-medium text-primary">概念主动回忆</p>`,
    `<p class="mt-1 text-lg font-semibold leading-snug text-foreground">${titleEn}</p>`,
    titleZh ? `<p class="mt-0.5 text-sm text-muted-foreground">${titleZh}</p>` : '',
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
 * Hot-refreshes a persisted seeded concept flashcard's front/back HTML & module metadata
 * while 100% preserving all personal FSRS scheduling state, flags, stars, mnemonics & boost metadata.
 */
export function mergeSeededConceptCardPreservingProgress(
  existing: StoredFsrsCard,
  seeded: StoredFsrsCard,
): StoredFsrsCard {
  if (existing.cardType !== 'concept' || existing.id !== seeded.id) {
    return existing;
  }
  if (
    existing.frontHtml === seeded.frontHtml &&
    existing.backHtml === seeded.backHtml &&
    existing.title === seeded.title &&
    existing.moduleId === seeded.moduleId
  ) {
    return existing;
  }
  return {
    ...existing,
    title: seeded.title,
    moduleId: seeded.moduleId,
    moduleIds: seeded.moduleIds,
    frontHtml: seeded.frontHtml,
    backHtml: seeded.backHtml,
  };
}
