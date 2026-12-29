import { useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Filter,
  Flag,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { CompiledQuestion, MasteryLevel, Priority } from '@schema/index';
import {
  computeFacetCounts,
  evaluateConceptFilter,
  type ConceptFilterState,
  type RatingComparator,
  type StudySignalFilter,
} from '@/lib/concept-filter';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { MASTERY_LEVELS } from '@/lib/mastery';
import { useConceptFilter, useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { FilterCheckbox, LinearSwitch } from '@/components/ui/filter-checkbox';
import { cn } from '@/lib/utils';

export interface ConceptFilterBarProps {
  scope: 'module' | 'course' | 'collection';
  conceptIds: string[];
  onLaunchFsrs?: (matchedConceptIds: string[]) => void;
  onLaunchExam?: (matchedConceptIds: string[], matchedQuestions: CompiledQuestion[]) => void;
  onLaunchAiReview?: (matchedConceptIds: string[]) => void;
  className?: string;
}

const PRIORITY_OPTIONS: Array<{ key: Priority; label: string; dotClass: string }> = [
  { key: 'core', label: '核心', dotClass: 'bg-sem-core' },
  { key: 'important', label: '重要', dotClass: 'bg-sem-warn' },
  { key: 'background', label: '背景', dotClass: 'bg-sem-neutral' },
];

const SIGNAL_OPTIONS: Array<{ key: StudySignalFilter; label: string }> = [
  { key: 'has_note', label: '有批注' },
  { key: 'has_wrong', label: '有错题' },
  { key: 'fsrs_due', label: '待复习 FSRS' },
];

const COMPARATOR_SYMBOL: Record<RatingComparator, string> = {
  gte: '≥',
  lte: '≤',
  eq: '=',
};

const ALL_MASTERY_NUMS: readonly MasteryLevel[] = [1, 2, 3, 4, 5];
const WEAK_LEVELS: readonly MasteryLevel[] = [1, 2, 3];
const PROFICIENT_LEVELS: readonly MasteryLevel[] = [4, 5];

function comparatorToLevels(
  comparator: RatingComparator,
  level: MasteryLevel,
): MasteryLevel[] {
  if (comparator === 'gte') return ALL_MASTERY_NUMS.filter((n) => n >= level);
  if (comparator === 'lte') return ALL_MASTERY_NUMS.filter((n) => n <= level);
  return [level];
}

function sameLevels(a: readonly MasteryLevel[], b: readonly MasteryLevel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function ConceptFilterBar({
  scope,
  conceptIds,
  onLaunchFsrs,
  onLaunchExam,
  onLaunchAiReview,
  className,
}: ConceptFilterBarProps) {
  const { activeCourse, collections, fsrsCards, navigate, openAiTutor } = useStudy();
  const {
    conceptFilter,
    setConceptFilter,
    resetConceptFilter,
    filterEnabled,
    setFilterEnabled,
    filterBarOpen,
    setFilterBarOpen,
    filterPresets,
    saveFilterPreset,
    deleteFilterPreset,
    applyFilterPreset,
    courseFilterEnv,
  } = useConceptFilter();

  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [presetDraftName, setPresetDraftName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  // In collection scope, the collection facet is hidden and excluded from evaluation so
  // switching from a module view with a collection filter never produces ghost zero matches.
  const effectiveFilter = useMemo<ConceptFilterState>(() => {
    if (scope === 'collection' && conceptFilter.collectionIds.length > 0) {
      return { ...conceptFilter, collectionIds: [] };
    }
    return conceptFilter;
  }, [conceptFilter, scope]);

  const effectiveActiveCount = useMemo(() => {
    let count = 0;
    if (
      effectiveFilter.flagMode === 'any_flagged' ||
      effectiveFilter.flagMode === 'unflagged' ||
      (effectiveFilter.flagMode === 'colors' && effectiveFilter.flagColors.length > 0)
    ) {
      count++;
    }
    if (
      effectiveFilter.mastery.mode === 'comparator' ||
      effectiveFilter.mastery.mode === 'unassessed_only' ||
      (effectiveFilter.mastery.mode === 'levels' &&
        ((effectiveFilter.mastery.selectedLevels?.length ?? 0) > 0 ||
          effectiveFilter.mastery.includeUnassessed))
    ) {
      count++;
    }
    if (effectiveFilter.priorities.length > 0) count++;
    if (scope !== 'collection' && effectiveFilter.collectionIds.length > 0) count++;
    if (effectiveFilter.signals.length > 0) count++;
    if (effectiveFilter.query.trim().length > 0) count++;
    return count;
  }, [effectiveFilter, scope]);

  const hasConfiguredScopedFilters = effectiveActiveCount > 0;

  const facetCounts = useMemo(
    () => computeFacetCounts(conceptIds, effectiveFilter, courseFilterEnv),
    [conceptIds, effectiveFilter, courseFilterEnv],
  );

  const matchedIds = useMemo(
    () =>
      conceptIds.filter((cid) =>
        evaluateConceptFilter(cid, effectiveFilter, courseFilterEnv),
      ),
    [conceptIds, effectiveFilter, courseFilterEnv],
  );

  const matchedIdSet = useMemo(() => new Set(matchedIds), [matchedIds]);

  const matchedFsrsCount = useMemo(
    () =>
      fsrsCards.filter((card) =>
        Boolean(card.conceptId && matchedIdSet.has(card.conceptId)),
      ).length,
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

  const handleLaunchFsrs = () => {
    if (matchedIds.length === 0 || matchedFsrsCount === 0) return;
    if (onLaunchFsrs) {
      onLaunchFsrs(matchedIds);
      return;
    }
    navigate({
      view: 'flashcards',
      conceptIds: matchedIds,
      scopeLabel: `筛选命中 (${matchedIds.length} 考点)`,
    });
  };

  const handleLaunchExam = () => {
    if (matchedExamQuestions.length === 0 || activeCourse.exams.length === 0) return;
    if (onLaunchExam) {
      onLaunchExam(matchedIds, matchedExamQuestions);
      return;
    }
    navigate({
      view: 'exam',
      examId: activeCourse.exams[0].id,
      customTitle: `筛选专项组卷 (${matchedExamQuestions.length} 题)`,
      customQuestions: matchedExamQuestions,
    });
  };

  const handleLaunchAiReview = () => {
    if (matchedIds.length === 0) return;
    if (onLaunchAiReview) {
      onLaunchAiReview(matchedIds);
      return;
    }
    openAiTutor({
      conceptIds: matchedIds,
      promptModeId: 'exam_trap',
      sourceLabel: `筛选集中复盘 (${matchedIds.length} 考点)`,
      promptPreset: `请围绕当前筛选出的 ${matchedIds.length} 个知识点进行集中复盘，梳理核心对比、易错边界条件与快速自检要点。`,
      autoSubmit: true,
    });
  };

  // Helper ensuring any filter edit while paused immediately re-enables filtering
  const updateFilterAndEnable = (
    updater: (prev: ConceptFilterState) => ConceptFilterState,
  ) => {
    if (!filterEnabled) {
      setFilterEnabled(true);
    }
    setConceptFilter(updater);
  };

  // Facet mutators
  const toggleFlagModeSpecial = (mode: 'any_flagged' | 'unflagged') => {
    updateFilterAndEnable((prev) => ({
      ...prev,
      flagMode: prev.flagMode === mode ? 'any' : mode,
      flagColors: [],
    }));
  };

  const toggleFlagColor = (color: FlagColor) => {
    updateFilterAndEnable((prev) => {
      const currentColors = prev.flagMode === 'colors' ? prev.flagColors : [];
      const exists = currentColors.includes(color);
      const nextColors = exists
        ? currentColors.filter((c) => c !== color)
        : [...currentColors, color];
      return {
        ...prev,
        flagMode: nextColors.length > 0 ? 'colors' : 'any',
        flagColors: nextColors,
      };
    });
  };

  const currentSelectedLevels = useMemo<MasteryLevel[]>(() => {
    if (effectiveFilter.mastery.mode === 'levels') {
      return effectiveFilter.mastery.selectedLevels ?? [];
    }
    if (effectiveFilter.mastery.mode === 'comparator') {
      return comparatorToLevels(
        effectiveFilter.mastery.comparator,
        effectiveFilter.mastery.level,
      );
    }
    return [];
  }, [effectiveFilter.mastery]);

  const isUnassessedChecked =
    effectiveFilter.mastery.mode === 'unassessed_only' ||
    ((effectiveFilter.mastery.mode === 'levels' ||
      effectiveFilter.mastery.mode === 'comparator') &&
      effectiveFilter.mastery.includeUnassessed);

  const toggleMasteryLevel = (level: MasteryLevel) => {
    updateFilterAndEnable((prev) => {
      const baseLevels: MasteryLevel[] =
        prev.mastery.mode === 'levels'
          ? [...(prev.mastery.selectedLevels ?? [])]
          : prev.mastery.mode === 'comparator'
            ? comparatorToLevels(prev.mastery.comparator, prev.mastery.level)
            : [];

      const exists = baseLevels.includes(level);
      const nextLevels = (
        exists ? baseLevels.filter((n) => n !== level) : [...baseLevels, level]
      ).sort((a, b) => a - b);

      const keepUnassessed =
        prev.mastery.mode === 'unassessed_only'
          ? true
          : prev.mastery.mode === 'levels' || prev.mastery.mode === 'comparator'
            ? prev.mastery.includeUnassessed
            : false;

      if (nextLevels.length === 0 && !keepUnassessed) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      if (nextLevels.length === 0 && keepUnassessed) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'unassessed_only',
            selectedLevels: [],
            includeUnassessed: true,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'levels',
          selectedLevels: nextLevels,
          includeUnassessed: keepUnassessed,
        },
      };
    });
  };

  const applyQuickMasteryLevels = (targetLevels: readonly MasteryLevel[]) => {
    updateFilterAndEnable((prev) => {
      const activeExact =
        prev.mastery.mode === 'levels' &&
        !prev.mastery.includeUnassessed &&
        sameLevels(prev.mastery.selectedLevels ?? [], targetLevels);
      if (activeExact) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'levels',
          selectedLevels: [...targetLevels],
          includeUnassessed: false,
        },
      };
    });
  };

  const toggleUnassessed = () => {
    updateFilterAndEnable((prev) => {
      if (prev.mastery.mode === 'unassessed_only') {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      if (prev.mastery.mode === 'levels') {
        const nextInc = !prev.mastery.includeUnassessed;
        const levels = prev.mastery.selectedLevels ?? [];
        if (levels.length === 0 && !nextInc) {
          return {
            ...prev,
            mastery: {
              ...prev.mastery,
              mode: 'any',
              selectedLevels: [],
              includeUnassessed: false,
            },
          };
        }
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: levels.length === 0 ? 'unassessed_only' : 'levels',
            includeUnassessed: nextInc,
          },
        };
      }
      if (prev.mastery.mode === 'comparator') {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            includeUnassessed: !prev.mastery.includeUnassessed,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'unassessed_only',
          selectedLevels: [],
          includeUnassessed: true,
        },
      };
    });
  };

  const togglePriority = (priority: Priority) => {
    updateFilterAndEnable((prev) => ({
      ...prev,
      priorities: prev.priorities.includes(priority)
        ? prev.priorities.filter((p) => p !== priority)
        : [...prev.priorities, priority],
    }));
  };

  const toggleCollection = (colId: string) => {
    updateFilterAndEnable((prev) => ({
      ...prev,
      collectionIds: prev.collectionIds.includes(colId)
        ? prev.collectionIds.filter((id) => id !== colId)
        : [...prev.collectionIds, colId],
    }));
  };

  const toggleSignal = (sig: StudySignalFilter) => {
    updateFilterAndEnable((prev) => ({
      ...prev,
      signals: prev.signals.includes(sig)
        ? prev.signals.filter((s) => s !== sig)
        : [...prev.signals, sig],
    }));
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetDraftName.trim();
    if (!trimmed || savingPreset) return;
    setSavingPreset(true);
    try {
      await saveFilterPreset(trimmed, effectiveFilter);
      setPresetDraftName('');
    } finally {
      setSavingPreset(false);
    }
  };

  // Build removable active predicate chips for collapsed reading state
  const activeChips = useMemo(() => {
    const chips: Array<{
      id: string;
      label: string;
      toneClass?: string;
      onRemove: () => void;
    }> = [];

    if (effectiveFilter.flagMode === 'any_flagged') {
      chips.push({
        id: 'flag-any',
        label: '全部已标旗',
        toneClass: 'border-sem-warn/35 bg-sem-warn-soft/55 text-sem-warn',
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (effectiveFilter.flagMode === 'unflagged') {
      chips.push({
        id: 'flag-none',
        label: '未标旗',
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (
      effectiveFilter.flagMode === 'colors' &&
      effectiveFilter.flagColors.length > 0
    ) {
      const label =
        effectiveFilter.flagColors.length === 1
          ? FLAG_META[effectiveFilter.flagColors[0]].label
          : `${effectiveFilter.flagColors.map((c) => FLAG_META[c].shortLabel).join('/')}旗`;
      const toneClass =
        effectiveFilter.flagColors.length === 1
          ? FLAG_META[effectiveFilter.flagColors[0]].badgeClass
          : undefined;
      chips.push({
        id: 'flag-colors',
        label,
        toneClass,
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    }

    if (effectiveFilter.mastery.mode === 'unassessed_only') {
      chips.push({
        id: 'mastery-unassessed',
        label: '未评估',
        onRemove: () =>
          setConceptFilter((p) => ({
            ...p,
            mastery: {
              ...p.mastery,
              mode: 'any',
              selectedLevels: [],
              includeUnassessed: false,
            },
          })),
      });
    } else if (effectiveFilter.mastery.mode === 'levels') {
      const levels = effectiveFilter.mastery.selectedLevels ?? [];
      if (levels.length > 0 || effectiveFilter.mastery.includeUnassessed) {
        const levelPart = levels.length > 0 ? `${levels.join('/')}分` : '';
        const unassessedPart = effectiveFilter.mastery.includeUnassessed
          ? levelPart
            ? '+未评'
            : '未评估'
          : '';
        chips.push({
          id: 'mastery-levels',
          label: `熟练度 ${levelPart}${unassessedPart}`,
          onRemove: () =>
            setConceptFilter((p) => ({
              ...p,
              mastery: {
                ...p.mastery,
                mode: 'any',
                selectedLevels: [],
                includeUnassessed: false,
              },
            })),
        });
      }
    } else if (effectiveFilter.mastery.mode === 'comparator') {
      const sym = COMPARATOR_SYMBOL[effectiveFilter.mastery.comparator];
      const suffix = effectiveFilter.mastery.includeUnassessed ? '+未评' : '';
      chips.push({
        id: 'mastery-comp',
        label: `熟练度 ${sym}${effectiveFilter.mastery.level}分${suffix}`,
        onRemove: () =>
          setConceptFilter((p) => ({
            ...p,
            mastery: {
              ...p.mastery,
              mode: 'any',
              selectedLevels: [],
              includeUnassessed: false,
            },
          })),
      });
    }

    if (effectiveFilter.priorities.length > 0) {
      const labels = PRIORITY_OPTIONS.filter((o) =>
        effectiveFilter.priorities.includes(o.key),
      ).map((o) => o.label);
      chips.push({
        id: 'priorities',
        label: labels.join('/'),
        onRemove: () => setConceptFilter((p) => ({ ...p, priorities: [] })),
      });
    }

    if (scope !== 'collection' && effectiveFilter.collectionIds.length > 0) {
      const names = effectiveFilter.collectionIds
        .map((id) => collections.find((c) => c.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      const modePrefix =
        effectiveFilter.collectionIds.length > 1
          ? effectiveFilter.collectionMatchMode === 'all'
            ? '同时在 '
            : '任一 '
          : '';
      chips.push({
        id: 'collections',
        label: `${modePrefix}${names.slice(0, 2).join('/')}${names.length > 2 ? ` 等${names.length}个` : ''}`,
        onRemove: () => setConceptFilter((p) => ({ ...p, collectionIds: [] })),
      });
    }

    for (const sig of effectiveFilter.signals) {
      const opt = SIGNAL_OPTIONS.find((s) => s.key === sig);
      if (!opt) continue;
      chips.push({
        id: `sig-${sig}`,
        label: opt.label,
        onRemove: () =>
          setConceptFilter((p) => ({
            ...p,
            signals: p.signals.filter((s) => s !== sig),
          })),
      });
    }

    if (effectiveFilter.query.trim()) {
      chips.push({
        id: 'query',
        label: `“${effectiveFilter.query.trim()}”`,
        onRemove: () => setConceptFilter((p) => ({ ...p, query: '' })),
      });
    }

    return chips;
  }, [collections, effectiveFilter, scope, setConceptFilter]);

  const isWeakQuickActive =
    effectiveFilter.mastery.mode === 'levels' &&
    !effectiveFilter.mastery.includeUnassessed &&
    sameLevels(effectiveFilter.mastery.selectedLevels ?? [], WEAK_LEVELS);
  const isProficientQuickActive =
    effectiveFilter.mastery.mode === 'levels' &&
    !effectiveFilter.mastery.includeUnassessed &&
    sameLevels(effectiveFilter.mastery.selectedLevels ?? [], PROFICIENT_LEVELS);

  // Reading State (collapsed)
  if (!filterBarOpen) {
    if (!hasConfiguredScopedFilters) {
      return null;
    }

    return (
      <div
        data-testid="concept-filter-active-strip"
        className={cn(
          'no-print mt-3 flex min-h-9 flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs shadow-xs transition-colors',
          filterEnabled
            ? 'border-border-strong/75 bg-surface'
            : 'border-border bg-surface-subtle/60',
          className,
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 shrink-0">
            <LinearSwitch
              checked={filterEnabled}
              onCheckedChange={setFilterEnabled}
              size="xs"
              data-testid="filter-enable-switch"
              aria-label={filterEnabled ? '暂停筛选' : '启用筛选'}
              title={
                filterEnabled
                  ? '点击暂停筛选（保留已选规则）'
                  : '点击重新启用已配置的筛选规则'
              }
            />
            <span
              className={cn(
                'text-[11px] font-medium whitespace-nowrap',
                filterEnabled ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {filterEnabled ? '启用筛选' : '筛选已暂停'}
            </span>
          </div>

          <span aria-hidden="true" className="h-3.5 w-px bg-border" />

          <div
            className={cn(
              'flex flex-wrap items-center gap-1.5 transition-opacity',
              !filterEnabled && 'opacity-60',
            )}
          >
            {activeChips.map((chip) => (
              <span
                key={chip.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                  chip.toneClass ?? 'border-border bg-surface-subtle text-foreground',
                )}
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`移除筛选条件 ${chip.label}`}
                  className="inline-flex h-3.5 w-3.5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                </button>
              </span>
            ))}
          </div>

          <span
            data-testid="concept-filter-hit-count"
            className="font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            {filterEnabled ? (
              <>
                命中 <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}
              </>
            ) : (
              <>
                已暂停（命中 <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}）
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-fsrs"
            disabled={matchedIds.length === 0 || matchedFsrsCount === 0}
            title={
              matchedFsrsCount === 0
                ? '当前命中知识点暂无可抽背的 FSRS 卡片'
                : `使用命中知识点启动 FSRS 抽背（${matchedFsrsCount} 张卡）`
            }
            onClick={handleLaunchFsrs}
            className="h-6 px-2 text-[11px]"
          >
            <Sparkles className="h-3 w-3" strokeWidth={1.75} />
            FSRS 抽背
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-exam"
            disabled={matchedExamQuestions.length === 0 || activeCourse.exams.length === 0}
            title={
              matchedExamQuestions.length === 0
                ? '当前命中知识点暂无关联练习题'
                : `按命中知识点组卷刷题（${matchedExamQuestions.length} 题）`
            }
            onClick={handleLaunchExam}
            className="h-6 px-2 text-[11px]"
          >
            <FileCheck2 className="h-3 w-3" strokeWidth={1.75} />
            专项组卷
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-ai"
            disabled={matchedIds.length === 0}
            title={
              matchedIds.length === 0
                ? '暂无命中知识点可供复盘'
                : `向 AI 助教发起 ${matchedIds.length} 个知识点的集中复盘`
            }
            onClick={handleLaunchAiReview}
            className="h-6 px-2 text-[11px]"
          >
            <Wand2 className="h-3 w-3" strokeWidth={1.75} />
            AI 集中复盘
          </Button>
          <span aria-hidden="true" className="h-3.5 w-px bg-border" />
          <Button
            size="xs"
            variant="outline"
            data-testid="concept-filter-expand-btn"
            onClick={() => setFilterBarOpen(true)}
            className="h-6 px-2 text-[11px]"
          >
            <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
            展开设置
          </Button>
          <Button
            size="xs"
            variant="ghost"
            data-testid="concept-filter-clear-btn"
            onClick={resetConceptFilter}
            className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
          >
            清空
          </Button>
        </div>
      </div>
    );
  }

  // Editing State (expanded)
  const showHiddenUnassessedNotice =
    (effectiveFilter.mastery.mode === 'comparator' ||
      (effectiveFilter.mastery.mode === 'levels' &&
        (effectiveFilter.mastery.selectedLevels?.length ?? 0) > 0)) &&
    !effectiveFilter.mastery.includeUnassessed &&
    facetCounts.hiddenUnassessedCount > 0;

  return (
    <section
      data-testid="concept-filter-bar"
      aria-label="多维组合筛选栏"
      className={cn(
        'no-print mt-4 rounded-xl border border-border-strong/75 bg-surface p-3.5 shadow-sm space-y-3',
        className,
      )}
    >
      {/* Top Header: Title + Enable/Pause Switch + Hit Counter + Presets + Keyword + Handoffs + Collapse */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Filter className="h-3.5 w-3.5 text-foreground/80" strokeWidth={1.75} />
            组合筛选
          </span>

          <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle/70 px-2 py-0.5">
            <LinearSwitch
              checked={filterEnabled}
              onCheckedChange={setFilterEnabled}
              size="xs"
              data-testid="filter-enable-switch"
              aria-label={filterEnabled ? '暂停筛选' : '启用筛选'}
              title={
                filterEnabled
                  ? '点击暂停筛选（保留下方已勾选条件）'
                  : '点击启用下方已勾选的筛选条件'
              }
            />
            <span
              className={cn(
                'text-[11px] font-medium whitespace-nowrap',
                filterEnabled ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {filterEnabled ? '启用筛选' : '已暂停'}
            </span>
          </div>

          <span
            data-testid="concept-filter-hit-count"
            className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            {filterEnabled ? (
              <>
                命中 <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}
              </>
            ) : (
              <>
                已暂停（命中 <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}）
              </>
            )}
          </span>

          {/* Presets Dropdown Toggle */}
          <div className="relative">
            <Button
              size="xs"
              variant="outline"
              data-testid="filter-presets-toggle"
              aria-expanded={presetMenuOpen}
              onClick={() => setPresetMenuOpen((v) => !v)}
              className={cn(
                'h-6 px-2 text-[11px]',
                presetMenuOpen && 'border-foreground/40 bg-surface-subtle font-medium',
              )}
            >
              预设方案 ({filterPresets.length})
              <ChevronDown
                className={cn(
                  'h-3 w-3 transition-transform',
                  presetMenuOpen && 'rotate-180',
                )}
                strokeWidth={1.75}
              />
            </Button>

            {presetMenuOpen && (
              <div
                data-testid="filter-presets-panel"
                className="mt-1.5 w-72 rounded-xl border border-border-strong bg-surface p-2.5 shadow-lg sm:absolute sm:left-0 sm:top-full sm:z-30"
              >
                <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-medium text-muted-foreground">
                  <span>内置与自定义预设</span>
                  <button
                    type="button"
                    onClick={() => setPresetMenuOpen(false)}
                    className="hover:text-foreground cursor-pointer"
                    aria-label="关闭预设面板"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="max-h-48 space-y-1 overflow-y-auto sk-scroll-pane">
                  {filterPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs hover:bg-surface-subtle"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          applyFilterPreset(preset.id);
                          setPresetMenuOpen(false);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-foreground hover:text-primary cursor-pointer"
                      >
                        <span className="truncate font-medium">{preset.name}</span>
                        {preset.isBuiltIn && (
                          <span className="shrink-0 rounded bg-surface-subtle px-1 text-[9.5px] text-muted-foreground">
                            内置
                          </span>
                        )}
                      </button>
                      {!preset.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => void deleteFilterPreset(preset.id)}
                          aria-label={`删除预设 ${preset.name}`}
                          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-sem-core-soft hover:text-sem-core cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => void handleSavePreset(e)}
                  className="mt-2 flex items-center gap-1.5 border-t border-border/80 pt-2"
                >
                  <input
                    type="text"
                    value={presetDraftName}
                    onChange={(e) => setPresetDraftName(e.target.value)}
                    placeholder="保存当前筛选为预设..."
                    maxLength={32}
                    className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <Button
                    type="submit"
                    size="xs"
                    variant="outline"
                    disabled={
                      !presetDraftName.trim() || !hasConfiguredScopedFilters || savingPreset
                    }
                    title={
                      !hasConfiguredScopedFilters
                        ? '请先勾选至少一个筛选条件后再保存预设'
                        : '保存为自定义预设'
                    }
                    className="h-7 shrink-0 px-2"
                  >
                    <Save className="h-3 w-3" strokeWidth={1.75} />
                    保存
                  </Button>
                </form>
              </div>
            )}
          </div>

          {/* Inline Page Keyword Filter */}
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2 h-3 w-3 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              type="text"
              data-testid="filter-keyword-input"
              value={effectiveFilter.query}
              onChange={(e) =>
                updateFilterAndEnable((prev) => ({ ...prev, query: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.blur();
                }
              }}
              placeholder="本页关键词（中/英/批注）..."
              className="h-6 w-44 sm:w-48 rounded-md border border-border bg-background pl-6 pr-6 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {effectiveFilter.query && (
              <button
                type="button"
                aria-label="清空本页关键词"
                onClick={() => setConceptFilter((prev) => ({ ...prev, query: '' }))}
                className="absolute right-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Right: Study Handoffs + Reset + Collapse */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-fsrs"
            disabled={matchedIds.length === 0 || matchedFsrsCount === 0}
            title={
              matchedFsrsCount === 0
                ? '当前命中知识点暂无可抽背的 FSRS 卡片'
                : `使用命中知识点启动 FSRS 抽背（${matchedFsrsCount} 张卡）`
            }
            onClick={handleLaunchFsrs}
            className="h-6 px-2 text-[11px]"
          >
            <Sparkles className="h-3 w-3" strokeWidth={1.75} />
            FSRS 抽背 ({matchedFsrsCount})
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-exam"
            disabled={matchedExamQuestions.length === 0 || activeCourse.exams.length === 0}
            title={
              matchedExamQuestions.length === 0
                ? '当前命中知识点暂无关联练习题'
                : `按命中知识点组卷刷题（${matchedExamQuestions.length} 题）`
            }
            onClick={handleLaunchExam}
            className="h-6 px-2 text-[11px]"
          >
            <FileCheck2 className="h-3 w-3" strokeWidth={1.75} />
            专项组卷 ({matchedExamQuestions.length})
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-ai"
            disabled={matchedIds.length === 0}
            title={
              matchedIds.length === 0
                ? '暂无命中知识点可供复盘'
                : `向 AI 助教发起 ${matchedIds.length} 个知识点的集中复盘`
            }
            onClick={handleLaunchAiReview}
            className="h-6 px-2 text-[11px]"
          >
            <Wand2 className="h-3 w-3" strokeWidth={1.75} />
            AI 集中复盘
          </Button>

          {hasConfiguredScopedFilters && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="concept-filter-clear-btn"
              onClick={resetConceptFilter}
              className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              清空
            </Button>
          )}

          <Button
            size="xs"
            variant="ghost"
            data-testid="concept-filter-collapse-btn"
            onClick={() => setFilterBarOpen(false)}
            title="收起筛选面板（快捷键 \）"
            className="h-6 px-2 text-[11px]"
          >
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            收起
          </Button>
        </div>
      </div>

      {/* Orthogonal Facet Fieldset Groups */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        {/* Group 1: Flag Colors */}
        <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
          <legend className="sr-only">旗帜色标</legend>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">旗帜色标</span>
            {effectiveFilter.flagMode !== 'any' && (
              <button
                type="button"
                onClick={() =>
                  setConceptFilter((prev) => ({
                    ...prev,
                    flagMode: 'any',
                    flagColors: [],
                  }))
                }
                className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                重置
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <FilterCheckbox
              size="xs"
              data-testid="filter-flag-any"
              checked={effectiveFilter.flagMode === 'any_flagged'}
              onChange={() => toggleFlagModeSpecial('any_flagged')}
              icon={
                <Flag
                  className="h-3 w-3 shrink-0 text-sem-warn"
                  strokeWidth={1.75}
                />
              }
              label="全部已标旗"
              count={facetCounts.anyFlagged}
            />
            <FilterCheckbox
              size="xs"
              data-testid="filter-flag-unflagged"
              checked={effectiveFilter.flagMode === 'unflagged'}
              onChange={() => toggleFlagModeSpecial('unflagged')}
              label="未标旗"
              count={facetCounts.unflagged}
            />
            <span
              aria-hidden="true"
              className="mx-0.5 hidden sm:inline-block h-3.5 w-px bg-border"
            />
            {FLAG_COLORS.map((color) => {
              const meta = FLAG_META[color];
              const checked =
                effectiveFilter.flagMode === 'colors' &&
                effectiveFilter.flagColors.includes(color);
              return (
                <FilterCheckbox
                  key={color}
                  size="xs"
                  data-testid={`filter-flag-color-${color}`}
                  checked={checked}
                  onChange={() => toggleFlagColor(color)}
                  icon={
                    <Flag
                      className={cn('h-3 w-3 shrink-0', meta.textClass)}
                      strokeWidth={1.75}
                    />
                  }
                  label={meta.label}
                  count={facetCounts.flagColors[color]}
                />
              );
            })}
          </div>
        </fieldset>

        {/* Group 2: Mastery Levels */}
        <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
          <legend className="sr-only">熟练度</legend>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground">熟练度</span>
              {effectiveFilter.mastery.mode === 'comparator' && (
                <span className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground">
                  预设：{COMPARATOR_SYMBOL[effectiveFilter.mastery.comparator]}
                  {effectiveFilter.mastery.level}分
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => applyQuickMasteryLevels(WEAK_LEVELS)}
                className={cn(
                  'cursor-pointer transition-colors hover:text-foreground',
                  isWeakQuickActive
                    ? 'font-semibold text-foreground underline underline-offset-2'
                    : 'text-muted-foreground',
                )}
              >
                薄弱 1–3
              </button>
              <span aria-hidden="true" className="text-border-strong">
                ·
              </span>
              <button
                type="button"
                onClick={() => applyQuickMasteryLevels(PROFICIENT_LEVELS)}
                className={cn(
                  'cursor-pointer transition-colors hover:text-foreground',
                  isProficientQuickActive
                    ? 'font-semibold text-foreground underline underline-offset-2'
                    : 'text-muted-foreground',
                )}
              >
                熟练 4–5
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {MASTERY_LEVELS.map((lv) => {
              const checked = currentSelectedLevels.includes(lv.level);
              return (
                <FilterCheckbox
                  key={lv.level}
                  size="xs"
                  data-testid={`filter-mastery-level-${lv.level}`}
                  checked={checked}
                  onChange={() => toggleMasteryLevel(lv.level)}
                  icon={
                    <span
                      aria-hidden="true"
                      className={cn('h-1.5 w-1.5 rounded-full', lv.dotClass)}
                    />
                  }
                  label={`${lv.level}分 ${lv.label}`}
                  count={facetCounts.masteryLevels[lv.level]}
                />
              );
            })}
            <FilterCheckbox
              size="xs"
              data-testid="filter-mastery-unassessed"
              checked={isUnassessedChecked}
              onChange={toggleUnassessed}
              label="未评估"
              count={facetCounts.unassessed}
            />
          </div>

          {showHiddenUnassessedNotice && (
            <div
              data-testid="filter-hidden-unassessed-notice"
              className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-sem-warn/35 bg-sem-warn-soft/50 px-2 py-0.5 text-[11px] text-sem-warn tabular-nums"
            >
              <span>已隐藏 {facetCounts.hiddenUnassessedCount} 个未评</span>
              <button
                type="button"
                data-testid="filter-include-unassessed-btn"
                onClick={() =>
                  updateFilterAndEnable((prev) => ({
                    ...prev,
                    mastery: { ...prev.mastery, includeUnassessed: true },
                  }))
                }
                className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer"
              >
                +包含未评
              </button>
            </div>
          )}
        </fieldset>

        {/* Group 3: Priority */}
        <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
          <legend className="sr-only">重要度</legend>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">重要度</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {PRIORITY_OPTIONS.map((opt) => (
              <FilterCheckbox
                key={opt.key}
                size="xs"
                data-testid={`filter-priority-${opt.key}`}
                checked={effectiveFilter.priorities.includes(opt.key)}
                onChange={() => togglePriority(opt.key)}
                icon={
                  <span
                    aria-hidden="true"
                    className={cn('h-1.5 w-1.5 rounded-full', opt.dotClass)}
                  />
                }
                label={opt.label}
                count={facetCounts.priorities[opt.key]}
              />
            ))}
          </div>
        </fieldset>

        {/* Group 4: Study Signals */}
        <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
          <legend className="sr-only">学习信号</legend>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-muted-foreground">学习信号</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {SIGNAL_OPTIONS.map((sig) => (
              <FilterCheckbox
                key={sig.key}
                size="xs"
                data-testid={`filter-signal-${sig.key}`}
                checked={effectiveFilter.signals.includes(sig.key)}
                onChange={() => toggleSignal(sig.key)}
                label={sig.label}
                count={facetCounts.signals[sig.key]}
              />
            ))}
          </div>
        </fieldset>

        {/* Group 5: Collections (hidden when scope === 'collection') */}
        {scope !== 'collection' && collections.length > 0 && (
          <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0 md:col-span-2">
            <legend className="sr-only">所属收藏夹</legend>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                <Bookmark className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                所属收藏夹
              </span>
              {effectiveFilter.collectionIds.length > 1 && (
                <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5 text-[10.5px]">
                  <button
                    type="button"
                    aria-pressed={effectiveFilter.collectionMatchMode === 'any'}
                    onClick={() =>
                      updateFilterAndEnable((prev) => ({
                        ...prev,
                        collectionMatchMode: 'any',
                      }))
                    }
                    className={cn(
                      'rounded px-1.5 py-0.5 cursor-pointer transition-colors',
                      effectiveFilter.collectionMatchMode === 'any'
                        ? 'bg-surface-subtle font-semibold text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    任一
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveFilter.collectionMatchMode === 'all'}
                    onClick={() =>
                      updateFilterAndEnable((prev) => ({
                        ...prev,
                        collectionMatchMode: 'all',
                      }))
                    }
                    className={cn(
                      'rounded px-1.5 py-0.5 cursor-pointer transition-colors',
                      effectiveFilter.collectionMatchMode === 'all'
                        ? 'bg-surface-subtle font-semibold text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    全部
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {collections.map((col) => (
                <FilterCheckbox
                  key={col.id}
                  size="xs"
                  data-testid={`filter-collection-${col.id}`}
                  checked={effectiveFilter.collectionIds.includes(col.id)}
                  onChange={() => toggleCollection(col.id)}
                  label={col.name}
                  count={facetCounts.collectionIds[col.id] ?? 0}
                />
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </section>
  );
}
