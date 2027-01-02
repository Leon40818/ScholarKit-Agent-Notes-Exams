import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bold,
  BookOpen,
  Brackets,
  ChevronDown,
  ChevronUp,
  Eraser,
  Eye,
  EyeOff,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  Palette,
  Redo2,
  RotateCcw,
  Sparkles,
  Strikethrough,
  Subscript,
  Superscript,
  Table as TableIcon,
  Type,
  Underline,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { StoredFsrsCard } from '@/engine/db';
import {
  STUDY_COLORS,
  useColorLegends,
  useInlineClozes,
  useStudy,
  type ClozeStudioSeed,
  type DesiredInlineClozeDescriptor,
  type StudyColor,
} from '@/engine/study-context';
import { getStudyColorShortLabel } from '@/lib/annotation-colors';
import {
  applyDefaultClozeToggleToMarkdown,
  applyHighlightAtSelection,
  applyHighlightColorSelectionToClozeMarkdown,
  applyTextColorAtSelection,
  autoFixFlashcardMarkdownSyntax,
  buildGfmTableTemplate,
  buildInitialClozeMarkdownFromSeed,
  checkFlashcardMarkdownSyntax,
  clearTextColorAtSelection,
  compileFlashcardPairHtml,
  extractFallbackMarkdownFromHtml,
  toggleInlineWrapAtSelection,
  toggleLinePrefixAtSelection,
  unwrapClozeAtSelection,
  wrapSelectionAsCloze,
  type EditorSelectionTransformResult,
} from '@/lib/flashcard-markdown';
import { useI18n } from '@/lib/i18n';
import { isPersonalFlashcard } from '@/lib/flashcard-preview';
import {
  extractCanonicalSystemCardBaseline,
  resolveSystemCardEditableSources,
} from '@/lib/minimal-text-patch';
import { usePopoverEscapeStack } from '@/lib/popover-stack';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { FilterCheckbox, LinearSwitch } from '@/components/ui/filter-checkbox';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import { getClozeStudioTabGuides } from '@/lib/tab-info-guides';
import { cn } from '@/lib/utils';
import { FlashcardCardFace } from './FlashcardCardFace';

export interface ClozeStudioModalProps {
  /** Optional controlled open override (defaults to `useInlineClozes().isClozeStudioOpen`). */
  open?: boolean;
  /** Optional controlled seed override (defaults to `useInlineClozes().clozeStudioSeed`). */
  seed?: ClozeStudioSeed | null;
  /** Optional controlled close callback (defaults to `useInlineClozes().closeClozeStudio`). */
  onClose?: () => void;
}

type EditorTabId = 'front' | 'back';
type PreviewModeId = 'masked' | 'revealed' | 'both';
type OpenToolbarMenu = 'none' | 'cloze_hint' | 'highlight' | 'text_color' | 'heading' | 'table';

const LONG_MARKDOWN_DEBOUNCE_THRESHOLD = 600;
const LONG_MARKDOWN_DEBOUNCE_MS = 120;

const COLOR_DOT_STYLES: Readonly<Record<StudyColor, React.CSSProperties>> = {
  red: {
    backgroundColor: 'var(--hl-red)',
    borderColor: 'var(--sk-ann-red)',
  },
  yellow: {
    backgroundColor: 'var(--hl-yellow)',
    borderColor: 'var(--sk-ann-yellow)',
  },
  green: {
    backgroundColor: 'var(--hl-green)',
    borderColor: 'var(--sk-ann-green)',
  },
  blue: {
    backgroundColor: 'var(--hl-blue)',
    borderColor: 'var(--sk-ann-blue)',
  },
  purple: {
    backgroundColor: 'var(--hl-purple)',
    borderColor: 'var(--sk-ann-purple)',
  },
};

const TEXT_COLOR_SWATCH_STYLES: Readonly<Record<StudyColor, React.CSSProperties>> = {
  red: { color: 'var(--sk-fg-red)' },
  yellow: { color: 'var(--sk-fg-yellow)' },
  green: { color: 'var(--sk-fg-green)' },
  blue: { color: 'var(--sk-fg-blue)' },
  purple: { color: 'var(--sk-fg-purple)' },
};

function inferCardLanguage(
  seed: ClozeStudioSeed | null,
  fallbackLangMode: string,
  sampleText: string,
): 'en' | 'zh' {
  if (seed?.lang === 'en' || seed?.lang === 'zh') return seed.lang;
  if (fallbackLangMode === 'en') return 'en';
  if (fallbackLangMode === 'zh') return 'zh';
  return /[\u4e00-\u9fff]/.test(sampleText) ? 'zh' : 'en';
}

export function ClozeStudioModal(props: ClozeStudioModalProps) {
  const {
    activeCourse,
    route,
    navigate,
    languageMode,
    fsrsCards,
    getConceptAnnotations,
    getConceptUserMnemonic,
    addCustomFsrsCard,
    updateCustomFsrsCard,
    getSystemCardSeedBaseline,
    saveSystemCardPatch,
    revertSystemCardToOriginal,
    showToast,
  } = useStudy();
  const {
    clozeStudioSeed: ctxSeed,
    isClozeStudioOpen: ctxOpen,
    closeClozeStudio: ctxClose,
    getCardLinkedInlineClozes,
    syncCardLinkedInlineClozes,
    isSystemClozeSuppressed,
  } = useInlineClozes();
  const { formatColorTooltip, openColorLegendEditor } = useColorLegends();
  const { t, locale } = useI18n();
  const isEn = locale === 'en';

  const open = props.open ?? ctxOpen;
  const seed = props.seed !== undefined ? props.seed : ctxSeed;
  const handleClose = useCallback(() => {
    if (props.onClose) props.onClose();
    else ctxClose();
  }, [ctxClose, props]);

  // Form state
  const [cardTitle, setCardTitle] = useState('');
  const [frontMarkdown, setFrontMarkdown] = useState('');
  const [backMarkdown, setBackMarkdown] = useState('');
  const [autoDeriveBack, setAutoDeriveBack] = useState(true);
  const [activeEditorTab, setActiveEditorTab] = useState<EditorTabId>('front');
  const [previewMode, setPreviewMode] = useState<PreviewModeId>('masked');
  const [mobilePreviewCollapsed, setMobilePreviewCollapsed] = useState(false);

  // Highlight & default-cloze linkage state
  const [selectedHighlightColors, setSelectedHighlightColors] = useState<StudyColor[]>([]);
  const [includeDefaultClozes, setIncludeDefaultClozes] = useState(true);
  const [preservedEditNoticeCount, setPreservedEditNoticeCount] = useState(0);
  const [isLongNoHighlightTipVisible, setIsLongNoHighlightTipVisible] = useState(false);
  const [syncToConceptBody, setSyncToConceptBody] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Per-tab Undo / Redo history stacks (preserving selection offsets across toolbar + typing edits)
  type HistorySnapshot = { value: string; selStart: number; selEnd: number };
  type TabHistory = { past: HistorySnapshot[]; future: HistorySnapshot[]; lastTypeAt: number };
  const historyRef = useRef<Record<EditorTabId, TabHistory>>({
    front: { past: [], future: [], lastTypeAt: 0 },
    back: { past: [], future: [], lastTypeAt: 0 },
  });
  const [historyVersion, setHistoryVersion] = useState(0);
  const resetEditorHistory = useCallback(() => {
    historyRef.current = {
      front: { past: [], future: [], lastTypeAt: 0 },
      back: { past: [], future: [], lastTypeAt: 0 },
    };
    setHistoryVersion((v) => v + 1);
  }, []);

  // Toolbar micro-popover state
  const [toolbarMenu, setToolbarMenu] = useState<OpenToolbarMenu>('none');
  const [clozeHintDraft, setClozeHintDraft] = useState('');
  const [tableHoverGrid, setTableHoverGrid] = useState<{ rows: number; cols: number }>({
    rows: 2,
    cols: 3,
  });
  const [previewRevealSignal, setPreviewRevealSignal] = useState(0);
  const [previewHideSignal, setPreviewHideSignal] = useState(0);

  // Post-save floating quick-jump banner (`立即去闪卡查看`)
  const [savedJumpBanner, setSavedJumpBanner] = useState<{
    conceptId?: string;
  } | null>(null);
  const savedBannerTimerRef = useRef<number | null>(null);

  const frontTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const toolbarContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingSelectionRef = useRef<{
    tab: EditorTabId;
    start: number;
    end: number;
  } | null>(null);

  // Register toolbar micro-popover on the global LIFO Escape stack so Esc closes popover before Dialog
  usePopoverEscapeStack(
    open && toolbarMenu !== 'none',
    'cloze-studio-toolbar-menu',
    () => setToolbarMenu('none'),
    { getAnchorEl: () => toolbarContainerRef.current },
  );

  // Dismiss toolbar micro-popover on outside pointer down
  useEffect(() => {
    if (!open || toolbarMenu === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && toolbarContainerRef.current?.contains(target)) return;
      setToolbarMenu('none');
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, toolbarMenu]);

  useEffect(() => {
    return () => {
      if (savedBannerTimerRef.current !== null) {
        window.clearTimeout(savedBannerTimerRef.current);
      }
    };
  }, []);

  const editingCard = useMemo<StoredFsrsCard | null>(() => {
    if (!seed || seed.mode !== 'edit' || !seed.editingCardId) return null;
    return fsrsCards.find((c) => c.id === seed.editingCardId) ?? null;
  }, [fsrsCards, seed]);

  const isEditingSystemCard = Boolean(editingCard && !isPersonalFlashcard(editingCard));
  const systemCardBaseline = useMemo(
    () => (editingCard && isEditingSystemCard ? getSystemCardSeedBaseline(editingCard.id) : null),
    [editingCard, getSystemCardSeedBaseline, isEditingSystemCard],
  );
  const systemEditableBaseline = useMemo(
    () =>
      editingCard && isEditingSystemCard
        ? extractCanonicalSystemCardBaseline(systemCardBaseline ?? editingCard)
        : null,
    [editingCard, isEditingSystemCard, systemCardBaseline],
  );
  const systemInitialSources = useMemo(
    () =>
      editingCard && isEditingSystemCard
        ? resolveSystemCardEditableSources(
            systemCardBaseline ?? editingCard,
            editingCard.contentPatch,
          )
        : null,
    [editingCard, isEditingSystemCard, systemCardBaseline],
  );

  const modalTitle = useMemo(() => {
    if (seed?.mode === 'edit' && editingCard) {
      if (isEditingSystemCard) {
        if (editingCard.cardType === 'concept') {
          return isEn ? 'Edit System Concept Card' : '编辑系统概念闪卡';
        }
        if (editingCard.cardType === 'question') {
          return isEn ? 'Edit System Question Card' : '编辑系统题型闪卡';
        }
        return isEn ? 'Edit System Cloze Card' : '编辑系统挖空闪卡';
      }
      return isEn ? 'Edit Personal Cloze Card' : '编辑个人挖空闪卡';
    }
    return isEn ? 'Create Personal Cloze Card' : '新建个人挖空闪卡';
  }, [editingCard, isEditingSystemCard, isEn, seed?.mode]);
  const clozeStudioTabGuides = useMemo(() => getClozeStudioTabGuides(locale), [locale]);

  const resolvedConceptId = seed?.conceptId || editingCard?.conceptId || undefined;
  const linkedConceptRecord = resolvedConceptId
    ? activeCourse.concepts[resolvedConceptId] ?? null
    : null;
  const linkedConcept = linkedConceptRecord?.concept ?? null;
  const resolvedModuleId =
    seed?.moduleId || editingCard?.moduleId || linkedConcept?.moduleId || undefined;
  const resolvedCourseId = seed?.courseId || editingCard?.courseId || activeCourse.meta.id;

  const sourceBadgeLabel = useMemo(() => {
    if (seed?.sourceLabel) return seed.sourceLabel;
    if (linkedConcept) {
      return isEn
        ? linkedConcept.titleEn || linkedConcept.titleZh
        : linkedConcept.titleZh || linkedConcept.titleEn;
    }
    if (resolvedModuleId) {
      const mod = activeCourse.modules.find((m) => m.meta.id === resolvedModuleId);
      if (mod) return isEn ? mod.meta.title.en : mod.meta.title.zh;
    }
    return isEn ? activeCourse.meta.title.en : activeCourse.meta.title.zh;
  }, [activeCourse, isEn, linkedConcept, resolvedModuleId, seed?.sourceLabel]);

  // Hydrate studio state whenever modal opens with a fresh seed
  useEffect(() => {
    if (!open || !seed) return;

    setToolbarMenu('none');
    setClozeHintDraft('');
    setPreservedEditNoticeCount(0);
    setActiveEditorTab('front');
    setPreviewMode('masked');
    setMobilePreviewCollapsed(false);
    setPreviewRevealSignal(0);
    setPreviewHideSignal(0);

    if (seed.mode === 'edit' && editingCard) {
      if (isEditingSystemCard) {
        const sources = resolveSystemCardEditableSources(
          systemCardBaseline ?? editingCard,
          editingCard.contentPatch,
        );
        const initAutoDerive = editingCard.contentPatch?.autoDeriveBackFromFront ?? false;
        setCardTitle(sources.title);
        setFrontMarkdown(sources.frontSource);
        setBackMarkdown(sources.backSource);
        setAutoDeriveBack(initAutoDerive);
        setDebouncedDraft({
          front: sources.frontSource,
          back: sources.backSource,
          autoDerive: initAutoDerive,
        });
        setSelectedHighlightColors([]);
        setIncludeDefaultClozes(false);
        setIsLongNoHighlightTipVisible(false);
        resetEditorHistory();
        setSyncToConceptBody(false);
        return;
      }
      setCardTitle(editingCard.title);
      const initialFront =
        editingCard.frontMarkdown !== undefined
          ? editingCard.frontMarkdown
          : extractFallbackMarkdownFromHtml(editingCard.frontHtml);
      const initialBack = editingCard.backMarkdown ?? '';
      const initialAutoDerive = editingCard.autoDeriveBackFromFront ?? true;
      setFrontMarkdown(initialFront);
      setBackMarkdown(initialBack);
      setAutoDeriveBack(initialAutoDerive);
      setDebouncedDraft({
        front: initialFront,
        back: initialBack,
        autoDerive: initialAutoDerive,
      });
      setSelectedHighlightColors([]);
      setIncludeDefaultClozes(false);
      setIsLongNoHighlightTipVisible(false);
      resetEditorHistory();

      const linkedRows = getCardLinkedInlineClozes(editingCard.id);
      setSyncToConceptBody(
        Boolean(resolvedConceptId) && (linkedRows.length > 0 || editingCard.sourceOrigin === 'custom_cloze'),
      );
      return;
    }

    // Create mode
    const built = buildInitialClozeMarkdownFromSeed(seed);
    const defaultConceptTitle = linkedConcept
      ? isEn
        ? `${linkedConcept.titleEn} · Cloze`
        : `${linkedConcept.titleZh || linkedConcept.titleEn} · 挖空回忆`
      : seed.sourceLabel
        ? `${seed.sourceLabel} · ${isEn ? 'Cloze' : '挖空回忆'}`
        : isEn
          ? 'Personal Cloze Card'
          : '个人挖空闪卡';

    setCardTitle(defaultConceptTitle.slice(0, 120));
    setFrontMarkdown(built.frontMarkdown);
    setBackMarkdown('');
    setAutoDeriveBack(true);
    setDebouncedDraft({
      front: built.frontMarkdown,
      back: '',
      autoDerive: true,
    });
    setSelectedHighlightColors(built.selectedHighlightColors);
    setIncludeDefaultClozes(built.includedSystemClozeIds.length > 0);
    setIsLongNoHighlightTipVisible(built.isLongNoHighlightSelection);
    setSyncToConceptBody(Boolean(resolvedConceptId));
    resetEditorHistory();
  }, [
    editingCard,
    getCardLinkedInlineClozes,
    isEditingSystemCard,
    isEn,
    linkedConcept,
    open,
    resetEditorHistory,
    resolvedConceptId,
    seed,
    systemCardBaseline,
  ]);

  // Restore textarea cursor/selection synchronously after programmatic toolbar edits
  useEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    const el = pending.tab === 'front' ? frontTextareaRef.current : backTextareaRef.current;
    if (!el) return;
    window.requestAnimationFrame(() => {
      el.focus();
      try {
        el.setSelectionRange(pending.start, pending.end);
      } catch {
        // ignore detached input
      }
    });
  }, [frontMarkdown, backMarkdown, activeEditorTab]);

  // ───────────────────────────────────────────────────────────────────────────
  // 60fps Deferred + Long-Doc Debounced Preview Pipeline (`specs/04` §4.3 · R1-P1-4)
  // ───────────────────────────────────────────────────────────────────────────

  const [debouncedDraft, setDebouncedDraft] = useState<{
    front: string;
    back: string;
    autoDerive: boolean;
  }>({
    front: '',
    back: '',
    autoDerive: true,
  });

  useEffect(() => {
    const totalChars = frontMarkdown.length + backMarkdown.length;
    if (totalChars <= LONG_MARKDOWN_DEBOUNCE_THRESHOLD) {
      setDebouncedDraft({
        front: frontMarkdown,
        back: backMarkdown,
        autoDerive: autoDeriveBack,
      });
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedDraft({
        front: frontMarkdown,
        back: backMarkdown,
        autoDerive: autoDeriveBack,
      });
    }, LONG_MARKDOWN_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [autoDeriveBack, backMarkdown, frontMarkdown]);

  const deferredDraft = useDeferredValue(debouncedDraft);

  const previewCompiled = useMemo(
    () =>
      compileFlashcardPairHtml({
        frontMarkdown: deferredDraft.front,
        backMarkdown: deferredDraft.back,
        autoDeriveBackFromFront: deferredDraft.autoDerive,
        idPrefix: 'studio',
      }),
    [deferredDraft.autoDerive, deferredDraft.back, deferredDraft.front],
  );

  // Live syntax health guard on active editor buffer
  const activeMarkdown = activeEditorTab === 'front' ? frontMarkdown : backMarkdown;
  const syntaxHealth = useMemo(
    () => checkFlashcardMarkdownSyntax(activeMarkdown),
    [activeMarkdown],
  );

  const pushEditorSnapshot = useCallback(
    (tab: EditorTabId, prevValue: string, selStart: number, selEnd: number, coalesceTyping = false) => {
      const bucket = historyRef.current[tab];
      const now = Date.now();
      if (coalesceTyping && bucket.past.length > 0 && now - bucket.lastTypeAt < 400) {
        bucket.lastTypeAt = now;
        bucket.future = [];
        return;
      }
      bucket.past.push({ value: prevValue, selStart, selEnd });
      if (bucket.past.length > 100) bucket.past.shift();
      bucket.future = [];
      bucket.lastTypeAt = coalesceTyping ? now : 0;
      setHistoryVersion((v) => v + 1);
    },
    [],
  );

  const handleUndo = useCallback(() => {
    const tab = activeEditorTab;
    const bucket = historyRef.current[tab];
    if (bucket.past.length === 0) return;
    const el = tab === 'front' ? frontTextareaRef.current : backTextareaRef.current;
    const currentVal = tab === 'front' ? frontMarkdown : backMarkdown;
    const curStart = el?.selectionStart ?? currentVal.length;
    const curEnd = el?.selectionEnd ?? currentVal.length;
    const prev = bucket.past.pop()!;
    bucket.future.push({ value: currentVal, selStart: curStart, selEnd: curEnd });
    bucket.lastTypeAt = 0;
    if (tab === 'front') setFrontMarkdown(prev.value);
    else setBackMarkdown(prev.value);
    pendingSelectionRef.current = { tab, start: prev.selStart, end: prev.selEnd };
    setHistoryVersion((v) => v + 1);
  }, [activeEditorTab, backMarkdown, frontMarkdown]);

  const handleRedo = useCallback(() => {
    const tab = activeEditorTab;
    const bucket = historyRef.current[tab];
    if (bucket.future.length === 0) return;
    const el = tab === 'front' ? frontTextareaRef.current : backTextareaRef.current;
    const currentVal = tab === 'front' ? frontMarkdown : backMarkdown;
    const curStart = el?.selectionStart ?? currentVal.length;
    const curEnd = el?.selectionEnd ?? currentVal.length;
    const next = bucket.future.pop()!;
    bucket.past.push({ value: currentVal, selStart: curStart, selEnd: curEnd });
    bucket.lastTypeAt = 0;
    if (tab === 'front') setFrontMarkdown(next.value);
    else setBackMarkdown(next.value);
    pendingSelectionRef.current = { tab, start: next.selStart, end: next.selEnd };
    setHistoryVersion((v) => v + 1);
  }, [activeEditorTab, backMarkdown, frontMarkdown]);

  const canUndo = useMemo(() => {
    void historyVersion;
    return historyRef.current[activeEditorTab].past.length > 0;
  }, [activeEditorTab, historyVersion]);

  const canRedo = useMemo(() => {
    void historyVersion;
    return historyRef.current[activeEditorTab].future.length > 0;
  }, [activeEditorTab, historyVersion]);

  const handleAutoFixSyntax = () => {
    if (activeEditorTab === 'front') {
      const fixed = autoFixFlashcardMarkdownSyntax(frontMarkdown);
      if (fixed.markdown !== frontMarkdown) {
        const el = frontTextareaRef.current;
        pushEditorSnapshot('front', frontMarkdown, el?.selectionStart ?? frontMarkdown.length, el?.selectionEnd ?? frontMarkdown.length);
        setFrontMarkdown(fixed.markdown);
      }
    } else {
      const fixed = autoFixFlashcardMarkdownSyntax(backMarkdown);
      if (fixed.markdown !== backMarkdown) {
        const el = backTextareaRef.current;
        pushEditorSnapshot('back', backMarkdown, el?.selectionStart ?? backMarkdown.length, el?.selectionEnd ?? backMarkdown.length);
        setBackMarkdown(fixed.markdown);
      }
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // Unified Highlight & Default Cloze Linkage Bar (`specs/04` §4.1)
  // ───────────────────────────────────────────────────────────────────────────

  const detectedHighlights = seed?.detectedHighlights ?? [];
  const detectedSystemClozes = seed?.detectedSystemClozes ?? [];

  const highlightCountsByColor = useMemo(() => {
    const map = new Map<StudyColor, number>();
    for (const h of detectedHighlights) {
      if (STUDY_COLORS.includes(h.color)) {
        map.set(h.color, (map.get(h.color) ?? 0) + 1);
      }
    }
    return map;
  }, [detectedHighlights]);

  const presentHighlightColors = useMemo(
    () => STUDY_COLORS.filter((color) => (highlightCountsByColor.get(color) ?? 0) > 0),
    [highlightCountsByColor],
  );

  const hasDetectedHighlights = presentHighlightColors.length > 0;
  const hasDetectedSystemClozes = detectedSystemClozes.length > 0;
  const showLinkageBar =
    seed?.mode === 'create' && (hasDetectedHighlights || hasDetectedSystemClozes);

  const applyHighlightColorsUpdate = (nextColors: StudyColor[]) => {
    setSelectedHighlightColors(nextColors);
    const synced = applyHighlightColorSelectionToClozeMarkdown(frontMarkdown, nextColors, {
      detectedHighlights,
    });
    if (synced.markdown !== frontMarkdown) {
      const el = frontTextareaRef.current;
      pushEditorSnapshot(
        'front',
        frontMarkdown,
        el?.selectionStart ?? frontMarkdown.length,
        el?.selectionEnd ?? frontMarkdown.length,
      );
      setFrontMarkdown(synced.markdown);
    }
    setPreservedEditNoticeCount(synced.preservedManualEditCount);
  };

  const handleToggleSingleHighlightColor = (color: StudyColor, checked: boolean) => {
    const next = checked
      ? STUDY_COLORS.filter((c) => c === color || selectedHighlightColors.includes(c))
      : selectedHighlightColors.filter((c) => c !== color);
    applyHighlightColorsUpdate(next);
  };

  const handleToggleDefaultClozes = (checked: boolean) => {
    setIncludeDefaultClozes(checked);
    const synced = applyDefaultClozeToggleToMarkdown(
      frontMarkdown,
      checked,
      detectedSystemClozes,
    );
    if (synced.markdown !== frontMarkdown) {
      const el = frontTextareaRef.current;
      pushEditorSnapshot(
        'front',
        frontMarkdown,
        el?.selectionStart ?? frontMarkdown.length,
        el?.selectionEnd ?? frontMarkdown.length,
      );
      setFrontMarkdown(synced.markdown);
    }
    setPreservedEditNoticeCount(synced.preservedManualEditCount);
  };

  const handleToggleAllDetected = (checked: boolean) => {
    const nextColors = checked ? [...presentHighlightColors] : [];
    setSelectedHighlightColors(nextColors);
    if (hasDetectedSystemClozes) {
      setIncludeDefaultClozes(checked);
    }

    const hlSynced = hasDetectedHighlights
      ? applyHighlightColorSelectionToClozeMarkdown(frontMarkdown, nextColors, {
          detectedHighlights,
        })
      : { markdown: frontMarkdown, preservedManualEditCount: 0 };

    const defSynced = hasDetectedSystemClozes
      ? applyDefaultClozeToggleToMarkdown(hlSynced.markdown, checked, detectedSystemClozes)
      : { markdown: hlSynced.markdown, preservedManualEditCount: 0 };

    if (defSynced.markdown !== frontMarkdown) {
      const el = frontTextareaRef.current;
      pushEditorSnapshot(
        'front',
        frontMarkdown,
        el?.selectionStart ?? frontMarkdown.length,
        el?.selectionEnd ?? frontMarkdown.length,
      );
      setFrontMarkdown(defSynced.markdown);
    }
    setPreservedEditNoticeCount(
      hlSynced.preservedManualEditCount + defSynced.preservedManualEditCount,
    );
  };

  // ───────────────────────────────────────────────────────────────────────────
  // Rich-Text Toolbar Transforms & Keyboard Shortcuts (`specs/04` §4.2)
  // ───────────────────────────────────────────────────────────────────────────

  const getActiveTextarea = (): {
    tab: EditorTabId;
    source: string;
    selStart: number;
    selEnd: number;
  } => {
    const el = activeEditorTab === 'front' ? frontTextareaRef.current : backTextareaRef.current;
    const source = activeEditorTab === 'front' ? frontMarkdown : backMarkdown;
    const selStart = el ? el.selectionStart ?? source.length : source.length;
    const selEnd = el ? el.selectionEnd ?? source.length : source.length;
    return { tab: activeEditorTab, source, selStart, selEnd };
  };

  const commitTransform = (tab: EditorTabId, result: EditorSelectionTransformResult) => {
    const prevValue = tab === 'front' ? frontMarkdown : backMarkdown;
    const el = tab === 'front' ? frontTextareaRef.current : backTextareaRef.current;
    if (result.value !== prevValue) {
      pushEditorSnapshot(
        tab,
        prevValue,
        el?.selectionStart ?? prevValue.length,
        el?.selectionEnd ?? prevValue.length,
      );
    }
    if (tab === 'front') {
      setFrontMarkdown(result.value);
    } else {
      setBackMarkdown(result.value);
    }
    pendingSelectionRef.current = {
      tab,
      start: result.selectionStart,
      end: result.selectionEnd,
    };
  };

  const applyMakeCloze = (optionalHint?: string) => {
    // Clozes belong on the Front prompt; if user clicks Make Cloze while on Back, apply to Front
    const targetTab: EditorTabId = 'front';
    if (activeEditorTab !== 'front') {
      setActiveEditorTab('front');
    }
    const el = frontTextareaRef.current;
    const selStart = el ? el.selectionStart ?? frontMarkdown.length : frontMarkdown.length;
    const selEnd = el ? el.selectionEnd ?? frontMarkdown.length : frontMarkdown.length;
    const res = wrapSelectionAsCloze(
      frontMarkdown,
      selStart,
      selEnd,
      optionalHint,
      isEn ? 'key term' : '核心术语',
    );
    commitTransform(targetTab, res);
    setClozeHintDraft('');
    setToolbarMenu('none');
  };

  const applyUnwrapCloze = () => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(tab, unwrapClozeAtSelection(source, selStart, selEnd));
    setToolbarMenu('none');
  };

  const applyInlineMark = (openMark: string, closeMark: string = openMark) => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(
      tab,
      toggleInlineWrapAtSelection(
        source,
        selStart,
        selEnd,
        openMark,
        closeMark,
        isEn ? 'text' : '文本',
      ),
    );
    setToolbarMenu('none');
  };

  const applyColorHighlight = (color: StudyColor) => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(
      tab,
      applyHighlightAtSelection(source, selStart, selEnd, color, isEn ? 'highlight' : '重点内容'),
    );
    setToolbarMenu('none');
  };

  const applyColorForeground = (color: StudyColor) => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(
      tab,
      applyTextColorAtSelection(source, selStart, selEnd, color, isEn ? 'colored text' : '彩色文字'),
    );
    setToolbarMenu('none');
  };

  const applyClearColorForeground = () => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(tab, clearTextColorAtSelection(source, selStart, selEnd));
    setToolbarMenu('none');
  };

  const applyBlockPrefix = (kind: 'h2' | 'h3' | 'h4' | 'ul' | 'ol' | 'checklist') => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    commitTransform(tab, toggleLinePrefixAtSelection(source, selStart, selEnd, kind));
    setToolbarMenu('none');
  };

  const insertGridTable = (rows: number, cols: number) => {
    const { tab, source, selStart, selEnd } = getActiveTextarea();
    const tpl = buildGfmTableTemplate(rows, cols, isEn);
    const before = source.slice(0, selStart);
    const after = source.slice(selEnd);
    const lead = before.length > 0 && !before.endsWith('\n') ? '\n\n' : '';
    const trail = after.length > 0 && !after.startsWith('\n') ? '\n\n' : '';
    const nextValue = `${before}${lead}${tpl}${trail}${after}`;
    const cursorAfter = before.length + lead.length + tpl.length;
    commitTransform(tab, {
      value: nextValue,
      selectionStart: cursorAfter,
      selectionEnd: cursorAfter,
    });
    setToolbarMenu('none');
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;

    const key = e.key.toLowerCase();

    if (key === 'enter') {
      e.preventDefault();
      void handleSave();
      return;
    }

    if (key === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (key === 'y' && !e.shiftKey) {
      e.preventDefault();
      handleRedo();
      return;
    }

    if (e.shiftKey) {
      if (key === 'c') {
        e.preventDefault();
        applyMakeCloze();
        return;
      }
      if (key === 'x') {
        e.preventDefault();
        applyUnwrapCloze();
        return;
      }
      if (key === 'w') {
        e.preventDefault();
        applyInlineMark('++');
        return;
      }
      if (key === 's') {
        e.preventDefault();
        applyInlineMark('~~');
        return;
      }
      return;
    }

    if (key === 'b') {
      e.preventDefault();
      applyInlineMark('**');
      return;
    }
    if (key === 'i') {
      e.preventDefault();
      applyInlineMark('*');
      return;
    }
    if (e.key === '.') {
      e.preventDefault();
      applyInlineMark('^');
      return;
    }
    if (e.key === ',') {
      e.preventDefault();
      applyInlineMark('~');
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // Save & Atomic 1-to-1 Concept Body Sync (`specs/04` §2.1 & §4.3)
  // ───────────────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (isSaving) return;
    const trimmedFront = frontMarkdown.trim();
    if (!trimmedFront) return;

    setIsSaving(true);
    try {
      const compiled = compileFlashcardPairHtml({
        frontMarkdown: trimmedFront,
        backMarkdown,
        autoDeriveBackFromFront: autoDeriveBack,
        idPrefix: 'fc',
      });

      const resolvedTitle =
        cardTitle.trim().slice(0, 120) ||
        (isEn ? 'Personal Cloze Card' : '个人挖空闪卡');

      // Enrich desired inline cloze descriptors with local context & original highlight IDs
      const rawSel = seed?.selectedText ?? '';
      let searchFrom = 0;
      const desiredClozes: DesiredInlineClozeDescriptor[] = compiled.clozes.map((item) => {
        let matchedHl = detectedHighlights.find(
          (h) =>
            h.text.replace(/\s+/g, ' ').trim() === item.text &&
            (!item.color || h.color === item.color),
        );
        let localPre = seed?.prefixContext;
        let localSuf = seed?.suffixContext;

        if (rawSel) {
          const idxInSel = rawSel.indexOf(item.text, searchFrom);
          const resolvedIdx = idxInSel >= 0 ? idxInSel : rawSel.indexOf(item.text);
          if (resolvedIdx >= 0) {
            searchFrom = resolvedIdx + item.text.length;
            const beforeInSel = rawSel.slice(0, resolvedIdx);
            const afterInSel = rawSel.slice(resolvedIdx + item.text.length);
            localPre = `${seed?.prefixContext ?? ''}${beforeInSel}`.slice(-40);
            localSuf = `${afterInSel}${seed?.suffixContext ?? ''}`.slice(0, 40);
            if (!matchedHl) {
              matchedHl = detectedHighlights.find(
                (h) => h.start <= resolvedIdx && h.end >= resolvedIdx + item.text.length,
              );
            }
          }
        }

        return {
          text: item.text,
          ...(item.hint ? { hint: item.hint } : {}),
          preservedHighlightColor: item.color ?? null,
          ...(matchedHl?.highlightId ? { preservedHighlightId: matchedHl.highlightId } : {}),
          ...(localPre ? { prefixContext: localPre } : {}),
          ...(localSuf ? { suffixContext: localSuf } : {}),
        };
      });

      const existingLinked =
        seed?.mode === 'edit' && editingCard ? getCardLinkedInlineClozes(editingCard.id) : [];
      const resolvedLang: 'en' | 'zh' =
        seed?.lang ??
        existingLinked[0]?.lang ??
        inferCardLanguage(seed ?? null, languageMode, trimmedFront);

      let targetCardId = editingCard?.id ?? '';

      if (seed?.mode === 'edit' && editingCard) {
        if (isEditingSystemCard) {
          const hasDelta = await saveSystemCardPatch(editingCard.id, {
            title: resolvedTitle,
            frontSource: trimmedFront,
            backSource: backMarkdown,
            autoDeriveBackFromFront: autoDeriveBack,
          });
          handleClose();
          showToast(
            hasDelta
              ? isEn
                ? 'Saved minimal edit patch (review progress preserved)'
                : '已保存系统卡最简补丁修改（复习进度完整保留）'
              : isEn
                ? 'Matches original course card (patch cleared)'
                : '内容已与课件原版一致，自动清除多余补丁',
          );
          return;
        }
        await updateCustomFsrsCard(editingCard.id, {
          title: resolvedTitle,
          frontHtml: compiled.frontHtml,
          backHtml: compiled.backHtml,
          sourceOrigin: 'custom_cloze',
          frontMarkdown: trimmedFront,
          backMarkdown,
          autoDeriveBackFromFront: autoDeriveBack,
        });
        targetCardId = editingCard.id;
      } else {
        const created = await addCustomFsrsCard({
          conceptId: resolvedConceptId,
          moduleId: resolvedModuleId,
          title: resolvedTitle,
          frontHtml: compiled.frontHtml,
          backHtml: compiled.backHtml,
          cardType: 'cloze',
          sourceOrigin: 'custom_cloze',
          frontMarkdown: trimmedFront,
          backMarkdown,
          autoDeriveBackFromFront: autoDeriveBack,
        });
        targetCardId = created.id;
      }

      const activeSystemClozeTexts = new Set(
        (linkedConcept?.clozeItems ?? [])
          .filter((item) => !isSystemClozeSuppressed(item.id) && item.lang === resolvedLang)
          .map((item) => item.answer.replace(/\s+/g, ' ').trim().toLowerCase()),
      );
      const dedupedDesiredClozes = desiredClozes.filter(
        (item) => !activeSystemClozeTexts.has(item.text.replace(/\s+/g, ' ').trim().toLowerCase()),
      );

      if (resolvedConceptId && targetCardId) {
        await syncCardLinkedInlineClozes({
          linkedCardId: targetCardId,
          courseId: resolvedCourseId,
          moduleId: resolvedModuleId,
          conceptId: resolvedConceptId,
          lang: resolvedLang,
          syncToBody: syncToConceptBody && dedupedDesiredClozes.length > 0,
          desiredClozes: dedupedDesiredClozes,
        });
      }

      handleClose();

      if (route.view !== 'flashcards') {
        setSavedJumpBanner({ conceptId: resolvedConceptId });
        if (savedBannerTimerRef.current !== null) {
          window.clearTimeout(savedBannerTimerRef.current);
        }
        savedBannerTimerRef.current = window.setTimeout(() => {
          savedBannerTimerRef.current = null;
          setSavedJumpBanner(null);
        }, 4800);
      } else {
        showToast(t('clozeStudio.savedToast'));
      }
    } finally {
      setIsSaving(false);
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  // Virtual Card & Annotations for Live `<FlashcardCardFace>` Preview
  // ───────────────────────────────────────────────────────────────────────────

  // System-card faithful preview parity: when an edited face still matches the system baseline
  // (or its unmodified opened state), display the exact original HTML so Cloze Studio preview
  // achieves 100% pixel parity with FlashcardDetailEditModal and Immersive Review.
  const effectivePreviewFrontHtml = useMemo(() => {
    if (isEditingSystemCard && editingCard) {
      const sourceCard = systemCardBaseline ?? editingCard;
      if (
        systemEditableBaseline &&
        deferredDraft.front === systemEditableBaseline.frontSource &&
        sourceCard.frontHtml?.trim()
      ) {
        return sourceCard.frontHtml;
      }
      if (
        systemInitialSources &&
        deferredDraft.front === systemInitialSources.frontSource &&
        editingCard.frontHtml?.trim()
      ) {
        return editingCard.frontHtml;
      }
    }
    return previewCompiled.frontHtml;
  }, [
    deferredDraft.front,
    editingCard,
    isEditingSystemCard,
    previewCompiled.frontHtml,
    systemCardBaseline,
    systemEditableBaseline,
    systemInitialSources,
  ]);

  const effectivePreviewBackHtml = useMemo(() => {
    if (isEditingSystemCard && editingCard && !deferredDraft.autoDerive) {
      const sourceCard = systemCardBaseline ?? editingCard;
      if (
        systemEditableBaseline &&
        deferredDraft.back === systemEditableBaseline.backSource &&
        sourceCard.backHtml?.trim()
      ) {
        return sourceCard.backHtml;
      }
      if (
        systemInitialSources &&
        deferredDraft.back === systemInitialSources.backSource &&
        editingCard.backHtml?.trim()
      ) {
        return editingCard.backHtml;
      }
    }
    return previewCompiled.backHtml;
  }, [
    deferredDraft.autoDerive,
    deferredDraft.back,
    editingCard,
    isEditingSystemCard,
    previewCompiled.backHtml,
    systemCardBaseline,
    systemEditableBaseline,
    systemInitialSources,
  ]);

  const previewCard = useMemo<StoredFsrsCard>(() => {
    if (editingCard) {
      if (isEditingSystemCard) {
        // Preserve authentic system cardType & sourceOrigin, and keep frontMarkdown/backMarkdown
        // unset so `<FlashcardCardFace>` renders original course HTML with default system fidelity
        // (matching `saveSystemCardPatch` output across Detail, Immersive, and Masonry views).
        return {
          ...editingCard,
          title: cardTitle.trim() || editingCard.title,
          cardType: editingCard.cardType,
          sourceOrigin: editingCard.sourceOrigin,
          frontHtml: effectivePreviewFrontHtml,
          backHtml: effectivePreviewBackHtml,
          frontMarkdown: undefined,
          backMarkdown: undefined,
          autoDeriveBackFromFront: undefined,
        };
      }
      return {
        ...editingCard,
        title: cardTitle.trim() || editingCard.title,
        cardType: editingCard.cardType,
        sourceOrigin: editingCard.sourceOrigin ?? 'custom_cloze',
        frontHtml: effectivePreviewFrontHtml,
        backHtml: effectivePreviewBackHtml,
        frontMarkdown: deferredDraft.front,
        backMarkdown: deferredDraft.back,
        autoDeriveBackFromFront: deferredDraft.autoDerive,
      };
    }
    return {
      id: `${resolvedCourseId}:custom:studio-preview`,
      courseId: resolvedCourseId,
      cardType: 'cloze',
      refId: 'studio-preview',
      conceptId: resolvedConceptId ?? '',
      ...(resolvedModuleId ? { moduleId: resolvedModuleId, moduleIds: [resolvedModuleId] } : {}),
      title: cardTitle.trim() || (isEn ? 'Personal Cloze Card' : '个人挖空闪卡'),
      frontHtml: effectivePreviewFrontHtml,
      backHtml: effectivePreviewBackHtml,
      sourceOrigin: 'custom_cloze',
      frontMarkdown: deferredDraft.front,
      backMarkdown: deferredDraft.back,
      autoDeriveBackFromFront: deferredDraft.autoDerive,
      dueAt: 0,
      reps: 0,
      lapses: 0,
      cardJson: '{}',
      updatedAt: '',
    };
  }, [
    cardTitle,
    deferredDraft.autoDerive,
    deferredDraft.back,
    deferredDraft.front,
    editingCard,
    effectivePreviewBackHtml,
    effectivePreviewFrontHtml,
    isEditingSystemCard,
    isEn,
    resolvedConceptId,
    resolvedCourseId,
    resolvedModuleId,
  ]);

  const previewAnnotations = useMemo(
    () => (resolvedConceptId ? getConceptAnnotations(resolvedConceptId) : []),
    [getConceptAnnotations, resolvedConceptId],
  );

  const previewMnemonic = useMemo(() => {
    if (editingCard?.userMnemonic) return editingCard.userMnemonic;
    if (resolvedConceptId) {
      const userM = getConceptUserMnemonic(resolvedConceptId);
      if (userM) return userM;
    }
    return linkedConcept?.memoryAnchor;
  }, [editingCard?.userMnemonic, getConceptUserMnemonic, linkedConcept?.memoryAnchor, resolvedConceptId]);

  const editorTabs = useMemo<readonly UnderlineTabItem<EditorTabId>[]>(
    () => [
      {
        id: 'front',
        label: t('clozeStudio.tabFront'),
        badge:
          previewCompiled.clozes.length > 0 ? (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-soft px-1 font-mono text-[10px] font-semibold text-primary tabular-nums">
              {previewCompiled.clozes.length}
            </span>
          ) : undefined,
        'data-testid': 'cloze-studio-tab-front',
      },
      {
        id: 'back',
        label: t('clozeStudio.tabBack'),
        'data-testid': 'cloze-studio-tab-back',
      },
    ],
    [previewCompiled.clozes.length, t],
  );

  const previewModeItems = useMemo<readonly SegmentedControlItem<PreviewModeId>[]>(
    () => [
      {
        id: 'masked',
        label: t('clozeStudio.previewMasked'),
        'data-testid': 'cloze-studio-preview-mode-masked',
      },
      {
        id: 'revealed',
        label: t('clozeStudio.previewRevealed'),
        'data-testid': 'cloze-studio-preview-mode-revealed',
      },
      {
        id: 'both',
        label: t('clozeStudio.previewBoth'),
        'data-testid': 'cloze-studio-preview-mode-both',
      },
    ],
    [t],
  );

  const allHighlightsChecked =
    !hasDetectedHighlights ||
    presentHighlightColors.every((c) => selectedHighlightColors.includes(c));
  const allDetectedChecked =
    (hasDetectedHighlights || hasDetectedSystemClozes) &&
    allHighlightsChecked &&
    (!hasDetectedSystemClozes || includeDefaultClozes);
  const totalDetectedClozeItems = detectedHighlights.length + detectedSystemClozes.length;

  const previewFlipped = previewMode === 'revealed' || previewMode === 'both';
  const previewFrontMasked = previewMode === 'masked' || previewMode === 'both';

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) handleClose();
        }}
      >
        <DialogContent
          size="wider"
          data-testid="cloze-studio-modal"
          className="flex h-[min(88dvh,760px)] flex-col overflow-hidden p-0"
        >
          {/* Top Header (strictly reserves pr-12 at sm+ so right badge never collides with Dialog close ×) */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 pr-12 sm:pl-5 sm:pr-12">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary-soft/60 text-primary">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex items-center gap-1.5">
                <DialogTitle
                  data-testid="cloze-studio-modal-title"
                  className="truncate text-sm sm:text-base font-semibold"
                >
                  {modalTitle}
                </DialogTitle>
                <PageInfoButton
                  data-testid="cloze-studio-info-btn"
                  title={modalTitle}
                  tabGuides={clozeStudioTabGuides}
                  activeTabKey={activeEditorTab}
                />
                <DialogDescription className="sr-only">{modalTitle}</DialogDescription>
              </div>
            </div>

            {sourceBadgeLabel && (
              <span
                data-testid="cloze-studio-source-pill"
                title={sourceBadgeLabel}
                className="hidden sm:inline-flex max-w-[280px] items-center gap-1.5 truncate rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
              >
                <BookOpen className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                <span className="truncate">{sourceBadgeLabel}</span>
              </span>
            )}
          </div>

          {/* Main Workspace Split:
              - Desktop >= 900px: 50% Left Editor / 50% Right Live Preview (`min-[900px]:flex-row`)
              - Tablet & Mobile < 900px: Top Collapsible Live Preview (`max-h-[28dvh]`) / Bottom Editor (`flex-col-reverse` -> DOM order keeps preview top on mobile & right on desktop via order utilities) */}
          <div className="flex min-h-0 flex-1 flex-col min-[900px]:flex-row">
            {/* LIVE PREVIEW PANE (Top on < 900px, Right 50% on >= 900px) */}
            <section
              data-testid="cloze-studio-preview-pane"
              className="order-1 flex shrink-0 flex-col border-b border-border bg-surface-subtle/35 min-[900px]:order-2 min-[900px]:h-full min-[900px]:w-1/2 min-[900px]:shrink min-[900px]:border-b-0 min-[900px]:border-l"
            >
              {/* Preview Toolbar Header */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-surface/80 px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden sk-no-scrollbar">
                  <SegmentedControl
                    size="xs"
                    ariaLabel={isEn ? 'Preview mode' : '预览模式'}
                    items={previewModeItems}
                    value={previewMode}
                    onChange={(next) => {
                      setPreviewMode(next);
                      if (mobilePreviewCollapsed) setMobilePreviewCollapsed(false);
                    }}
                    data-testid="cloze-studio-preview-switcher"
                  />
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {previewFrontMasked && previewCompiled.clozes.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewRevealSignal((v) => v + 1)}
                        title={isEn ? 'Reveal all blanks in preview' : '全部揭晓预览挖空'}
                        data-testid="cloze-studio-preview-reveal-all"
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Eye className="h-3 w-3" strokeWidth={1.75} />
                        <span className="hidden sm:inline">{isEn ? 'Reveal' : '揭晓'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewHideSignal((v) => v + 1)}
                        title={isEn ? 'Re-mask all blanks in preview' : '重置遮蔽状态'}
                        data-testid="cloze-studio-preview-reset-mask"
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        <span className="hidden sm:inline">{isEn ? 'Mask' : '遮蔽'}</span>
                      </button>
                    </>
                  )}

                  {/* Mobile / Tablet (< 900px) Collapse Toggle */}
                  <button
                    type="button"
                    onClick={() => setMobilePreviewCollapsed((v) => !v)}
                    aria-expanded={!mobilePreviewCollapsed}
                    data-testid="cloze-studio-mobile-preview-toggle"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground min-[900px]:hidden cursor-pointer"
                  >
                    {mobilePreviewCollapsed ? (
                      <>
                        <Eye className="h-3 w-3" strokeWidth={1.75} />
                        <span>{isEn ? 'Show' : '展开预览'}</span>
                        <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" strokeWidth={1.75} />
                        <span>{isEn ? 'Collapse' : '收起'}</span>
                        <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Preview Card Stage (`max-h-[28dvh]` on < 900px, full flex-1 on >= 900px) */}
              <div
                data-testid="cloze-studio-preview-body"
                className={cn(
                  'min-h-0 overflow-y-auto sk-scroll-pane p-3 sm:p-4 min-[900px]:flex-1 min-[900px]:max-h-none',
                  mobilePreviewCollapsed ? 'hidden min-[900px]:block' : 'max-h-[28dvh]',
                )}
              >
                <div className="rounded-xl border border-border bg-surface overflow-hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-border/75 bg-surface-subtle/45 px-4 py-2 text-xs">
                    <span className="truncate font-semibold text-foreground">
                      {previewCard.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {previewCard.cardType === 'concept' && previewCompiled.clozes.length === 0
                        ? isEn
                          ? 'Concept Card'
                          : '概念闪卡'
                        : isEn
                          ? `${previewCompiled.clozes.length} cloze(s)`
                          : `${previewCompiled.clozes.length} 处挖空`}
                    </span>
                  </div>

                  {deferredDraft.front.trim() || effectivePreviewFrontHtml.trim() ? (
                    <FlashcardCardFace
                      card={previewCard}
                      linkedConcept={linkedConcept}
                      frontHtml={effectivePreviewFrontHtml}
                      backHtml={effectivePreviewBackHtml}
                      flipped={previewFlipped}
                      frontMasked={previewFrontMasked}
                      frontRevealSignal={previewRevealSignal}
                      frontHideSignal={previewHideSignal}
                      isEn={isEn}
                      resolvedMnemonic={previewMnemonic}
                      annotations={previewAnnotations}
                      scrollMode="flow"
                      className="px-4 sm:px-5 py-4"
                    />
                  ) : (
                    <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                      {isEn
                        ? 'Type prompt text or wrap phrases in {{...}} on the editor side to preview your card.'
                        : '在编辑区输入题面并用「设为挖空」标记关键短语，此处将实时呈现真实闪卡效果。'}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* EDITOR PANE (Bottom flex-1 on < 900px, Left 50% on >= 900px) */}
            <section
              data-testid="cloze-studio-editor-pane"
              className="order-2 flex min-h-0 flex-1 flex-col bg-surface min-[900px]:order-1 min-[900px]:w-1/2"
            >
              {/* Card Title + Highlight Linkage Bar + System Cloze Linkage Bar */}
              <div className="shrink-0 space-y-2.5 border-b border-border px-4 py-2.5">
                {/* Title Input Row */}
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="cloze-studio-title-input"
                    className="shrink-0 text-xs font-medium text-muted-foreground"
                  >
                    {t('clozeStudio.cardTitleLabel')}
                  </label>
                  <input
                    id="cloze-studio-title-input"
                    type="text"
                    value={cardTitle}
                    onChange={(e) => setCardTitle(e.target.value)}
                    placeholder={t('clozeStudio.cardTitlePlaceholder')}
                    data-testid="cloze-studio-title-input"
                    className="sk-field-input h-8 flex-1 px-2.5 text-xs"
                  />
                </div>

                {/* Unified Detected Highlights + Default Clozes Linkage Bar (`specs/04` §4.1.1) */}
                {showLinkageBar && (
                  <div
                    data-testid="cloze-studio-highlight-link-bar"
                    className="rounded-lg border border-border bg-surface-subtle/55 px-2.5 py-2 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[11.5px] font-medium text-foreground leading-snug">
                          {hasDetectedHighlights && hasDetectedSystemClozes
                            ? t('clozeStudio.detectedLinkageTitleMixed', {
                                hlCount: detectedHighlights.length,
                                sysCount: detectedSystemClozes.length,
                              })
                            : hasDetectedHighlights
                              ? t('clozeStudio.detectedHighlightsTitle', {
                                  count: detectedHighlights.length,
                                })
                              : t('clozeStudio.detectedDefaultOnlyTitle', {
                                  count: detectedSystemClozes.length,
                                })}
                        </p>
                        <p className="text-[11px] text-muted-foreground leading-snug">
                          {hasDetectedHighlights && hasDetectedSystemClozes
                            ? t('clozeStudio.detectedLinkageSubMixed')
                            : hasDetectedHighlights
                              ? t('clozeStudio.detectedHighlightsSub')
                              : t('clozeStudio.detectedDefaultOnlySub')}
                        </p>
                      </div>
                      {hasDetectedHighlights && (
                        <button
                          type="button"
                          onClick={() => openColorLegendEditor('highlight')}
                          title={t('colorLegend.openEditor')}
                          aria-label={t('colorLegend.openEditor')}
                          data-testid="cloze-studio-open-color-legend"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                        >
                          <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {hasDetectedHighlights && (
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={allDetectedChecked}
                          onChange={handleToggleAllDetected}
                          label={
                            hasDetectedSystemClozes
                              ? t('clozeStudio.allDetectedClozes', {
                                  count: totalDetectedClozeItems,
                                })
                              : t('clozeStudio.allHighlights', {
                                  count: detectedHighlights.length,
                                })
                          }
                          data-testid="cloze-studio-hl-check-all"
                        />
                      )}
                      {presentHighlightColors.map((color) => {
                        const count = highlightCountsByColor.get(color) ?? 0;
                        const labelWithNote = formatColorTooltip('highlight', color);
                        return (
                          <FilterCheckbox
                            key={color}
                            size="xs"
                            tone="primary"
                            checked={selectedHighlightColors.includes(color)}
                            onChange={(checked) => handleToggleSingleHighlightColor(color, checked)}
                            title={labelWithNote}
                            icon={
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full border"
                                style={COLOR_DOT_STYLES[color]}
                              />
                            }
                            label={`${labelWithNote} (${count})`}
                            data-testid={`cloze-studio-hl-check-${color}`}
                          />
                        );
                      })}
                      {hasDetectedSystemClozes && (
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={includeDefaultClozes}
                          onChange={handleToggleDefaultClozes}
                          icon={
                            <Brackets
                              className="h-3 w-3 shrink-0 text-primary"
                              strokeWidth={2}
                            />
                          }
                          label={t('clozeStudio.defaultClozes', {
                            count: detectedSystemClozes.length,
                          })}
                          data-testid="cloze-studio-default-clozes-check"
                        />
                      )}
                    </div>

                    {preservedEditNoticeCount > 0 && (
                      <p
                        data-testid="cloze-studio-preserved-edit-hint"
                        className="text-[11px] font-medium text-primary"
                      >
                        {t('clozeStudio.preservedManualEditHint', {
                          count: preservedEditNoticeCount,
                        })}
                      </p>
                    )}
                  </div>
                )}

                {/* Long Selection Gentle Tip when no highlights or default clozes exist (`specs/04` §4.1.3) */}
                {isLongNoHighlightTipVisible &&
                  !hasDetectedHighlights &&
                  !hasDetectedSystemClozes && (
                  <div
                    data-testid="cloze-studio-long-selection-tip"
                    className="rounded-lg border border-primary/25 bg-primary-soft/35 px-2.5 py-1.5 text-[11px] text-foreground/90"
                  >
                    {t('clozeStudio.longSelectionTip')}
                  </div>
                )}
              </div>

              {/* Front / Back `<UnderlineTabs size="sm">` */}
              <div className="shrink-0 px-4 pt-1.5">
                <UnderlineTabs
                  size="sm"
                  ariaLabel={isEn ? 'Flashcard side editor' : '闪卡正反面编辑切换'}
                  items={editorTabs}
                  value={activeEditorTab}
                  onChange={setActiveEditorTab}
                  data-testid="cloze-studio-editor-tabs"
                />
              </div>

              {/* Rich-Text / Cloze Formatting Toolbar (`specs/04` §4.2) */}
              <div
                ref={toolbarContainerRef}
                role="toolbar"
                aria-label={isEn ? 'Flashcard formatting toolbar' : '闪卡文本与挖空工具栏'}
                data-testid="cloze-studio-toolbar"
                className="relative flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-surface-subtle/35 px-3 py-1.5"
              >
                {/* Group 0: Undo / Redo */}
                <button
                  type="button"
                  onClick={() => {
                    if (canUndo) handleUndo();
                  }}
                  aria-disabled={!canUndo}
                  title={isEn ? 'Undo (Ctrl+Z)' : '撤销 (Ctrl+Z)'}
                  aria-label={isEn ? 'Undo' : '撤销'}
                  data-testid="cloze-studio-btn-undo"
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors',
                    canUndo
                      ? 'text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer'
                      : 'text-muted-foreground/35 cursor-not-allowed',
                  )}
                >
                  <Undo2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (canRedo) handleRedo();
                  }}
                  aria-disabled={!canRedo}
                  title={isEn ? 'Redo (Ctrl+Y / Ctrl+Shift+Z)' : '重做 (Ctrl+Y / Ctrl+Shift+Z)'}
                  aria-label={isEn ? 'Redo' : '重做'}
                  data-testid="cloze-studio-btn-redo"
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors',
                    canRedo
                      ? 'text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer'
                      : 'text-muted-foreground/35 cursor-not-allowed',
                  )}
                >
                  <Redo2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>

                <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

                {/* Group 1: Cloze Wrap (+ optional hint micro-popover) & Unwrap */}
                <div className="inline-flex items-center rounded-md border border-primary/30 bg-primary-soft/45">
                  <button
                    type="button"
                    onClick={() => applyMakeCloze()}
                    title={`${t('clozeStudio.makeCloze')} (Ctrl+Shift+C)`}
                    data-testid="cloze-studio-btn-make-cloze"
                    className="inline-flex h-7 items-center gap-1 rounded-l-md px-2 text-[11.5px] font-semibold text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                  >
                    <Brackets className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{t('clozeStudio.makeCloze')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setToolbarMenu((m) => (m === 'cloze_hint' ? 'none' : 'cloze_hint'))
                    }
                    aria-expanded={toolbarMenu === 'cloze_hint'}
                    title={t('clozeStudio.hintInputLabel')}
                    data-testid="cloze-studio-btn-cloze-hint-popover"
                    className="inline-flex h-7 w-5 items-center justify-center rounded-r-md border-l border-primary/25 text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                  >
                    <ChevronDown className="h-3 w-3" strokeWidth={2} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={applyUnwrapCloze}
                  title={`${t('clozeStudio.removeCloze')} (Ctrl+Shift+X)`}
                  data-testid="cloze-studio-btn-unwrap-cloze"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                >
                  <Eraser className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">{t('clozeStudio.removeCloze')}</span>
                </button>

                <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

                {/* Group 2: Inline Styles (Bold, Italic, Wavy, Strike, Sup, Sub) */}
                <button
                  type="button"
                  onClick={() => applyInlineMark('**')}
                  title={isEn ? 'Bold (Ctrl+B)' : '加粗 (Ctrl+B)'}
                  data-testid="cloze-studio-btn-bold"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Bold className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyInlineMark('*')}
                  title={isEn ? 'Italic (Ctrl+I)' : '斜体 (Ctrl+I)'}
                  data-testid="cloze-studio-btn-italic"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Italic className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyInlineMark('++')}
                  title={isEn ? 'Wavy Underline (Ctrl+Shift+W)' : '波浪线 (Ctrl+Shift+W)'}
                  data-testid="cloze-studio-btn-wavy"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Underline className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyInlineMark('~~')}
                  title={isEn ? 'Strikethrough (Ctrl+Shift+S)' : '删除线 (Ctrl+Shift+S)'}
                  data-testid="cloze-studio-btn-strike"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Strikethrough className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyInlineMark('^')}
                  title={isEn ? 'Superscript (Ctrl+.)' : '上标 (Ctrl+.)'}
                  data-testid="cloze-studio-btn-sup"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Superscript className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyInlineMark('~')}
                  title={isEn ? 'Subscript (Ctrl+,)' : '下标 (Ctrl+,)'}
                  data-testid="cloze-studio-btn-sub"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <Subscript className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>

                <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

                {/* Group 3: Unified 5-Color Highlight & 5-Color Text Foreground */}
                <button
                  type="button"
                  onClick={() => setToolbarMenu((m) => (m === 'highlight' ? 'none' : 'highlight'))}
                  aria-expanded={toolbarMenu === 'highlight'}
                  title={isEn ? '5-Color Highlight' : '5 色高亮标记'}
                  data-testid="cloze-studio-btn-highlight-menu"
                  className={cn(
                    'inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                    toolbarMenu === 'highlight' && 'bg-surface text-foreground ring-1 ring-border',
                  )}
                >
                  <Highlighter className="h-3.5 w-3.5" strokeWidth={1.85} />
                  <ChevronDown className="h-2.5 w-2.5" strokeWidth={2} />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setToolbarMenu((m) => (m === 'text_color' ? 'none' : 'text_color'))
                  }
                  aria-expanded={toolbarMenu === 'text_color'}
                  title={isEn ? '5-Color Text' : '5 色文字换色'}
                  data-testid="cloze-studio-btn-textcolor-menu"
                  className={cn(
                    'inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                    toolbarMenu === 'text_color' && 'bg-surface text-foreground ring-1 ring-border',
                  )}
                >
                  <Type className="h-3.5 w-3.5" strokeWidth={1.85} />
                  <ChevronDown className="h-2.5 w-2.5" strokeWidth={2} />
                </button>

                <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

                {/* Group 4: Block Structures (Headings, UL, OL, Checklist, Grid Table) */}
                <button
                  type="button"
                  onClick={() => setToolbarMenu((m) => (m === 'heading' ? 'none' : 'heading'))}
                  aria-expanded={toolbarMenu === 'heading'}
                  title={isEn ? 'Headings (H2 / H3 / H4)' : '标题 (H2 / H3 / H4)'}
                  data-testid="cloze-studio-btn-heading-menu"
                  className={cn(
                    'inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                    toolbarMenu === 'heading' && 'bg-surface text-foreground ring-1 ring-border',
                  )}
                >
                  <Heading2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                  <ChevronDown className="h-2.5 w-2.5" strokeWidth={2} />
                </button>

                <button
                  type="button"
                  onClick={() => applyBlockPrefix('ul')}
                  title={isEn ? 'Bullet List' : '无序列表'}
                  data-testid="cloze-studio-btn-ul"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <List className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyBlockPrefix('ol')}
                  title={isEn ? 'Numbered List' : '有序列表'}
                  data-testid="cloze-studio-btn-ol"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => applyBlockPrefix('checklist')}
                  title={isEn ? 'Task Checklist' : '任务清单 Checklist'}
                  data-testid="cloze-studio-btn-checklist"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <ListTodo className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
                <button
                  type="button"
                  onClick={() => setToolbarMenu((m) => (m === 'table' ? 'none' : 'table'))}
                  aria-expanded={toolbarMenu === 'table'}
                  title={isEn ? 'Insert Table' : '插入表格'}
                  data-testid="cloze-studio-btn-table-menu"
                  className={cn(
                    'inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                    toolbarMenu === 'table' && 'bg-surface text-foreground ring-1 ring-border',
                  )}
                >
                  <TableIcon className="h-3.5 w-3.5" strokeWidth={1.85} />
                  <ChevronDown className="h-2.5 w-2.5" strokeWidth={2} />
                </button>

                {/* Micro-Popover 1: Cloze Optional Hint Input */}
                {toolbarMenu === 'cloze_hint' && (
                  <div
                    data-sk-popover="true"
                    data-testid="cloze-studio-hint-popover"
                    className="absolute left-3 top-full z-30 mt-1 w-72 rounded-xl border border-border-strong bg-surface p-2.5 shadow-lg space-y-2"
                  >
                    <label
                      htmlFor="cloze-studio-hint-input"
                      className="block text-[11px] font-medium text-foreground"
                    >
                      {t('clozeStudio.hintInputLabel')}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="cloze-studio-hint-input"
                        type="text"
                        autoFocus
                        value={clozeHintDraft}
                        onChange={(e) => setClozeHintDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyMakeCloze(clozeHintDraft);
                          }
                        }}
                        placeholder={isEn ? 'e.g. Lock protocol' : '如：填锁协议名'}
                        data-testid="cloze-studio-hint-input"
                        className="sk-field-input h-7 flex-1 px-2 text-xs"
                      />
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => applyMakeCloze(clozeHintDraft)}
                        data-testid="cloze-studio-hint-confirm"
                      >
                        {t('clozeStudio.makeCloze')}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Micro-Popover 2: Unified 5-Color Highlight Picker (`STUDY_COLORS` order + custom legends) */}
                {toolbarMenu === 'highlight' && (
                  <div
                    data-sk-popover="true"
                    data-testid="cloze-studio-highlight-picker"
                    className="absolute left-24 top-full z-30 mt-1 w-60 rounded-xl border border-border-strong bg-surface p-2 shadow-lg space-y-1"
                  >
                    <div className="flex items-center justify-between px-1.5 pb-1 text-[11px] font-medium text-muted-foreground">
                      <span>{isEn ? '5-Color Highlight' : '5 色文本高亮'}</span>
                      {!(seed?.mode === 'create' && presentHighlightColors.length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setToolbarMenu('none');
                            openColorLegendEditor('highlight');
                          }}
                          title={t('colorLegend.openEditor')}
                          className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                        >
                          <Palette className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                    {STUDY_COLORS.map((color) => {
                      const label = formatColorTooltip('highlight', color);
                      return (
                        <button
                          key={color}
                          type="button"
                          onClick={() => applyColorHighlight(color)}
                          data-testid={`cloze-studio-pick-hl-${color}`}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                        >
                          <span
                            className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border"
                            style={COLOR_DOT_STYLES[color]}
                          />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Micro-Popover 3: Unified 5-Color Text Foreground Picker + Clear */}
                {toolbarMenu === 'text_color' && (
                  <div
                    data-sk-popover="true"
                    data-testid="cloze-studio-textcolor-picker"
                    className="absolute left-32 top-full z-30 mt-1 w-56 rounded-xl border border-border-strong bg-surface p-2 shadow-lg space-y-1"
                  >
                    <div className="px-1.5 pb-1 text-[11px] font-medium text-muted-foreground">
                      {isEn ? '5-Color Text' : '5 色文字换色'}
                    </div>
                    {STUDY_COLORS.map((color) => {
                      const shortName = getStudyColorShortLabel(color, locale);
                      const hlLegend = formatColorTooltip('highlight', color);
                      const noteSuffix = hlLegend.includes(' · ')
                        ? ` · ${hlLegend.split(' · ').slice(1).join(' · ')}`
                        : '';
                      return (
                        <button
                          key={color}
                          type="button"
                          onClick={() => applyColorForeground(color)}
                          data-testid={`cloze-studio-pick-fg-${color}`}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                        >
                          <span
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-border font-serif text-xs font-bold"
                            style={TEXT_COLOR_SWATCH_STYLES[color]}
                          >
                            A
                          </span>
                          <span className="truncate">
                            {isEn ? `${shortName} Text` : `${shortName}色文字`}
                            {noteSuffix}
                          </span>
                        </button>
                      );
                    })}
                    <div className="border-t border-border pt-1">
                      <button
                        type="button"
                        onClick={applyClearColorForeground}
                        data-testid="cloze-studio-clear-fg"
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Eraser className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>{isEn ? 'Clear text color' : '清除文字颜色'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Micro-Popover 4: Heading Picker (H2 / H3 / H4) */}
                {toolbarMenu === 'heading' && (
                  <div
                    data-sk-popover="true"
                    data-testid="cloze-studio-heading-picker"
                    className="absolute right-12 top-full z-30 mt-1 w-40 rounded-xl border border-border-strong bg-surface p-1.5 shadow-lg space-y-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => applyBlockPrefix('h2')}
                      data-testid="cloze-studio-pick-h2"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-subtle cursor-pointer"
                    >
                      <Heading2 className="h-3.5 w-3.5 text-primary" strokeWidth={1.85} />
                      <span>{isEn ? 'Heading 2' : '二级标题 H2'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBlockPrefix('h3')}
                      data-testid="cloze-studio-pick-h3"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
                    >
                      <Heading3 className="h-3.5 w-3.5 text-primary" strokeWidth={1.85} />
                      <span>{isEn ? 'Heading 3' : '三级标题 H3'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBlockPrefix('h4')}
                      data-testid="cloze-studio-pick-h4"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-foreground hover:bg-surface-subtle cursor-pointer"
                    >
                      <Heading4 className="h-3.5 w-3.5 text-primary" strokeWidth={1.85} />
                      <span>{isEn ? 'Heading 4' : '四级标题 H4'}</span>
                    </button>
                  </div>
                )}

                {/* Micro-Popover 5: Visual Row x Column Grid Table Generator */}
                {toolbarMenu === 'table' && (
                  <div
                    data-sk-popover="true"
                    data-testid="cloze-studio-table-picker"
                    className="absolute right-3 top-full z-30 mt-1 rounded-xl border border-border-strong bg-surface p-2.5 shadow-lg space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                      <span>{isEn ? 'Insert Table' : '选择表格行列'}</span>
                      <span className="font-mono text-foreground tabular-nums">
                        {tableHoverGrid.rows} × {tableHoverGrid.cols}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((r) =>
                        [1, 2, 3, 4, 5].map((c) => {
                          const active = r <= tableHoverGrid.rows && c <= tableHoverGrid.cols;
                          return (
                            <button
                              key={`${r}-${c}`}
                              type="button"
                              aria-label={`${r}x${c}`}
                              data-testid={`cloze-studio-table-cell-${r}-${c}`}
                              onMouseEnter={() => setTableHoverGrid({ rows: r, cols: c })}
                              onFocus={() => setTableHoverGrid({ rows: r, cols: c })}
                              onClick={() => insertGridTable(r, c)}
                              className={cn(
                                'h-5 w-5 rounded border transition-colors cursor-pointer',
                                active
                                  ? 'border-primary bg-primary-soft'
                                  : 'border-border bg-surface-subtle hover:border-foreground/40',
                              )}
                            />
                          );
                        }),
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Active Editor Body (`Front` or `Back`) */}
              <div className="flex min-h-0 flex-1 flex-col p-3.5 gap-2">
                {activeEditorTab === 'back' && (
                  <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/50 px-3 py-2">
                    <span className="text-xs font-medium text-foreground">
                      {t('clozeStudio.autoDeriveBack')}
                    </span>
                    <LinearSwitch
                      size="sm"
                      checked={autoDeriveBack}
                      onCheckedChange={setAutoDeriveBack}
                      aria-label={t('clozeStudio.autoDeriveBack')}
                      data-testid="cloze-studio-auto-derive-switch"
                    />
                  </div>
                )}

                {activeEditorTab === 'front' ? (
                  <textarea
                    ref={frontTextareaRef}
                    value={frontMarkdown}
                    onChange={(e) => {
                      const next = e.target.value;
                      pushEditorSnapshot(
                        'front',
                        frontMarkdown,
                        e.target.selectionStart ?? frontMarkdown.length,
                        e.target.selectionEnd ?? frontMarkdown.length,
                        true,
                      );
                      setFrontMarkdown(next);
                    }}
                    onKeyDown={handleEditorKeyDown}
                    placeholder={
                      isEn
                        ? 'Write prompt text and wrap key terms in {{term}} or {{term::hint}}...'
                        : '输入正面题面，划选关键词点击上方「设为挖空」（或使用 {{关键词::提示}}）...'
                    }
                    data-testid="cloze-studio-front-textarea"
                    className="min-h-[140px] flex-1 resize-none rounded-xl border border-border bg-surface-subtle/25 p-3 font-sans text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/25"
                  />
                ) : (
                  <textarea
                    ref={backTextareaRef}
                    value={backMarkdown}
                    onChange={(e) => {
                      const next = e.target.value;
                      pushEditorSnapshot(
                        'back',
                        backMarkdown,
                        e.target.selectionStart ?? backMarkdown.length,
                        e.target.selectionEnd ?? backMarkdown.length,
                        true,
                      );
                      setBackMarkdown(next);
                    }}
                    onKeyDown={handleEditorKeyDown}
                    placeholder={t('clozeStudio.backPlaceholder')}
                    data-testid="cloze-studio-back-textarea"
                    className="min-h-[140px] flex-1 resize-none rounded-xl border border-border bg-surface-subtle/25 p-3 font-sans text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/25"
                  />
                )}

                {/* Bottom Live Syntax Health Guard (`specs/04` §4.2.4) */}
                {!syntaxHealth.healthy && (
                  <button
                    type="button"
                    onClick={handleAutoFixSyntax}
                    data-testid="cloze-studio-syntax-health-fix"
                    className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/35 px-3 py-1.5 text-left text-xs font-medium text-foreground hover:bg-sem-warn-soft/55 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-sem-warn"
                        strokeWidth={1.85}
                      />
                      <span className="truncate">
                        {t('clozeStudio.syntaxHealthWarn', { count: syntaxHealth.issueCount })}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-surface px-2 py-0.5 text-[11px] font-semibold text-primary">
                      <Wand2 className="h-3 w-3" strokeWidth={1.85} />
                      <span>{isEn ? 'Auto-fix' : '一键修复'}</span>
                    </span>
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Bottom Action Bar: Sync-to-Concept-Body Checkbox (or System Revert) + Cancel + Primary Save */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-4 py-3 sm:px-5">
            <div className="min-w-0 flex flex-wrap items-center gap-2">
              {!isEditingSystemCard && resolvedConceptId && (
                <FilterCheckbox
                  size="sm"
                  tone="primary"
                  checked={syncToConceptBody}
                  onChange={setSyncToConceptBody}
                  label={t('clozeStudio.syncToConceptBody')}
                  data-testid="cloze-studio-sync-body-checkbox"
                />
              )}
              {isEditingSystemCard && editingCard && (
                <>
                  <span className="text-[11px] text-muted-foreground">
                    {isEn
                      ? 'System card · Saved as minimal delta patch'
                      : '系统闪卡 · 以最简差异补丁存储，不损复习进度'}
                  </span>
                  {editingCard.contentPatch && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      data-testid="cloze-studio-revert-system-btn"
                      onClick={() => {
                        void revertSystemCardToOriginal(editingCard.id).then(() => {
                          handleClose();
                          showToast(
                            isEn
                              ? 'Restored original course flashcard'
                              : '已还原为课件原版闪卡（复习进度保留）',
                          );
                        });
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {isEn ? 'Restore original' : '还原课件原版'}
                    </Button>
                  )}
                </>
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClose}
                data-testid="cloze-studio-cancel-btn"
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSaving || !frontMarkdown.trim()}
                onClick={() => void handleSave()}
                data-testid="cloze-studio-save-btn"
              >
                {seed?.mode === 'edit'
                  ? t('clozeStudio.saveEdit')
                  : t('clozeStudio.saveCreate')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Post-Save Floating Action Toast (`立即去闪卡查看`) */}
      {savedJumpBanner &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            data-testid="cloze-studio-saved-toast-banner"
            className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border-strong bg-surface px-4 py-2 text-xs font-medium text-foreground shadow-lg"
          >
            <span>{t('clozeStudio.savedToast')}</span>
            <button
              type="button"
              data-testid="cloze-studio-jump-flashcards-btn"
              onClick={() => {
                const targetConcept = savedJumpBanner.conceptId;
                setSavedJumpBanner(null);
                navigate({
                  view: 'flashcards',
                  ...(targetConcept ? { conceptIds: [targetConcept] } : {}),
                  initialScope: 'all',
                });
              }}
              className="rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
            >
              {t('clozeStudio.viewInFlashcards')}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
