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
import { cn } from '@/lib/utils';

export interface ConceptFilterBarProps {
  scope: 'module' | 'course' | 'collection';
  conceptIds: string[];
  onLaunchFsrs?: (matchedConceptIds: string[]) => void;
  onLaunchExam?: (matchedConceptIds: string[], matchedQuestions: CompiledQuestion[]) => void;
  onLaunchAiReview?: (matchedConceptIds: string[]) => void;
  className?: string;
}

const COMPARATOR_OPTIONS: Array<{ key: RatingComparator; symbol: string; title: string }> = [
  { key: 'gte', symbol: '≥', title: '大于等于' },
  { key: 'lte', symbol: '≤', title: '小于等于' },
  { key: 'eq', symbol: '=', title: '等于' },
];

const PRIORITY_OPTIONS: Array<{ key: Priority; label: string; dotClass: string }> = [
  { key: 'core', label: '核心', dotClass: 'bg-sem-core' },
  { key: 'important', label: '重要', dotClass: 'bg-sem-warn' },
  { key: 'background', label: '背景', dotClass: 'bg-sem-neutral' },
];

const SIGNAL_OPTIONS: Array<{ key: StudySignalFilter; label: string }> = [
  { key: 'has_note', label: '有批注' },
  { key: 'has_wrong', label: '有错题' },
  { key: 'fsrs_due', label: '待复习FSRS' },
];

const COMPARATOR_SYMBOL: Record<RatingComparator, string> = {
  gte: '≥',
  lte: '≤',
  eq: '=',
};

export function ConceptFilterBar({
  scope,
  conceptIds,
  onLaunchFsrs,
  onLaunchExam,
  onLaunchAiReview,
  className,
}: ConceptFilterBarProps) {
  const {
    activeCourse,
    collections,
    fsrsCards,
    navigate,
    openAiTutor,
  } = useStudy();
  const {
    conceptFilter,
    setConceptFilter,
    resetConceptFilter,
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
    if (effectiveFilter.mastery.mode !== 'any') count++;
    if (effectiveFilter.priorities.length > 0) count++;
    if (scope !== 'collection' && effectiveFilter.collectionIds.length > 0) count++;
    if (effectiveFilter.signals.length > 0) count++;
    if (effectiveFilter.query.trim().length > 0) count++;
    return count;
  }, [effectiveFilter, scope]);

  const isEffectiveActive = effectiveActiveCount > 0;

  const facetCounts = useMemo(
    () => computeFacetCounts(conceptIds, effectiveFilter, courseFilterEnv),
    [conceptIds, effectiveFilter, courseFilterEnv],
  );

  const matchedIds = useMemo(
    () => conceptIds.filter((cid) => evaluateConceptFilter(cid, effectiveFilter, courseFilterEnv)),
    [conceptIds, effectiveFilter, courseFilterEnv],
  );

  const matchedIdSet = useMemo(() => new Set(matchedIds), [matchedIds]);

  const matchedFsrsCount = useMemo(
    () => fsrsCards.filter((card) => Boolean(card.conceptId && matchedIdSet.has(card.conceptId))).length,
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

  // Facet mutators
  const toggleFlagModeSpecial = (mode: 'any_flagged' | 'unflagged') => {
    setConceptFilter((prev) => ({
      ...prev,
      flagMode: prev.flagMode === mode ? 'any' : mode,
      flagColors: [],
    }));
  };

  const toggleFlagColor = (color: FlagColor) => {
    setConceptFilter((prev) => {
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

  const selectComparator = (comparator: RatingComparator) => {
    setConceptFilter((prev) => ({
      ...prev,
      mastery: {
        ...prev.mastery,
        comparator,
      },
    }));
  };

  const toggleMasteryLevel = (level: MasteryLevel) => {
    setConceptFilter((prev) => {
      if (prev.mastery.mode === 'comparator' && prev.mastery.level === level) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            includeUnassessed: false,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'comparator',
          level,
          includeUnassessed:
            prev.mastery.mode === 'comparator' ? prev.mastery.includeUnassessed : false,
        },
      };
    });
  };

  const toggleUnassessed = () => {
    setConceptFilter((prev) => {
      if (prev.mastery.mode === 'unassessed_only') {
        return {
          ...prev,
          mastery: { ...prev.mastery, mode: 'any', includeUnassessed: false },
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
        mastery: { ...prev.mastery, mode: 'unassessed_only', includeUnassessed: true },
      };
    });
  };

  const togglePriority = (priority: Priority) => {
    setConceptFilter((prev) => ({
      ...prev,
      priorities: prev.priorities.includes(priority)
        ? prev.priorities.filter((p) => p !== priority)
        : [...prev.priorities, priority],
    }));
  };

  const toggleCollection = (colId: string) => {
    setConceptFilter((prev) => ({
      ...prev,
      collectionIds: prev.collectionIds.includes(colId)
        ? prev.collectionIds.filter((id) => id !== colId)
        : [...prev.collectionIds, colId],
    }));
  };

  const toggleSignal = (sig: StudySignalFilter) => {
    setConceptFilter((prev) => ({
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

  // Build removable active predicate chips for Reading State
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
        toneClass: 'border-sem-warn/35 bg-sem-warn-soft/75 text-sem-warn',
        onRemove: () => setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (effectiveFilter.flagMode === 'unflagged') {
      chips.push({
        id: 'flag-none',
        label: '未标旗',
        onRemove: () => setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (effectiveFilter.flagMode === 'colors' && effectiveFilter.flagColors.length > 0) {
      const label =
        effectiveFilter.flagColors.length === 1
          ? FLAG_META[effectiveFilter.flagColors[0]].label
          : `${effectiveFilter.flagColors.map((c) => FLAG_META[c].shortLabel).join('/')}旗`;
      const toneClass =
        effectiveFilter.flagColors.length === 1
          ? FLAG_META[effectiveFilter.flagColors[0]].badgeClass
          : 'border-primary/35 bg-primary-soft/65 text-primary';
      chips.push({
        id: 'flag-colors',
        label,
        toneClass,
        onRemove: () => setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    }

    if (effectiveFilter.mastery.mode === 'unassessed_only') {
      chips.push({
        id: 'mastery-unassessed',
        label: '仅未评',
        onRemove: () =>
          setConceptFilter((p) => ({
            ...p,
            mastery: { ...p.mastery, mode: 'any', includeUnassessed: false },
          })),
      });
    } else if (effectiveFilter.mastery.mode === 'comparator') {
      const sym = COMPARATOR_SYMBOL[effectiveFilter.mastery.comparator];
      const suffix = effectiveFilter.mastery.includeUnassessed ? '+未评' : '';
      chips.push({
        id: 'mastery-comp',
        label: `${sym}${effectiveFilter.mastery.level}分${suffix}`,
        toneClass: 'border-primary/35 bg-primary-soft/65 text-primary',
        onRemove: () =>
          setConceptFilter((p) => ({
            ...p,
            mastery: { ...p.mastery, mode: 'any', includeUnassessed: false },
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
        toneClass: 'border-sem-core/30 bg-sem-core-soft/60 text-sem-core',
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
        toneClass: 'border-primary/30 bg-primary-soft/55 text-primary',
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

  // Reading State (collapsed)
  if (!filterBarOpen) {
    if (!isEffectiveActive) {
      return null;
    }

    return (
      <div
        data-testid="concept-filter-active-strip"
        className={cn(
          'no-print mt-3 flex min-h-8 flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-surface px-3 py-1.5 text-xs shadow-xs',
          className,
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Filter className="h-3.5 w-3.5 shrink-0 text-primary" />
          {activeChips.map((chip) => (
            <span
              key={chip.id}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                chip.toneClass ?? 'border-border bg-surface-subtle text-foreground',
              )}
            >
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={`移除筛选条件 ${chip.label}`}
                className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
          <span
            data-testid="concept-filter-hit-count"
            className="ml-0.5 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            命中 <strong className="text-foreground">{facetCounts.matched}</strong> / {facetCounts.total}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Button
            size="xs"
            variant="soft"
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
            <Sparkles className="h-3 w-3" />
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
            <FileCheck2 className="h-3 w-3" />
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
            className="h-6 px-2 text-[11px] text-primary hover:border-primary/40"
          >
            <Wand2 className="h-3 w-3" />
            AI 集中复盘
          </Button>
          <span aria-hidden="true" className="h-3.5 w-px bg-border" />
          <Button
            size="xs"
            variant="ghost"
            data-testid="concept-filter-expand-btn"
            onClick={() => setFilterBarOpen(true)}
            className="h-6 px-2 text-[11px]"
          >
            展开筛选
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
    effectiveFilter.mastery.mode === 'comparator' &&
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
      {/* Top Header: Hit Counter + Presets + Handoffs + Collapse */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Filter className="h-3.5 w-3.5 text-primary" />
            组合筛选
          </span>
          <span
            data-testid="concept-filter-hit-count"
            className="rounded-full border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums"
          >
            命中 <strong className="text-foreground">{facetCounts.matched}</strong> / {facetCounts.total}
          </span>

          {/* Presets Dropdown Toggle */}
          <div className="relative">
            <Button
              size="xs"
              variant={presetMenuOpen ? 'soft' : 'outline'}
              data-testid="filter-presets-toggle"
              aria-expanded={presetMenuOpen}
              onClick={() => setPresetMenuOpen((v) => !v)}
              className="h-6 px-2 text-[11px]"
            >
              预设方案 ({filterPresets.length})
              <ChevronDown
                className={cn('h-3 w-3 transition-transform', presetMenuOpen && 'rotate-180')}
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
                    <X className="h-3 w-3" />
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
                          <Trash2 className="h-3 w-3" />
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
                    variant="soft"
                    disabled={!presetDraftName.trim() || !isEffectiveActive || savingPreset}
                    title={
                      !isEffectiveActive
                        ? '请先选择至少一个筛选条件后再保存预设'
                        : '保存为自定义预设'
                    }
                    className="h-7 shrink-0 px-2"
                  >
                    <Save className="h-3 w-3" />
                    保存
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Right: Study Handoffs + Reset + Collapse */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="soft"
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
            <Sparkles className="h-3 w-3" />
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
            <FileCheck2 className="h-3 w-3" />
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
            className="h-6 px-2 text-[11px] text-primary hover:border-primary/40"
          >
            <Wand2 className="h-3 w-3" />
            AI 集中复盘
          </Button>

          {isEffectiveActive && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="concept-filter-clear-btn"
              onClick={resetConceptFilter}
              className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
            >
              <RotateCcw className="h-3 w-3" />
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
            <ChevronUp className="h-3.5 w-3.5" />
            收起
          </Button>
        </div>
      </div>

      {/* Facet Rows */}
      <div className="space-y-2.5 text-xs">
        {/* Row 1: Flags + Mastery Scale */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {/* Flag Colors Toolbar */}
          <div
            role="toolbar"
            aria-label="旗帜色标筛选"
            className="flex flex-wrap items-center gap-1"
          >
            <span className="mr-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
              旗帜色标:
            </span>
            <button
              type="button"
              aria-pressed={effectiveFilter.flagMode === 'any_flagged'}
              data-testid="filter-flag-any"
              onClick={() => toggleFlagModeSpecial('any_flagged')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                effectiveFilter.flagMode === 'any_flagged'
                  ? 'border-sem-warn bg-sem-warn text-white dark:text-background font-semibold'
                  : 'border-border bg-surface-subtle text-foreground/85 hover:border-sem-warn/50',
              )}
            >
              <Flag className="h-2.5 w-2.5 fill-current" />
              全部已标旗
              <span className="font-mono opacity-80">{facetCounts.anyFlagged}</span>
            </button>
            <button
              type="button"
              aria-pressed={effectiveFilter.flagMode === 'unflagged'}
              data-testid="filter-flag-unflagged"
              onClick={() => toggleFlagModeSpecial('unflagged')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                effectiveFilter.flagMode === 'unflagged'
                  ? 'border-primary bg-primary-soft text-primary font-semibold'
                  : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
              )}
            >
              未标旗
              <span className="font-mono opacity-80">{facetCounts.unflagged}</span>
            </button>
            {FLAG_COLORS.map((color) => {
              const meta = FLAG_META[color];
              const active =
                effectiveFilter.flagMode === 'colors' &&
                effectiveFilter.flagColors.includes(color);
              const count = facetCounts.flagColors[color];
              return (
                <button
                  key={color}
                  type="button"
                  aria-pressed={active}
                  data-testid={`filter-flag-color-${color}`}
                  title={`${meta.label} (${count})`}
                  onClick={() => toggleFlagColor(color)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                    active
                      ? meta.activePillClass
                      : 'border-border bg-surface-subtle text-foreground/85 hover:bg-surface',
                  )}
                >
                  <Flag
                    className={cn(
                      'h-2.5 w-2.5 fill-current',
                      active ? 'text-current' : meta.textClass,
                    )}
                  />
                  <span>{meta.shortLabel}</span>
                  <span className="font-mono opacity-80">{count}</span>
                </button>
              );
            })}
          </div>

          {/* Mastery Comparator Toolbar */}
          <div
            role="toolbar"
            aria-label="熟练度标尺筛选"
            className="flex flex-wrap items-center gap-1"
          >
            <span className="mr-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
              熟练度标尺:
            </span>
            <div className="inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5">
              {COMPARATOR_OPTIONS.map((opt) => {
                const isSelected = effectiveFilter.mastery.comparator === opt.key;
                const active =
                  effectiveFilter.mastery.mode === 'comparator' && isSelected;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`filter-mastery-comp-${opt.key}`}
                    title={`熟练度${opt.title}`}
                    onClick={() => selectComparator(opt.key)}
                    className={cn(
                      'rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors cursor-pointer',
                      active
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : isSelected
                          ? 'bg-surface text-foreground font-medium shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {opt.symbol}
                  </button>
                );
              })}
            </div>

            {MASTERY_LEVELS.map((lv) => {
              const active =
                effectiveFilter.mastery.mode === 'comparator' &&
                effectiveFilter.mastery.level === lv.level;
              const count = facetCounts.masteryLevels[lv.level];
              return (
                <button
                  key={lv.level}
                  type="button"
                  aria-pressed={active}
                  data-testid={`filter-mastery-level-${lv.level}`}
                  title={`${lv.scoreLabel} (${count})`}
                  onClick={() => toggleMasteryLevel(lv.level)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] transition-colors cursor-pointer tabular-nums',
                    active
                      ? lv.activeButtonClass
                      : 'border-border bg-surface-subtle text-foreground/85 hover:bg-surface',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      active ? 'bg-current opacity-85' : lv.dotClass,
                    )}
                  />
                  <span>{lv.level}</span>
                  <span className="text-[10px] opacity-75">({count})</span>
                </button>
              );
            })}

            <button
              type="button"
              aria-pressed={
                effectiveFilter.mastery.mode === 'unassessed_only' ||
                (effectiveFilter.mastery.mode === 'comparator' &&
                  effectiveFilter.mastery.includeUnassessed)
              }
              data-testid="filter-mastery-unassessed"
              onClick={toggleUnassessed}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                effectiveFilter.mastery.mode === 'unassessed_only' ||
                  (effectiveFilter.mastery.mode === 'comparator' &&
                    effectiveFilter.mastery.includeUnassessed)
                  ? 'border-primary bg-primary-soft text-primary font-semibold'
                  : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
              )}
            >
              未评
              <span className="font-mono opacity-80">{facetCounts.unassessed}</span>
            </button>

            {showHiddenUnassessedNotice && (
              <span
                data-testid="filter-hidden-unassessed-notice"
                className="inline-flex items-center gap-1 rounded-md border border-sem-warn/35 bg-sem-warn-soft/55 px-2 py-0.5 text-[11px] text-sem-warn tabular-nums"
              >
                已隐藏 {facetCounts.hiddenUnassessedCount} 个未评 ·
                <button
                  type="button"
                  data-testid="filter-include-unassessed-btn"
                  onClick={() =>
                    setConceptFilter((prev) => ({
                      ...prev,
                      mastery: { ...prev.mastery, includeUnassessed: true },
                    }))
                  }
                  className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  +包含
                </button>
              </span>
            )}
          </div>
        </div>

        {/* Row 2: Priority + Learning Signals + Keyword Search */}
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {/* Priority Toolbar */}
            <div
              role="toolbar"
              aria-label="重要度筛选"
              className="flex flex-wrap items-center gap-1"
            >
              <span className="mr-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                重要度:
              </span>
              {PRIORITY_OPTIONS.map((opt) => {
                const active = effectiveFilter.priorities.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`filter-priority-${opt.key}`}
                    onClick={() => togglePriority(opt.key)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                      active
                        ? 'border-primary bg-primary-soft text-primary font-semibold'
                        : 'border-border bg-surface-subtle text-foreground/85 hover:bg-surface',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn('h-1.5 w-1.5 rounded-full', opt.dotClass)}
                    />
                    <span>{opt.label}</span>
                    <span className="font-mono opacity-80">{facetCounts.priorities[opt.key]}</span>
                  </button>
                );
              })}
            </div>

            {/* Study Signals Toolbar (AND) */}
            <div
              role="toolbar"
              aria-label="学习信号筛选"
              className="flex flex-wrap items-center gap-1"
            >
              <span className="mr-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                学习信号:
              </span>
              {SIGNAL_OPTIONS.map((sig) => {
                const active = effectiveFilter.signals.includes(sig.key);
                return (
                  <button
                    key={sig.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`filter-signal-${sig.key}`}
                    onClick={() => toggleSignal(sig.key)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                      active
                        ? 'border-primary bg-primary text-primary-foreground font-semibold'
                        : 'border-border bg-surface-subtle text-foreground/85 hover:bg-surface',
                    )}
                  >
                    <span>{sig.label}</span>
                    <span className="font-mono opacity-80">{facetCounts.signals[sig.key]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inline Page Keyword Filter */}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              data-testid="filter-keyword-input"
              value={effectiveFilter.query}
              onChange={(e) =>
                setConceptFilter((prev) => ({ ...prev, query: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.blur();
                }
              }}
              placeholder="本页关键词（中/英/批注）..."
              className="h-7 w-52 rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {effectiveFilter.query && (
              <button
                type="button"
                aria-label="清空本页关键词"
                onClick={() => setConceptFilter((prev) => ({ ...prev, query: '' }))}
                className="absolute right-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Row 3: Collections Multi-Select (hidden when scope === 'collection') */}
        {scope !== 'collection' && collections.length > 0 && (
          <div
            role="toolbar"
            aria-label="收藏夹筛选"
            className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
              <Bookmark className="h-3 w-3" />
              收藏夹:
            </span>
            {collections.map((col) => {
              const active = effectiveFilter.collectionIds.includes(col.id);
              const count = facetCounts.collectionIds[col.id] ?? 0;
              return (
                <button
                  key={col.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`filter-collection-${col.id}`}
                  onClick={() => toggleCollection(col.id)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                    active
                      ? 'border-primary bg-primary-soft text-primary font-semibold'
                      : 'border-border bg-surface-subtle text-foreground/85 hover:bg-surface',
                  )}
                >
                  <span>{col.name}</span>
                  <span className="font-mono opacity-80">{count}</span>
                </button>
              );
            })}

            {effectiveFilter.collectionIds.length > 1 && (
              <div className="ml-1 inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[10.5px]">
                <button
                  type="button"
                  aria-pressed={effectiveFilter.collectionMatchMode === 'any'}
                  onClick={() =>
                    setConceptFilter((prev) => ({ ...prev, collectionMatchMode: 'any' }))
                  }
                  className={cn(
                    'rounded px-1.5 py-0.5 cursor-pointer transition-colors',
                    effectiveFilter.collectionMatchMode === 'any'
                      ? 'bg-surface font-semibold text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  任一
                </button>
                <button
                  type="button"
                  aria-pressed={effectiveFilter.collectionMatchMode === 'all'}
                  onClick={() =>
                    setConceptFilter((prev) => ({ ...prev, collectionMatchMode: 'all' }))
                  }
                  className={cn(
                    'rounded px-1.5 py-0.5 cursor-pointer transition-colors',
                    effectiveFilter.collectionMatchMode === 'all'
                      ? 'bg-surface font-semibold text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  全部
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
