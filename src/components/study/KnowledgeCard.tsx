import { useCallback, useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bookmark,
  BookMarked,
  Check,
  ChevronDown,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  FolderPlus,
  History,
  Link2,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareText,
  PenLine,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CompiledConceptBlock, LanguageMode, MasteryStatus } from '@schema/index';
import type { CollectionAccent, ConceptAnnotationRecord } from '@/engine/db';
import {
  REVEAL_CONCEPT_ANNOTATION_EVENT,
  getDefaultCollectionId,
  useStudy,
  type PendingRevealAnnotationPayload,
  type RevealConceptAnnotationDetail,
} from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { stripMarkdownForPreview } from '@/lib/ai-thread-nav';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { MASTERY_LEVELS, MASTERY_STATUS_META, type AssessedMasteryStatus } from '@/lib/mastery';
import {
  IMPORTANCE_TIER_META,
  formatImportanceEvidenceTooltip,
  getConceptImportance,
} from '@/lib/concept-importance';
import { getConceptTopologyNeighborhood } from '@/lib/concept-topology';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { FlagPickerPopover } from './FlagPickerPopover';
import { BilingualContent } from './BilingualContent';
import { cn } from '@/lib/utils';

const EN_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function formatAnnotationTimestamp(iso: string, locale: UiLocale): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (locale === 'en') {
    return `${EN_MONTHS[d.getMonth()]} ${d.getDate()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const COLLECTION_DOT_CLASS: Record<CollectionAccent, string> = {
  primary: 'bg-primary',
  core: 'bg-sem-core',
  warn: 'bg-sem-warn',
  ok: 'bg-sem-ok',
  l4: 'bg-sem-l4',
};

const PRIORITY_META = {
  core: { borderClass: 'border-l-sem-core', badgeVariant: 'core' as const },
  important: { borderClass: 'border-l-sem-warn', badgeVariant: 'warn' as const },
  background: { borderClass: 'border-l-sem-neutral', badgeVariant: 'neutral' as const },
};

function getPriorityLabel(
  priority: CompiledConceptBlock['priority'],
  locale: UiLocale,
): string {
  switch (priority) {
    case 'core':
      return locale === 'en' ? 'Core' : '核心';
    case 'important':
      return locale === 'en' ? 'Important' : '重要';
    case 'background':
    default:
      return locale === 'en' ? 'Background' : '背景';
  }
}

function getFlagLabel(color: FlagColor, locale: UiLocale): string {
  switch (color) {
    case 'red':
      return locale === 'en' ? 'Red flag' : FLAG_META.red.label;
    case 'yellow':
      return locale === 'en' ? 'Yellow flag' : FLAG_META.yellow.label;
    case 'green':
      return locale === 'en' ? 'Green flag' : FLAG_META.green.label;
    case 'blue':
      return locale === 'en' ? 'Blue flag' : FLAG_META.blue.label;
    case 'purple':
      return locale === 'en' ? 'Purple flag' : FLAG_META.purple.label;
  }
}

function getMasteryDesc(status: AssessedMasteryStatus, locale: UiLocale): string {
  switch (status) {
    case 'level_1':
      return locale === 'en'
        ? '1/5 · Unfamiliar (not mastered)'
        : '1分 · 生疏（未掌握）';
    case 'level_2':
      return locale === 'en'
        ? '2/5 · Weak (familiar but error-prone)'
        : '2分 · 较弱（有印象但易错）';
    case 'level_3':
      return locale === 'en'
        ? '3/5 · Moderate (understood but still fuzzy)'
        : '3分 · 一般（理解但尚模糊）';
    case 'level_4':
      return locale === 'en'
        ? '4/5 · Proficient (mostly mastered)'
        : '4分 · 较熟（基本掌握）';
    case 'level_5':
      return locale === 'en'
        ? '5/5 · Mastered (fully mastered & transferable)'
        : '5分 · 精通（完全掌握可迁移）';
  }
}

export function KnowledgeCard({
  concept,
  compact = false,
  inDrawer = false,
  revealAllSignal = 0,
  hideAllSignal = 0,
}: {
  concept: CompiledConceptBlock;
  compact?: boolean;
  inDrawer?: boolean;
  revealAllSignal?: number;
  hideAllSignal?: number;
}) {
  const {
    clozeEnabled,
    languageMode,
    conceptProgress,
    getConceptStatus,
    getConceptNote,
    getConceptAnnotations,
    setConceptMastery,
    setConceptNote,
    markConceptWeakness,
    resolveConceptWeakness,
    updateConceptAnnotation,
    deleteConceptAnnotation,
    activeConceptId,
    setActiveConceptId,
    getConceptFlag,
    setConceptFlag,
    lastUsedFlagColor,
    toggleConceptFlag,
    collections,
    getConceptCollectionIds,
    isConceptCollected,
    toggleConceptInDefaultCollection,
    toggleConceptInCollection,
    createCollection,
    openAiTutor,
    openConceptDrawer,
    activeCourse,
    route,
    navigate,
    showToast,
  } = useStudy();
  const { locale, t, pickText } = useI18n();

  const [localLang, setLocalLang] = useState<LanguageMode | null>(null);
  const [localClozeOverride, setLocalClozeOverride] = useState<boolean | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [handwrittenEditorOpen, setHandwrittenEditorOpen] = useState(false);
  const [highlightedAnnId, setHighlightedAnnId] = useState<string | null>(null);
  const [highlightedNotePanel, setHighlightedNotePanel] = useState(false);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annQuoteDraft, setAnnQuoteDraft] = useState('');
  const [annQuestionDraft, setAnnQuestionDraft] = useState('');
  const [annAnswerDraft, setAnnAnswerDraft] = useState('');
  const [localRevealSig, setLocalRevealSig] = useState(0);
  const [localHideSig, setLocalHideSig] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [flagPickerOpen, setFlagPickerOpen] = useState(false);
  const [importanceDetailOpen, setImportanceDetailOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const notePanelRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const flagWrapRef = useRef<HTMLDivElement | null>(null);
  const importanceWrapRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const collectionPopover = useAnchoredPopover({
    open: pickerOpen,
    onOpenChange: setPickerOpen,
    preferredWidth: 264,
    minWidth: 220,
    estimatedHeight: 270,
    listChromeHeight: 136,
    align: 'end',
  });

  // Reset per-card cloze override whenever the global top-bar switch changes
  useEffect(() => {
    setLocalClozeOverride(null);
  }, [clozeEnabled]);

  // Close popovers on course switch
  useEffect(() => {
    setPickerOpen(false);
    setFlagPickerOpen(false);
    setImportanceDetailOpen(false);
    setEditingAnnId(null);
    setHandwrittenEditorOpen(false);
    setHighlightedAnnId(null);
    setHighlightedNotePanel(false);
  }, [activeCourse.meta.id]);

  // Close importance breakdown popover on outside click (scoped to THIS card's ref so other cards close cleanly) or Escape
  useEffect(() => {
    if (!importanceDetailOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && importanceWrapRef.current?.contains(target)) {
        return;
      }
      setImportanceDetailOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportanceDetailOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [importanceDetailOpen]);

  // Clear pending highlight timer on unmount
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const revealTargetAnnotation = useCallback(
    (annotationId?: string) => {
      setNoteOpen(true);
      setHandwrittenEditorOpen(false);
      setEditingAnnId(null);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      setHighlightedAnnId(annotationId ?? null);
      setHighlightedNotePanel(!annotationId);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedAnnId(null);
        setHighlightedNotePanel(false);
        highlightTimerRef.current = null;
      }, 2600);

      if (!inDrawer) {
        setActiveConceptId(concept.id);
      }

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const shouldScroll =
            !inDrawer || !document.getElementById(`concept-${concept.id}`);
          if (!shouldScroll) return;
          const rootEl = cardRef.current;
          const targetAnnEl =
            annotationId && rootEl
              ? rootEl.querySelector<HTMLElement>(
                  `[data-annotation-id="${annotationId.replace(/"/g, '\\"')}"]`,
                )
              : null;
          const scrollTarget = targetAnnEl ?? notePanelRef.current ?? rootEl;
          scrollTarget?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });
    },
    [concept.id, inDrawer, setActiveConceptId],
  );

  // Listen for live AI-annotation reveal events & consume pending cross-module reveal on mount
  useEffect(() => {
    const consumePendingIfMatched = () => {
      if (inDrawer) return;
      const win = window as unknown as {
        __skPendingRevealAnnotation?: PendingRevealAnnotationPayload;
      };
      const pending = win.__skPendingRevealAnnotation;
      if (!pending || pending.conceptId !== concept.id) return;
      delete win.__skPendingRevealAnnotation;
      if (Date.now() - pending.timestamp <= 8000) {
        revealTargetAnnotation(pending.annotationId);
      }
    };

    consumePendingIfMatched();

    const onReveal = (evt: Event) => {
      const detail = (evt as CustomEvent<RevealConceptAnnotationDetail>).detail;
      if (!detail || detail.conceptId !== concept.id) return;
      if (!inDrawer) {
        const win = window as unknown as {
          __skPendingRevealAnnotation?: PendingRevealAnnotationPayload;
        };
        if (win.__skPendingRevealAnnotation?.conceptId === concept.id) {
          delete win.__skPendingRevealAnnotation;
        }
      }
      revealTargetAnnotation(detail.annotationId);
    };

    window.addEventListener(REVEAL_CONCEPT_ANNOTATION_EVENT, onReveal);
    return () => {
      window.removeEventListener(REVEAL_CONCEPT_ANNOTATION_EVENT, onReveal);
    };
  }, [concept.id, inDrawer, revealTargetAnnotation]);

  // Respond to deterministic ModuleView keyboard workflow events (`f` / `n` / `a`)
  useEffect(() => {
    if (inDrawer) return;
    const onCardAction = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          conceptId?: string;
          action?: 'flag' | 'note' | 'ask';
        }>
      ).detail;
      if (!detail || detail.conceptId !== concept.id) return;

      if (detail.action === 'flag') {
        setPickerOpen(false);
        setFlagPickerOpen((v) => !v);
      } else if (detail.action === 'note') {
        setNoteOpen(true);
        setHandwrittenEditorOpen(true);
        window.requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        });
      } else if (detail.action === 'ask') {
        openAiTutor({
          conceptId: concept.id,
          sourceLabel: pickText(
            { en: concept.titleEn, zh: concept.titleZh },
            concept.titleEn,
          ),
        });
      }
    };
    window.addEventListener('scholarkit:concept-card-action', onCardAction);
    return () => {
      window.removeEventListener('scholarkit:concept-card-action', onCardAction);
    };
  }, [inDrawer, concept.id, concept.titleEn, concept.titleZh, openAiTutor, pickText]);

  // Focus textarea at end of text ONLY when the inline handwritten editor is explicitly open
  useEffect(() => {
    if (!noteOpen || !handwrittenEditorOpen) return;
    const raf = window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [noteOpen, handwrittenEditorOpen]);

  const effectiveLang = localLang ?? languageMode;
  const isMasked = localClozeOverride ?? clozeEnabled;
  const progress = conceptProgress[concept.id];
  const aiAskCount = progress?.aiAskCount ?? 0;
  const activeWeaknessSignals = (progress?.weaknessSignals ?? []).filter(
    (sig) => !sig.resolvedAt,
  );
  const hasActiveWeakness = activeWeaknessSignals.length > 0;
  const status = getConceptStatus(concept.id);
  const note = getConceptNote(concept.id);
  const hasNote = Boolean(note.trim());
  const annotations = getConceptAnnotations(concept.id);
  const annotationCount = annotations.length;
  const totalAnnotationCount = (hasNote ? 1 : 0) + annotationCount;
  const hasAnyPersonalNote = hasNote || annotationCount > 0;
  const isActiveConcept = !inDrawer && activeConceptId === concept.id;
  const flagColor = getConceptFlag(concept.id);
  const flagMeta = flagColor ? FLAG_META[flagColor] : null;
  const flagLabel = flagColor ? getFlagLabel(flagColor, locale) : null;
  const lastUsedFlagLabel = getFlagLabel(lastUsedFlagColor, locale);
  const flagged = flagColor !== null;
  const conceptCollectionIds = getConceptCollectionIds(concept.id);
  const collected = isConceptCollected(concept.id);
  const defaultCollectionId = getDefaultCollectionId(activeCourse.meta.id);
  const inDefaultCollection = conceptCollectionIds.includes(defaultCollectionId);
  const inCustomCollectionsOnly = collected && !inDefaultCollection;
  const prio = PRIORITY_META[concept.priority];
  const prioLabel = getPriorityLabel(concept.priority, locale);
  const importanceRec = getConceptImportance(activeCourse, concept.id);
  const importanceMeta = importanceRec ? IMPORTANCE_TIER_META[importanceRec.tier] : null;
  const importanceTooltip = importanceRec
    ? formatImportanceEvidenceTooltip(importanceRec, locale)
    : undefined;
  const contextRec = activeCourse.concepts[concept.id];
  const noteInputId = `concept-note-${inDrawer ? 'drawer-' : ''}${concept.id}`;
  const conceptDisplayTitle = pickText(
    { en: concept.titleEn, zh: concept.titleZh },
    concept.titleEn,
  );
  const primaryTitle =
    effectiveLang === 'zh'
      ? concept.titleZh || concept.titleEn
      : effectiveLang === 'en'
        ? concept.titleEn || concept.titleZh
        : concept.titleEn || concept.titleZh;
  const secondaryTitle =
    effectiveLang === 'en_zh' || effectiveLang === 'split'
      ? concept.titleZh && concept.titleZh !== primaryTitle
        ? concept.titleZh
        : null
      : null;

  const beginEditAnnotation = (ann: ConceptAnnotationRecord) => {
    setEditingAnnId(ann.id);
    setAnnQuoteDraft(ann.quote ?? '');
    setAnnQuestionDraft(ann.question ?? '');
    setAnnAnswerDraft(ann.answerExcerpt);
  };

  const handleSaveEditedAnnotation = async (e: React.FormEvent, annId: string) => {
    e.preventDefault();
    const cleanedAnswer = annAnswerDraft.trim();
    if (!cleanedAnswer) return;
    await updateConceptAnnotation(concept.id, annId, {
      quote: annQuoteDraft.trim() || undefined,
      question: annQuestionDraft.trim() || undefined,
      answerExcerpt: cleanedAnswer,
    });
    setEditingAnnId(null);
    showToast(locale === 'en' ? 'AI Q&A annotation updated' : '已更新 AI 问答批注');
  };

  const handleDeleteAnnotation = async (annId: string) => {
    await deleteConceptAnnotation(concept.id, annId);
    if (editingAnnId === annId) setEditingAnnId(null);
    showToast(locale === 'en' ? 'AI Q&A annotation deleted' : '已删除 AI 问答批注');
  };

  const handleOpenSourceThread = (threadId: string) => {
    (window as unknown as { __skPendingAiThreadId?: string }).__skPendingAiThreadId = threadId;
    openAiTutor();
    window.dispatchEvent(
      new CustomEvent('scholarkit:open-ai-thread', {
        detail: { threadId },
      }),
    );
  };

  const handleToggleMastery = (target: AssessedMasteryStatus) => {
    const next: MasteryStatus = status === target ? 'unassessed' : target;
    void setConceptMastery(concept.id, next);
    if (next === 'unassessed') {
      showToast(
        locale === 'en'
          ? 'Mastery rating cleared (unassessed)'
          : '已清除熟练度评分（重置为未评估）',
      );
    }
  };

  const handleMainBookmarkClick = () => {
    if (inCustomCollectionsOnly) {
      setFlagPickerOpen(false);
      collectionPopover.reposition();
      setPickerOpen((v) => !v);
      return;
    }
    void toggleConceptInDefaultCollection(concept.id);
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      route.view === 'exam' ||
      (!inDrawer && route.view === 'module')
    ) {
      return;
    }
    if (e.key.toLowerCase() !== 'f') return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        Boolean(target.closest('[data-sk-popover="true"]')))
    ) {
      return;
    }
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(false);
    setFlagPickerOpen((v) => !v);
  };

  const handleQuickCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const created = await createCollection(trimmed, 'primary');
      await toggleConceptInCollection(concept.id, created.id);
      setNewFolderName('');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleToggleNotePanel = () => {
    if (noteOpen) {
      setNoteOpen(false);
      setHandwrittenEditorOpen(false);
      setEditingAnnId(null);
      return;
    }
    setNoteOpen(true);
    setHandwrittenEditorOpen(!hasNote && annotationCount === 0);
  };

  return (
    <article
      ref={cardRef}
      id={inDrawer ? undefined : `concept-${concept.id}`}
      data-concept-id={concept.id}
      data-active-concept={isActiveConcept ? 'true' : undefined}
      tabIndex={-1}
      onPointerDown={() => {
        if (!inDrawer) setActiveConceptId(concept.id);
      }}
      onFocus={() => {
        if (!inDrawer) setActiveConceptId(concept.id);
      }}
      onKeyDown={handleCardKeyDown}
      className={cn(
        '@container group rounded-xl border border-border border-l-[3.5px] bg-surface transition-all focus:outline-none',
        prio.borderClass,
        isActiveConcept && 'ring-2 ring-primary/40 border-primary/45',
        compact || inDrawer ? 'p-4' : 'p-5',
      )}
    >
      {/* Header Row (Container-Aware: stacked in narrow panes/drawer, side-by-side when wide >= 56rem) */}
      <div
        className={cn(
          'flex flex-col gap-2.5',
          !inDrawer && '@[56rem]:flex-row @[56rem]:items-start @[56rem]:justify-between',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {importanceRec && importanceMeta ? (
              <div ref={importanceWrapRef} className="relative inline-flex shrink-0">
                <button
                  type="button"
                  data-testid="concept-importance-badge"
                  data-importance-tier={importanceRec.tier}
                  data-importance-score={importanceRec.score}
                  aria-expanded={importanceDetailOpen}
                  title={importanceTooltip}
                  onClick={() => setImportanceDetailOpen((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight tabular-nums whitespace-nowrap transition-colors cursor-pointer hover:brightness-95',
                    importanceMeta.pillClass,
                  )}
                >
                  <span>{importanceRec.tier}</span>
                  <span aria-hidden="true" className="opacity-60">·</span>
                  <span>{importanceRec.score}</span>
                </button>
                {importanceDetailOpen && (
                  <div
                    data-sk-popover="true"
                    data-testid="concept-importance-popover"
                    className="absolute left-0 top-full z-30 mt-1.5 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-border-strong bg-surface p-3 text-xs shadow-lg space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/75 pb-1.5">
                      <span className="font-semibold text-foreground">
                        {locale === 'en' ? importanceMeta.labelEn : importanceMeta.labelZh}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-primary tabular-nums">
                        {importanceRec.score} / 100
                      </span>
                    </div>
                    <div className="space-y-1 text-[11px] text-muted-foreground tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span>{locale === 'en' ? 'Syllabus & Priority' : '大纲基础权重'}</span>
                        <span className="font-mono text-foreground">
                          {importanceRec.breakdown.basePts}/{importanceRec.breakdown.maxBasePts}
                        </span>
                      </div>
                      {importanceRec.hasExams && (
                        <div className="flex items-center justify-between gap-2">
                          <span>
                            {locale === 'en'
                              ? `Mock Exams (${importanceRec.examQuestionCount}Q · ${importanceRec.examPaperCount}/${importanceRec.examTotalPapers} papers)`
                              : `模拟卷考频（${importanceRec.examQuestionCount}题 · ${importanceRec.examPaperCount}/${importanceRec.examTotalPapers}套）`}
                          </span>
                          <span className="font-mono text-foreground">
                            {importanceRec.breakdown.examPts}/{importanceRec.breakdown.maxExamPts}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          {locale === 'en'
                            ? `Graph Hub (unlocks ${importanceRec.downstreamCount})`
                            : `图谱枢纽（解锁 ${importanceRec.downstreamCount} 项）`}
                        </span>
                        <span className="font-mono text-foreground">
                          {importanceRec.breakdown.topologyPts}/{importanceRec.breakdown.maxTopologyPts}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          {locale === 'en'
                            ? `Pedagogical Density (${importanceRec.compareCount} cmp · ${importanceRec.exampleCount} ex)`
                            : `教学密度（${importanceRec.compareCount}辨析 · ${importanceRec.exampleCount}例题）`}
                        </span>
                        <span className="font-mono text-foreground">
                          {importanceRec.breakdown.depthPts}/{importanceRec.breakdown.maxDepthPts}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Badge variant={prio.badgeVariant} className="shrink-0">
                {prioLabel}
              </Badge>
            )}
            {flagMeta && flagLabel && (
              <span
                data-testid="concept-flagged-badge"
                data-flag-color={flagMeta.color}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap',
                  flagMeta.badgeClass,
                )}
              >
                <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                {flagLabel}
              </span>
            )}
            {aiAskCount > 0 && (
              <span
                data-testid="concept-ai-ask-badge"
                title={
                  locale === 'en'
                    ? `Asked AI Tutor ${aiAskCount} ${aiAskCount === 1 ? 'time' : 'times'} about this concept`
                    : `累计向 AI 助教围绕本知识点提问 ${aiAskCount} 次`
                }
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium leading-tight text-muted-foreground tabular-nums whitespace-nowrap"
              >
                <MessageSquare className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                <span>
                  {locale === 'en'
                    ? `${aiAskCount} ${aiAskCount === 1 ? 'ask' : 'asks'}`
                    : `${aiAskCount} 次提问`}
                </span>
              </span>
            )}
            {hasActiveWeakness && (
              <span
                data-testid="concept-weakness-badge"
                title={activeWeaknessSignals
                  .map((sig) =>
                    sig.source === 'manual'
                      ? locale === 'en'
                        ? 'Manually marked as weak for reinforcement'
                        : '手动标为薄弱待强化'
                      : sig.reason,
                  )
                  .join(locale === 'en' ? '; ' : '；')}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sem-warn/40 bg-sem-warn-soft/55 px-2 py-0.5 text-[11px] font-medium leading-tight text-sem-warn whitespace-nowrap"
              >
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                <span>{locale === 'en' ? 'Needs reinforcement' : '薄弱待强化'}</span>
              </span>
            )}
            {concept.supersededBy && concept.supersededBy.length > 0 && (
              <span
                data-testid="concept-superseded-badge"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sem-core/40 bg-sem-core-soft/50 px-2 py-0.5 text-[11px] font-medium text-sem-core whitespace-nowrap"
              >
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                <span>
                  {locale === 'en'
                    ? `Superseded by ${concept.supersededBy.join(', ')}`
                    : `已被更新方案取代（${concept.supersededBy.join(', ')}）`}
                </span>
              </span>
            )}
            {concept.sourceRef && (() => {
              const rawRef = concept.sourceRef.trim();
              const isExternalUrl = /^https?:\/\//i.test(rawRef);
              const isVsCodeUrl = /^vscode:\/\/file\//i.test(rawRef);
              const isCodePathLine = /^[\w./\\-]+(?:\.[a-z0-9]+):\d+(?::\d+)?$/i.test(rawRef);
              if (isExternalUrl || isVsCodeUrl) {
                return (
                  <a
                    href={rawRef}
                    target={isExternalUrl ? '_blank' : undefined}
                    rel={isExternalUrl ? 'noopener noreferrer' : undefined}
                    data-testid="concept-source-link"
                    className="inline-flex min-w-0 max-w-full items-start gap-1 text-[11px] leading-snug text-primary hover:underline font-mono break-words"
                  >
                    <BookMarked className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>{rawRef}</span>
                  </a>
                );
              }
              if (isCodePathLine) {
                return (
                  <button
                    type="button"
                    data-testid="concept-source-copy"
                    onClick={() => {
                      void navigator.clipboard?.writeText(rawRef).catch(() => undefined);
                      showToast(
                        locale === 'en'
                          ? `Copied source anchor: ${rawRef}`
                          : `已复制源码定位：${rawRef}`,
                      );
                    }}
                    title={locale === 'en' ? 'Click to copy file:line reference' : '点击复制源码 file:line 路径'}
                    className="inline-flex min-w-0 max-w-full items-start gap-1 rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] leading-snug text-primary hover:bg-primary-soft font-mono break-words cursor-pointer"
                  >
                    <BookMarked className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>{rawRef}</span>
                  </button>
                );
              }
              return (
                <span className="inline-flex min-w-0 max-w-full items-start gap-1 text-[11px] leading-snug text-muted-foreground font-mono break-words">
                  <BookMarked className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span>{rawRef}</span>
                </span>
              );
            })()}
            {/* Bidirectional Graph Intelligence: Mastery-Colored Prereqs + Unlocks (Backlinks) + Confusable Peers */}
            {(() => {
              const topo = getConceptTopologyNeighborhood(activeCourse, concept.id, {
                maxAncestorHops: 1,
                maxDescendantHops: 1,
                maxSharedParentSiblings: 3,
                maxSameLayerPeers: 2,
              });
              const unlocks = topo?.directChildren ?? [];
              const confusablePeers = Array.from(
                new Set([
                  ...(topo?.sharedParentSiblings ?? []),
                  ...(topo?.sameLayerPeers ?? []),
                ]),
              ).slice(0, 3);
              if (
                concept.prereqs.length === 0 &&
                unlocks.length === 0 &&
                confusablePeers.length === 0
              ) {
                return null;
              }
              const renderConceptChip = (cid: string, tone: 'prereq' | 'unlock' | 'peer') => {
                const cRec = activeCourse.concepts[cid];
                const st = getConceptStatus(cid);
                const meta = MASTERY_STATUS_META[st];
                const label = cRec
                  ? pickText(
                      { en: cRec.concept.titleEn, zh: cRec.concept.titleZh },
                      cRec.concept.titleEn,
                    )
                  : cid;
                return (
                  <button
                    key={`${tone}-${cid}`}
                    type="button"
                    data-testid={`concept-${tone}-chip-${cid}`}
                    onClick={() => openConceptDrawer(cid, { fromDrawer: inDrawer })}
                    title={`${label} · ${meta.compactBadgeLabel}`}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                      tone === 'prereq'
                        ? 'bg-surface-subtle text-primary hover:bg-primary-soft'
                        : tone === 'unlock'
                          ? 'border border-border bg-surface text-foreground/85 hover:border-primary/45 hover:text-primary'
                          : 'border border-dashed border-sem-warn/45 bg-sem-warn-soft/25 text-foreground/85 hover:bg-sem-warn-soft/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.ringCssVar }}
                    />
                    <Link2 className="h-2.5 w-2.5 shrink-0 opacity-75" strokeWidth={1.75} />
                    <span className="max-w-[10.5rem] truncate">{label}</span>
                  </button>
                );
              };

              return (
                <div
                  data-testid="concept-bidirectional-links"
                  className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5"
                >
                  {concept.prereqs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {t('study.prerequisites')}:
                      </span>
                      {concept.prereqs.map((pid) => renderConceptChip(pid, 'prereq'))}
                    </div>
                  )}
                  {unlocks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {locale === 'en'
                          ? `Unlocks (${unlocks.length}):`
                          : `解锁后续 (${unlocks.length})：`}
                      </span>
                      {unlocks.slice(0, 4).map((uid) => renderConceptChip(uid, 'unlock'))}
                    </div>
                  )}
                  {!compact && confusablePeers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                        {locale === 'en' ? 'Confusable peers:' : '易混近邻：'}
                      </span>
                      {confusablePeers.map((sid) => renderConceptChip(sid, 'peer'))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          <h3 className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[1.06rem] font-semibold tracking-tight text-foreground leading-snug">
            <span>{primaryTitle}</span>
            {secondaryTitle && (
              <span className="text-sm font-normal text-muted-foreground">
                {secondaryTitle}
              </span>
            )}
          </h3>
          {concept.reason && !compact && (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {concept.reason}
            </p>
          )}
          {concept.memoryAnchor && !compact && (
            <div
              data-testid={`concept-memory-anchor-${concept.id}`}
              className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary-soft/25 px-2.5 py-1 text-[11.5px] text-foreground"
            >
              <span className="font-semibold text-primary">
                {locale === 'en' ? 'Memory Anchor:' : '速记口诀：'}
              </span>
              <span>{concept.memoryAnchor}</span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div
          className={cn(
            'no-print flex min-w-0 max-w-full shrink-0 flex-wrap items-center border-t border-border/60 pt-2',
            inDrawer ? 'gap-1' : 'gap-1.5 @[56rem]:border-t-0 @[56rem]:pt-0',
          )}
        >
          {concept.clozeItems.length > 0 && (
            <Button
              variant={isMasked ? 'soft' : 'ghost'}
              size="xs"
              className={cn('whitespace-nowrap', inDrawer && 'px-1.5 text-[11px]')}
              onClick={() => {
                if (isMasked) {
                  setLocalClozeOverride(false);
                  setLocalRevealSig((s) => s + 1);
                } else {
                  setLocalClozeOverride(true);
                  setLocalHideSig((s) => s + 1);
                }
              }}
              title={
                locale === 'en'
                  ? 'Toggle active-recall cloze for this card'
                  : '切换本卡主动回忆挖空'
              }
            >
              {isMasked ? (
                <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              ) : (
                <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              )}
              {isMasked
                ? locale === 'en'
                  ? 'Unmask'
                  : '取消挖空'
                : locale === 'en'
                  ? 'Cloze'
                  : '单卡挖空'}
            </Button>
          )}

          {/* Local Language Quick Toggle */}
          <div
            role="group"
            aria-label={
              locale === 'en' ? 'Card content language' : '单卡正文语言切换'
            }
            className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
          >
            {(['en', 'zh', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setLocalLang(localLang === m ? null : m)}
                title={
                  m === 'en'
                    ? t('topbar.langEn')
                    : m === 'zh'
                      ? t('topbar.langZh')
                      : t('topbar.langSplit')
                }
                className={cn(
                  'rounded px-1.5 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
                  effectiveLang === m
                    ? 'bg-surface text-foreground font-medium shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'en'
                  ? 'EN'
                  : m === 'zh'
                    ? locale === 'en'
                      ? 'ZH'
                      : '中'
                    : locale === 'en'
                      ? 'Split'
                      : '对照'}
              </button>
            ))}
          </div>

          {/* 1–5 Numeric Mastery Scale (higher = better mastery; click active level again to reset) */}
          <div
            role="group"
            aria-label={
              locale === 'en'
                ? 'Mastery rating (1 to 5, higher means stronger mastery)'
                : '熟练度评分（1至5分，越高掌握越好）'
            }
            data-testid="mastery-scale"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
          >
            {!inDrawer && (
              <span className="hidden @[36rem]:inline px-1 text-[10px] font-medium text-muted-foreground whitespace-nowrap">
                {locale === 'en' ? t('study.masteryStatus') : '熟练度'}
              </span>
            )}
            {MASTERY_LEVELS.map((item) => {
              const active = status === item.status;
              const itemDesc = getMasteryDesc(item.status, locale);
              return (
                <button
                  key={item.status}
                  type="button"
                  data-mastery-level={String(item.level)}
                  aria-pressed={active}
                  onClick={() => handleToggleMastery(item.status)}
                  title={
                    active
                      ? locale === 'en'
                        ? `${itemDesc} — click again to clear rating`
                        : `${itemDesc}，再次点击重置为未评估`
                      : locale === 'en'
                        ? `${itemDesc} (click to rate, click again to clear)`
                        : `${itemDesc}（点击标记，再次点击重置）`
                  }
                  className={cn(
                    'inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded border px-1.5 font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
                    active
                      ? item.activeButtonClass
                      : 'border-transparent text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {item.level}
                </button>
              );
            })}
          </div>

          <Button
            variant={noteOpen ? 'soft' : 'ghost'}
            size="icon"
            data-testid="concept-note-toggle"
            aria-expanded={noteOpen}
            className={cn(
              'relative h-7 w-7 shrink-0',
              noteOpen && 'ring-1 ring-primary/40',
              !noteOpen && hasAnyPersonalNote && 'text-primary',
            )}
            onClick={handleToggleNotePanel}
            title={
              noteOpen
                ? locale === 'en'
                  ? 'Collapse personal annotations'
                  : '收起个人批注'
                : hasAnyPersonalNote
                  ? annotationCount > 0
                    ? locale === 'en'
                      ? `Expand personal annotations (${totalAnnotationCount} total)`
                      : `展开查看个人批注（共 ${totalAnnotationCount} 条）`
                    : locale === 'en'
                      ? 'Expand personal annotations'
                      : '展开查看个人批注'
                  : locale === 'en'
                    ? 'Add personal annotation'
                    : '添加个人批注'
            }
            aria-label={
              noteOpen
                ? locale === 'en'
                  ? 'Collapse personal annotations'
                  : '收起个人批注'
                : hasAnyPersonalNote
                  ? locale === 'en'
                    ? 'View personal annotations'
                    : '查看个人批注'
                  : locale === 'en'
                    ? 'Add personal annotation'
                    : '添加个人批注'
            }
          >
            {hasAnyPersonalNote ? (
              <MessageSquareText className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {hasAnyPersonalNote && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary"
              />
            )}
          </Button>

          {/* Pure 5-Color Flag Control (Split-Button on wide cards, single icon trigger inside drawer) */}
          <div ref={flagWrapRef} className="relative inline-flex shrink-0 items-center">
            {inDrawer ? (
              <Button
                variant="ghost"
                size="icon"
                data-testid="concept-flag-toggle"
                aria-pressed={flagged}
                aria-expanded={flagPickerOpen}
                className={cn(
                  'h-7 w-7 shrink-0 border',
                  flagMeta
                    ? flagMeta.badgeClass
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
                onClick={() => {
                  setPickerOpen(false);
                  setFlagPickerOpen((v) => !v);
                }}
                title={
                  flagLabel
                    ? locale === 'en'
                      ? `Current: ${flagLabel} (click to change color or clear, shortcut f)`
                      : `当前${flagLabel}（点击切换颜色或清除，快捷键 f）`
                    : locale === 'en'
                      ? 'Choose flag color (shortcut f)'
                      : '选择旗标颜色（快捷键 f）'
                }
                aria-label={
                  flagLabel
                    ? locale === 'en'
                      ? `Change flag color (current: ${flagLabel})`
                      : `切换旗标颜色（当前${flagLabel}）`
                    : locale === 'en'
                      ? 'Choose flag color'
                      : '选择旗标颜色'
                }
              >
                <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
            ) : (
              <div
                className={cn(
                  'inline-flex h-7 items-center rounded-md border transition-colors',
                  flagMeta
                    ? flagMeta.badgeClass
                    : 'border-border bg-surface-subtle text-muted-foreground',
                )}
              >
                <button
                  type="button"
                  data-testid="concept-flag-toggle"
                  aria-pressed={flagged}
                  onClick={() => void toggleConceptFlag(concept.id)}
                  title={
                    flagLabel
                      ? locale === 'en'
                        ? `Remove ${flagLabel} (press f to change color)`
                        : `取消${flagLabel}（按 f 可换色）`
                      : locale === 'en'
                        ? `Flag with ${lastUsedFlagLabel} (press f for 5 colors)`
                        : `一键标记为${lastUsedFlagLabel}（按 f 可选 5 色）`
                  }
                  aria-label={
                    flagLabel
                      ? locale === 'en'
                        ? `Remove ${flagLabel}`
                        : `取消${flagLabel}`
                      : locale === 'en'
                        ? `Flag with ${lastUsedFlagLabel}`
                        : `标记为${lastUsedFlagLabel}`
                  }
                  className={cn(
                    'inline-flex h-full items-center gap-1 rounded-l-md px-1.5 transition-colors cursor-pointer',
                    flagMeta
                      ? 'hover:opacity-85'
                      : 'hover:bg-surface hover:text-foreground',
                  )}
                >
                  <Flag className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-3.5 w-px',
                    flagMeta ? 'bg-current opacity-25' : 'bg-border',
                  )}
                />
                <button
                  type="button"
                  data-testid="concept-flag-picker"
                  aria-expanded={flagPickerOpen}
                  aria-label={locale === 'en' ? 'Choose 5-color flag' : '选择 5 色旗帜'}
                  title={
                    locale === 'en'
                      ? 'Choose flag color (1–5 / 0, shortcut f)'
                      : '选择旗帜颜色（1–5 / 0，快捷键 f）'
                  }
                  onClick={() => {
                    setPickerOpen(false);
                    setFlagPickerOpen((v) => !v);
                  }}
                  className={cn(
                    'inline-flex h-full items-center justify-center rounded-r-md px-1 transition-colors cursor-pointer',
                    flagMeta
                      ? 'hover:opacity-85'
                      : 'hover:bg-surface hover:text-foreground',
                  )}
                >
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 shrink-0 transition-transform duration-150',
                      flagPickerOpen && 'rotate-180',
                    )}
                    strokeWidth={1.75}
                  />
                </button>
              </div>
            )}

            <FlagPickerPopover
              open={flagPickerOpen}
              onOpenChange={setFlagPickerOpen}
              anchorRef={flagWrapRef}
              currentColor={flagColor}
              onSelect={(color) => void setConceptFlag(concept.id, color)}
            />
          </div>

          {/* Multi-Group Collection Split Control */}
          <div ref={collectionPopover.anchorRef} className="relative inline-flex shrink-0 items-center">
            <div
              className={cn(
                'inline-flex h-7 items-center rounded-md border transition-colors',
                collected
                  ? 'border-primary/35 bg-primary-soft/75 text-primary'
                  : 'border-border bg-surface-subtle text-muted-foreground',
              )}
            >
              <button
                type="button"
                data-testid="concept-bookmark-toggle"
                aria-pressed={collected}
                onClick={handleMainBookmarkClick}
                title={
                  inCustomCollectionsOnly
                    ? locale === 'en'
                      ? 'In custom collections (click to manage folders)'
                      : '已加入自定义收藏夹（点击管理分组）'
                    : inDefaultCollection
                      ? locale === 'en'
                        ? 'Remove from Starred collection'
                        : '移出「重点收藏」'
                      : locale === 'en'
                        ? 'Add to Starred collection'
                        : '一键加入「重点收藏」'
                }
                aria-label={
                  inCustomCollectionsOnly
                    ? locale === 'en'
                      ? 'Manage collection folders'
                      : '管理收藏夹分组'
                    : inDefaultCollection
                      ? locale === 'en'
                        ? 'Remove from Starred collection'
                        : '移出重点收藏'
                      : locale === 'en'
                        ? 'Add to Starred collection'
                        : '加入重点收藏'
                }
                className={cn(
                  'inline-flex h-full items-center gap-1 rounded-l-md px-1.5 transition-colors cursor-pointer',
                  collected
                    ? 'hover:bg-primary/15'
                    : 'hover:bg-surface hover:text-foreground',
                )}
              >
                <Bookmark className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                {conceptCollectionIds.length > 1 && (
                  <span className="font-mono text-[10px] font-semibold leading-none tabular-nums">
                    {conceptCollectionIds.length}
                  </span>
                )}
              </button>
              <span
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-px',
                  collected ? 'bg-primary/25' : 'bg-border',
                )}
              />
              <button
                type="button"
                data-testid="concept-collection-picker"
                aria-expanded={pickerOpen}
                aria-label={
                  locale === 'en' ? 'Choose collection folders' : '选择收藏夹分组'
                }
                title={
                  locale === 'en'
                    ? 'Choose or create collection folders'
                    : '选择或新建收藏夹分组'
                }
                onClick={() => {
                  setFlagPickerOpen(false);
                  collectionPopover.reposition();
                  setPickerOpen((v) => !v);
                }}
                className={cn(
                  'inline-flex h-full items-center justify-center rounded-r-md px-1 transition-colors cursor-pointer',
                  collected
                    ? 'hover:bg-primary/15'
                    : 'hover:bg-surface hover:text-foreground',
                )}
              >
                <ChevronDown
                  className={cn(
                    'h-3 w-3 shrink-0 transition-transform duration-150',
                    pickerOpen && 'rotate-180',
                  )}
                  strokeWidth={1.75}
                />
              </button>
            </div>

            {pickerOpen &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={collectionPopover.popoverRef}
                  {...collectionPopover.popoverProps}
                  data-testid="concept-collection-popover"
                  className="no-print fixed z-[45] rounded-xl border border-border-strong bg-surface p-2.5 text-left text-foreground shadow-xl dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold text-foreground">
                      {locale === 'en' ? 'Add to collections' : '加入收藏夹分组'}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {locale === 'en'
                        ? `${conceptCollectionIds.length}/${collections.length} selected`
                        : `已选 ${conceptCollectionIds.length}/${collections.length}`}
                    </span>
                  </div>

                  <div
                    style={{ maxHeight: collectionPopover.position.listMaxHeight }}
                    className="space-y-1 overflow-y-auto sk-scroll-pane pr-0.5"
                  >
                    {collections.map((col) => {
                      const checked = conceptCollectionIds.includes(col.id);
                      const dotClass = COLLECTION_DOT_CLASS[col.accent ?? 'primary'];
                      const displayColName =
                        col.isDefault && locale === 'en' && /[\u4e00-\u9fff]/.test(col.name)
                          ? 'Starred'
                          : col.name;
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => void toggleConceptInCollection(concept.id, col.id)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer',
                            checked
                              ? 'bg-primary-soft/70 text-primary font-medium'
                              : 'text-foreground/90 hover:bg-surface-subtle',
                          )}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span
                              className={cn(
                                'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border',
                                checked
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border-strong bg-background',
                              )}
                            >
                              {checked && <Check className="h-2.5 w-2.5" strokeWidth={1.75} />}
                            </span>
                            <span
                              aria-hidden="true"
                              className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)}
                            />
                            <span className="truncate">{displayColName}</span>
                            {col.isDefault && (
                              <span className="shrink-0 rounded bg-surface-subtle px-1 py-0.2 text-[9.5px] font-normal text-muted-foreground">
                                {t('common.default')}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                            {col.conceptIds.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={(e) => void handleQuickCreateCollection(e)}
                    className="mt-2 flex items-center gap-1.5 border-t border-border/80 pt-2"
                  >
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder={
                        locale === 'en' ? '+ New collection...' : '+ 新建收藏夹...'
                      }
                      aria-label={
                        locale === 'en' ? 'New collection name' : '新建收藏夹名称'
                      }
                      maxLength={32}
                      className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                    <Button
                      type="submit"
                      size="xs"
                      variant="soft"
                      disabled={!newFolderName.trim() || creatingFolder}
                      className="h-7 shrink-0 px-2"
                      title={
                        locale === 'en'
                          ? 'Create collection and add this concept'
                          : '创建收藏夹并加入当前知识点'
                      }
                      aria-label={
                        locale === 'en' ? 'Create collection' : '创建收藏夹'
                      }
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </Button>
                  </form>

                  {!inDrawer && (
                    <button
                      type="button"
                      onClick={() => {
                        setPickerOpen(false);
                        navigate({ view: 'collections' });
                      }}
                      className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
                    >
                      <FolderPlus className="h-3 w-3" strokeWidth={1.75} />
                      {locale === 'en' ? 'Manage my collections' : '打开我的收藏夹管理'}
                    </button>
                  )}
                </div>,
                document.body,
              )}
          </div>

          {/* Manual Weakness Mark / Resolve Toggle */}
          <Button
            variant="ghost"
            size="icon"
            data-testid="concept-weakness-toggle"
            aria-pressed={hasActiveWeakness}
            className={cn(
              'h-7 w-7 shrink-0 border',
              hasActiveWeakness
                ? 'border-sem-warn/40 bg-sem-warn-soft/55 text-sem-warn hover:bg-sem-warn-soft'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => {
              if (hasActiveWeakness) {
                void resolveConceptWeakness(concept.id);
                showToast(
                  locale === 'en'
                    ? 'Weakness flag cleared for this concept'
                    : '已解除该知识点的薄弱标记',
                );
              } else {
                void markConceptWeakness(concept.id, {
                  source: 'manual',
                  reason:
                    locale === 'en'
                      ? 'Manually marked as weak for reinforcement'
                      : '手动标为薄弱待强化',
                  boostFsrs: true,
                  boostLevel: 2,
                  lowerMasteryTo2: false,
                });
                showToast(
                  locale === 'en'
                    ? 'Added to weak concepts & boosted spaced-review priority'
                    : '已加入薄弱知识点本并提升间隔复习优先级',
                );
              }
            }}
            title={
              hasActiveWeakness
                ? locale === 'en'
                  ? 'Mark as resolved (clear weakness flag)'
                  : '标为已攻克（解除薄弱待强化标记）'
                : locale === 'en'
                  ? 'Mark as weak concept & boost spaced-review priority'
                  : '标为薄弱知识点并提升间隔复习优先级'
            }
            aria-label={
              hasActiveWeakness
                ? locale === 'en'
                  ? 'Clear weakness flag'
                  : '解除薄弱标记'
                : locale === 'en'
                  ? 'Mark as weak concept'
                  : '标为薄弱知识点'
            }
          >
            {hasActiveWeakness ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            )}
          </Button>

          {/* Ask-AI Quick Trigger */}
          <Button
            variant="ghost"
            size="xs"
            data-testid="concept-ask-ai"
            className={cn(
              'h-7 shrink-0 text-primary hover:bg-primary-soft/75 hover:text-primary',
              inDrawer ? 'w-7 px-0' : 'px-1.5',
            )}
            onClick={() =>
              openAiTutor({ conceptId: concept.id, sourceLabel: conceptDisplayTitle })
            }
            title={
              locale === 'en'
                ? 'Ask AI Tutor about this concept'
                : '向 AI 助教提问本知识点'
            }
            aria-label={
              locale === 'en'
                ? 'Ask AI Tutor about this concept'
                : '向 AI 助教提问本知识点'
            }
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            {!inDrawer && (
              <span className="hidden @[40rem]:inline text-[11px]">
                {t('study.askAi')}
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* Unified Personal Annotation Stream (Handwritten Note + AI Q&A Annotations) */}
      {noteOpen && (
        <div
          ref={notePanelRef}
          data-testid="concept-note-editor"
          className={cn(
            'no-print mt-3 rounded-xl border border-border-strong/75 bg-surface-subtle/35 p-3 space-y-2.5 transition-shadow',
            highlightedNotePanel && 'ring-2 ring-primary/45 border-primary/45',
          )}
        >
          {/* Unified Section Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <MessageSquareText
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
              <span className="text-xs font-semibold text-foreground">
                {locale === 'en' ? 'Personal Annotations' : '个人批注'}
              </span>
              {totalAnnotationCount > 0 && (
                <span className="rounded-full border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground tabular-nums">
                  {locale === 'en'
                    ? `${totalAnnotationCount} total`
                    : `共 ${totalAnnotationCount} 条`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {!handwrittenEditorOpen && (
                <button
                  type="button"
                  data-testid="concept-add-handwritten-btn"
                  onClick={() => setHandwrittenEditorOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <PenLine className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  <span>
                    {hasNote
                      ? locale === 'en'
                        ? 'Edit personal note'
                        : '编辑手写批注'
                      : locale === 'en'
                        ? '+ Add personal note'
                        : '+ 添加手写批注'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingAnnId(null);
                  setHandwrittenEditorOpen(false);
                  setNoteOpen(false);
                }}
                className="rounded-md border border-border bg-surface px-2 py-0.5 font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
              >
                {locale === 'en' ? 'Collapse' : '收起'}
              </button>
            </div>
          </div>

          {!hasNote && !handwrittenEditorOpen && annotationCount === 0 && (
            <p className="rounded-lg border border-dashed border-border bg-surface/60 px-3 py-2.5 text-xs text-muted-foreground">
              {locale === 'en'
                ? 'No personal notes or AI Q&A annotations yet.'
                : '暂无个人手写批注或 AI 问答批注。'}
            </p>
          )}

          {/* Unified Handwritten Note Card */}
          {(hasNote || handwrittenEditorOpen) && (
            <div
              data-testid="concept-handwritten-note-card"
              className="rounded-lg border border-border bg-surface p-2.5 text-xs space-y-2 transition-shadow"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-1.5 text-[11px]">
                <label
                  htmlFor={noteInputId}
                  className="inline-flex items-center gap-1.5 font-medium text-foreground"
                >
                  <PenLine className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  <span>{locale === 'en' ? 'Personal Note' : '手写批注'}</span>
                  {handwrittenEditorOpen && (
                    <span className="font-mono text-[10.5px] font-normal text-muted-foreground tabular-nums">
                      {locale === 'en'
                        ? `${note.length} chars · Auto-saved`
                        : `${note.length} 字 · 自动保存`}
                    </span>
                  )}
                </label>
                <div className="flex flex-wrap items-center gap-1">
                  {handwrittenEditorOpen ? (
                    <>
                      {note.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void setConceptNote(concept.id, '')}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                          {locale === 'en' ? 'Clear' : '清空'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setHandwrittenEditorOpen(false)}
                        className="inline-flex items-center gap-0.5 rounded border border-border bg-surface-subtle px-2 py-0.5 font-medium text-foreground hover:bg-surface transition-colors cursor-pointer"
                      >
                        <Check className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        {t('common.done')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setHandwrittenEditorOpen(true)}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void setConceptNote(concept.id, '');
                          setHandwrittenEditorOpen(false);
                        }}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        {t('common.delete')}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {handwrittenEditorOpen ? (
                <textarea
                  ref={textareaRef}
                  id={noteInputId}
                  value={note}
                  onChange={(e) => void setConceptNote(concept.id, e.target.value)}
                  rows={3}
                  placeholder={
                    locale === 'en'
                      ? 'Jot down mnemonics, questions, homework pitfalls, or lecture tips...'
                      : '记录自己的口诀、疑问、作业踩坑或老师课堂补充...'
                  }
                  className="w-full resize-y rounded-md border border-border bg-surface-subtle/40 px-2.5 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              ) : (
                <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground">
                  {note}
                </div>
              )}
            </div>
          )}

          {/* Unified AI Q&A Annotation Cards */}
          {annotationCount > 0 && (
            <div className="space-y-2">
              {annotations.map((ann) => {
                const isEditing = editingAnnId === ann.id;
                const isHighlighted = highlightedAnnId === ann.id;
                return (
                  <div
                    key={ann.id}
                    data-testid="concept-pdf-annotation"
                    data-annotation-id={ann.id}
                    className={cn(
                      'rounded-lg border border-border bg-surface p-2.5 text-xs space-y-2 transition-shadow',
                      isHighlighted && 'ring-2 ring-primary/50 border-primary/50',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-1.5 text-[11px]">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles
                          className="h-3 w-3 shrink-0 text-primary"
                          strokeWidth={1.75}
                        />
                        <span className="font-medium text-foreground">
                          {locale === 'en' ? 'AI Q&A Annotation' : 'AI 问答批注'}
                        </span>
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {formatAnnotationTimestamp(ann.createdAt, locale)}
                        </span>
                      </span>

                      {!isEditing && (
                        <div className="flex flex-wrap items-center gap-1">
                          {ann.sourceThreadId && (
                            <button
                              type="button"
                              data-testid="annotation-open-thread-btn"
                              onClick={() => handleOpenSourceThread(ann.sourceThreadId!)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                              title={
                                locale === 'en'
                                  ? 'Open original conversation in AI Tutor'
                                  : '切换 AI 助教至该条批注对应的原对话'
                              }
                            >
                              <History className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              {locale === 'en' ? 'Source chat' : '回看原对话'}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="annotation-edit-btn"
                            onClick={() => beginEditAnnotation(ann)}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                            {t('common.edit')}
                          </button>
                          <button
                            type="button"
                            data-testid="annotation-delete-btn"
                            onClick={() => void handleDeleteAnnotation(ann.id)}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                            {t('common.delete')}
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <form
                        onSubmit={(e) => void handleSaveEditedAnnotation(e, ann.id)}
                        className="space-y-2"
                      >
                        <div className="space-y-1">
                          <label className="text-[10.5px] font-medium text-muted-foreground">
                            {locale === 'en'
                              ? 'Quoted excerpt (optional)'
                              : '摘录原文（可选）'}
                          </label>
                          <input
                            type="text"
                            value={annQuoteDraft}
                            onChange={(e) => setAnnQuoteDraft(e.target.value)}
                            placeholder={
                              locale === 'en'
                                ? 'Highlighted sentence or definition from the notes...'
                                : '原笔记中划选的句子或定义...'
                            }
                            className="h-7 w-full rounded border border-border bg-surface-subtle/50 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10.5px] font-medium text-muted-foreground">
                            {locale === 'en'
                              ? 'Original question Q (optional)'
                              : '原提问 Q（可选）'}
                          </label>
                          <input
                            type="text"
                            value={annQuestionDraft}
                            onChange={(e) => setAnnQuestionDraft(e.target.value)}
                            placeholder={
                              locale === 'en'
                                ? 'Question asked to the AI Tutor...'
                                : '当时向 AI 助教提出的问题...'
                            }
                            className="h-7 w-full rounded border border-border bg-surface-subtle/50 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10.5px] font-medium text-muted-foreground">
                            {locale === 'en'
                              ? 'AI answer excerpt A (Markdown / $LaTeX$ supported)'
                              : 'AI 解答摘录 A（支持 Markdown / $LaTeX$）'}
                          </label>
                          <textarea
                            rows={3}
                            required
                            value={annAnswerDraft}
                            onChange={(e) => setAnnAnswerDraft(e.target.value)}
                            className="w-full resize-y rounded border border-border bg-surface-subtle/50 px-2 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => setEditingAnnId(null)}
                            className="h-6 px-2 text-[11px]"
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            type="submit"
                            size="xs"
                            variant="outline"
                            disabled={!annAnswerDraft.trim()}
                            className="h-6 border-border-strong px-2.5 text-[11px]"
                          >
                            <Check className="h-3 w-3" strokeWidth={1.75} />
                            {locale === 'en' ? 'Save changes' : '保存修改'}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-2">
                        {ann.quote && (
                          <blockquote className="rounded-r border-l-2 border-border-strong bg-surface-subtle/60 px-2.5 py-1 text-[11.5px] leading-snug text-muted-foreground break-words">
                            {locale === 'en' ? `"${ann.quote}"` : `“${ann.quote}”`}
                          </blockquote>
                        )}

                        {ann.question && (
                          <div className="flex items-baseline gap-1.5 text-xs leading-snug">
                            <span className="shrink-0 rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] font-semibold text-muted-foreground">
                              Q
                            </span>
                            <span className="min-w-0 font-medium text-foreground break-words">
                              {ann.question}
                            </span>
                          </div>
                        )}

                        <div className="min-w-0 overflow-x-auto overflow-y-hidden">
                          <AiMarkdown
                            content={ann.answerExcerpt}
                            className="text-xs leading-relaxed space-y-1.5 text-foreground"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!noteOpen && hasAnyPersonalNote && (
        <button
          type="button"
          data-testid="concept-note-preview"
          onClick={() => {
            setNoteOpen(true);
            setHandwrittenEditorOpen(hasNote && annotationCount === 0);
          }}
          title={
            locale === 'en'
              ? 'Click to expand and edit personal notes & AI Q&A annotations'
              : '点击展开查看与编辑个人批注及 AI 问答批注'
          }
          className="mt-3 flex w-full items-start justify-between gap-2.5 rounded-lg border border-border-strong/70 bg-surface-subtle/40 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-surface-subtle/70 cursor-pointer"
        >
          <span className="flex min-w-0 flex-1 items-start gap-2">
            <MessageSquareText
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
              strokeWidth={1.75}
            />
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="block text-[11px] font-medium text-muted-foreground">
                {hasNote && annotationCount > 0
                  ? locale === 'en'
                    ? `Annotations · Note + ${annotationCount} AI Q&A`
                    : `个人批注 · 手写 + ${annotationCount} 条 AI 问答`
                  : annotationCount > 0
                    ? locale === 'en'
                      ? `Annotations · ${annotationCount} AI Q&A`
                      : `个人批注 · ${annotationCount} 条 AI 问答`
                    : locale === 'en'
                      ? 'Annotations · Personal note'
                      : '个人批注 · 手写批注'}
              </span>
              <span className="line-clamp-2 break-words text-xs leading-relaxed text-foreground/90">
                {hasNote
                  ? note.trim()
                  : (() => {
                      const latest = annotations[annotations.length - 1];
                      if (!latest) return '';
                      const cleanExcerpt = stripMarkdownForPreview(latest.answerExcerpt, 160);
                      return latest.question
                        ? `Q: ${latest.question} — ${cleanExcerpt}`
                        : cleanExcerpt;
                    })()}
              </span>
            </span>
          </span>
          <span className="no-print shrink-0 text-[11px] font-medium text-muted-foreground">
            {locale === 'en' ? 'Expand' : '展开'}
          </span>
        </button>
      )}

      {/* Bilingual Body */}
      <div className="mt-3.5">
        <BilingualContent
          enHtml={concept.enHtml}
          zhHtml={concept.zhHtml}
          splitRows={concept.splitRows}
          effectiveLang={effectiveLang}
          masked={isMasked}
          revealSignal={revealAllSignal + localRevealSig}
          hideSignal={hideAllSignal + localHideSig}
          showColumnHeaders
          zhToggleLabel={
            locale === 'en'
              ? 'Show Chinese translation (Ctrl+F searchable)'
              : '展开中文精准译文（Ctrl+F 仍可直接检索）'
          }
          zhCollapseLabel={
            locale === 'en' ? 'Hide Chinese translation' : '收起中文精准译文'
          }
        />
      </div>

      {/* Footer Quick Links */}
      {contextRec && contextRec.relatedQuestionIds.length > 0 && !inDrawer && (
        <div className="mt-3.5 border-t border-border/70 pt-3">
          <div className="no-print flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              {locale === 'en' ? 'Related practice questions:' : '关联练习题：'}
            </span>
            {contextRec.relatedQuestionIds.map((ref) => {
              const [examId, qId] = ref.split(':');
              return (
                <button
                  key={ref}
                  type="button"
                  onClick={() => navigate({ view: 'exam', examId, questionId: qId })}
                  className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
                >
                  {qId.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
