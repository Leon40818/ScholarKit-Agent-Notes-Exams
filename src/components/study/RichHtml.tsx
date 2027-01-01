import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Edit3, EyeOff, Palette, RotateCcw, Trash2, X } from 'lucide-react';
import {
  StudyColorLegendContext,
  InlineClozeContext,
  useColorLegends,
  useInlineClozes,
  useStudy,
} from '@/engine/study-context';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  normalizeStudyColor,
  type StudyColor,
} from '@/lib/annotation-colors';
import { useI18n } from '@/lib/i18n';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
import {
  INLINE_CLOZES_CHANGE_EVENT,
  loadAllCustomInlineClozes,
  loadAllSuppressedSystemClozes,
  type CustomInlineClozeRecord,
  type InlineClozesChangeEventDetail,
  type SuppressedSystemClozeRecord,
} from '@/lib/inline-clozes';
import { decorateHtmlOffscreen, type ClozeVisibilityMode } from '@/lib/text-decorations';
import {
  HIGHLIGHT_COLOR_STYLES,
  TEXT_HIGHLIGHTS_CHANGE_EVENT,
  loadCourseTextHighlights,
  removeTextHighlight,
  updateTextHighlightColor,
  type TextHighlightsChangeEventDetail,
} from '@/lib/text-highlights';
import { cn } from '@/lib/utils';

interface HoverState {
  termId: string;
  x: number;
  y: number;
}

interface TouchHighlightChipState {
  highlightId: string;
  color: StudyColor;
  x: number;
  y: number;
  recolorExpanded: boolean;
}

interface TouchClozeChipState {
  kind: 'system' | 'user';
  clozeId: string;
  x: number;
  y: number;
  isRevealedInMask: boolean;
}

interface UndoSuppressedBannerState {
  clozeId: string;
  conceptId: string;
}

const EMPTY_CUSTOM_CLOZES: readonly CustomInlineClozeRecord[] = [];
const EMPTY_SUPPRESSED_CLOZES: readonly SuppressedSystemClozeRecord[] = [];

function hashQuick(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function getClozeStableKey(btn: HTMLElement, fallbackIdx: number): string {
  return (
    btn.getAttribute('data-cloze-id') ??
    btn.getAttribute('data-user-cloze-id') ??
    `idx:${fallbackIdx}`
  );
}

function clampFloatingChipPosition(
  rect: DOMRect,
  chipWidth: number,
  chipHeight: number,
): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 16, y: 16 };
  const margin = 12;
  const centerX = rect.left + rect.width / 2 - chipWidth / 2;
  const x = Math.min(
    Math.max(centerX, margin),
    Math.max(margin, window.innerWidth - chipWidth - margin),
  );
  const preferBelow = rect.bottom + 8 + chipHeight <= window.innerHeight - margin;
  const y = preferBelow
    ? rect.bottom + 8
    : Math.max(margin, rect.top - chipHeight - 8);
  return { x, y };
}

export function RichHtml({
  html,
  masked = false,
  sanitize = false,
  revealSignal = 0,
  hideSignal = 0,
  conceptId,
  langSide,
  clozeVisibilityMode,
  disableDecorations = false,
  className,
  onClozeStatsChange,
}: {
  html: string;
  masked?: boolean;
  sanitize?: boolean;
  revealSignal?: number;
  hideSignal?: number;
  conceptId?: string;
  langSide?: 'en' | 'zh';
  clozeVisibilityMode?: ClozeVisibilityMode;
  disableDecorations?: boolean;
  className?: string;
  onClozeStatsChange?: (revealed: number, total: number) => void;
}) {
  const safeHtml = useMemo(
    () => (sanitize ? sanitizeStudyHtml(html) : html),
    [html, sanitize],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const touchChipRef = useRef<HTMLDivElement>(null);
  // Stable-ID reveal set (used when `masked === true`) and local-mask set (used when `masked === false`)
  const revealedClozeKeysRef = useRef<Set<string>>(new Set());
  const localMaskedClozeKeysRef = useRef<Set<string>>(new Set());
  const lastPointerTypeRef = useRef<string>('mouse');
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const {
    activeCourse,
    fsrsCards,
    clozeVisibilityMode: globalClozeVisibilityMode,
    getConceptAnnotations,
    openConceptDrawer,
    openConceptAnnotationsDrawer,
    openMediaInspector,
    showToast,
  } = useStudy();
  const effectiveClozeVisibilityMode: ClozeVisibilityMode =
    clozeVisibilityMode ?? globalClozeVisibilityMode;

  const hasColorLegendProvider = React.useContext(StudyColorLegendContext) !== null;
  const hasInlineClozeProvider = React.useContext(InlineClozeContext) !== null;
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const {
    customClozesByConcept,
    suppressedClozesByConcept,
    suppressSystemCloze,
    restoreSystemCloze,
    removeCustomInlineCloze,
    openClozeStudio,
  } = useInlineClozes();

  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [hoverTerm, setHoverTerm] = useState<HoverState | null>(null);
  const [touchHlChip, setTouchHlChip] = useState<TouchHighlightChipState | null>(null);
  const [touchClozeChip, setTouchClozeChip] = useState<TouchClozeChipState | null>(null);
  const [undoBanner, setUndoBanner] = useState<UndoSuppressedBannerState | null>(null);

  const closeTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [hlVersion, setHlVersion] = useState(0);
  const [fallbackClozeVersion, setFallbackClozeVersion] = useState(0);

  const isTouchLikeInteraction = useCallback((): boolean => {
    if (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen') {
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(pointer: coarse)').matches;
    }
    return false;
  }, []);

  // Subscribe to highlight changes strictly filtered by `detail?.conceptId` (>95% re-render reduction)
  useEffect(() => {
    if (disableDecorations || !conceptId) return;
    const onHlChange = (evt: Event) => {
      const detail = (evt as CustomEvent<TextHighlightsChangeEventDetail | undefined>).detail;
      if (detail?.conceptId && detail.conceptId !== conceptId) return;
      if (detail?.courseId && detail.courseId !== activeCourse.meta.id) return;
      setHlVersion((v) => v + 1);
    };
    window.addEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onHlChange);
    return () => window.removeEventListener(TEXT_HIGHLIGHTS_CHANGE_EVENT, onHlChange);
  }, [disableDecorations, conceptId, activeCourse.meta.id]);

  // Subscribe to inline cloze changes strictly filtered by `detail?.conceptId` when outside provider
  useEffect(() => {
    if (disableDecorations || !conceptId || hasInlineClozeProvider) return;
    const onClozeChange = (evt: Event) => {
      const detail = (evt as CustomEvent<InlineClozesChangeEventDetail | undefined>).detail;
      if (detail?.conceptId && detail.conceptId !== conceptId) return;
      if (detail?.courseId && detail.courseId !== activeCourse.meta.id) return;
      setFallbackClozeVersion((v) => v + 1);
    };
    window.addEventListener(INLINE_CLOZES_CHANGE_EVENT, onClozeChange);
    return () => window.removeEventListener(INLINE_CLOZES_CHANGE_EVENT, onClozeChange);
  }, [disableDecorations, conceptId, activeCourse.meta.id, hasInlineClozeProvider]);

  // Close touch floating chips on outside pointerdown, scroll, or Escape
  useEffect(() => {
    if (!touchHlChip && !touchClozeChip) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && touchChipRef.current?.contains(target)) return;
      setTouchHlChip(null);
      setTouchClozeChip(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTouchHlChip(null);
        setTouchClozeChip(null);
      }
    };
    const onScroll = () => {
      setTouchHlChip(null);
      setTouchClozeChip(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [touchHlChip, touchClozeChip]);

  const conceptAnnotations = useMemo(
    () => (!disableDecorations && conceptId ? getConceptAnnotations(conceptId) : []),
    [disableDecorations, conceptId, getConceptAnnotations],
  );

  const conceptHighlights = useMemo(() => {
    if (disableDecorations || !conceptId) return [];
    void hlVersion;
    return loadCourseTextHighlights(activeCourse.meta.id).filter(
      (h) =>
        (!h.conceptId || h.conceptId === conceptId) &&
        (!langSide || !h.lang || h.lang === langSide),
    );
  }, [disableDecorations, conceptId, activeCourse.meta.id, langSide, hlVersion]);

  // Use per-concept stable array references from InlineClozeContext so edits on Concept A
  // never trigger offscreen `<template>` re-decoration on Concepts B..Z!
  const conceptCustomClozesAll = useMemo<readonly CustomInlineClozeRecord[]>(() => {
    if (disableDecorations || !conceptId) return EMPTY_CUSTOM_CLOZES;
    if (hasInlineClozeProvider) {
      return customClozesByConcept.get(conceptId) ?? EMPTY_CUSTOM_CLOZES;
    }
    void fallbackClozeVersion;
    return loadAllCustomInlineClozes().filter(
      (r) => r.courseId === activeCourse.meta.id && r.conceptId === conceptId,
    );
  }, [
    disableDecorations,
    conceptId,
    hasInlineClozeProvider,
    customClozesByConcept,
    fallbackClozeVersion,
    activeCourse.meta.id,
  ]);

  const conceptSuppressedClozes = useMemo<readonly SuppressedSystemClozeRecord[]>(() => {
    if (disableDecorations || !conceptId) return EMPTY_SUPPRESSED_CLOZES;
    if (hasInlineClozeProvider) {
      return suppressedClozesByConcept.get(conceptId) ?? EMPTY_SUPPRESSED_CLOZES;
    }
    void fallbackClozeVersion;
    return loadAllSuppressedSystemClozes().filter(
      (r) => r.courseId === activeCourse.meta.id && r.conceptId === conceptId,
    );
  }, [
    disableDecorations,
    conceptId,
    hasInlineClozeProvider,
    suppressedClozesByConcept,
    fallbackClozeVersion,
    activeCourse.meta.id,
  ]);

  const conceptSuppressedIdSet = useMemo<ReadonlySet<string>>(() => {
    if (conceptSuppressedClozes.length === 0) return new Set<string>();
    return new Set(conceptSuppressedClozes.map((r) => r.clozeId));
  }, [conceptSuppressedClozes]);

  // 4-stage offscreen unified decoration engine
  const renderedHtml = useMemo(() => {
    if (disableDecorations) return safeHtml;
    if (!conceptId && effectiveClozeVisibilityMode === 'all') return safeHtml;
    return decorateHtmlOffscreen(safeHtml, {
      highlights: conceptId ? conceptHighlights : [],
      annotations: conceptId ? conceptAnnotations : [],
      customClozes: conceptId ? conceptCustomClozesAll : [],
      suppressedClozeIds: conceptId ? conceptSuppressedIdSet : undefined,
      clozeVisibilityMode: effectiveClozeVisibilityMode,
      colorLegends: hasColorLegendProvider ? colorLegends : undefined,
      langSide,
      masked,
      isEn,
    });
  }, [
    disableDecorations,
    conceptId,
    safeHtml,
    conceptHighlights,
    conceptAnnotations,
    conceptCustomClozesAll,
    conceptSuppressedIdSet,
    effectiveClozeVisibilityMode,
    hasColorLegendProvider,
    colorLegends,
    langSide,
    masked,
    isEn,
  ]);

  // Clear per-token local overrides when global/card `masked` mode flips so toggle stays intuitive
  useEffect(() => {
    localMaskedClozeKeysRef.current.clear();
    if (!masked) {
      revealedClozeKeysRef.current.clear();
    }
    const el = containerRef.current;
    if (!el) return;
    el.querySelectorAll<HTMLElement>('.sk-cloze').forEach((btn) => {
      btn.removeAttribute('data-local-masked');
      if (!masked) {
        btn.removeAttribute('data-revealed');
      }
    });
  }, [masked]);

  // Preserve individually revealed / locally-masked cloze tokens synchronously by STABLE ID across decoration refreshes
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const buttons = el.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn, idx) => {
      const key = getClozeStableKey(btn, idx);
      if (masked && revealedClozeKeysRef.current.has(key)) {
        btn.setAttribute('data-revealed', 'true');
        btn.setAttribute('aria-pressed', 'true');
      } else if (!masked && localMaskedClozeKeysRef.current.has(key)) {
        btn.setAttribute('data-local-masked', 'true');
        btn.setAttribute('aria-pressed', 'false');
      }
    });
  }, [renderedHtml, masked]);

  // Sync hint labels, cloze attributes, and inject 1-click Copy buttons on Shiki code blocks
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const buttons = el.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn) => {
      const hint = btn.getAttribute('data-hint');
      btn.setAttribute('data-hint-label', hint ? `[${hint}]` : '[...]');
      if (!btn.getAttribute('title')) {
        btn.setAttribute(
          'title',
          isEn
            ? 'Single-click to toggle mask / answer · Drag or double-click to select text'
            : '单击切换遮挡 / 显示答案 · 拖选或双击可选中文字删除挖空',
        );
      }
      const isShowingAnswer = masked
        ? btn.getAttribute('data-revealed') === 'true'
        : btn.getAttribute('data-local-masked') !== 'true';
      btn.setAttribute('aria-pressed', isShowingAnswer ? 'true' : 'false');
      // Plaintext/revealed state drops `tabindex` so Chromium never hijacks focus during edge-character selection;
      // masked state restores `tabindex="0"` for full keyboard accessibility.
      if (isShowingAnswer) {
        btn.removeAttribute('tabindex');
      } else {
        btn.setAttribute('tabindex', '0');
      }
    });
    if (onClozeStatsChange) {
      const revealed = el.querySelectorAll('.sk-cloze[data-revealed="true"]').length;
      onClozeStatsChange(revealed, buttons.length);
    }

    // Wrap Shiki <pre> blocks once with a crisp top-right Copy button
    const copyLabel = isEn ? 'Copy code' : '复制代码';
    const codeBlocks = el.querySelectorAll<HTMLPreElement>('pre.shiki');
    codeBlocks.forEach((pre) => {
      const existingWrap = pre.parentElement?.classList.contains('sk-code-wrap')
        ? pre.parentElement
        : null;
      if (existingWrap) {
        const existingBtn = existingWrap.querySelector<HTMLButtonElement>('.sk-code-copy-btn');
        if (existingBtn && !existingBtn.getAttribute('data-copied')) {
          existingBtn.textContent = copyLabel;
        }
        return;
      }
      const wrap = document.createElement('div');
      wrap.className = 'sk-code-wrap';
      pre.parentNode?.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'sk-code-copy-btn no-print';
      copyBtn.textContent = copyLabel;
      copyBtn.addEventListener('click', async () => {
        const text = pre.textContent ?? '';
        const enNow = document.documentElement.lang === 'en';
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.setAttribute('data-copied', 'true');
          copyBtn.textContent = enNow ? 'Copied' : '已复制';
          window.setTimeout(() => {
            copyBtn.removeAttribute('data-copied');
            copyBtn.textContent = enNow ? 'Copy code' : '复制代码';
          }, 1600);
        } catch {
          copyBtn.textContent = enNow ? 'Copy failed' : '复制失败';
        }
      });
      wrap.appendChild(copyBtn);
    });

    // Wrap Markdown <table> blocks once in a horizontally scrollable container so narrow panes never crush columns
    const tables = el.querySelectorAll<HTMLTableElement>('table');
    tables.forEach((table) => {
      if (table.parentElement?.classList.contains('sk-table-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'sk-table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }, [renderedHtml, masked, isEn, onClozeStatsChange]);

  // Batch reveal all clozes on signal
  useEffect(() => {
    if (!revealSignal || !containerRef.current) return;
    const buttons = containerRef.current.querySelectorAll<HTMLElement>('.sk-cloze');
    const nextRevealed = new Set<string>();
    buttons.forEach((btn, idx) => {
      btn.setAttribute('data-revealed', 'true');
      btn.setAttribute('aria-pressed', 'true');
      nextRevealed.add(getClozeStableKey(btn, idx));
    });
    revealedClozeKeysRef.current = nextRevealed;
    onClozeStatsChange?.(buttons.length, buttons.length);
  }, [revealSignal, onClozeStatsChange]);

  // Batch hide all clozes on signal
  useEffect(() => {
    if (!hideSignal || !containerRef.current) return;
    const buttons = containerRef.current.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn) => {
      btn.removeAttribute('data-revealed');
      btn.setAttribute('aria-pressed', 'false');
    });
    revealedClozeKeysRef.current.clear();
    setTouchClozeChip(null);
    onClozeStatsChange?.(0, buttons.length);
  }, [hideSignal, onClozeStatsChange]);

  // Clear pending timers on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
    };
  }, []);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setHoverTerm(null), 180);
  };

  const toggleClozeElement = (clozeBtn: HTMLElement) => {
    const allList = containerRef.current
      ? Array.from(containerRef.current.querySelectorAll<HTMLElement>('.sk-cloze'))
      : [];
    const idx = allList.indexOf(clozeBtn);
    const key = getClozeStableKey(clozeBtn, idx >= 0 ? idx : 0);

    if (masked) {
      const isRev = clozeBtn.getAttribute('data-revealed') === 'true';
      if (isRev) {
        clozeBtn.removeAttribute('data-revealed');
        clozeBtn.setAttribute('aria-pressed', 'false');
        clozeBtn.setAttribute('tabindex', '0');
        revealedClozeKeysRef.current.delete(key);
      } else {
        clozeBtn.setAttribute('data-revealed', 'true');
        clozeBtn.setAttribute('aria-pressed', 'true');
        clozeBtn.removeAttribute('tabindex');
        revealedClozeKeysRef.current.add(key);
      }
    } else {
      const isLocalMasked = clozeBtn.getAttribute('data-local-masked') === 'true';
      if (isLocalMasked) {
        clozeBtn.removeAttribute('data-local-masked');
        clozeBtn.setAttribute('aria-pressed', 'true');
        clozeBtn.removeAttribute('tabindex');
        localMaskedClozeKeysRef.current.delete(key);
      } else {
        clozeBtn.setAttribute('data-local-masked', 'true');
        clozeBtn.setAttribute('aria-pressed', 'false');
        clozeBtn.setAttribute('tabindex', '0');
        localMaskedClozeKeysRef.current.add(key);
      }
    }
    if (containerRef.current && onClozeStatsChange) {
      const all = containerRef.current.querySelectorAll('.sk-cloze');
      const rev = masked
        ? containerRef.current.querySelectorAll('.sk-cloze[data-revealed="true"]')
        : containerRef.current.querySelectorAll('.sk-cloze:not([data-local-masked="true"])');
      onClozeStatsChange(rev.length, all.length);
    }
  };

  const handleSuppressSystemClozeWithUndo = (clozeId: string) => {
    if (!conceptId || !clozeId) return;
    revealedClozeKeysRef.current.delete(clozeId);
    setTouchClozeChip(null);
    void suppressSystemCloze({
      conceptId,
      clozeId,
      courseId: activeCourse.meta.id,
    });
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoBanner({ clozeId, conceptId });
    undoTimerRef.current = window.setTimeout(() => {
      undoTimerRef.current = null;
      setUndoBanner(null);
    }, 4500);
  };

  const handleUndoSuppressSystemCloze = () => {
    if (!undoBanner) return;
    const { clozeId, conceptId: targetConceptId } = undoBanner;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoBanner(null);
    void restoreSystemCloze(clozeId, {
      courseId: activeCourse.meta.id,
      conceptId: targetConceptId,
    });
    showToast(isEn ? 'Restored default cloze' : '已恢复该处默认挖空');
  };

  const handleRemoveCustomInlineClozeOnly = (userClozeId: string) => {
    if (!userClozeId) return;
    revealedClozeKeysRef.current.delete(userClozeId);
    setTouchClozeChip(null);
    void removeCustomInlineCloze(userClozeId, { alsoDeleteLinkedCard: false });
    showToast(
      isEn
        ? 'Removed inline cloze mask (highlight & flashcard kept)'
        : '已移除正文挖空遮罩（原高亮与闪卡进度已保留）',
    );
  };

  const handleEditCustomInlineCloze = (userClozeId: string) => {
    const rec = conceptCustomClozesAll.find((item) => item.id === userClozeId);
    setTouchClozeChip(null);
    if (!rec) return;
    const conceptRec = conceptId ? activeCourse.concepts[conceptId] : undefined;
    const sourceLabel = conceptRec
      ? isEn
        ? conceptRec.concept.titleEn || conceptRec.concept.titleZh
        : conceptRec.concept.titleZh || conceptRec.concept.titleEn
      : undefined;
    const linkedCard = rec.linkedCardId
      ? fsrsCards.find((c) => c.id === rec.linkedCardId)
      : undefined;

    if (linkedCard) {
      openClozeStudio({
        mode: 'edit',
        courseId: activeCourse.meta.id,
        moduleId: rec.moduleId ?? conceptRec?.concept.moduleId,
        conceptId: rec.conceptId,
        lang: rec.lang,
        sourceLabel,
        editingCardId: linkedCard.id,
      });
    } else {
      openClozeStudio({
        mode: 'create',
        courseId: activeCourse.meta.id,
        moduleId: rec.moduleId ?? conceptRec?.concept.moduleId,
        conceptId: rec.conceptId,
        lang: rec.lang,
        sourceLabel,
        selectedText: rec.text,
        prefixContext: rec.prefixContext,
        suffixContext: rec.suffixContext,
      });
    }
  };

  const openAnnotationGroupFromElement = (rawIds: string | null) => {
    if (!conceptId || !rawIds) return;
    const ids = rawIds.split(/\s+/).filter(Boolean);
    if (ids.length === 0) return;
    const fromContextDrawer = Boolean(
      containerRef.current?.closest('[data-testid="context-drawer"]'),
    );
    openConceptAnnotationsDrawer(conceptId, {
      focusGroupIds: ids,
      annotationId: ids[0],
      fromContextDrawer,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = e.pointerType || 'mouse';
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
  };

  /**
   * Clean `handleClick` precedence (zero hover `×` accidental deletion):
   * (1) `e.altKey && clozeBtn` (power-user quick remove keeping highlight)
   * (2) Direct single-click on `.sk-cloze` (<=4px drag, collapsed selection, e.detail === 1) toggles mask/answer
   * (3) Pure `[data-sk-hl-id]` Alt+Click removal / touch highlight chip
   */
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const clozeBtn = target.closest<HTMLElement>('.sk-cloze');

    // (1) Alt+Click power-user quick removal on any `.sk-cloze`
    if (e.altKey && clozeBtn) {
      e.preventDefault();
      e.stopPropagation();
      const sysId = clozeBtn.getAttribute('data-cloze-id');
      const userId = clozeBtn.getAttribute('data-user-cloze-id');
      if (sysId) {
        handleSuppressSystemClozeWithUndo(sysId);
      } else if (userId) {
        handleRemoveCustomInlineClozeOnly(userId);
      }
      return;
    }

    // (2) Direct single-click on any `.sk-cloze` toggles between revealed answer & masked blank
    //     Never fires during text selection, drag (>4px), or double/triple-click word selection!
    if (clozeBtn) {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (sel && !sel.isCollapsed) {
        return;
      }
      if (e.detail >= 2) {
        return;
      }
      const down = pointerDownPosRef.current;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
        return;
      }
      setTouchClozeChip(null);
      setTouchHlChip(null);
      toggleClozeElement(clozeBtn);
      return;
    }

    // (4) Pure `[data-sk-hl-id]` Alt+Click removal (desktop) & touch mini floating chip
    const hlEl = !clozeBtn ? target.closest<HTMLElement>('[data-sk-hl-id]') : null;
    if (e.altKey && hlEl) {
      const hlId = hlEl.getAttribute('data-sk-hl-id');
      if (hlId) {
        e.preventDefault();
        e.stopPropagation();
        setTouchHlChip(null);
        removeTextHighlight(hlId);
        showToast(isEn ? 'Removed highlight' : '已移除文本高亮');
        return;
      }
    }

    // Clipboard-clean trailing 💬 N badge click
    const badgeEl = target.closest<HTMLElement>('.sk-ann-badge');
    if (badgeEl) {
      e.preventDefault();
      e.stopPropagation();
      openAnnotationGroupFromElement(badgeEl.getAttribute('data-sk-ann-group'));
      return;
    }

    // Touch/coarse-pointer tap on existing pure highlight -> mini floating chip (`[● 红色高亮 · 备注] [换色] [清除]`)
    if (hlEl && isTouchLikeInteraction() && !target.closest('[data-sk-ann-ids]')) {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (!sel || sel.isCollapsed) {
        const hlId = hlEl.getAttribute('data-sk-hl-id');
        const hlColor = normalizeStudyColor(hlEl.getAttribute('data-sk-highlight-color'));
        if (hlId && hlColor) {
          e.stopPropagation();
          const rect = hlEl.getBoundingClientRect();
          const pos = clampFloatingChipPosition(rect, 276, 44);
          setTouchClozeChip(null);
          setTouchHlChip({
            highlightId: hlId,
            color: hlColor,
            x: pos.x,
            y: pos.y,
            recolorExpanded: false,
          });
          return;
        }
      }
    }

    // Wavy underlined excerpt click (guarded by selection.isCollapsed so drag-selecting never triggers drawer)
    const annEl = target.closest<HTMLElement>('[data-sk-ann-ids]');
    if (annEl && conceptId) {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (!sel || sel.isCollapsed) {
        e.stopPropagation();
        openAnnotationGroupFromElement(annEl.getAttribute('data-sk-ann-ids'));
        return;
      }
    }

    const termBtn = target.closest<HTMLButtonElement>('.sk-term');
    if (termBtn) {
      const termId = termBtn.getAttribute('data-term-id');
      if (!termId) return;
      const fromDrawer = Boolean(containerRef.current?.closest('[data-testid="context-drawer"]'));
      const entry = activeCourse.glossary[termId];
      if (entry?.conceptId && activeCourse.concepts[entry.conceptId]) {
        setHoverTerm(null);
        openConceptDrawer(entry.conceptId, { fromDrawer });
      } else if (activeCourse.concepts[termId]) {
        setHoverTerm(null);
        openConceptDrawer(termId, { fromDrawer });
      }
      return;
    }

    const inlineDiagramEl = target.closest<HTMLElement>('.sk-inline-diagram');
    if (inlineDiagramEl) {
      e.preventDefault();
      const svgLight = inlineDiagramEl.querySelector('.sk-diagram-light')?.innerHTML;
      const svgDark = inlineDiagramEl.querySelector('.sk-diagram-dark')?.innerHTML;
      if (svgLight || svgDark) {
        const contentHash = hashQuick(svgLight || svgDark || '');
        openMediaInspector({
          id: `inline-mermaid:${contentHash}`,
          kind: 'mermaid',
          svgLight,
          svgDark,
          title: isEn ? 'Diagram Split View' : '流程图对照放大视图',
        });
      }
      return;
    }

    const imgEl = target.closest<HTMLImageElement>('img.sk-zoomable-img, .sk-prose img');
    if (imgEl && imgEl.src) {
      e.preventDefault();
      const ratio =
        imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0
          ? imgEl.naturalWidth / imgEl.naturalHeight
          : undefined;
      openMediaInspector({
        id: `inline-img:${hashQuick(imgEl.src)}`,
        kind: 'image',
        src: imgEl.src,
        alt: imgEl.alt || (isEn ? 'Image Preview' : '插图对照预览'),
        title: imgEl.alt || (isEn ? 'Image Preview' : '插图对照预览'),
        aspectRatio: ratio,
      });
    }
  };

  const showTermPopover = (termBtn: HTMLElement) => {
    const termId = termBtn.getAttribute('data-term-id');
    if (!termId || !activeCourse.glossary[termId]) return;
    cancelCloseTimer();
    const rect = termBtn.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left, 16), window.innerWidth - 336);
    const y = rect.bottom + 8 > window.innerHeight - 170 ? rect.top - 150 : rect.bottom + 8;
    setHoverTerm({ termId, x, y });
  };

  const handleMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) showTermPopover(termBtn);
  };

  const handleMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) scheduleClose();
  };

  const handleFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) showTermPopover(termBtn);
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) scheduleClose();
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // CRITICAL GUARD (`specs/04` §3.1): NEVER let double-click inside `.sk-cloze` delete underlying highlight!
    if (target.closest('.sk-cloze')) return;
    // Avoid accidental double-tap deletion on touch devices (touch uses explicit mini chip)
    if (isTouchLikeInteraction()) return;

    const hlEl = target.closest<HTMLElement>('[data-sk-hl-id]');
    const hlId = hlEl?.getAttribute('data-sk-hl-id');
    if (!hlId) return;
    e.preventDefault();
    e.stopPropagation();
    removeTextHighlight(hlId);
    showToast(isEn ? 'Removed highlight' : '已移除文本高亮');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as HTMLElement;
    const badgeEl = target.closest<HTMLElement>('.sk-ann-badge');
    if (badgeEl) {
      e.preventDefault();
      openAnnotationGroupFromElement(badgeEl.getAttribute('data-sk-ann-group'));
      return;
    }
    const clozeBtn = target.closest<HTMLElement>('.sk-cloze');
    if (clozeBtn) {
      e.preventDefault();
      toggleClozeElement(clozeBtn);
    }
  };

  const activeEntry = hoverTerm ? activeCourse.glossary[hoverTerm.termId] : null;

  return (
    <>
      <div
        ref={containerRef}
        className={cn('sk-prose', masked && 'sk-cloze-masked', className)}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
        onMouseOver={handleMouseOver}
        onMouseOut={handleMouseOut}
        onFocus={handleFocus}
        onBlur={handleBlur}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />

      {/* Touch Mini Highlight Chip (`[● 红色高亮 · 备注] [换色] [清除]`) */}
      {touchHlChip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={touchChipRef}
            data-sk-popover="true"
            data-testid="touch-highlight-chip"
            style={{ left: touchHlChip.x, top: touchHlChip.y }}
            className="no-print fixed z-[var(--z-nested-popover)] inline-flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-foreground shadow-xl"
          >
            <span className="inline-flex min-w-0 max-w-[11.5rem] items-center gap-1.5 font-medium">
              <span
                aria-hidden="true"
                className={cn(
                  'h-2.5 w-2.5 shrink-0 rounded-full',
                  HIGHLIGHT_COLOR_STYLES[touchHlChip.color].dotClass,
                )}
              />
              <span className="truncate">
                {formatStudyColorTooltip('highlight', touchHlChip.color, colorLegends, locale)}
              </span>
            </span>

            <span aria-hidden="true" className="h-3.5 w-px bg-border" />

            {touchHlChip.recolorExpanded ? (
              <div
                role="group"
                aria-label={isEn ? 'Switch highlight color' : '切换高亮颜色'}
                className="inline-flex items-center gap-1.5 px-0.5"
              >
                {STUDY_COLORS.map((c) => {
                  const active = c === touchHlChip.color;
                  return (
                    <button
                      key={c}
                      type="button"
                      data-testid={`touch-highlight-recolor-${c}`}
                      title={formatStudyColorTooltip('highlight', c, colorLegends, locale)}
                      aria-label={formatStudyColorTooltip('highlight', c, colorLegends, locale)}
                      onClick={() => {
                        updateTextHighlightColor(touchHlChip.highlightId, c);
                        setTouchHlChip((prev) =>
                          prev ? { ...prev, color: c, recolorExpanded: false } : null,
                        );
                      }}
                      className={cn(
                        'h-4 w-4 rounded-full transition-transform cursor-pointer',
                        HIGHLIGHT_COLOR_STYLES[c].dotClass,
                        active
                          ? 'ring-2 ring-foreground ring-offset-1 ring-offset-surface scale-110'
                          : 'opacity-80 hover:opacity-100',
                      )}
                    />
                  );
                })}
                <button
                  type="button"
                  data-testid="touch-highlight-legend-btn"
                  title={isEn ? 'Color Legend Notes' : '配色说明'}
                  onClick={() => {
                    setTouchHlChip(null);
                    openColorLegendEditor('highlight');
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-primary cursor-pointer"
                >
                  <Palette className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="touch-highlight-recolor-toggle"
                onClick={() =>
                  setTouchHlChip((prev) => (prev ? { ...prev, recolorExpanded: true } : null))
                }
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft/60 cursor-pointer"
              >
                {isEn ? 'Recolor' : '换色'}
              </button>
            )}

            <button
              type="button"
              data-testid="touch-highlight-remove-btn"
              onClick={() => {
                const id = touchHlChip.highlightId;
                setTouchHlChip(null);
                removeTextHighlight(id);
                showToast(isEn ? 'Removed highlight' : '已移除文本高亮');
              }}
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-sem-core hover:bg-sem-core-soft cursor-pointer"
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Clear' : '清除'}
            </button>
          </div>,
          document.body,
        )}

      {/* Touch Mini Cloze Action Chip (`[隐藏默认挖空]` for system, `[编辑] [移除]` for custom) */}
      {touchClozeChip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={touchChipRef}
            data-sk-popover="true"
            data-testid="touch-cloze-chip"
            style={{ left: touchClozeChip.x, top: touchClozeChip.y }}
            className="no-print fixed z-[var(--z-nested-popover)] inline-flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-foreground shadow-xl"
          >
            {touchClozeChip.isRevealedInMask && (
              <>
                <button
                  type="button"
                  data-testid="touch-cloze-remask-btn"
                  onClick={() => {
                    const selector =
                      touchClozeChip.kind === 'system'
                        ? `.sk-cloze[data-cloze-id="${CSS.escape(touchClozeChip.clozeId)}"]`
                        : `.sk-cloze[data-user-cloze-id="${CSS.escape(touchClozeChip.clozeId)}"]`;
                    const btn = containerRef.current?.querySelector<HTMLElement>(selector);
                    if (btn) toggleClozeElement(btn);
                    setTouchClozeChip(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <EyeOff className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Mask' : '遮盖'}
                </button>
                <span aria-hidden="true" className="h-3.5 w-px bg-border" />
              </>
            )}

            {touchClozeChip.kind === 'system' ? (
              <button
                type="button"
                data-testid="touch-cloze-suppress-btn"
                onClick={() => handleSuppressSystemClozeWithUndo(touchClozeChip.clozeId)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
              >
                <EyeOff className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                {isEn ? 'Hide default cloze' : '隐藏默认挖空'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="touch-cloze-edit-btn"
                  onClick={() => handleEditCustomInlineCloze(touchClozeChip.clozeId)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft/60 cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Edit' : '编辑'}
                </button>
                <button
                  type="button"
                  data-testid="touch-cloze-remove-btn"
                  onClick={() => handleRemoveCustomInlineClozeOnly(touchClozeChip.clozeId)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-sem-core hover:bg-sem-core-soft cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Remove' : '移除'}
                </button>
              </>
            )}
          </div>,
          document.body,
        )}

      {/* Reversible System-Cloze Suppression Toast with 1-Click Undo */}
      {undoBanner &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            data-testid="cloze-suppress-undo-toast"
            className="no-print fixed bottom-5 left-1/2 z-[var(--z-toast)] inline-flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-xl dark:bg-surface-subtle dark:text-foreground"
          >
            <span>
              {isEn
                ? 'Default cloze hidden (manageable anytime in card header)'
                : '已隐藏该处默认挖空（可在卡片顶栏随时恢复）'}
            </span>
            <button
              type="button"
              data-testid="cloze-suppress-undo-btn"
              onClick={handleUndoSuppressSystemCloze}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground hover:brightness-105 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={2} />
              {isEn ? 'Undo' : '撤销'}
            </button>
          </div>,
          document.body,
        )}

      {/* BUG-16 FIX: Render glossary tooltip via document.body Portal so ancestor `@container` never traps `position: fixed` */}
      {hoverTerm &&
        activeEntry &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            data-testid="rich-html-term-tooltip"
            onMouseEnter={cancelCloseTimer}
            onMouseLeave={scheduleClose}
            style={{ left: hoverTerm.x, top: hoverTerm.y }}
            className="fixed z-50 w-80 rounded-lg border border-border-strong bg-surface p-3.5 text-left shadow-lg"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground leading-snug">
                  {activeEntry.en}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{activeEntry.zh}</p>
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-foreground/90">
              {activeEntry.shortDefZh}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {activeEntry.shortDefEn}
            </p>
            {activeEntry.conceptId && activeCourse.concepts[activeEntry.conceptId] && (
              <button
                type="button"
                onClick={() => {
                  const fromDrawer = Boolean(
                    containerRef.current?.closest('[data-testid="context-drawer"]'),
                  );
                  setHoverTerm(null);
                  openConceptDrawer(activeEntry.conceptId!, { fromDrawer });
                }}
                className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {isEn ? 'Open concept card in drawer' : '在右侧抽屉展开原知识卡'}
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
