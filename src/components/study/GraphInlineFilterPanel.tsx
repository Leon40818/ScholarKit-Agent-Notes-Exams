import React, { useCallback, useMemo, useRef } from 'react';
import {
  Bookmark,
  Crosshair,
  EyeOff,
  FileCheck2,
  Flag,
  Palette,
  Power,
  RotateCcw,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { CompiledQuestion, ImportanceTier, MasteryLevel } from '@schema/index';
import { useColorLegends, useConceptFilter, useStudy } from '@/engine/study-context';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import {
  computeFacetCounts,
  evaluateConceptFilter,
  type ConceptFilterState,
  type StudySignalFilter,
} from '@/lib/concept-filter';
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
} from '@/lib/concept-importance';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { MASTERY_LEVELS } from '@/lib/mastery';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { InlineCollapsibleFilterBar } from '@/components/ui/inline-collapsible-filter-bar';
import { FilterSection } from '@/components/ui/unified-filter-popover';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const WEAK_LEVELS: readonly MasteryLevel[] = [1, 2, 3];
const PROFICIENT_LEVELS: readonly MasteryLevel[] = [4, 5];

const SIGNAL_OPTIONS: readonly { key: StudySignalFilter; zh: string; en: string }[] = [
  { key: 'has_note', zh: '有批注', en: 'Has Note' },
  { key: 'has_wrong', zh: '有错题', en: 'Has Mistake' },
  { key: 'fsrs_due', zh: '待复习记忆卡', en: 'Review Due' },
];

const EN_BUILTIN_PRESET_NAMES: Record<string, string> = {
  'builtin-hide-low-importance': 'Hide Low Priority (S/A/B)',
  'builtin-core-focus-sa': 'Must-Know Sprint (S/A Only)',
  'builtin-weak-lte-3': 'Weak (≤L3)',
  'builtin-all-flagged': 'All Flagged',
  'builtin-unresolved-wrong': 'Unresolved Mistakes',
  'builtin-has-note': 'Has Personal Note',
};

function sameLevels(a: readonly MasteryLevel[], b: readonly MasteryLevel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameTiers(a: readonly ImportanceTier[], b: readonly ImportanceTier[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Counts only filter facets inside the collapsible body (excluding top-row search/scope).
 */
function countHiddenGraphFacets(filter: ConceptFilterState): number {
  let count = 0;
  if (
    filter.flagMode === 'any_flagged' ||
    filter.flagMode === 'unflagged' ||
    (filter.flagMode === 'colors' && filter.flagColors.length > 0)
  ) {
    count++;
  }
  if (
    filter.mastery.mode === 'comparator' ||
    filter.mastery.mode === 'unassessed_only' ||
    (filter.mastery.mode === 'levels' &&
      ((filter.mastery.selectedLevels?.length ?? 0) > 0 || filter.mastery.includeUnassessed))
  ) {
    count++;
  }
  if ((filter.importanceTiers?.length ?? 0) > 0) {
    count++;
  }
  if (filter.signals.length > 0) {
    count++;
  }
  if (filter.collectionIds.length > 0) {
    count++;
  }
  if (filter.priorities.length > 0) {
    count++;
  }
  return count;
}

export interface GraphClusterOption {
  id: number;
  labelEn: string;
  labelZh: string;
  count: number;
}

export interface GraphInlineFilterPanelProps {
  mode: 'dag' | 'cluster';
  conceptIds: readonly string[];
  displayedCount: number;
  totalCount: number;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchMatchCount: number;
  onLocateNext: () => void;
  dagModuleFilter: string;
  onDagModuleFilterChange: (moduleId: string) => void;
  bubbleScopeFilter: string;
  onBubbleScopeFilterChange: (scope: string) => void;
  bubbleClusters: readonly GraphClusterOption[];
  onResetAll: () => void;
}

function GraphInlineFilterPanelInner({
  mode,
  conceptIds,
  displayedCount,
  totalCount,
  searchQuery,
  onSearchQueryChange,
  searchMatchCount,
  onLocateNext,
  dagModuleFilter,
  onDagModuleFilterChange,
  bubbleScopeFilter,
  onBubbleScopeFilterChange,
  bubbleClusters,
  onResetAll,
}: GraphInlineFilterPanelProps) {
  const { activeCourse, collections, fsrsCards, navigate, openAiTutor } = useStudy();
  const {
    conceptFilter,
    setConceptFilter,
    filterEnabled,
    setFilterEnabled,
    toggleFilterEnabled,
    hasConfiguredFilters,
    filterBarOpen,
    setFilterBarOpen,
    toggleFilterBar,
    filterPresets,
    applyFilterPreset,
    courseFilterEnv,
  } = useConceptFilter();
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const facetCounts = useMemo(
    () => computeFacetCounts(conceptIds, conceptFilter, courseFilterEnv),
    [conceptIds, conceptFilter, courseFilterEnv],
  );

  const matchedIds = useMemo(
    () =>
      filterEnabled
        ? conceptIds.filter((cid) => evaluateConceptFilter(cid, conceptFilter, courseFilterEnv))
        : [...conceptIds],
    [conceptIds, filterEnabled, conceptFilter, courseFilterEnv],
  );

  const matchedIdSet = useMemo(() => new Set(matchedIds), [matchedIds]);

  const matchedFsrsCount = useMemo(
    () =>
      fsrsCards.filter((card) => Boolean(card.conceptId && matchedIdSet.has(card.conceptId))).length,
    [fsrsCards, matchedIdSet],
  );

  const matchedExamQuestions = useMemo(() => {
    if (matchedIdSet.size === 0) return [] as CompiledQuestion[];
    const seen = new Set<string>();
    const out: CompiledQuestion[] = [];
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        const key = `${exam.id}:${q.id}`;
        if (seen.has(key)) continue;
        if (q.conceptIds.some((cid) => matchedIdSet.has(cid))) {
          seen.add(key);
          out.push(q);
        }
      }
    }
    return out;
  }, [activeCourse.exams, matchedIdSet]);

  const hiddenConfiguredCount = useMemo(
    () => countHiddenGraphFacets(conceptFilter),
    [conceptFilter],
  );
  const hiddenActiveCount = filterEnabled ? hiddenConfiguredCount : 0;

  const hasScopeFilter = mode === 'dag' ? dagModuleFilter !== 'all' : bubbleScopeFilter !== 'all';
  const hasSearch = searchQuery.trim().length > 0;
  const totalActiveCount =
    hiddenConfiguredCount + (hasScopeFilter ? 1 : 0) + (hasSearch ? 1 : 0);

  const selectedLevels: MasteryLevel[] = useMemo(() => {
    if (conceptFilter.mastery.mode === 'levels') {
      return [...(conceptFilter.mastery.selectedLevels ?? [])];
    }
    return [];
  }, [conceptFilter.mastery]);

  const includeUnassessed =
    conceptFilter.mastery.mode === 'unassessed_only' ||
    (conceptFilter.mastery.mode === 'levels' && Boolean(conceptFilter.mastery.includeUnassessed));

  const selectedImportanceTiers = conceptFilter.importanceTiers ?? [];
  const isWeakQuickActive = !includeUnassessed && sameLevels(selectedLevels, WEAK_LEVELS);
  const isProficientQuickActive =
    !includeUnassessed && sameLevels(selectedLevels, PROFICIENT_LEVELS);
  const isHideLowImportanceActive =
    filterEnabled && sameTiers(selectedImportanceTiers, HIDE_LOW_IMPORTANCE_TIERS);
  const isCoreFocusActive =
    filterEnabled && sameTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS);

  const toggleFlagColor = useCallback(
    (color: FlagColor, checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const current = prev.flagMode === 'colors' ? prev.flagColors : [];
        const next = checked
          ? STUDY_COLORS.filter((c) => current.includes(c) || c === color)
          : current.filter((c) => c !== color);
        return {
          ...prev,
          flagMode: next.length > 0 ? 'colors' : 'any',
          flagColors: next,
        };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const toggleMasteryLevel = useCallback(
    (level: MasteryLevel, checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const curLevels =
          prev.mastery.mode === 'levels' ? [...(prev.mastery.selectedLevels ?? [])] : [];
        const curUnassessed =
          prev.mastery.mode === 'unassessed_only' ||
          (prev.mastery.mode === 'levels' && Boolean(prev.mastery.includeUnassessed));
        const nextLevels = checked
          ? Array.from(new Set([...curLevels, level])).sort((a, b) => a - b)
          : curLevels.filter((l) => l !== level);
        if (nextLevels.length === 0 && !curUnassessed) {
          return {
            ...prev,
            mastery: { ...prev.mastery, mode: 'any', selectedLevels: [], includeUnassessed: false },
          };
        }
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'levels',
            selectedLevels: nextLevels,
            includeUnassessed: curUnassessed,
          },
        };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const toggleIncludeUnassessed = useCallback(
    (checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const curLevels =
          prev.mastery.mode === 'levels' ? [...(prev.mastery.selectedLevels ?? [])] : [];
        if (curLevels.length === 0 && !checked) {
          return {
            ...prev,
            mastery: { ...prev.mastery, mode: 'any', selectedLevels: [], includeUnassessed: false },
          };
        }
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'levels',
            selectedLevels: curLevels,
            includeUnassessed: checked,
          },
        };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const applyQuickMasteryLevels = useCallback(
    (levels: readonly MasteryLevel[]) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const already =
          prev.mastery.mode === 'levels' &&
          !prev.mastery.includeUnassessed &&
          sameLevels(prev.mastery.selectedLevels ?? [], levels);
        return {
          ...prev,
          mastery: already
            ? { ...prev.mastery, mode: 'any', selectedLevels: [], includeUnassessed: false }
            : {
                ...prev.mastery,
                mode: 'levels',
                selectedLevels: [...levels],
                includeUnassessed: false,
              },
        };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const toggleImportanceTier = useCallback(
    (tier: ImportanceTier) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const cur = prev.importanceTiers ?? [];
        const next = cur.includes(tier)
          ? cur.filter((item) => item !== tier)
          : IMPORTANCE_TIERS.filter((tItem) => cur.includes(tItem) || tItem === tier);
        return { ...prev, importanceTiers: next };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const applyQuickImportanceTiers = useCallback(
    (tiers: readonly ImportanceTier[]) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const already = sameTiers(prev.importanceTiers ?? [], tiers);
        return { ...prev, importanceTiers: already ? [] : [...tiers] };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const toggleSignal = useCallback(
    (sig: StudySignalFilter, checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const next = checked
          ? Array.from(new Set([...prev.signals, sig]))
          : prev.signals.filter((s) => s !== sig);
        return { ...prev, signals: next };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const toggleCollection = useCallback(
    (collectionId: string, checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const next = checked
          ? Array.from(new Set([...prev.collectionIds, collectionId]))
          : prev.collectionIds.filter((id) => id !== collectionId);
        return { ...prev, collectionIds: next };
      });
    },
    [setConceptFilter, setFilterEnabled],
  );

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (conceptFilter.flagMode === 'colors' && conceptFilter.flagColors.length > 0) {
      for (const color of conceptFilter.flagColors) {
        chips.push({
          id: `flag:${color}`,
          label: formatStudyColorTooltip('flag', color, colorLegends, locale),
          onRemove: () => toggleFlagColor(color, false),
        });
      }
    } else if (
      conceptFilter.flagMode === 'any_flagged' ||
      conceptFilter.flagMode === 'unflagged'
    ) {
      chips.push({
        id: `flag:${conceptFilter.flagMode}`,
        label:
          conceptFilter.flagMode === 'any_flagged'
            ? isEn
              ? 'Any Flagged'
              : '任意标旗'
            : isEn
              ? 'Unflagged'
              : '未标旗',
        onRemove: () =>
          setConceptFilter((prev) => ({ ...prev, flagMode: 'any', flagColors: [] })),
      });
    }

    if (selectedLevels.length > 0 || includeUnassessed) {
      const parts: string[] = [];
      if (selectedLevels.length > 0) {
        parts.push(
          isEn ? `Mastery ${selectedLevels.join(',')}` : `掌握度 ${selectedLevels.join('/')}分`,
        );
      }
      if (includeUnassessed) {
        parts.push(isEn ? 'Unassessed' : '未评估');
      }
      chips.push({
        id: 'mastery',
        label: parts.join(' + '),
        onRemove: () =>
          setConceptFilter((prev) => ({
            ...prev,
            mastery: { ...prev.mastery, mode: 'any', selectedLevels: [], includeUnassessed: false },
          })),
      });
    }

    if (selectedImportanceTiers.length > 0) {
      chips.push({
        id: 'importance',
        label: isEn
          ? `Importance ${selectedImportanceTiers.join('/')}`
          : `重要度 ${selectedImportanceTiers.join('/')}`,
        onRemove: () => setConceptFilter((prev) => ({ ...prev, importanceTiers: [] })),
      });
    }

    for (const sig of conceptFilter.signals) {
      const opt = SIGNAL_OPTIONS.find((s) => s.key === sig);
      if (opt) {
        chips.push({
          id: `signal:${sig}`,
          label: isEn ? opt.en : opt.zh,
          onRemove: () => toggleSignal(sig, false),
        });
      }
    }

    for (const colId of conceptFilter.collectionIds) {
      const col = collections.find((c) => c.id === colId);
      if (col) {
        chips.push({
          id: `col:${colId}`,
          label: col.name,
          onRemove: () => toggleCollection(colId, false),
        });
      }
    }

    return chips;
  }, [
    conceptFilter.flagMode,
    conceptFilter.flagColors,
    conceptFilter.signals,
    conceptFilter.collectionIds,
    selectedLevels,
    includeUnassessed,
    selectedImportanceTiers,
    colorLegends,
    locale,
    isEn,
    collections,
    toggleFlagColor,
    toggleSignal,
    toggleCollection,
    setConceptFilter,
  ]);

  const handleLaunchAiReview = () => {
    if (matchedIds.length === 0) return;
    const pinned = matchedIds.slice(0, 8);
    const names = pinned
      .map((cid) => {
        const rec = activeCourse.concepts[cid];
        return rec
          ? pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, rec.concept.titleZh)
          : cid;
      })
      .join(' / ');
    openAiTutor({
      conceptId: pinned[0],
      conceptIds: pinned,
      sourceLabel: isEn
        ? `Graph Focus (${matchedIds.length})`
        : `图谱聚焦复盘（${matchedIds.length} 项）`,
      promptPreset: isEn
        ? `Review these ${pinned.length} filtered concepts from the knowledge graph (${names}): highlight their connections, shared exam traps, and priority order.`
        : `请围绕知识图谱筛选出的这 ${pinned.length} 个知识点（${names}）做集中串讲：梳理它们的先修/对比脉络、易错考坑与复习先后顺序。`,
      promptModeId: 'exam_trap',
      autoSubmit: false,
      startNewThread: true,
    });
  };

  const scopeCountTotal = Object.keys(activeCourse.concepts).length;

  return (
    <InlineCollapsibleFilterBar
      open={filterBarOpen}
      onOpenChange={setFilterBarOpen}
      filterGroupId="concept-filter"
      triggerRef={triggerRef}
      hiddenActiveCount={hiddenActiveCount}
      totalActiveCount={totalActiveCount}
      onReset={onResetAll}
      data-testid="graph-inline-filter-bar"
      collapsedRowTestId="graph-inline-filter-collapsed"
      panelTestId="graph-inline-filter-panel"
      ariaLabel={isEn ? 'Knowledge graph filter bar' : '知识图谱统一筛选栏'}
      collapsedBar={
        <>
          {/* Single Global Graph Search Input */}
          <div className="relative flex min-w-0 flex-1 items-center sm:flex-none">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              type="text"
              data-testid="graph-unified-search-input"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onLocateNext();
                }
              }}
              placeholder={
                isEn ? 'Search graph nodes (EN / ZH)...' : '搜图谱节点（中/英）...'
              }
              aria-label={isEn ? 'Search graph nodes' : '搜索图谱节点'}
              className="h-8 w-full min-w-[150px] sm:w-52 rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label={isEn ? 'Clear search' : '清空搜索'}
                className="absolute right-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {searchQuery.trim() && (
            <Button
              type="button"
              size="xs"
              variant={searchMatchCount > 0 ? 'soft' : 'outline'}
              disabled={searchMatchCount === 0}
              data-testid="graph-locate-match-btn"
              onClick={onLocateNext}
              className="h-8 shrink-0 tabular-nums"
            >
              <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
              {searchMatchCount > 0
                ? isEn
                  ? `Locate (${searchMatchCount})`
                  : `定位 (${searchMatchCount})`
                : isEn
                  ? 'No matches'
                  : '无匹配'}
            </Button>
          )}

          {/* Single Scope Selector (DAG: Modules; Bubble: Topic Clusters + Modules) */}
          {mode === 'dag' ? (
            activeCourse.modules.length > 1 && (
              <UnifiedSelect<string>
                data-testid="graph-scope-select"
                size="sm"
                value={dagModuleFilter}
                onChange={onDagModuleFilterChange}
                ariaLabel={isEn ? 'Filter graph by chapter' : '按章节筛选图谱'}
                hoverMarquee
                wrapOptionLabels
                className="max-w-[220px] min-w-0"
                preferredPopoverWidth={270}
                triggerClassName="bg-background"
                options={[
                  {
                    value: 'all',
                    label: isEn ? 'All modules' : '全部章节',
                    badge: String(scopeCountTotal),
                  },
                  ...activeCourse.modules.map((m) => ({
                    value: m.meta.id,
                    label: `${m.meta.week ? `Week ${m.meta.week} · ` : ''}${pickText(m.meta.title)}`,
                    badge: String(m.conceptIds.length),
                  })),
                ]}
              />
            )
          ) : (
            <UnifiedSelect<string>
              data-testid="graph-scope-select"
              size="sm"
              value={bubbleScopeFilter}
              onChange={onBubbleScopeFilterChange}
              ariaLabel={isEn ? 'Filter by cluster or chapter' : '按主题组或章节筛选'}
              hoverMarquee
              wrapOptionLabels
              className="max-w-[220px] min-w-0"
              preferredPopoverWidth={270}
              triggerClassName="bg-background"
              options={[
                {
                  value: 'all',
                  label: isEn ? 'All topics / chapters' : '全部主题 / 章节',
                },
                ...bubbleClusters.map((c) => ({
                  value: `cluster:${c.id}`,
                  label: isEn ? c.labelEn : c.labelZh,
                  badge: String(c.count),
                  group: isEn ? 'Topic Clusters' : '自动主题分组',
                })),
                ...(activeCourse.modules.length > 1
                  ? activeCourse.modules.map((m) => ({
                      value: `module:${m.meta.id}`,
                      label: `${m.meta.week ? `W${m.meta.week} · ` : `U${m.meta.order} · `}${pickText(m.meta.title)}`,
                      badge: String(m.conceptIds.length),
                      group: isEn ? 'Course Chapters' : '所属章节',
                    }))
                  : []),
              ]}
            />
          )}

          {/* Quick Single-Truth Hide Low Priority (C/D) Switch */}
          <button
            type="button"
            data-testid="graph-hide-low-importance-btn"
            aria-pressed={isHideLowImportanceActive}
            onClick={() => applyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
              isHideLowImportanceActive
                ? 'border-primary/50 bg-primary-soft/65 text-primary'
                : 'border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground',
            )}
            title={
              isEn
                ? 'Hide C/D low-importance concepts (keeps S/A/B core concepts)'
                : '隐藏 C/D 低重要度知识点，聚焦 S/A/B 核心考点'
            }
          >
            <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Hide Low (C/D)' : '隐藏低优 (C/D)'}</span>
          </button>
        </>
      }
      collapsedActions={
        <>
          <span
            data-testid="graph-match-count"
            className="font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            {isEn
              ? `Showing ${displayedCount} / ${totalCount}`
              : `显示 ${displayedCount} / ${totalCount}`}
          </span>

          <UnifiedFilterTrigger
            variant="inline-expand"
            open={filterBarOpen}
            onToggle={toggleFilterBar}
            activeCount={hiddenActiveCount}
            enabled={filterEnabled}
            onToggleEnabled={toggleFilterEnabled}
            showPauseToggle={hasConfiguredFilters}
            collapsedLabel={isEn ? 'More Filters' : '更多筛选'}
            expandedLabel={isEn ? 'Collapse' : '收起筛选'}
            shortcutHint="\\"
            title={
              isEn
                ? 'Toggle multi-facet graph filters (shortcut \\)'
                : '展开或收起多维组合筛选（快捷键 \\）'
            }
            size="xs"
            filterGroupId="concept-filter"
            triggerRef={triggerRef}
            data-testid="graph-filter-toggle"
            pauseTestId="graph-filter-enable-toggle"
          />

          {totalActiveCount > 0 && (
            <button
              type="button"
              data-testid="graph-filter-reset"
              onClick={onResetAll}
              title={isEn ? 'Clear all filters' : '清空全部筛选条件'}
              aria-label={isEn ? 'Clear all filters' : '清空全部筛选条件'}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground whitespace-nowrap hover:bg-surface-subtle hover:text-sem-core transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Clear' : '清空'}</span>
            </button>
          )}
        </>
      }
      activeChipsBar={
        !filterBarOpen && activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {!filterEnabled && (
              <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                {isEn ? 'Paused' : '已暂停'}
              </span>
            )}
            {activeChips.map((chip) => (
              <span
                key={chip.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/45 pl-2 pr-1 py-0.5 text-[11px] font-medium text-primary',
                  !filterEnabled && 'opacity-55',
                )}
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={isEn ? `Remove ${chip.label}` : `移除 ${chip.label}`}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-primary/15 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={2} />
                </button>
              </span>
            ))}
          </div>
        ) : null
      }
      footerSummary={
        isEn
          ? `Showing ${displayedCount} of ${totalCount} concepts`
          : `当前显示 ${displayedCount} / ${totalCount} 知识点`
      }
      doneTestId="graph-inline-filter-done"
    >
      {/* Presets & Enable/Pause Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {isEn ? 'Presets:' : '预设方案:'}
          </span>
          {filterPresets.slice(0, 6).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyFilterPreset(preset.id)}
              className="rounded-md border border-border bg-surface-subtle/60 px-2 py-0.5 text-[11px] text-foreground/85 hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
            >
              {isEn ? (EN_BUILTIN_PRESET_NAMES[preset.id] ?? preset.name) : preset.name}
            </button>
          ))}
        </div>

        {hasConfiguredFilters && (
          <button
            type="button"
            onClick={toggleFilterEnabled}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
              filterEnabled
                ? 'border-sem-ok/40 bg-sem-ok-soft/45 text-sem-ok'
                : 'border-border bg-surface-subtle text-muted-foreground',
            )}
          >
            <Power className="h-3 w-3" strokeWidth={1.75} />
            <span>{filterEnabled ? (isEn ? 'Active' : '筛选生效中') : isEn ? 'Paused' : '已暂停'}</span>
          </button>
        )}
      </div>

      {/* 5-Color Flags + Single Color Legend Trigger */}
      <FilterSection
        title={isEn ? 'Flags' : '旗标筛选'}
        className="border-t border-border/70 pt-2.5"
        action={
          <button
            type="button"
            data-testid="graph-flag-legend-btn"
            onClick={() => openColorLegendEditor('flag')}
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
          >
            <Palette className="h-3 w-3" strokeWidth={1.75} />
            <span>{t('selection.colorLegendBtn')}</span>
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <FilterCheckbox
            checked={conceptFilter.flagMode === 'any_flagged'}
            onChange={(checked) => {
              setFilterEnabled(true);
              setConceptFilter((prev) => ({
                ...prev,
                flagMode: checked ? 'any_flagged' : 'any',
                flagColors: [],
              }));
            }}
            label={isEn ? 'Any Flagged' : '任意标旗'}
            count={facetCounts.anyFlagged}
          />
          {STUDY_COLORS.map((color) => {
            const meta = FLAG_META[color];
            const checked =
              conceptFilter.flagMode === 'colors' && conceptFilter.flagColors.includes(color);
            const label = formatStudyColorTooltip('flag', color, colorLegends, locale);
            return (
              <FilterCheckbox
                key={color}
                data-testid={`graph-flag-check-${color}`}
                checked={checked}
                onChange={(next) => toggleFlagColor(color, next)}
                icon={<Flag className={cn('h-3 w-3', meta.textClass)} strokeWidth={1.8} />}
                label={label}
                count={facetCounts.flagColors[color]}
              />
            );
          })}
        </div>
      </FilterSection>

      {/* Mastery 1–5 + Unassessed */}
      <FilterSection
        title={isEn ? 'Mastery Level' : '掌握程度'}
        className="border-t border-border/70 pt-2.5"
        action={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyQuickMasteryLevels(WEAK_LEVELS)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                isWeakQuickActive
                  ? 'bg-sem-core-soft text-sem-core'
                  : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              {isEn ? 'Weak 1–3' : '薄弱 1–3分'}
            </button>
            <button
              type="button"
              onClick={() => applyQuickMasteryLevels(PROFICIENT_LEVELS)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                isProficientQuickActive
                  ? 'bg-sem-ok-soft text-sem-ok'
                  : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              {isEn ? 'Proficient 4–5' : '熟练 4–5分'}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {MASTERY_LEVELS.map((lv) => (
            <FilterCheckbox
              key={lv.level}
              checked={selectedLevels.includes(lv.level)}
              onChange={(next) => toggleMasteryLevel(lv.level, next)}
              label={isEn ? `L${lv.level}` : `${lv.level}分·${lv.label}`}
              count={facetCounts.masteryLevels[lv.level]}
            />
          ))}
          <FilterCheckbox
            checked={includeUnassessed}
            onChange={toggleIncludeUnassessed}
            label={isEn ? 'Unassessed' : '未评估'}
            count={facetCounts.unassessed}
          />
        </div>
      </FilterSection>

      {/* Importance S–D Tiers */}
      <FilterSection
        title={isEn ? 'Exam Importance (S–D)' : '重要度分层（S–D）'}
        className="border-t border-border/70 pt-2.5"
        action={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                isHideLowImportanceActive
                  ? 'bg-primary-soft text-primary'
                  : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              {isEn ? 'Hide C/D' : '隐藏低优 C/D'}
            </button>
            <button
              type="button"
              onClick={() => applyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                isCoreFocusActive
                  ? 'bg-sem-core-soft text-sem-core'
                  : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              {isEn ? 'Focus S/A' : '聚焦必考 S/A'}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {IMPORTANCE_TIERS.map((tier) => {
            const meta = IMPORTANCE_TIER_META[tier];
            return (
              <FilterCheckbox
                key={tier}
                data-testid={`graph-importance-tier-${tier}`}
                checked={selectedImportanceTiers.includes(tier)}
                onChange={() => toggleImportanceTier(tier)}
                icon={<span className={cn('h-2 w-2 rounded-full', meta.dotClass)} />}
                label={isEn ? `${tier} · ${meta.labelEn}` : `${tier} · ${meta.labelZh}`}
                count={facetCounts.importanceTiers[tier]}
              />
            );
          })}
        </div>
      </FilterSection>

      {/* Study Signals & Collections */}
      <FilterSection
        title={isEn ? 'Study Signals & Collections' : '学习信号与收藏夹'}
        className="border-t border-border/70 pt-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          {SIGNAL_OPTIONS.map((sig) => (
            <FilterCheckbox
              key={sig.key}
              checked={conceptFilter.signals.includes(sig.key)}
              onChange={(next) => toggleSignal(sig.key, next)}
              label={isEn ? sig.en : sig.zh}
              count={facetCounts.signals[sig.key]}
            />
          ))}
          {collections.map((col) => (
            <FilterCheckbox
              key={col.id}
              checked={conceptFilter.collectionIds.includes(col.id)}
              onChange={(next) => toggleCollection(col.id, next)}
              icon={<Bookmark className="h-3 w-3 text-primary" strokeWidth={1.75} />}
              label={col.name}
              count={facetCounts.collectionIds[col.id] ?? 0}
            />
          ))}
        </div>
      </FilterSection>

      {/* Action Relays for Filtered Graph Subset */}
      {matchedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-[11px]">
          <span className="text-muted-foreground">
            {isEn
              ? `Next step for ${matchedIds.length} matched concepts:`
              : `针对当前命中的 ${matchedIds.length} 个知识点发起接力学习：`}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {matchedFsrsCount > 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  navigate({
                    view: 'flashcards',
                    conceptIds: matchedIds,
                    scopeLabel: isEn
                      ? `Graph (${matchedIds.length} concepts)`
                      : `图谱命中 (${matchedIds.length} 考点)`,
                  })
                }
              >
                <Wand2 className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? `Flashcards (${matchedFsrsCount})` : `记忆卡抽背 (${matchedFsrsCount})`}
              </Button>
            )}
            {matchedExamQuestions.length > 0 && activeCourse.exams[0] && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() =>
                  navigate({
                    view: 'exam',
                    examId: activeCourse.exams[0].id,
                    customTitle: isEn
                      ? `Graph Targeted Exam (${matchedExamQuestions.length} Qs)`
                      : `图谱专项组卷 (${matchedExamQuestions.length} 题)`,
                    customQuestions: matchedExamQuestions,
                  })
                }
              >
                <FileCheck2 className="h-3 w-3" strokeWidth={1.75} />
                {isEn
                  ? `Targeted Exam (${matchedExamQuestions.length})`
                  : `专项组卷 (${matchedExamQuestions.length})`}
              </Button>
            )}
            <Button type="button" size="xs" variant="soft" onClick={handleLaunchAiReview}>
              <Sparkles className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'AI Focused Review' : 'AI 集中复盘'}
            </Button>
          </div>
        </div>
      )}
    </InlineCollapsibleFilterBar>
  );
}

export const GraphInlineFilterPanel = React.memo(GraphInlineFilterPanelInner);
