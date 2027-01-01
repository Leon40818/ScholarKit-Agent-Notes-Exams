import React, { useCallback, useId, useMemo, useRef } from 'react';
import {
  ArrowUpDown,
  Calendar,
  Flag,
  Palette,
  Power,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ImportanceTier } from '@schema/index';
import { useColorLegends, useConceptFilter } from '@/engine/study-context';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import {
  computeFacetCounts,
  type ConceptFilterState,
  type StudySignalFilter,
} from '@/lib/concept-filter';

type MasteryLevel = 1 | 2 | 3 | 4 | 5;
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
} from '@/lib/concept-importance';
import {
  DEFAULT_DATE_RANGE_FILTER,
  isDateRangeActive,
  type DateRangeFilterState,
  type DateRangePreset,
} from '@/lib/date-filter';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { MASTERY_LEVELS } from '@/lib/mastery';
import type { DateSortOption } from '@/components/retention/DateFilterSortBar';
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

const DATE_PRESETS: readonly { id: DateRangePreset; zh: string; en: string }[] = [
  { id: 'all', zh: '全部时间', en: 'All time' },
  { id: 'today', zh: '今天', en: 'Today' },
  { id: '7d', zh: '近 7 天', en: '7 days' },
  { id: '30d', zh: '近 30 天', en: '30 days' },
  { id: 'custom', zh: '自定义', en: 'Custom' },
];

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
 * Counts only facets living inside the collapsible panel (explicitly excluding `collectionIds`
 * and top-row `query`), eliminating ghost badge counts in collection scope.
 */
function countHiddenCollectionFacets(filter: ConceptFilterState): number {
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
  if (filter.priorities.length > 0) {
    count++;
  }
  return count;
}

export interface CollectionsInlineFilterPanelProps<TSort extends string> {
  activeIds: readonly string[];
  matchedCount: number;
  dateFilter: DateRangeFilterState;
  onDateFilterChange: (next: DateRangeFilterState) => void;
  sortValue: TSort;
  sortOptions: readonly DateSortOption<TSort>[];
  onSortChange: (next: TSort) => void;
  onLaunchAiReview?: () => void;
}

function CollectionsInlineFilterPanelInner<TSort extends string>({
  activeIds,
  matchedCount,
  dateFilter,
  onDateFilterChange,
  sortValue,
  sortOptions,
  onSortChange,
  onLaunchAiReview,
}: CollectionsInlineFilterPanelProps<TSort>) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const {
    conceptFilter,
    setConceptFilter,
    resetConceptFilter,
    filterEnabled,
    setFilterEnabled,
    toggleFilterEnabled,
    filterBarOpen,
    setFilterBarOpen,
    filterPresets,
    applyFilterPreset,
    courseFilterEnv,
  } = useConceptFilter();
  const { colorLegends, openColorLegendEditor } = useColorLegends();

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const reactId = useId();
  const panelControlId = `collections-inline-filter-${reactId}`;

  // Strip collectionIds so counts and badges stay 100% scoped to current group
  const scopedFilter = useMemo<ConceptFilterState>(
    () =>
      conceptFilter.collectionIds.length > 0
        ? { ...conceptFilter, collectionIds: [] }
        : conceptFilter,
    [conceptFilter],
  );

  const facetCounts = useMemo(
    () => computeFacetCounts(activeIds, scopedFilter, courseFilterEnv),
    [activeIds, scopedFilter, courseFilterEnv],
  );

  const hiddenActiveCount = useMemo(
    () => (filterEnabled ? countHiddenCollectionFacets(scopedFilter) : 0),
    [filterEnabled, scopedFilter],
  );

  const hasDateActive = isDateRangeActive(dateFilter);
  const hasQuery = scopedFilter.query.trim().length > 0;
  const totalActiveCount =
    countHiddenCollectionFacets(scopedFilter) + (hasQuery ? 1 : 0) + (hasDateActive ? 1 : 0);

  const selectedLevels: MasteryLevel[] = useMemo(() => {
    if (scopedFilter.mastery.mode === 'levels') {
      return [...(scopedFilter.mastery.selectedLevels ?? [])];
    }
    return [];
  }, [scopedFilter.mastery]);

  const includeUnassessed =
    scopedFilter.mastery.mode === 'unassessed_only' ||
    (scopedFilter.mastery.mode === 'levels' && Boolean(scopedFilter.mastery.includeUnassessed));

  const selectedImportanceTiers = scopedFilter.importanceTiers ?? [];
  const isWeakQuickActive = !includeUnassessed && sameLevels(selectedLevels, WEAK_LEVELS);
  const isProficientQuickActive =
    !includeUnassessed && sameLevels(selectedLevels, PROFICIENT_LEVELS);
  const isHideLowImportanceActive = sameTiers(selectedImportanceTiers, HIDE_LOW_IMPORTANCE_TIERS);
  const isCoreFocusActive = sameTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS);

  const handleResetAll = useCallback(() => {
    resetConceptFilter();
    onDateFilterChange({ ...DEFAULT_DATE_RANGE_FILTER });
  }, [resetConceptFilter, onDateFilterChange]);

  const toggleFlagColor = useCallback(
    (color: FlagColor, checked: boolean) => {
      setFilterEnabled(true);
      setConceptFilter((prev) => {
        const current = prev.flagMode === 'colors' ? prev.flagColors : [];
        const next = checked
          ? Array.from(new Set([...current, color]))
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

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (scopedFilter.flagMode === 'colors' && scopedFilter.flagColors.length > 0) {
      for (const color of scopedFilter.flagColors) {
        chips.push({
          id: `flag:${color}`,
          label: formatStudyColorTooltip('flag', color, colorLegends, locale),
          onRemove: () => toggleFlagColor(color, false),
        });
      }
    } else if (scopedFilter.flagMode === 'any_flagged' || scopedFilter.flagMode === 'unflagged') {
      chips.push({
        id: `flag:${scopedFilter.flagMode}`,
        label:
          scopedFilter.flagMode === 'any_flagged'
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

    for (const sig of scopedFilter.signals) {
      const opt = SIGNAL_OPTIONS.find((s) => s.key === sig);
      if (opt) {
        chips.push({
          id: `signal:${sig}`,
          label: isEn ? opt.en : opt.zh,
          onRemove: () => toggleSignal(sig, false),
        });
      }
    }

    if (hasDateActive) {
      const p = DATE_PRESETS.find((item) => item.id === dateFilter.preset);
      chips.push({
        id: 'date',
        label:
          dateFilter.preset === 'custom'
            ? `${dateFilter.fromDate || '…'} ~ ${dateFilter.toDate || '…'}`
            : p
              ? isEn
                ? p.en
                : p.zh
              : isEn
                ? 'Date filtered'
                : '已按日期筛选',
        onRemove: () => onDateFilterChange({ ...DEFAULT_DATE_RANGE_FILTER }),
      });
    }
    return chips;
  }, [
    scopedFilter,
    colorLegends,
    locale,
    isEn,
    selectedLevels,
    includeUnassessed,
    selectedImportanceTiers,
    hasDateActive,
    dateFilter,
    toggleFlagColor,
    toggleSignal,
    setConceptFilter,
    onDateFilterChange,
  ]);

  const collapsedBarNode = (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      {/* Single Scoped Search Box */}
      <div className="relative flex min-w-[160px] flex-1 max-w-[260px] items-center">
        <Search
          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          type="search"
          data-testid="collections-filter-search"
          value={scopedFilter.query}
          onChange={(e) => {
            setFilterEnabled(true);
            setConceptFilter((prev) => ({ ...prev, query: e.target.value }));
          }}
          placeholder={isEn ? 'Search within this group...' : '在本分组内搜索知识点...'}
          aria-label={isEn ? 'Search within this group' : '在本分组内搜索知识点'}
          className="h-7 w-full rounded-lg border border-border bg-surface-subtle/45 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-surface focus:outline-none"
        />
        {hasQuery && (
          <button
            type="button"
            onClick={() => setConceptFilter((prev) => ({ ...prev, query: '' }))}
            aria-label={isEn ? 'Clear search' : '清空搜索'}
            className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="h-3 w-3" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Inline Date Range Selector */}
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <Calendar className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">{isEn ? 'Date range' : '日期范围'}</span>
          <select
            data-testid="collections-date-preset-select"
            value={dateFilter.preset}
            onChange={(e) => {
              const preset = e.target.value as DateRangePreset;
              if (preset === 'all') {
                onDateFilterChange({ ...DEFAULT_DATE_RANGE_FILTER });
              } else {
                onDateFilterChange({ ...dateFilter, preset });
              }
            }}
            className={cn(
              'h-7 rounded-lg border px-2 text-[11px] font-medium transition-colors focus:border-primary focus:outline-none cursor-pointer',
              hasDateActive
                ? 'border-primary/45 bg-primary-soft/45 text-primary'
                : 'border-border bg-surface-subtle/45 text-foreground hover:bg-surface-subtle',
            )}
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {isEn ? p.en : p.zh}
              </option>
            ))}
          </select>
        </label>

        {dateFilter.preset === 'custom' && (
          <div className="inline-flex items-center gap-1">
            <input
              type="date"
              aria-label={isEn ? 'Start date' : '开始日期'}
              data-testid="collections-date-from"
              value={dateFilter.fromDate}
              max={dateFilter.toDate || undefined}
              onChange={(e) =>
                onDateFilterChange({
                  preset: 'custom',
                  fromDate: e.target.value,
                  toDate: dateFilter.toDate,
                })
              }
              className="h-7 rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
            />
            <span className="text-muted-foreground">—</span>
            <input
              type="date"
              aria-label={isEn ? 'End date' : '结束日期'}
              data-testid="collections-date-to"
              value={dateFilter.toDate}
              min={dateFilter.fromDate || undefined}
              onChange={(e) =>
                onDateFilterChange({
                  preset: 'custom',
                  fromDate: dateFilter.fromDate,
                  toDate: e.target.value,
                })
              }
              className="h-7 rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Inline Sort Selector */}
      <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <ArrowUpDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">{isEn ? 'Sort order' : '排序方式'}</span>
        <select
          data-testid="collections-sort-select"
          value={sortValue}
          onChange={(e) => onSortChange(e.target.value as TSort)}
          className="h-7 rounded-lg border border-border bg-surface-subtle/45 px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle focus:border-primary focus:outline-none cursor-pointer"
        >
          {sortOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {isEn ? opt.labelEn : opt.labelZh}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const collapsedActionsNode = (
    <>
      <span
        data-testid="collections-filter-summary"
        className="font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
      >
        {isEn
          ? `Showing ${matchedCount} / ${activeIds.length}`
          : `显示 ${matchedCount} / ${activeIds.length}`}
      </span>

      <UnifiedFilterTrigger
        variant="inline-expand"
        open={filterBarOpen}
        onToggle={() => setFilterBarOpen((v) => !v)}
        activeCount={hiddenActiveCount}
        enabled={filterEnabled}
        onToggleEnabled={toggleFilterEnabled}
        showPauseToggle={countHiddenCollectionFacets(scopedFilter) > 0}
        collapsedLabel={isEn ? 'Filters' : '多维筛选'}
        expandedLabel={isEn ? 'Collapse' : '收起筛选'}
        shortcutHint="\\"
        ariaControls={panelControlId}
        size="xs"
        filterGroupId="collections-filter"
        triggerRef={triggerRef}
        data-testid="collections-filter-toggle"
        pauseTestId="collections-filter-enable-toggle"
      />

      {totalActiveCount > 0 && (
        <button
          type="button"
          data-testid="collections-filter-reset"
          onClick={handleResetAll}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-sem-core transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{isEn ? 'Reset' : '清空'}</span>
        </button>
      )}
    </>
  );

  const activeChipsBarNode =
    activeChips.length > 0 ? (
      <div
        data-testid="collections-active-chips"
        className="flex flex-wrap items-center gap-1.5"
      >
        {!filterEnabled && (
          <span className="inline-flex items-center gap-1 rounded-md border border-sem-warn/40 bg-sem-warn-soft/50 px-1.5 py-0.5 text-[10.5px] font-medium text-sem-warn">
            {isEn ? 'Multi-facet filter paused' : '多维筛选已暂停'}
          </span>
        )}
        {activeChips.map((chip) => (
          <span
            key={chip.id}
            className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/35 px-2 py-0.5 text-[11px] font-medium text-primary"
          >
            <span>{chip.label}</span>
            <button
              type="button"
              onClick={chip.onRemove}
              aria-label={isEn ? `Remove ${chip.label}` : `移除 ${chip.label}`}
              className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/15 cursor-pointer"
            >
              <X className="h-2.5 w-2.5" strokeWidth={2} />
            </button>
          </span>
        ))}
      </div>
    ) : undefined;

  return (
    <InlineCollapsibleFilterBar
      open={filterBarOpen}
      onOpenChange={setFilterBarOpen}
      ariaLabel={isEn ? 'Collection filters' : '收藏夹多维筛选栏'}
      collapsedBar={collapsedBarNode}
      collapsedActions={collapsedActionsNode}
      activeChipsBar={activeChipsBarNode}
      hiddenActiveCount={hiddenActiveCount}
      totalActiveCount={totalActiveCount}
      onReset={handleResetAll}
      resetLabel={isEn ? 'Reset all' : '清空全部'}
      filterGroupId="collections-filter"
      triggerRef={triggerRef}
      data-testid="collections-inline-filter-panel"
      panelTestId="collections-inline-filter-body"
      footerSummary={
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {isEn
              ? `Matched ${matchedCount} of ${activeIds.length} in current group`
              : `当前分组命中 ${matchedCount} / ${activeIds.length} 个知识点`}
          </span>
          {onLaunchAiReview && matchedCount > 0 && (
            <button
              type="button"
              data-testid="collections-filter-ai-review"
              onClick={onLaunchAiReview}
              className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary-soft/45 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft/75 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'AI Focused Review' : 'AI 集中复盘本批'}</span>
            </button>
          )}
        </div>
      }
    >
      {/* Top Toolbar: Pause/Enable Toggle + Built-in/Custom Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleFilterEnabled}
            aria-pressed={filterEnabled}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer',
              filterEnabled
                ? 'border-primary/40 bg-primary-soft/45 text-primary'
                : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
            )}
          >
            <Power className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>
              {filterEnabled
                ? isEn
                  ? 'Filtering active'
                  : '多维筛选已开启'
                : isEn
                  ? 'Filtering paused'
                  : '多维筛选已暂停'}
            </span>
          </button>

          {filterPresets.length > 0 && (
            <select
              aria-label={isEn ? 'Apply filter preset' : '套用筛选预设'}
              data-testid="collections-filter-preset-select"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  setFilterEnabled(true);
                  applyFilterPreset(e.target.value);
                }
              }}
              className="h-6 rounded-md border border-border bg-surface-subtle/50 px-2 text-[11px] text-foreground hover:bg-surface-subtle focus:border-primary focus:outline-none cursor-pointer"
            >
              <option value="">{isEn ? 'Apply preset...' : '套用筛选预设…'}</option>
              {filterPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Compact 2-Column Facets Grid */}
      <div className="grid grid-cols-1 gap-x-6 gap-y-1 @[840px]:grid-cols-2">
        {/* 5-Color Flags (Single Palette entry on this view) */}
        <FilterSection
          title={isEn ? 'Flag Colors' : '五色旗标'}
          action={
            <button
              type="button"
              data-testid="collections-flag-legend-btn"
              onClick={() => openColorLegendEditor('flag')}
              title={t('selection.colorLegendBtn')}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
            >
              <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{t('selection.colorLegendBtn')}</span>
            </button>
          }
        >
          {STUDY_COLORS.map((color) => {
            const meta = FLAG_META[color];
            const checked =
              scopedFilter.flagMode === 'colors' && scopedFilter.flagColors.includes(color);
            const label = formatStudyColorTooltip('flag', color, colorLegends, locale);
            return (
              <FilterCheckbox
                key={color}
                data-testid={`collections-flag-filter-${color}`}
                checked={checked}
                onChange={(next) => toggleFlagColor(color, next)}
                label={label}
                icon={<Flag className={cn('h-3 w-3 shrink-0', meta.textClass)} strokeWidth={1.75} />}
                count={facetCounts.flagColors[color]}
                size="sm"
              />
            );
          })}
        </FilterSection>

        {/* Mastery Levels */}
        <FilterSection
          title={isEn ? 'Mastery Level' : '掌握程度'}
          action={
            <div className="inline-flex items-center gap-1">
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
                {isEn ? 'Weak 1-3' : '薄弱 1-3'}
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
                {isEn ? 'Proficient 4-5' : '熟练 4-5'}
              </button>
            </div>
          }
        >
          {MASTERY_LEVELS.map((lv) => (
            <FilterCheckbox
              key={lv.level}
              checked={selectedLevels.includes(lv.level)}
              onChange={(next) => toggleMasteryLevel(lv.level, next)}
              label={isEn ? `L${lv.level}` : `${lv.level}分`}
              count={facetCounts.masteryLevels[lv.level]}
              size="sm"
            />
          ))}
          <FilterCheckbox
            checked={includeUnassessed}
            onChange={toggleIncludeUnassessed}
            label={isEn ? 'Unassessed' : '未评估'}
            count={facetCounts.unassessed}
            size="sm"
          />
        </FilterSection>

        {/* Quantified Importance S-D */}
        <FilterSection
          title={isEn ? 'Importance Tier' : '量化重要度'}
          action={
            <div className="inline-flex items-center gap-1">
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
                {isEn ? 'Hide Low (S/A/B)' : '隐藏低重要度'}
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
                {isEn ? 'Core (S/A)' : '仅看核心重点'}
              </button>
            </div>
          }
        >
          {IMPORTANCE_TIERS.map((tier) => {
            const meta = IMPORTANCE_TIER_META[tier];
            return (
              <FilterCheckbox
                key={tier}
                checked={selectedImportanceTiers.includes(tier)}
                onChange={() => toggleImportanceTier(tier)}
                label={`${tier} · ${isEn ? meta.shortEn : meta.shortZh}`}
                count={facetCounts.importanceTiers[tier]}
                size="sm"
              />
            );
          })}
        </FilterSection>

        {/* Study Signals */}
        <FilterSection title={isEn ? 'Study Signals' : '学习信号'}>
          {SIGNAL_OPTIONS.map((opt) => (
            <FilterCheckbox
              key={opt.key}
              checked={scopedFilter.signals.includes(opt.key)}
              onChange={(next) => toggleSignal(opt.key, next)}
              label={isEn ? opt.en : opt.zh}
              count={facetCounts.signals[opt.key]}
              size="sm"
            />
          ))}
        </FilterSection>
      </div>
    </InlineCollapsibleFilterBar>
  );
}

export const CollectionsInlineFilterPanel = React.memo(
  CollectionsInlineFilterPanelInner,
) as typeof CollectionsInlineFilterPanelInner;
