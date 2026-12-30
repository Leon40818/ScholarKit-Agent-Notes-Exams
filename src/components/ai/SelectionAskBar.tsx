import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, HelpCircle, Scale, Sparkles } from 'lucide-react';
import { useDrawerLayout, useStudy, type AiContextSeed } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';

interface FloatingSelectionState {
  text: string;
  left: number;
  top: number;
  placement: 'above' | 'below';
  isCoarse: boolean;
  conceptId?: string;
  examId?: string;
  questionId?: string;
  sourceLabel?: string;
}

const BAR_ESTIMATED_WIDTH = 348;
const BAR_ESTIMATED_HEIGHT = 44;
const VIEWPORT_MARGIN = 10;
const COARSE_BELOW_OFFSET = 22;
const FINE_OFFSET = 10;

function detectCoarsePointer(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
  } catch {
    // ignore matchMedia failures
  }
  return (navigator.maxTouchPoints ?? 0) > 0 && window.innerWidth < 1280;
}

function getElementFromNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  if (node.nodeType === Node.ELEMENT_NODE) return node as HTMLElement;
  return node.parentElement;
}

function isIgnoredSelectionTarget(el: HTMLElement | null): boolean {
  if (!el) return true;
  if (
    el.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="alertdialog"], [data-testid="context-drawer"], [data-testid="selection-ask-bar"], header, nav, .no-print',
    )
  ) {
    return true;
  }
  return false;
}

export function SelectionAskBar() {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const {
    activeCourse,
    drawerOpen,
    openAiTutor,
  } = useStudy();
  const {
    effectiveDrawerWidth,
    shouldPushMainForDrawer,
    viewportTier,
  } = useDrawerLayout();
  const [selectionState, setSelectionState] = useState<FloatingSelectionState | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);
  const touchEvalTimerRef = useRef<number | null>(null);
  const isPointerSelectingRef = useRef(false);
  const lastInputTouchRef = useRef(false);

  const dismiss = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (touchEvalTimerRef.current !== null) {
      window.clearTimeout(touchEvalTimerRef.current);
      touchEvalTimerRef.current = null;
    }
    setSelectionState(null);
  }, []);

  // Clear floating selection bar cleanly on course switch
  useEffect(() => {
    dismiss();
  }, [activeCourse.meta.id, dismiss]);

  const evaluateSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionState(null);
      return;
    }

    const rawText = sel.toString().replace(/\s+/g, ' ').trim();
    if (rawText.length < 2) {
      setSelectionState(null);
      return;
    }

    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.isContentEditable)
    ) {
      setSelectionState(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const anchorEl = getElementFromNode(sel.anchorNode);
    const focusEl = getElementFromNode(sel.focusNode);
    const commonEl = getElementFromNode(range.commonAncestorContainer);

    if (
      isIgnoredSelectionTarget(anchorEl) ||
      isIgnoredSelectionTarget(focusEl) ||
      isIgnoredSelectionTarget(commonEl)
    ) {
      setSelectionState(null);
      return;
    }

    // Restrict floating bar strictly to main study / exam content
    const inMain = Boolean(
      commonEl?.closest('main') || anchorEl?.closest('main') || focusEl?.closest('main'),
    );
    if (!inMain) {
      setSelectionState(null);
      return;
    }

    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const clientRects = range.getClientRects();
      if (clientRects.length > 0) {
        rect = clientRects[0];
      }
    }
    if (rect.width === 0 && rect.height === 0) {
      setSelectionState(null);
      return;
    }

    // Detect enclosing concept or question context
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

    const isCoarse = detectCoarsePointer() || lastInputTouchRef.current;
    const maxAvailWidth = Math.max(240, window.innerWidth - VIEWPORT_MARGIN * 2);
    const barWidth = Math.min(
      maxAvailWidth,
      barRef.current?.offsetWidth || BAR_ESTIMATED_WIDTH,
    );
    const barHeight = barRef.current?.offsetHeight || BAR_ESTIMATED_HEIGHT;
    const rightLimit = shouldPushMainForDrawer
      ? window.innerWidth - effectiveDrawerWidth
      : window.innerWidth;

    const idealLeft = rect.left + rect.width / 2 - barWidth / 2;
    const maxLeft = Math.max(VIEWPORT_MARGIN, rightLimit - barWidth - VIEWPORT_MARGIN);
    const left = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN, Math.round(idealLeft)));

    // Bottom boundary respects mobile bottom sheet if open
    const bottomReserve =
      drawerOpen && viewportTier === 'mobile'
        ? Math.round(window.innerHeight * 0.58) + VIEWPORT_MARGIN
        : VIEWPORT_MARGIN;
    const maxTop = Math.max(
      VIEWPORT_MARGIN,
      window.innerHeight - barHeight - bottomReserve,
    );

    let rawTop: number;
    let placement: 'above' | 'below';
    if (isCoarse) {
      // On touch/iPad/Mobile, place BELOW selection with generous vertical clearance
      // so the iOS/iPadOS native Copy/Lookup callout bar (above selection) never overlaps!
      const preferBelow = rect.bottom + COARSE_BELOW_OFFSET;
      if (preferBelow <= maxTop) {
        rawTop = preferBelow;
        placement = 'below';
      } else {
        rawTop = rect.top - barHeight - COARSE_BELOW_OFFSET;
        placement = 'above';
      }
    } else {
      // Desktop fine pointer: place cleanly above selection; flip below if near top edge / header
      const preferAbove = rect.top - barHeight - FINE_OFFSET;
      if (preferAbove < 62) {
        rawTop = rect.bottom + FINE_OFFSET;
        placement = 'below';
      } else {
        rawTop = preferAbove;
        placement = 'above';
      }
    }

    const top = Math.min(maxTop, Math.max(VIEWPORT_MARGIN, Math.round(rawTop)));

    setSelectionState({
      text: rawText.slice(0, 800),
      left,
      top,
      placement,
      isCoarse,
      conceptId,
      examId,
      questionId,
      sourceLabel,
    });
  }, [
    activeCourse.concepts,
    drawerOpen,
    effectiveDrawerWidth,
    pickText,
    shouldPushMainForDrawer,
    viewportTier,
  ]);

  useEffect(() => {
    const scheduleEvaluate = () => {
      // Never pop up while the user is actively dragging a desktop mouse selection
      if (isPointerSelectingRef.current) return;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      const delay = detectCoarsePointer() || lastInputTouchRef.current ? 130 : 65;
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        if (!isPointerSelectingRef.current) {
          evaluateSelection();
        }
      }, delay);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      lastInputTouchRef.current = isTouch;
      if (isTouch) {
        // Do not prematurely wipe selection state while user adjusts iOS/iPadOS selection handles;
        // selectionchange / touchend will smoothly update or clear when selection collapses.
        return;
      }
      isPointerSelectingRef.current = true;
      dismiss();
    };

    const onPointerFinish = (e: Event) => {
      const wasSelecting = isPointerSelectingRef.current;
      isPointerSelectingRef.current = false;
      if (e.target && barRef.current?.contains(e.target as Node)) return;
      if (wasSelecting || e.type === 'mouseup') {
        window.requestAnimationFrame(evaluateSelection);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      lastInputTouchRef.current = true;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      lastInputTouchRef.current = true;
      isPointerSelectingRef.current = false;
      if (touchEvalTimerRef.current !== null) {
        window.clearTimeout(touchEvalTimerRef.current);
      }
      // Give iOS/Android selection handles a brief frame to settle before measuring rect
      touchEvalTimerRef.current = window.setTimeout(() => {
        touchEvalTimerRef.current = null;
        evaluateSelection();
      }, 120);
    };

    const onPointerCancelOrBlur = () => {
      isPointerSelectingRef.current = false;
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return;
      if (e.shiftKey || e.key.startsWith('Arrow')) {
        scheduleEvaluate();
      }
    };

    const onScrollOrResize = () => {
      if (lastInputTouchRef.current || detectCoarsePointer()) {
        // On touch devices, small rubber-band scrolls happen during selection; re-evaluate instead of vanishing
        scheduleEvaluate();
        return;
      }
      dismiss();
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
    window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      if (touchEvalTimerRef.current !== null) {
        window.clearTimeout(touchEvalTimerRef.current);
      }
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerFinish);
      document.removeEventListener('mouseup', onPointerFinish);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('pointercancel', onPointerCancelOrBlur);
      window.removeEventListener('blur', onPointerCancelOrBlur);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('selectionchange', scheduleEvaluate);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [evaluateSelection, dismiss]);

  // Capture-phase Esc closes ONLY SelectionAskBar without closing ContextDrawer underneath
  useEffect(() => {
    if (!selectionState) return;
    const onEscapeCapture = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    };
    window.addEventListener('keydown', onEscapeCapture, true);
    return () => window.removeEventListener('keydown', onEscapeCapture, true);
  }, [selectionState, dismiss]);

  if (!selectionState) return null;

  const triggerAction = (
    promptPreset?: string,
    autoSubmit = false,
    promptModeId?: string,
  ) => {
    const seed: AiContextSeed = {
      selectedText: selectionState.text,
      conceptId: selectionState.conceptId,
      examId: selectionState.examId,
      questionId: selectionState.questionId,
      sourceLabel: selectionState.sourceLabel || (isEn ? 'Selected excerpt' : '划词提问'),
      promptPreset,
      promptModeId,
      autoSubmit,
    };
    window.getSelection()?.removeAllRanges();
    dismiss();
    openAiTutor(seed);
  };

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={isEn ? 'Quick AI Tutor actions for selected text' : '划词快捷向 AI 助教提问'}
      data-testid="selection-ask-bar"
      data-placement={selectionState.placement}
      data-coarse-pointer={selectionState.isCoarse ? 'true' : 'false'}
      style={{ left: selectionState.left, top: selectionState.top }}
      onMouseDown={(e) => {
        // Prevent losing selection before click handler fires on desktop
        e.preventDefault();
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      className="no-print fixed z-50 inline-flex max-w-[calc(100vw-20px)] flex-wrap items-center gap-1 rounded-xl border border-border-strong bg-surface/96 p-1 text-xs shadow-xl backdrop-blur-md touch-manipulation dark:bg-surface/98 dark:shadow-[0_10px_26px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
    >
      <button
        type="button"
        data-testid="selection-ask-ai"
        onClick={() => triggerAction(undefined, false, undefined)}
        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 font-medium text-primary-foreground hover:opacity-92 transition-opacity cursor-pointer whitespace-nowrap"
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        {t('study.askAi')}
      </button>

      <button
        type="button"
        data-testid="selection-ask-explain"
        onClick={() =>
          triggerAction(
            isEn
              ? 'Using the course notes, explain the selected excerpt clearly and intuitively while preserving key terminology.'
              : '请结合课程笔记，用通俗直观的语言解释我划选的这段内容，并保留核心英文术语。',
            true,
            'feynman_intuition',
          )
        }
        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-foreground hover:bg-surface-subtle dark:hover:bg-surface hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
      >
        <BookOpen className="h-3 w-3 shrink-0" strokeWidth={1.75} />
        {t('ai.quickExplain')}
      </button>

      <button
        type="button"
        data-testid="selection-ask-compare"
        onClick={() =>
          triggerAction(
            isEn
              ? 'For the selected excerpt, summarize the most easily confused concept comparisons, applicable conditions, and common exam pitfalls.'
              : '请针对我划选的内容，总结最容易混淆的概念对比、适用前提与考试易错点。',
            true,
            'exam_trap',
          )
        }
        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-foreground hover:bg-surface-subtle dark:hover:bg-surface hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
      >
        <Scale className="h-3 w-3 shrink-0" strokeWidth={1.75} />
        {isEn ? 'Compare & Pitfalls' : '易错对比'}
      </button>

      <button
        type="button"
        data-testid="selection-ask-quiz"
        onClick={() =>
          triggerAction(
            isEn
              ? 'Create 1 discriminating self-quiz question based on the selected concept (present the stem and options/hints first, with a concise explanation at the end).'
              : '请基于我划选的这段知识点出 1 道有区分度的自测题（先给出题干与选项/提示，再在文末附上简明解析）。',
            true,
            'cram_quiz',
          )
        }
        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-foreground hover:bg-surface-subtle dark:hover:bg-surface hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
      >
        <HelpCircle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
        {t('ai.quickQuiz')}
      </button>
    </div>
  );
}
