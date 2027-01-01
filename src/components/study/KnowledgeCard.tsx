import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bookmark,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  FolderPlus,
  Link2,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CompiledConceptBlock, LanguageMode, MasteryStatus } from '@schema/index';
import type { CollectionAccent } from '@/engine/db';
import {
  ENSURE_CARD_LANG_EVENT,
  REVEAL_CONCEPT_ANNOTATION_EVENT,
  ensureCardShowsLang,
  getDefaultCollectionId,
  useColorLegends,
  useInlineClozes,
  useStudy,
  useToast,
  type CustomInlineClozeRecord,
  type EnsureCardLangDetail,
  type PendingRevealAnnotationPayload,
  type RevealConceptAnnotationDetail,
} from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalLangOverrideControl } from '@/components/ui/local-lang-override';
import { MasteryRatingStrip } from '@/components/ui/mastery-rating-strip';
import { VerticalActionRail, type VerticalActionRailItem } from '@/components/ui/vertical-action-rail';
import { stripMarkdownForPreview } from '@/lib/ai-thread-nav';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META } from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { MASTERY_STATUS_META, type AssessedMasteryStatus } from '@/lib/mastery';
import {
  IMPORTANCE_TIER_META,
  formatImportanceEvidenceTooltip,
  getConceptImportance,
} from '@/lib/concept-importance';
import { getConceptTopologyNeighborhood } from '@/lib/concept-topology';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import {
  isShortcutBlockedTarget,
  matchFlagShortcutAction,
  matchesShortcutAction,
  useShortcutBindings,
} from '@/lib/shortcuts';
import { HIGHLIGHT_COLOR_STYLES } from '@/lib/text-highlights';
import { clearClozePulse, pulseClozeInDom } from '@/lib/text-decorations';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { FlagPickerPopover, notifyFlagFeedback } from './FlagPickerPopover';
import { BilingualContent } from './BilingualContent';
import { cn } from '@/lib/utils';

const EMPTY_CONCEPT_CUSTOM_CLOZES: readonly CustomInlineClozeRecord[] = [];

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

interface RelationChipRowProps {
  groupKey: 'prereq' | 'unlock' | 'peer';
  label: string;
  ids: readonly string[];
  locale: UiLocale;
  renderChip: (cid: string, keyPrefix?: string) => React.ReactNode;
}

/**
 * Independent single-category relation row that only renders a collapse toggle
 * when its chips actually wrap onto > 2 visual lines in the current container width.
 */
function RelationChipRow({
  groupKey,
  label,
  ids,
  locale,
  renderChip,
}: RelationChipRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState<number | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);

  const measureOverflow = useCallback(() => {
    const el = measureRef.current;
    if (!el || el.offsetWidth === 0 || ids.length <= 1) {
      setVisibleLimit(null);
      return;
    }
    const children = Array.from(el.children) as HTMLElement[];
    if (children.length === 0) {
      setVisibleLimit(null);
      return;
    }
    const rowTops: number[] = [];
    const childRows: number[] = [];
    for (const child of children) {
      const top = child.offsetTop;
      let rowIdx = rowTops.findIndex((t) => Math.abs(t - top) <= 4);
      if (rowIdx === -1) {
        rowIdx = rowTops.length;
        rowTops.push(top);
      }
      childRows.push(rowIdx);
    }
    if (rowTops.length <= 2) {
      setVisibleLimit(null);
      return;
    }
    // Find last chip on visual row 2 (index 1), then ensure room for the trailing toggle button (~116px)
    let cutoff = 0;
    for (let i = 0; i < childRows.length; i++) {
      if (childRows[i] <= 1) cutoff = i + 1;
      else break;
    }
    const containerWidth = el.clientWidth;
    const toggleReservePx = 116;
    while (cutoff > 1 && childRows[cutoff - 1] === 1) {
      const chip = children[cutoff - 1];
      const chipRight = chip.offsetLeft + chip.offsetWidth;
      if (chipRight + toggleReservePx <= containerWidth) break;
      cutoff -= 1;
    }
    setVisibleLimit(Math.max(1, Math.min(cutoff, ids.length - 1)));
  }, [ids]);

  useLayoutEffect(() => {
    measureOverflow();
    const el = measureRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureOverflow());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureOverflow]);

  useEffect(() => {
    setExpanded(false);
  }, [ids.length]);

  const isOverflowing = visibleLimit !== null && visibleLimit < ids.length;
  const shownIds = isOverflowing && !expanded ? ids.slice(0, visibleLimit) : ids;
  const hiddenCount = isOverflowing ? ids.length - visibleLimit : 0;

  return (
    <div
      data-testid={`concept-relation-group-${groupKey}`}
      className="flex items-start gap-2"
    >
      <span className="shrink-0 leading-[22px] text-[11px] text-muted-foreground whitespace-nowrap">
        {label}
      </span>
      <div className="relative min-w-0 flex-1">
        {/* Hidden same-width mirror for accurate, flicker-free >2-row overflow detection */}
        <div
          ref={measureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-x-0 top-0 flex flex-wrap items-center gap-1.5"
        >
          {ids.map((cid) => (
            <span key={`m-${cid}`} className="inline-flex">
              {renderChip(cid, `measure-${groupKey}`)}
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {shownIds.map((cid) => renderChip(cid, groupKey))}
          {isOverflowing && (
            <button
              type="button"
              data-testid="concept-links-toggle-btn"
              data-relation-group={groupKey}
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/75 px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
            >
              {expanded ? (
                <>
                  <span>{locale === 'en' ? 'Collapse' : '收起'}</span>
                  <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                </>
              ) : (
                <>
                  <span>
                    {locale === 'en'
                      ? `Show ${hiddenCount} more`
                      : `展开其余 ${hiddenCount} 项`}
                  </span>
                  <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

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
    markConceptWeakness,
    resolveConceptWeakness,
    activeConceptId,
    setActiveConceptId,
    getConceptFlag,
    setConceptFlag,
    lastUsedFlagColor,
    collections,
    fsrsCards,
    getConceptCollectionIds,
    isConceptCollected,
    toggleConceptInDefaultCollection,
    toggleConceptInCollection,
    createCollection,
    openAiTutor,
    openConceptDrawer,
    openQuestionDrawer,
    openConceptAnnotationsDrawer,
    activeCourse,
    route,
    navigate,
    showToast,
  } = useStudy();
  const { colorLegends } = useColorLegends();
  const {
    customClozesByConcept,
    isSystemClozeSuppressed,
    toggleSystemClozeSuppressed,
    removeCustomInlineCloze,
    openClozeStudio,
  } = useInlineClozes();
  const { clearToast } = useToast();
  const { bindings: shortcutBindings } = useShortcutBindings();
  const { locale, t, pickText } = useI18n();
  const clozeManagerLayerId = useId();

  const [localLang, setLocalLang] = useState<LanguageMode | null>(null);
  const [zhExpandSignal, setZhExpandSignal] = useState(0);
  const [localClozeOverride, setLocalClozeOverride] = useState<boolean | null>(null);
  const [localRevealSig, setLocalRevealSig] = useState(0);
  const [localHideSig, setLocalHideSig] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [flagPickerOpen, setFlagPickerOpen] = useState(false);
  const [clozeManagerOpen, setClozeManagerOpen] = useState(false);
  const [hoveredClozeKey, setHoveredClozeKey] = useState<string | null>(null);
  const [removedDefaultsExpanded, setRemovedDefaultsExpanded] = useState(false);
  const [alsoDeleteLinkedCard, setAlsoDeleteLinkedCard] = useState(false);
  const [importanceDetailOpen, setImportanceDetailOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const flagWrapRef = useRef<HTMLDivElement | null>(null);
  const clozeManageAnchorRef = useRef<HTMLDivElement | null>(null);
  const importanceWrapRef = useRef<HTMLDivElement | null>(null);

  const clozeManagerPopover = useStackedAnchoredPopover({
    open: clozeManagerOpen,
    onOpenChange: setClozeManagerOpen,
    layerId: `card-cloze-manager-${clozeManagerLayerId}`,
    anchorRef: clozeManageAnchorRef,
    preferredWidth: 320,
    minWidth: 268,
    estimatedHeight: 310,
    maxHeightCap: 420,
    align: 'end',
    margin: 8,
  });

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
    setClozeManagerOpen(false);
    setAlsoDeleteLinkedCard(false);
    setImportanceDetailOpen(false);
  }, [activeCourse.meta.id, concept.id]);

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

  // Route ALL annotation reveal requests cleanly to the unified 3-tab ContextDrawer (v4.5 T6 §6.2)
  const revealTargetAnnotation = useCallback(
    (annotationId?: string) => {
      if (!inDrawer) {
        setActiveConceptId(concept.id);
      }
      openConceptAnnotationsDrawer(concept.id, {
        annotationId,
        fromContextDrawer: inDrawer,
      });
    },
    [concept.id, inDrawer, openConceptAnnotationsDrawer, setActiveConceptId],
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

  // Listen for local single-card bilingual reveal requests from ConceptAnnotationsPanel (v4.5 §6.5)
  useEffect(() => {
    const onEnsureLang = (evt: Event) => {
      const detail = (evt as CustomEvent<EnsureCardLangDetail>).detail;
      if (!detail || detail.conceptId !== concept.id) return;
      const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;
      setLocalLang(isNarrow ? 'en_zh' : 'split');
      if (detail.targetLang === 'zh') {
        setZhExpandSignal((n) => n + 1);
      }
    };
    window.addEventListener(ENSURE_CARD_LANG_EVENT, onEnsureLang);
    return () => window.removeEventListener(ENSURE_CARD_LANG_EVENT, onEnsureLang);
  }, [concept.id]);

  // Respond to deterministic ModuleView keyboard workflow events (`Shift+F` / `n` / `a`)
  useEffect(() => {
    if (inDrawer) return;
    const onCardAction = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          conceptId?: string;
          action?: 'flag' | 'flag-picker' | 'note' | 'ask';
        }>
      ).detail;
      if (!detail || detail.conceptId !== concept.id) return;

      if (detail.action === 'flag' || detail.action === 'flag-picker') {
        setPickerOpen(false);
        setFlagPickerOpen((v) => !v);
      } else if (detail.action === 'note') {
        openConceptAnnotationsDrawer(concept.id, { fromContextDrawer: false });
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
  }, [inDrawer, concept.id, concept.titleEn, concept.titleZh, openAiTutor, openConceptAnnotationsDrawer, pickText]);

  const effectiveLang = localLang ?? languageMode;
  const conceptCustomClozes = customClozesByConcept.get(concept.id) ?? EMPTY_CONCEPT_CUSTOM_CLOZES;
  const unsuppressedSystemClozes = concept.clozeItems.filter(
    (item) => !isSystemClozeSuppressed(item.id),
  );
  const unsuppressedSystemClozeCount = unsuppressedSystemClozes.length;
  const activeClozeTotal = unsuppressedSystemClozeCount + conceptCustomClozes.length;
  const visibleActiveClozeCount =
    effectiveLang === 'en' || effectiveLang === 'zh'
      ? unsuppressedSystemClozes.filter((item) => item.lang === effectiveLang).length +
        conceptCustomClozes.filter((item) => item.lang === effectiveLang).length
      : activeClozeTotal;
  const totalManageableClozes = concept.clozeItems.length + conceptCustomClozes.length;
  const hasLinkedFlashcardCloze = conceptCustomClozes.some((item) => Boolean(item.linkedCardId));
  const isMasked = activeClozeTotal > 0 ? (localClozeOverride ?? clozeEnabled) : false;

  useEffect(() => {
    if (!clozeManagerOpen) {
      setHoveredClozeKey(null);
      clearClozePulse();
    }
    return () => {
      clearClozePulse();
    };
  }, [clozeManagerOpen]);

  const handleClozeManagerRowHover = useCallback(
    (kind: 'system' | 'custom', clozeId: string, lang: 'en' | 'zh' | 'neutral') => {
      const key = `${kind}:${clozeId}`;
      setHoveredClozeKey(key);
      if (!pulseClozeInDom(kind, clozeId, { conceptId: concept.id, scrollIntoView: true })) {
        if (lang === 'en' || lang === 'zh') {
          ensureCardShowsLang(concept.id, lang);
          window.requestAnimationFrame(() => {
            pulseClozeInDom(kind, clozeId, { conceptId: concept.id, scrollIntoView: true });
          });
        }
      }
    },
    [concept.id],
  );

  const handleClozeManagerRowLeave = useCallback(() => {
    setHoveredClozeKey(null);
    clearClozePulse();
  }, []);

  const progress = conceptProgress[concept.id];
  const aiAskCount = progress?.aiAskCount ?? 0;
  const activeWeaknessSignals = (progress?.weaknessSignals ?? []).filter(
    (sig) => !sig.resolvedAt,
  );
  const hasActiveWeakness = activeWeaknessSignals.length > 0;
  const status = getConceptStatus(concept.id);
  const note = getConceptNote(concept.id);
  const annotations = getConceptAnnotations(concept.id);
  const annotationCount = annotations.length;
  const hasUnmigratedLegacyNote =
    Boolean(note.trim()) &&
    !annotations.some((a) => a.id === `legacy-note:${activeCourse.meta.id}:${concept.id}`);
  const totalAnnotationCount = annotationCount + (hasUnmigratedLegacyNote ? 1 : 0);
  const hasAnyPersonalNote = totalAnnotationCount > 0;
  const isActiveConcept = !inDrawer && activeConceptId === concept.id;
  const flagColor = getConceptFlag(concept.id);
  const flagMeta = flagColor ? FLAG_META[flagColor] : null;
  const flagLabel = flagColor
    ? formatStudyColorTooltip('flag', flagColor, colorLegends, locale)
    : null;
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

  // Clean shortcut routing via central registry for non-module contexts (e.g. drawer or collections)
  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (route.view === 'exam' || (!inDrawer && route.view === 'module')) {
      return;
    }
    if (isShortcutBlockedTarget(e.nativeEvent, { allowInDrawer: inDrawer })) {
      return;
    }

    const directFlagColor = matchFlagShortcutAction(e.nativeEvent, 'module', shortcutBindings);
    if (directFlagColor) {
      e.preventDefault();
      e.stopPropagation();
      const nextColor = flagColor === directFlagColor ? null : directFlagColor;
      void setConceptFlag(concept.id, nextColor);
      notifyFlagFeedback(flagColor, nextColor, { locale, showToast, clearToast });
      return;
    }

    if (matchesShortcutAction(e.nativeEvent, 'card-flag-picker', shortcutBindings)) {
      e.preventDefault();
      e.stopPropagation();
      setPickerOpen(false);
      setFlagPickerOpen((v) => !v);
      return;
    }

    if (matchesShortcutAction(e.nativeEvent, 'card-flag', shortcutBindings)) {
      e.preventDefault();
      e.stopPropagation();
      const nextColor = flagColor ? null : (lastUsedFlagColor ?? 'red');
      void setConceptFlag(concept.id, nextColor);
      notifyFlagFeedback(flagColor, nextColor, { locale, showToast, clearToast });
    }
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
    openConceptAnnotationsDrawer(concept.id, { fromContextDrawer: inDrawer });
  };

  const handleToggleWeaknessAction = () => {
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
  };

  const railItems: VerticalActionRailItem[] = [
    {
      id: 'flag',
      icon: <Flag className={cn('h-4 w-4', flagMeta?.textClass)} strokeWidth={1.75} />,
      label: locale === 'en' ? 'Flag' : '标旗',
      title: flagLabel
        ? `${locale === 'en' ? `Current: ${flagLabel}` : `当前：${flagLabel}`} · ${t('flags.buttonTooltip')}`
        : t('flags.buttonTooltip'),
      active: flagged,
      activeClassName: flagMeta ? flagMeta.badgeClass : undefined,
      ariaExpanded: flagPickerOpen,
      testId: 'concept-flag-toggle',
      onClick: (e) => {
        e.stopPropagation();
        setPickerOpen(false);
        setClozeManagerOpen(false);
        setFlagPickerOpen((v) => !v);
      },
    },
    {
      id: 'bookmark',
      icon: <Bookmark className="h-4 w-4" strokeWidth={1.75} />,
      label: locale === 'en' ? 'Save' : '收藏',
      title: collected
        ? locale === 'en'
          ? 'Manage collection folders'
          : '管理收藏夹分组'
        : locale === 'en'
          ? 'Add to collection folders'
          : '加入收藏夹',
      active: collected,
      badgeCount: conceptCollectionIds.length > 1 ? conceptCollectionIds.length : undefined,
      ariaExpanded: pickerOpen,
      testId: 'concept-bookmark-toggle',
      onClick: (e) => {
        e.stopPropagation();
        setFlagPickerOpen(false);
        if (collections.length <= 1) {
          handleMainBookmarkClick();
        } else {
          collectionPopover.reposition();
          setPickerOpen((v) => !v);
        }
      },
    },
    {
      id: 'annotations',
      icon: hasAnyPersonalNote ? (
        <MessageSquareText className="h-4 w-4" strokeWidth={1.75} />
      ) : (
        <MessageSquarePlus className="h-4 w-4" strokeWidth={1.75} />
      ),
      label: locale === 'en' ? 'Notes' : '批注',
      title:
        locale === 'en'
          ? `Open annotations drawer (${totalAnnotationCount})`
          : `打开右侧批注抽屉（共 ${totalAnnotationCount} 条，快捷键 n）`,
      active: hasAnyPersonalNote,
      badgeCount: totalAnnotationCount > 0 ? totalAnnotationCount : undefined,
      testId: 'concept-note-toggle',
      onClick: (e) => {
        e.stopPropagation();
        handleToggleNotePanel();
      },
    },
    {
      id: 'weakness',
      icon: hasActiveWeakness ? (
        <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
      ) : (
        <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
      ),
      label: locale === 'en' ? 'Weak' : '薄弱',
      title: hasActiveWeakness
        ? locale === 'en'
          ? 'Clear weakness flag'
          : '解除薄弱标记'
        : locale === 'en'
          ? 'Mark as weak concept & boost review priority'
          : '标为薄弱待强化并提高复习优先级',
      active: hasActiveWeakness,
      activeClassName: 'border border-sem-warn/40 bg-sem-warn-soft/65 text-sem-warn font-semibold',
      testId: 'concept-weakness-toggle',
      onClick: (e) => {
        e.stopPropagation();
        handleToggleWeaknessAction();
      },
    },
    {
      id: 'ask-ai',
      icon: <Sparkles className="h-4 w-4" strokeWidth={1.75} />,
      label: locale === 'en' ? 'AI' : '问AI',
      title:
        locale === 'en'
          ? 'Ask AI Tutor about this concept'
          : '向 AI 助教提问本知识点（快捷键 a）',
      activeClassName: 'bg-primary-soft text-primary',
      testId: 'concept-ask-ai',
      onClick: (e) => {
        e.stopPropagation();
        openAiTutor({ conceptId: concept.id, sourceLabel: conceptDisplayTitle });
      },
    },
  ];

  const displayMnemonic = progress?.userMnemonic || concept.memoryAnchor;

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
      {/* 3-Layer Full-Width Semantic Header (Layer 1: Meta + Controls, Layer 2: Full-Width Title/Reason/Mnemonic, Layer 3: Full-Width Bidirectional Links) */}
      <div className="space-y-2.5">
        {/* Layer 1 · Single-Row Compact Metadata & Right Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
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
                    'inline-flex min-h-5 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none tabular-nums whitespace-nowrap transition-colors cursor-pointer hover:brightness-95',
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
              <Badge variant={prio.badgeVariant} size="compact" className="shrink-0">
                {prioLabel}
              </Badge>
            )}
            {flagMeta && flagLabel && (
              <span
                data-testid="concept-flagged-badge"
                data-flag-color={flagMeta.color}
                title={flagLabel}
                className={cn(
                  'inline-flex min-h-5 shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap',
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
                className="inline-flex min-h-5 shrink-0 items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium leading-none text-muted-foreground tabular-nums whitespace-nowrap"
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
                className="inline-flex min-h-5 shrink-0 items-center gap-1 rounded-full border border-sem-warn/40 bg-sem-warn-soft/55 px-2 py-0.5 text-[11px] font-medium leading-none text-sem-warn whitespace-nowrap"
              >
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                <span>{locale === 'en' ? 'Needs reinforcement' : '薄弱待强化'}</span>
              </span>
            )}
            {concept.supersededBy && concept.supersededBy.length > 0 && (
              <span
                data-testid="concept-superseded-badge"
                className="inline-flex min-h-5 shrink-0 items-center gap-1 rounded-full border border-sem-core/40 bg-sem-core-soft/50 px-2 py-0.5 text-[11px] font-medium leading-none text-sem-core whitespace-nowrap"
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
                    title={rawRef}
                    className="inline-flex min-w-0 max-w-[11rem] items-center gap-1 text-[11px] leading-snug text-primary hover:underline font-mono"
                  >
                    <BookMarked className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{rawRef}</span>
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
                    title={
                      locale === 'en'
                        ? `${rawRef} — click to copy file:line reference`
                        : `${rawRef}（点击复制源码 file:line 路径）`
                    }
                    className="inline-flex min-w-0 max-w-[11rem] items-center gap-1 rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] leading-snug text-primary hover:bg-primary-soft font-mono cursor-pointer"
                  >
                    <BookMarked className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{rawRef}</span>
                  </button>
                );
              }
              return (
                <span
                  data-testid="concept-source-text"
                  title={rawRef}
                  className="inline-flex min-w-0 max-w-[11rem] items-center gap-1 text-[11px] leading-snug text-muted-foreground font-mono"
                >
                  <BookMarked className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{rawRef}</span>
                </span>
              );
            })()}
          </div>

          {/* Right Streamlined Controls: Cloze + Language + 1–5 Mastery (Popover anchors detached from flex gap flow) */}
          <div
            className={cn(
              'no-print relative flex min-w-0 max-w-full shrink-0 flex-wrap items-center',
              inDrawer
                ? 'w-full gap-1 border-t border-border/60 pt-2'
                : 'w-full gap-1.5 border-t border-border/60 pt-2 @[42rem]:ml-auto @[42rem]:w-auto @[42rem]:border-t-0 @[42rem]:pt-0',
            )}
          >
            {totalManageableClozes > 0 && (
              <div
                ref={clozeManageAnchorRef}
                data-testid="concept-cloze-control-group"
                className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle overflow-hidden text-[11px]"
              >
                {activeClozeTotal > 0 && (
                  <button
                    type="button"
                    data-testid="concept-cloze-toggle"
                    aria-pressed={isMasked}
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
                      visibleActiveClozeCount !== activeClozeTotal
                        ? locale === 'en'
                          ? `Toggle active-recall cloze (${visibleActiveClozeCount} visible in current language · ${activeClozeTotal} total)`
                          : `切换本卡主动回忆挖空（当前语种可见 ${visibleActiveClozeCount} 处 · 双语共 ${activeClozeTotal} 处）`
                        : locale === 'en'
                          ? 'Toggle active-recall cloze for this card'
                          : '切换本卡主动回忆挖空'
                    }
                    className={cn(
                      'inline-flex h-6 items-center gap-1 px-2 font-medium whitespace-nowrap transition-colors cursor-pointer',
                      isMasked
                        ? 'bg-primary-soft text-primary'
                        : 'text-foreground/90 hover:bg-surface hover:text-foreground',
                      inDrawer && 'px-1.5 text-[11px]',
                    )}
                  >
                    {isMasked ? (
                      <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <span>
                      {isMasked
                        ? locale === 'en'
                          ? `Unmask ${visibleActiveClozeCount}`
                          : `取消挖空 ${visibleActiveClozeCount}`
                        : locale === 'en'
                          ? `Cloze ${visibleActiveClozeCount}`
                          : `单卡挖空 ${visibleActiveClozeCount}`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="concept-cloze-manage-trigger"
                  aria-expanded={clozeManagerOpen}
                  aria-haspopup="dialog"
                  onClick={() => {
                    setPickerOpen(false);
                    setFlagPickerOpen(false);
                    setClozeManagerOpen((v) => !v);
                  }}
                  title={
                    locale === 'en'
                      ? 'Manage default & custom clozes on this card'
                      : '管理本卡课件默认挖空与个人新建挖空'
                  }
                  className={cn(
                    'inline-flex h-6 items-center gap-1 px-2 font-medium whitespace-nowrap transition-colors cursor-pointer',
                    activeClozeTotal > 0 && 'border-l border-border/80',
                    clozeManagerOpen
                      ? 'bg-surface text-primary'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  <SlidersHorizontal className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span>
                    {activeClozeTotal > 0
                      ? locale === 'en'
                        ? 'Manage'
                        : '管理'
                      : locale === 'en'
                        ? `Hidden (${concept.clozeItems.length}) · Manage`
                        : `默认挖空已隐藏 (${concept.clozeItems.length}) · 管理`}
                  </span>
                </button>
              </div>
            )}

            {/* Local Language Quick Toggle (shared LocalLangOverrideControl) */}
            <LocalLangOverrideControl
              localLang={localLang}
              effectiveLang={effectiveLang}
              onChange={setLocalLang}
            />

            {/* 1–5 Numeric Mastery Scale (shared MasteryRatingStrip primitive) */}
            <MasteryRatingStrip
              value={status}
              onSelect={(next) => handleToggleMastery(next as AssessedMasteryStatus)}
              showPrefixLabel={!inDrawer}
              prefixLabel={locale === 'en' ? t('study.masteryStatus') : '熟练度'}
              prefixResponsiveClass="hidden @[36rem]:inline"
              data-testid="mastery-scale"
            />

            {/* Anchors for FlagPickerPopover & Collection Folder Popover detached from flex gap flow */}
            <div
              ref={flagWrapRef}
              className="pointer-events-none absolute right-0 top-full h-0 w-0"
            >
              <FlagPickerPopover
                open={flagPickerOpen}
                onOpenChange={setFlagPickerOpen}
                anchorRef={flagWrapRef}
                currentColor={flagColor}
                onSelect={(color) => void setConceptFlag(concept.id, color)}
              />
            </div>

            {clozeManagerOpen &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={clozeManagerPopover.popoverRef}
                  data-sk-popover="true"
                  data-sk-modal-keys="true"
                  role="dialog"
                  aria-label={
                    locale === 'en' ? 'Manage card clozes' : '单卡挖空管理'
                  }
                  data-testid="concept-cloze-manager-popover"
                  style={{
                    left: clozeManagerPopover.position.left,
                    top: clozeManagerPopover.position.top,
                    bottom: clozeManagerPopover.position.bottom,
                    width: clozeManagerPopover.position.width,
                  }}
                  className={cn(
                    'no-print fixed z-[var(--z-nested-popover)] flex max-h-[min(76dvh,440px)] flex-col overflow-hidden rounded-xl border border-border-strong bg-surface text-left text-foreground shadow-xl focus:outline-none transition-opacity duration-150 dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8',
                    hoveredClozeKey && 'opacity-25',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-surface-subtle/50 px-3 py-2">
                    <div>
                      <div className="text-xs font-semibold text-foreground">
                        {locale === 'en' ? 'Card Cloze Manager' : '单卡挖空管理'}
                      </div>
                      <div className="text-[10.5px] text-muted-foreground">
                        {locale === 'en'
                          ? `${activeClozeTotal} active · Hover item to spotlight in notes`
                          : `当前生效 ${activeClozeTotal} 处 · 悬停条目可透视定位`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClozeManagerOpen(false)}
                      aria-label={locale === 'en' ? 'Close' : '关闭'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  {(() => {
                    const activeSystemClozes = concept.clozeItems.filter(
                      (item) => !isSystemClozeSuppressed(item.id),
                    );
                    const removedSystemClozes = concept.clozeItems.filter((item) =>
                      isSystemClozeSuppressed(item.id),
                    );
                    return (
                      <div className="flex-1 overflow-y-auto sk-scroll-pane divide-y divide-border/75 p-2.5 space-y-2.5">
                        {/* Section 1 (Top Priority): User Custom Inline Clozes */}
                        <div data-testid="cloze-manager-custom-section" className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5 px-0.5">
                            <span className="text-[11px] font-semibold text-foreground">
                              {locale === 'en'
                                ? `My Custom Clozes (${conceptCustomClozes.length})`
                                : `我新建的挖空 (${conceptCustomClozes.length})`}
                            </span>
                            <button
                              type="button"
                              data-testid="cloze-manager-create-btn"
                              onClick={() => {
                                setClozeManagerOpen(false);
                                openClozeStudio({
                                  mode: 'create',
                                  courseId: activeCourse.meta.id,
                                  moduleId: concept.moduleId,
                                  conceptId: concept.id,
                                  lang: effectiveLang === 'zh' ? 'zh' : 'en',
                                  sourceLabel: conceptDisplayTitle,
                                });
                              }}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft/65 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" strokeWidth={1.75} />
                              {locale === 'en' ? 'New' : '新建'}
                            </button>
                          </div>

                          {conceptCustomClozes.length === 0 ? (
                            <p className="rounded-lg border border-dashed border-border bg-surface-subtle/35 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                              {locale === 'en'
                                ? 'Select any phrase in the notes and choose "Make Cloze" to create personal clozes.'
                                : '在正文中划选短语并点击「制作挖空」，即可在此同步生成并管理个人挖空。'}
                            </p>
                          ) : (
                            <>
                              {hasLinkedFlashcardCloze && (
                                <label
                                  data-testid="cloze-manager-delete-card-option"
                                  className="flex items-start gap-2 rounded-lg bg-surface-subtle/60 px-2 py-1.5 text-[10.5px] leading-snug text-muted-foreground cursor-pointer select-none"
                                >
                                  <input
                                    type="checkbox"
                                    checked={alsoDeleteLinkedCard}
                                    onChange={(e) => setAlsoDeleteLinkedCard(e.target.checked)}
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary cursor-pointer"
                                  />
                                  <span>
                                    {locale === 'en'
                                      ? 'Also delete linked flashcard when removing (unchecked keeps card & progress)'
                                      : '移除时同时删除关联闪卡（默认不勾选：仅移除正文遮罩，保留闪卡进度）'}
                                  </span>
                                </label>
                              )}

                              <div className="space-y-1">
                                {conceptCustomClozes.map((rec) => {
                                  const linkedCard = rec.linkedCardId
                                    ? fsrsCards.find((c) => c.id === rec.linkedCardId)
                                    : undefined;
                                  return (
                                    <div
                                      key={rec.id}
                                      data-testid={`custom-cloze-row-${rec.id}`}
                                      onMouseEnter={() =>
                                        handleClozeManagerRowHover('custom', rec.id, rec.lang)
                                      }
                                      onMouseLeave={handleClozeManagerRowLeave}
                                      className="flex items-center justify-between gap-1.5 rounded-lg border border-border/70 bg-surface-subtle/35 px-2 py-1.5 text-xs hover:border-primary/45 transition-colors"
                                    >
                                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                        {rec.preservedHighlightColor && (
                                          <span
                                            aria-hidden="true"
                                            title={formatStudyColorTooltip(
                                              'highlight',
                                              rec.preservedHighlightColor,
                                              colorLegends,
                                              locale,
                                            )}
                                            className={cn(
                                              'h-2.5 w-2.5 shrink-0 rounded-full',
                                              HIGHLIGHT_COLOR_STYLES[rec.preservedHighlightColor].dotClass,
                                            )}
                                          />
                                        )}
                                        <span className="shrink-0 rounded border border-border bg-surface px-1 py-0.2 font-mono text-[9.5px] font-medium text-muted-foreground">
                                          {rec.lang === 'zh' ? '中' : 'EN'}
                                        </span>
                                        <span className="truncate font-medium text-foreground">
                                          {rec.text}
                                        </span>
                                      </div>

                                      <div className="flex shrink-0 items-center gap-0.5">
                                        <button
                                          type="button"
                                          data-testid={`custom-cloze-locate-${rec.id}`}
                                          title={locale === 'en' ? 'Locate in card' : '定位到正文位置'}
                                          onClick={() => {
                                            setClozeManagerOpen(false);
                                            const locateInDom = (): boolean => {
                                              const targetEl = cardRef.current?.querySelector<HTMLElement>(
                                                `[data-user-cloze-id="${CSS.escape(rec.id)}"]`,
                                              );
                                              if (targetEl && !targetEl.closest('[hidden]')) {
                                                targetEl.scrollIntoView({
                                                  behavior: 'smooth',
                                                  block: 'center',
                                                });
                                                targetEl.focus({ preventScroll: true });
                                                pulseClozeInDom('custom', rec.id, {
                                                  conceptId: concept.id,
                                                  durationMs: 2200,
                                                });
                                                return true;
                                              }
                                              return false;
                                            };
                                            if (!locateInDom()) {
                                              ensureCardShowsLang(concept.id, rec.lang);
                                              window.requestAnimationFrame(() => {
                                                window.requestAnimationFrame(() => {
                                                  locateInDom();
                                                });
                                              });
                                            }
                                          }}
                                          className="inline-flex h-6 items-center gap-0.5 rounded px-1.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                                        >
                                          <Crosshair className="h-3 w-3" strokeWidth={1.75} />
                                          <span>{locale === 'en' ? 'Locate' : '定位'}</span>
                                        </button>

                                        <button
                                          type="button"
                                          data-testid={`custom-cloze-edit-${rec.id}`}
                                          title={locale === 'en' ? 'Edit in Cloze Studio' : '在挖空工坊中编辑'}
                                          onClick={() => {
                                            setClozeManagerOpen(false);
                                            if (linkedCard) {
                                              openClozeStudio({
                                                mode: 'edit',
                                                courseId: activeCourse.meta.id,
                                                moduleId: rec.moduleId ?? concept.moduleId,
                                                conceptId: concept.id,
                                                lang: rec.lang,
                                                sourceLabel: conceptDisplayTitle,
                                                editingCardId: linkedCard.id,
                                              });
                                            } else {
                                              openClozeStudio({
                                                mode: 'create',
                                                courseId: activeCourse.meta.id,
                                                moduleId: rec.moduleId ?? concept.moduleId,
                                                conceptId: concept.id,
                                                lang: rec.lang,
                                                sourceLabel: conceptDisplayTitle,
                                                selectedText: rec.text,
                                                prefixContext: rec.prefixContext,
                                                suffixContext: rec.suffixContext,
                                              });
                                            }
                                          }}
                                          className="inline-flex h-6 items-center gap-0.5 rounded px-1.5 text-[11px] text-primary hover:bg-primary-soft/60 cursor-pointer"
                                        >
                                          <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                                          <span>{locale === 'en' ? 'Edit' : '编辑'}</span>
                                        </button>

                                        <button
                                          type="button"
                                          data-testid={`custom-cloze-remove-${rec.id}`}
                                          title={
                                            alsoDeleteLinkedCard && linkedCard
                                              ? locale === 'en'
                                                ? 'Remove inline mask & delete linked flashcard'
                                                : '删除正文挖空并删除关联闪卡'
                                              : locale === 'en'
                                                ? 'Delete inline cloze (keeps flashcard progress)'
                                                : '删除正文挖空（保留闪卡进度）'
                                          }
                                          onClick={() => {
                                            handleClozeManagerRowLeave();
                                            const cascade = alsoDeleteLinkedCard && Boolean(linkedCard);
                                            void removeCustomInlineCloze(rec.id, {
                                              alsoDeleteLinkedCard: cascade,
                                            });
                                            showToast(
                                              cascade
                                                ? locale === 'en'
                                                  ? 'Deleted custom cloze and its linked flashcard'
                                                  : '已删除个人挖空及关联闪卡'
                                                : locale === 'en'
                                                  ? 'Deleted inline cloze (flashcard progress kept)'
                                                  : '已删除正文挖空（闪卡学习进度已保留）',
                                            );
                                          }}
                                          className="inline-flex h-6 items-center gap-0.5 rounded px-1.5 text-[11px] text-sem-core hover:bg-sem-core-soft cursor-pointer"
                                        >
                                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                          <span>{locale === 'en' ? 'Delete' : '删除'}</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>

                        {/* Section 2: Active Course Default Clozes (Deletable uniformly via overlay + hover spotlight) */}
                        {concept.clozeItems.length > 0 && (
                          <div data-testid="cloze-manager-system-section" className="pt-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-1.5 px-0.5">
                              <span className="text-[11px] font-semibold text-foreground">
                                {locale === 'en'
                                  ? `Course Default Clozes (${activeSystemClozes.length})`
                                  : `课件默认挖空 (${activeSystemClozes.length})`}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {locale === 'en' ? 'Deletable · Recoverable' : '可删除，随时可恢复'}
                              </span>
                            </div>

                            {activeSystemClozes.length > 0 && (
                              <div className="space-y-1">
                                {activeSystemClozes.map((item) => (
                                  <div
                                    key={item.id}
                                    data-testid={`system-cloze-row-${item.id}`}
                                    onMouseEnter={() =>
                                      handleClozeManagerRowHover('system', item.id, item.lang)
                                    }
                                    onMouseLeave={handleClozeManagerRowLeave}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-subtle/35 px-2.5 py-1.5 text-xs hover:border-primary/45 transition-colors"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span className="shrink-0 rounded border border-border bg-surface px-1 py-0.2 font-mono text-[9.5px] font-medium text-muted-foreground">
                                          {item.lang === 'zh' ? '中' : 'EN'}
                                        </span>
                                        <span className="truncate font-medium text-foreground">
                                          {item.answer}
                                        </span>
                                      </div>
                                      {item.hint && (
                                        <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                                          {locale === 'en' ? `Hint: ${item.hint}` : `提示：${item.hint}`}
                                        </div>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      data-testid={`system-cloze-delete-${item.id}`}
                                      aria-label={
                                        locale === 'en'
                                          ? `Delete default cloze ${item.answer}`
                                          : `删除默认挖空：${item.answer}`
                                      }
                                      onClick={() => {
                                        handleClozeManagerRowLeave();
                                        void toggleSystemClozeSuppressed({
                                          conceptId: concept.id,
                                          clozeId: item.id,
                                          suppressed: true,
                                        });
                                        showToast(
                                          locale === 'en'
                                            ? 'Deleted default cloze (recoverable below)'
                                            : '已删除该处默认挖空（可在下方随时恢复）',
                                        );
                                      }}
                                      className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded px-1.5 text-[11px] text-sem-core hover:bg-sem-core-soft cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                      <span>{locale === 'en' ? 'Delete' : '删除'}</span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Collapsible Recovery Tray for Deleted Default Clozes */}
                            {removedSystemClozes.length > 0 && (
                              <div className="pt-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    data-testid="cloze-manager-removed-defaults-toggle"
                                    aria-expanded={removedDefaultsExpanded}
                                    onClick={() => setRemovedDefaultsExpanded((v) => !v)}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                                  >
                                    {removedDefaultsExpanded ? (
                                      <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                                    )}
                                    <span>
                                      {locale === 'en'
                                        ? `Deleted defaults (${removedSystemClozes.length})`
                                        : `已删除的默认挖空 (${removedSystemClozes.length})`}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="cloze-manager-restore-all-defaults"
                                    onClick={() => {
                                      for (const item of removedSystemClozes) {
                                        void toggleSystemClozeSuppressed({
                                          conceptId: concept.id,
                                          clozeId: item.id,
                                          suppressed: false,
                                        });
                                      }
                                      showToast(
                                        locale === 'en'
                                          ? 'Restored all default clozes on this card'
                                          : '已恢复本卡全部课件默认挖空',
                                      );
                                    }}
                                    className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-primary hover:underline cursor-pointer"
                                  >
                                    <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                                    {locale === 'en' ? 'Restore all' : '全部恢复'}
                                  </button>
                                </div>

                                {removedDefaultsExpanded && (
                                  <div className="space-y-1">
                                    {removedSystemClozes.map((item) => (
                                      <div
                                        key={item.id}
                                        data-testid={`system-cloze-removed-row-${item.id}`}
                                        onMouseEnter={() =>
                                          handleClozeManagerRowHover('system', item.id, item.lang)
                                        }
                                        onMouseLeave={handleClozeManagerRowLeave}
                                        className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 bg-surface-subtle/25 px-2.5 py-1.5 text-xs"
                                      >
                                        <span className="min-w-0 flex-1 truncate text-muted-foreground line-through">
                                          {item.answer}
                                        </span>
                                        <button
                                          type="button"
                                          data-testid={`system-cloze-restore-${item.id}`}
                                          onClick={() => {
                                            handleClozeManagerRowLeave();
                                            void toggleSystemClozeSuppressed({
                                              conceptId: concept.id,
                                              clozeId: item.id,
                                              suppressed: false,
                                            });
                                          }}
                                          className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded px-1.5 text-[11px] font-medium text-primary hover:bg-primary-soft/60 cursor-pointer"
                                        >
                                          <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                                          <span>{locale === 'en' ? 'Restore' : '恢复'}</span>
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>,
                document.body,
              )}

            <div
              ref={collectionPopover.anchorRef}
              className="pointer-events-none absolute right-0 top-full h-0 w-0"
            >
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
          </div>
        </div>

        {/* Layer 2 · Full-Width Title, Reason & Memory Anchor */}
        <div className="w-full min-w-0">
          <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[1.06rem] font-semibold tracking-tight text-foreground leading-snug">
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
          {displayMnemonic && !compact && (
            <div
              data-testid={`concept-memory-anchor-${concept.id}`}
              className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary-soft/25 px-2.5 py-1 text-[11.5px] text-foreground"
            >
              <span className="font-semibold text-primary">
                {locale === 'en' ? 'Memory Anchor:' : '速记口诀：'}
              </span>
              <span>{displayMnemonic}</span>
            </div>
          )}
        </div>

        {/* Layer 3 · Independent 3-Group Bidirectional Links Strip (each group on its own row; collapses only when >2 rows) */}
        {(() => {
          const topo = getConceptTopologyNeighborhood(activeCourse, concept.id, {
            maxAncestorHops: 1,
            maxDescendantHops: 1,
            maxSharedParentSiblings: 4,
            maxSameLayerPeers: 3,
          });
          const prereqs = Array.from(new Set(concept.prereqs));
          const unlocks = topo?.directChildren ?? [];
          const confusablePeers = compact
            ? []
            : Array.from(
                new Set([
                  ...(topo?.sharedParentSiblings ?? []),
                  ...(topo?.sameLayerPeers ?? []),
                ]),
              ).slice(0, 5);
          if (prereqs.length + unlocks.length + confusablePeers.length === 0) {
            return null;
          }

          const renderConceptChip = (
            cid: string,
            tone: 'prereq' | 'unlock' | 'peer',
            keyPrefix?: string,
          ) => {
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
                key={`${keyPrefix ?? tone}-${cid}`}
                type="button"
                data-testid={keyPrefix?.startsWith('measure-') ? undefined : `concept-${tone}-chip-${cid}`}
                tabIndex={keyPrefix?.startsWith('measure-') ? -1 : undefined}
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
              className="w-full border-t border-border/55 pt-2 flex flex-col gap-1.5"
            >
              {prereqs.length > 0 && (
                <RelationChipRow
                  groupKey="prereq"
                  label={
                    locale === 'en'
                      ? `${t('study.prerequisites')} (${prereqs.length}):`
                      : `${t('study.prerequisites')} (${prereqs.length})：`
                  }
                  ids={prereqs}
                  locale={locale}
                  renderChip={(cid, kp) => renderConceptChip(cid, 'prereq', kp)}
                />
              )}
              {unlocks.length > 0 && (
                <RelationChipRow
                  groupKey="unlock"
                  label={
                    locale === 'en'
                      ? `Unlocks (${unlocks.length}):`
                      : `解锁后续 (${unlocks.length})：`
                  }
                  ids={unlocks}
                  locale={locale}
                  renderChip={(cid, kp) => renderConceptChip(cid, 'unlock', kp)}
                />
              )}
              {confusablePeers.length > 0 && (
                <RelationChipRow
                  groupKey="peer"
                  label={
                    locale === 'en'
                      ? `Confusable peers (${confusablePeers.length}):`
                      : `易混近邻 (${confusablePeers.length})：`
                  }
                  ids={confusablePeers}
                  locale={locale}
                  renderChip={(cid, kp) => renderConceptChip(cid, 'peer', kp)}
                />
              )}
            </div>
          );
        })()}
      </div>

      {hasAnyPersonalNote && (
        <button
          type="button"
          data-testid="concept-note-preview"
          onClick={() => {
            openConceptAnnotationsDrawer(concept.id, { fromContextDrawer: inDrawer });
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
                {(() => {
                  const aiCount = annotations.filter(
                    (a) => a.origin === 'ai' || a.origin === 'ai_edited',
                  ).length;
                  const userCount = totalAnnotationCount - aiCount;
                  if (aiCount > 0 && userCount > 0) {
                    return locale === 'en'
                      ? `Annotations · ${totalAnnotationCount} (${userCount} personal · ${aiCount} AI)`
                      : `批注 · 共 ${totalAnnotationCount} 条（${userCount} 条个人 · ${aiCount} 条 AI）`;
                  }
                  if (aiCount > 0) {
                    return locale === 'en'
                      ? `Annotations · ${aiCount} AI Q&A`
                      : `批注 · ${aiCount} 条 AI 问答`;
                  }
                  return locale === 'en'
                    ? `Annotations · ${totalAnnotationCount} personal`
                    : `个人批注 · 共 ${totalAnnotationCount} 条`;
                })()}
              </span>
              <span className="line-clamp-2 break-words text-xs leading-relaxed text-foreground/90">
                {hasUnmigratedLegacyNote && annotations.length === 0
                  ? note.trim()
                  : (() => {
                      const latest = annotations[annotations.length - 1];
                      if (!latest) return note.trim();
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

      {/* Bilingual Body + Container-Aware Shared VerticalActionRail (@container >= 680px right rail; < 680px / inDrawer bottom bar) */}
      <div
        className={cn(
          'mt-3.5 flex flex-col gap-3',
          !inDrawer && '@[680px]:flex-row @[680px]:items-start',
        )}
      >
        <div className="min-w-0 flex-1">
          <BilingualContent
            enHtml={concept.enHtml}
            zhHtml={concept.zhHtml}
            splitRows={concept.splitRows}
            effectiveLang={effectiveLang}
            conceptId={concept.id}
            masked={isMasked}
            revealSignal={revealAllSignal + localRevealSig}
            hideSignal={hideAllSignal + localHideSig}
            zhExpandSignal={zhExpandSignal}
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

        {!inDrawer && (
          <div className="hidden @[680px]:block shrink-0 sticky top-[calc(var(--sk-topbar-h,3rem)+12px)] self-start">
            <VerticalActionRail
              orientation="vertical"
              items={railItems}
              testId={`concept-action-rail-vertical-${concept.id}`}
              ariaLabel={locale === 'en' ? 'Concept card actions' : '知识卡快捷动作轨'}
            />
          </div>
        )}
      </div>

      {/* Auto-collapsed Horizontal 5-Button Bar on Narrow Containers (< 680px or inside drawer) */}
      <div className={cn('mt-3', !inDrawer && '@[680px]:hidden')}>
        <VerticalActionRail
          orientation="horizontal"
          items={railItems}
          testId={`concept-action-rail-horizontal-${concept.id}`}
          ariaLabel={locale === 'en' ? 'Concept card actions' : '知识卡快捷动作栏'}
        />
      </div>

      {/* Footer Quick Links (In-drawer single-question inspection; supports drill-down inside drawer too) */}
      {contextRec && contextRec.relatedQuestionIds.length > 0 && (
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
                  data-testid={`concept-related-question-${ref}`}
                  onClick={() =>
                    openQuestionDrawer(
                      { examId, questionId: qId, revealSolution: false },
                      { fromDrawer: inDrawer },
                    )
                  }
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
