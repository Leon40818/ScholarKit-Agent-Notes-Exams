import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Layers,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { AssessmentType, CompiledQuestion, DifficultyBand, MasteryStatus } from '@schema/index';
import {
  DIFFICULTY_BAND_META,
  DIFFICULTY_BAND_ORDER,
  getAssessmentTypeLabel,
  getAssessmentTypeShort,
  getDifficultyBand,
} from '@/lib/exam-taxonomy';
import { listAiMemories, type AiMemoryRecord } from '@/engine/db';
import { AI_MEMORY_CHANGE_EVENT, AI_WORKSPACE_RELOAD_EVENT } from '@/engine/ai-store';
import {
  LOCAL_SNAPSHOT_HYDRATE_EVENT,
  getLastHydratedLocalSnapshot,
  isLocalFileOnlyActive,
} from '@/engine/local-file-mount';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { useListView } from '@/hooks/useListView';
import { RichHtml } from '@/components/study/RichHtml';
import {
  DateFilterSortBar,
  type DateSortOption,
} from '@/components/retention/DateFilterSortBar';
import {
  DEFAULT_DATE_RANGE_FILTER,
  compareOptionalTimestamps,
  formatShortRelativeDate,
  getDateGroupBucket,
  isDateRangeActive,
  matchesDateRange,
  type DateRangeFilterState,
} from '@/lib/date-filter';
import { MASTERY_LEVELS, type AssessedMasteryStatus } from '@/lib/mastery';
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

function getMasteryLevelDesc(level: number, locale: UiLocale): string {
  switch (level) {
    case 1:
      return locale === 'en' ? '1/5 · Unfamiliar (not mastered)' : '1分 · 生疏（未掌握）';
    case 2:
      return locale === 'en' ? '2/5 · Weak (vague, error-prone)' : '2分 · 较弱（有印象但易错）';
    case 3:
      return locale === 'en' ? '3/5 · Moderate (understood but fuzzy)' : '3分 · 一般（理解但尚模糊）';
    case 4:
      return locale === 'en' ? '4/5 · Proficient (mostly mastered)' : '4分 · 较熟（基本掌握）';
    case 5:
      return locale === 'en' ? '5/5 · Mastered (can apply & transfer)' : '5分 · 精通（完全掌握可迁移）';
    default:
      return locale === 'en' ? 'Unassessed' : '未评估';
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
    navigate,
    showToast,
  } = useStudy();

  const [activeTab, setActiveTab] = useState<NotebookTab>('errors');
  const [selectedReasons, setSelectedReasons] = useState<WeakConceptReason[]>([]);
  const [errorDateFilter, setErrorDateFilter] = useState<DateRangeFilterState>(() => ({
    ...DEFAULT_DATE_RANGE_FILTER,
  }));
  const [errorSort, setErrorSort] = useState<ErrorSortMode>('recent');
  const [selectedDiffBands, setSelectedDiffBands] = useState<DifficultyBand[]>([]);
  const [selectedAssessTypes, setSelectedAssessTypes] = useState<AssessmentType[]>([]);
  const [weakDateFilter, setWeakDateFilter] = useState<DateRangeFilterState>(() => ({
    ...DEFAULT_DATE_RANGE_FILTER,
  }));
  const [weakSort, setWeakSort] = useState<WeakSortMode>('severity');
  const [aiMemories, setAiMemories] = useState<AiMemoryRecord[]>([]);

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
    setErrorDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
    setWeakDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
  }, [activeCourse.meta.id]);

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

  const filteredActiveItems = useMemo(() => {
    const diffSet = selectedDiffBands.length > 0 ? new Set(selectedDiffBands) : null;
    const typeSet = selectedAssessTypes.length > 0 ? new Set(selectedAssessTypes) : null;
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
  ]);

  const filteredResolvedItems = useMemo(
    () =>
      resolvedItems
        .filter((item) =>
          matchesDateRange(item.resolvedAt ?? item.lastTriggeredAt, errorDateFilter),
        )
        .sort((a, b) =>
          compareOptionalTimestamps(
            a.resolvedAt ?? a.lastTriggeredAt,
            b.resolvedAt ?? b.lastTriggeredAt,
            'desc',
          ),
        ),
    [resolvedItems, errorDateFilter],
  );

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

  const filteredWeakEntries = useMemo(() => {
    const reasonSet = selectedReasons.length > 0 ? new Set(selectedReasons) : null;
    const matched = weakAggregation.entries.filter((entry) => {
      if (reasonSet && !entry.reasons.some((r) => reasonSet.has(r))) return false;
      if (!matchesDateRange(entry.latestSignalAt, weakDateFilter)) return false;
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
  }, [weakAggregation.entries, selectedReasons, weakDateFilter, weakSort]);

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

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-sem-core">
            <AlertOctagon className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Smart Error & Weak-Concept Mastery Hub'
              : '智能错题与薄弱知识点攻克中心'}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{t('errors.title')}</h1>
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
      <div
        role="tablist"
        aria-label={
          locale === 'en'
            ? 'Switch between Wrong Items and Weak Concepts'
            : '错题本与薄弱知识点本切换'
        }
        data-testid="error-notebook-tabs"
        className="inline-flex rounded-lg border border-border bg-surface-subtle p-1 text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'errors'}
          data-testid="tab-error-items"
          onClick={() => setActiveTab('errors')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer tabular-nums',
            activeTab === 'errors'
              ? 'bg-surface text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <AlertOctagon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>{locale === 'en' ? 'Wrong Items' : '错题本'}</span>
          <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground">
            {activeItems.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'weak_concepts'}
          data-testid="tab-weak-concepts"
          onClick={() => setActiveTab('weak_concepts')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer tabular-nums',
            activeTab === 'weak_concepts'
              ? 'bg-surface text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>{locale === 'en' ? 'Weak Concepts' : '薄弱知识点本'}</span>
          <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground">
            {weakAggregation.totalCount}
          </span>
        </button>
      </div>

      {/* TAB 1: Wrong Items */}
      {activeTab === 'errors' && (
        wrongItems.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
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
          <div className="space-y-4">
            <DateFilterSortBar
              dateFilter={errorDateFilter}
              onDateFilterChange={setErrorDateFilter}
              sortValue={errorSort}
              sortOptions={ERROR_SORT_OPTIONS}
              onSortChange={setErrorSort}
              matchedCount={filteredActiveItems.length}
              totalCount={activeItems.length}
              testIdPrefix="errors-date-bar"
            />

            {/* Difficulty Band x Assessment Type Filter Bar */}
            {(availableAssessTypes.length > 0 ||
              activeItems.some((item) => {
                const q = questionLookup.get(`${item.examId}:${item.questionId}`)?.question;
                return q?.difficultyScore !== undefined;
              })) && (
              <div
                data-testid="errors-taxonomy-filter-bar"
                className="rounded-xl border border-border bg-surface p-3 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground mr-1">
                    {locale === 'en' ? 'Difficulty:' : '难度档：'}
                  </span>
                  {DIFFICULTY_BAND_ORDER.map((band) => {
                    const meta = DIFFICULTY_BAND_META[band];
                    const active = selectedDiffBands.includes(band);
                    return (
                      <button
                        key={band}
                        type="button"
                        data-testid={`errors-diff-${band}`}
                        onClick={() =>
                          setSelectedDiffBands((prev) =>
                            prev.includes(band) ? prev.filter((b) => b !== band) : [...prev, band],
                          )
                        }
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft text-primary font-medium'
                            : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {meta.rangeLabel} {locale === 'en' ? meta.labelEn : meta.labelZh}
                      </button>
                    );
                  })}
                  {(selectedDiffBands.length > 0 ||
                    selectedAssessTypes.length > 0 ||
                    isDateRangeActive(errorDateFilter)) && (
                    <button
                      type="button"
                      data-testid="errors-reset-all-filters-btn"
                      onClick={() => {
                        setSelectedDiffBands([]);
                        setSelectedAssessTypes([]);
                        setErrorDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
                      }}
                      className="ml-auto text-[11px] font-medium text-primary hover:underline cursor-pointer"
                    >
                      {locale === 'en' ? 'Reset all filters' : '清空全部筛选'}
                    </button>
                  )}
                </div>

                {availableAssessTypes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground mr-1">
                      {locale === 'en' ? 'Assessment Type:' : '考察类型：'}
                    </span>
                    {availableAssessTypes.map(({ type, count }) => {
                      const active = selectedAssessTypes.includes(type);
                      return (
                        <button
                          key={type}
                          type="button"
                          data-testid={`errors-type-${type}`}
                          onClick={() =>
                            setSelectedAssessTypes((prev) =>
                              prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
                            )
                          }
                          className={cn(
                            'rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                            active
                              ? 'border-primary bg-primary-soft text-primary font-medium'
                              : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {getAssessmentTypeShort(type, locale)} ({count})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {filteredActiveItems.length === 0 &&
            (isDateRangeActive(errorDateFilter) ||
              selectedDiffBands.length > 0 ||
              selectedAssessTypes.length > 0) ? (
              <div
                data-testid="errors-filtered-empty-state"
                className="rounded-2xl border border-dashed border-border-strong bg-surface-subtle/35 p-8 text-center space-y-2.5"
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
                  }}
                >
                  {locale === 'en' ? 'Reset all filters' : '重置全部筛选'}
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
                        className="rounded-xl border border-border border-l-[3.5px] border-l-sem-core bg-surface p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary">
                              {entry.question.id.toUpperCase()}
                            </span>
                            <span className="text-xs text-muted-foreground">{entry.examTitle}</span>
                            {item.wrongCount > 0 && (
                              <Badge variant="core">
                                {locale === 'en'
                                  ? `Missed ${item.wrongCount}×`
                                  : `答错 ${item.wrongCount} 次`}
                              </Badge>
                            )}
                            {item.lowConfidenceCount > 0 && (
                              <Badge variant="warn">
                                {locale === 'en'
                                  ? `Guessed / Unsure ${item.lowConfidenceCount}×`
                                  : `蒙对/犹豫 ${item.lowConfidenceCount} 次`}
                              </Badge>
                            )}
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
                                className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums"
                              >
                                <Clock className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                                {relDate.short}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                navigate({
                                  view: 'exam',
                                  examId: entry.examId,
                                  questionId: entry.question.id,
                                })
                              }
                            >
                              {locale === 'en' ? 'Retry' : '去重做'}
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => void toggleWrongResolved(item.id, true)}
                            >
                              {t('errors.markResolved')}
                            </Button>
                          </div>
                        </div>

                        <RichHtml html={entry.question.stemHtml} className="text-sm" />

                        <details className="rounded-lg border border-border bg-surface-subtle/60 px-3.5 py-2">
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                            {locale === 'en'
                              ? 'View explanation & linked concepts'
                              : '查看参考解析与原知识点'}
                          </summary>
                          <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2.5">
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
              <details className="rounded-xl border border-border bg-surface-subtle/40 p-4">
                <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
                  {locale === 'en'
                    ? `Resolved Mistakes Archive (${filteredResolvedItems.length})`
                    : `已攻克的错题归档（${filteredResolvedItems.length}）`}
                </summary>
                <div className="mt-3 space-y-2">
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
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs"
                      >
                        <span className="truncate">
                          <strong className="font-mono">{entry.question.id.toUpperCase()}</strong> ·{' '}
                          {entry.question.stemPlain.slice(0, 75)}…
                        </span>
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
        <div className="space-y-4">
          {/* Orthogonal Reason Filters */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                {locale === 'en' ? 'Filter by cause:' : '按归因筛选:'}
              </span>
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
            </div>

            {selectedReasons.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setSelectedReasons([])}
              >
                {locale === 'en' ? 'Clear filters' : '清除筛选'}
              </Button>
            )}
          </section>

          {weakAggregation.totalCount > 0 && (
            <DateFilterSortBar
              dateFilter={weakDateFilter}
              onDateFilterChange={setWeakDateFilter}
              sortValue={weakSort}
              sortOptions={WEAK_SORT_OPTIONS}
              onSortChange={setWeakSort}
              matchedCount={filteredWeakEntries.length}
              totalCount={weakAggregation.totalCount}
              testIdPrefix="weak-date-bar"
            />
          )}

          {weakAggregation.totalCount === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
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
            <div className="rounded-2xl border border-dashed border-border-strong bg-surface-subtle/35 p-8 text-center space-y-2.5">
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
                        className="rounded-xl border border-border border-l-[3.5px] border-l-sem-warn bg-surface p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="neutral">{moduleLabel}</Badge>
                              <span className="inline-flex items-center rounded-full border border-border-strong bg-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-semibold text-foreground tabular-nums">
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
                              {relDate && (
                                <span
                                  title={relDate.full}
                                  className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums"
                                >
                                  <Clock className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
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

                          {/* Inline 1–5 Mastery Quick Rating */}
                          <div
                            role="group"
                            aria-label={
                              locale === 'en'
                                ? `Adjust mastery for ${primaryTitle}`
                                : `调整 ${primaryTitle} 熟练度`
                            }
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
                          >
                            <span className="px-1 text-[10px] font-medium text-muted-foreground">
                              {locale === 'en' ? 'Mastery' : '熟练度'}
                            </span>
                            {MASTERY_LEVELS.map((item) => {
                              const active = entry.masteryStatus === item.status;
                              const desc = getMasteryLevelDesc(item.level, locale);
                              return (
                                <button
                                  key={item.status}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => handleMasteryClick(item.status)}
                                  title={
                                    active
                                      ? locale === 'en'
                                        ? `${desc} — click again to reset to unassessed`
                                        : `${desc}，再次点击重置为未评估`
                                      : locale === 'en'
                                        ? `${desc} (click to set mastery)`
                                        : `${desc}（点击切换熟练度）`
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
  );
}
