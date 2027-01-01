import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  BarChart3,
  Bookmark,
  BookOpen,
  Calendar,
  Download,
  FileCheck2,
  Flag,
  Network,
  Play,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import type { CompiledQuestion } from '@schema/index';
import {
  useColorLegends,
  useConceptFilter,
  useStudy,
  type MasteryFilter,
} from '@/engine/study-context';
import { hasQuestionAnswer } from '@/components/exam/grading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { Progress } from '@/components/ui/progress';
import {
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  legacyMasteryFilterToState,
} from '@/lib/concept-filter';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import {
  buildExamDateTimePreset,
  computeSprintCappedQueue,
  formatRemainingExamTime,
  getDaysUntilExam,
  isLegacyDateOnlyExam,
  toLocalDateTimeInputValue,
} from '@/lib/exam-sprint';
import { useI18n } from '@/lib/i18n';
import { fuzzyMatchesText } from '@/lib/fuzzy-search';
import { formatUxTerm, useInterfaceMode } from '@/lib/ux-mode';
import {
  getKbUiCopy,
  isAcademicCourseKb,
  shouldShowAcademicExamChrome,
} from '@/lib/kb-type';
import { getLocalDateKey } from '@/lib/learning-analytics';
import {
  MASTERY_LEVELS,
  computeMasterySummary,
  isWeakMastery,
} from '@/lib/mastery';
import { cn } from '@/lib/utils';

export function MasteryDashboard() {
  const {
    activeCourse,
    getConceptStatus,
    flaggedConceptIds,
    flaggedCountByColor,
    collections,
    collectedConceptIds,
    fsrsCards,
    dueFsrsCards,
    fsrsReviewLogs,
    dailyStudyStats,
    wrongItems,
    examAttempts,
    examDrafts,
    courseExamDateTime,
    saveCourseExamDateTime,
    getModuleReadingPosition,
    openConceptDrawer,
    openExportCenter,
    navigate,
    lastVisitedModuleId,
  } = useStudy();
  const { setConceptFilter, setFilterEnabled, resetConceptFilter } = useConceptFilter();
  const { colorLegends } = useColorLegends();
  const { locale, t, pickText } = useI18n();
  const { mode: interfaceMode } = useInterfaceMode();
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const examDate = courseExamDateTime;
  const examInputValue = useMemo(() => toLocalDateTimeInputValue(examDate), [examDate]);
  const isLegacyDateOnly = useMemo(() => isLegacyDateOnlyExam(examDate), [examDate]);
  const remainingTimeText = useMemo(
    () => (examDate ? formatRemainingExamTime(examDate, Date.now(), locale === 'en') : ''),
    [examDate, locale],
  );

  const kbCopy = getKbUiCopy(activeCourse.meta.kbType, locale);
  const isCourseKb = isAcademicCourseKb(activeCourse.meta.kbType);
  const showAcademicExamChrome = shouldShowAcademicExamChrome(
    activeCourse.meta,
    activeCourse.exams.length,
  );
  const daysUntilExam = useMemo(() => getDaysUntilExam(examDate), [examDate]);
  const sprintQueueCount = useMemo(
    () =>
      isCourseKb
        ? computeSprintCappedQueue(fsrsCards, {
            examDateIso: examDate || undefined,
            dailyCap: 30,
            getConceptStatus,
          }).length
        : 0,
    [isCourseKb, fsrsCards, examDate, getConceptStatus],
  );

  const getMasteryLabel = (level: 1 | 2 | 3 | 4 | 5) => {
    switch (level) {
      case 1:
        return locale === 'en' ? 'Unfamiliar' : '生疏';
      case 2:
        return locale === 'en' ? 'Weak' : '较弱';
      case 3:
        return locale === 'en' ? 'Fair' : '一般';
      case 4:
        return locale === 'en' ? 'Familiar' : '较熟';
      case 5:
        return locale === 'en' ? 'Mastered' : '精通';
    }
  };

  const metrics = useMemo(() => {
    const allConceptIds = Object.keys(activeCourse.concepts);
    const summary = computeMasterySummary(allConceptIds.map((id) => getConceptStatus(id)));
    const bestScore =
      examAttempts.length > 0
        ? Math.max(
            ...examAttempts.map((a) =>
              a.totalMarks > 0 ? Math.round((a.earnedMarks / a.totalMarks) * 100) : 0,
            ),
          )
        : null;
    return {
      ...summary,
      unresolvedWrong: wrongItems.filter((w) => !w.resolved).length,
      bestScore,
    };
  }, [activeCourse.concepts, getConceptStatus, wrongItems, examAttempts]);

  const analyticsPreview = useMemo(() => {
    const now = Date.now();
    const statMap = new Map(dailyStudyStats.map((s) => [s.date, s]));
    const activeDates = new Set<string>();
    for (const s of dailyStudyStats) {
      if (
        s.fsrsReviewed > 0 ||
        s.examQuestions > 0 ||
        s.aiTurns > 0 ||
        s.conceptsAssessed > 0 ||
        s.annotationsAdded > 0 ||
        s.activeDurationSec > 0
      ) {
        activeDates.add(s.date);
      }
    }
    for (const log of fsrsReviewLogs) {
      activeDates.add(getLocalDateKey(log.reviewedAt));
    }

    let activeSecLast7d = 0;
    for (let i = 0; i < 7; i++) {
      const dk = getLocalDateKey(now - i * 86_400_000);
      activeSecLast7d += statMap.get(dk)?.activeDurationSec ?? 0;
    }

    let streakDays = 0;
    const todayKey = getLocalDateKey(now);
    let offset = activeDates.has(todayKey) ? 0 : 1;
    while (offset < 365 && activeDates.has(getLocalDateKey(now - offset * 86_400_000))) {
      streakDays++;
      offset++;
    }

    return {
      dueTodayCount: dueFsrsCards.length,
      currentStreakDays: streakDays,
      activeMinutesLast7d: Math.round(activeSecLast7d / 60),
      reviewLogCount: fsrsReviewLogs.length,
    };
  }, [dailyStudyStats, fsrsReviewLogs, dueFsrsCards.length]);

  const lastModule = useMemo(
    () =>
      lastVisitedModuleId
        ? activeCourse.modules.find((m) => m.meta.id === lastVisitedModuleId) ?? null
        : null,
    [lastVisitedModuleId, activeCourse.modules],
  );
  const lastModulePos = lastModule ? getModuleReadingPosition(lastModule.meta.id) : null;

  const draftByExamId = useMemo(() => {
    const map = new Map<string, (typeof examDrafts)[string]>();
    for (const d of Object.values(examDrafts)) {
      const existing = map.get(d.examId);
      if (!existing || d.updatedAt.localeCompare(existing.updatedAt) > 0) {
        map.set(d.examId, d);
      }
    }
    return map;
  }, [examDrafts]);

  const bestScoreByExamId = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of examAttempts) {
      const pct = a.totalMarks > 0 ? Math.round((a.earnedMarks / a.totalMarks) * 100) : 0;
      const prev = map.get(a.examId);
      if (prev === undefined || pct > prev) {
        map.set(a.examId, pct);
      }
    }
    return map;
  }, [examAttempts]);

  const activeResumeExam = useMemo(() => {
    const drafts = Object.values(examDrafts).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    for (const d of drafts) {
      const exam = activeCourse.exams.find((e) => e.id === d.examId);
      if (!exam) continue;
      const answered = exam.questions.filter((q) =>
        hasQuestionAnswer(q, d.responses[q.id]),
      ).length;
      return { exam, draft: d, answered };
    }
    return null;
  }, [examDrafts, activeCourse.exams]);

  const jumpWithMasteryFilter = (filter: MasteryFilter) => {
    setFilterEnabled(true);
    setConceptFilter(
      legacyMasteryFilterToState(
        filter,
        collections.map((c) => c.id),
      ),
    );
    const targetMod = lastModule ?? activeCourse.modules[0];
    if (targetMod) {
      navigate({ view: 'module', moduleId: targetMod.meta.id });
    }
  };

  const jumpWithFlagColor = (color: FlagColor) => {
    setFilterEnabled(true);
    setConceptFilter({
      ...cloneConceptFilter(DEFAULT_CONCEPT_FILTER),
      flagMode: 'colors',
      flagColors: [color],
    });
    navigate({ view: 'collections', collectionId: '__all_flagged__' });
  };

  const startInterleavedMix = () => {
    const allQuestions: CompiledQuestion[] = activeCourse.exams.flatMap((e) => e.questions);
    if (allQuestions.length === 0) return;

    // Weight questions linked to weak concepts (level 1-3) slightly earlier, then shuffle within tiers
    const scored = allQuestions.map((q) => {
      const hasWeak = q.conceptIds.some((cid) => isWeakMastery(getConceptStatus(cid)));
      return { q, priority: (hasWeak ? 0 : 1) + Math.random() * 0.9 };
    });
    scored.sort((a, b) => a.priority - b.priority);
    const mixed = scored.map((s) => s.q);

    navigate({
      view: 'exam',
      examId: activeCourse.exams[0].id,
      customTitle:
        locale === 'en'
          ? `Interleaved Cross-Module Mix (${mixed.length} ${mixed.length === 1 ? 'question' : 'questions'})`
          : `跨章穿插混合抽题 · Interleaved Mix (${mixed.length} 题)`,
      customQuestions: mixed,
    });
  };

  const glossaryList = useMemo(() => {
    const sorted = Object.values(activeCourse.glossary).sort((a, b) =>
      a.en.localeCompare(b.en, 'en'),
    );
    const q = glossaryQuery.trim();
    if (!q) return sorted;
    return sorted.filter((e) =>
      fuzzyMatchesText(q, `${e.en} ${e.zh} ${e.shortDefEn} ${e.shortDefZh}`),
    );
  }, [activeCourse.glossary, glossaryQuery]);

  const coursePrimaryTitle = pickText(activeCourse.meta.title);
  const courseSecondaryTitle =
    locale === 'en' ? activeCourse.meta.title.zh : activeCourse.meta.title.en;
  const showCourseSecondaryTitle =
    Boolean(courseSecondaryTitle) && courseSecondaryTitle !== coursePrimaryTitle;

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-16">
      {/* Editorial Hero */}
      <section className="overflow-hidden rounded-2xl border border-border bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {activeCourse.meta.code && (
            <Badge variant="primary" className="font-mono">
              {activeCourse.meta.code}
            </Badge>
          )}
          {kbCopy.kbBadgeLabel && (
            <Badge variant="default" data-testid="dashboard-kb-type-badge">
              {kbCopy.kbBadgeLabel}
            </Badge>
          )}
          {activeCourse.meta.semester && <span>{activeCourse.meta.semester}</span>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
            {coursePrimaryTitle}
          </h1>
          <PageInfoButton
            data-testid="dashboard-info-btn"
            title={locale === 'en' ? 'Course Overview' : '课程总览'}
            summary={
              locale === 'en'
                ? 'Central hub showing mastery progress across all modules, pending flashcards, mistakes, collections, and mock exams.'
                : '集中展示整门课程的掌握度进度、今日待复习闪卡、错题薄弱项、收藏分组与全真模拟卷入口。'
            }
            steps={
              locale === 'en'
                ? [
                    'Click any module card to enter bilingual lecture reading and active recall.',
                    'Use the quick mastery or flag pills to jump straight into weak topics.',
                    'Launch Daily Flashcards or a Targeted Drill when due items accumulate.',
                  ]
                : [
                    '点击任意章节卡片进入双语讲义精读与单卡挖空回忆。',
                    '点击掌握度、五色标旗或收藏统计胶囊，一键直达对应筛选视图。',
                    '通过快捷卡片启动今日闪卡复习、错题回炉或全真模拟卷。',
                  ]
            }
            tips={
              locale === 'en'
                ? ['Press Ctrl+K / Cmd+K anywhere to search concepts, terms, questions, and quick actions.']
                : ['随时按 Ctrl+K / Cmd+K 打开全局搜索与快捷动作面板。']
            }
          />
        </div>
        {showCourseSecondaryTitle && (
          <p className="mt-1 text-base font-medium text-muted-foreground">
            {courseSecondaryTitle}
          </p>
        )}
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-foreground/85">
          {pickText(activeCourse.meta.description)}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {lastModule ? (() => {
            const modTitle = pickText(lastModule.meta.title);
            const pctSuffix =
              lastModulePos && lastModulePos.scrollPct >= 5
                ? ` · ${lastModulePos.scrollPct}%`
                : '';
            const fullLabel =
              locale === 'en'
                ? `${kbCopy.continueStudyLabel}: ${modTitle}${pctSuffix}`
                : `${kbCopy.continueStudyLabel}：${modTitle}${pctSuffix}`;
            return (
              <Button
                title={fullLabel}
                className="max-w-full min-w-0"
                onClick={() => navigate({ view: 'module', moduleId: lastModule.meta.id })}
              >
                <Play className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">
                  {locale === 'en'
                    ? `${kbCopy.continueStudyLabel}: ${modTitle}`
                    : `${kbCopy.continueStudyLabel}：${modTitle}`}
                </span>
                {pctSuffix && (
                  <span className="shrink-0 tabular-nums">{pctSuffix}</span>
                )}
              </Button>
            );
          })() : (
            activeCourse.modules[0] && (
              <Button
                className="max-w-full min-w-0"
                onClick={() =>
                  navigate({ view: 'module', moduleId: activeCourse.modules[0].meta.id })
                }
              >
                <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{kbCopy.startStudyLabel}</span>
              </Button>
            )
          )}
          {activeResumeExam ? (
            <Button
              variant="secondary"
              className="max-w-full min-w-0"
              onClick={() => navigate({ view: 'exam', examId: activeResumeExam.exam.id })}
            >
              <FileCheck2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">
                {locale === 'en'
                  ? `${t('exam.resumeDraft')} (${activeResumeExam.answered}/${activeResumeExam.exam.questions.length})`
                  : `继续未完刷题（${activeResumeExam.answered}/${activeResumeExam.exam.questions.length} 题）`}
              </span>
            </Button>
          ) : (
            activeCourse.exams[0] && (
              <Button
                variant="secondary"
                className="max-w-full min-w-0"
                onClick={() => navigate({ view: 'exam', examId: activeCourse.exams[0].id })}
              >
                <FileCheck2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">
                  {locale === 'en' ? 'Practice mock exam' : '进入模拟刷题'}
                </span>
              </Button>
            )
          )}
          {activeCourse.exams.length > 0 && (
            <Button variant="outline" className="max-w-full min-w-0" onClick={startInterleavedMix}>
              <Shuffle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">
                {interfaceMode === 'standard'
                  ? locale === 'en'
                    ? 'Cross-Topic Mix'
                    : '跨章混合自测'
                  : locale === 'en'
                    ? 'Interleaved Mix'
                    : '跨章穿插抽题 (Interleaving)'}
              </span>
            </Button>
          )}
          <Button
            variant="outline"
            className="max-w-full min-w-0"
            onClick={() => navigate({ view: 'flashcards' })}
          >
            <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {`${
                interfaceMode === 'standard'
                  ? formatUxTerm('fsrs', 'standard', locale)
                  : t('nav.flashcards')
              } (${dueFsrsCards.length})`}
            </span>
          </Button>
          <Button
            variant="outline"
            className="max-w-full min-w-0"
            data-testid="dashboard-export-center-btn"
            onClick={() => openExportCenter('ai_pack')}
          >
            <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {locale === 'en' ? 'Backup / Export for AI' : '备份 / 导出给 AI'}
            </span>
          </Button>
        </div>

        {/* Clickable Mastery Distribution Strip */}
        <div
          data-testid="dashboard-mastery-strip"
          className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4 text-xs"
        >
          <span className="text-muted-foreground">
            {kbCopy.masteryStripPrefix}
          </span>
          {MASTERY_LEVELS.map((item) => (
            <button
              key={item.status}
              type="button"
              data-dashboard-mastery-chip={item.status}
              onClick={() => jumpWithMasteryFilter(item.status)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium hover:opacity-85 cursor-pointer tabular-nums',
                item.chipClass,
              )}
            >
              {locale === 'en'
                ? `L${item.level} ${getMasteryLabel(item.level)} ${metrics.counts[item.status]}`
                : `${item.level}分 ${getMasteryLabel(item.level)} ${metrics.counts[item.status]}`}
            </button>
          ))}
          <button
            type="button"
            data-dashboard-mastery-chip="unassessed"
            onClick={() => jumpWithMasteryFilter('unassessed')}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer tabular-nums"
          >
            {locale === 'en'
              ? `Unassessed ${metrics.counts.unassessed}`
              : `未评估 ${metrics.counts.unassessed}`}
          </button>
          <span aria-hidden="true" className="h-3.5 w-px bg-border" />
          <button
            type="button"
            data-dashboard-mastery-chip="flagged"
            onClick={() => {
              resetConceptFilter();
              navigate({ view: 'collections', collectionId: '__all_flagged__' });
            }}
            className="inline-flex items-center gap-1 rounded-full border border-sem-warn/35 bg-sem-warn-soft px-2.5 py-0.5 text-[11px] font-medium text-sem-warn hover:opacity-85 cursor-pointer tabular-nums"
          >
            <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
            {locale === 'en'
              ? `Flagged ${flaggedConceptIds.length}`
              : `已标旗 ${flaggedConceptIds.length}`}
          </button>
          {STUDY_COLORS.filter((c) => flaggedCountByColor[c] > 0).map((color) => {
            const meta = FLAG_META[color];
            const flagLabel = formatStudyColorTooltip(
              'flag',
              color,
              colorLegends,
              locale,
            );
            return (
              <button
                key={color}
                type="button"
                data-dashboard-flag-chip={color}
                title={flagLabel}
                onClick={() => jumpWithFlagColor(color)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium hover:opacity-85 cursor-pointer tabular-nums',
                  meta.badgeClass,
                )}
              >
                <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                <span>{flagLabel}</span>
                <span>{flaggedCountByColor[color]}</span>
              </button>
            );
          })}
          <button
            type="button"
            data-dashboard-mastery-chip="collected"
            onClick={() => {
              resetConceptFilter();
              navigate({ view: 'collections' });
            }}
            className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft px-2.5 py-0.5 text-[11px] font-medium text-primary hover:opacity-85 cursor-pointer tabular-nums"
          >
            <Bookmark className="h-2.5 w-2.5" strokeWidth={1.75} />
            {locale === 'en'
              ? `Bookmarked ${collectedConceptIds.length}`
              : `已收藏 ${collectedConceptIds.length}`}
          </button>
        </div>
      </section>

      {/* Metrics Strip */}
      <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div
          data-testid="dashboard-mastery-card"
          className="rounded-xl border border-border bg-surface p-4 space-y-2"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{locale === 'en' ? 'Concept mastery' : '知识点熟练度'}</span>
            <span className="font-mono text-[11px] tabular-nums">{metrics.weightedPct}%</span>
          </div>
          <div className="text-2xl font-semibold tabular-nums">
            {metrics.avgScore !== null ? (
              <>
                {locale === 'en'
                  ? `Avg ${metrics.avgScore.toFixed(1)}`
                  : `均分 ${metrics.avgScore.toFixed(1)}`}
                <span className="text-sm font-normal text-muted-foreground"> / 5</span>
              </>
            ) : (
              <>
                {metrics.proficient}
                <span className="text-sm font-normal text-muted-foreground">
                  {' '}
                  / {metrics.total}
                </span>
              </>
            )}
          </div>
          <Progress value={metrics.weightedPct} indicatorClassName="bg-sem-ok" />
          <div className="text-[11px] text-muted-foreground tabular-nums">
            {locale === 'en'
              ? `Proficient (L4–5) ${metrics.proficient} / ${metrics.total}${metrics.assessed > 0 ? ` · Assessed ${metrics.assessed}` : ' · Not assessed yet'}`
              : `4–5分达标 ${metrics.proficient} / ${metrics.total}${metrics.assessed > 0 ? ` · 已评 ${metrics.assessed}` : ' · 尚未评估'}`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate({ view: 'flashcards' })}
          className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{locale === 'en' ? t('dashboard.dueFlashcards') : '今日到期记忆卡'}</span>
            <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
          </div>
          <div className="mt-2 text-2xl font-semibold text-primary tabular-nums">
            {dueFsrsCards.length}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {locale === 'en' ? 'Scheduled by spaced-review memory curve' : '基于智能遗忘曲线'}
          </div>
        </button>

        {showAcademicExamChrome ? (
          <>
            <button
              type="button"
              onClick={() => navigate({ view: 'errors' })}
              className="rounded-xl border border-border bg-surface p-4 text-left hover:border-sem-core/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {locale === 'en' ? 'Unresolved errors / guesses' : '未攻克错题/蒙对'}
                </span>
                <AlertOctagon className="h-3.5 w-3.5 text-sem-core" strokeWidth={1.75} />
              </div>
              <div className="mt-2 text-2xl font-semibold text-sem-core tabular-nums">
                {metrics.unresolvedWrong}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Click to drill weak items' : '点击打包专项重刷'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'graph' })}
              className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{locale === 'en' ? 'Best exam score' : '模考最高得分率'}</span>
                <Network className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {metrics.bestScore !== null ? `${metrics.bestScore}%` : '—'}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {examAttempts.length > 0
                  ? locale === 'en'
                    ? `${examAttempts.length} ${examAttempts.length === 1 ? 'exam' : 'exams'} completed`
                    : `已完成 ${examAttempts.length} 场测验`
                  : locale === 'en'
                    ? 'No mock exams completed yet'
                    : '尚未完成模考'}
              </div>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => navigate({ view: 'collections' })}
              className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{locale === 'en' ? 'Bookmarked & Flagged' : '收藏与标旗条目'}</span>
                <Bookmark className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {collectedConceptIds.length + flaggedConceptIds.length}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {locale === 'en'
                  ? `${collectedConceptIds.length} bookmarked · ${flaggedConceptIds.length} flagged`
                  : `已收藏 ${collectedConceptIds.length} · 已标旗 ${flaggedConceptIds.length}`}
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'graph' })}
              className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{locale === 'en' ? 'Knowledge Graph' : '知识关联图谱'}</span>
                <Network className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums">
                {metrics.total}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {locale === 'en'
                  ? `${activeCourse.modules.length} ${activeCourse.modules.length === 1 ? 'section' : 'sections'} indexed`
                  : `覆盖 ${activeCourse.modules.length} 个文档分组`}
              </div>
            </button>
          </>
        )}
      </section>

      {/* Compact, Calm Exam Countdown & Pre-Exam Sprint Strip (Course KBs only; <= 1 primary CTA preserved) */}
      {isCourseKb && (
        <section
          data-testid="dashboard-exam-countdown"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-primary">
              <Calendar className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div
                data-testid="dashboard-exam-countdown-title"
                className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground"
              >
                <span>
                  {daysUntilExam !== null
                    ? daysUntilExam > 0
                      ? locale === 'en'
                        ? `Exam Countdown · D-${daysUntilExam}`
                        : `考前倒计时 · 距考试 ${daysUntilExam} 天`
                      : daysUntilExam === 0
                        ? locale === 'en'
                          ? 'Exam Day Today'
                          : '今日考试日'
                        : locale === 'en'
                          ? `Exam date passed (${Math.abs(daysUntilExam)}d ago)`
                          : `考试日已过（${Math.abs(daysUntilExam)} 天前）`
                    : locale === 'en'
                      ? 'Exam Countdown & Pre-Exam Cram Sprint'
                      : '考试倒计时与考前封顶冲刺'}
                </span>
                {examDate && (
                  <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] font-normal text-muted-foreground tabular-nums">
                    {remainingTimeText || examDate}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {isLegacyDateOnly
                  ? locale === 'en'
                    ? 'Legacy date defaults to 09:00 · adjust if your exam is in the afternoon/evening.'
                    : '默认 09:00 · 下午/晚场请修改精确开考时间，以开启考前动态自适应间隔。'
                  : daysUntilExam !== null
                    ? locale === 'en'
                      ? 'Exact exam countdown adapts flashcard review spacing automatically without distorting long-term memory stability.'
                      : '精确考试倒计时会自动适配闪卡考前复习频率，且绝不破坏长期记忆稳定性。'
                    : locale === 'en'
                      ? 'Set your exact exam date & time to enable adaptive pre-exam countdown and flashcard cram scheduling.'
                      : '设置精确开考日期与时间，即可追踪小时级倒计时并一键进入考前突击队列。'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface-subtle/60 px-2 text-[11px] text-muted-foreground">
              <span className="whitespace-nowrap">
                {locale === 'en' ? 'Exam time' : '开考时间'}
              </span>
              <input
                type="datetime-local"
                data-testid="dashboard-exam-date-input"
                aria-label={locale === 'en' ? 'Target exam date and time' : '目标考试日期与时间'}
                value={examInputValue}
                onChange={(e) => {
                  void saveCourseExamDateTime(e.target.value);
                }}
                className="bg-transparent text-[11px] text-foreground focus:outline-none cursor-pointer"
              />
              {examDate && (
                <button
                  type="button"
                  data-testid="dashboard-exam-date-clear-btn"
                  aria-label={locale === 'en' ? 'Clear exam time' : '清除开考时间'}
                  title={locale === 'en' ? 'Clear exam time' : '清除开考时间'}
                  onClick={() => {
                    void saveCourseExamDateTime('');
                  }}
                  className="inline-flex h-4 w-4 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </label>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: '3h' as const, zh: '3h后', en: '+3h' },
                  { id: '6h' as const, zh: '6h后', en: '+6h' },
                  { id: 'tomorrow_9am' as const, zh: '明早9点', en: 'Tmr 9am' },
                  { id: '3d' as const, zh: '3天后', en: '+3d' },
                  { id: '7d' as const, zh: '7天后', en: '+7d' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void saveCourseExamDateTime(buildExamDateTimePreset(preset.id))}
                  className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                >
                  {locale === 'en' ? preset.en : preset.zh}
                </button>
              ))}
            </div>

            <Button
              size="xs"
              variant="outline"
              data-testid="dashboard-start-sprint-btn"
              onClick={() => navigate({ view: 'flashcards', initialScope: 'sprint' })}
              className="shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {locale === 'en'
                ? `Pre-Exam Sprint (${sprintQueueCount})`
                : `进入考前冲刺 (${sprintQueueCount})`}
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          </div>
        </section>
      )}

      {/* Compact Analytics & Insights Preview Strip */}
      <section
        data-testid="dashboard-analytics-preview"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3"
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-primary">
            <BarChart3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground">
              {locale === 'en' ? 'Learning Analytics & Insights' : '学习统计与洞察'}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
              <span>
                {locale === 'en'
                  ? `${analyticsPreview.dueTodayCount} due today`
                  : `今日到期 ${analyticsPreview.dueTodayCount} 张`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {locale === 'en'
                  ? `${analyticsPreview.currentStreakDays}-day streak`
                  : `连续学习 ${analyticsPreview.currentStreakDays} 天`}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {locale === 'en'
                  ? `${analyticsPreview.activeMinutesLast7d} min in 7d`
                  : `近 7 日专注 ${analyticsPreview.activeMinutesLast7d} 分钟`}
              </span>
              {analyticsPreview.reviewLogCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {locale === 'en'
                      ? `${analyticsPreview.reviewLogCount} total reviews`
                      : `累计复习 ${analyticsPreview.reviewLogCount} 次`}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
        <Button
          size="xs"
          variant="outline"
          data-testid="dashboard-open-analytics-btn"
          onClick={() => navigate({ view: 'analytics' })}
          className="shrink-0"
        >
          {locale === 'en' ? 'View full analytics' : '查看完整统计与诊断'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Button>
      </section>

      {/* Modules & Exams Overview — Symmetric Stacked Flow (C1) */}
      <div className="space-y-7">
        <section className="space-y-3">
          <h2
            data-testid="dashboard-modules-heading"
            className="text-sm font-semibold text-foreground"
          >
            {kbCopy.dashboardModulesHeading}
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {activeCourse.modules.map((mod) => {
              const modSummary = computeMasterySummary(
                mod.conceptIds.map((id) => getConceptStatus(id)),
              );
              const modPrimaryTitle = pickText(mod.meta.title);
              const modSecondaryTitle =
                locale === 'en' ? mod.meta.title.zh : mod.meta.title.en;
              const isLastVisited = lastVisitedModuleId === mod.meta.id;
              return (
                <button
                  key={mod.meta.id}
                  type="button"
                  onClick={() => navigate({ view: 'module', moduleId: mod.meta.id })}
                  className="group w-full rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {mod.meta.week && <Badge variant="primary">Week {mod.meta.week}</Badge>}
                        {isLastVisited && (
                          <Badge variant="ok">
                            {locale === 'en' ? 'Continue' : '上次阅读'}
                          </Badge>
                        )}
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {locale === 'en'
                            ? `${mod.conceptIds.length} ${mod.conceptIds.length === 1 ? 'concept' : 'concepts'} · ${t('study.estimatedTime', { minutes: mod.meta.estimatedMinutes })}`
                            : `${mod.conceptIds.length} 个核心知识点 · 约 ${mod.meta.estimatedMinutes} 分钟`}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-sm font-semibold text-foreground group-hover:text-primary">
                        {modPrimaryTitle}
                      </h3>
                      {modSecondaryTitle && modSecondaryTitle !== modPrimaryTitle && (
                        <p className="text-xs text-muted-foreground">{modSecondaryTitle}</p>
                      )}
                    </div>
                    <ArrowRight
                      className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary"
                      strokeWidth={1.75}
                    />
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <Progress
                      value={modSummary.weightedPct}
                      indicatorClassName="bg-sem-ok"
                      className="flex-1"
                    />
                    <span
                      className="font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
                      title={
                        locale === 'en'
                          ? `Proficient (L4–5) ${modSummary.proficient}/${mod.conceptIds.length} · Weighted mastery ${modSummary.weightedPct}%`
                          : `已熟练(4–5分) ${modSummary.proficient}/${mod.conceptIds.length} · 综合熟练度 ${modSummary.weightedPct}%`
                      }
                    >
                      {modSummary.weightedPct}% · {modSummary.proficient}/{mod.conceptIds.length}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {showAcademicExamChrome && activeCourse.exams.length > 0 && (
          <section data-testid="dashboard-exams-section" className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              {locale === 'en' ? 'Mock Exams & Practice Sets' : '模拟考试与练习册'}
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeCourse.exams.map((exam) => {
                const examDraft = draftByExamId.get(exam.id);
                const draftAnswered = examDraft
                  ? exam.questions.filter((q) => hasQuestionAnswer(q, examDraft.responses[q.id]))
                      .length
                  : 0;
                const bestPct = bestScoreByExamId.get(exam.id);
                const actionLabel =
                  examDraft && draftAnswered > 0
                    ? t('exam.resumeDraft')
                    : bestPct !== undefined
                      ? t('exam.retakeExam')
                      : t('exam.startExam');

                return (
                  <button
                    key={exam.id}
                    type="button"
                    onClick={() => navigate({ view: 'exam', examId: exam.id })}
                    className="group w-full rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="default" className="tabular-nums">
                            {locale === 'en'
                              ? `${exam.questions.length} ${exam.questions.length === 1 ? 'Q' : 'Qs'} · ${exam.totalMarks} ${exam.totalMarks === 1 ? 'mark' : 'marks'}`
                              : `${exam.questions.length} 题 · ${exam.totalMarks} 分`}
                          </Badge>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {locale === 'en'
                              ? `${exam.timeLimitMinutes} min limit`
                              : `限时 ${exam.timeLimitMinutes} 分钟`}
                          </span>
                          {examDraft && draftAnswered > 0 ? (
                            <Badge variant="primary" className="tabular-nums">
                              {locale === 'en'
                                ? `Draft ${draftAnswered}/${exam.questions.length}`
                                : `草稿 ${draftAnswered}/${exam.questions.length}`}
                            </Badge>
                          ) : bestPct !== undefined ? (
                            <Badge variant="ok" className="tabular-nums">
                              {locale === 'en' ? `Best ${bestPct}%` : `最高 ${bestPct}%`}
                            </Badge>
                          ) : null}
                        </div>
                        <h3 className="mt-1.5 text-sm font-semibold text-foreground group-hover:text-primary">
                          {exam.title}
                        </h3>
                        {exam.subtitle && (
                          <p className="mt-0.5 text-xs text-muted-foreground">{exam.subtitle}</p>
                        )}
                      </div>
                      <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-primary">
                        <span className="hidden sm:inline">{actionLabel}</span>
                        <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Bilingual Glossary Index */}
      {Object.keys(activeCourse.glossary).length > 0 && (
        <section className="rounded-xl border border-border bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-5 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              {locale === 'en'
                ? 'Bilingual Core Glossary (click to preview concept)'
                : '英中核心术语速查表（点击直达知识溯源抽屉）'}
            </h2>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={glossaryQuery}
                onChange={(e) => setGlossaryQuery(e.target.value)}
                placeholder={locale === 'en' ? 'Filter terms...' : '筛选术语...'}
                aria-label={locale === 'en' ? 'Filter glossary terms' : '筛选术语'}
                className="h-7 w-44 rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <div className="divide-y divide-border">
            {glossaryList.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-muted-foreground">
                {locale === 'en' ? 'No matching terms found.' : '未找到匹配的术语。'}
              </div>
            ) : (
              glossaryList.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-3 text-xs hover:bg-surface-subtle/40"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-foreground">{entry.en}</span>
                    <span className="mx-1.5 text-muted-foreground">/</span>
                    <span className="font-medium text-foreground/90">{entry.zh}</span>
                    <p className="mt-0.5 text-muted-foreground line-clamp-1">
                      {locale === 'en' ? entry.shortDefEn : entry.shortDefZh}
                    </p>
                  </div>
                  {entry.conceptId && activeCourse.concepts[entry.conceptId] && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => openConceptDrawer(entry.conceptId!)}
                      className="shrink-0 self-start sm:self-center text-primary"
                    >
                      {locale === 'en' ? 'Preview card' : '预览知识卡'}
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
