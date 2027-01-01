import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Lightbulb,
  MessageSquare,
  Palette,
  Pin,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ConceptAnnotationRecord } from '@/engine/db';
import { ensureCardShowsLang, useColorLegends, useStudy } from '@/engine/study-context';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  getStudyColorImmutablePrefix,
  normalizeStudyColor,
  type StudyColor,
} from '@/lib/annotation-colors';
import { useI18n } from '@/lib/i18n';
import {
  clearAnnotationPulse,
  pulseAnnotationInDom,
} from '@/lib/text-decorations';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import {
  FilterSection,
  UnifiedFilterPopover,
} from '@/components/ui/unified-filter-popover';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import { cn } from '@/lib/utils';

type ScopeSubTab = 'concept' | 'excerpt' | 'all';
type OriginOption = 'user' | 'ai';
type LangOption = 'en' | 'zh';
type SortOrder = 'pinned_newest' | 'oldest';

const UNDERLINE_COLOR_STYLES: Readonly<
  Record<
    StudyColor,
    {
      swatchClass: string;
      waveDecorationClass: string;
      quoteBorderClass: string;
    }
  >
> = {
  red: {
    swatchClass: 'bg-[var(--sk-ann-red)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-red)]',
    quoteBorderClass: 'border-l-[var(--sk-ann-red)]',
  },
  yellow: {
    swatchClass: 'bg-[var(--sk-ann-yellow)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-yellow)]',
    quoteBorderClass: 'border-l-[var(--sk-ann-yellow)]',
  },
  green: {
    swatchClass: 'bg-[var(--sk-ann-green)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-green)]',
    quoteBorderClass: 'border-l-[var(--sk-ann-green)]',
  },
  blue: {
    swatchClass: 'bg-[var(--sk-ann-blue)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-blue)]',
    quoteBorderClass: 'border-l-[var(--sk-ann-blue)]',
  },
  purple: {
    swatchClass: 'bg-[var(--sk-ann-purple)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-purple)]',
    quoteBorderClass: 'border-l-[var(--sk-ann-purple)]',
  },
};

const UNDERLINE_COLOR_OPTIONS: ReadonlyArray<{
  color: StudyColor;
  swatchClass: string;
  waveDecorationClass: string;
  quoteBorderClass: string;
}> = STUDY_COLORS.map((color) => ({
  color,
  ...UNDERLINE_COLOR_STYLES[color],
}));

function isAiAnnotationOrigin(origin?: ConceptAnnotationRecord['origin']): boolean {
  return origin === 'ai' || origin === 'ai_edited';
}

function getEffectiveUnderlineColor(ann: ConceptAnnotationRecord): StudyColor {
  if (ann.underlineColor) {
    const normalized = normalizeStudyColor(ann.underlineColor);
    if (normalized) return normalized;
  }
  return isAiAnnotationOrigin(ann.origin) ? 'purple' : 'blue';
}

function getAnnotationScope(ann: ConceptAnnotationRecord): 'concept' | 'excerpt' {
  return ann.scope ?? (ann.quote || ann.anchors?.length ? 'excerpt' : 'concept');
}

function getAnnotationLangs(ann: ConceptAnnotationRecord): Array<'en' | 'zh'> {
  if (ann.anchors && ann.anchors.length > 0) {
    return ann.anchors.map((a) => a.lang);
  }
  if (ann.anchorLang) return [ann.anchorLang];
  return [];
}

function isLangVisibleInGlobalMode(
  targetLang: 'en' | 'zh',
  languageMode: 'en' | 'zh' | 'en_zh' | 'split',
): boolean {
  if (languageMode === 'split' || languageMode === 'en_zh') return true;
  return languageMode === targetLang;
}

export interface ConceptAnnotationsPanelProps {
  onCollapseForLocate?: () => void;
}

export function ConceptAnnotationsPanel({
  onCollapseForLocate,
}: ConceptAnnotationsPanelProps) {
  const {
    activeCourse,
    languageMode,
    annotationsDrawerConceptId,
    drawerConceptId,
    activeConceptId,
    annotationsFocusIds,
    annotationsTargetId,
    annotationsReturnToContext,
    clearAnnotationsFocus,
    setRightPanelTab,
    getConceptAnnotations,
    addConceptAnnotation,
    updateConceptAnnotation,
    deleteConceptAnnotation,
  } = useStudy();
  const { colorLegends, getColorLegendNote, openColorLegendEditor } = useColorLegends();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const conceptId = annotationsDrawerConceptId ?? drawerConceptId ?? activeConceptId;
  const conceptRecord = conceptId ? activeCourse.concepts[conceptId] : null;
  const annotations = useMemo(
    () => (conceptId ? getConceptAnnotations(conceptId) : []),
    [conceptId, getConceptAnnotations],
  );

  const isFocusedGroup = Boolean(annotationsFocusIds && annotationsFocusIds.length > 0);
  const focusIdSet = useMemo(
    () => (annotationsFocusIds ? new Set(annotationsFocusIds) : null),
    [annotationsFocusIds],
  );

  const [scopeTab, setScopeTab] = useState<ScopeSubTab>('all');
  const [selectedOrigins, setSelectedOrigins] = useState<OriginOption[]>([]);
  const [selectedLangs, setSelectedLangs] = useState<LangOption[]>([]);
  const [sortOrder, setSortOrder] = useState<SortOrder>('pinned_newest');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [openColorPickerAnnId, setOpenColorPickerAnnId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [newNoteDraft, setNewNoteDraft] = useState('');
  const [submittingNew, setSubmittingNew] = useState(false);

  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Reset local edit state and close filter popover when switching concepts
  useEffect(() => {
    setEditingId(null);
    setEditDraft('');
    setOpenColorPickerAnnId(null);
    setFilterPopoverOpen(false);
    clearAnnotationPulse();
  }, [conceptId]);

  // Auto-close anchored filter popover when entering focused excerpt group mode
  useEffect(() => {
    if (isFocusedGroup) {
      setFilterPopoverOpen(false);
    }
  }, [isFocusedGroup]);

  // Auto-scroll and briefly highlight targeted annotation card
  useEffect(() => {
    if (!annotationsTargetId) return;
    const raf = window.requestAnimationFrame(() => {
      const el = itemRefs.current.get(annotationsTargetId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [annotationsTargetId, annotations.length]);

  useEffect(() => {
    return () => clearAnnotationPulse();
  }, []);

  const conceptScopedCount = useMemo(
    () => annotations.filter((a) => getAnnotationScope(a) === 'concept').length,
    [annotations],
  );
  const excerptScopedCount = useMemo(
    () => annotations.filter((a) => getAnnotationScope(a) === 'excerpt').length,
    [annotations],
  );

  // Base set after scope sub-tab & search query (used for popover facet counts & matched total)
  const scopeBaseAnnotations = useMemo(() => {
    if (focusIdSet) {
      return annotations.filter((ann) => focusIdSet.has(ann.id));
    }
    const q = searchQuery.trim().toLowerCase();
    return annotations.filter((ann) => {
      if (scopeTab !== 'all' && getAnnotationScope(ann) !== scopeTab) {
        return false;
      }
      if (q) {
        const hay = [
          ann.quote ?? '',
          ann.question ?? '',
          ann.answerExcerpt,
          ...(ann.anchors ?? []).map((a) => a.quote),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [annotations, focusIdSet, scopeTab, searchQuery]);

  const matchesOriginSelection = (
    ann: ConceptAnnotationRecord,
    origins: readonly OriginOption[],
  ): boolean => {
    if (origins.length === 0) return true;
    const isAi = isAiAnnotationOrigin(ann.origin);
    return (isAi && origins.includes('ai')) || (!isAi && origins.includes('user'));
  };

  const matchesLangSelection = (
    ann: ConceptAnnotationRecord,
    langs: readonly LangOption[],
  ): boolean => {
    if (langs.length === 0) return true;
    const annLangs = getAnnotationLangs(ann);
    return annLangs.some((l) => langs.includes(l));
  };

  const originFacetCounts = useMemo(() => {
    let user = 0;
    let ai = 0;
    for (const ann of scopeBaseAnnotations) {
      if (!matchesLangSelection(ann, selectedLangs)) continue;
      if (isAiAnnotationOrigin(ann.origin)) ai++;
      else user++;
    }
    return { user, ai };
  }, [scopeBaseAnnotations, selectedLangs]);

  const langFacetCounts = useMemo(() => {
    let en = 0;
    let zh = 0;
    for (const ann of scopeBaseAnnotations) {
      if (!matchesOriginSelection(ann, selectedOrigins)) continue;
      const annLangs = getAnnotationLangs(ann);
      if (annLangs.includes('en')) en++;
      if (annLangs.includes('zh')) zh++;
    }
    return { en, zh };
  }, [scopeBaseAnnotations, selectedOrigins]);

  const toggleOriginOption = (opt: OriginOption) => {
    setSelectedOrigins((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt],
    );
  };

  const toggleLangOption = (opt: LangOption) => {
    setSelectedLangs((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt],
    );
  };

  const clearPopoverFilters = () => {
    setSelectedOrigins([]);
    setSelectedLangs([]);
    setSortOrder('pinned_newest');
  };

  const activeFilterCount =
    (selectedOrigins.length > 0 ? 1 : 0) +
    (selectedLangs.length > 0 ? 1 : 0) +
    (sortOrder !== 'pinned_newest' ? 1 : 0);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    for (const origin of selectedOrigins) {
      chips.push({
        id: `origin-${origin}`,
        label: origin === 'user' ? t('annotations.sourcePersonal') : t('annotations.sourceAi'),
        onRemove: () => setSelectedOrigins((prev) => prev.filter((o) => o !== origin)),
      });
    }
    for (const lang of selectedLangs) {
      chips.push({
        id: `lang-${lang}`,
        label: lang === 'en' ? t('annotations.langEn') : t('annotations.langZh'),
        onRemove: () => setSelectedLangs((prev) => prev.filter((l) => l !== lang)),
      });
    }
    if (sortOrder !== 'pinned_newest') {
      chips.push({
        id: 'sort-oldest',
        label: t('annotations.sortOldestFirst'),
        onRemove: () => setSortOrder('pinned_newest'),
      });
    }
    return chips;
  }, [selectedOrigins, selectedLangs, sortOrder, t]);

  const scopeTabItems = useMemo<readonly UnderlineTabItem<ScopeSubTab>[]>(
    () => [
      {
        id: 'concept',
        label: t('annotations.tabConcept'),
        badge: (
          <span className="font-mono text-[10px] opacity-80 tabular-nums">
            ({conceptScopedCount})
          </span>
        ),
        'data-testid': 'annotations-subtab-concept',
      },
      {
        id: 'excerpt',
        label: t('annotations.tabExcerpt'),
        badge: (
          <span className="font-mono text-[10px] opacity-80 tabular-nums">
            ({excerptScopedCount})
          </span>
        ),
        'data-testid': 'annotations-subtab-excerpt',
      },
      {
        id: 'all',
        label: t('annotations.tabAll'),
        badge: (
          <span className="font-mono text-[10px] opacity-80 tabular-nums">
            ({annotations.length})
          </span>
        ),
        'data-testid': 'annotations-subtab-all',
      },
    ],
    [t, conceptScopedCount, excerptScopedCount, annotations.length],
  );

  // Detect excerpt annotations belonging solely to a language currently hidden in single-lang mode
  const hiddenLangExcerptCount = useMemo(() => {
    if (languageMode === 'split' || languageMode === 'en_zh') return 0;
    return annotations.filter((ann) => {
      if (getAnnotationScope(ann) !== 'excerpt') return false;
      const langs = getAnnotationLangs(ann);
      if (langs.length === 0) return false;
      return !langs.some((l) => isLangVisibleInGlobalMode(l, languageMode));
    }).length;
  }, [annotations, languageMode]);

  const visibleAnnotations = useMemo(() => {
    const list = focusIdSet
      ? scopeBaseAnnotations
      : scopeBaseAnnotations.filter(
          (ann) =>
            matchesOriginSelection(ann, selectedOrigins) &&
            matchesLangSelection(ann, selectedLangs),
        );

    return [...list].sort((a, b) => {
      if (sortOrder === 'pinned_newest') {
        const pa = a.pinned ? 1 : 0;
        const pb = b.pinned ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);
      }
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [focusIdSet, scopeBaseAnnotations, selectedOrigins, selectedLangs, sortOrder]);

  const handleLocateExcerpt = (ann: ConceptAnnotationRecord, preferredLang?: 'en' | 'zh') => {
    if (!conceptId) return;
    const langs = getAnnotationLangs(ann);
    const targetLang = preferredLang ?? langs[0];

    // Collapse covering narrow-screen drawer into a bottom "Return to annotations" pill
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && onCollapseForLocate) {
      onCollapseForLocate();
    }

    const runLocate = (allowFallbackScroll: boolean): boolean => {
      const hit = pulseAnnotationInDom(ann.id, {
        conceptId,
        durationMs: 2400,
        scrollIntoView: true,
      });
      if (!hit && allowFallbackScroll) {
        document
          .getElementById(`concept-${conceptId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return hit;
    };

    const needsGlobalReveal =
      Boolean(targetLang) && !isLangVisibleInGlobalMode(targetLang!, languageMode);

    // If globally hidden OR not currently visible in DOM (e.g. collapsed en_zh Chinese block or per-card localLang override),
    // ask ONLY the target KnowledgeCard to reveal that language cleanly and pulse after layout settles!
    if (!needsGlobalReveal && runLocate(false)) {
      return;
    }

    ensureCardShowsLang(conceptId, targetLang ?? 'en');
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        runLocate(true);
      });
    });
  };

  const handleAddConceptNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newNoteDraft.trim();
    if (!conceptId || !text || submittingNew) return;
    setSubmittingNew(true);
    try {
      await addConceptAnnotation(conceptId, {
        scope: 'concept',
        kind: 'note',
        origin: 'user',
        answerExcerpt: text,
      });
      setNewNoteDraft('');
      if (isFocusedGroup) clearAnnotationsFocus();
      if (scopeTab === 'excerpt') setScopeTab('all');
    } finally {
      setSubmittingNew(false);
    }
  };

  const handleSaveEdit = async (ann: ConceptAnnotationRecord) => {
    if (!conceptId) return;
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    await updateConceptAnnotation(conceptId, ann.id, { answerExcerpt: trimmed });
    setEditingId(null);
    setEditDraft('');
  };

  if (!conceptId || !conceptRecord) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center space-y-2">
        <MessageSquare className="h-7 w-7 text-muted-foreground" strokeWidth={1.75} />
        <div className="text-sm font-semibold text-foreground">
          {isEn ? 'Select a concept card to view annotations' : '选中知识点即可查看或新增批注'}
        </div>
        <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
          {isEn
            ? 'Click the annotation button on any concept card, or click any wavy underlined excerpt in your notes.'
            : '点击知识卡右侧动作轨的「批注」按钮，或点击正文中的波浪线与句尾批注气泡，即可在此统一浏览与回复。'}
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="concept-annotations-panel"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface"
    >
      {/* Top Context Subheader: Back to Context / Back to All Annotations + Concept Title */}
      <div className="shrink-0 border-b border-border/80 bg-surface-subtle/50 px-3.5 py-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {isFocusedGroup ? (
              <button
                type="button"
                data-testid="annotations-back-all-btn"
                onClick={clearAnnotationsFocus}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
              >
                <ArrowLeft className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'All annotations' : '返回全部批注'}
              </button>
            ) : annotationsReturnToContext ? (
              <button
                type="button"
                data-testid="annotations-back-context-btn"
                onClick={() => setRightPanelTab('context')}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
              >
                <ArrowLeft className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Back to Concept' : '返回知识正文'}
              </button>
            ) : null}
            <span className="truncate text-xs font-semibold text-foreground">
              {pickText(
                { en: conceptRecord.concept.titleEn, zh: conceptRecord.concept.titleZh },
                conceptRecord.concept.titleZh,
              )}
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {isFocusedGroup
              ? isEn
                ? `${visibleAnnotations.length} in excerpt`
                : `本段 ${visibleAnnotations.length} 条`
              : isEn
                ? `${annotations.length} total`
                : `共 ${annotations.length} 条`}
          </span>
        </div>

        {/* Whole-Card Mode Filter Controls (hidden in focused excerpt group mode) */}
        {!isFocusedGroup && (
          <div className="space-y-2 pt-0.5">
            {/* Scope UnderlineTabs (Contract C10) */}
            <UnderlineTabs
              items={scopeTabItems}
              value={scopeTab}
              onChange={setScopeTab}
              ariaLabel={isEn ? 'Annotation scope tabs' : '批注范围切换'}
              size="sm"
              fullWidth
              data-testid="annotations-scope-tabs"
            />

            {/* Single-row Search + Unified Filter Trigger */}
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  data-testid="annotations-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search annotations...' : '搜索批注或引文…'}
                  className="h-7 w-full rounded-lg border border-border bg-surface pl-6.5 pr-6 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={isEn ? 'Clear search' : '清空搜索'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              <UnifiedFilterTrigger
                triggerRef={filterTriggerRef}
                open={filterPopoverOpen}
                onToggle={() => setFilterPopoverOpen((v) => !v)}
                activeCount={activeFilterCount}
                size="xs"
                label={t('filter.triggerLabel')}
                filterGroupId="annotations"
                ariaLabel={isEn ? 'Filter and sort annotations' : '筛选与排序批注'}
                data-testid="annotations-filter-trigger"
              />

              <button
                type="button"
                data-testid="annotations-header-color-legend-btn"
                onClick={() => openColorLegendEditor('underline')}
                title={t('selection.colorLegendBtn')}
                aria-label={t('selection.colorLegendBtn')}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
              >
                <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            {/* Active Filter Chips (single-click removable) */}
            {activeFilterChips.length > 0 && (
              <div
                data-testid="annotations-active-filter-chips"
                className="flex flex-wrap items-center gap-1"
              >
                {activeFilterChips.map((chip) => (
                  <span
                    key={chip.id}
                    className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary-soft/35 px-1.5 py-0.5 text-[10.5px] font-medium text-foreground"
                  >
                    <span>{chip.label}</span>
                    <button
                      type="button"
                      onClick={chip.onRemove}
                      aria-label={
                        isEn ? `Remove filter ${chip.label}` : `移除筛选条件 ${chip.label}`
                      }
                      className="inline-flex h-3.5 w-3.5 items-center justify-center rounded text-muted-foreground hover:bg-black/10 hover:text-foreground dark:hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                    </button>
                  </span>
                ))}
                {activeFilterChips.length > 1 && (
                  <button
                    type="button"
                    onClick={clearPopoverFilters}
                    className="inline-flex items-center gap-0.5 px-1 py-0.5 text-[10.5px] text-muted-foreground hover:text-sem-core cursor-pointer"
                  >
                    <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                    {t('annotations.clearFilters')}
                  </button>
                )}
              </div>
            )}

            {/* Anchored 272px Filter & Native-Radio Sort Popover (Contract C10) */}
            <UnifiedFilterPopover
              open={filterPopoverOpen}
              onOpenChange={setFilterPopoverOpen}
              placement="anchored"
              align="end"
              anchorRef={filterTriggerRef}
              maxWidthPx={272}
              filterGroupId="annotations"
              ariaLabel={isEn ? 'Annotation filters and sort' : '批注筛选与排序'}
              data-testid="annotations-filter-popover"
              footer={
                <>
                  <button
                    type="button"
                    data-testid="annotations-filter-clear"
                    disabled={activeFilterCount === 0}
                    onClick={clearPopoverFilters}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors',
                      activeFilterCount === 0
                        ? 'cursor-not-allowed text-muted-foreground/45'
                        : 'cursor-pointer text-muted-foreground hover:bg-surface-subtle hover:text-sem-core',
                    )}
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    {t('annotations.clearFilters')}
                  </button>
                  <span
                    data-testid="annotations-filter-matched-count"
                    className="font-mono text-[10.5px] text-muted-foreground tabular-nums"
                  >
                    {t('annotations.matchedCount', {
                      matched: visibleAnnotations.length,
                      total: scopeBaseAnnotations.length,
                    })}
                  </span>
                </>
              }
            >
              <FilterSection first title={t('annotations.filterSource')}>
                <div className="flex flex-col gap-0.5">
                  <FilterCheckbox
                    size="xs"
                    data-testid="annotations-origin-filter-user"
                    checked={selectedOrigins.includes('user')}
                    onChange={() => toggleOriginOption('user')}
                    label={t('annotations.sourcePersonal')}
                    count={originFacetCounts.user}
                    className="w-full"
                  />
                  <FilterCheckbox
                    size="xs"
                    data-testid="annotations-origin-filter-ai"
                    checked={selectedOrigins.includes('ai')}
                    onChange={() => toggleOriginOption('ai')}
                    label={t('annotations.sourceAi')}
                    count={originFacetCounts.ai}
                    className="w-full"
                  />
                </div>
              </FilterSection>

              <FilterSection title={t('annotations.filterLang')}>
                <div className="flex flex-col gap-0.5">
                  <FilterCheckbox
                    size="xs"
                    data-testid="annotations-lang-filter-en"
                    checked={selectedLangs.includes('en')}
                    onChange={() => toggleLangOption('en')}
                    label={t('annotations.langEn')}
                    count={langFacetCounts.en}
                    className="w-full"
                  />
                  <FilterCheckbox
                    size="xs"
                    data-testid="annotations-lang-filter-zh"
                    checked={selectedLangs.includes('zh')}
                    onChange={() => toggleLangOption('zh')}
                    label={t('annotations.langZh')}
                    count={langFacetCounts.zh}
                    className="w-full"
                  />
                </div>
              </FilterSection>

              <FilterSection title={t('annotations.filterSort')}>
                <div
                  role="radiogroup"
                  aria-label={t('annotations.filterSort')}
                  className="flex flex-col gap-1"
                >
                  {(
                    [
                      { id: 'pinned_newest' as const, label: t('annotations.sortPinnedLatest') },
                      { id: 'oldest' as const, label: t('annotations.sortOldestFirst') },
                    ] as const
                  ).map((opt) => {
                    const checked = sortOrder === opt.id;
                    return (
                      <label
                        key={opt.id}
                        data-testid={`annotations-sort-${opt.id}`}
                        className={cn(
                          'flex items-center gap-2 rounded-md px-1.5 py-1 text-[11px] leading-4 select-none cursor-pointer transition-colors hover:bg-surface-subtle/80',
                          checked
                            ? 'font-medium text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <input
                          type="radio"
                          name="annotations-sort-order"
                          value={opt.id}
                          checked={checked}
                          onChange={() => setSortOrder(opt.id)}
                          className="h-3.5 w-3.5 shrink-0 accent-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <span className="min-w-0 truncate">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </FilterSection>
            </UnifiedFilterPopover>
          </div>
        )}

        {/* Hidden-language excerpt reminder (Scenario 2) */}
        {hiddenLangExcerptCount > 0 && (
          <div
            data-testid="annotations-hidden-lang-notice"
            className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary-soft/35 px-2.5 py-1 text-[11px] text-foreground/90"
          >
            <span>
              {isEn
                ? `${hiddenLangExcerptCount} excerpt note(s) anchored in the hidden language`
                : `另有 ${hiddenLangExcerptCount} 条隐藏语种的划词批注（点引文一键展开对照）`}
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Annotations Feed (px-3.5 aligns flush with fixed search/filter header above) */}
      <div className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-3.5 py-3 space-y-2.5">
        {visibleAnnotations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/35 p-5 text-center space-y-1.5">
            <p className="text-xs font-medium text-foreground">
              {annotations.length === 0
                ? isEn
                  ? 'No annotations on this concept yet'
                  : '这张知识卡还没有批注'
                : isEn
                  ? 'No annotations match current filters'
                  : '当前筛选条件下暂无匹配的批注'}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {isEn
                ? 'Highlight text in the notes to attach an excerpt note, or add a card note below.'
                : '在正文中划词可添加波浪线划词批注，或直接在下方输入整卡笔记。'}
            </p>
          </div>
        ) : (
          visibleAnnotations.map((ann) => {
            const scope = getAnnotationScope(ann);
            const langs = getAnnotationLangs(ann);
            const isDualAnchor = (ann.anchors?.length ?? 0) === 2;
            const isTarget = annotationsTargetId === ann.id;
            const isExpanded = Boolean(expandedIds[ann.id]);
            const isLongBody = ann.answerExcerpt.length > 220 || ann.answerExcerpt.split('\n').length > 4;
            const isEditing = editingId === ann.id;
            const isHiddenLangOnly =
              scope === 'excerpt' &&
              langs.length > 0 &&
              !langs.some((l) => isLangVisibleInGlobalMode(l, languageMode));
            const hiddenLangLabel =
              langs[0] === 'en'
                ? isEn
                  ? 'Anchored in English · Open split view'
                  : '原文在英文区 · 点击展开对照'
                : isEn
                  ? 'Anchored in Chinese · Open split view'
                  : '原文在中文区 · 点击展开对照';

            const activeUnderlineColor = getEffectiveUnderlineColor(ann);
            const activeColorOpt =
              UNDERLINE_COLOR_OPTIONS.find((opt) => opt.color === activeUnderlineColor) ??
              UNDERLINE_COLOR_OPTIONS[0];
            const isAiReanchoredExcerpt =
              scope === 'excerpt' &&
              isAiAnnotationOrigin(ann.origin) &&
              Boolean(ann.anchors?.length || ann.quote);

            const originBadge =
              ann.kind === 'mnemonic'
                ? {
                    label: isEn ? 'Mnemonic' : '速记口诀',
                    cls: 'border-sem-warn/35 bg-sem-warn-soft/65 text-sem-warn',
                    icon: <Lightbulb className="h-2.5 w-2.5" strokeWidth={1.75} />,
                  }
                : ann.origin === 'ai_edited'
                  ? {
                      label: isEn ? 'AI · Edited' : 'AI 解答 · 已修订',
                      cls: 'border-primary/35 bg-primary-soft/60 text-primary',
                      icon: <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />,
                    }
                  : ann.origin === 'ai'
                    ? {
                        label: isEn ? 'AI Answer' : 'AI 解答',
                        cls: 'border-primary/35 bg-primary-soft/60 text-primary',
                        icon: <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />,
                      }
                    : {
                        label: isEn ? 'Personal' : '个人笔记',
                        cls: 'border-border bg-surface-subtle text-muted-foreground',
                        icon: null,
                      };

            return (
              <div
                key={ann.id}
                ref={(el) => {
                  if (el) itemRefs.current.set(ann.id, el);
                  else itemRefs.current.delete(ann.id);
                }}
                data-testid={`annotation-card-${ann.id}`}
                data-annotation-origin={ann.origin ?? 'user'}
                data-annotation-scope={scope}
                className={cn(
                  'rounded-xl border bg-surface p-3 text-xs space-y-2 transition-colors',
                  isTarget
                    ? 'border-primary ring-1 ring-primary/35'
                    : 'border-border hover:border-border-strong',
                )}
              >
                {/* Header: Origin badge + Re-anchor provenance + Lang badge + Pinned + Actions */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium',
                        originBadge.cls,
                      )}
                    >
                      {originBadge.icon}
                      {originBadge.label}
                    </span>

                    {isAiReanchoredExcerpt && (
                      <span
                        data-testid={`annotation-ai-reanchor-badge-${ann.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground/80"
                        title={
                          isEn
                            ? 'AI answer re-anchored to the original highlighted excerpt'
                            : '已将 AI 解答精准回锚至原划词波浪线处'
                        }
                      >
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 shrink-0 rounded-full', activeColorOpt.swatchClass)}
                        />
                        {isEn ? 'Re-anchored' : '波浪回锚'}
                      </span>
                    )}

                    {isDualAnchor ? (
                      <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-foreground/80">
                        EN + 中
                      </span>
                    ) : langs.length === 1 ? (
                      <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-muted-foreground">
                        {langs[0] === 'en' ? 'EN' : '中'}
                      </span>
                    ) : null}

                    {ann.pinned && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-primary-soft/60 px-1 py-0.5 text-[9.5px] font-medium text-primary">
                        <Pin className="h-2.5 w-2.5" strokeWidth={1.75} />
                        {isEn ? 'Pinned' : '置顶'}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        void updateConceptAnnotation(conceptId, ann.id, { pinned: !ann.pinned })
                      }
                      title={ann.pinned ? (isEn ? 'Unpin' : '取消置顶') : isEn ? 'Pin to top' : '置顶批注'}
                      className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded hover:bg-surface-subtle cursor-pointer',
                        ann.pinned ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Pin className="h-3 w-3" strokeWidth={1.75} />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(ann.id);
                        setEditDraft(ann.answerExcerpt);
                      }}
                      title={isEn ? 'Edit annotation' : '编辑批注'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                    </button>

                    <button
                      type="button"
                      onClick={() => void deleteConceptAnnotation(conceptId, ann.id)}
                      title={isEn ? 'Delete annotation' : '删除批注'}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft hover:text-sem-core cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {/* Excerpt Quote Block(s): Pure React text (zero XSS), Hover = direct DOM pulse, Click = 2.4s pulse + locate */}
                {scope === 'excerpt' && (ann.anchors?.length || ann.quote) && (
                  <div className="space-y-1.5">
                    {ann.anchors && ann.anchors.length > 0 ? (
                      ann.anchors.map((anc) => (
                        <button
                          key={`${ann.id}-${anc.lang}`}
                          type="button"
                          data-testid={`annotation-quote-locate-${ann.id}-${anc.lang}`}
                          onMouseEnter={() => pulseAnnotationInDom(ann.id, { conceptId })}
                          onMouseLeave={() => clearAnnotationPulse()}
                          onClick={() => handleLocateExcerpt(ann, anc.lang)}
                          className={cn(
                            'group block w-full rounded-lg border-l-[3px] bg-surface-subtle/65 px-2.5 py-1.5 text-left text-[11.5px] leading-snug text-foreground/85 hover:bg-primary-soft/35 transition-colors cursor-pointer',
                            activeColorOpt.quoteBorderClass,
                          )}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="line-clamp-2 break-words">
                              {isDualAnchor && (
                                <span className="mr-1 inline-block rounded bg-surface px-1 py-0.2 font-mono text-[9.5px] font-semibold text-muted-foreground">
                                  {anc.lang === 'en' ? 'EN' : '中'}
                                </span>
                              )}
                              “{anc.quote}”
                            </span>
                            <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground group-hover:text-primary">
                              <span className="hidden sm:inline opacity-0 group-hover:opacity-100 transition-opacity">
                                {t('ai.reanchor.locateExcerpt')}
                              </span>
                              <ArrowUpRight className="h-3 w-3" />
                            </span>
                          </div>
                        </button>
                      ))
                    ) : (
                      <button
                        type="button"
                        data-testid={`annotation-quote-locate-${ann.id}`}
                        onMouseEnter={() => pulseAnnotationInDom(ann.id, { conceptId })}
                        onMouseLeave={() => clearAnnotationPulse()}
                        onClick={() => handleLocateExcerpt(ann)}
                        className={cn(
                          'group block w-full rounded-lg border-l-[3px] bg-surface-subtle/65 px-2.5 py-1.5 text-left text-[11.5px] leading-snug text-foreground/85 hover:bg-primary-soft/35 transition-colors cursor-pointer',
                          activeColorOpt.quoteBorderClass,
                        )}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="line-clamp-2 break-words">“{ann.quote}”</span>
                          <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground group-hover:text-primary">
                            <span className="hidden sm:inline opacity-0 group-hover:opacity-100 transition-opacity">
                              {t('ai.reanchor.locateExcerpt')}
                            </span>
                            <ArrowUpRight className="h-3 w-3" />
                          </span>
                        </div>
                      </button>
                    )}

                    {isHiddenLangOnly && (
                      <button
                        type="button"
                        data-testid={`annotation-open-split-${ann.id}`}
                        onClick={() => handleLocateExcerpt(ann, langs[0])}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/45 px-2 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft/75 cursor-pointer"
                      >
                        <span>{hiddenLangLabel}</span>
                        <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                )}

                {/* Self-contained Original Question Summary (no stale thread link) */}
                {ann.question && (
                  <div className="rounded-md bg-surface-subtle/50 px-2 py-1 text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground/80">
                      {isEn ? 'Q: ' : '原提问：'}
                    </span>
                    <span className="break-words">{ann.question}</span>
                  </div>
                )}

                {/* Body (Primary visual focus): Edit Form OR Markdown/Text Content with 4-line clamp */}
                {isEditing ? (
                  <div className="space-y-1.5">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={4}
                      maxLength={2000}
                      className="w-full rounded-lg border border-border-strong bg-background p-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setEditingId(null);
                          setEditDraft('');
                        }}
                      >
                        {isEn ? 'Cancel' : '取消'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        disabled={!editDraft.trim()}
                        onClick={() => void handleSaveEdit(ann)}
                      >
                        <Check className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Save' : '保存修改'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div
                      className={cn(
                        'text-[13px] leading-relaxed text-foreground break-words',
                        isLongBody && !isExpanded && 'line-clamp-4',
                      )}
                    >
                      {ann.origin === 'ai' || ann.origin === 'ai_edited' ? (
                        <AiMarkdown content={ann.answerExcerpt} />
                      ) : (
                        <p className="whitespace-pre-wrap">{ann.answerExcerpt}</p>
                      )}
                    </div>
                    {isLongBody && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [ann.id]: !prev[ann.id] }))
                        }
                        className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3 w-3" />
                            {isEn ? 'Show less' : '收起'}
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3 w-3" />
                            {isEn ? 'Expand more' : '展开更多'}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Quiet Footer: Timestamp + Collapsed Single-Pill Color Switcher (zero duplicate Palette button) */}
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                    <span className="tabular-nums">
                      {new Date(ann.updatedAt ?? ann.createdAt).toLocaleString(
                        isEn ? 'en-US' : 'zh-CN',
                        { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
                      )}
                    </span>

                    {scope === 'excerpt' && (
                      <button
                        type="button"
                        data-testid={`annotation-color-toggle-${ann.id}`}
                        aria-expanded={openColorPickerAnnId === ann.id}
                        onClick={() =>
                          setOpenColorPickerAnnId((prev) => (prev === ann.id ? null : ann.id))
                        }
                        title={
                          isEn
                            ? 'Switch wavy underline color'
                            : '点击切换波浪线配色'
                        }
                        className="inline-flex max-w-[11rem] items-center gap-1.5 rounded-full border border-border/75 bg-surface-subtle/45 px-2 py-0.5 text-[10px] text-muted-foreground hover:border-border-strong hover:text-foreground transition-colors cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={cn('h-2 w-2 shrink-0 rounded-full', activeColorOpt.swatchClass)}
                        />
                        <span className="min-w-0 truncate">
                          {getColorLegendNote('underline', activeUnderlineColor) ??
                            getStudyColorImmutablePrefix('underline', activeUnderlineColor, locale)}
                        </span>
                        <ChevronDown
                          className={cn(
                            'h-2.5 w-2.5 shrink-0 transition-transform',
                            openColorPickerAnnId === ann.id && 'rotate-180',
                          )}
                          strokeWidth={2}
                        />
                      </button>
                    )}
                  </div>

                  {scope === 'excerpt' && openColorPickerAnnId === ann.id && (
                    <div
                      data-testid={`annotation-color-picker-${ann.id}`}
                      className="flex flex-wrap items-center justify-end gap-1.5 rounded-lg border border-border/70 bg-surface-subtle/50 px-2 py-1.5"
                    >
                      <span
                        className={cn(
                          'mr-auto text-[10px] font-medium text-muted-foreground underline decoration-wavy decoration-[1.25px] underline-offset-2 select-none',
                          activeColorOpt.waveDecorationClass,
                        )}
                      >
                        {t('annotations.underlineColor')}
                      </span>
                      <div
                        role="group"
                        aria-label={isEn ? 'Switch wavy underline color' : '切换波浪线颜色'}
                        className="inline-flex items-center gap-1.5"
                      >
                        {UNDERLINE_COLOR_OPTIONS.map((opt) => {
                          const active = activeUnderlineColor === opt.color;
                          const swatchTooltip = formatStudyColorTooltip(
                            'underline',
                            opt.color,
                            colorLegends,
                            locale,
                          );
                          return (
                            <button
                              key={opt.color}
                              type="button"
                              data-testid={`annotation-color-swatch-${ann.id}-${opt.color}`}
                              aria-pressed={active}
                              aria-label={swatchTooltip}
                              title={swatchTooltip}
                              onClick={() => {
                                void updateConceptAnnotation(conceptId, ann.id, {
                                  underlineColor: opt.color,
                                });
                                setOpenColorPickerAnnId(null);
                              }}
                              className={cn(
                                'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full cursor-pointer transition-all',
                                'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                                opt.swatchClass,
                                active
                                  ? 'ring-2 ring-offset-1 ring-offset-surface ring-foreground/75 scale-105'
                                  : 'opacity-65 hover:opacity-100 hover:scale-105',
                              )}
                            >
                              {active ? (
                                <Check
                                  className="h-2.5 w-2.5 text-white drop-shadow-[0_0.5px_1px_rgba(0,0,0,0.45)]"
                                  strokeWidth={2.75}
                                  aria-hidden="true"
                                />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Bottom Composer */}
      <form
        onSubmit={(e) => void handleAddConceptNote(e)}
        className="shrink-0 border-t border-border bg-surface px-3 py-2.5 space-y-1.5"
      >
        <div className="flex items-end gap-1.5">
          <textarea
            data-testid="annotations-new-note-input"
            value={newNoteDraft}
            onChange={(e) => setNewNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleAddConceptNote(e);
              }
            }}
            rows={2}
            maxLength={2000}
            placeholder={
              isEn
                ? 'Write a note for this concept... (Ctrl+Enter to post)'
                : '写一条本知识点批注…（Ctrl+Enter 快速发布）'
            }
            className="min-w-0 flex-1 resize-none rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <Button
            type="submit"
            size="sm"
            variant="default"
            data-testid="annotations-new-note-submit"
            disabled={!newNoteDraft.trim() || submittingNew}
            className="h-8 shrink-0 px-2.5"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
        </div>
      </form>
    </div>
  );
}
