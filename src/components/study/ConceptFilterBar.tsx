import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  Filter,
  Flag,
  Palette,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { CompiledQuestion, ImportanceTier, MasteryLevel, Priority } from '@schema/index';
import {
  computeFacetCounts,
  evaluateConceptFilter,
  type ConceptFilterState,
  type RatingComparator,
  type StudySignalFilter,
} from '@/lib/concept-filter';
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
} from '@/lib/concept-importance';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  getStudyColorShortLabel,
} from '@/lib/annotation-colors';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n } from '@/lib/i18n';
import { MASTERY_LEVELS } from '@/lib/mastery';
import { useColorLegends, useConceptFilter, useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { FilterCheckbox, LinearSwitch } from '@/components/ui/filter-checkbox';
import {
  FilterSection,
  UnifiedFilterPopover,
} from '@/components/ui/unified-filter-popover';
import { cn } from '@/lib/utils';

export interface ConceptFilterBarProps {
  scope: 'module' | 'course' | 'collection';
  conceptIds: string[];
  /** 'floating' renders a viewport-anchored Portal popover / mobile bottom sheet (default); 'inline' keeps in-flow rendering. */
  presentation?: 'floating' | 'inline';
  onLaunchFsrs?: (matchedConceptIds: string[]) => void;
  onLaunchExam?: (matchedConceptIds: string[], matchedQuestions: CompiledQuestion[]) => void;
  onLaunchAiReview?: (matchedConceptIds: string[]) => void;
  className?: string;
}

const PRIORITY_OPTIONS: Array<{
  key: Priority;
  label: { zh: string; en: string };
  dotClass: string;
}> = [
  { key: 'core', label: { zh: '核心', en: 'Core' }, dotClass: 'bg-sem-core' },
  { key: 'important', label: { zh: '重要', en: 'Important' }, dotClass: 'bg-sem-warn' },
  { key: 'background', label: { zh: '背景', en: 'Background' }, dotClass: 'bg-sem-neutral' },
];

const SIGNAL_OPTIONS: Array<{ key: StudySignalFilter; label: { zh: string; en: string } }> = [
  { key: 'has_note', label: { zh: '有批注', en: 'Has Note' } },
  { key: 'has_wrong', label: { zh: '有错题', en: 'Has Mistake' } },
  { key: 'fsrs_due', label: { zh: '待复习记忆卡', en: 'Review Due' } },
];

const EN_MASTERY_LABELS: Record<MasteryLevel, string> = {
  1: 'Unfamiliar',
  2: 'Weak',
  3: 'Fair',
  4: 'Good',
  5: 'Mastered',
};

const EN_BUILTIN_PRESET_NAMES: Record<string, string> = {
  'builtin-hide-low-importance': 'Hide Low Priority (S/A/B)',
  'builtin-core-focus-sa': 'Must-Know Sprint (S/A Only)',
  'builtin-weak-lte-3': 'Weak (≤L3)',
  'builtin-all-flagged': 'All Flagged',
  'builtin-unresolved-wrong': 'Unresolved Mistakes',
  'builtin-has-note': 'Has Personal Note',
};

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

function sameTiers(a: readonly ImportanceTier[], b: readonly ImportanceTier[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function ConceptFilterBar({
  scope,
  conceptIds,
  presentation = 'floating',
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
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [presetDraftName, setPresetDraftName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const handlePopoverOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setPresetMenuOpen(false);
      }
      setFilterBarOpen(nextOpen);
    },
    [setFilterBarOpen],
  );

  const closeFilterPopover = useCallback(() => {
    handlePopoverOpenChange(false);
  }, [handlePopoverOpenChange]);

  // Collapse inline presets drawer whenever the filter bar is closed externally (e.g. keyboard toggle)
  useEffect(() => {
    if (!filterBarOpen) {
      setPresetMenuOpen(false);
    }
  }, [filterBarOpen]);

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
    if ((effectiveFilter.importanceTiers?.length ?? 0) > 0) count++;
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
      scopeLabel: isEn
        ? `Filtered (${matchedIds.length} concepts)`
        : `筛选命中 (${matchedIds.length} 考点)`,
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
      customTitle: isEn
        ? `Filtered Practice Exam (${matchedExamQuestions.length} Qs)`
        : `筛选专项组卷 (${matchedExamQuestions.length} 题)`,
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
      sourceLabel: isEn
        ? `Filtered AI Review (${matchedIds.length} concepts)`
        : `筛选集中复盘 (${matchedIds.length} 考点)`,
      promptPreset: isEn
        ? `Please review these ${matchedIds.length} filtered concepts together, highlighting key comparisons, edge-case pitfalls, and quick self-check questions.`
        : `请围绕当前筛选出的 ${matchedIds.length} 个知识点进行集中复盘，梳理核心对比、易错边界条件与快速自检要点。`,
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
      const rawNext = exists
        ? currentColors.filter((c) => c !== color)
        : [...currentColors, color];
      const nextColors = STUDY_COLORS.filter((c) => rawNext.includes(c));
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

  const toggleImportanceTier = (tier: ImportanceTier) => {
    updateFilterAndEnable((prev) => {
      const curr = prev.importanceTiers ?? [];
      const next = curr.includes(tier)
        ? curr.filter((t) => t !== tier)
        : [...curr, tier];
      return {
        ...prev,
        importanceTiers: IMPORTANCE_TIERS.filter((t) => next.includes(t)),
      };
    });
  };

  const applyQuickImportanceTiers = (targetTiers: readonly ImportanceTier[]) => {
    updateFilterAndEnable((prev) => {
      const curr = prev.importanceTiers ?? [];
      if (sameTiers(curr, targetTiers)) {
        return { ...prev, importanceTiers: [] };
      }
      return { ...prev, importanceTiers: [...targetTiers] };
    });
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
      title?: string;
      toneClass?: string;
      onRemove: () => void;
    }> = [];

    if (effectiveFilter.flagMode === 'any_flagged') {
      chips.push({
        id: 'flag-any',
        label: isEn ? 'All Flagged' : '全部已标旗',
        toneClass: 'border-sem-warn/35 bg-sem-warn-soft/55 text-sem-warn',
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (effectiveFilter.flagMode === 'unflagged') {
      chips.push({
        id: 'flag-none',
        label: isEn ? 'Unflagged' : '未标旗',
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    } else if (
      effectiveFilter.flagMode === 'colors' &&
      effectiveFilter.flagColors.length > 0
    ) {
      const orderedColors = STUDY_COLORS.filter((c) =>
        effectiveFilter.flagColors.includes(c),
      );
      const fullTooltip = orderedColors
        .map((c) => formatStudyColorTooltip('flag', c, colorLegends, locale))
        .join(' / ');
      const label =
        orderedColors.length <= 2
          ? fullTooltip
          : isEn
            ? `${orderedColors.map((c) => getStudyColorShortLabel(c, locale)).join('/')} Flags`
            : `${orderedColors.map((c) => getStudyColorShortLabel(c, locale)).join('/')}旗`;
      const toneClass =
        orderedColors.length === 1
          ? FLAG_META[orderedColors[0]].badgeClass
          : undefined;
      chips.push({
        id: 'flag-colors',
        label,
        title: fullTooltip,
        toneClass,
        onRemove: () =>
          setConceptFilter((p) => ({ ...p, flagMode: 'any', flagColors: [] })),
      });
    }

    if (effectiveFilter.mastery.mode === 'unassessed_only') {
      chips.push({
        id: 'mastery-unassessed',
        label: isEn ? 'Unassessed' : '未评估',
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
        const levelPart =
          levels.length > 0 ? (isEn ? `L${levels.join('/')}` : `${levels.join('/')}分`) : '';
        const unassessedPart = effectiveFilter.mastery.includeUnassessed
          ? levelPart
            ? isEn
              ? '+Unassessed'
              : '+未评'
            : isEn
              ? 'Unassessed'
              : '未评估'
          : '';
        chips.push({
          id: 'mastery-levels',
          label: isEn ? `Mastery ${levelPart}${unassessedPart}` : `熟练度 ${levelPart}${unassessedPart}`,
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
      const suffix = effectiveFilter.mastery.includeUnassessed
        ? isEn
          ? '+Unassessed'
          : '+未评'
        : '';
      chips.push({
        id: 'mastery-comp',
        label: isEn
          ? `Mastery ${sym}L${effectiveFilter.mastery.level}${suffix}`
          : `熟练度 ${sym}${effectiveFilter.mastery.level}分${suffix}`,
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
      ).map((o) => pickText(o.label));
      chips.push({
        id: 'priorities',
        label: labels.join('/'),
        onRemove: () => setConceptFilter((p) => ({ ...p, priorities: [] })),
      });
    }

    if ((effectiveFilter.importanceTiers?.length ?? 0) > 0) {
      const tiers = effectiveFilter.importanceTiers;
      const label = sameTiers(tiers, HIDE_LOW_IMPORTANCE_TIERS)
        ? isEn
          ? 'Hide Low Priority (S–B)'
          : '已隐藏低重要度 (S/A/B)'
        : sameTiers(tiers, CORE_FOCUS_IMPORTANCE_TIERS)
          ? isEn
            ? 'Core Focus (S–A)'
            : '仅看必考重点 (S/A)'
          : isEn
            ? `Importance ${tiers.join('/')}`
            : `重要度 ${tiers.join('/')}`;
      chips.push({
        id: 'importance-tiers',
        label,
        toneClass: sameTiers(tiers, CORE_FOCUS_IMPORTANCE_TIERS)
          ? 'border-sem-core/35 bg-sem-core-soft/50 text-sem-core'
          : 'border-primary/35 bg-primary-soft/45 text-primary',
        onRemove: () => setConceptFilter((p) => ({ ...p, importanceTiers: [] })),
      });
    }

    if (scope !== 'collection' && effectiveFilter.collectionIds.length > 0) {
      const names = effectiveFilter.collectionIds
        .map((id) => collections.find((c) => c.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      const modePrefix =
        effectiveFilter.collectionIds.length > 1
          ? effectiveFilter.collectionMatchMode === 'all'
            ? isEn
              ? 'All in '
              : '同时在 '
            : isEn
              ? 'Any in '
              : '任一 '
          : '';
      chips.push({
        id: 'collections',
        label: `${modePrefix}${names.slice(0, 2).join('/')}${
          names.length > 2
            ? isEn
              ? ` +${names.length - 2}`
              : ` 等${names.length}个`
            : ''
        }`,
        onRemove: () => setConceptFilter((p) => ({ ...p, collectionIds: [] })),
      });
    }

    for (const sig of effectiveFilter.signals) {
      const opt = SIGNAL_OPTIONS.find((s) => s.key === sig);
      if (!opt) continue;
      chips.push({
        id: `sig-${sig}`,
        label: pickText(opt.label),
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
        label: isEn ? `"${effectiveFilter.query.trim()}"` : `“${effectiveFilter.query.trim()}”`,
        onRemove: () => setConceptFilter((p) => ({ ...p, query: '' })),
      });
    }

    return chips;
  }, [collections, colorLegends, effectiveFilter, isEn, locale, pickText, scope, setConceptFilter]);

  const isWeakQuickActive =
    effectiveFilter.mastery.mode === 'levels' &&
    !effectiveFilter.mastery.includeUnassessed &&
    sameLevels(effectiveFilter.mastery.selectedLevels ?? [], WEAK_LEVELS);
  const isProficientQuickActive =
    effectiveFilter.mastery.mode === 'levels' &&
    !effectiveFilter.mastery.includeUnassessed &&
    sameLevels(effectiveFilter.mastery.selectedLevels ?? [], PROFICIENT_LEVELS);
  const isHideLowImportanceActive = sameTiers(
    effectiveFilter.importanceTiers ?? [],
    HIDE_LOW_IMPORTANCE_TIERS,
  );
  const isCoreFocusImportanceActive = sameTiers(
    effectiveFilter.importanceTiers ?? [],
    CORE_FOCUS_IMPORTANCE_TIERS,
  );

  // Reading State (collapsed) — compact sticky active-filter strip beneath the topbar
  if (!filterBarOpen) {
    if (!hasConfiguredScopedFilters) {
      return null;
    }

    return (
      <div
        data-testid="concept-filter-active-strip"
        style={{ top: 'calc(var(--sk-topbar-h, 3rem) + 4px)' }}
        className={cn(
          'no-print sticky z-[var(--z-sticky-strip)] mt-3 flex min-h-9 flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs shadow-xs backdrop-blur-md transition-colors',
          filterEnabled
            ? 'border-border-strong/75 bg-surface/96'
            : 'border-border bg-surface-subtle/92',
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
              aria-label={
                filterEnabled
                  ? isEn
                    ? 'Pause filters'
                    : '暂停筛选'
                  : isEn
                    ? 'Enable filters'
                    : '启用筛选'
              }
              title={
                filterEnabled
                  ? isEn
                    ? 'Click to pause filters while preserving selected rules'
                    : '点击暂停筛选（保留已选规则）'
                  : isEn
                    ? 'Click to re-enable configured filters'
                    : '点击重新启用已配置的筛选规则'
              }
            />
            <span
              className={cn(
                'text-[11px] font-medium whitespace-nowrap',
                filterEnabled ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {filterEnabled
                ? isEn
                  ? 'Filter On'
                  : '启用筛选'
                : isEn
                  ? 'Filter Paused'
                  : '筛选已暂停'}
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
                title={chip.title}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                  chip.toneClass ?? 'border-border bg-surface-subtle text-foreground',
                )}
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={
                    isEn ? `Remove filter ${chip.label}` : `移除筛选条件 ${chip.label}`
                  }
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
                {isEn ? 'Matched' : '命中'}{' '}
                <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}
              </>
            ) : (
              <>
                {isEn ? 'Paused (' : '已暂停（命中 '}
                <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
                {facetCounts.total}
                {isEn ? ')' : '）'}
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
                ? isEn
                  ? 'No flashcards available for matched concepts'
                  : '当前命中知识点暂无可抽背的记忆卡片'
                : isEn
                  ? `Start flashcard drill with matched concepts (${matchedFsrsCount} cards)`
                  : `使用命中知识点启动记忆卡抽背（${matchedFsrsCount} 张卡）`
            }
            onClick={handleLaunchFsrs}
            className="h-6 px-2 text-[11px]"
          >
            <Sparkles className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Flashcard Drill' : '记忆卡抽背'}
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-exam"
            disabled={matchedExamQuestions.length === 0 || activeCourse.exams.length === 0}
            title={
              matchedExamQuestions.length === 0
                ? isEn
                  ? 'No linked exam questions for matched concepts'
                  : '当前命中知识点暂无关联练习题'
                : isEn
                  ? `Launch targeted practice exam (${matchedExamQuestions.length} questions)`
                  : `按命中知识点组卷刷题（${matchedExamQuestions.length} 题）`
            }
            onClick={handleLaunchExam}
            className="h-6 px-2 text-[11px]"
          >
            <FileCheck2 className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Targeted Exam' : '专项组卷'}
          </Button>
          <Button
            size="xs"
            variant="outline"
            data-testid="filter-handoff-ai"
            disabled={matchedIds.length === 0}
            title={
              matchedIds.length === 0
                ? isEn
                  ? 'No matched concepts available for AI review'
                  : '暂无命中知识点可供复盘'
                : isEn
                  ? `Start AI review for ${matchedIds.length} matched concepts`
                  : `向 AI 助教发起 ${matchedIds.length} 个知识点的集中复盘`
            }
            onClick={handleLaunchAiReview}
            className="h-6 px-2 text-[11px]"
          >
            <Wand2 className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'AI Review' : 'AI 集中复盘'}
          </Button>
          <span aria-hidden="true" className="h-3.5 w-px bg-border" />
          <Button
            size="xs"
            variant="outline"
            data-testid="concept-filter-expand-btn"
            data-sk-filter-trigger="true"
            data-sk-filter-group="concept-filter"
            onClick={() => setFilterBarOpen(true)}
            className="h-6 px-2 text-[11px]"
          >
            <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Edit Filters' : '展开设置'}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            data-testid="concept-filter-clear-btn"
            onClick={resetConceptFilter}
            className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
          >
            {isEn ? 'Clear' : '清空'}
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

  const popoverTitle = (
    <div className="flex flex-wrap items-center gap-2 font-normal">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Filter className="h-3.5 w-3.5 text-foreground/80" strokeWidth={1.75} />
        {isEn ? 'Composable Filters' : '组合筛选'}
      </span>

      <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle/70 px-2 py-0.5">
        <LinearSwitch
          checked={filterEnabled}
          onCheckedChange={setFilterEnabled}
          size="xs"
          data-testid="filter-enable-switch"
          aria-label={
            filterEnabled
              ? isEn
                ? 'Pause filters'
                : '暂停筛选'
              : isEn
                ? 'Enable filters'
                : '启用筛选'
          }
          title={
            filterEnabled
              ? isEn
                ? 'Click to pause filters while keeping checked facets'
                : '点击暂停筛选（保留下方已勾选条件）'
              : isEn
                ? 'Click to enable checked filters'
                : '点击启用下方已勾选的筛选条件'
          }
        />
        <span
          className={cn(
            'text-[11px] font-medium whitespace-nowrap',
            filterEnabled ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {filterEnabled
            ? isEn
              ? 'Active'
              : '启用筛选'
            : isEn
              ? 'Paused'
              : '已暂停'}
        </span>
      </div>

      <span
        data-testid="concept-filter-hit-count"
        className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
      >
        {filterEnabled ? (
          <>
            {isEn ? 'Matched' : '命中'}{' '}
            <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
            {facetCounts.total}
          </>
        ) : (
          <>
            {isEn ? 'Paused (' : '已暂停（命中 '}
            <strong className="text-foreground">{facetCounts.matched}</strong> /{' '}
            {facetCounts.total}
            {isEn ? ')' : '）'}
          </>
        )}
      </span>
    </div>
  );

  const popoverHeaderActions = (
    <>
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
        {isEn ? `Presets (${filterPresets.length})` : `预设方案 (${filterPresets.length})`}
        <ChevronDown
          className={cn('h-3 w-3 transition-transform', presetMenuOpen && 'rotate-180')}
          strokeWidth={1.75}
        />
      </Button>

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
          placeholder={isEn ? 'Filter keywords (EN/ZH/notes)...' : '本页关键词（中/英/批注）...'}
          className="h-6 w-40 sm:w-48 rounded-md border border-border bg-background pl-6 pr-6 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
        {effectiveFilter.query && (
          <button
            type="button"
            aria-label={isEn ? 'Clear keyword filter' : '清空本页关键词'}
            onClick={() => setConceptFilter((prev) => ({ ...prev, query: '' }))}
            className="absolute right-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="h-3 w-3" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {hasConfiguredScopedFilters && (
        <Button
          size="xs"
          variant="ghost"
          data-testid="concept-filter-clear-btn"
          onClick={resetConceptFilter}
          className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
        >
          <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
          {isEn ? 'Clear' : '清空'}
        </Button>
      )}

      <Button
        size="xs"
        variant="ghost"
        data-testid="concept-filter-collapse-btn"
        onClick={closeFilterPopover}
        title={isEn ? 'Collapse filter bar (\\)' : '收起筛选面板（快捷键 \\）'}
        className="h-6 px-2 text-[11px]"
      >
        <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
        {isEn ? 'Collapse' : '收起'}
      </Button>
    </>
  );

  const popoverFooter = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="xs"
          variant="outline"
          data-testid="filter-handoff-fsrs"
          disabled={matchedIds.length === 0 || matchedFsrsCount === 0}
          title={
            matchedFsrsCount === 0
              ? isEn
                ? 'No flashcards available for matched concepts'
                : '当前命中知识点暂无可抽背的记忆卡片'
              : isEn
                ? `Start flashcard drill with matched concepts (${matchedFsrsCount} cards)`
                : `使用命中知识点启动记忆卡抽背（${matchedFsrsCount} 张卡）`
          }
          onClick={handleLaunchFsrs}
          className="h-6 px-2 text-[11px]"
        >
          <Sparkles className="h-3 w-3" strokeWidth={1.75} />
          {isEn ? `Flashcard Drill (${matchedFsrsCount})` : `记忆卡抽背 (${matchedFsrsCount})`}
        </Button>
        <Button
          size="xs"
          variant="outline"
          data-testid="filter-handoff-exam"
          disabled={matchedExamQuestions.length === 0 || activeCourse.exams.length === 0}
          title={
            matchedExamQuestions.length === 0
              ? isEn
                ? 'No linked exam questions for matched concepts'
                : '当前命中知识点暂无关联练习题'
              : isEn
                ? `Launch targeted practice exam (${matchedExamQuestions.length} questions)`
                : `按命中知识点组卷刷题（${matchedExamQuestions.length} 题）`
          }
          onClick={handleLaunchExam}
          className="h-6 px-2 text-[11px]"
        >
          <FileCheck2 className="h-3 w-3" strokeWidth={1.75} />
          {isEn
            ? `Targeted Exam (${matchedExamQuestions.length})`
            : `专项组卷 (${matchedExamQuestions.length})`}
        </Button>
        <Button
          size="xs"
          variant="outline"
          data-testid="filter-handoff-ai"
          disabled={matchedIds.length === 0}
          title={
            matchedIds.length === 0
              ? isEn
                ? 'No matched concepts available for AI review'
                : '暂无命中知识点可供复盘'
              : isEn
                ? `Start AI review for ${matchedIds.length} matched concepts`
                : `向 AI 助教发起 ${matchedIds.length} 个知识点的集中复盘`
          }
          onClick={handleLaunchAiReview}
          className="h-6 px-2 text-[11px]"
        >
          <Wand2 className="h-3 w-3" strokeWidth={1.75} />
          {isEn ? 'AI Review' : 'AI 集中复盘'}
        </Button>
      </div>

      {presentation === 'floating' && (
        <div className="flex w-full items-center justify-between gap-2 pt-1 sm:hidden">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!hasConfiguredScopedFilters}
            onClick={resetConceptFilter}
            className="h-9 px-3"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Reset' : '重置'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="default"
            data-testid="concept-filter-mobile-apply-btn"
            onClick={closeFilterPopover}
            className="h-9 flex-1 font-medium"
          >
            {isEn
              ? `View ${facetCounts.matched} results`
              : `查看 ${facetCounts.matched} 项结果`}
          </Button>
        </div>
      )}
    </>
  );

  const filterSectionsBody = (
    <>
      {/* In-Flow Expandable Presets Panel (zero overflow clipping inside floating popover) */}
      {presetMenuOpen && (
        <div
          data-testid="filter-presets-panel"
          className="border-b border-border/65 pb-2.5 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>{isEn ? 'Built-in & Custom Presets' : '内置与自定义预设'}</span>
            <button
              type="button"
              onClick={() => setPresetMenuOpen(false)}
              className="hover:text-foreground cursor-pointer"
              aria-label={isEn ? 'Close presets menu' : '关闭预设面板'}
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>

          <div className="max-h-40 grid grid-cols-1 sm:grid-cols-2 gap-1 overflow-y-auto sk-scroll-pane">
            {filterPresets.map((preset) => {
              const displayName =
                isEn && preset.isBuiltIn
                  ? (EN_BUILTIN_PRESET_NAMES[preset.id] ?? preset.name)
                  : preset.name;
              return (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-1 rounded-lg border border-border/60 bg-surface px-2 py-1 text-xs hover:border-primary/40"
                >
                  <button
                    type="button"
                    onClick={() => {
                      applyFilterPreset(preset.id);
                      setPresetMenuOpen(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-foreground hover:text-primary cursor-pointer"
                  >
                    <span className="truncate font-medium">{displayName}</span>
                    {preset.isBuiltIn && (
                      <span className="shrink-0 rounded bg-surface-subtle px-1 text-[9.5px] text-muted-foreground">
                        {isEn ? 'Built-in' : '内置'}
                      </span>
                    )}
                  </button>
                  {!preset.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => void deleteFilterPreset(preset.id)}
                      aria-label={
                        isEn ? `Delete preset ${preset.name}` : `删除预设 ${preset.name}`
                      }
                      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-sem-core-soft hover:text-sem-core cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(e) => void handleSavePreset(e)}
            className="flex items-center gap-1.5 pt-1"
          >
            <input
              type="text"
              value={presetDraftName}
              onChange={(e) => setPresetDraftName(e.target.value)}
              placeholder={
                isEn ? 'Save current filters as preset...' : '保存当前筛选为预设...'
              }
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
                  ? isEn
                    ? 'Select at least one filter facet before saving a preset'
                    : '请先勾选至少一个筛选条件后再保存预设'
                  : isEn
                    ? 'Save as custom preset'
                    : '保存为自定义预设'
              }
              className="h-7 shrink-0 px-2"
            >
              <Save className="h-3 w-3" strokeWidth={1.75} />
              {t('common.save')}
            </Button>
          </form>
        </div>
      )}

      {/* Group 1: Flag Colors (hairline-separated FilterSection, zero nested gray boxes) */}
      <FilterSection
        first
        title={isEn ? 'Flag Colors' : '旗帜色标'}
        action={
          <div className="flex items-center gap-2">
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
                {t('common.reset')}
              </button>
            )}
            <button
              type="button"
              data-testid="concept-filter-flag-legend-btn"
              onClick={() => openColorLegendEditor('flag')}
              title={t('selection.colorLegendBtn')}
              aria-label={t('selection.colorLegendBtn')}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
            >
              <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{t('selection.colorLegendBtn')}</span>
            </button>
          </div>
        }
      >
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
            label={isEn ? 'All Flagged' : '全部已标旗'}
            count={facetCounts.anyFlagged}
          />
          <FilterCheckbox
            size="xs"
            data-testid="filter-flag-unflagged"
            checked={effectiveFilter.flagMode === 'unflagged'}
            onChange={() => toggleFlagModeSpecial('unflagged')}
            label={isEn ? 'Unflagged' : '未标旗'}
            count={facetCounts.unflagged}
          />
          <span
            aria-hidden="true"
            className="mx-0.5 hidden sm:inline-block h-3.5 w-px bg-border"
          />
          {STUDY_COLORS.map((color) => {
            const meta = FLAG_META[color];
            const checked =
              effectiveFilter.flagMode === 'colors' &&
              effectiveFilter.flagColors.includes(color);
            const flagLabel = formatStudyColorTooltip(
              'flag',
              color,
              colorLegends,
              locale,
            );
            return (
              <FilterCheckbox
                key={color}
                size="xs"
                data-testid={`filter-flag-color-${color}`}
                checked={checked}
                onChange={() => toggleFlagColor(color)}
                title={flagLabel}
                icon={
                  <Flag
                    className={cn('h-3 w-3 shrink-0', meta.textClass)}
                    strokeWidth={1.75}
                  />
                }
                label={flagLabel}
                count={facetCounts.flagColors[color]}
              />
            );
          })}
        </div>
      </FilterSection>

      {/* Group 2: Mastery Levels */}
      <FilterSection
        title={
          <span className="inline-flex items-center gap-2">
            <span>{t('study.masteryStatus')}</span>
            {effectiveFilter.mastery.mode === 'comparator' && (
              <span className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono text-[10px] font-normal text-muted-foreground">
                {isEn
                  ? `Preset: ${COMPARATOR_SYMBOL[effectiveFilter.mastery.comparator]}L${effectiveFilter.mastery.level}`
                  : `预设：${COMPARATOR_SYMBOL[effectiveFilter.mastery.comparator]}${effectiveFilter.mastery.level}分`}
              </span>
            )}
          </span>
        }
        action={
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
              {isEn ? 'Weak 1–3' : '薄弱 1–3'}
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
              {isEn ? 'Proficient 4–5' : '熟练 4–5'}
            </button>
          </div>
        }
      >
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
                label={
                  isEn ? `L${lv.level} ${EN_MASTERY_LABELS[lv.level]}` : `${lv.level}分 ${lv.label}`
                }
                count={facetCounts.masteryLevels[lv.level]}
              />
            );
          })}
          <FilterCheckbox
            size="xs"
            data-testid="filter-mastery-unassessed"
            checked={isUnassessedChecked}
            onChange={toggleUnassessed}
            label={isEn ? 'Unassessed' : '未评估'}
            count={facetCounts.unassessed}
          />
        </div>

        {showHiddenUnassessedNotice && (
          <div
            data-testid="filter-hidden-unassessed-notice"
            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-sem-warn/35 bg-sem-warn-soft/50 px-2 py-0.5 text-[11px] text-sem-warn tabular-nums"
          >
            <span>
              {isEn
                ? `${facetCounts.hiddenUnassessedCount} unassessed hidden`
                : `已隐藏 ${facetCounts.hiddenUnassessedCount} 个未评`}
            </span>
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
              {isEn ? '+Include Unassessed' : '+包含未评'}
            </button>
          </div>
        )}
      </FilterSection>

      {/* Group 3: Quantified Importance (S–D) */}
      <FilterSection
        title={isEn ? 'Importance (S–D)' : '量化重要度 (S–D)'}
        action={
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              data-testid="filter-hide-low-importance"
              onClick={() => applyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
              className={cn(
                'cursor-pointer transition-colors hover:text-foreground',
                isHideLowImportanceActive
                  ? 'font-semibold text-primary underline underline-offset-2'
                  : 'text-muted-foreground',
              )}
            >
              {isEn ? 'Hide Low (S–B)' : '隐藏低重要度'}
            </button>
            <span aria-hidden="true" className="text-border-strong">
              ·
            </span>
            <button
              type="button"
              data-testid="filter-core-focus-importance"
              onClick={() => applyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
              className={cn(
                'cursor-pointer transition-colors hover:text-foreground',
                isCoreFocusImportanceActive
                  ? 'font-semibold text-sem-core underline underline-offset-2'
                  : 'text-muted-foreground',
              )}
            >
              {isEn ? 'Core Only (S–A)' : '仅看核心重点'}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {IMPORTANCE_TIERS.map((tier) => {
            const meta = IMPORTANCE_TIER_META[tier];
            return (
              <FilterCheckbox
                key={tier}
                size="xs"
                data-testid={`filter-importance-${tier}`}
                checked={(effectiveFilter.importanceTiers ?? []).includes(tier)}
                onChange={() => toggleImportanceTier(tier)}
                title={`${isEn ? meta.labelEn : meta.labelZh} (${meta.rangeLabel})`}
                icon={
                  <span
                    aria-hidden="true"
                    className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)}
                  />
                }
                label={isEn ? meta.shortEn : meta.shortZh}
                count={facetCounts.importanceTiers[tier]}
              />
            );
          })}
        </div>
      </FilterSection>

      {/* Group 4: Study Signals */}
      <FilterSection title={isEn ? 'Study Signals' : '学习信号'}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {SIGNAL_OPTIONS.map((sig) => (
            <FilterCheckbox
              key={sig.key}
              size="xs"
              data-testid={`filter-signal-${sig.key}`}
              checked={effectiveFilter.signals.includes(sig.key)}
              onChange={() => toggleSignal(sig.key)}
              label={pickText(sig.label)}
              count={facetCounts.signals[sig.key]}
            />
          ))}
        </div>
      </FilterSection>

      {/* Group 5: Collections (hidden when scope === 'collection') */}
      {scope !== 'collection' && collections.length > 0 && (
        <FilterSection
          title={
            <span className="inline-flex items-center gap-1">
              <Bookmark className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              {isEn ? t('nav.collections') : '所属收藏夹'}
            </span>
          }
          action={
            effectiveFilter.collectionIds.length > 1 ? (
              <div className="flex items-center gap-2 text-[11px]">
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
                    'cursor-pointer transition-colors hover:text-foreground',
                    effectiveFilter.collectionMatchMode === 'any'
                      ? 'font-semibold text-foreground underline underline-offset-2'
                      : 'text-muted-foreground',
                  )}
                >
                  {isEn ? 'Any' : '任一'}
                </button>
                <span aria-hidden="true" className="text-border-strong">
                  ·
                </span>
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
                    'cursor-pointer transition-colors hover:text-foreground',
                    effectiveFilter.collectionMatchMode === 'all'
                      ? 'font-semibold text-foreground underline underline-offset-2'
                      : 'text-muted-foreground',
                  )}
                >
                  {t('common.all')}
                </button>
              </div>
            ) : null
          }
        >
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
        </FilterSection>
      )}
    </>
  );

  if (presentation === 'inline') {
    return (
      <section
        data-testid="concept-filter-bar"
        data-presentation="inline"
        aria-label={isEn ? 'Multi-facet composable filter bar' : '多维组合筛选栏'}
        className={cn(
          'no-print mt-4 rounded-xl border border-border-strong/75 bg-surface text-foreground shadow-sm',
          className,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5">
          {popoverTitle}
          <div className="flex flex-wrap items-center gap-1.5">{popoverHeaderActions}</div>
        </div>
        <div className="px-3.5 py-3 space-y-2.5">{filterSectionsBody}</div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-3.5 py-2.5">
          {popoverFooter}
        </div>
      </section>
    );
  }

  return (
    <UnifiedFilterPopover
      open={filterBarOpen}
      onOpenChange={handlePopoverOpenChange}
      placement="top-center"
      filterGroupId="concept-filter"
      maxWidthPx={820}
      ariaLabel={isEn ? 'Multi-facet composable filter bar' : '多维组合筛选栏'}
      title={popoverTitle}
      headerActions={popoverHeaderActions}
      footer={popoverFooter}
      data-testid="concept-filter-bar"
      className={className}
    >
      {filterSectionsBody}
    </UnifiedFilterPopover>
  );
}
