import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Layers,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  AssessmentType,
  CompiledQuestion,
  DifficultyBand,
  MasteryStatus,
  QuestionType,
} from '@schema/index';
import {
  DIFFICULTY_BAND_META,
  DIFFICULTY_BAND_ORDER,
  getAssessmentTypeLabel,
  getAssessmentTypeShort,
  getDifficultyBand,
} from '@/lib/exam-taxonomy';
import { listAiMemories, type AiMemoryRecord, type QuestionTagRecord } from '@/engine/db';
import { AI_MEMORY_CHANGE_EVENT, AI_WORKSPACE_RELOAD_EVENT } from '@/engine/ai-store';
import {
  LOCAL_SNAPSHOT_HYDRATE_EVENT,
  getLastHydratedLocalSnapshot,
  isLocalFileOnlyActive,
} from '@/engine/local-file-mount';
import { useStudy } from '@/engine/study-context';
import { useCourseQuestionTags } from '@/hooks/use-question-tags';
import {
  QuestionTagPicker,
  getQuestionTagBadgeStyle,
} from '@/components/exam/QuestionTagPicker';
import {
  QuestionTagFilterCombobox,
  type RegisteredTagOption,
} from '@/components/retention/QuestionTagFilterCombobox';
import {
  STUDY_COLORS,
  getStudyColorShortLabel,
  type StudyColor,
} from '@/lib/annotation-colors';
import { UnifiedDateTimePicker } from '@/components/ui/unified-datetime-picker';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { InlineCollapsibleFilterBar } from '@/components/ui/inline-collapsible-filter-bar';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { MasteryRatingStrip } from '@/components/ui/mastery-rating-strip';
import {
  PageInfoButton,
  type TabScopedInfoGuide,
} from '@/components/ui/page-info-button';
import { PageSheet } from '@/components/ui/page-sheet';
import { StudyFocusTimerBadge } from '@/components/ui/study-focus-timer-badge';
import {
  SupportiveExitDialog,
  shouldPromptSupportiveExit,
} from '@/components/ui/supportive-exit-dialog';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { FilterSection } from '@/components/ui/unified-filter-popover';
import { useListView } from '@/hooks/useListView';
import { RichHtml } from '@/components/study/RichHtml';
import type { DateSortOption } from '@/components/retention/DateFilterSortBar';
import {
  DEFAULT_DATE_RANGE_FILTER,
  compareOptionalTimestamps,
  formatShortRelativeDate,
  getDateGroupBucket,
  isDateRangeActive,
  matchesDateRange,
  type DateRangeFilterState,
  type DateRangePreset,
} from '@/lib/date-filter';
import type { AssessedMasteryStatus } from '@/lib/mastery';
import { useI18n, type UiLocale } from '@/lib/i18n';
import {
  aggregateWeakConcepts,
  type WeakConceptEntry,
  type WeakConceptReason,
} from '@/lib/weakness-engine';
import { cn } from '@/lib/utils';

type NotebookTab = 'errors' | 'weak_concepts';
type ErrorSortMode = 'recent' | 'oldest' | 'most_wrong' | 'chapter';
type WeakSortMode = 'severity' | 'recent' | 'oldest' | 'lowest_mastery';

const ERROR_SORT_OPTIONS: readonly DateSortOption<ErrorSortMode>[] = [
  { value: 'recent', labelZh: '最近出错优先', labelEn: 'Most recent first' },
  { value: 'oldest', labelZh: '最早出错优先', labelEn: 'Oldest first' },
  { value: 'most_wrong', labelZh: '错题次数最多', labelEn: 'Most missed first' },
  { value: 'chapter', labelZh: '按章节顺序', labelEn: 'Chapter order' },
];

const WEAK_SORT_OPTIONS: readonly DateSortOption<WeakSortMode>[] = [
  { value: 'severity', labelZh: '综合严重度优先', labelEn: 'Highest severity' },
  { value: 'recent', labelZh: '最近触发优先', labelEn: 'Most recent signal' },
  { value: 'oldest', labelZh: '最早触发优先', labelEn: 'Oldest signal' },
  { value: 'lowest_mastery', labelZh: '掌握度最低优先', labelEn: 'Lowest mastery' },
];

const WEAK_REASON_BADGE_VARIANT: Record<
  WeakConceptReason,
  'core' | 'warn' | 'primary' | 'neutral'
> = {
  ai_misconception: 'core',
  ai_repeat_ask: 'warn',
  low_mastery: 'neutral',
  unresolved_wrong: 'core',
};

const WEAK_REASON_ORDER: readonly WeakConceptReason[] = [
  'ai_misconception',
  'ai_repeat_ask',
  'low_mastery',
  'unresolved_wrong',
];

function getWeakReasonLabel(reason: WeakConceptReason, locale: UiLocale): string {
  switch (reason) {
    case 'ai_misconception':
      return locale === 'en' ? 'AI Misconception' : 'AI 盲区';
    case 'ai_repeat_ask':
      return locale === 'en' ? 'Repeated Questions' : '高频追问';
    case 'low_mastery':
      return locale === 'en' ? 'Low Mastery' : '低熟练度';
    case 'unresolved_wrong':
      return locale === 'en' ? 'Wrong Item Link' : '错题关联';
  }
}

/**
 * L3 Secondary low-saturation distinct hues for question-type taxonomy badges
 * (strictly quieter than L1 coral/rose & L2 amber so urgency always leads Top-Left Index 0).
 */
function getQuestionTypeBadgeMeta(
  type: QuestionType,
  locale: UiLocale,
): { label: string; className: string } {
  switch (type) {
    case 'single_choice':
      return {
        label: locale === 'en' ? 'Single Choice' : '单选',
        className:
          'border-indigo-500/25 bg-indigo-500/8 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-300',
      };
    case 'multi_choice':
      return {
        label: locale === 'en' ? 'Multi Choice' : '多选',
        className:
          'border-violet-500/25 bg-violet-500/8 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/12 dark:text-violet-300',
      };
    case 'roman_combo':
      return {
        label: locale === 'en' ? 'Combo Choice' : '组合选',
        className:
          'border-violet-500/25 bg-violet-500/8 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/12 dark:text-violet-300',
      };
    case 'true_false':
      return {
        label: locale === 'en' ? 'True / False' : '判断',
        className:
          'border-sky-500/25 bg-sky-500/8 text-sky-700 dark:border-sky-400/30 dark:bg-sky-400/12 dark:text-sky-300',
      };
    case 'fill_blank':
      return {
        label: locale === 'en' ? 'Fill Blank' : '填空',
        className:
          'border-teal-500/25 bg-teal-500/8 text-teal-700 dark:border-teal-400/30 dark:bg-teal-400/12 dark:text-teal-300',
      };
    case 'code_trace':
      return {
        label: locale === 'en' ? 'Code Trace' : '代码追踪',
        className:
          'border-cyan-500/25 bg-cyan-500/8 text-cyan-700 dark:border-cyan-400/30 dark:bg-cyan-400/12 dark:text-cyan-300',
      };
    case 'short_answer':
      return {
        label: locale === 'en' ? 'Short Answer' : '简答',
        className:
          'border-orange-500/25 bg-orange-500/8 text-orange-700 dark:border-orange-400/30 dark:bg-orange-400/12 dark:text-orange-300',
      };
    case 'composite':
      return {
        label: locale === 'en' ? 'Composite' : '综合大题',
        className:
          'border-fuchsia-500/25 bg-fuchsia-500/8 text-fuchsia-700 dark:border-fuchsia-400/30 dark:bg-fuchsia-400/12 dark:text-fuchsia-300',
      };
  }
}

function formatWeakReasonSummaries(entry: WeakConceptEntry, locale: UiLocale): string[] {
  if (locale !== 'en') return entry.reasonSummaries;
  const summaries: string[] = [];

  if (entry.reasons.includes('ai_misconception')) {
    const firstTitle =
      entry.activeMisconceptionMemories[0]?.title ??
      entry.activeWeaknessSignals.find((s) => s.source === 'ai_misconception')?.reason;
    summaries.push(firstTitle ? `AI misconception: ${firstTitle}` : 'AI-flagged misconception');
  }

  if (entry.reasons.includes('ai_repeat_ask')) {
    summaries.push(
      entry.aiAskCount >= 2
        ? `Repeated AI questions (${entry.aiAskCount}×)`
        : 'AI follow-up sticking point',
    );
  }

  if (entry.reasons.includes('low_mastery')) {
    summaries.push(
      entry.masteryStatus === 'level_1' ? 'Mastery 1/5 (Unfamiliar)' : 'Mastery 2/5 (Weak)',
    );
  }

  if (entry.reasons.includes('unresolved_wrong')) {
    summaries.push(
      entry.unresolvedWrongCount > 0
        ? `${entry.unresolvedWrongCount} unresolved mistake(s)`
        : 'Linked to unresolved wrong item',
    );
  }

  const manualSignals = entry.activeWeaknessSignals.filter((s) => s.source === 'manual');
  if (manualSignals.length > 0) {
    summaries.push(`Manual weakness flag: ${manualSignals[0].reason}`);
  }

  return summaries;
}

function TagColorFilterRow({
  selectedColors,
  onChange,
  countsByColor,
  locale,
  testIdPrefix,
}: {
  selectedColors: readonly StudyColor[];
  onChange: (next: StudyColor[]) => void;
  countsByColor: Readonly<Record<StudyColor, number>>;
  locale: UiLocale;
  testIdPrefix: string;
}) {
  const isEn = locale === 'en';
  const toggleColor = (color: StudyColor) => {
    if (selectedColors.includes(color)) {
      onChange(selectedColors.filter((c) => c !== color));
    } else {
      onChange([...selectedColors, color]);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-testid={`${testIdPrefix}-all`}
        aria-pressed={selectedColors.length === 0}
        onClick={() => onChange([])}
        className={cn(
          'inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selectedColors.length === 0
            ? 'border-primary/50 bg-primary-soft/55 text-primary'
            : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
        )}
      >
        {isEn ? 'All' : '全部'}
      </button>
      {STUDY_COLORS.map((color) => {
        const active = selectedColors.includes(color);
        const count = countsByColor[color] ?? 0;
        const label = getStudyColorShortLabel(color, locale);
        return (
          <button
            key={color}
            type="button"
            data-testid={`${testIdPrefix}-${color}`}
            aria-pressed={active}
            onClick={() => toggleColor(color)}
            style={active ? getQuestionTagBadgeStyle(color) : undefined}
            className={cn(
              'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition-colors cursor-pointer',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'font-semibold'
                : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
            )}
          >
            <span
              aria-hidden="true"
              style={{ backgroundColor: `var(--flag-${color})` }}
              className="h-2 w-2 shrink-0 rounded-full"
            />
            <span>{label}</span>
            {count > 0 && (
              <span className="font-mono text-[10px] opacity-75 tabular-nums">
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ErrorNotebook() {
  const { locale, t, pickText } = useI18n();
  const {
    activeCourse,
    conceptProgress,
    wrongItems,
    fsrsCards,
    setConceptMastery,
    resolveConceptWeakness,
    toggleWrongResolved,
    openConceptDrawer,
    openAiTutor,
    openExportCenter,
    openQuestionDrawer,
    getActiveSessionMetrics,
    resetFocusSession,
    navigate,
    showToast,
  } = useStudy();

  const [sessionResolvedCount, setSessionResolvedCount] = useState(0);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [exitSnapshot, setExitSnapshot] = useState<{ activeSec: number; completedCount: number }>({
    activeSec: 0,
    completedCount: 0,
  });

  useEffect(() => {
    resetFocusSession();
    setSessionResolvedCount(0);
  }, [activeCourse.meta.id, resetFocusSession]);

  const [activeTab, setActiveTab] = useState<NotebookTab>('errors');
  const [selectedReasons, setSelectedReasons] = useState<WeakConceptReason[]>([]);
  const [errorsFilterOpen, setErrorsFilterOpen] = useState(false);
  const [weakFilterOpen, setWeakFilterOpen] = useState(false);
  const [errorDateFilter, setErrorDateFilter] = useState<DateRangeFilterState>(() => ({
    ...DEFAULT_DATE_RANGE_FILTER,
  }));
  const [errorSort, setErrorSort] = useState<ErrorSortMode>('recent');
  const [selectedDiffBands, setSelectedDiffBands] = useState<DifficultyBand[]>([]);
  const [selectedAssessTypes, setSelectedAssessTypes] = useState<AssessmentType[]>([]);
  const [selectedTagColors, setSelectedTagColors] = useState<StudyColor[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [weakDateFilter, setWeakDateFilter] = useState<DateRangeFilterState>(() => ({
    ...DEFAULT_DATE_RANGE_FILTER,
  }));
  const [weakSort, setWeakSort] = useState<WeakSortMode>('severity');
  const [selectedWeakTagColors, setSelectedWeakTagColors] = useState<StudyColor[]>([]);
  const [selectedWeakTagIds, setSelectedWeakTagIds] = useState<string[]>([]);
  const [aiMemories, setAiMemories] = useState<AiMemoryRecord[]>([]);

  const {
    tags: courseQuestionTags,
    loaded: questionTagsLoaded,
    getTagsForQuestion,
  } = useCourseQuestionTags(activeCourse.meta.id);

  // Keep AI memories strictly live for weak-concept aggregation
  useEffect(() => {
    let cancelled = false;
    const courseId = activeCourse.meta.id;

    const loadMemories = async () => {
      if (isLocalFileOnlyActive()) {
        const snap = getLastHydratedLocalSnapshot();
        if (!cancelled) {
          setAiMemories(
            (snap?.aiMemories ?? []).filter((m) => m.courseId === courseId),
          );
        }
        return;
      }
      try {
        const list = await listAiMemories(courseId);
        if (!cancelled) setAiMemories(list);
      } catch {
        if (!cancelled) setAiMemories([]);
      }
    };

    void loadMemories();

    const onChange = () => {
      void loadMemories();
    };
    window.addEventListener(AI_MEMORY_CHANGE_EVENT, onChange);
    window.addEventListener(AI_WORKSPACE_RELOAD_EVENT, onChange);
    window.addEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(AI_MEMORY_CHANGE_EVENT, onChange);
      window.removeEventListener(AI_WORKSPACE_RELOAD_EVENT, onChange);
      window.removeEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onChange);
    };
  }, [activeCourse.meta.id]);

  // Reset filters when switching course
  useEffect(() => {
    setSelectedReasons([]);
    setSelectedDiffBands([]);
    setSelectedAssessTypes([]);
    setSelectedTagColors([]);
    setSelectedTagIds([]);
    setSelectedWeakTagColors([]);
    setSelectedWeakTagIds([]);
    setErrorDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
    setWeakDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
  }, [activeCourse.meta.id]);

  const courseTagById = useMemo(() => {
    const map = new Map<string, QuestionTagRecord>();
    for (const tag of courseQuestionTags) {
      map.set(tag.id, tag);
    }
    return map;
  }, [courseQuestionTags]);

  // Prune any selected tag IDs that were permanently deleted from the course
  useEffect(() => {
    if (!questionTagsLoaded) return;
    setSelectedTagIds((prev) => {
      const next = prev.filter((id) => courseTagById.has(id));
      return next.length === prev.length ? prev : next;
    });
    setSelectedWeakTagIds((prev) => {
      const next = prev.filter((id) => courseTagById.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [questionTagsLoaded, courseTagById]);

  const conceptOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const mod of activeCourse.modules) {
      for (const cid of mod.conceptIds) {
        if (!map.has(cid)) map.set(cid, idx++);
      }
    }
    return map;
  }, [activeCourse.modules]);

  const questionLookup = useMemo(() => {
    const map = new Map<
      string,
      { examId: string; examTitle: string; question: CompiledQuestion; order: number }
    >();
    let order = 0;
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        map.set(`${exam.id}:${q.id}`, {
          examId: exam.id,
          examTitle: exam.title,
          question: q,
          order: order++,
        });
      }
    }
    return map;
  }, [activeCourse.exams]);

  const activeItems = useMemo(() => wrongItems.filter((w) => !w.resolved), [wrongItems]);
  const resolvedItems = useMemo(() => wrongItems.filter((w) => w.resolved), [wrongItems]);

  const availableAssessTypes = useMemo(() => {
    const counts = new Map<AssessmentType, number>();
    for (const item of activeItems) {
      const q = questionLookup.get(`${item.examId}:${item.questionId}`)?.question;
      if (q?.assessmentType) {
        counts.set(q.assessmentType, (counts.get(q.assessmentType) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
  }, [activeItems, questionLookup]);

  const hasErrorDifficulty = useMemo(
    () =>
      activeItems.some((item) => {
        const q = questionLookup.get(`${item.examId}:${item.questionId}`)?.question;
        return q?.difficultyScore !== undefined;
      }),
    [activeItems, questionLookup],
  );

  const errorTagColorCounts = useMemo<Record<StudyColor, number>>(() => {
    const counts: Record<StudyColor, number> = {
      red: 0,
      yellow: 0,
      green: 0,
      blue: 0,
      purple: 0,
    };
    for (const item of activeItems) {
      const tags = getTagsForQuestion(item.examId, item.questionId);
      if (tags.length === 0) continue;
      const seenColors = new Set<StudyColor>();
      for (const tag of tags) {
        if (!seenColors.has(tag.color)) {
          seenColors.add(tag.color);
          counts[tag.color] += 1;
        }
      }
    }
    return counts;
  }, [activeItems, getTagsForQuestion]);

  const errorComboboxTags = useMemo<RegisteredTagOption[]>(() => {
    const scopedCounts = new Map<string, number>();
    for (const item of wrongItems) {
      const tags = getTagsForQuestion(item.examId, item.questionId);
      for (const tag of tags) {
        scopedCounts.set(tag.id, (scopedCounts.get(tag.id) ?? 0) + 1);
      }
    }
    return courseQuestionTags
      .filter((tag) => tag.usageCount > 0)
      .map((tag) => ({
        ...tag,
        scopedCount: scopedCounts.get(tag.id) ?? 0,
      }));
  }, [courseQuestionTags, wrongItems, getTagsForQuestion]);

  const filteredActiveItems = useMemo(() => {
    const diffSet = selectedDiffBands.length > 0 ? new Set(selectedDiffBands) : null;
    const typeSet = selectedAssessTypes.length > 0 ? new Set(selectedAssessTypes) : null;
    const colorSet = selectedTagColors.length > 0 ? new Set(selectedTagColors) : null;
    const tagIdSet = selectedTagIds.length > 0 ? new Set(selectedTagIds) : null;
    const matched = activeItems.filter((item) => {
      if (!matchesDateRange(item.lastTriggeredAt, errorDateFilter)) return false;
      const q = questionLookup.get(`${item.examId}:${item.questionId}`)?.question;
      if (diffSet) {
        if (!q || q.difficultyScore === undefined) return false;
        if (!diffSet.has(getDifficultyBand(q.difficultyScore))) return false;
      }
      if (typeSet) {
        if (!q || !q.assessmentType || !typeSet.has(q.assessmentType)) return false;
      }
      if (colorSet || tagIdSet) {
        const itemTags = getTagsForQuestion(item.examId, item.questionId);
        if (colorSet && !itemTags.some((tag) => colorSet.has(tag.color))) return false;
        if (tagIdSet && !itemTags.some((tag) => tagIdSet.has(tag.id))) return false;
      }
      return true;
    });
    return [...matched].sort((a, b) => {
      if (errorSort === 'recent') {
        return compareOptionalTimestamps(a.lastTriggeredAt, b.lastTriggeredAt, 'desc');
      }
      if (errorSort === 'oldest') {
        return compareOptionalTimestamps(
          a.firstTriggeredAt ?? a.lastTriggeredAt,
          b.firstTriggeredAt ?? b.lastTriggeredAt,
          'asc',
        );
      }
      if (errorSort === 'most_wrong') {
        if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
        return compareOptionalTimestamps(a.lastTriggeredAt, b.lastTriggeredAt, 'desc');
      }
      const oa =
        a.conceptIds.length > 0
          ? Math.min(...a.conceptIds.map((c) => conceptOrderMap.get(c) ?? 9999))
          : (questionLookup.get(`${a.examId}:${a.questionId}`)?.order ?? 9999);
      const ob =
        b.conceptIds.length > 0
          ? Math.min(...b.conceptIds.map((c) => conceptOrderMap.get(c) ?? 9999))
          : (questionLookup.get(`${b.examId}:${b.questionId}`)?.order ?? 9999);
      if (oa !== ob) return oa - ob;
      return compareOptionalTimestamps(a.lastTriggeredAt, b.lastTriggeredAt, 'desc');
    });
  }, [
    activeItems,
    errorDateFilter,
    errorSort,
    conceptOrderMap,
    questionLookup,
    selectedDiffBands,
    selectedAssessTypes,
    selectedTagColors,
    selectedTagIds,
    getTagsForQuestion,
  ]);

  const filteredResolvedItems = useMemo(() => {
    const colorSet = selectedTagColors.length > 0 ? new Set(selectedTagColors) : null;
    const tagIdSet = selectedTagIds.length > 0 ? new Set(selectedTagIds) : null;
    return resolvedItems
      .filter((item) => {
        if (!matchesDateRange(item.resolvedAt ?? item.lastTriggeredAt, errorDateFilter)) {
          return false;
        }
        if (colorSet || tagIdSet) {
          const itemTags = getTagsForQuestion(item.examId, item.questionId);
          if (colorSet && !itemTags.some((tag) => colorSet.has(tag.color))) return false;
          if (tagIdSet && !itemTags.some((tag) => tagIdSet.has(tag.id))) return false;
        }
        return true;
      })
      .sort((a, b) =>
        compareOptionalTimestamps(
          a.resolvedAt ?? a.lastTriggeredAt,
          b.resolvedAt ?? b.lastTriggeredAt,
          'desc',
        ),
      );
  }, [
    resolvedItems,
    errorDateFilter,
    selectedTagColors,
    selectedTagIds,
    getTagsForQuestion,
  ]);

  const weakAggregation = useMemo(
    () =>
      aggregateWeakConcepts(activeCourse, {
        conceptProgress,
        wrongItems,
        aiMemories,
        fsrsCards,
      }),
    [activeCourse, conceptProgress, wrongItems, aiMemories, fsrsCards],
  );

  const tagsByConceptId = useMemo(() => {
    const map = new Map<string, QuestionTagRecord[]>();
    const addTagsToConcept = (conceptId: string, tags: readonly QuestionTagRecord[]) => {
      if (tags.length === 0) return;
      let list = map.get(conceptId);
      if (!list) {
        list = [];
        map.set(conceptId, list);
      }
      for (const tag of tags) {
        if (!list.some((existing) => existing.id === tag.id)) {
          list.push(tag);
        }
      }
    };
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        const qTags = getTagsForQuestion(exam.id, q.id);
        if (qTags.length === 0) continue;
        for (const cid of q.conceptIds) {
          addTagsToConcept(cid, qTags);
        }
      }
    }
    for (const item of wrongItems) {
      const qTags = getTagsForQuestion(item.examId, item.questionId);
      if (qTags.length === 0) continue;
      for (const cid of item.conceptIds) {
        addTagsToConcept(cid, qTags);
      }
    }
    return map;
  }, [activeCourse.exams, wrongItems, getTagsForQuestion]);

  const weakTagColorCounts = useMemo<Record<StudyColor, number>>(() => {
    const counts: Record<StudyColor, number> = {
      red: 0,
      yellow: 0,
      green: 0,
      blue: 0,
      purple: 0,
    };
    for (const entry of weakAggregation.entries) {
      const tags = tagsByConceptId.get(entry.conceptId);
      if (!tags || tags.length === 0) continue;
      const seen = new Set<StudyColor>();
      for (const tag of tags) {
        if (!seen.has(tag.color)) {
          seen.add(tag.color);
          counts[tag.color] += 1;
        }
      }
    }
    return counts;
  }, [weakAggregation.entries, tagsByConceptId]);

  const weakComboboxTags = useMemo<RegisteredTagOption[]>(() => {
    const scopedCounts = new Map<string, number>();
    for (const entry of weakAggregation.entries) {
      const tags = tagsByConceptId.get(entry.conceptId);
      if (!tags) continue;
      for (const tag of tags) {
        scopedCounts.set(tag.id, (scopedCounts.get(tag.id) ?? 0) + 1);
      }
    }
    return courseQuestionTags
      .filter((tag) => tag.usageCount > 0)
      .map((tag) => ({
        ...tag,
        scopedCount: scopedCounts.get(tag.id) ?? 0,
      }));
  }, [courseQuestionTags, weakAggregation.entries, tagsByConceptId]);

  const filteredWeakEntries = useMemo(() => {
    const reasonSet = selectedReasons.length > 0 ? new Set(selectedReasons) : null;
    const colorSet =
      selectedWeakTagColors.length > 0 ? new Set(selectedWeakTagColors) : null;
    const tagIdSet = selectedWeakTagIds.length > 0 ? new Set(selectedWeakTagIds) : null;
    const matched = weakAggregation.entries.filter((entry) => {
      if (reasonSet && !entry.reasons.some((r) => reasonSet.has(r))) return false;
      if (!matchesDateRange(entry.latestSignalAt, weakDateFilter)) return false;
      if (colorSet || tagIdSet) {
        const entryTags = tagsByConceptId.get(entry.conceptId) ?? [];
        if (colorSet && !entryTags.some((tag) => colorSet.has(tag.color))) return false;
        if (tagIdSet && !entryTags.some((tag) => tagIdSet.has(tag.id))) return false;
      }
      return true;
    });
    return [...matched].sort((a, b) => {
      if (weakSort === 'recent') {
        const diff = compareOptionalTimestamps(a.latestSignalAt, b.latestSignalAt, 'desc');
        return diff !== 0 ? diff : b.severityScore - a.severityScore;
      }
      if (weakSort === 'oldest') {
        const diff = compareOptionalTimestamps(a.latestSignalAt, b.latestSignalAt, 'asc');
        return diff !== 0 ? diff : b.severityScore - a.severityScore;
      }
      if (weakSort === 'lowest_mastery') {
        const sa = a.masteryScore === 0 ? 6 : a.masteryScore;
        const sb = b.masteryScore === 0 ? 6 : b.masteryScore;
        if (sa !== sb) return sa - sb;
        return b.severityScore - a.severityScore;
      }
      return b.severityScore - a.severityScore;
    });
  }, [
    weakAggregation.entries,
    selectedReasons,
    weakDateFilter,
    weakSort,
    selectedWeakTagColors,
    selectedWeakTagIds,
    tagsByConceptId,
  ]);

  const toggleReasonFilter = (reason: WeakConceptReason, checked: boolean) => {
    setSelectedReasons((prev) =>
      checked
        ? prev.includes(reason)
          ? prev
          : [...prev, reason]
        : prev.filter((r) => r !== reason),
    );
  };

  const launchWrongDrill = () => {
    const sourceItems = filteredActiveItems;
    const qs: CompiledQuestion[] = [];
    for (const item of sourceItems) {
      const found = questionLookup.get(`${item.examId}:${item.questionId}`);
      if (found) qs.push(found.question);
    }
    if (qs.length === 0) return;
    navigate({
      view: 'exam',
      examId: sourceItems[0].examId,
      customTitle:
        locale === 'en'
          ? `Wrong Items Interleaved Drill (${qs.length} Qs)`
          : `错题本专项穿插重刷 (${qs.length} 题)`,
      customQuestions: qs,
    });
  };

  const launchAiDrillFromErrors = () => {
    const sourceItems = filteredActiveItems;
    if (sourceItems.length === 0) return;
    const wrongItemIds = sourceItems.map((w) => w.id);
    const conceptIds = Array.from(new Set(sourceItems.flatMap((w) => w.conceptIds)));
    const focusTypes =
      selectedAssessTypes.length > 0
        ? selectedAssessTypes
        : availableAssessTypes.slice(0, 2).map((t) => t.type);
    const focusTypeClause =
      focusTypes.length > 0
        ? locale === 'en'
          ? ` Focus specifically on these weak assessment types: ${focusTypes.map((t) => getAssessmentTypeLabel(t, 'en')).join(', ')}.`
          : ` 请重点针对以下薄弱考察类型命题：${focusTypes.map((t) => getAssessmentTypeLabel(t, 'zh-CN')).join('、')}。`
        : '';
    const focusDiffClause =
      selectedDiffBands.length > 0
        ? locale === 'en'
          ? ` Target difficulty band(s): ${selectedDiffBands.map((b) => DIFFICULTY_BAND_META[b].rangeLabel).join(', ')}.`
          : ` 目标难度分档：${selectedDiffBands.map((b) => `${DIFFICULTY_BAND_META[b].rangeLabel} ${DIFFICULTY_BAND_META[b].labelZh}`).join('、')}。`
        : '';
    openAiTutor({
      wrongItemIds,
      conceptIds,
      promptModeId: 'drill_from_errors',
      sourceLabel: locale === 'en' ? 'Targeted Variant Drill' : '薄弱考察类型定向补题',
      promptPreset:
        locale === 'en'
          ? `Based on my current wrong items and weak concepts, generate 5 high-quality variant practice questions (do not copy the original stems verbatim; present the questions first, then include item-by-item explanations and common-pitfall comparisons at the end).${focusTypeClause}${focusDiffClause}`
          : `请基于我当前的错题记录与薄弱知识点，为我针对性补充 5 道高质量变式练习题（不照搬原题干，先出题再在文末附逐项解析与易错点对照）。${focusTypeClause}${focusDiffClause}`,
      autoSubmit: true,
    });
  };

  const activeErrorListView = useListView({
    items: filteredActiveItems,
    initialPageSize: 10,
  });
  const weakConceptListView = useListView({
    items: filteredWeakEntries,
    initialPageSize: 10,
  });

  const launchFocusedWeakFlashcards = () => {
    const targetIds = (
      filteredWeakEntries.length > 0 ? filteredWeakEntries : weakAggregation.entries
    ).map((e) => e.conceptId);
    if (targetIds.length === 0) {
      navigate({ view: 'flashcards' });
      return;
    }
    navigate({
      view: 'flashcards',
      conceptIds: targetIds,
      scopeLabel:
        locale === 'en'
          ? `Weak Concepts Targeted Drill (${targetIds.length} items)`
          : `薄弱知识点定向强化 (${targetIds.length} 项)`,
    });
  };

  const errorNotebookTabGuides = useMemo<Record<NotebookTab, TabScopedInfoGuide>>(
    () =>
      locale === 'en'
        ? {
            errors: {
              tabLabel: 'Wrong Items',
              what: 'Gathers every missed or low-confidence ("guessed") question from mock exams and drills, keeping resolved items archived at the bottom.',
              outcome:
                'Turns scattered mistakes into a clear zero-out checklist so repeat errors and fragile lucky guesses are systematically eliminated before exam day.',
              how: [
                'Filter by date, difficulty band, or assessment type and sort by "Most missed first" to lock onto repeat pitfalls.',
                'Click "Retry" on any card to practice and verify the explanation inside the side drawer without losing your scroll position.',
                'Mark mastered questions resolved, or launch an interleaved drill / AI variant quiz directly from the top-right buttons.',
              ],
              tips: [
                'High-frequency mistakes ("Repeat Miss ×N") and guessed items are anchored at the top-left of every card for instant scanning.',
              ],
            },
            weak_concepts: {
              tabLabel: 'Weak Concepts',
              what: 'Fuses low mastery ratings, unresolved wrong items, AI-identified misconceptions, and repeated tutor questions into one severity-ranked weakness ledger.',
              outcome:
                'Pinpoints the highest-leverage conceptual gaps so your limited pre-exam study time goes straight to concepts that move your score the most.',
              how: [
                'Filter by weakness cause (AI Misconception, Wrong Item Link, Repeated Questions, or Low Mastery) or recency.',
                'Update 1–5 mastery ratings directly on each card, open the concept card in the drawer, or launch AI Targeted Coaching.',
                'Click "Targeted Flashcard Drill" in the top-right to send all matching weak concepts straight into a focused recall session.',
              ],
              tips: [
                'Click "Mark Resolved" on a concept card once the underlying confusion is cleared to keep your active queue crisp.',
              ],
            },
          }
        : {
            errors: {
              tabLabel: '错题本',
              what: '自动汇总历次练习与模拟考中答错或标记「蒙对/犹豫」的未攻克题目，并在底部保留已攻克归档。',
              outcome:
                '把零散错题聚合成可逐题清零的靶向清单，帮你彻底消除同一坑位反复丢分和“蒙对虚高”隐患。',
              how: [
                '通过顶部无边界筛选栏按时间、难度档与考察类型收窄范围，切到「错题次数最多」优先锁定高频顽固错题。',
                '点击单题右侧「去重做」在侧边抽屉就地演练与核对参考解析，无需跳离当前列表位。',
                '确认彻底掌握后点「标为已攻克」归档，或点右上角一键打包重刷 / 让 AI 生成变式补题。',
              ],
              tips: [
                '每张错题卡左上首位优先显示「高频错 ×N / 未攻克 / 蒙对」紧急状态，紧随其后为彩色题型标签，一眼分辨优先级。',
              ],
            },
            weak_concepts: {
              tabLabel: '薄弱知识点本',
              what: '融合低熟练度自评、未攻克错题关联、AI 盲区记忆与高频追问，按综合严重度自动排列全课薄弱知识点。',
              outcome:
                '一眼锁定考前最值得优先补洞的核心概念，把有限复习时间精准投入提分杠杆最高的盲区。',
              how: [
                '使用筛选栏按薄弱归因（AI 盲区、错题关联、高频追问、低熟练度）或触发时间收窄目标队列。',
                '直接在卡片右上角更新 1–5 分熟练度，或点击「查看知识卡」「AI 靶向攻克」深入拆解误区。',
                '点击右上角「定向闪卡强化」将当前筛选出的薄弱知识点一键送入沉浸闪卡集中抽背。',
              ],
              tips: [
                '彻底攻克某个薄弱点后可点击「标为已攻克」清除薄弱信号，保持待补洞清单清爽聚焦。',
              ],
            },
          },
    [locale],
  );

  return (
    <>
      <SupportiveExitDialog
        open={exitDialogOpen}
        onOpenChange={setExitDialogOpen}
        context="errors"
        activeSec={exitSnapshot.activeSec}
        completedCount={exitSnapshot.completedCount}
        remainingCount={activeItems.length}
        onContinue={() => setExitDialogOpen(false)}
        onConfirmExit={() => navigate({ view: 'dashboard' })}
      />
      <PageSheet className="mb-12">
      {/* Cohesive Top Intake Control Flow: Header -> Tabs -> Borderless Filter Bar -> List */}
      <div data-testid="errors-intake-flow" className="space-y-3">
      <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-sem-core">
            <span className="inline-flex items-center gap-1.5">
              <AlertOctagon className="h-4 w-4" strokeWidth={1.75} />
              {locale === 'en'
                ? 'Smart Error & Weak-Concept Mastery Hub'
                : '智能错题与薄弱知识点攻克中心'}
            </span>
            <StudyFocusTimerBadge
              scene="errors"
              tooltipAlign="left"
              data-testid="errors-focus-timer-badge"
            />
            <button
              type="button"
              data-testid="errors-back-overview-btn"
              onClick={() => {
                const metrics = getActiveSessionMetrics();
                if (
                  !shouldPromptSupportiveExit({
                    activeSec: metrics.activeSec,
                    completedCount: sessionResolvedCount,
                  })
                ) {
                  navigate({ view: 'dashboard' });
                  return;
                }
                setExitSnapshot({
                  activeSec: metrics.activeSec,
                  completedCount: sessionResolvedCount,
                });
                setExitDialogOpen(true);
              }}
              className="inline-flex h-6 items-center gap-1 rounded-full border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{locale === 'en' ? 'Overview' : '返回总览'}</span>
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{t('errors.title')}</h1>
            <PageInfoButton
              data-testid="errors-info-btn"
              title={t('errors.title')}
              tabGuides={errorNotebookTabGuides}
              activeTabKey={activeTab}
              summary={
                locale === 'en'
                  ? 'Aggregates missed or low-confidence exam questions alongside weak concepts derived from mastery ratings, mistakes, and AI tutor insights.'
                  : '自动聚合模拟卷中答错/蒙对的错题记录，以及由低熟练度、错题关联与 AI 助教盲区汇总而成的薄弱知识点队列。'
              }
              steps={
                locale === 'en'
                  ? [
                      'Click "Retry" on any wrong item to practice right inside the side drawer without losing your list position.',
                      'Filter by date, difficulty, assessment type, or weakness cause inside the unified inline filter bar.',
                      'Mark mastered items resolved or launch a focused flashcard/exam drill for all remaining weak spots.',
                    ]
                  : [
                      '点击任意错题的「去重做」在右侧抽屉直接演练与核对答案，无需跳离错题列表。',
                      '通过页内折叠筛选栏按时间、难度档、考察类型或薄弱归因精准收窄范围。',
                      '攻克后可标记「已攻克」归档，或一键打包全部未攻克项发起专项重刷与闪卡强化。',
                    ]
              }
            />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {activeTab === 'errors'
              ? locale === 'en'
                ? 'Automatically gathers missed and low-confidence ("guessed") mock exam questions for one-click interleaved drills or AI variant practice.'
                : '自动汇总模拟卷中答错以及标记为「蒙的」的题目，支持一键打包穿插重刷或交由 AI 变式补题。'
              : locale === 'en'
                ? 'Fuses AI misconception memories, repeated questions, low mastery ratings, and unresolved mistakes to pinpoint your highest-impact weak concepts.'
                : '自动融合 AI 盲区记忆、高频追问、低熟练度评分与未攻克错题，精准定位考前最值得投入的薄弱知识点。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'errors' ? (
            <>
              {filteredActiveItems.length > 0 && (
                <>
                  <Button
                    variant="outline"
                    data-testid="error-ai-drill-btn"
                    onClick={launchAiDrillFromErrors}
                  >
                    <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                    {locale === 'en' ? 'AI Variant Drill' : 'AI 基于错题补充出题'}
                  </Button>
                  <Button variant="default" onClick={launchWrongDrill}>
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                    {t('errors.practiceWrong')} ({filteredActiveItems.length})
                  </Button>
                </>
              )}
              {wrongItems.length > 0 && (
                <Button
                  variant="outline"
                  data-testid="error-export-ai-btn"
                  onClick={() => openExportCenter('ai_pack')}
                >
                  <Download className="h-4 w-4" strokeWidth={1.75} />
                  {locale === 'en' ? 'Export Errors for AI' : '导出错题给外部 AI'}
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => openExportCenter('ai_pack')}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                {locale === 'en' ? 'Export Weaknesses for AI' : '导出薄弱点给外部 AI'}
              </Button>
              <Button
                variant="default"
                data-testid="weak-concepts-fsrs-cta"
                disabled={weakAggregation.totalCount === 0}
                onClick={launchFocusedWeakFlashcards}
              >
                <Layers className="h-4 w-4" strokeWidth={1.75} />
                {locale === 'en' ? 'Targeted Flashcard Drill' : '定向闪卡强化'}
                {filteredWeakEntries.length > 0 ? ` (${filteredWeakEntries.length})` : ''}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Dual-Tab Workspace Switcher */}
      <UnderlineTabs<NotebookTab>
        items={[
          {
            id: 'errors',
            label: locale === 'en' ? 'Wrong Items' : '错题本',
            icon: <AlertOctagon className="h-3.5 w-3.5" strokeWidth={1.75} />,
            badge: (
              <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {activeItems.length}
              </span>
            ),
            'data-testid': 'tab-error-items',
          },
          {
            id: 'weak_concepts',
            label: locale === 'en' ? 'Weak Concepts' : '薄弱知识点本',
            icon: <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} />,
            badge: (
              <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {weakAggregation.totalCount}
              </span>
            ),
            'data-testid': 'tab-weak-concepts',
          },
        ]}
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel={
          locale === 'en'
            ? 'Switch between Wrong Items and Weak Concepts'
            : '错题本与薄弱知识点本切换'
        }
        data-testid="error-notebook-tabs"
        size="md"
      />
      </div>

      {/* TAB 1: Wrong Items */}
      {activeTab === 'errors' && (
        wrongItems.length === 0 ? (
          <div className="rounded-xl border border-border/75 bg-surface-subtle/25 py-12 px-4 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
            <h2 className="text-base font-semibold">{t('errors.emptyAll')}</h2>
            <p className="text-sm text-muted-foreground">
              {locale === 'en'
                ? 'Complete a practice quiz or full mock exam — any missed or "guessed" questions will automatically appear here.'
                : '去完成一套随堂练习或全真模考吧！答错或标记「蒙的」的题目都会自动归档到这里。'}
            </p>
            {activeCourse.exams[0] && (
              <Button
                variant="soft"
                onClick={() => navigate({ view: 'exam', examId: activeCourse.exams[0].id })}
              >
                {locale === 'en' ? 'Go to Practice Exam' : '前往模拟练习卷'}
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {(() => {
              const errorDateActive = isDateRangeActive(errorDateFilter);
              const hiddenErrorFacets =
                (selectedDiffBands.length > 0 ? 1 : 0) +
                (selectedAssessTypes.length > 0 ? 1 : 0) +
                selectedTagColors.length +
                selectedTagIds.length;
              const totalErrorFacets = hiddenErrorFacets + (errorDateActive ? 1 : 0);
              const resetAllErrorFilters = () => {
                setSelectedDiffBands([]);
                setSelectedAssessTypes([]);
                setSelectedTagColors([]);
                setSelectedTagIds([]);
                setErrorDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
              };
              const datePresets: Array<{ id: DateRangePreset; zh: string; en: string }> = [
                { id: 'all', zh: '全部时间', en: 'All time' },
                { id: 'today', zh: '今天', en: 'Today' },
                { id: '7d', zh: '近 7 天', en: '7 days' },
                { id: '30d', zh: '近 30 天', en: '30 days' },
                { id: 'custom', zh: '自定义', en: 'Custom' },
              ];
              const hasActiveErrorChips =
                selectedDiffBands.length > 0 ||
                selectedAssessTypes.length > 0 ||
                selectedTagColors.length > 0 ||
                selectedTagIds.length > 0;
              return (
                <InlineCollapsibleFilterBar
                  surface="flat"
                  open={errorsFilterOpen}
                  onOpenChange={setErrorsFilterOpen}
                  ariaLabel={locale === 'en' ? 'Wrong items filter bar' : '错题筛选栏'}
                  data-testid="errors-inline-filter-bar"
                  panelTestId="errors-taxonomy-filter-bar"
                  triggerTestId="errors-filter-trigger"
                  resetTestId="errors-reset-all-filters-btn"
                  triggerLabel={locale === 'en' ? 'Tags & filters' : '标签与筛选'}
                  expandedTriggerLabel={locale === 'en' ? 'Collapse' : '收起筛选'}
                  hiddenActiveCount={hiddenErrorFacets}
                  totalActiveCount={totalErrorFacets}
                  onReset={resetAllErrorFilters}
                  resetLabel={locale === 'en' ? 'Reset filters' : '重置筛选'}
                  summary={
                    errorDateActive || hiddenErrorFacets > 0
                      ? locale === 'en'
                        ? `${filteredActiveItems.length} / ${activeItems.length}`
                        : `命中 ${filteredActiveItems.length} / ${activeItems.length}`
                      : locale === 'en'
                        ? `${activeItems.length} items`
                        : `共 ${activeItems.length} 题`
                  }
                  collapsedBar={
                    <div className="flex flex-wrap items-center gap-2">
                      <UnifiedSelect<DateRangePreset>
                        data-testid="errors-date-bar-preset"
                        size="xs"
                        ariaLabel={locale === 'en' ? 'Date range' : '日期范围'}
                        leadingIcon={<Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        value={errorDateFilter.preset}
                        onChange={(preset) => {
                          setErrorDateFilter(
                            preset === 'all'
                              ? { ...DEFAULT_DATE_RANGE_FILTER }
                              : { ...errorDateFilter, preset },
                          );
                        }}
                        minPopoverWidth={136}
                        triggerClassName={cn(
                          'font-medium',
                          errorDateActive
                            ? 'border-primary/45 bg-primary-soft/45 text-primary'
                            : 'bg-surface hover:bg-surface-subtle',
                        )}
                        options={datePresets.map((p) => ({
                          value: p.id,
                          label: locale === 'en' ? p.en : p.zh,
                        }))}
                      />

                      {errorDateFilter.preset === 'custom' && (
                        <div className="inline-flex flex-wrap items-center gap-1.5">
                          <UnifiedDateTimePicker
                            mode="date"
                            size="sm"
                            ariaLabel={locale === 'en' ? 'Start date' : '开始日期'}
                            placeholder={locale === 'en' ? 'Start date' : '开始日期'}
                            data-testid="errors-date-bar-from"
                            value={errorDateFilter.fromDate}
                            maxDate={errorDateFilter.toDate || undefined}
                            onChange={(next) =>
                              setErrorDateFilter({
                                preset: 'custom',
                                fromDate: next,
                                toDate: errorDateFilter.toDate,
                              })
                            }
                            className="w-[152px]"
                          />
                          <span className="text-muted-foreground">—</span>
                          <UnifiedDateTimePicker
                            mode="date"
                            size="sm"
                            ariaLabel={locale === 'en' ? 'End date' : '结束日期'}
                            placeholder={locale === 'en' ? 'End date' : '结束日期'}
                            data-testid="errors-date-bar-to"
                            value={errorDateFilter.toDate}
                            minDate={errorDateFilter.fromDate || undefined}
                            onChange={(next) =>
                              setErrorDateFilter({
                                preset: 'custom',
                                fromDate: errorDateFilter.fromDate,
                                toDate: next,
                              })
                            }
                            className="w-[152px]"
                          />
                        </div>
                      )}

                      <UnifiedSelect<ErrorSortMode>
                        data-testid="errors-date-bar-sort"
                        size="xs"
                        ariaLabel={locale === 'en' ? 'Sort errors' : '错题排序'}
                        leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        value={errorSort}
                        onChange={setErrorSort}
                        minPopoverWidth={148}
                        triggerClassName="bg-surface-subtle/45 font-medium hover:bg-surface-subtle"
                        options={ERROR_SORT_OPTIONS.map((opt) => ({
                          value: opt.value,
                          label: locale === 'en' ? opt.labelEn : opt.labelZh,
                        }))}
                      />
                    </div>
                  }
                  activeChipsBar={
                    hasActiveErrorChips ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedTagColors.map((color) => (
                          <span
                            key={`color-${color}`}
                            style={getQuestionTagBadgeStyle(color)}
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                          >
                            <span
                              aria-hidden="true"
                              style={{ backgroundColor: `var(--flag-${color})` }}
                              className="h-1.5 w-1.5 rounded-full"
                            />
                            <span>
                              {locale === 'en'
                                ? `${getStudyColorShortLabel(color, locale)} tag`
                                : `${getStudyColorShortLabel(color, locale)}色标签`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedTagColors((prev) => prev.filter((c) => c !== color))
                              }
                              className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
                            >
                              <X className="h-2.5 w-2.5" strokeWidth={2} />
                            </button>
                          </span>
                        ))}
                        {selectedTagIds.map((tagId) => {
                          const tag = courseTagById.get(tagId);
                          if (!tag) return null;
                          return (
                            <span
                              key={`tag-${tagId}`}
                              style={getQuestionTagBadgeStyle(tag.color)}
                              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                            >
                              <span
                                aria-hidden="true"
                                style={{ backgroundColor: `var(--flag-${tag.color})` }}
                                className="h-1.5 w-1.5 rounded-full"
                              />
                              <span>{tag.label}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedTagIds((prev) => prev.filter((id) => id !== tagId))
                                }
                                className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
                              >
                                <X className="h-2.5 w-2.5" strokeWidth={2} />
                              </button>
                            </span>
                          );
                        })}
                        {selectedDiffBands.map((band) => {
                          const meta = DIFFICULTY_BAND_META[band];
                          return (
                            <span
                              key={band}
                              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/35 px-2 py-0.5 text-[11px] font-medium text-primary"
                            >
                              <span>
                                {meta.rangeLabel} {locale === 'en' ? meta.labelEn : meta.labelZh}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedDiffBands((prev) => prev.filter((b) => b !== band))
                                }
                                className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/15 cursor-pointer"
                              >
                                <X className="h-2.5 w-2.5" strokeWidth={2} />
                              </button>
                            </span>
                          );
                        })}
                        {selectedAssessTypes.map((type) => (
                          <span
                            key={type}
                            className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/35 px-2 py-0.5 text-[11px] font-medium text-primary"
                          >
                            <span>{getAssessmentTypeShort(type, locale)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAssessTypes((prev) => prev.filter((t) => t !== type))
                              }
                              className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/15 cursor-pointer"
                            >
                              <X className="h-2.5 w-2.5" strokeWidth={2} />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : undefined
                  }
                >
                  <FilterSection
                    first
                    title={locale === 'en' ? 'Tag Color' : '标签颜色'}
                  >
                    <TagColorFilterRow
                      selectedColors={selectedTagColors}
                      onChange={setSelectedTagColors}
                      countsByColor={errorTagColorCounts}
                      locale={locale}
                      testIdPrefix="errors-tag-color"
                    />
                  </FilterSection>

                  <FilterSection
                    title={locale === 'en' ? 'Question Tags' : '指定题目标签'}
                  >
                    <QuestionTagFilterCombobox
                      tags={errorComboboxTags}
                      selectedTagIds={selectedTagIds}
                      onChange={setSelectedTagIds}
                      locale={locale}
                      compact
                      data-testid="errors-tag-combobox"
                    />
                  </FilterSection>

                  {hasErrorDifficulty && (
                    <FilterSection
                      title={locale === 'en' ? 'Difficulty Band' : '难度档'}
                    >
                      {DIFFICULTY_BAND_ORDER.map((band) => {
                        const meta = DIFFICULTY_BAND_META[band];
                        return (
                          <FilterCheckbox
                            key={band}
                            data-testid={`errors-diff-${band}`}
                            checked={selectedDiffBands.includes(band)}
                            onChange={(checked) =>
                              setSelectedDiffBands((prev) =>
                                checked
                                  ? Array.from(new Set([...prev, band]))
                                  : prev.filter((b) => b !== band),
                              )
                            }
                            label={`${meta.rangeLabel} ${locale === 'en' ? meta.labelEn : meta.labelZh}`}
                            size="sm"
                          />
                        );
                      })}
                    </FilterSection>
                  )}

                  {availableAssessTypes.length > 0 && (
                    <FilterSection
                      title={locale === 'en' ? 'Assessment Type' : '考察类型'}
                    >
                      {availableAssessTypes.map(({ type, count }) => (
                        <FilterCheckbox
                          key={type}
                          data-testid={`errors-type-${type}`}
                          checked={selectedAssessTypes.includes(type)}
                          onChange={(checked) =>
                            setSelectedAssessTypes((prev) =>
                              checked
                                ? Array.from(new Set([...prev, type]))
                                : prev.filter((t) => t !== type),
                            )
                          }
                          label={getAssessmentTypeShort(type, locale)}
                          count={count}
                          size="sm"
                        />
                      ))}
                    </FilterSection>
                  )}
                </InlineCollapsibleFilterBar>
              );
            })()}

            {filteredActiveItems.length === 0 &&
            (isDateRangeActive(errorDateFilter) ||
              selectedDiffBands.length > 0 ||
              selectedAssessTypes.length > 0 ||
              selectedTagColors.length > 0 ||
              selectedTagIds.length > 0) ? (
              <div
                data-testid="errors-filtered-empty-state"
                className="rounded-xl border border-border/75 bg-surface-subtle/25 py-10 px-4 text-center space-y-2.5"
              >
                <p className="text-sm font-medium text-foreground">
                  {locale === 'en'
                    ? 'No unresolved wrong items match the active filters'
                    : '当前筛选条件下没有未攻克的错题记录'}
                </p>
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="errors-empty-reset-btn"
                  onClick={() => {
                    setErrorDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
                    setSelectedDiffBands([]);
                    setSelectedAssessTypes([]);
                    setSelectedTagColors([]);
                    setSelectedTagIds([]);
                  }}
                >
                  {locale === 'en' ? 'Reset filters' : '重置筛选'}
                </Button>
              </div>
            ) : (
              (() => {
                const showDateHeaders = errorSort === 'recent' || errorSort === 'oldest';
                let lastGroupKey = '';
                return (
                  <>
                    {activeErrorListView.pageItems.map((item) => {
                  const entry = questionLookup.get(`${item.examId}:${item.questionId}`);
                  if (!entry) return null;
                  const tsForDisplay =
                    errorSort === 'oldest'
                      ? (item.firstTriggeredAt ?? item.lastTriggeredAt)
                      : item.lastTriggeredAt;
                  const relDate = formatShortRelativeDate(tsForDisplay, locale);
                  const group = showDateHeaders ? getDateGroupBucket(tsForDisplay, locale) : null;
                  const emitHeader = Boolean(group && group.key !== lastGroupKey);
                  if (group) lastGroupKey = group.key;

                  return (
                    <div key={item.id} className="space-y-2">
                      {emitHeader && group && (
                        <div className="flex items-center gap-2 pt-1 text-[11px] font-medium text-muted-foreground">
                          <span>{group.label}</span>
                          <span className="h-px flex-1 bg-border/60" />
                        </div>
                      )}
                      <article
                        data-testid="error-item-card"
                        className="rounded-xl border border-border/75 border-l-[3px] border-l-sem-core bg-surface px-4 py-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {/* 5-Tier Header: [Index 0: L1/L2 Urgency Status] -> [Index 1/2: L3 Tinted Question Type] -> [L4 Borderless Metadata] */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.wrongCount >= 2 ? (
                              <span
                                data-testid={`error-urgency-badge-${item.id}`}
                                className="inline-flex h-5 items-center gap-1 rounded-full border border-sem-core/45 bg-sem-core/15 px-2 text-[11px] font-semibold text-sem-core tabular-nums"
                              >
                                <AlertOctagon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                {locale === 'en'
                                  ? `Repeat Miss ×${item.wrongCount}`
                                  : `高频错 ×${item.wrongCount}`}
                              </span>
                            ) : item.wrongCount === 1 ? (
                              <span
                                data-testid={`error-urgency-badge-${item.id}`}
                                className="inline-flex h-5 items-center gap-1 rounded-full border border-sem-core/40 bg-sem-core-soft/75 px-2 text-[11px] font-semibold text-sem-core tabular-nums"
                              >
                                <AlertOctagon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                {locale === 'en' ? 'Unresolved · 1×' : '未攻克 · 错 1 次'}
                              </span>
                            ) : null}
                            {item.lowConfidenceCount > 0 && (
                              <span
                                data-testid={`error-guess-badge-${item.id}`}
                                className="inline-flex h-5 items-center gap-1 rounded-full border border-sem-warn/45 bg-sem-warn-soft/80 px-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums"
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                {locale === 'en'
                                  ? `Guessed ×${item.lowConfidenceCount}`
                                  : `蒙对 ×${item.lowConfidenceCount}`}
                              </span>
                            )}
                            {item.wrongCount === 0 && item.lowConfidenceCount === 0 && (
                              <span
                                data-testid={`error-urgency-badge-${item.id}`}
                                className="inline-flex h-5 items-center gap-1 rounded-full border border-sem-core/35 bg-sem-core-soft/60 px-2 text-[11px] font-semibold text-sem-core"
                              >
                                {locale === 'en' ? 'Unresolved' : '未攻克'}
                              </span>
                            )}
                            {(() => {
                              const qTypeMeta = getQuestionTypeBadgeMeta(
                                entry.question.type,
                                locale,
                              );
                              return (
                                <span
                                  data-testid={`error-qtype-badge-${item.id}`}
                                  className={cn(
                                    'inline-flex h-5 items-center rounded-md border px-1.5 text-[10.5px] font-medium',
                                    qTypeMeta.className,
                                  )}
                                >
                                  {qTypeMeta.label}
                                </span>
                              );
                            })()}
                            <span className="ml-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                              {entry.question.id.toUpperCase()}
                            </span>
                            <span aria-hidden="true" className="text-border-strong text-xs">
                              ·
                            </span>
                            <span className="text-xs text-muted-foreground">{entry.examTitle}</span>
                            {relDate && (
                              <span
                                title={
                                  item.firstTriggeredAt &&
                                  item.firstTriggeredAt !== item.lastTriggeredAt
                                    ? locale === 'en'
                                      ? `Last missed: ${relDate.full} · First missed: ${formatShortRelativeDate(item.firstTriggeredAt, locale)?.full ?? ''}`
                                      : `最近出错：${relDate.full} · 首次出错：${formatShortRelativeDate(item.firstTriggeredAt, locale)?.full ?? ''}`
                                    : relDate.full
                                }
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums"
                              >
                                <span aria-hidden="true" className="text-border-strong">·</span>
                                <Clock className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.75} />
                                {relDate.short}
                              </span>
                            )}
                            <span
                              aria-hidden="true"
                              className="mx-1 h-3.5 w-px bg-border-strong/75"
                            />
                            <QuestionTagPicker
                              courseId={activeCourse.meta.id}
                              examId={item.examId}
                              questionId={item.questionId}
                              locale={locale}
                              dataTestIdPrefix={`error-card-tags-${item.id}`}
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="xs"
                              variant="outline"
                              data-testid={`error-retry-drawer-${item.id}`}
                              onClick={() =>
                                openQuestionDrawer({
                                  examId: entry.examId,
                                  questionId: entry.question.id,
                                  question: entry.question,
                                  examTitle: entry.examTitle,
                                  revealSolution: false,
                                })
                              }
                            >
                              {locale === 'en' ? 'Retry' : '去重做'}
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setSessionResolvedCount((c) => c + 1);
                                void toggleWrongResolved(item.id, true);
                              }}
                            >
                              {t('errors.markResolved')}
                            </Button>
                          </div>
                        </div>

                        <RichHtml html={entry.question.stemHtml} className="text-sm" />

                        <details className="border-t border-border/60 pt-2.5">
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                            {locale === 'en'
                              ? 'View explanation & linked concepts'
                              : '查看参考解析与原知识点'}
                          </summary>
                          <div className="mt-2.5 space-y-2 pl-2 border-l border-border/70">
                            <RichHtml html={entry.question.explanationHtml} className="text-xs" />
                            <div className="flex flex-wrap gap-1.5">
                              {entry.question.conceptIds.map((cid) => {
                                const concept = activeCourse.concepts[cid]?.concept;
                                return (
                                  <Button
                                    key={cid}
                                    size="xs"
                                    variant="ghost"
                                    onClick={() => openConceptDrawer(cid)}
                                  >
                                    <BookOpen className="h-3 w-3" strokeWidth={1.75} />
                                    {pickText(
                                      concept
                                        ? { en: concept.titleEn, zh: concept.titleZh }
                                        : undefined,
                                      cid,
                                    )}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        </details>
                      </article>
                    </div>
                  );
                })}
                    <ListPaginationBar
                      testId="errors-active-pagination"
                      totalItems={activeErrorListView.filteredCount}
                      page={activeErrorListView.page}
                      totalPages={activeErrorListView.totalPages}
                      pageSize={activeErrorListView.pageSize}
                      startIndex={activeErrorListView.startIndex}
                      endIndex={activeErrorListView.endIndex}
                      onPageChange={activeErrorListView.setPage}
                      onPageSizeChange={activeErrorListView.setPageSize}
                    />
                  </>
                );
              })()
            )}

            {filteredResolvedItems.length > 0 && (
              <details className="border-t border-border/80 pt-4">
                <summary className="cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground">
                  {locale === 'en'
                    ? `Resolved Mistakes Archive (${filteredResolvedItems.length})`
                    : `已攻克的错题归档（${filteredResolvedItems.length}）`}
                </summary>
                <div className="mt-3 divide-y divide-border/70 border-y border-border/70">
                  {filteredResolvedItems.map((item) => {
                    const entry = questionLookup.get(`${item.examId}:${item.questionId}`);
                    if (!entry) return null;
                    const resolvedDate = formatShortRelativeDate(
                      item.resolvedAt ?? item.lastTriggeredAt,
                      locale,
                    );
                    return (
                      <div
                        key={item.id}
                        data-testid={`resolved-error-item-${item.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                          <span className="truncate max-w-full sm:max-w-[34rem]">
                            <strong className="font-mono">{entry.question.id.toUpperCase()}</strong> ·{' '}
                            {entry.question.stemPlain.slice(0, 75)}…
                          </span>
                          <span
                            aria-hidden="true"
                            className="mx-1 h-3.5 w-px shrink-0 bg-border-strong/75"
                          />
                          <QuestionTagPicker
                            courseId={activeCourse.meta.id}
                            examId={item.examId}
                            questionId={item.questionId}
                            locale={locale}
                            compact
                            dataTestIdPrefix={`resolved-error-tags-${item.id}`}
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {resolvedDate && (
                            <span
                              title={resolvedDate.full}
                              className="font-mono text-[10.5px] text-muted-foreground tabular-nums"
                            >
                              {resolvedDate.short}
                            </span>
                          )}
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void toggleWrongResolved(item.id, false)}
                          >
                            {t('errors.reopen')}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        )
      )}

      {/* TAB 2: Weak Concepts Notebook */}
      {activeTab === 'weak_concepts' && (
        <div className="space-y-3">
          {weakAggregation.totalCount > 0 && (() => {
            const weakDateActive = isDateRangeActive(weakDateFilter);
            const hiddenWeakFacets =
              selectedReasons.length +
              selectedWeakTagColors.length +
              selectedWeakTagIds.length;
            const totalWeakFacets = hiddenWeakFacets + (weakDateActive ? 1 : 0);
            const resetAllWeakFilters = () => {
              setSelectedReasons([]);
              setSelectedWeakTagColors([]);
              setSelectedWeakTagIds([]);
              setWeakDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
            };
            const datePresets: Array<{ id: DateRangePreset; zh: string; en: string }> = [
              { id: 'all', zh: '全部时间', en: 'All time' },
              { id: 'today', zh: '今天', en: 'Today' },
              { id: '7d', zh: '近 7 天', en: '7 days' },
              { id: '30d', zh: '近 30 天', en: '30 days' },
              { id: 'custom', zh: '自定义', en: 'Custom' },
            ];
            const hasWeakChips =
              selectedReasons.length > 0 ||
              selectedWeakTagColors.length > 0 ||
              selectedWeakTagIds.length > 0;
            return (
              <InlineCollapsibleFilterBar
                surface="flat"
                open={weakFilterOpen}
                onOpenChange={setWeakFilterOpen}
                ariaLabel={locale === 'en' ? 'Weak concepts filter bar' : '薄弱知识点筛选栏'}
                data-testid="weak-inline-filter-bar"
                triggerTestId="weak-filter-trigger"
                resetTestId="weak-reset-all-filters-btn"
                triggerLabel={locale === 'en' ? 'Cause & tags' : '归因与标签'}
                expandedTriggerLabel={locale === 'en' ? 'Collapse' : '收起筛选'}
                hiddenActiveCount={hiddenWeakFacets}
                totalActiveCount={totalWeakFacets}
                onReset={resetAllWeakFilters}
                resetLabel={locale === 'en' ? 'Reset filters' : '重置筛选'}
                summary={
                  totalWeakFacets > 0
                    ? locale === 'en'
                      ? `${filteredWeakEntries.length} / ${weakAggregation.totalCount}`
                      : `命中 ${filteredWeakEntries.length} / ${weakAggregation.totalCount}`
                    : locale === 'en'
                      ? `${weakAggregation.totalCount} items`
                      : `共 ${weakAggregation.totalCount} 项`
                }
                collapsedBar={
                  <div className="flex flex-wrap items-center gap-2">
                    <UnifiedSelect<DateRangePreset>
                      data-testid="weak-date-bar-preset"
                      size="xs"
                      ariaLabel={locale === 'en' ? 'Date range' : '日期范围'}
                      leadingIcon={<Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />}
                      value={weakDateFilter.preset}
                      onChange={(preset) => {
                        setWeakDateFilter(
                          preset === 'all'
                            ? { ...DEFAULT_DATE_RANGE_FILTER }
                            : { ...weakDateFilter, preset },
                        );
                      }}
                      minPopoverWidth={136}
                      triggerClassName={cn(
                        'font-medium',
                        weakDateActive
                          ? 'border-primary/45 bg-primary-soft/45 text-primary'
                          : 'bg-surface hover:bg-surface-subtle',
                      )}
                      options={datePresets.map((p) => ({
                        value: p.id,
                        label: locale === 'en' ? p.en : p.zh,
                      }))}
                    />

                    {weakDateFilter.preset === 'custom' && (
                      <div className="inline-flex flex-wrap items-center gap-1.5">
                        <UnifiedDateTimePicker
                          mode="date"
                          size="sm"
                          ariaLabel={locale === 'en' ? 'Start date' : '开始日期'}
                          placeholder={locale === 'en' ? 'Start date' : '开始日期'}
                          data-testid="weak-date-bar-from"
                          value={weakDateFilter.fromDate}
                          maxDate={weakDateFilter.toDate || undefined}
                          onChange={(next) =>
                            setWeakDateFilter({
                              preset: 'custom',
                              fromDate: next,
                              toDate: weakDateFilter.toDate,
                            })
                          }
                          className="w-[152px]"
                        />
                        <span className="text-muted-foreground">—</span>
                        <UnifiedDateTimePicker
                          mode="date"
                          size="sm"
                          ariaLabel={locale === 'en' ? 'End date' : '结束日期'}
                          placeholder={locale === 'en' ? 'End date' : '结束日期'}
                          data-testid="weak-date-bar-to"
                          value={weakDateFilter.toDate}
                          minDate={weakDateFilter.fromDate || undefined}
                          onChange={(next) =>
                            setWeakDateFilter({
                              preset: 'custom',
                              fromDate: weakDateFilter.fromDate,
                              toDate: next,
                            })
                          }
                          className="w-[152px]"
                        />
                      </div>
                    )}

                    <UnifiedSelect<WeakSortMode>
                      data-testid="weak-date-bar-sort"
                      size="xs"
                      ariaLabel={locale === 'en' ? 'Sort weak concepts' : '薄弱点排序'}
                      leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />}
                      value={weakSort}
                      onChange={setWeakSort}
                      minPopoverWidth={148}
                      triggerClassName="bg-surface-subtle/45 font-medium hover:bg-surface-subtle"
                      options={WEAK_SORT_OPTIONS.map((opt) => ({
                        value: opt.value,
                        label: locale === 'en' ? opt.labelEn : opt.labelZh,
                      }))}
                    />
                  </div>
                }
                activeChipsBar={
                  hasWeakChips ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedWeakTagColors.map((color) => (
                        <span
                          key={`weak-color-${color}`}
                          style={getQuestionTagBadgeStyle(color)}
                          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                        >
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: `var(--flag-${color})` }}
                            className="h-1.5 w-1.5 rounded-full"
                          />
                          <span>
                            {locale === 'en'
                              ? `${getStudyColorShortLabel(color, locale)} tag`
                              : `${getStudyColorShortLabel(color, locale)}色标签`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedWeakTagColors((prev) =>
                                prev.filter((c) => c !== color),
                              )
                            }
                            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={2} />
                          </button>
                        </span>
                      ))}
                      {selectedWeakTagIds.map((tagId) => {
                        const tag = courseTagById.get(tagId);
                        if (!tag) return null;
                        return (
                          <span
                            key={`weak-tag-${tagId}`}
                            style={getQuestionTagBadgeStyle(tag.color)}
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                          >
                            <span
                              aria-hidden="true"
                              style={{ backgroundColor: `var(--flag-${tag.color})` }}
                              className="h-1.5 w-1.5 rounded-full"
                            />
                            <span>{tag.label}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedWeakTagIds((prev) =>
                                  prev.filter((id) => id !== tagId),
                                )
                              }
                              className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
                            >
                              <X className="h-2.5 w-2.5" strokeWidth={2} />
                            </button>
                          </span>
                        );
                      })}
                      {selectedReasons.map((reason) => (
                        <span
                          key={reason}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/35 px-2 py-0.5 text-[11px] font-medium text-primary"
                        >
                          <span>{getWeakReasonLabel(reason, locale)}</span>
                          <button
                            type="button"
                            onClick={() => toggleReasonFilter(reason, false)}
                            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/15 cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={2} />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : undefined
                }
              >
                <FilterSection
                  first
                  title={locale === 'en' ? 'Weakness Cause' : '按薄弱归因筛选'}
                >
                  {WEAK_REASON_ORDER.map((reason) => (
                    <FilterCheckbox
                      key={reason}
                      data-testid={`weak-filter-${reason}`}
                      checked={selectedReasons.includes(reason)}
                      onChange={(checked) => toggleReasonFilter(reason, checked)}
                      label={getWeakReasonLabel(reason, locale)}
                      count={weakAggregation.countsByReason[reason]}
                      size="sm"
                      tone="neutral"
                    />
                  ))}
                </FilterSection>

                <FilterSection
                  title={locale === 'en' ? 'Tag Color' : '标签颜色'}
                >
                  <TagColorFilterRow
                    selectedColors={selectedWeakTagColors}
                    onChange={setSelectedWeakTagColors}
                    countsByColor={weakTagColorCounts}
                    locale={locale}
                    testIdPrefix="weak-tag-color"
                  />
                </FilterSection>

                <FilterSection
                  title={locale === 'en' ? 'Question Tags' : '指定题目标签'}
                >
                  <QuestionTagFilterCombobox
                    tags={weakComboboxTags}
                    selectedTagIds={selectedWeakTagIds}
                    onChange={setSelectedWeakTagIds}
                    locale={locale}
                    compact
                    data-testid="weak-tag-combobox"
                  />
                </FilterSection>
              </InlineCollapsibleFilterBar>
            );
          })()}

          {weakAggregation.totalCount === 0 ? (
            <div className="rounded-xl border border-border/75 bg-surface-subtle/25 py-12 px-4 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
              <h2 className="text-base font-semibold">
                {locale === 'en' ? 'No Weak Concepts Right Now' : '当前暂无薄弱知识点'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {locale === 'en'
                  ? 'As you rate mastery in lectures, miss exam questions, or log misconceptions and repeat questions in AI Tutor, weak concepts will aggregate here and prioritize flashcard reviews.'
                  : '随着你在讲义中评估熟练度、在模考中产生错题、或在 AI 助教中提炼易错盲区与高频追问，薄弱知识点会自动汇总到这里并优先安排闪卡强化复习。'}
              </p>
            </div>
          ) : filteredWeakEntries.length === 0 ? (
            <div className="rounded-xl border border-border/75 bg-surface-subtle/25 py-10 px-4 text-center space-y-2.5">
              <p className="text-sm font-medium text-foreground">
                {locale === 'en'
                  ? 'No weak concepts match the selected filters'
                  : '当前筛选条件下没有匹配的薄弱知识点'}
              </p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  setSelectedReasons([]);
                  setSelectedWeakTagColors([]);
                  setSelectedWeakTagIds([]);
                  setWeakDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
                }}
              >
                {locale === 'en'
                  ? `Show all ${weakAggregation.totalCount} weak concepts`
                  : `显示全部 ${weakAggregation.totalCount} 个薄弱知识点`}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {(() => {
                const showDateHeaders = weakSort === 'recent' || weakSort === 'oldest';
                let lastGroupKey = '';
                return weakConceptListView.pageItems.map((entry) => {
                  const handleMasteryClick = (target: AssessedMasteryStatus) => {
                    const next: MasteryStatus =
                      entry.masteryStatus === target ? 'unassessed' : target;
                    void setConceptMastery(entry.conceptId, next);
                  };

                  const moduleLabel = pickText(
                    activeCourse.concepts[entry.conceptId]?.moduleTitle,
                    entry.moduleTitleZh,
                  );
                  const primaryTitle = pickText(
                    { en: entry.titleEn, zh: entry.titleZh },
                    entry.conceptId,
                  );
                  const secondaryTitle =
                    locale === 'en'
                      ? entry.titleZh && entry.titleZh !== primaryTitle
                        ? entry.titleZh
                        : ''
                      : entry.titleEn && entry.titleEn !== primaryTitle
                        ? entry.titleEn
                        : '';
                  const summaries = formatWeakReasonSummaries(entry, locale);
                  const relDate = formatShortRelativeDate(entry.latestSignalAt, locale);
                  const group = showDateHeaders
                    ? getDateGroupBucket(entry.latestSignalAt, locale)
                    : null;
                  const emitHeader = Boolean(group && group.key !== lastGroupKey);
                  if (group) lastGroupKey = group.key;

                  return (
                    <div key={entry.conceptId} className="space-y-2">
                      {emitHeader && group && (
                        <div className="flex items-center gap-2 pt-1 text-[11px] font-medium text-muted-foreground">
                          <span>{group.label}</span>
                          <span className="h-px flex-1 bg-border/60" />
                        </div>
                      )}
                      <article
                        data-testid="weak-concept-card"
                        data-concept-id={entry.conceptId}
                        className="rounded-xl border border-border/75 border-l-[3px] border-l-sem-warn bg-surface px-4 py-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            {/* 5-Tier Header: [Index 0: L1/L2 Severity + Causes] -> [Index 2: L3 Tinted Module] -> [L4 Borderless Time] */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  'inline-flex h-5 items-center rounded-full border px-2 font-mono text-[10.5px] font-semibold tabular-nums',
                                  entry.severityScore >= 60
                                    ? 'border-sem-core/45 bg-sem-core/15 text-sem-core'
                                    : 'border-sem-warn/45 bg-sem-warn-soft/80 text-amber-800 dark:text-amber-300',
                                )}
                              >
                                {locale === 'en'
                                  ? `Severity ${entry.severityScore}`
                                  : `严重度 ${entry.severityScore}`}
                              </span>
                              {entry.reasons.map((r) => (
                                <Badge key={r} variant={WEAK_REASON_BADGE_VARIANT[r]}>
                                  {getWeakReasonLabel(r, locale)}
                                </Badge>
                              ))}
                              {entry.reasons.length === 0 && (
                                <Badge variant="warn">
                                  {locale === 'en' ? 'Manual Flag' : '手动标记'}
                                </Badge>
                              )}
                              <span className="inline-flex h-5 items-center rounded-md border border-indigo-500/25 bg-indigo-500/8 px-1.5 text-[10.5px] font-medium text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-300">
                                {moduleLabel}
                              </span>
                              {relDate && (
                                <span
                                  title={relDate.full}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums"
                                >
                                  <span aria-hidden="true" className="text-border-strong">·</span>
                                  <Clock className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.75} />
                                  {relDate.short}
                                </span>
                              )}
                            </div>

                            <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
                              <span>{primaryTitle}</span>
                              {secondaryTitle && (
                                <span className="text-xs font-normal text-muted-foreground">
                                  {secondaryTitle}
                                </span>
                              )}
                            </h3>
                          </div>

                          {/* Inline 1–5 Mastery Quick Rating (shared MasteryRatingStrip primitive) */}
                          <MasteryRatingStrip
                            value={entry.masteryStatus}
                            onSelect={(next) => handleMasteryClick(next as AssessedMasteryStatus)}
                            ariaLabel={
                              locale === 'en'
                                ? `Adjust mastery for ${primaryTitle}`
                                : `调整 ${primaryTitle} 熟练度`
                            }
                            prefixLabel={locale === 'en' ? 'Mastery' : '熟练度'}
                          />
                        </div>

                        {/* Attribution Summaries + Quantitative Badges */}
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {entry.aiAskCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/70 px-2 py-0.5 text-[11px] tabular-nums">
                              <MessageSquare className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              {locale === 'en'
                                ? `Asked AI ${entry.aiAskCount}×`
                                : `追问 ${entry.aiAskCount} 次`}
                            </span>
                          )}
                          {entry.unresolvedWrongCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-sem-core/30 bg-sem-core-soft/45 px-2 py-0.5 text-[11px] text-sem-core tabular-nums">
                              <AlertOctagon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              {locale === 'en'
                                ? `Unresolved mistakes: ${entry.unresolvedWrongCount}`
                                : `未攻克错题 ${entry.unresolvedWrongCount} 次`}
                            </span>
                          )}
                          {entry.maxPriorityBoost > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-sem-warn/35 bg-sem-warn-soft/50 px-2 py-0.5 text-[11px] text-sem-warn tabular-nums">
                              <Zap className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              {locale === 'en'
                                ? `Review Priority Boost +${entry.maxPriorityBoost}`
                                : `复习优先强化 +${entry.maxPriorityBoost}`}
                            </span>
                          )}
                        </div>

                        {summaries.length > 0 && (
                          <ul className="space-y-0.5 text-xs leading-relaxed text-muted-foreground">
                            {summaries.map((summary, i) => (
                              <li key={i} className="flex items-baseline gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className="inline-block h-1 w-1 shrink-0 rounded-full bg-border-strong translate-y-[-2px]"
                                />
                                <span className="min-w-0 break-words">{summary}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Quiet Action Row */}
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openConceptDrawer(entry.conceptId)}
                          >
                            <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {locale === 'en' ? 'View Concept Card' : '查看知识卡'}
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              openAiTutor({
                                conceptId: entry.conceptId,
                                promptModeId: 'socratic_guide',
                                sourceLabel:
                                  locale === 'en'
                                    ? `Targeted Coaching · ${primaryTitle}`
                                    : `靶向攻克 · ${entry.titleZh}`,
                                promptPreset:
                                  locale === 'en'
                                    ? `Run a targeted diagnosis and Socratic coaching session for my weak concept "${entry.titleEn} (${entry.titleZh})": first identify the most common confusion or pitfall, then give me 1 check question to confirm real mastery.`
                                    : `请针对我的薄弱知识点「${entry.titleZh}（${entry.titleEn}）」进行靶向诊断与苏格拉底式引导：先帮我定位最容易混淆的误区，再出 1 道检验题确认我真正掌握。`,
                              })
                            }
                          >
                            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {locale === 'en' ? 'AI Targeted Coaching' : 'AI 靶向攻克'}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            data-testid={`weak-resolve-btn-${entry.conceptId}`}
                            onClick={() => {
                              void resolveConceptWeakness(entry.conceptId);
                              showToast(
                                locale === 'en'
                                  ? `Marked weakness signals for "${primaryTitle}" as resolved`
                                  : `已将「${entry.titleZh}」的薄弱信号标为已攻克`,
                              );
                            }}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {t('errors.markResolved')}
                          </Button>
                        </div>
                      </article>
                    </div>
                  );
                });
              })()}
              <ListPaginationBar
                testId="weak-concepts-pagination"
                totalItems={weakConceptListView.filteredCount}
                page={weakConceptListView.page}
                totalPages={weakConceptListView.totalPages}
                pageSize={weakConceptListView.pageSize}
                startIndex={weakConceptListView.startIndex}
                endIndex={weakConceptListView.endIndex}
                onPageChange={weakConceptListView.setPage}
                onPageSizeChange={weakConceptListView.setPageSize}
              />
            </div>
          )}
        </div>
      )}
      </div>
      </PageSheet>
    </>
  );
}
