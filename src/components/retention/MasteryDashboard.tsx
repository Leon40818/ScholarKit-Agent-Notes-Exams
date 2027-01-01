import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  BarChart3,
  Bookmark,
  BookOpen,
  Download,
  FileCheck2,
  Flag,
  Network,
  Play,
  Search,
  Shuffle,
  Sparkles,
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
import { PageSheet } from '@/components/ui/page-sheet';
import { Progress } from '@/components/ui/progress';
import {
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  legacyMasteryFilterToState,
} from '@/lib/concept-filter';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { buildDeterministicStudyPlan } from '@/lib/study-planner';
import { ExamUrgencyHeroPanel } from './ExamUrgencyHeroPanel';
import { StudyPlanPanel } from './StudyPlanPanel';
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
    conceptProgress,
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

  const kbCopy = getKbUiCopy(activeCourse.meta.kbType, locale);
  const isCourseKb = isAcademicCourseKb(activeCourse.meta.kbType);
  const showAcademicExamChrome = shouldShowAcademicExamChrome(
    activeCourse.meta,
    activeCourse.exams.length,
  );
  const deterministicPlan = useMemo(
    () =>
      buildDeterministicStudyPlan({
        course: activeCourse,
        examDateTime: courseExamDateTime,
        fsrsCards,
        dueFsrsCards,
        wrongItems,
        conceptProgress,
        getConceptStatus,
        examAttempts,
        dailyStudyStats,
        lastVisitedModuleId,
        locale,
      }),
    [
      activeCourse,
      courseExamDateTime,
      fsrsCards,
      dueFsrsCards,
      wrongItems,
      conceptProgress,
      getConceptStatus,
      examAttempts,
      dailyStudyStats,
      lastVisitedModuleId,
      locale,
    ],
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
    <PageSheet className="mb-12">
      {/* Unified Top Hero Block + Clean Neutral ExamUrgencyHeroPanel */}
      <section data-testid="dashboard-hero-band" className="space-y-5">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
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
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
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
                        'Click any module row to enter bilingual lecture reading and active recall.',
                        'Use the quick mastery or flag rows to jump straight into weak topics.',
                        'Launch Daily Flashcards or a Targeted Drill when due items accumulate.',
                      ]
                    : [
                        '点击任意章节条目进入双语讲义精读与单卡挖空回忆。',
                        '点击熟练度、五色标旗或收藏直达行，一键跳转对应筛选视图。',
                        '通过快捷入口启动今日闪卡复习、错题回炉或全真模拟卷。',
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
            <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-foreground/85">
              {pickText(activeCourse.meta.description)}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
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
          </div>

          {/* Exam Urgency Strategic Hero Wing (Course KBs only) */}
          {isCourseKb && (
            <ExamUrgencyHeroPanel
              plan={deterministicPlan}
              className="w-full lg:w-[39%] lg:max-w-[400px] shrink-0"
            />
          )}
        </div>

        {/* Clickable Mastery & Flag/Collection Quick-Jump Strips (Strictly 2 Distinct Rows, 8px intra-group rhythm) */}
        <div
          data-testid="dashboard-mastery-strip"
          className="border-t border-border/70 pt-4 space-y-2 text-xs"
        >
          {/* Row 1: Mastery 1-5 + Unassessed */}
          <div
            data-testid="dashboard-mastery-row"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="text-muted-foreground shrink-0">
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
          </div>

          {/* Row 2: Flagged + 5-Color Flags + Bookmarked */}
          <div
            data-testid="dashboard-flag-collection-row"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="text-muted-foreground shrink-0">
              {locale === 'en' ? 'Flags & bookmarks:' : '按标旗与收藏直达：'}
            </span>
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
        </div>
      </section>

      {/* Unified Asymmetric Metric Band inside PageSheet (Tufte Data-Ink + Zeigarnik + Fogg) */}
      {(() => {
        const targetProficientCount = Math.ceil(metrics.total * 0.8);
        const gapToTarget = Math.max(0, targetProficientCount - metrics.proficient);
        const reachedMasteryTarget =
          metrics.total > 0 && (metrics.weightedPct >= 80 || gapToTarget === 0);
        const dueCount = dueFsrsCards.length;
        const unresolvedCount = metrics.unresolvedWrong;
        const hasBestScore = metrics.bestScore !== null;
        const collectionTotal = collectedConceptIds.length + flaggedConceptIds.length;

        return (
          <section
            aria-label={locale === 'en' ? 'Course key metrics' : '课程核心指标'}
            data-testid="dashboard-kpi-strip"
            className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-border/75 bg-surface overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-border/70"
          >
            {/* Primary Focal Anchor: Concept Mastery (lg:col-span-5) */}
            <div
              data-testid="dashboard-mastery-card"
              className="lg:col-span-5 flex flex-col justify-between gap-3 p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground/85">
                  {locale === 'en' ? 'Concept Mastery' : '知识点熟练度'}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {metrics.avgScore !== null
                    ? locale === 'en'
                      ? `Avg ${metrics.avgScore.toFixed(1)} / 5`
                      : `均分 ${metrics.avgScore.toFixed(1)} / 5`
                    : locale === 'en'
                      ? `${metrics.assessed} / ${metrics.total} assessed`
                      : `已评 ${metrics.assessed} / ${metrics.total}`}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-3 tabular-nums">
                <div className="flex items-baseline gap-1">
                  <span
                    className={cn(
                      'text-4xl sm:text-[2.75rem] font-black tracking-tighter leading-none tabular-nums',
                      reachedMasteryTarget ? 'text-sem-ok' : 'text-foreground',
                    )}
                  >
                    {metrics.weightedPct}
                  </span>
                  <span className="text-base font-bold text-muted-foreground">%</span>
                </div>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {locale === 'en'
                    ? `${metrics.proficient} / ${metrics.total} proficient`
                    : `${metrics.proficient} / ${metrics.total} 已达标`}
                </span>
              </div>

              <div className="space-y-1.5">
                <div
                  className="relative"
                  title={locale === 'en' ? '80% mastery benchmark' : '80% 稳过线参考基准'}
                >
                  <Progress
                    value={metrics.weightedPct}
                    className="h-1.5 bg-surface-subtle"
                    indicatorClassName={reachedMasteryTarget ? 'bg-sem-ok' : 'bg-primary'}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-0.5 -bottom-0.5 left-[80%] w-[1.5px] -translate-x-1/2 rounded-full bg-foreground/35"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span
                    className={cn(
                      'truncate',
                      reachedMasteryTarget
                        ? 'font-medium text-sem-ok'
                        : 'text-muted-foreground',
                    )}
                  >
                    {metrics.total === 0
                      ? locale === 'en'
                        ? 'No concepts indexed yet'
                        : '暂无知识点记录'
                      : reachedMasteryTarget
                        ? locale === 'en'
                          ? `80% mastery benchmark reached · ${metrics.proficient}/${metrics.total} proficient`
                          : `已达 80% 稳过线 · ${metrics.proficient}/${metrics.total} 知识点已熟练`
                        : locale === 'en'
                          ? `Master ${gapToTarget} more to reach 80% benchmark${metrics.assessed > 0 ? ` · ${metrics.assessed} assessed` : ''}`
                          : `再攻克 ${gapToTarget} 个知识点达 80% 稳过线${metrics.assessed > 0 ? ` · 已评 ${metrics.assessed}` : ''}`}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground/80">
                    80%
                  </span>
                </div>
              </div>
            </div>

            {/* Secondary Actionable Metrics Band (lg:col-span-7 -> 3 equal cells) */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
              {/* Cell 2: Due Flashcards */}
              <button
                type="button"
                onClick={() => navigate({ view: 'flashcards' })}
                className="group flex flex-col justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-surface-subtle/45 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{locale === 'en' ? t('dashboard.dueFlashcards') : '今日到期记忆卡'}</span>
                  <Sparkles
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      dueCount > 0 ? 'text-primary' : 'text-muted-foreground/60',
                    )}
                    strokeWidth={1.75}
                  />
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span
                    className={cn(
                      'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                      dueCount > 0 ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {dueCount}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {locale === 'en' ? (dueCount === 1 ? 'card' : 'cards') : '张'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                  <span className="truncate text-muted-foreground">
                    {dueCount > 0
                      ? locale === 'en'
                        ? 'Memory curve due'
                        : '遗忘曲线到期'
                      : locale === 'en'
                        ? 'Queue clear today'
                        : '今日队列已清空'}
                  </span>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-0.5 font-medium transition-colors',
                      dueCount > 0
                        ? 'text-primary'
                        : 'text-muted-foreground group-hover:text-foreground',
                    )}
                  >
                    <span>{locale === 'en' ? 'Review' : '去复习'}</span>
                    <ArrowRight
                      className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={1.75}
                    />
                  </span>
                </div>
              </button>

              {showAcademicExamChrome ? (
                <>
                  {/* Cell 3: Unresolved Errors */}
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'errors' })}
                    className="group flex flex-col justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-surface-subtle/45 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {locale === 'en' ? 'Unresolved Errors' : '未攻克错题/蒙对'}
                      </span>
                      <AlertOctagon
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          unresolvedCount > 0 ? 'text-sem-core' : 'text-muted-foreground/60',
                        )}
                        strokeWidth={1.75}
                      />
                    </div>
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span
                        className={cn(
                          'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                          unresolvedCount > 0 ? 'text-sem-core' : 'text-foreground',
                        )}
                      >
                        {unresolvedCount}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {locale === 'en' ? (unresolvedCount === 1 ? 'item' : 'items') : '题'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <span className="truncate text-muted-foreground">
                        {unresolvedCount > 0
                          ? locale === 'en'
                            ? 'High-leverage fix'
                            : '优先闭环提分'
                          : locale === 'en'
                            ? 'Zero open errors'
                            : '当前零遗留错题'}
                      </span>
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-0.5 font-medium transition-colors',
                          unresolvedCount > 0
                            ? 'text-sem-core'
                            : 'text-muted-foreground group-hover:text-foreground',
                        )}
                      >
                        <span>{locale === 'en' ? 'Drill' : '打包重刷'}</span>
                        <ArrowRight
                          className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                          strokeWidth={1.75}
                        />
                      </span>
                    </div>
                  </button>

                  {/* Cell 4: Best Exam Score */}
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'graph' })}
                    className="group flex flex-col justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-surface-subtle/45 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{locale === 'en' ? 'Best Exam Score' : '模考最高得分率'}</span>
                      <Network
                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                        strokeWidth={1.75}
                      />
                    </div>
                    <div className="flex items-baseline gap-1 tabular-nums">
                      <span
                        className={cn(
                          'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                          hasBestScore && (metrics.bestScore ?? 0) >= 80
                            ? 'text-sem-ok'
                            : 'text-foreground',
                        )}
                      >
                        {hasBestScore ? metrics.bestScore : '—'}
                      </span>
                      {hasBestScore && (
                        <span className="text-xs font-medium text-muted-foreground">%</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px]">
                      <span className="truncate text-muted-foreground tabular-nums">
                        {examAttempts.length > 0
                          ? locale === 'en'
                            ? `${examAttempts.length} ${examAttempts.length === 1 ? 'exam' : 'exams'} done`
                            : `已完成 ${examAttempts.length} 场`
                          : locale === 'en'
                            ? 'No mock yet'
                            : '尚未完成模考'}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                        <span>{locale === 'en' ? 'Graph' : '看图谱'}</span>
                        <ArrowRight
                          className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                          strokeWidth={1.75}
                        />
                      </span>
                    </div>
                  </button>
                </>
              ) : (
                <>
                  {/* Cell 3 (Non-Exam KB): Bookmarked & Flagged */}
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'collections' })}
                    className="group flex flex-col justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-surface-subtle/45 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{locale === 'en' ? 'Bookmarked & Flagged' : '收藏与标旗条目'}</span>
                      <Bookmark
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          collectionTotal > 0 ? 'text-primary' : 'text-muted-foreground/60',
                        )}
                        strokeWidth={1.75}
                      />
                    </div>
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight leading-none text-foreground">
                        {collectionTotal}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {locale === 'en' ? (collectionTotal === 1 ? 'item' : 'items') : '条'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                      <span className="truncate text-muted-foreground">
                        {locale === 'en'
                          ? `${collectedConceptIds.length} saved · ${flaggedConceptIds.length} flagged`
                          : `收藏 ${collectedConceptIds.length} · 标旗 ${flaggedConceptIds.length}`}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                        <span>{locale === 'en' ? 'Open' : '查看'}</span>
                        <ArrowRight
                          className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                          strokeWidth={1.75}
                        />
                      </span>
                    </div>
                  </button>

                  {/* Cell 4 (Non-Exam KB): Knowledge Graph */}
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'graph' })}
                    className="group flex flex-col justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-surface-subtle/45 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{locale === 'en' ? 'Knowledge Graph' : '知识关联图谱'}</span>
                      <Network
                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                        strokeWidth={1.75}
                      />
                    </div>
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight leading-none text-foreground">
                        {metrics.total}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {locale === 'en' ? 'nodes' : '节点'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                      <span className="truncate text-muted-foreground">
                        {locale === 'en'
                          ? `${activeCourse.modules.length} ${activeCourse.modules.length === 1 ? 'section' : 'sections'}`
                          : `${activeCourse.modules.length} 个分组`}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                        <span>{locale === 'en' ? 'Explore' : '进入'}</span>
                        <ArrowRight
                          className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                          strokeWidth={1.75}
                        />
                      </span>
                    </div>
                  </button>
                </>
              )}
            </div>
          </section>
        );
      })()}

      {/* Dual-Mode Today & 7-Day Study Plan Panel (Rule Plan + Pinned AI Plan) */}
      <StudyPlanPanel plan={deterministicPlan} />

      {/* Lightweight Analytics & Insights Preview Banner */}
      <section
        data-testid="dashboard-analytics-preview"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/75 bg-surface-subtle/35 px-4 py-3.5"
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
          className="h-8 shrink-0"
        >
          {locale === 'en' ? 'View full analytics' : '查看完整统计与诊断'}
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Button>
      </section>

      {/* Modules & Exams Directory — Lightweight Bordered Lists inside PageSheet */}
      <div className="space-y-8">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              data-testid="dashboard-modules-heading"
              className="text-sm font-semibold text-foreground"
            >
              {kbCopy.dashboardModulesHeading}
            </h2>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {locale === 'en'
                ? `${activeCourse.modules.length} modules`
                : `共 ${activeCourse.modules.length} 章`}
            </span>
          </div>
          <div className="overflow-hidden rounded-xl border border-border/75 bg-surface divide-y divide-border/70">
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
                  className="group flex w-full flex-col gap-2.5 py-3.5 px-4 text-left hover:bg-surface-subtle/45 transition-colors cursor-pointer sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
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
                    <h3 className="mt-1 text-sm font-semibold text-foreground group-hover:text-primary">
                      {modPrimaryTitle}
                    </h3>
                    {modSecondaryTitle && modSecondaryTitle !== modPrimaryTitle && (
                      <p className="text-xs text-muted-foreground">{modSecondaryTitle}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3 sm:w-52">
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
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary"
                      strokeWidth={1.75}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {showAcademicExamChrome && activeCourse.exams.length > 0 && (
          <section data-testid="dashboard-exams-section" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {locale === 'en' ? 'Mock Exams & Practice Sets' : '模拟考试与练习册'}
              </h2>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {locale === 'en'
                  ? `${activeCourse.exams.length} sets`
                  : `共 ${activeCourse.exams.length} 套`}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-border/75 bg-surface divide-y divide-border/70">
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
                    className="group flex w-full items-start justify-between gap-3 py-3.5 px-4 text-left hover:bg-surface-subtle/45 transition-colors cursor-pointer sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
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
                      <h3 className="mt-1 text-sm font-semibold text-foreground group-hover:text-primary">
                        {exam.title}
                      </h3>
                      {exam.subtitle && (
                        <p className="mt-0.5 text-xs text-muted-foreground">{exam.subtitle}</p>
                      )}
                    </div>
                    <span className="mt-1 sm:mt-0 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-primary">
                      <span className="hidden sm:inline">{actionLabel}</span>
                      <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Bilingual Glossary Index */}
      {Object.keys(activeCourse.glossary).length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                className="h-8 w-48 rounded-md border border-border bg-surface pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border border-border/75 bg-surface divide-y divide-border/70">
            {glossaryList.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                {locale === 'en' ? 'No matching terms found.' : '未找到匹配的术语。'}
              </div>
            ) : (
              glossaryList.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs hover:bg-surface-subtle/40 transition-colors"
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
    </PageSheet>
  );
}
