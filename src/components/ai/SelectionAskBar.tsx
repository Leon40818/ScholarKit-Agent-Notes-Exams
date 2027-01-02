import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  ChevronRight,
  Code2,
  Eraser,
  FileText,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  ListChecks,
  MessageSquarePlus,
  Palette,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  renderSelectionActionPrompt,
  type SelectionActionIconId,
  type SelectionActionRecord,
} from '@/engine/selection-actions';
import type {
  AnnotationTextAnchor,
  ConceptAnnotationRecord,
} from '@/engine/db';
import {
  revealConceptAnnotation,
  useColorLegends,
  useDrawerLayout,
  useInlineClozes,
  useStudy,
  type AiContextSeed,
} from '@/engine/study-context';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  getStudyColorLegendNote,
  getStudyColorShortLabel,
  normalizeStudyColor,
  type ColorLegendChannel,
  type StudyColor,
} from '@/lib/annotation-colors';
import type {
  ClozeStudioSeed,
  DetectedSelectionHighlight,
  DetectedSystemCloze,
} from '@/lib/inline-clozes';
import { extractBilingualSelectionAnchors } from '@/lib/text-decorations';
import {
  HIGHLIGHT_COLOR_STYLES,
  addTextHighlight,
  loadCourseTextHighlights,
  removeTextHighlight,
  type TextHighlightColor,
} from '@/lib/text-highlights';
import { detectIsMac } from '@/lib/shortcuts';
import { MODAL_DIALOG_SELECTOR } from '@/lib/popover-stack';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// Exported Layout Constants & 3-Mode Responsive Matrix
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Primary AI quick actions directly surfaced alongside the primary `Ask AI` button:
 * 1 (`Ask AI`) + 4 quick actions = 5 directly visible AI actions total.
 * Overflow submenu (`More AI Actions (+N)`) appears ONLY when enabled quick actions > 4.
 */
export const PRIMARY_AI_QUICK_ACTION_LIMIT = 4;

export const DESKTOP_MENU_WIDTH = 296;
export const DESKTOP_NOTE_WIDTH = 308;
export const TABLET_DOCK_MAX_WIDTH = 548;

const VIEWPORT_MARGIN = 12;
const DESKTOP_MENU_ESTIMATED_HEIGHT = 248;
const TABLET_DOCK_ESTIMATED_HEIGHT = 144;
const SUBMENU_ESTIMATED_WIDTH = 196;
const SMART_VERTICAL_GAP = 10;
const DESKTOP_EVAL_DEBOUNCE_MS = 65;
const COARSE_EVAL_DEBOUNCE_MS = 220;

export type SelectionMenuMode = 'desktop' | 'tablet' | 'mobile';

export interface ResolveSelectionMenuModeInput {
  viewportWidth: number;
  isCoarsePointer: boolean;
  hasHover?: boolean;
}

/**
 * Explicit 3-tier responsive mode matrix (`specs/05` §2):
 * - `mobile`: `viewportWidth < 640` -> bottom sheet (`w-full max-h-[46dvh]`)
 * - `desktop`: `viewportWidth >= 1024 && !isCoarsePointer` -> `296px` smart-anchored compact hybrid card
 * - `tablet`: `(640 <= viewportWidth < 1024)` or `(viewportWidth >= 1024 && isCoarsePointer)` ->
 *   centered bottom Floating Dock (`<= 548px`) avoiding native touch callouts above selections.
 */
export function resolveSelectionMenuMode(
  input: ResolveSelectionMenuModeInput,
): SelectionMenuMode {
  if (input.viewportWidth < 640) {
    return 'mobile';
  }
  if (input.viewportWidth >= 1024 && !input.isCoarsePointer) {
    return 'desktop';
  }
  return 'tablet';
}

/**
 * Clamps `visualViewport` soft-keyboard lift into `[0, viewportHeight * 0.65]`
 * to filter out Safari rubber-band overscroll artifacts (`specs/05` §4).
 */
export function clampKeyboardLiftPx(rawLiftPx: number, viewportHeight: number): number {
  if (!Number.isFinite(rawLiftPx) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return 0;
  }
  const maxLift = Math.max(0, Math.round(viewportHeight * 0.65));
  return Math.min(maxLift, Math.max(0, Math.round(rawLiftPx)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure Exported Context Guard, Overlap Recolor, Cloze/AI Seeds & Positioning
// ─────────────────────────────────────────────────────────────────────────────

export interface SelectionContextGuardResult {
  canAnnotateExcerpt: boolean;
  showHighlightBar: boolean;
  clozeConceptId: string | undefined;
  isExamContext: boolean;
  /** True when strict CBT mock exam mode suppresses the floating SelectionAskBar popover while preserving native selection & Ctrl+C copy. */
  suppressFloatingMenu: boolean;
}

/**
 * Enforces non-concept context isolation and strict CBT mock exam muting:
 * - Strict CBT mock exam (`strictExamMode: true`) -> suppresses the floating popover completely
 *   without interfering with native browser text selection or `Ctrl+C` copy.
 * - Valid concept card -> full highlight + excerpt note + linked cloze.
 * - Exam question (`questionId`, no valid `conceptId`) -> hide highlight bar, disable excerpt note,
 *   keep cloze (`conceptId: undefined`), search, and Ask AI.
 * - Module intro / non-concept callout -> disable excerpt note and NEVER fall back to concept 1.
 */
export function resolveSelectionContextGuard(input: {
  conceptId?: string;
  questionId?: string;
  examId?: string;
  hasValidConcept: boolean;
  strictExamMode?: boolean;
}): SelectionContextGuardResult {
  if (input.strictExamMode) {
    return {
      canAnnotateExcerpt: false,
      showHighlightBar: false,
      clozeConceptId: undefined,
      isExamContext: true,
      suppressFloatingMenu: true,
    };
  }
  const isValidConcept = Boolean(input.conceptId && input.hasValidConcept);
  const isExamContext = Boolean((input.questionId || input.examId) && !isValidConcept);
  return {
    canAnnotateExcerpt: isValidConcept,
    showHighlightBar: !isExamContext,
    clozeConceptId: isValidConcept ? input.conceptId : undefined,
    isExamContext,
    suppressFloatingMenu: false,
  };
}

function normalizeOverlapText(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

function quotesOverlap(aRaw: string, bRaw: string): boolean {
  const a = normalizeOverlapText(aRaw);
  const b = normalizeOverlapText(bRaw);
  if (a.length < 2 || b.length < 2) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  return false;
}

export interface ExcerptOverlapMatchResult {
  matches: ConceptAnnotationRecord[];
  /** Non-null ONLY when selection overlaps EXACTLY 1 existing excerpt annotation. */
  singleRecolorTarget: ConceptAnnotationRecord | null;
}

/**
 * Precision overlap detection for one-click wavy underline recoloring:
 * - Exactly 1 overlapping excerpt annotation -> dot click directly recolors without opening form.
 * - 0 or >=2 overlapping excerpt annotations -> dot click always opens new note morph card.
 */
export function findOverlappingExcerptAnnotations(
  annotations: readonly ConceptAnnotationRecord[],
  selectionText: string,
  anchors: readonly AnnotationTextAnchor[] = [],
): ExcerptOverlapMatchResult {
  const selectionProbes = Array.from(
    new Set(
      [selectionText, ...anchors.map((a) => a.quote)]
        .map((q) => normalizeOverlapText(q))
        .filter((q) => q.length >= 2),
    ),
  );
  if (selectionProbes.length === 0) {
    return { matches: [], singleRecolorTarget: null };
  }

  const matches: ConceptAnnotationRecord[] = [];
  for (const ann of annotations) {
    const scope = ann.scope ?? (ann.quote || ann.anchors?.length ? 'excerpt' : 'concept');
    if (scope !== 'excerpt') continue;

    const annQuotes = [ann.quote ?? '', ...(ann.anchors?.map((a) => a.quote) ?? [])].filter(
      Boolean,
    );
    const hit = annQuotes.some((aq) => selectionProbes.some((sp) => quotesOverlap(aq, sp)));
    if (hit) {
      matches.push(ann);
    }
  }

  return {
    matches,
    singleRecolorTarget: matches.length === 1 ? matches[0] : null,
  };
}

export interface SelectionSeedSource {
  text: string;
  anchors: AnnotationTextAnchor[];
  primaryLang?: 'en' | 'zh';
  conceptId?: string;
  examId?: string;
  questionId?: string;
  sourceLabel?: string;
  detectedHighlights?: DetectedSelectionHighlight[];
  detectedSystemClozes?: DetectedSystemCloze[];
}

/**
 * Builds the `AiContextSeed` passed to `openAiTutor`:
 * always forwards extracted `selectionAnchors` and `anchorLang` alongside `selectedText`,
 * keeping built-in actions strictly pre-fill (`autoSubmit: false`).
 */
export function buildSelectionAiSeed(
  source: SelectionSeedSource,
  options?: {
    promptPreset?: string;
    promptModeId?: string;
    enableSearch?: boolean;
    enableDraw?: boolean;
    customAutoSend?: boolean;
    fallbackSourceLabel?: string;
  },
): AiContextSeed {
  const shouldAutoSend = options?.customAutoSend === true;
  const seed: AiContextSeed = {
    selectedText: source.text,
    ...(source.anchors.length > 0 ? { selectionAnchors: source.anchors } : {}),
    ...(source.primaryLang ? { anchorLang: source.primaryLang } : {}),
    conceptId: source.conceptId,
    examId: source.examId,
    questionId: source.questionId,
    sourceLabel: source.sourceLabel || options?.fallbackSourceLabel || '划词提问',
    promptPreset: options?.promptPreset,
    promptModeId: options?.promptModeId,
    ...(options?.enableSearch ? { enableSearch: true } : {}),
    ...(options?.enableDraw ? { enableDraw: true } : {}),
    autoSubmit: false,
  };
  if (shouldAutoSend) {
    seed.autoSubmit = shouldAutoSend;
  }
  return seed;
}

/**
 * Pure builder producing a `ClozeStudioSeed` for `<ClozeStudioModal>` (`specs/04` §4.1),
 * preserving bilingual anchor context and detected highlights / system clozes.
 */
export function buildSelectionClozeStudioSeed(
  source: SelectionSeedSource,
  options: {
    courseId: string;
    moduleId?: string;
    clozeConceptId?: string;
    fallbackLang: 'en' | 'zh';
    resolvedLabel: string;
  },
): ClozeStudioSeed {
  const primaryAnchor = source.anchors[0];
  const selectedText = (primaryAnchor?.quote ?? source.text).trim();
  const lang = primaryAnchor?.lang ?? source.primaryLang ?? options.fallbackLang;
  return {
    mode: 'create',
    courseId: options.courseId,
    ...(options.moduleId ? { moduleId: options.moduleId } : {}),
    ...(options.clozeConceptId ? { conceptId: options.clozeConceptId } : {}),
    lang,
    sourceLabel: options.resolvedLabel,
    selectedText,
    ...(primaryAnchor?.prefixContext ? { prefixContext: primaryAnchor.prefixContext } : {}),
    ...(primaryAnchor?.suffixContext ? { suffixContext: primaryAnchor.suffixContext } : {}),
    ...(source.detectedHighlights && source.detectedHighlights.length > 0
      ? { detectedHighlights: source.detectedHighlights }
      : {}),
    ...(source.detectedSystemClozes && source.detectedSystemClozes.length > 0
      ? { detectedSystemClozes: source.detectedSystemClozes }
      : {}),
  };
}

export interface SelectionRectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SanitizedSelectionGeometry {
  rects: SelectionRectLike[];
  firstRect: SelectionRectLike;
  lastRect: SelectionRectLike;
  boundingRect: SelectionRectLike;
}

/**
 * Filters raw client rects strictly to visible non-zero boxes (`width > 0.5 && height > 0.5`)
 * and synthesizes clean `firstRect`, `lastRect`, and aggregated `boundingRect`.
 */
export function sanitizeClientRectList(
  rawRects: readonly SelectionRectLike[],
): SanitizedSelectionGeometry | null {
  const rects = rawRects.filter(
    (r) =>
      Number.isFinite(r.left) &&
      Number.isFinite(r.top) &&
      Number.isFinite(r.width) &&
      Number.isFinite(r.height) &&
      r.width > 0.5 &&
      r.height > 0.5,
  );
  if (rects.length === 0) return null;

  let minLeft = rects[0].left;
  let maxRight = rects[0].right;
  let minTop = rects[0].top;
  let maxBottom = rects[0].bottom;

  for (let i = 1; i < rects.length; i++) {
    const r = rects[i];
    if (r.left < minLeft) minLeft = r.left;
    if (r.right > maxRight) maxRight = r.right;
    if (r.top < minTop) minTop = r.top;
    if (r.bottom > maxBottom) maxBottom = r.bottom;
  }

  return {
    rects,
    firstRect: rects[0],
    lastRect: rects[rects.length - 1],
    boundingRect: {
      left: minLeft,
      right: maxRight,
      top: minTop,
      bottom: maxBottom,
      width: Math.max(0, maxRight - minLeft),
      height: Math.max(0, maxBottom - minTop),
    },
  };
}

export type SelectionMenuPlacement = 'below' | 'above' | 'side';

export interface SmartSelectionPositionParams {
  boundingRect?: SelectionRectLike;
  firstRect: SelectionRectLike;
  lastRect: SelectionRectLike;
  pointerX: number | null;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  leftLimit?: number;
  rightLimit: number;
  topSafeMargin?: number;
  bottomSafeMargin?: number;
}

export interface ComputedMenuPosition {
  left: number;
  top: number;
  placement: SelectionMenuPlacement;
  side?: 'left' | 'right';
}

function synthesizeBoundingRect(
  firstRect: SelectionRectLike,
  lastRect: SelectionRectLike,
): SelectionRectLike {
  const left = Math.min(firstRect.left, lastRect.left);
  const right = Math.max(firstRect.right, lastRect.right);
  const top = Math.min(firstRect.top, lastRect.top);
  const bottom = Math.max(firstRect.bottom, lastRect.bottom);
  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/**
 * 4-tier smart desktop menu positioning algorithm (`specs/05` §5):
 * 1. Horizontal anchor denoising: blends `0.6 * pointerX + 0.4 * selCenterX` ONLY when
 *    `pointerX` lies within `[boundingRect.left - 32, boundingRect.right + 32]`; otherwise
 *    centers directly on `selCenterX`, clamped to `[leftLimit + 12, rightLimit - menuWidth - 12]`.
 * 2. Vertical 4-tier fallback:
 *    - Priority 1 (`below`): `lastRect.bottom + 10` if `<= viewportHeight - bottomSafeMargin - menuHeight`
 *    - Priority 2 (`above`): `firstRect.top - menuHeight - 10` if `>= topSafeMargin`
 *    - Priority 3 (`side`): tall cross-screen selections (`boundingRect.height > viewportHeight * 0.6`)
 *      dock beside `boundingRect.right + 12` (within `rightLimit`) or `boundingRect.left - menuWidth - 12`
 *      (within `leftLimit`), vertically centered in the viewport safe zone.
 *    - Fallback 4: clamped cleanly inside `[topSafeMargin, viewportHeight - bottomSafeMargin - menuHeight]`.
 */
export function computeSmartSelectionPosition(
  params: SmartSelectionPositionParams,
): ComputedMenuPosition {
  const boundingRect =
    params.boundingRect ?? synthesizeBoundingRect(params.firstRect, params.lastRect);
  const leftLimit = Math.max(0, params.leftLimit ?? 0);
  const topSafe = Math.max(8, params.topSafeMargin ?? 56);
  const bottomSafe = Math.max(VIEWPORT_MARGIN, params.bottomSafeMargin ?? VIEWPORT_MARGIN);

  const minLeft = leftLimit + VIEWPORT_MARGIN;
  const maxLeft = Math.max(minLeft, params.rightLimit - params.menuWidth - VIEWPORT_MARGIN);

  const selCenterX = (params.lastRect.left + params.lastRect.right) / 2;
  const hasValidPointerX =
    params.pointerX !== null &&
    Number.isFinite(params.pointerX) &&
    params.pointerX >= boundingRect.left - 32 &&
    params.pointerX <= boundingRect.right + 32;

  const anchorX = hasValidPointerX
    ? 0.6 * (params.pointerX as number) + 0.4 * selCenterX
    : selCenterX;

  const clampedHorizontalLeft = Math.round(
    Math.min(maxLeft, Math.max(minLeft, anchorX - params.menuWidth / 2)),
  );

  const maxTop = Math.max(topSafe, params.viewportHeight - params.menuHeight - bottomSafe);
  const preferBelowTop = params.lastRect.bottom + SMART_VERTICAL_GAP;
  const preferAboveTop = params.firstRect.top - params.menuHeight - SMART_VERTICAL_GAP;

  // Tier 1: Below selection end line
  if (preferBelowTop + params.menuHeight <= params.viewportHeight - bottomSafe) {
    return {
      left: clampedHorizontalLeft,
      top: Math.round(Math.min(maxTop, Math.max(topSafe, preferBelowTop))),
      placement: 'below',
    };
  }

  // Tier 2: Flip above selection start line
  if (preferAboveTop >= topSafe) {
    return {
      left: clampedHorizontalLeft,
      top: Math.round(Math.min(maxTop, Math.max(topSafe, preferAboveTop))),
      placement: 'above',
    };
  }

  // Tier 3: Tall selection side docking (never paste menu across the middle of a long paragraph)
  if (boundingRect.height > params.viewportHeight * 0.6) {
    const safeZoneHeight = Math.max(0, params.viewportHeight - bottomSafe - topSafe);
    const centeredSideTop = Math.round(
      Math.min(maxTop, Math.max(topSafe, topSafe + (safeZoneHeight - params.menuHeight) / 2)),
    );

    const rightDockCandidate = Math.round(boundingRect.right + VIEWPORT_MARGIN);
    if (rightDockCandidate + params.menuWidth <= params.rightLimit) {
      return {
        left: Math.max(minLeft, Math.min(maxLeft, rightDockCandidate)),
        top: centeredSideTop,
        placement: 'side',
        side: 'right',
      };
    }

    const leftDockCandidate = Math.round(
      boundingRect.left - params.menuWidth - VIEWPORT_MARGIN,
    );
    if (leftDockCandidate >= leftLimit) {
      return {
        left: Math.max(leftLimit, Math.min(maxLeft, leftDockCandidate)),
        top: centeredSideTop,
        placement: 'side',
        side: 'left',
      };
    }
  }

  // Tier 4: Clamped viewport safe-margin fallback
  const spaceBelow = params.viewportHeight - bottomSafe - params.lastRect.bottom;
  const spaceAbove = params.firstRect.top - topSafe;
  const preferBelowFallback = spaceBelow >= spaceAbove;
  const rawFallbackTop = preferBelowFallback ? preferBelowTop : preferAboveTop;

  return {
    left: clampedHorizontalLeft,
    top: Math.round(Math.min(maxTop, Math.max(topSafe, rawFallbackTop))),
    placement: preferBelowFallback ? 'below' : 'above',
  };
}

/**
 * Backward-compatible alias delegating directly to `computeSmartSelectionPosition`
 * so legacy callers and tests remain 100% source-compatible.
 */
export function computeSelectionMenuPosition(
  params: SmartSelectionPositionParams,
): ComputedMenuPosition {
  return computeSmartSelectionPosition(params);
}

// ─────────────────────────────────────────────────────────────────────────────
// DOM Geometry, Bilingual Grid Rect Sanitization & Decoration Fallback Scanner
// ─────────────────────────────────────────────────────────────────────────────

function getElementFromNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  if (node.nodeType === Node.ELEMENT_NODE) return node as HTMLElement;
  return node.parentElement;
}

function resolveBilingualCellLang(node: Node | null): 'en' | 'zh' | null {
  const el = getElementFromNode(node);
  if (!el) return null;
  const cell = el.closest<HTMLElement>('[data-bilingual-cell], [data-bilingual-part]');
  if (!cell) return null;
  const raw =
    cell.getAttribute('data-bilingual-cell') ?? cell.getAttribute('data-bilingual-part');
  return raw === 'en' || raw === 'zh' ? raw : null;
}

function toPlainRect(r: DOMRect | SelectionRectLike): SelectionRectLike {
  return {
    left: r.left,
    right: r.right,
    top: r.top,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

/**
 * Bilingual CSS Grid multi-row selection rect sanitizer (`specs/05` §5.0 & EGM R1-P1-6):
 * When selection start and end share the same bilingual column (`[data-bilingual-cell="en"|"zh"]`),
 * collects non-zero client rects (`width > 0.5 && height > 0.5`) ONLY from text nodes inside
 * that language column, eliminating opposite-column interleaved rects in CSS Grid rows.
 */
export function extractSanitizedSelectionGeometry(
  range: Range,
): SanitizedSelectionGeometry | null {
  const startLang = resolveBilingualCellLang(range.startContainer);
  const endLang = resolveBilingualCellLang(range.endContainer);

  if (
    startLang &&
    endLang &&
    startLang === endLang &&
    typeof document !== 'undefined' &&
    typeof document.createTreeWalker === 'function' &&
    typeof document.createRange === 'function'
  ) {
    const common = range.commonAncestorContainer;
    const walkRoot =
      common.nodeType === Node.ELEMENT_NODE
        ? (common as Element)
        : (common.parentElement ?? document.body);

    const sameColumnRects: SelectionRectLike[] = [];
    const subRange = document.createRange();
    const walker = document.createTreeWalker(walkRoot, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.sk-ann-badge, .katex-mathml, .no-print, script, style')) {
          return NodeFilter.FILTER_REJECT;
        }
        const nodeLang = resolveBilingualCellLang(node);
        if (nodeLang && nodeLang !== startLang) {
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
      const textVal = cur.nodeValue ?? '';
      if (textVal.trim().length > 0) {
        const startOffset = cur === range.startContainer ? range.startOffset : 0;
        const endOffset = cur === range.endContainer ? range.endOffset : textVal.length;
        if (endOffset > startOffset) {
          try {
            subRange.setStart(cur, startOffset);
            subRange.setEnd(cur, endOffset);
            for (const r of Array.from(subRange.getClientRects())) {
              sameColumnRects.push(toPlainRect(r));
            }
          } catch {
            // ignore detached text nodes
          }
        }
      }
      cur = walker.nextNode() as Text | null;
    }

    const sanitizedColumn = sanitizeClientRectList(sameColumnRects);
    if (sanitizedColumn) {
      return sanitizedColumn;
    }
  }

  const rawRects = Array.from(range.getClientRects()).map(toPlainRect);
  const sanitized = sanitizeClientRectList(rawRects);
  if (sanitized) return sanitized;

  const bounding = toPlainRect(range.getBoundingClientRect());
  return sanitizeClientRectList([bounding]);
}

function readTopbarSafeMarginPx(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 56;
  try {
    const rootStyle = window.getComputedStyle(document.documentElement);
    const raw = rootStyle.getPropertyValue('--sk-topbar-h').trim();
    if (!raw) return 56;
    if (raw.endsWith('rem')) {
      const remVal = Number.parseFloat(raw);
      const rootFontPx = Number.parseFloat(rootStyle.fontSize) || 16;
      if (Number.isFinite(remVal)) {
        return Math.max(8, Math.round(remVal * rootFontPx) + 8);
      }
    }
    const pxVal = Number.parseFloat(raw);
    if (Number.isFinite(pxVal)) {
      return Math.max(8, Math.round(pxVal) + 8);
    }
  } catch {
    // ignore computed style errors
  }
  return 56;
}

function measureMainReadingHorizontalBounds(
  shouldPushMainForDrawer: boolean,
  effectiveDrawerWidth: number,
): { leftLimit: number; rightLimit: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { leftLimit: 0, rightLimit: 1280 };
  }
  const vw = window.innerWidth;
  let leftLimit = 0;
  let rightLimit = shouldPushMainForDrawer ? Math.max(320, vw - effectiveDrawerWidth) : vw;

  const leftSidebar = document.querySelector<HTMLElement>('[data-testid="desktop-left-sidebar"]');
  if (leftSidebar) {
    const r = leftSidebar.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.right < vw * 0.5) {
      leftLimit = Math.max(leftLimit, Math.round(r.right));
    }
  }

  const rightToc = document.querySelector<HTMLElement>('[data-testid="desktop-right-toc"]');
  if (rightToc) {
    const r = rightToc.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.left > leftLimit + 300) {
      rightLimit = Math.min(rightLimit, Math.round(r.left));
    }
  }

  return {
    leftLimit,
    rightLimit: Math.max(leftLimit + 320, rightLimit),
  };
}

function findEnclosingScrollContainer(node: Node | null): HTMLElement | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  let el = getElementFromNode(node);
  while (el && el !== document.body && el !== document.documentElement) {
    try {
      const style = window.getComputedStyle(el);
      const overflowY = style.overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
        el.scrollHeight > el.clientHeight + 2
      ) {
        return el;
      }
    } catch {
      // ignore style lookup failures
    }
    el = el.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

function isIgnoredSelectionTarget(el: HTMLElement | null): boolean {
  if (!el) return true;
  return Boolean(
    el.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="alertdialog"], [data-testid="context-drawer"], [data-testid="selection-ask-bar"], [data-testid="selection-more-actions-menu"], header, nav, .no-print',
    ),
  );
}

function collectIntersectingHighlightIds(
  range: Range,
  courseId: string,
  moduleId: string | undefined,
  conceptId: string | undefined,
  selectedText: string,
): string[] {
  const ids = new Set<string>();
  const commonEl = getElementFromNode(range.commonAncestorContainer);
  const ancestorMark = commonEl?.closest<HTMLElement>('[data-sk-highlight-id], [data-sk-hl-id]');
  if (ancestorMark) {
    const id =
      ancestorMark.getAttribute('data-sk-highlight-id') ??
      ancestorMark.getAttribute('data-sk-hl-id');
    if (id) ids.add(id);
  }

  const root = commonEl ?? document.body;
  if (root && typeof root.querySelectorAll === 'function') {
    const marks = root.querySelectorAll<HTMLElement>('[data-sk-highlight-id], [data-sk-hl-id]');
    for (const mark of Array.from(marks)) {
      try {
        if (range.intersectsNode(mark)) {
          const id =
            mark.getAttribute('data-sk-highlight-id') ?? mark.getAttribute('data-sk-hl-id');
          if (id) ids.add(id);
        }
      } catch {
        // ignore detached range checks
      }
    }
  }

  if (ids.size === 0 && selectedText.length >= 2) {
    const existing = loadCourseTextHighlights(courseId, moduleId);
    for (const rec of existing) {
      if (conceptId && rec.conceptId && rec.conceptId !== conceptId) continue;
      if (quotesOverlap(rec.text, selectedText)) {
        ids.add(rec.id);
      }
    }
  }

  return Array.from(ids);
}

type MaybeEnrichedBilingualExtraction = ReturnType<typeof extractBilingualSelectionAnchors> & {
  detectedHighlights?: DetectedSelectionHighlight[];
  detectedSystemClozes?: DetectedSystemCloze[];
  detectedCustomClozes?: Array<{
    userClozeId: string;
    text: string;
    hint?: string;
    start: number;
    end: number;
  }>;
};

function collectIntersectingClozeIds(
  range: Range,
  extracted: MaybeEnrichedBilingualExtraction,
  primaryLang: 'en' | 'zh' | undefined,
): { matchedSystemClozeIds: string[]; matchedCustomClozeIds: string[] } {
  const sysIds = new Set<string>();
  const customIds = new Set<string>();

  for (const item of extracted.detectedSystemClozes ?? []) {
    if (item.clozeId) sysIds.add(item.clozeId);
  }
  for (const item of extracted.detectedCustomClozes ?? []) {
    if (item.userClozeId) customIds.add(item.userClozeId);
  }

  const commonEl = getElementFromNode(range.commonAncestorContainer);
  const startEl = getElementFromNode(range.startContainer);
  const endEl = getElementFromNode(range.endContainer);

  const inspectEl = (el: HTMLElement | null) => {
    if (!el) return;
    if (primaryLang) {
      const elLang = resolveBilingualCellLang(el);
      if (elLang && elLang !== primaryLang) return;
    }
    const sysId = el.getAttribute('data-cloze-id')?.trim();
    if (sysId) sysIds.add(sysId);
    const userId = el.getAttribute('data-user-cloze-id')?.trim();
    if (userId) customIds.add(userId);
  };

  inspectEl(commonEl?.closest<HTMLElement>('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]') ?? null);
  inspectEl(startEl?.closest<HTMLElement>('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]') ?? null);
  inspectEl(endEl?.closest<HTMLElement>('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]') ?? null);

  if (commonEl && typeof commonEl.querySelectorAll === 'function') {
    const nodes = commonEl.querySelectorAll<HTMLElement>(
      '.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]',
    );
    for (const el of Array.from(nodes)) {
      try {
        if (!range.intersectsNode(el)) continue;
        // Guard against zero-length boundary touch at the start/end of an element
        const elRange = document.createRange();
        elRange.selectNodeContents(el);
        const endsAtOrBeforeStart =
          range.compareBoundaryPoints(Range.END_TO_START, elRange) >= 0;
        const startsAtOrAfterEnd =
          range.compareBoundaryPoints(Range.START_TO_END, elRange) <= 0;
        if (endsAtOrBeforeStart || startsAtOrAfterEnd) continue;
      } catch {
        continue;
      }
      inspectEl(el);
    }
  }

  return {
    matchedSystemClozeIds: Array.from(sysIds),
    matchedCustomClozeIds: Array.from(customIds),
  };
}

/**
 * Zero-coupling fallback decoration scanner when `extractBilingualSelectionAnchors`
 * does not supply `detectedHighlights` / `detectedSystemClozes`.
 */
function resolveSelectionDecorations(
  extracted: MaybeEnrichedBilingualExtraction,
  range: Range,
  selectedText: string,
  courseId: string,
  moduleId: string | undefined,
  conceptId: string | undefined,
  primaryLang: 'en' | 'zh' | undefined,
): {
  detectedHighlights: DetectedSelectionHighlight[];
  detectedSystemClozes: DetectedSystemCloze[];
} {
  let detectedHighlights: DetectedSelectionHighlight[] | undefined = Array.isArray(
    extracted.detectedHighlights,
  )
    ? extracted.detectedHighlights
    : undefined;

  let detectedSystemClozes: DetectedSystemCloze[] | undefined = Array.isArray(
    extracted.detectedSystemClozes,
  )
    ? extracted.detectedSystemClozes
    : undefined;

  if (!detectedHighlights) {
    const found: DetectedSelectionHighlight[] = [];
    const seenKeys = new Set<string>();
    const existingRecords = loadCourseTextHighlights(courseId, moduleId);
    const recordById = new Map(existingRecords.map((r) => [r.id, r]));

    const commonEl = getElementFromNode(range.commonAncestorContainer);
    const root = commonEl?.closest('[data-concept-id]') ?? commonEl ?? document.body;

    if (root && typeof root.querySelectorAll === 'function') {
      const marks = root.querySelectorAll<HTMLElement>('[data-sk-hl-id], [data-sk-highlight-id]');
      const byIdFragments = new Map<string, { color: StudyColor; parts: string[] }>();
      for (const mark of Array.from(marks)) {
        try {
          if (!range.intersectsNode(mark)) continue;
        } catch {
          continue;
        }
        if (primaryLang) {
          const markLang = resolveBilingualCellLang(mark);
          if (markLang && markLang !== primaryLang) continue;
        }
        const id =
          mark.getAttribute('data-sk-hl-id') ?? mark.getAttribute('data-sk-highlight-id');
        if (!id) continue;
        const stored = recordById.get(id);
        const classMatch = Array.from(mark.classList)
          .find((cls) => cls.startsWith('sk-hl-'))
          ?.slice('sk-hl-'.length);
        const color =
          stored?.color ??
          normalizeStudyColor(mark.getAttribute('data-sk-hl-color') ?? classMatch);
        if (!color) continue;
        const frag = (mark.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!frag) continue;
        const prev = byIdFragments.get(id);
        if (prev) {
          prev.parts.push(frag);
        } else {
          byIdFragments.set(id, { color, parts: [frag] });
        }
      }

      for (const [id, info] of byIdFragments.entries()) {
        const storedText = recordById.get(id)?.text;
        const candidateText =
          storedText && selectedText.includes(storedText)
            ? storedText
            : info.parts.join('').trim();
        if (!candidateText) continue;
        const idx = selectedText.indexOf(candidateText);
        if (idx >= 0) {
          const key = `${id}:${idx}:${idx + candidateText.length}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            found.push({
              highlightId: id,
              color: info.color,
              text: candidateText,
              start: idx,
              end: idx + candidateText.length,
            });
          }
        }
      }
    }

    if (found.length === 0 && selectedText.length >= 2) {
      for (const rec of existingRecords) {
        if (conceptId && rec.conceptId && rec.conceptId !== conceptId) continue;
        if (primaryLang && rec.lang && rec.lang !== primaryLang) continue;
        const idx = selectedText.indexOf(rec.text);
        if (idx >= 0) {
          const key = `${rec.id}:${idx}:${idx + rec.text.length}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            found.push({
              highlightId: rec.id,
              color: rec.color,
              text: rec.text,
              start: idx,
              end: idx + rec.text.length,
            });
          }
        }
      }
    }

    detectedHighlights = found.sort((a, b) => a.start - b.start || b.end - a.end);
  }

  if (!detectedSystemClozes) {
    const clozes: DetectedSystemCloze[] = [];
    const seenClozeIds = new Set<string>();
    const commonEl = getElementFromNode(range.commonAncestorContainer);
    const root = commonEl?.closest('[data-concept-id]') ?? commonEl ?? document.body;

    if (root && typeof root.querySelectorAll === 'function') {
      const nodes = root.querySelectorAll<HTMLElement>('.sk-cloze[data-cloze-id]');
      for (const el of Array.from(nodes)) {
        try {
          if (!range.intersectsNode(el)) continue;
        } catch {
          continue;
        }
        if (primaryLang) {
          const elLang = resolveBilingualCellLang(el);
          if (elLang && elLang !== primaryLang) continue;
        }
        const clozeId = el.getAttribute('data-cloze-id')?.trim();
        if (!clozeId || seenClozeIds.has(clozeId)) continue;
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const idx = selectedText.indexOf(text);
        seenClozeIds.add(clozeId);
        const hint = el.getAttribute('data-hint')?.trim() || undefined;
        clozes.push({
          clozeId,
          text,
          ...(hint ? { hint } : {}),
          start: idx >= 0 ? idx : 0,
          end: idx >= 0 ? idx + text.length : selectedText.length,
        });
      }
    }
    detectedSystemClozes = clozes.sort((a, b) => a.start - b.start);
  }

  return {
    detectedHighlights,
    detectedSystemClozes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Component Visual Constants (Unified 5-Color System: Red -> Yellow -> Green -> Blue -> Purple)
// ─────────────────────────────────────────────────────────────────────────────

const STUDY_UNDERLINE_VISUALS: Readonly<
  Record<StudyColor, { dotClass: string; waveClass: string }>
> = {
  red: {
    dotClass: 'bg-[#E11D48] dark:bg-[#FB7185]',
    waveClass: 'sk-ann-wave-red',
  },
  yellow: {
    dotClass: 'bg-[#D97706] dark:bg-[#FBBF24]',
    waveClass: 'sk-ann-wave-yellow',
  },
  green: {
    dotClass: 'bg-[#059669] dark:bg-[#34D399]',
    waveClass: 'sk-ann-wave-green',
  },
  blue: {
    dotClass: 'bg-[#2563EB] dark:bg-[#60A5FA]',
    waveClass: 'sk-ann-wave-blue',
  },
  purple: {
    dotClass: 'bg-[#7C3AED] dark:bg-[#A78BFA]',
    waveClass: 'sk-ann-wave-purple',
  },
};

const SELECTION_ACTION_ICON_MAP: Record<SelectionActionIconId, LucideIcon> = {
  'book-open': BookOpen,
  scale: Scale,
  'help-circle': HelpCircle,
  sparkles: Sparkles,
  brain: Brain,
  'wand-2': Wand2,
  search: Search,
  image: ImageIcon,
  'code-2': Code2,
  'file-text': FileText,
  'list-checks': ListChecks,
  lightbulb: Lightbulb,
};

interface ViewportPointerSnapshot {
  viewportWidth: number;
  viewportHeight: number;
  isCoarsePointer: boolean;
  hasHover: boolean;
}

function readViewportPointerSnapshot(): ViewportPointerSnapshot {
  if (typeof window === 'undefined') {
    return {
      viewportWidth: 1440,
      viewportHeight: 900,
      isCoarsePointer: false,
      hasHover: true,
    };
  }
  let isCoarsePointer = false;
  let hasHover = true;
  try {
    if (typeof window.matchMedia === 'function') {
      isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
      hasHover = window.matchMedia('(hover: hover)').matches;
    } else {
      isCoarsePointer = (navigator.maxTouchPoints ?? 0) > 0 && window.innerWidth < 1024;
    }
  } catch {
    isCoarsePointer = false;
  }
  return {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    isCoarsePointer,
    hasHover,
  };
}

interface FloatingSelectionState extends SelectionSeedSource {
  selectionKey: string;
  boundingRect: SelectionRectLike;
  firstRect: SelectionRectLike;
  lastRect: SelectionRectLike;
  pointerX: number | null;
  left: number;
  top: number;
  placement: SelectionMenuPlacement;
  matchedHighlightIds: string[];
  matchedSystemClozeIds: string[];
  matchedCustomClozeIds: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component: 3-Mode Responsive Selection Menu (Desktop Card / Tablet Dock / Mobile Sheet)
// ─────────────────────────────────────────────────────────────────────────────

export function SelectionAskBar() {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const isMac = useMemo(() => detectIsMac(), []);
  const {
    activeCourse,
    route,
    strictExamMode,
    drawerOpen,
    commandOpen,
    shortcutHelpOpen,
    openAiTutor,
    openCommandSearch,
    getConceptAnnotations,
    addConceptAnnotation,
    updateConceptAnnotation,
    selectionActions,
    openPromptManager,
    showToast,
  } = useStudy();
  const strictExamModeRef = useRef(strictExamMode);
  strictExamModeRef.current = strictExamMode;
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const {
    openClozeStudio,
    suppressSystemCloze,
    restoreSystemCloze,
    removeCustomInlineCloze,
  } = useInlineClozes();
  const { effectiveDrawerWidth, shouldPushMainForDrawer, viewportTier } = useDrawerLayout();

  const [clozeUndoBanner, setClozeUndoBanner] = useState<{
    conceptId: string;
    systemClozeIds: string[];
    customCount: number;
  } | null>(null);
  const clozeUndoTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (clozeUndoTimerRef.current !== null) {
        window.clearTimeout(clozeUndoTimerRef.current);
      }
    };
  }, []);

  const [viewportSnap, setViewportSnap] = useState<ViewportPointerSnapshot>(() =>
    readViewportPointerSnapshot(),
  );
  const [selectionState, setSelectionState] = useState<FloatingSelectionState | null>(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);

  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const quickNoteOpenRef = useRef(false);
  useEffect(() => {
    quickNoteOpenRef.current = quickNoteOpen;
  }, [quickNoteOpen]);

  const [quickNoteDraft, setQuickNoteDraft] = useState('');
  const quickNoteDraftRef = useRef('');
  useEffect(() => {
    quickNoteDraftRef.current = quickNoteDraft;
  }, [quickNoteDraft]);

  const [quickNoteColor, setQuickNoteColor] = useState<StudyColor>('blue');
  const [savingOfflineAction, setSavingOfflineAction] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [submenuPos, setSubmenuPos] = useState<{
    left: number;
    top: number;
    side: 'left' | 'right';
  } | null>(null);

  // Tablet / Mobile specific state
  const [tabletPaintChannel, setTabletPaintChannel] = useState<'highlight' | 'underline'>(
    'highlight',
  );
  const [touchLegendOpen, setTouchLegendOpen] = useState(false);
  const [tabletDockFlippedTop, setTabletDockFlippedTop] = useState(false);
  const [keyboardLiftPx, setKeyboardLiftPx] = useState(0);

  const barRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const quickNoteInputRef = useRef<HTMLTextAreaElement>(null);

  // Single unified cancellable selection evaluation timer (EGM R1-P1-6)
  const evalTimerRef = useRef<number | null>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const isPointerSelectingRef = useRef(false);
  const lastInputTouchRef = useRef(false);
  const lastPointerXRef = useRef<number | null>(null);
  const selectionCommonAncestorRef = useRef<Node | null>(null);
  const handledTabletOcclusionKeyRef = useRef<string | null>(null);

  const clearEvalTimer = useCallback(() => {
    if (evalTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(evalTimerRef.current);
      evalTimerRef.current = null;
    }
  }, []);

  // Live listener for viewport resize + iPad Magic Keyboard hot-plugging (`(pointer: coarse)`)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncSnapshot = () => {
      const next = readViewportPointerSnapshot();
      if (!next.isCoarsePointer) {
        lastInputTouchRef.current = false;
      }
      setViewportSnap((prev) =>
        prev.viewportWidth === next.viewportWidth &&
        prev.viewportHeight === next.viewportHeight &&
        prev.isCoarsePointer === next.isCoarsePointer &&
        prev.hasHover === next.hasHover
          ? prev
          : next,
      );
    };
    syncSnapshot();

    const coarseMql =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const hoverMql =
      typeof window.matchMedia === 'function' ? window.matchMedia('(hover: hover)') : null;

    coarseMql?.addEventListener?.('change', syncSnapshot);
    hoverMql?.addEventListener?.('change', syncSnapshot);
    window.addEventListener('resize', syncSnapshot, { passive: true });
    return () => {
      coarseMql?.removeEventListener?.('change', syncSnapshot);
      hoverMql?.removeEventListener?.('change', syncSnapshot);
      window.removeEventListener('resize', syncSnapshot);
    };
  }, []);

  const menuMode: SelectionMenuMode = useMemo(
    () =>
      resolveSelectionMenuMode({
        viewportWidth: viewportSnap.viewportWidth,
        isCoarsePointer: viewportSnap.isCoarsePointer || lastInputTouchRef.current,
        hasHover: viewportSnap.hasHover,
      }),
    [viewportSnap],
  );
  const menuModeRef = useRef<SelectionMenuMode>(menuMode);
  useEffect(() => {
    menuModeRef.current = menuMode;
  }, [menuMode]);

  const enabledCustomActions = useMemo(
    () => selectionActions.filter((a) => a.enabled).sort((a, b) => a.order - b.order),
    [selectionActions],
  );
  // Surface Ask AI + up to 4 quick actions = 5 direct AI actions total; 6th+ enters overflow submenu
  const primaryInlineActions = useMemo(
    () => enabledCustomActions.slice(0, PRIMARY_AI_QUICK_ACTION_LIMIT),
    [enabledCustomActions],
  );
  const overflowActions = useMemo(
    () => enabledCustomActions.slice(PRIMARY_AI_QUICK_ACTION_LIMIT),
    [enabledCustomActions],
  );

  const readingBounds = useMemo(
    () => measureMainReadingHorizontalBounds(shouldPushMainForDrawer, effectiveDrawerWidth),
    // Re-evaluate whenever viewport or drawer layout changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shouldPushMainForDrawer, effectiveDrawerWidth, viewportSnap.viewportWidth, selectionState?.selectionKey],
  );

  const dismiss = useCallback(() => {
    clearEvalTimer();
    if (submenuCloseTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
    quickNoteOpenRef.current = false;
    setQuickNoteOpen(false);
    setQuickNoteDraft('');
    setMoreActionsOpen(false);
    setSubmenuPos(null);
    setTouchLegendOpen(false);
    setTabletDockFlippedTop(false);
    setIsDraggingSelection(false);
    selectionCommonAncestorRef.current = null;
    handledTabletOcclusionKeyRef.current = null;
    setSelectionState(null);
  }, [clearEvalTimer]);

  // Dismiss cleanly on course switch or when CommandPalette / ShortcutHelpDialog opens
  useEffect(() => {
    dismiss();
  }, [activeCourse.meta.id, dismiss]);

  useEffect(() => {
    if (commandOpen || shortcutHelpOpen || strictExamMode) {
      dismiss();
    }
  }, [commandOpen, shortcutHelpOpen, strictExamMode, dismiss]);

  // Dismiss automatically whenever any modal dialog opens so SelectionAskBar never floats above modals
  useEffect(() => {
    if (
      !selectionState ||
      typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined'
    ) {
      return;
    }
    if (document.querySelector(MODAL_DIALOG_SELECTOR)) {
      dismiss();
      return;
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector(MODAL_DIALOG_SELECTOR)) {
        dismiss();
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'role', 'aria-modal'],
    });
    return () => observer.disconnect();
  }, [selectionState, dismiss]);

  const evaluateSelection = useCallback(() => {
    // Strict CBT mock exam mode: never show floating selection bar while leaving native selection & Ctrl+C intact.
    if (strictExamModeRef.current) {
      selectionCommonAncestorRef.current = null;
      setSelectionState(null);
      return;
    }

    const activeEl = document.activeElement as HTMLElement | null;
    // Keep floating menu / morph note card mounted while typing inside its own textarea!
    if (
      quickNoteOpenRef.current ||
      (activeEl &&
        ((barRef.current && barRef.current.contains(activeEl)) ||
          (moreMenuRef.current && moreMenuRef.current.contains(activeEl))))
    ) {
      return;
    }

    if (typeof document !== 'undefined' && document.querySelector(MODAL_DIALOG_SELECTOR)) {
      setSelectionState(null);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      selectionCommonAncestorRef.current = null;
      setSelectionState(null);
      return;
    }

    const rawText = sel.toString().replace(/\s+/g, ' ').trim();
    const range = sel.getRangeAt(0);
    const anchorEl = getElementFromNode(sel.anchorNode);
    const focusEl = getElementFromNode(sel.focusNode);
    const commonEl = getElementFromNode(range.commonAncestorContainer);
    const touchesExistingCloze = Boolean(
      anchorEl?.closest('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]') ||
        focusEl?.closest('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]') ||
        commonEl?.closest('.sk-cloze[data-cloze-id], .sk-cloze[data-user-cloze-id]'),
    );
    if (rawText.length < 1 || (rawText.length < 2 && !touchesExistingCloze)) {
      selectionCommonAncestorRef.current = null;
      setSelectionState(null);
      return;
    }

    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.isContentEditable)
    ) {
      setSelectionState(null);
      return;
    }

    if (
      isIgnoredSelectionTarget(anchorEl) ||
      isIgnoredSelectionTarget(focusEl) ||
      isIgnoredSelectionTarget(commonEl)
    ) {
      setSelectionState(null);
      return;
    }

    // Restrict floating menu strictly to main study / exam content
    const inMain = Boolean(
      commonEl?.closest('main') || anchorEl?.closest('main') || focusEl?.closest('main'),
    );
    if (!inMain) {
      setSelectionState(null);
      return;
    }

    const geometry = extractSanitizedSelectionGeometry(range);
    if (!geometry) {
      setSelectionState(null);
      return;
    }

    selectionCommonAncestorRef.current = range.commonAncestorContainer;

    // Detect enclosing concept or question context (never fall back to concept 1!)
    const conceptEl =
      commonEl?.closest<HTMLElement>('[data-concept-id]') ??
      anchorEl?.closest<HTMLElement>('[data-concept-id]') ??
      null;
    const questionEl =
      commonEl?.closest<HTMLElement>('[data-question-id]') ??
      anchorEl?.closest<HTMLElement>('[data-question-id]') ??
      null;

    const conceptId = conceptEl?.getAttribute('data-concept-id') ?? undefined;
    const questionId = questionEl?.getAttribute('data-question-id') ?? undefined;
    const examId = questionEl?.getAttribute('data-exam-id') ?? undefined;
    const questionLabel = questionEl?.getAttribute('data-question-label') ?? undefined;

    let sourceLabel: string | undefined;
    if (conceptId && activeCourse.concepts[conceptId]) {
      const concept = activeCourse.concepts[conceptId].concept;
      sourceLabel = pickText({ en: concept.titleEn, zh: concept.titleZh }, concept.titleZh);
    } else if (questionLabel) {
      sourceLabel = questionLabel;
    } else if (questionId) {
      sourceLabel = questionId.toUpperCase();
    }

    const bounds = measureMainReadingHorizontalBounds(
      shouldPushMainForDrawer,
      effectiveDrawerWidth,
    );
    const topSafeMargin = readTopbarSafeMarginPx();
    const bottomSafe =
      drawerOpen && viewportTier === 'mobile'
        ? Math.round(window.innerHeight * 0.58) + VIEWPORT_MARGIN
        : VIEWPORT_MARGIN;

    const computed = computeSmartSelectionPosition({
      boundingRect: geometry.boundingRect,
      firstRect: geometry.firstRect,
      lastRect: geometry.lastRect,
      pointerX: lastPointerXRef.current,
      menuWidth: DESKTOP_MENU_WIDTH,
      menuHeight: DESKTOP_MENU_ESTIMATED_HEIGHT,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      leftLimit: bounds.leftLimit,
      rightLimit: bounds.rightLimit,
      topSafeMargin,
      bottomSafeMargin: bottomSafe,
    });

    const extracted = extractBilingualSelectionAnchors(
      range,
      conceptEl ?? commonEl,
    ) as MaybeEnrichedBilingualExtraction;
    const effectiveText = (extracted.cleanText || rawText).slice(0, 800);
    const currentModuleId = route.view === 'module' ? route.moduleId : undefined;

    const matchedHighlightIds = collectIntersectingHighlightIds(
      range,
      activeCourse.meta.id,
      currentModuleId,
      conceptId,
      effectiveText,
    );

    const { detectedHighlights, detectedSystemClozes } = resolveSelectionDecorations(
      extracted,
      range,
      effectiveText,
      activeCourse.meta.id,
      currentModuleId,
      conceptId,
      extracted.primaryLang,
    );
    const { matchedSystemClozeIds, matchedCustomClozeIds } = collectIntersectingClozeIds(
      range,
      extracted,
      extracted.primaryLang,
    );

    const selectionKey = `${conceptId ?? questionId ?? 'main'}:${Math.round(
      geometry.boundingRect.top,
    )}:${effectiveText.slice(0, 48)}:${effectiveText.length}`;

    setMoreActionsOpen(false);
    setSubmenuPos(null);
    setTabletDockFlippedTop(false);
    setIsDraggingSelection(false);
    setSelectionState({
      selectionKey,
      text: effectiveText,
      anchors: extracted.anchors,
      primaryLang: extracted.primaryLang,
      boundingRect: geometry.boundingRect,
      firstRect: geometry.firstRect,
      lastRect: geometry.lastRect,
      pointerX: lastPointerXRef.current,
      left: computed.left,
      top: computed.top,
      placement: computed.placement,
      conceptId,
      examId,
      questionId,
      sourceLabel,
      matchedHighlightIds,
      matchedSystemClozeIds,
      matchedCustomClozeIds,
      detectedHighlights,
      detectedSystemClozes,
    });
  }, [
    activeCourse.concepts,
    activeCourse.meta.id,
    drawerOpen,
    effectiveDrawerWidth,
    pickText,
    route,
    shouldPushMainForDrawer,
    viewportTier,
  ]);

  // Measure actual rendered desktop menu / morph card size via useLayoutEffect + ResizeObserver and re-clamp
  useLayoutEffect(() => {
    if (!selectionState || menuMode !== 'desktop') return;
    const el = barRef.current;
    if (!el || typeof window === 'undefined') return;

    const syncClampedPosition = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const bounds = measureMainReadingHorizontalBounds(
        shouldPushMainForDrawer,
        effectiveDrawerWidth,
      );
      const computed = computeSmartSelectionPosition({
        boundingRect: selectionState.boundingRect,
        firstRect: selectionState.firstRect,
        lastRect: selectionState.lastRect,
        pointerX: selectionState.pointerX,
        menuWidth: Math.ceil(rect.width),
        menuHeight: Math.ceil(rect.height),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        leftLimit: bounds.leftLimit,
        rightLimit: bounds.rightLimit,
        topSafeMargin: readTopbarSafeMarginPx(),
      });
      setSelectionState((prev) => {
        if (!prev) return prev;
        if (
          Math.abs(prev.left - computed.left) <= 1 &&
          Math.abs(prev.top - computed.top) <= 1 &&
          prev.placement === computed.placement
        ) {
          return prev;
        }
        return {
          ...prev,
          left: computed.left,
          top: computed.top,
          placement: computed.placement,
        };
      });
    };

    syncClampedPosition();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncClampedPosition());
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    selectionState?.boundingRect,
    selectionState?.firstRect,
    selectionState?.lastRect,
    selectionState?.pointerX,
    quickNoteOpen,
    menuMode,
    shouldPushMainForDrawer,
    effectiveDrawerWidth,
  ]);

  // Tablet Floating Dock bottom-line occlusion guard (`specs/05` §4 & EGM R1-P0-7)
  useEffect(() => {
    if (!selectionState || menuMode !== 'tablet' || quickNoteOpen) return;
    if (handledTabletOcclusionKeyRef.current === selectionState.selectionKey) return;
    if (typeof window === 'undefined') return;

    handledTabletOcclusionKeyRef.current = selectionState.selectionKey;
    const vh = window.innerHeight;
    const measuredDockHeight = Math.max(
      132,
      Math.ceil(barRef.current?.getBoundingClientRect().height ?? TABLET_DOCK_ESTIMATED_HEIGHT),
    );
    const safeBottomThreshold = vh - measuredDockHeight - 24;

    if (selectionState.boundingRect.bottom <= safeBottomThreshold) {
      return;
    }

    const neededDelta = Math.ceil(selectionState.boundingRect.bottom - safeBottomThreshold + 12);
    const scrollContainer = findEnclosingScrollContainer(selectionCommonAncestorRef.current);

    if (scrollContainer) {
      const remainingScroll = Math.max(
        0,
        scrollContainer.scrollHeight - scrollContainer.clientHeight - scrollContainer.scrollTop,
      );
      if (remainingScroll >= Math.min(neededDelta, 20)) {
        const scrollAmount = Math.min(remainingScroll, Math.max(neededDelta, measuredDockHeight + 24));
        if (
          scrollContainer === document.documentElement ||
          scrollContainer === document.body ||
          scrollContainer === document.scrollingElement
        ) {
          window.scrollBy({ top: scrollAmount, behavior: 'smooth' });
        } else {
          scrollContainer.scrollBy({ top: scrollAmount, behavior: 'smooth' });
        }
        return;
      }
    }

    // Already at scroll bottom and unable to scroll up -> flip Tablet Dock to top safe area!
    setTabletDockFlippedTop(true);
  }, [selectionState, menuMode, quickNoteOpen]);

  // Tablet & Mobile visualViewport soft-keyboard lift clamped to 0..viewportHeight * 0.65
  useEffect(() => {
    if (menuMode === 'desktop' || typeof window === 'undefined') {
      setKeyboardLiftPx(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) {
      setKeyboardLiftPx(0);
      return;
    }
    const updateKeyboardLift = () => {
      const rawOffset = window.innerHeight - vv.height - vv.offsetTop;
      setKeyboardLiftPx(clampKeyboardLiftPx(rawOffset, window.innerHeight));
    };
    updateKeyboardLift();
    vv.addEventListener('resize', updateKeyboardLift);
    vv.addEventListener('scroll', updateKeyboardLift);
    return () => {
      vv.removeEventListener('resize', updateKeyboardLift);
      vv.removeEventListener('scroll', updateKeyboardLift);
    };
  }, [menuMode]);

  // Global selection, unified timer, handle-drag pause & filtered scroll listeners
  useEffect(() => {
    // Completely detach floating-bar listeners during strict CBT mock exams so native selection & Ctrl+C stay 100% untouched.
    if (strictExamMode) {
      dismiss();
      return;
    }

    const isInsideMenuOrSubmenu = (node: Node | null): boolean =>
      Boolean(
        node &&
          ((barRef.current && barRef.current.contains(node)) ||
            (moreMenuRef.current && moreMenuRef.current.contains(node))),
      );

    const scheduleEvaluate = () => {
      if (isPointerSelectingRef.current) return;
      clearEvalTimer();
      const isCoarseNow =
        readViewportPointerSnapshot().isCoarsePointer || lastInputTouchRef.current;
      const delay = isCoarseNow ? COARSE_EVAL_DEBOUNCE_MS : DESKTOP_EVAL_DEBOUNCE_MS;
      evalTimerRef.current = window.setTimeout(() => {
        evalTimerRef.current = null;
        if (!isPointerSelectingRef.current) {
          evaluateSelection();
        }
      }, delay);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isInsideMenuOrSubmenu(e.target as Node | null)) return;
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      lastInputTouchRef.current = isTouch;
      isPointerSelectingRef.current = true;
      clearEvalTimer();

      if (quickNoteOpenRef.current) {
        // Protect non-empty inline note drafts against accidental outside tap; close immediately if empty
        if (!quickNoteDraftRef.current.trim()) {
          dismiss();
        }
        return;
      }

      if (isTouch) {
        // Pause floating dock while user drags touch selection handles; fade back in on release
        setIsDraggingSelection(true);
        setMoreActionsOpen(false);
        return;
      }

      dismiss();
    };

    const onPointerFinish = (e: Event) => {
      if ('clientX' in e && typeof (e as MouseEvent).clientX === 'number') {
        lastPointerXRef.current = (e as MouseEvent).clientX;
      }
      isPointerSelectingRef.current = false;
      setIsDraggingSelection(false);
      if (isInsideMenuOrSubmenu(e.target as Node | null)) return;
      scheduleEvaluate();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isInsideMenuOrSubmenu(e.target as Node | null)) return;
      lastInputTouchRef.current = true;
      isPointerSelectingRef.current = true;
      clearEvalTimer();
      if (!quickNoteOpenRef.current) {
        setIsDraggingSelection(true);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (isInsideMenuOrSubmenu(e.target as Node | null)) return;
      if (e.changedTouches && e.changedTouches.length > 0) {
        lastPointerXRef.current = e.changedTouches[0].clientX;
      }
      lastInputTouchRef.current = true;
      isPointerSelectingRef.current = false;
      setIsDraggingSelection(false);
      scheduleEvaluate();
    };

    const onPointerCancelOrBlur = () => {
      isPointerSelectingRef.current = false;
      setIsDraggingSelection(false);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return;
      if (e.shiftKey || e.key.startsWith('Arrow')) {
        lastPointerXRef.current = null;
        scheduleEvaluate();
      }
    };

    const onScrollCapture = (e: Event) => {
      // HARD GUARD 1: Never close or wipe an active inline note draft on scroll!
      if (quickNoteOpenRef.current) return;

      const target = e.target as Node | null;
      if (isInsideMenuOrSubmenu(target)) return;

      // HARD GUARD 2: Ignore scroll events from drawers/sidebars/panels that do NOT wrap the selection!
      const sel = window.getSelection();
      const commonNode =
        sel && !sel.isCollapsed && sel.rangeCount > 0
          ? sel.getRangeAt(0).commonAncestorContainer
          : selectionCommonAncestorRef.current;

      if (
        target &&
        target !== document &&
        target !== document.documentElement &&
        target !== document.body &&
        commonNode &&
        typeof target.contains === 'function' &&
        !target.contains(commonNode)
      ) {
        return;
      }

      // HARD GUARD 3: Tablet Floating Dock & Mobile Bottom Sheet stay stable on page scroll!
      if (menuModeRef.current !== 'desktop') {
        return;
      }

      dismiss();
    };

    const onWindowResize = () => {
      // Never close inline note mode when virtual keyboard resizes the viewport!
      if (quickNoteOpenRef.current) return;
      if (menuModeRef.current !== 'desktop') return;
      scheduleEvaluate();
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerFinish);
    document.addEventListener('mouseup', onPointerFinish);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerCancelOrBlur);
    window.addEventListener('blur', onPointerCancelOrBlur);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('selectionchange', scheduleEvaluate);
    window.addEventListener('scroll', onScrollCapture, { passive: true, capture: true });
    window.addEventListener('resize', onWindowResize, { passive: true });

    return () => {
      clearEvalTimer();
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerFinish);
      document.removeEventListener('mouseup', onPointerFinish);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('pointercancel', onPointerCancelOrBlur);
      window.removeEventListener('blur', onPointerCancelOrBlur);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('selectionchange', scheduleEvaluate);
      window.removeEventListener('scroll', onScrollCapture, true);
      window.removeEventListener('resize', onWindowResize);
    };
  }, [strictExamMode, evaluateSelection, dismiss, clearEvalTimer]);

  // Capture-phase Esc closes submenu first, then legend strip / note morph card, then menu
  useEffect(() => {
    if (!selectionState) return;
    const onEscapeCapture = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector(MODAL_DIALOG_SELECTOR)) return;
      e.preventDefault();
      e.stopPropagation();
      if (moreActionsOpen) {
        setMoreActionsOpen(false);
        return;
      }
      if (quickNoteOpenRef.current) {
        quickNoteOpenRef.current = false;
        setQuickNoteOpen(false);
        return;
      }
      if (touchLegendOpen) {
        setTouchLegendOpen(false);
        return;
      }
      dismiss();
    };
    window.addEventListener('keydown', onEscapeCapture, true);
    return () => window.removeEventListener('keydown', onEscapeCapture, true);
  }, [selectionState, moreActionsOpen, touchLegendOpen, dismiss]);

  // Compute overflow submenu geometry (side-expanding on desktop, vertical pop-above on tablet/mobile)
  const openOverflowSubmenu = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
    const barEl = barRef.current;
    const btnEl = moreBtnRef.current;
    if (!barEl || !btnEl || typeof window === 'undefined') {
      setMoreActionsOpen(true);
      return;
    }
    const menuRect = barEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    const estHeight = Math.min(260, overflowActions.length * 30 + 12);

    if (menuMode !== 'desktop') {
      const minLeft = readingBounds.leftLimit + VIEWPORT_MARGIN;
      const maxLeft = Math.max(
        minLeft,
        readingBounds.rightLimit - SUBMENU_ESTIMATED_WIDTH - VIEWPORT_MARGIN,
      );
      const left = Math.round(
        Math.min(maxLeft, Math.max(minLeft, btnRect.right - SUBMENU_ESTIMATED_WIDTH)),
      );
      const aboveTop = Math.round(menuRect.top - estHeight - 6);
      const top =
        aboveTop >= VIEWPORT_MARGIN
          ? aboveTop
          : Math.min(
              window.innerHeight - estHeight - VIEWPORT_MARGIN,
              Math.round(menuRect.bottom + 6),
            );
      setSubmenuPos({ left, top, side: 'right' });
      setMoreActionsOpen(true);
      return;
    }

    const flipsLeft =
      menuRect.right + SUBMENU_ESTIMATED_WIDTH + VIEWPORT_MARGIN > readingBounds.rightLimit;
    const left = flipsLeft
      ? Math.max(
          readingBounds.leftLimit + VIEWPORT_MARGIN,
          Math.round(menuRect.left - SUBMENU_ESTIMATED_WIDTH - 4),
        )
      : Math.min(
          Math.max(
            readingBounds.leftLimit + VIEWPORT_MARGIN,
            readingBounds.rightLimit - SUBMENU_ESTIMATED_WIDTH - VIEWPORT_MARGIN,
          ),
          Math.round(menuRect.right + 4),
        );
    const top = Math.max(
      VIEWPORT_MARGIN,
      Math.min(Math.round(btnRect.top - 4), window.innerHeight - estHeight - VIEWPORT_MARGIN),
    );
    setSubmenuPos({ left, top, side: flipsLeft ? 'left' : 'right' });
    setMoreActionsOpen(true);
  }, [overflowActions.length, menuMode, readingBounds.leftLimit, readingBounds.rightLimit]);

  const scheduleCloseSubmenu = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
    }
    submenuCloseTimerRef.current = window.setTimeout(() => {
      submenuCloseTimerRef.current = null;
      setMoreActionsOpen(false);
    }, 140);
  }, []);

  const handleUndoRemovedClozes = () => {
    if (!clozeUndoBanner) return;
    const { conceptId: cid, systemClozeIds } = clozeUndoBanner;
    if (clozeUndoTimerRef.current !== null) {
      window.clearTimeout(clozeUndoTimerRef.current);
      clozeUndoTimerRef.current = null;
    }
    setClozeUndoBanner(null);
    for (const sysId of systemClozeIds) {
      void restoreSystemCloze(sysId, { courseId: activeCourse.meta.id, conceptId: cid });
    }
    showToast(isEn ? 'Restored deleted default cloze(s)' : '已撤销并恢复默认挖空');
  };

  const renderClozeUndoPortal = () =>
    clozeUndoBanner && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="status"
            aria-live="polite"
            data-testid="selection-cloze-delete-undo-toast"
            className="no-print fixed bottom-5 left-1/2 z-[var(--z-toast)] inline-flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-xl dark:bg-surface-subtle dark:text-foreground"
          >
            <span>
              {isEn
                ? `Deleted ${clozeUndoBanner.systemClozeIds.length + clozeUndoBanner.customCount} cloze(s)`
                : `已删除 ${clozeUndoBanner.systemClozeIds.length + clozeUndoBanner.customCount} 处挖空`}
            </span>
            <button
              type="button"
              data-testid="selection-cloze-delete-undo-btn"
              onClick={handleUndoRemovedClozes}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground hover:brightness-105 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={2} />
              {isEn ? 'Undo' : '撤销'}
            </button>
          </div>,
          document.body,
        )
      : null;

  if (strictExamMode) return null;
  if (!selectionState) return renderClozeUndoPortal();

  const hasValidConcept = Boolean(
    selectionState.conceptId && activeCourse.concepts[selectionState.conceptId],
  );
  const contextGuard = resolveSelectionContextGuard({
    conceptId: selectionState.conceptId,
    questionId: selectionState.questionId,
    examId: selectionState.examId,
    hasValidConcept,
    strictExamMode,
  });
  if (contextGuard.suppressFloatingMenu) return null;

  const conceptAnnotations =
    contextGuard.canAnnotateExcerpt && selectionState.conceptId
      ? getConceptAnnotations(selectionState.conceptId)
      : [];
  const overlapResult = contextGuard.canAnnotateExcerpt
    ? findOverlappingExcerptAnnotations(
        conceptAnnotations,
        selectionState.text,
        selectionState.anchors,
      )
    : { matches: [], singleRecolorTarget: null };
  const singleRecolorTarget = overlapResult.singleRecolorTarget;
  const matchedRecolorColor: StudyColor | null = singleRecolorTarget
    ? normalizeStudyColor(singleRecolorTarget.underlineColor) ??
      (singleRecolorTarget.origin === 'user' ? 'blue' : 'purple')
    : null;

  const formatColorLabel = (
    channel: ColorLegendChannel,
    color: StudyColor,
    extraSuffix?: string,
  ): string => formatStudyColorTooltip(channel, color, colorLegends, locale, extraSuffix);

  const openNoteMorphCard = (color?: StudyColor) => {
    if (!contextGuard.canAnnotateExcerpt) return;
    if (color) setQuickNoteColor(color);
    setMoreActionsOpen(false);
    setTouchLegendOpen(false);
    quickNoteOpenRef.current = true;
    setQuickNoteOpen(true);
    window.requestAnimationFrame(() => quickNoteInputRef.current?.focus());
  };

  const handleWaveDotClick = async (color: StudyColor) => {
    if (!contextGuard.canAnnotateExcerpt || !selectionState.conceptId) return;
    if (singleRecolorTarget) {
      await updateConceptAnnotation(selectionState.conceptId, singleRecolorTarget.id, {
        underlineColor: color,
      });
      const colorDesc = formatColorLabel('underline', color);
      window.getSelection()?.removeAllRanges();
      dismiss();
      showToast(isEn ? `Applied: ${colorDesc}` : `已涂：${colorDesc}`);
      return;
    }
    openNoteMorphCard(color);
  };

  const handleOfflineHighlight = (color: TextHighlightColor) => {
    const moduleId = route.view === 'module' ? route.moduleId : undefined;
    let savedAny = false;

    if (selectionState.anchors.length > 1) {
      for (const anchor of selectionState.anchors) {
        const res = addTextHighlight({
          courseId: activeCourse.meta.id,
          moduleId,
          conceptId: contextGuard.clozeConceptId,
          lang: anchor.lang,
          text: anchor.quote,
          prefixContext: anchor.prefixContext,
          suffixContext: anchor.suffixContext,
          color,
        });
        if (res) savedAny = true;
      }
    } else {
      const firstAnchor = selectionState.anchors[0];
      const res = addTextHighlight({
        courseId: activeCourse.meta.id,
        moduleId,
        conceptId: contextGuard.clozeConceptId,
        lang: firstAnchor?.lang ?? selectionState.primaryLang,
        text: firstAnchor?.quote ?? selectionState.text,
        prefixContext: firstAnchor?.prefixContext,
        suffixContext: firstAnchor?.suffixContext,
        color,
      });
      if (res) savedAny = true;
    }

    const colorDesc = formatColorLabel('highlight', color);
    window.getSelection()?.removeAllRanges();
    dismiss();
    if (savedAny) {
      showToast(isEn ? `Applied: ${colorDesc}` : `已涂：${colorDesc}`);
    }
  };

  const handleRemoveMatchedHighlights = () => {
    if (selectionState.matchedHighlightIds.length === 0) return;
    for (const id of selectionState.matchedHighlightIds) {
      removeTextHighlight(id);
    }
    window.getSelection()?.removeAllRanges();
    dismiss();
    showToast(isEn ? 'Highlight removed' : '已移除选中高亮');
  };

  const handleOpenColorLegendFromMenu = (channel: ColorLegendChannel) => {
    window.getSelection()?.removeAllRanges();
    dismiss();
    openColorLegendEditor(channel);
  };

  const handleSaveOfflineQuickNote = async () => {
    const noteBody = quickNoteDraft.trim();
    if (!contextGuard.canAnnotateExcerpt || !selectionState.conceptId) {
      showToast(t('selection.noteDisabledNonConcept'));
      return;
    }
    if (!noteBody) {
      showToast(isEn ? 'Enter a short note first' : '请先输入批注内容');
      return;
    }
    const targetCid = selectionState.conceptId;
    setSavingOfflineAction(true);
    try {
      const firstAnchor = selectionState.anchors[0];
      const created = await addConceptAnnotation(targetCid, {
        scope: 'excerpt',
        kind: 'note',
        origin: 'user',
        quote: (firstAnchor?.quote ?? selectionState.text).slice(0, 600),
        anchorLang: firstAnchor?.lang ?? selectionState.primaryLang,
        prefixContext: firstAnchor?.prefixContext,
        suffixContext: firstAnchor?.suffixContext,
        anchors: selectionState.anchors.length > 0 ? selectionState.anchors : undefined,
        underlineColor: quickNoteColor,
        answerExcerpt: noteBody,
      });
      window.getSelection()?.removeAllRanges();
      dismiss();
      revealConceptAnnotation(targetCid, created.id);
      const targetRec = activeCourse.concepts[targetCid];
      const title = targetRec
        ? pickText(
            { en: targetRec.concept.titleEn, zh: targetRec.concept.titleZh },
            targetRec.concept.titleZh,
          )
        : targetCid;
      showToast(isEn ? `Saved excerpt note to "${title}"` : `已保存划词批注至「${title}」`);
    } finally {
      setSavingOfflineAction(false);
    }
  };

  const handleOpenClozeStudioFromSelection = () => {
    const excerpt = selectionState.text.trim();
    if (!excerpt) return;
    const targetCid = contextGuard.clozeConceptId;
    const targetRec = targetCid ? activeCourse.concepts[targetCid] : undefined;
    const resolvedModuleId =
      route.view === 'module' ? route.moduleId : targetRec?.concept.moduleId;
    const resolvedLabel =
      selectionState.sourceLabel ||
      (targetRec
        ? pickText(
            { en: targetRec.concept.titleEn, zh: targetRec.concept.titleZh },
            targetRec.concept.titleZh,
          )
        : pickText(activeCourse.meta.title));

    const studioSeed = buildSelectionClozeStudioSeed(selectionState, {
      courseId: activeCourse.meta.id,
      moduleId: resolvedModuleId,
      clozeConceptId: targetCid,
      fallbackLang: isEn ? 'en' : 'zh',
      resolvedLabel,
    });

    window.getSelection()?.removeAllRanges();
    dismiss();
    openClozeStudio(studioSeed);
  };

  const handleRemoveSelectedClozes = async () => {
    if (!selectionState) return;
    const sysIds = selectionState.matchedSystemClozeIds;
    const customIds = selectionState.matchedCustomClozeIds;
    if (sysIds.length === 0 && customIds.length === 0) return;
    const targetCid = selectionState.conceptId;
    setSavingOfflineAction(true);
    try {
      for (const userId of customIds) {
        await removeCustomInlineCloze(userId, { alsoDeleteLinkedCard: false });
      }
      if (targetCid) {
        for (const sysId of sysIds) {
          await suppressSystemCloze({
            conceptId: targetCid,
            clozeId: sysId,
            courseId: activeCourse.meta.id,
          });
        }
      }
      window.getSelection()?.removeAllRanges();
      dismiss();
      if (sysIds.length > 0 && targetCid) {
        if (clozeUndoTimerRef.current !== null) {
          window.clearTimeout(clozeUndoTimerRef.current);
        }
        setClozeUndoBanner({
          conceptId: targetCid,
          systemClozeIds: [...sysIds],
          customCount: customIds.length,
        });
        clozeUndoTimerRef.current = window.setTimeout(() => {
          clozeUndoTimerRef.current = null;
          setClozeUndoBanner(null);
        }, 4500);
      } else {
        showToast(
          isEn
            ? `Removed ${customIds.length} cloze(s) (highlights & flashcard progress kept)`
            : `已删除 ${customIds.length} 处挖空（原高亮与闪卡进度已保留）`,
        );
      }
    } finally {
      setSavingOfflineAction(false);
    }
  };

  const handleSearchSelectedText = () => {
    const query = selectionState.text.trim();
    window.getSelection()?.removeAllRanges();
    dismiss();
    openCommandSearch(query);
  };

  /**
   * HARD INVARIANT:
   * Built-in AI actions in SelectionAskBar default to pre-fill (`autoSubmit: false`) so users
   * inspect or edit before sending; only user-customized actions explicitly configured with
   * `behavior: 'auto_send'` may submit directly.
   */
  const triggerAiPrefillAction = (
    promptPreset?: string,
    promptModeId?: string,
    extra?: { enableSearch?: boolean; enableDraw?: boolean; customAutoSend?: boolean },
  ) => {
    const seed = buildSelectionAiSeed(selectionState, {
      promptPreset,
      promptModeId,
      enableSearch: extra?.enableSearch,
      enableDraw: extra?.enableDraw,
      customAutoSend: extra?.customAutoSend,
      fallbackSourceLabel: isEn ? 'Selected excerpt' : '划词提问',
    });
    window.getSelection()?.removeAllRanges();
    dismiss();
    openAiTutor(seed);
  };

  const triggerCustomSelectionAction = (action: SelectionActionRecord) => {
    const conceptTitle = selectionState.conceptId
      ? activeCourse.concepts[selectionState.conceptId]?.concept.titleZh ?? ''
      : '';
    const moduleTitle =
      route.view === 'module'
        ? activeCourse.modules.find((m) => m.meta.id === route.moduleId)?.meta.title.zh ?? ''
        : '';
    const prompt = renderSelectionActionPrompt(action, {
      selection: selectionState.text,
      concept: conceptTitle,
      module: moduleTitle,
    });
    triggerAiPrefillAction(prompt, action.linkedModeId, {
      enableSearch: action.enableSearch,
      enableDraw: action.enableDraw,
      customAutoSend: action.behavior === 'auto_send',
    });
  };

  const quotePreview =
    selectionState.text.length > 42
      ? `${selectionState.text.slice(0, 42)}…`
      : selectionState.text;

  const getActionTestId = (action: SelectionActionRecord) =>
    action.id === 'default_explain'
      ? 'selection-ask-explain'
      : action.id === 'default_compare'
        ? 'selection-ask-compare'
        : action.id === 'default_quiz'
          ? 'selection-ask-quiz'
          : action.id === 'default_mnemonic'
            ? 'selection-ask-mnemonic'
            : `selection-ask-custom-${action.id}`;

  const renderOverflowSubmenuPortal = () =>
    moreActionsOpen &&
    submenuPos &&
    overflowActions.length > 0 &&
    typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={moreMenuRef}
            role="menu"
            data-testid="selection-more-actions-menu"
            data-sk-popover="true"
            data-sk-modal-keys="true"
            data-submenu-side={submenuPos.side}
            style={{
              left: submenuPos.left,
              top: submenuPos.top,
              width: SUBMENU_ESTIMATED_WIDTH,
            }}
            onMouseEnter={() => {
              if (submenuCloseTimerRef.current !== null) {
                window.clearTimeout(submenuCloseTimerRef.current);
                submenuCloseTimerRef.current = null;
              }
            }}
            onMouseLeave={menuMode === 'desktop' ? scheduleCloseSubmenu : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => e.stopPropagation()}
            className="no-print fixed z-[var(--z-nested-popover)] max-h-[260px] overflow-y-auto rounded-xl border border-border-strong bg-surface/98 p-1 text-xs shadow-xl backdrop-blur-md space-y-0.5"
          >
            {overflowActions.map((action) => {
              const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
              const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
              return (
                <button
                  key={action.id}
                  type="button"
                  role="menuitem"
                  data-testid={getActionTestId(action)}
                  onClick={() => triggerCustomSelectionAction(action)}
                  title={displayLabel}
                  className="flex h-[28px] w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11.5px] font-medium text-foreground hover:bg-surface-subtle hover:text-primary cursor-pointer"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <IconComp className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                    <span className="truncate">{displayLabel}</span>
                  </span>
                  {action.behavior === 'auto_send' && (
                    <span className="shrink-0 font-mono text-[9.5px] text-muted-foreground">
                      AUTO
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )
      : null;

  const renderInlineMorphNoteCard = () => {
    const activeUnderlineNote = getStudyColorLegendNote(colorLegends, 'underline', quickNoteColor);
    return (
      <form
        data-testid="selection-offline-note-form"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveOfflineQuickNote();
        }}
        className="flex flex-col gap-2 p-2.5"
      >
        {/* Pinned 1-Line Quote Preview Header (Prevents context loss when soft keyboard covers text) */}
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            data-testid="selection-note-back-btn"
            onClick={() => {
              quickNoteOpenRef.current = false;
              setQuickNoteOpen(false);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <ArrowLeft className="h-3 w-3" strokeWidth={1.75} />
            <span>{t('selection.backToMenu')}</span>
          </button>
          <span
            data-testid="selection-note-quote-preview"
            title={selectionState.text}
            className="min-w-0 flex-1 truncate rounded bg-surface-subtle/85 px-2 py-0.5 text-[11px] text-muted-foreground"
          >
            “{quotePreview}”
          </span>
          <button
            type="button"
            onClick={dismiss}
            aria-label={t('common.close')}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Unified 5-Color Wavy Underline Selector (Red -> Yellow -> Green -> Blue -> Purple) */}
        <div className="flex items-center gap-1">
          <div
            role="radiogroup"
            aria-label={t('ai.reanchor.underlineColorLabel')}
            className="grid min-w-0 flex-1 grid-cols-5 gap-1"
          >
            {STUDY_COLORS.map((color) => {
              const active = quickNoteColor === color;
              const visual = STUDY_UNDERLINE_VISUALS[color];
              const fullTooltip = formatColorLabel('underline', color);
              const shortLabel = getStudyColorShortLabel(color, locale);
              return (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={fullTooltip}
                  aria-label={fullTooltip}
                  data-testid={`selection-note-color-${color}`}
                  onClick={() => setQuickNoteColor(color)}
                  className={cn(
                    'inline-flex h-7 items-center justify-center gap-1 rounded-md border px-1 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'border-primary/65 bg-primary-soft/45 text-foreground shadow-xs'
                      : 'border-border bg-surface-subtle/45 text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn('h-2 w-2 shrink-0 rounded-full', visual.dotClass)}
                  />
                  <span className={cn('truncate', visual.waveClass)}>{shortLabel}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            data-testid="selection-note-legend-btn"
            onClick={() => handleOpenColorLegendFromMenu('underline')}
            title={t('selection.colorLegendBtn')}
            aria-label={t('selection.colorLegendBtn')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle/45 text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        {activeUnderlineNote && (
          <div className="px-0.5 text-[10.5px] text-muted-foreground truncate">
            {formatColorLabel('underline', quickNoteColor)}
          </div>
        )}

        {/* Multiline Textarea (Enter saves, Shift+Enter newline, Esc returns) */}
        <textarea
          ref={quickNoteInputRef}
          rows={3}
          data-testid="selection-offline-note-input"
          value={quickNoteDraft}
          onChange={(e) => setQuickNoteDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              quickNoteOpenRef.current = false;
              setQuickNoteOpen(false);
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSaveOfflineQuickNote();
            }
          }}
          placeholder={t('selection.notePlaceholder')}
          className="w-full resize-none rounded-lg border border-border bg-surface-subtle/55 px-2.5 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20"
        />

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              quickNoteOpenRef.current = false;
              setQuickNoteOpen(false);
            }}
            className="inline-flex h-7 items-center rounded-md border border-border bg-surface px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={!quickNoteDraft.trim() || savingOfflineAction}
            data-testid="selection-offline-note-save"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-92 disabled:opacity-45 cursor-pointer"
          >
            <Check className="h-3 w-3" strokeWidth={2} />
            <span>{t('selection.saveNote')}</span>
          </button>
        </div>
      </form>
    );
  };

  const renderInlineTouchLegendStrip = (channel: 'highlight' | 'underline') => (
    <div
      data-testid="selection-tablet-legend-strip"
      className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-border/80 bg-surface-subtle/80 px-2.5 py-1.5 text-[11px]"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
        {STUDY_COLORS.map((color) => {
          const dotCls =
            channel === 'highlight'
              ? HIGHLIGHT_COLOR_STYLES[color].dotClass
              : STUDY_UNDERLINE_VISUALS[color].dotClass;
          return (
            <span
              key={color}
              className="inline-flex items-center gap-1 text-foreground/90 whitespace-nowrap"
            >
              <span aria-hidden="true" className={cn('h-2.5 w-2.5 shrink-0 rounded-full', dotCls)} />
              <span>{formatColorLabel(channel, color)}</span>
            </span>
          );
        })}
      </div>
      <button
        type="button"
        data-testid="selection-tablet-legend-edit-btn"
        onClick={() => handleOpenColorLegendFromMenu(channel)}
        className="shrink-0 font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
      >
        {isEn ? 'Edit rules' : '编辑说明'}
      </button>
    </div>
  );

  const effectiveTabletChannel: 'highlight' | 'underline' =
    tabletPaintChannel === 'underline' && !contextGuard.canAnnotateExcerpt
      ? 'highlight'
      : tabletPaintChannel;

  // ── Mode 2: Tablet Centered Bottom Floating Dock (`640..1023px` or coarse `>=1024px`) ──
  if (menuMode === 'tablet') {
    const availMainWidth = Math.max(320, readingBounds.rightLimit - readingBounds.leftLimit);
    const dockWidth = Math.min(TABLET_DOCK_MAX_WIDTH, availMainWidth - 24);
    const dockLeft = Math.round(readingBounds.leftLimit + (availMainWidth - dockWidth) / 2);
    const topSafePx = readTopbarSafeMarginPx();
    const bottomPx = keyboardLiftPx > 0 ? keyboardLiftPx + 12 : 16;

    return (
      <>
        <div
          ref={barRef}
          role="toolbar"
          aria-label={
            isEn
              ? 'Offline annotation and AI pre-fill actions for selected text'
              : '划词离线标注与 AI 预填菜单'
          }
          data-testid="selection-ask-bar"
          data-sk-popover="true"
          data-sk-modal-keys="true"
          data-menu-mode="tablet"
          data-tablet-dock="true"
          data-placement={tabletDockFlippedTop ? 'tablet-top' : 'tablet-dock'}
          data-coarse-pointer="true"
          style={{
            left: dockLeft,
            width: dockWidth,
            ...(tabletDockFlippedTop && keyboardLiftPx === 0
              ? { top: topSafePx + 4 }
              : { bottom: bottomPx }),
          }}
          onMouseDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (!target?.closest('input, textarea, select, [contenteditable="true"]')) {
              e.preventDefault();
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            'no-print fixed z-[var(--z-selection-bar)] max-w-[548px] rounded-2xl border border-border-strong bg-surface/98 text-xs shadow-2xl backdrop-blur-md touch-manipulation transition-opacity duration-150',
            isDraggingSelection && !quickNoteOpen ? 'pointer-events-none opacity-0' : 'opacity-100',
          )}
        >
          {quickNoteOpen ? (
            renderInlineMorphNoteCard()
          ) : (
            <div className="space-y-1.5 px-2.5 py-2">
              {touchLegendOpen && renderInlineTouchLegendStrip(effectiveTabletChannel)}

              <div data-testid="selection-offline-group" className="space-y-1.5">
                {/* Row 1 (~390px zero-overflow): [Highlight | Underline] + 5x 36px orbs + [Erase] + [Legend] + [x] */}
                <div className="flex min-h-[40px] items-center gap-1">
                  {contextGuard.showHighlightBar && (
                    <>
                      <SegmentedControl<'highlight' | 'underline'>
                        size="sm"
                        ariaLabel={t('selection.highlight')}
                        data-testid="selection-tablet-channel-toggle"
                        value={effectiveTabletChannel}
                        onChange={(next) => {
                          if (next === 'highlight' || contextGuard.canAnnotateExcerpt) {
                            setTabletPaintChannel(next);
                          }
                        }}
                        className="bg-surface-subtle/85"
                        items={[
                          {
                            id: 'highlight',
                            label: t('selection.highlight'),
                            'data-testid': 'selection-tablet-mode-highlight',
                          },
                          {
                            id: 'underline',
                            label: t('selection.underline'),
                            disabled: !contextGuard.canAnnotateExcerpt,
                            'data-testid': 'selection-tablet-mode-underline',
                          },
                        ]}
                      />

                      {/* 5x 36px Touch Color Orbs (Red -> Yellow -> Green -> Blue -> Purple) */}
                      <div
                        data-testid={
                          effectiveTabletChannel === 'highlight'
                            ? 'selection-highlight-bar'
                            : 'selection-wave-dots'
                        }
                        className="inline-flex shrink-0 items-center gap-0.5"
                      >
                        {STUDY_COLORS.map((color) => {
                          const isHighlightMode = effectiveTabletChannel === 'highlight';
                          const label = formatColorLabel(effectiveTabletChannel, color);
                          const isMatchedWave = !isHighlightMode && matchedRecolorColor === color;
                          return (
                            <button
                              key={color}
                              type="button"
                              data-testid={
                                isHighlightMode
                                  ? `selection-highlight-${color}`
                                  : `selection-wave-dot-${color}`
                              }
                              title={label}
                              aria-label={label}
                              onClick={() => {
                                if (isHighlightMode) {
                                  handleOfflineHighlight(color);
                                } else {
                                  void handleWaveDotClick(color);
                                }
                              }}
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-surface-subtle/90 active:scale-95 transition-transform cursor-pointer"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'inline-flex h-5 w-5 items-center justify-center rounded-full border border-black/15 dark:border-white/20',
                                  isHighlightMode
                                    ? HIGHLIGHT_COLOR_STYLES[color].dotClass
                                    : STUDY_UNDERLINE_VISUALS[color].dotClass,
                                  isMatchedWave && 'ring-2 ring-offset-1 ring-foreground/75',
                                )}
                              >
                                {isMatchedWave && (
                                  <Check className="h-3 w-3 text-white" strokeWidth={2.5} />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        data-testid="selection-remove-highlight"
                        disabled={selectionState.matchedHighlightIds.length === 0}
                        onClick={handleRemoveMatchedHighlights}
                        title={t('selection.removeHighlight')}
                        aria-label={t('selection.removeHighlight')}
                        className={cn(
                          'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-[11px] font-medium whitespace-nowrap',
                          selectionState.matchedHighlightIds.length > 0
                            ? 'bg-surface text-foreground hover:bg-surface-subtle cursor-pointer'
                            : 'bg-surface-subtle/40 text-muted-foreground opacity-45 cursor-not-allowed',
                        )}
                      >
                        <Eraser className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span className="hidden sm:inline">
                          {isEn ? 'Erase' : '擦除'}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="selection-color-legend-btn"
                        aria-expanded={touchLegendOpen}
                        onClick={() => setTouchLegendOpen((prev) => !prev)}
                        title={t('selection.colorLegendBtn')}
                        aria-label={t('selection.colorLegendBtn')}
                        className={cn(
                          'inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                          touchLegendOpen
                            ? 'border-primary/50 bg-primary-soft/50 text-primary'
                            : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                        )}
                      >
                        <Palette className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span className="hidden sm:inline">
                          {t('selection.colorLegendBtn')}
                        </span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={dismiss}
                    aria-label={t('common.close')}
                    className="ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>

                {/* Row 2 (38px): 3 Equal-Width Offline Buttons */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-testid="selection-offline-note"
                    disabled={!contextGuard.canAnnotateExcerpt}
                    title={
                      contextGuard.canAnnotateExcerpt
                        ? t('selection.excerptNote')
                        : t('selection.noteDisabledNonConcept')
                    }
                    onClick={() => openNoteMorphCard()}
                    className={cn(
                      'inline-flex h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium',
                      contextGuard.canAnnotateExcerpt
                        ? 'text-foreground hover:bg-surface-subtle cursor-pointer'
                        : 'opacity-50 cursor-not-allowed text-muted-foreground',
                    )}
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{t('selection.excerptNote')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="selection-offline-cloze"
                    disabled={savingOfflineAction}
                    title={t('selection.addCloze')}
                    onClick={handleOpenClozeStudioFromSelection}
                    className="inline-flex h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">
                      {isEn ? 'Make Cloze' : '制作挖空'}
                    </span>
                  </button>

                  {selectionState.matchedSystemClozeIds.length +
                    selectionState.matchedCustomClozeIds.length >
                    0 && (
                    <button
                      type="button"
                      data-testid="selection-remove-cloze"
                      disabled={savingOfflineAction}
                      title={
                        isEn
                          ? 'Delete cloze(s) overlapping selection'
                          : '删除选中词上的挖空设置'
                      }
                      onClick={() => void handleRemoveSelectedClozes()}
                      className="inline-flex h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-lg border border-sem-core/40 bg-sem-core-soft/55 px-2 font-medium text-sem-core hover:bg-sem-core-soft disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span className="truncate">
                        {(() => {
                          const total =
                            selectionState.matchedSystemClozeIds.length +
                            selectionState.matchedCustomClozeIds.length;
                          return total >= 2
                            ? isEn
                              ? `Delete ${total} Clozes`
                              : `删除 ${total} 处挖空`
                            : isEn
                              ? 'Delete Cloze'
                              : '删除挖空';
                        })()}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="selection-search-notes"
                    title={t('selection.searchNotes')}
                    onClick={handleSearchSelectedText}
                    className="inline-flex h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">
                      {isEn ? 'Search Notes' : '搜笔记'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Row 3 (38px): 5 Direct AI Actions + Optional Overflow (+N) + Gear */}
              <div
                data-testid="selection-ai-prefill-group"
                className="flex min-h-[38px] items-center gap-1"
              >
                <button
                  type="button"
                  data-testid="selection-ask-ai"
                  title={t('selection.askAi')}
                  onClick={() => triggerAiPrefillAction(undefined, undefined)}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-primary-soft px-2.5 font-medium text-primary hover:bg-primary-soft/85 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>{isEn ? 'Ask AI' : '问 AI'}</span>
                </button>

                <div className="flex min-w-0 flex-1 items-center gap-1">
                  {primaryInlineActions.map((action) => {
                    const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
                    const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        data-testid={getActionTestId(action)}
                        title={displayLabel}
                        onClick={() => triggerCustomSelectionAction(action)}
                        className="inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-border bg-surface px-1.5 font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                      >
                        <IconComp className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                        <span className="truncate">{displayLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {overflowActions.length > 0 && (
                  <button
                    ref={moreBtnRef}
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreActionsOpen}
                    data-testid="selection-more-actions-btn"
                    onClick={() =>
                      moreActionsOpen ? setMoreActionsOpen(false) : openOverflowSubmenu()
                    }
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg border px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap',
                      moreActionsOpen
                        ? 'border-primary/50 bg-primary-soft/40 text-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                    )}
                  >
                    <span>
                      {isEn
                        ? `More +${overflowActions.length}`
                        : `更多 +${overflowActions.length}`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="selection-customize-btn"
                  onClick={() => {
                    dismiss();
                    openPromptManager('selection');
                  }}
                  title={t('selection.customizeAiActions')}
                  aria-label={t('selection.customizeAiActions')}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}
        </div>
        {renderOverflowSubmenuPortal()}
      </>
    );
  }

  // ── Mode 3: Mobile Non-Blocking Bottom Sheet (`< 640px`, `w-full max-h-[46dvh]`, zero horizontal overflow) ──
  if (menuMode === 'mobile') {
    return (
      <>
        <div
          ref={barRef}
          role="toolbar"
          aria-label={
            isEn
              ? 'Offline annotation and AI pre-fill actions for selected text'
              : '划词离线标注与 AI 预填菜单'
          }
          data-testid="selection-ask-bar"
          data-sk-popover="true"
          data-sk-modal-keys="true"
          data-menu-mode="mobile"
          data-mobile-sheet="true"
          data-placement="sheet"
          data-coarse-pointer="true"
          style={{ bottom: keyboardLiftPx }}
          onMouseDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (!target?.closest('input, textarea, select, [contenteditable="true"]')) {
              e.preventDefault();
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            'no-print fixed inset-x-0 z-[var(--z-selection-bar)] w-full max-w-full max-h-[46dvh] overflow-x-hidden overflow-y-auto rounded-t-2xl border-t border-border-strong bg-surface/98 text-xs shadow-2xl backdrop-blur-md touch-manipulation sk-safe-bottom transition-opacity duration-150',
            isDraggingSelection && !quickNoteOpen ? 'pointer-events-none opacity-0' : 'opacity-100',
          )}
        >
          {quickNoteOpen ? (
            renderInlineMorphNoteCard()
          ) : (
            <div className="space-y-2 px-3 py-2.5">
              {touchLegendOpen && renderInlineTouchLegendStrip(effectiveTabletChannel)}

              {/* Group 1: Offline 5-Color Bar + 3 Equal-Width Actions */}
              <div data-testid="selection-offline-group" className="space-y-1.5">
                <div className="flex items-center gap-1">
                  {contextGuard.showHighlightBar && (
                    <>
                      <SegmentedControl<'highlight' | 'underline'>
                        size="xs"
                        ariaLabel={t('selection.highlight')}
                        value={effectiveTabletChannel}
                        onChange={(next) => {
                          if (next === 'highlight' || contextGuard.canAnnotateExcerpt) {
                            setTabletPaintChannel(next);
                          }
                        }}
                        className="bg-surface-subtle/85"
                        items={[
                          {
                            id: 'highlight',
                            label: t('selection.highlight'),
                          },
                          {
                            id: 'underline',
                            label: t('selection.underline'),
                            disabled: !contextGuard.canAnnotateExcerpt,
                          },
                        ]}
                      />

                      <div
                        data-testid={
                          effectiveTabletChannel === 'highlight'
                            ? 'selection-highlight-bar'
                            : 'selection-wave-dots'
                        }
                        className="inline-flex min-w-0 items-center gap-0.5"
                      >
                        {STUDY_COLORS.map((color) => {
                          const isHighlightMode = effectiveTabletChannel === 'highlight';
                          const label = formatColorLabel(effectiveTabletChannel, color);
                          return (
                            <button
                              key={color}
                              type="button"
                              data-testid={
                                isHighlightMode
                                  ? `selection-highlight-${color}`
                                  : `selection-wave-dot-${color}`
                              }
                              aria-label={label}
                              onClick={() => {
                                if (isHighlightMode) {
                                  handleOfflineHighlight(color);
                                } else {
                                  void handleWaveDotClick(color);
                                }
                              }}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-surface-subtle cursor-pointer"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'h-4 w-4 rounded-full border border-black/15 dark:border-white/20',
                                  isHighlightMode
                                    ? HIGHLIGHT_COLOR_STYLES[color].dotClass
                                    : STUDY_UNDERLINE_VISUALS[color].dotClass,
                                )}
                              />
                            </button>
                          );
                        })}
                      </div>

                      {selectionState.matchedHighlightIds.length > 0 && (
                        <button
                          type="button"
                          data-testid="selection-remove-highlight"
                          onClick={handleRemoveMatchedHighlights}
                          aria-label={t('selection.removeHighlight')}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <Eraser className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="selection-color-legend-btn"
                        aria-expanded={touchLegendOpen}
                        aria-label={t('selection.colorLegendBtn')}
                        onClick={() => setTouchLegendOpen((prev) => !prev)}
                        className={cn(
                          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border cursor-pointer',
                          touchLegendOpen
                            ? 'border-primary/50 bg-primary-soft/50 text-primary'
                            : 'border-border bg-surface text-muted-foreground',
                        )}
                      >
                        <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={dismiss}
                    aria-label={t('common.close')}
                    className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-testid="selection-offline-note"
                    disabled={!contextGuard.canAnnotateExcerpt}
                    onClick={() => openNoteMorphCard()}
                    className={cn(
                      'inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium',
                      contextGuard.canAnnotateExcerpt
                        ? 'text-foreground hover:bg-surface-subtle cursor-pointer'
                        : 'opacity-50 cursor-not-allowed text-muted-foreground',
                    )}
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{isEn ? 'Note' : t('selection.excerptNote')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="selection-offline-cloze"
                    disabled={savingOfflineAction}
                    onClick={handleOpenClozeStudioFromSelection}
                    className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{isEn ? 'Cloze' : '制作挖空'}</span>
                  </button>

                  {selectionState.matchedSystemClozeIds.length +
                    selectionState.matchedCustomClozeIds.length >
                    0 && (
                    <button
                      type="button"
                      data-testid="selection-remove-cloze"
                      disabled={savingOfflineAction}
                      onClick={() => void handleRemoveSelectedClozes()}
                      className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-sem-core/40 bg-sem-core-soft/55 px-2 font-medium text-sem-core hover:bg-sem-core-soft disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span className="truncate">
                        {(() => {
                          const total =
                            selectionState.matchedSystemClozeIds.length +
                            selectionState.matchedCustomClozeIds.length;
                          return total >= 2
                            ? isEn
                              ? `Del ${total} Clozes`
                              : `删除 ${total} 处挖空`
                            : isEn
                              ? 'Del Cloze'
                              : '删除挖空';
                        })()}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="selection-search-notes"
                    onClick={handleSearchSelectedText}
                    className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border bg-surface-subtle/60 px-2 font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{isEn ? 'Search' : '搜笔记'}</span>
                  </button>
                </div>
              </div>

              {/* Group 2: Zero-Horizontal-Overflow AI Actions Grid (5 direct + overflow) */}
              <div data-testid="selection-ai-prefill-group" className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="selection-ask-ai"
                    onClick={() => triggerAiPrefillAction(undefined, undefined)}
                    className="inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-soft px-2.5 font-medium text-primary hover:bg-primary-soft/85 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{t('selection.askAi')}</span>
                  </button>

                  {overflowActions.length > 0 && (
                    <button
                      ref={moreBtnRef}
                      type="button"
                      data-testid="selection-more-actions-btn"
                      onClick={() =>
                        moreActionsOpen ? setMoreActionsOpen(false) : openOverflowSubmenu()
                      }
                      className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground cursor-pointer"
                    >
                      +{overflowActions.length}
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="selection-customize-btn"
                    onClick={() => {
                      dismiss();
                      openPromptManager('selection');
                    }}
                    aria-label={t('selection.customizeAiActions')}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                {primaryInlineActions.length > 0 && (
                  <div className="grid grid-cols-4 gap-1.5">
                    {primaryInlineActions.map((action) => {
                      const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
                      const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
                      return (
                        <button
                          key={action.id}
                          type="button"
                          data-testid={getActionTestId(action)}
                          onClick={() => triggerCustomSelectionAction(action)}
                          className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border bg-surface px-1.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                        >
                          <IconComp className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                          <span className="truncate">{displayLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {renderOverflowSubmenuPortal()}
      </>
    );
  }

  // ── Mode 1: Desktop Compact Hybrid Card (`w-[296px]`, height `< 280px`) ──
  return (
    <>
      <div
        ref={barRef}
        role="menu"
        aria-label={
          isEn
            ? 'Offline annotation and AI pre-fill actions for selected text'
            : '划词离线标注与 AI 预填菜单'
        }
        data-testid="selection-ask-bar"
        data-sk-popover="true"
        data-sk-modal-keys="true"
        data-menu-mode="desktop"
        data-placement={selectionState.placement}
        data-coarse-pointer="false"
        style={{
          left: selectionState.left,
          top: selectionState.top,
          width: quickNoteOpen ? DESKTOP_NOTE_WIDTH : DESKTOP_MENU_WIDTH,
        }}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (!target?.closest('input, textarea, select, [contenteditable="true"]')) {
            e.preventDefault();
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className={cn(
          'no-print fixed z-[var(--z-selection-bar)] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border border-border-strong bg-surface/97 text-xs shadow-xl backdrop-blur-md dark:bg-surface/98 dark:shadow-[0_12px_28px_rgba(18,22,30,0.48)] dark:ring-1 dark:ring-[#ECEFF4]/8',
          !quickNoteOpen && 'w-[296px]',
        )}
      >
        {quickNoteOpen ? (
          renderInlineMorphNoteCard()
        ) : (
          <div className="px-2 py-1.5 space-y-1.5">
            {/* Offline Group: 5-Color Highlight + 5-Color Underline + 3 Equal-Width Quick Tools */}
            <div data-testid="selection-offline-group" className="space-y-1">
              {contextGuard.showHighlightBar && (
                <>
                  {/* Row 1 (28px): 5-Color Highlights + Erase + Single Palette Legend Entry */}
                  <div
                    data-testid="selection-highlight-bar"
                    className="flex h-7 items-center justify-between gap-1 px-0.5"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="w-12 shrink-0 text-[11px] font-medium text-muted-foreground select-none truncate">
                        {t('selection.highlight')}
                      </span>
                      <div className="inline-flex items-center gap-1">
                        {STUDY_COLORS.map((color) => {
                          const tooltip = formatColorLabel('highlight', color);
                          return (
                            <button
                              key={color}
                              type="button"
                              data-testid={`selection-highlight-${color}`}
                              onClick={() => handleOfflineHighlight(color)}
                              title={tooltip}
                              aria-label={tooltip}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-surface-subtle transition-colors cursor-pointer"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20',
                                  HIGHLIGHT_COLOR_STYLES[color].dotClass,
                                )}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="inline-flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        data-testid="selection-remove-highlight"
                        disabled={selectionState.matchedHighlightIds.length === 0}
                        onClick={handleRemoveMatchedHighlights}
                        title={t('selection.removeHighlight')}
                        aria-label={t('selection.removeHighlight')}
                        className={cn(
                          'inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium transition-colors whitespace-nowrap',
                          selectionState.matchedHighlightIds.length > 0
                            ? 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer'
                            : 'text-muted-foreground/45 cursor-not-allowed',
                        )}
                      >
                        <Eraser className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        <span>{isEn ? 'Erase' : '擦除'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="selection-color-legend-btn"
                        onClick={() => handleOpenColorLegendFromMenu('highlight')}
                        title={t('selection.colorLegendBtn')}
                        aria-label={t('selection.colorLegendBtn')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>

                  {/* Row 2 (28px): 5-Color Wavy Underlines (Same Order; Single Overlap Recolors Directly) */}
                  <div
                    className={cn(
                      'flex h-7 items-center justify-between gap-1 px-0.5',
                      !contextGuard.canAnnotateExcerpt && 'opacity-45',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="w-12 shrink-0 text-[11px] font-medium text-muted-foreground select-none truncate">
                        {t('selection.underline')}
                      </span>
                      <div
                        data-testid="selection-wave-dots"
                        className="inline-flex items-center gap-1"
                      >
                        {STUDY_COLORS.map((color) => {
                          const visual = STUDY_UNDERLINE_VISUALS[color];
                          const isMatchedColor = matchedRecolorColor === color;
                          const tooltip = contextGuard.canAnnotateExcerpt
                            ? formatColorLabel(
                                'underline',
                                color,
                                singleRecolorTarget ? t('selection.recolorHint') : undefined,
                              )
                            : t('selection.noteDisabledNonConcept');
                          return (
                            <button
                              key={color}
                              type="button"
                              disabled={!contextGuard.canAnnotateExcerpt}
                              data-testid={`selection-wave-dot-${color}`}
                              onClick={() => void handleWaveDotClick(color)}
                              title={tooltip}
                              aria-label={formatColorLabel('underline', color)}
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors',
                                contextGuard.canAnnotateExcerpt
                                  ? 'hover:bg-surface-subtle cursor-pointer'
                                  : 'cursor-not-allowed',
                              )}
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'inline-flex h-3.5 w-3.5 items-center justify-center rounded-full ring-1 ring-black/10 dark:ring-white/15',
                                  visual.dotClass,
                                  isMatchedColor && 'ring-2 ring-offset-1 ring-foreground/80',
                                )}
                              >
                                {isMatchedColor ? (
                                  <Check className="h-2.5 w-2.5 text-white" strokeWidth={2.5} />
                                ) : (
                                  <span className="h-[1.5px] w-2 rounded-full bg-white/85" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {singleRecolorTarget && (
                      <span className="truncate text-[10px] text-primary/85 select-none">
                        {isEn ? 'Recolor' : '点色改色'}
                      </span>
                    )}
                  </div>
                </>
              )}

              {/* Row 3 (32px): Offline Quick Buttons (expands cleanly when selection overlaps existing cloze) */}
              <div
                className={cn(
                  'grid gap-1',
                  selectionState.matchedSystemClozeIds.length +
                    selectionState.matchedCustomClozeIds.length >
                    0
                    ? 'grid-cols-2'
                    : 'grid-cols-3',
                  contextGuard.showHighlightBar && 'border-t border-border/70 pt-1.5',
                )}
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="selection-offline-note"
                  disabled={!contextGuard.canAnnotateExcerpt}
                  aria-expanded={quickNoteOpen}
                  onClick={() => openNoteMorphCard()}
                  title={
                    contextGuard.canAnnotateExcerpt
                      ? t('selection.excerptNote')
                      : t('selection.noteDisabledNonConcept')
                  }
                  className={cn(
                    'inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border/80 bg-surface-subtle/55 px-1.5 text-[11.5px] font-medium transition-colors',
                    contextGuard.canAnnotateExcerpt
                      ? 'text-foreground hover:bg-surface-subtle cursor-pointer'
                      : 'text-muted-foreground opacity-50 cursor-not-allowed',
                  )}
                >
                  <MessageSquarePlus
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{isEn ? 'Note' : t('selection.excerptNote')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="selection-offline-cloze"
                  disabled={savingOfflineAction}
                  onClick={handleOpenClozeStudioFromSelection}
                  title={t('selection.addCloze')}
                  className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border/80 bg-surface-subtle/55 px-1.5 text-[11.5px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Layers
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{isEn ? 'Cloze' : '制作挖空'}</span>
                </button>

                {selectionState.matchedSystemClozeIds.length +
                  selectionState.matchedCustomClozeIds.length >
                  0 && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="selection-remove-cloze"
                    disabled={savingOfflineAction}
                    onClick={() => void handleRemoveSelectedClozes()}
                    title={
                      isEn
                        ? 'Delete cloze(s) overlapping selection'
                        : '删除选中词上的挖空设置'
                    }
                    className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-sem-core/40 bg-sem-core-soft/55 px-1.5 text-[11.5px] font-medium text-sem-core hover:bg-sem-core-soft disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">
                      {(() => {
                        const total =
                          selectionState.matchedSystemClozeIds.length +
                          selectionState.matchedCustomClozeIds.length;
                        return total >= 2
                          ? isEn
                            ? `Delete ${total} Clozes`
                            : `删除 ${total} 处挖空`
                          : isEn
                            ? 'Delete Cloze'
                            : '删除挖空';
                      })()}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="selection-search-notes"
                  onClick={handleSearchSelectedText}
                  title={`${t('selection.searchNotes')} (${isMac ? '⌘K' : 'Ctrl+K'})`}
                  className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-border/80 bg-surface-subtle/55 px-1.5 text-[11.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <Search
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{isEn ? 'Search' : '搜笔记'}</span>
                </button>
              </div>
            </div>

            {/* AI Tutor Prefill Section: 1 Primary Full-Width + 2x2 Grid (4 Quick Actions) = 5 Direct AI Actions */}
            <div
              data-testid="selection-ai-prefill-group"
              className="border-t border-border/70 pt-1 space-y-1"
            >
              <div className="flex h-5 items-center justify-between px-0.5">
                <span className="text-[10.5px] font-medium text-muted-foreground truncate">
                  {t('selection.aiGroupTitle')}
                </span>
                <button
                  type="button"
                  data-testid="selection-customize-btn"
                  onClick={() => {
                    dismiss();
                    openPromptManager('selection');
                  }}
                  title={t('selection.customizeAiActions')}
                  aria-label={t('selection.customizeAiActions')}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                >
                  <Settings className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>

              {/* AI Action #1: Full-Width Primary Ask AI */}
              <button
                type="button"
                role="menuitem"
                data-testid="selection-ask-ai"
                onClick={() => triggerAiPrefillAction(undefined, undefined)}
                title={t('selection.askAi')}
                className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg bg-primary-soft/80 px-2.5 text-[12px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{t('selection.askAi')}</span>
              </button>

              {/* AI Actions #2..#5: 2x2 Compact Quick Action Grid (`PRIMARY_AI_QUICK_ACTION_LIMIT = 4`) */}
              {primaryInlineActions.length > 0 && (
                <div className="grid grid-cols-2 gap-1">
                  {primaryInlineActions.map((action) => {
                    const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
                    const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        role="menuitem"
                        data-testid={getActionTestId(action)}
                        onClick={() => triggerCustomSelectionAction(action)}
                        title={
                          action.behavior === 'auto_send'
                            ? isEn
                              ? `${displayLabel} (Auto-send)`
                              : `${displayLabel}（自动发送）`
                            : displayLabel
                        }
                        className="flex h-7 min-w-0 items-center justify-between gap-1 rounded-lg border border-border/75 bg-surface px-2 text-left text-[11.5px] font-medium text-foreground hover:bg-surface-subtle/90 hover:text-primary transition-colors cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <IconComp
                            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{displayLabel}</span>
                        </span>
                        {action.behavior === 'auto_send' &&
                          (action.enableSearch || action.enableDraw) && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-primary">
                              {action.enableSearch && (
                                <Globe className="h-2.5 w-2.5" strokeWidth={1.75} />
                              )}
                              {action.enableDraw && (
                                <ImageIcon className="h-2.5 w-2.5" strokeWidth={1.75} />
                              )}
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Overflow Submenu Trigger: Rendered ONLY when enabled quick actions > 4 (6th+ AI action) */}
              {overflowActions.length > 0 && (
                <button
                  ref={moreBtnRef}
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={moreActionsOpen}
                  data-testid="selection-more-actions-btn"
                  onMouseEnter={openOverflowSubmenu}
                  onMouseLeave={scheduleCloseSubmenu}
                  onClick={() =>
                    moreActionsOpen ? setMoreActionsOpen(false) : openOverflowSubmenu()
                  }
                  className={cn(
                    'flex h-6 w-full items-center justify-between gap-1.5 rounded-md px-2 text-left text-[11px] font-medium transition-colors cursor-pointer',
                    moreActionsOpen
                      ? 'bg-surface-subtle text-foreground'
                      : 'text-muted-foreground hover:bg-surface-subtle/85 hover:text-foreground',
                  )}
                >
                  <span className="truncate">
                    {t('selection.moreAiActions', { count: overflowActions.length })}
                  </span>
                  <ChevronRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {renderOverflowSubmenuPortal()}
      {renderClozeUndoPortal()}
    </>
  );
}
