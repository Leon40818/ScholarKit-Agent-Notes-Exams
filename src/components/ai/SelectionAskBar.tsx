import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  Code2,
  FileText,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  ListChecks,
  Scale,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  renderSelectionActionPrompt,
  type SelectionActionIconId,
  type SelectionActionRecord,
} from '@/engine/selection-actions';
import {
  revealConceptAnnotation,
  useDrawerLayout,
  useStudy,
  type AiContextSeed,
} from '@/engine/study-context';
import {
  HIGHLIGHT_COLOR_STYLES,
  addTextHighlight,
  type TextHighlightColor,
} from '@/lib/text-highlights';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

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

const BAR_ESTIMATED_WIDTH = 520;
const BAR_ESTIMATED_HEIGHT = 46;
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

export function SelectionAskBar() {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const {
    activeCourse,
    route,
    drawerOpen,
    openAiTutor,
    addConceptAnnotation,
    addCustomFsrsCard,
    selectionActions,
    openPromptManager,
    showToast,
  } = useStudy();
  const {
    effectiveDrawerWidth,
    shouldPushMainForDrawer,
    viewportTier,
  } = useDrawerLayout();
  const [selectionState, setSelectionState] = useState<FloatingSelectionState | null>(null);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [quickNoteDraft, setQuickNoteDraft] = useState('');
  const [savingOfflineAction, setSavingOfflineAction] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  const enabledCustomActions = useMemo(
    () => selectionActions.filter((a) => a.enabled).sort((a, b) => a.order - b.order),
    [selectionActions],
  );
  const primaryInlineActions = enabledCustomActions.slice(0, 4);
  const overflowActions = enabledCustomActions.slice(4);
  const quickNoteInputRef = useRef<HTMLInputElement>(null);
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
    setQuickNoteOpen(false);
    setQuickNoteDraft('');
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

  const escapeHtmlInline = (raw: string): string =>
    raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const resolveFallbackConceptId = (): string | undefined => {
    if (selectionState.conceptId && activeCourse.concepts[selectionState.conceptId]) {
      return selectionState.conceptId;
    }
    if (route.view === 'module') {
      const mod = activeCourse.modules.find((m) => m.meta.id === route.moduleId);
      const firstCid = mod?.conceptIds[0];
      if (firstCid && activeCourse.concepts[firstCid]) return firstCid;
    }
    return Object.keys(activeCourse.concepts)[0];
  };

  const handleOfflineHighlight = (color: TextHighlightColor) => {
    const saved = addTextHighlight({
      courseId: activeCourse.meta.id,
      moduleId: route.view === 'module' ? route.moduleId : undefined,
      conceptId: selectionState.conceptId,
      text: selectionState.text,
      color,
    });
    window.getSelection()?.removeAllRanges();
    dismiss();
    if (saved) {
      showToast(
        isEn
          ? `Added ${HIGHLIGHT_COLOR_STYLES[color].labelEn.toLowerCase()} (Alt+Click mark to remove)`
          : `已添加${HIGHLIGHT_COLOR_STYLES[color].labelZh}（双击或 Alt+点击可清除）`,
      );
    }
  };

  const handleSaveOfflineQuickNote = async () => {
    const noteBody = quickNoteDraft.trim();
    const targetCid = resolveFallbackConceptId();
    if (!noteBody || !targetCid) {
      showToast(isEn ? 'Enter a short note first' : '请先输入批注内容');
      return;
    }
    setSavingOfflineAction(true);
    try {
      const created = await addConceptAnnotation(targetCid, {
        quote: selectionState.text.slice(0, 400),
        answerExcerpt: noteBody,
      });
      window.getSelection()?.removeAllRanges();
      dismiss();
      revealConceptAnnotation(targetCid, created.id);
      const targetRec = activeCourse.concepts[targetCid];
      const title = targetRec
        ? pickText({ en: targetRec.concept.titleEn, zh: targetRec.concept.titleZh }, targetRec.concept.titleZh)
        : targetCid;
      showToast(
        isEn ? `Saved quick note to "${title}"` : `已免 AI 速记批注至「${title}」`,
      );
    } finally {
      setSavingOfflineAction(false);
    }
  };

  const handleCreatePersonalClozeCard = async () => {
    const excerpt = selectionState.text.trim();
    if (!excerpt) return;
    setSavingOfflineAction(true);
    try {
      const targetCid = resolveFallbackConceptId();
      const targetRec = targetCid ? activeCourse.concepts[targetCid] : undefined;
      const label =
        selectionState.sourceLabel ||
        (targetRec
          ? pickText({ en: targetRec.concept.titleEn, zh: targetRec.concept.titleZh }, targetRec.concept.titleZh)
          : pickText(activeCourse.meta.title));
      const safeLabel = escapeHtmlInline(label);
      const safeExcerpt = escapeHtmlInline(excerpt);
      await addCustomFsrsCard({
        conceptId: targetCid,
        moduleId: route.view === 'module' ? route.moduleId : targetRec?.concept.moduleId,
        title: `${isEn ? 'Personal Cloze' : '个人挖空'} · ${label}`.slice(0, 96),
        frontHtml: `<p class="text-xs text-muted-foreground mb-1">${safeLabel}</p><p>${
          isEn ? 'Recall the exact definition / mechanism of:' : '请回忆以下划选内容的核心定义/机制：'
        }</p><p class="mt-1.5 rounded border border-dashed border-border-strong bg-surface-subtle/60 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">[ …… ${
          excerpt.length > 18 ? `${escapeHtmlInline(excerpt.slice(0, 12))} …` : 'Cloze'
        } …… ]</p>`,
        backHtml: `<p class="font-medium text-foreground">${safeExcerpt}</p>`,
      });
      window.getSelection()?.removeAllRanges();
      dismiss();
      showToast(
        isEn
          ? `Added personal cloze card to FSRS deck ("${label}")`
          : `已加入 FSRS 个人挖空闪卡（「${label}」）`,
      );
    } finally {
      setSavingOfflineAction(false);
    }
  };

  /**
   * HARD INVARIANT (User Decision):
   * Built-in AI actions in SelectionAskBar default to pre-fill (`autoSubmit: false`) so users
   * inspect or edit before sending; only user-customized actions explicitly configured with
   * `behavior: 'auto_send'` may submit directly.
   */
  const triggerAiPrefillAction = (
    promptPreset?: string,
    promptModeId?: string,
    extra?: { enableSearch?: boolean; enableDraw?: boolean; autoSubmit?: boolean },
  ) => {
    const seed: AiContextSeed = {
      selectedText: selectionState.text,
      conceptId: selectionState.conceptId,
      examId: selectionState.examId,
      questionId: selectionState.questionId,
      sourceLabel: selectionState.sourceLabel || (isEn ? 'Selected excerpt' : '划词提问'),
      promptPreset,
      promptModeId,
      ...(extra?.enableSearch ? { enableSearch: true } : {}),
      ...(extra?.enableDraw ? { enableDraw: true } : {}),
      autoSubmit: extra?.autoSubmit === true ? true : false,
    };
    window.getSelection()?.removeAllRanges();
    setMoreActionsOpen(false);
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
      autoSubmit: action.behavior === 'auto_send',
    });
  };

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={
        isEn
          ? 'Offline annotation and AI pre-fill actions for selected text'
          : '划词离线标注与 AI 预填工具栏'
      }
      data-testid="selection-ask-bar"
      data-placement={selectionState.placement}
      data-coarse-pointer={selectionState.isCoarse ? 'true' : 'false'}
      style={{ left: selectionState.left, top: selectionState.top }}
      onMouseDown={(e) => {
        // Keep selection intact when clicking toolbar buttons; allow typing inside quick-note input
        if ((e.target as HTMLElement)?.tagName !== 'INPUT') {
          e.preventDefault();
        }
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      className="no-print fixed z-50 flex max-w-[calc(100vw-20px)] flex-col gap-1.5 rounded-xl border border-border-strong bg-surface/96 p-1 text-xs shadow-xl backdrop-blur-md touch-manipulation dark:bg-surface/98 dark:shadow-[0_10px_26px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
    >
      <div className="inline-flex flex-wrap items-center gap-1">
        {/* Left Group: Pure Offline Annotation Tools (Highlighter / Quick Note / Personal Cloze) */}
        <div
          data-testid="selection-offline-group"
          className="inline-flex items-center gap-0.5 rounded-lg bg-surface-subtle/70 px-1 py-0.5"
        >
          {(['yellow', 'red', 'green'] as const).map((color) => (
            <button
              key={color}
              type="button"
              data-testid={`selection-highlight-${color}`}
              onClick={() => handleOfflineHighlight(color)}
              title={
                isEn
                  ? HIGHLIGHT_COLOR_STYLES[color].labelEn
                  : HIGHLIGHT_COLOR_STYLES[color].labelZh
              }
              aria-label={
                isEn
                  ? HIGHLIGHT_COLOR_STYLES[color].labelEn
                  : HIGHLIGHT_COLOR_STYLES[color].labelZh
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-surface transition-colors cursor-pointer"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20',
                  HIGHLIGHT_COLOR_STYLES[color].dotClass,
                )}
              />
            </button>
          ))}

          <button
            type="button"
            data-testid="selection-offline-note"
            aria-expanded={quickNoteOpen}
            onClick={() => {
              setQuickNoteOpen((prev) => {
                const next = !prev;
                if (next) {
                  window.requestAnimationFrame(() => quickNoteInputRef.current?.focus());
                }
                return next;
              });
            }}
            title={isEn ? 'Save offline quick note (no AI required)' : '免 AI 速记批注'}
            className={cn(
              'inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap',
              quickNoteOpen
                ? 'bg-surface text-foreground shadow-xs'
                : 'text-foreground hover:bg-surface',
            )}
          >
            <StickyNote className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{isEn ? 'Note' : '速记'}</span>
          </button>

          <button
            type="button"
            data-testid="selection-offline-cloze"
            disabled={savingOfflineAction}
            onClick={() => void handleCreatePersonalClozeCard()}
            title={
              isEn
                ? 'Add selected excerpt as a personal FSRS cloze flashcard'
                : '将划选内容加入个人 FSRS 挖空闪卡'
            }
            className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 py-1 font-medium text-foreground hover:bg-surface transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{isEn ? '+ Cloze' : '+ 挖空卡'}</span>
          </button>
        </div>

        <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border-strong/70" />

        {/* Right Group: Customizable AI Actions (defaults strictly prefill; >5 collapse into More + gear entry) */}
        <div
          data-testid="selection-ai-prefill-group"
          className="relative inline-flex flex-wrap items-center gap-0.5"
        >
          <button
            type="button"
            data-testid="selection-ask-ai"
            onClick={() => triggerAiPrefillAction(undefined, undefined)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-92 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            {t('study.askAi')}
          </button>

          {primaryInlineActions.map((action) => {
            const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
            const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
            const testId =
              action.id === 'default_explain'
                ? 'selection-ask-explain'
                : action.id === 'default_compare'
                  ? 'selection-ask-compare'
                  : action.id === 'default_quiz'
                    ? 'selection-ask-quiz'
                    : `selection-ask-custom-${action.id}`;
            return (
              <button
                key={action.id}
                type="button"
                data-testid={testId}
                onClick={() => triggerCustomSelectionAction(action)}
                title={
                  action.behavior === 'auto_send'
                    ? isEn
                      ? `${displayLabel} (Auto-send)`
                      : `${displayLabel}（自动发送）`
                    : displayLabel
                }
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 font-medium text-foreground hover:bg-surface-subtle dark:hover:bg-surface hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
              >
                <IconComp className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                <span>{displayLabel}</span>
                {action.behavior === 'auto_send' && (action.enableSearch || action.enableDraw) && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded bg-primary-soft/60 px-1 py-0.2 font-mono text-[9px] text-primary"
                    title={isEn ? 'Auto-sends with web/image tool' : '含联网/生图且自动发送'}
                  >
                    {action.enableSearch && <Globe className="h-2.5 w-2.5" strokeWidth={1.75} />}
                    {action.enableDraw && <ImageIcon className="h-2.5 w-2.5" strokeWidth={1.75} />}
                  </span>
                )}
              </button>
            );
          })}

          {overflowActions.length > 0 && (
            <div className="relative inline-flex">
              <button
                type="button"
                data-testid="selection-more-actions-btn"
                aria-expanded={moreActionsOpen}
                onClick={() => setMoreActionsOpen((v) => !v)}
                className="inline-flex min-h-[32px] items-center gap-0.5 rounded-lg px-2 py-1 font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer whitespace-nowrap"
              >
                <span>
                  {isEn ? `More (${overflowActions.length})` : `更多 (${overflowActions.length})`}
                </span>
                <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
              </button>
              {moreActionsOpen && (
                <div
                  data-testid="selection-more-actions-menu"
                  className="absolute right-0 top-full z-50 mt-1 min-w-[168px] rounded-lg border border-border-strong bg-surface p-1 shadow-xl space-y-0.5"
                >
                  {overflowActions.map((action) => {
                    const IconComp = SELECTION_ACTION_ICON_MAP[action.icon] ?? Sparkles;
                    const displayLabel = isEn && action.labelEn ? action.labelEn : action.label;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => triggerCustomSelectionAction(action)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <IconComp className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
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
                </div>
              )}
            </div>
          )}

          {/* Direct Gear Entry -> Root-Hosted 3-Tab Workbench (Tab 3), works even when AI drawer is closed (P0-10) */}
          <button
            type="button"
            data-testid="selection-customize-btn"
            onClick={() => {
              setMoreActionsOpen(false);
              dismiss();
              openPromptManager('selection');
            }}
            title={isEn ? 'Customize selection toolbar buttons' : '自定义划词工具栏按钮'}
            aria-label={isEn ? 'Customize selection toolbar' : '自定义划词工具栏'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Inline Offline Quick Note Input Popover (No AI Needed) */}
      {quickNoteOpen && (
        <form
          data-testid="selection-offline-note-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveOfflineQuickNote();
          }}
          className="flex items-center gap-1.5 border-t border-border/80 pt-1.5 px-0.5"
        >
          <input
            ref={quickNoteInputRef}
            type="text"
            data-testid="selection-offline-note-input"
            value={quickNoteDraft}
            onChange={(e) => setQuickNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setQuickNoteOpen(false);
              }
            }}
            placeholder={
              isEn
                ? 'Type an offline study note for this excerpt (Enter to save)...'
                : '输入免 AI 速记批注（Enter 直接存入知识点批注）…'
            }
            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface-subtle/60 px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickNoteDraft.trim() || savingOfflineAction}
            data-testid="selection-offline-note-save"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Check className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Save' : '保存'}
          </button>
          <button
            type="button"
            onClick={() => setQuickNoteOpen(false)}
            aria-label={isEn ? 'Cancel note' : '取消速记'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </form>
      )}
    </div>
  );
}
