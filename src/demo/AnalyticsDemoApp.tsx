import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Database,
  Download,
  Flag,
  Globe,
  Layers,
  LayoutGrid,
  Moon,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { CompiledCourse } from '@schema/index';
import { StudyProvider, useStudy } from '@/engine/study-context';
import { ExamDiagnosticWorkspace } from '@/components/exam/ExamDiagnosticWorkspace';
import {
  AnalyticsDashboard,
  type AnalyticsAnchorId,
  type AnalyticsFocusSection,
  type AnalyticsTabId,
} from '@/components/retention/AnalyticsDashboard';
import { ContextDrawer } from '@/components/shell/ContextDrawer';
import { resolveAttemptQuestions } from '@/lib/exam-diagnostics';
import { useI18n, type UiMessageKey } from '@/lib/i18n';
import { useInterfaceMode } from '@/lib/ux-mode';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import { cn } from '@/lib/utils';
import {
  buildAnalyticsDemoDataset,
  DEMO_SCENARIOS,
  type AnalyticsDemoBundle,
  type DemoScenarioId,
} from './analytics-mock-data';

type DemoShowcaseTab = 'exam_report' | 'analytics_hub';

interface DiagnosticTourItem {
  anchorId: AnalyticsAnchorId;
  tab: AnalyticsTabId;
  weakPresetFilter?: string;
  titleKey: UiMessageKey;
  subKey: UiMessageKey;
  testId: string;
  icon: typeof LayoutGrid;
}

const DIAGNOSTIC_TOUR_ITEMS: readonly DiagnosticTourItem[] = [
  {
    anchorId: 'obj-sub-matrix',
    tab: 'exams',
    titleKey: 'analytics.demo.tourMatrixTitle',
    subKey: 'analytics.demo.tourMatrixSub',
    testId: 'demo-tour-obj-sub-matrix',
    icon: LayoutGrid,
  },
  {
    anchorId: 'transitions-stamina',
    tab: 'exams',
    titleKey: 'analytics.demo.tourTransitionsTitle',
    subKey: 'analytics.demo.tourTransitionsSub',
    testId: 'demo-tour-transitions-stamina',
    icon: TrendingUp,
  },
  {
    anchorId: 'blindspots-flags',
    tab: 'weak_topics',
    weakPresetFilter: 'false_mastery',
    titleKey: 'analytics.demo.tourBlindspotsTitle',
    subKey: 'analytics.demo.tourBlindspotsSub',
    testId: 'demo-tour-blindspots-flags',
    icon: Flag,
  },
  {
    anchorId: 'priority-board',
    tab: 'weak_topics',
    weakPresetFilter: 'exam_roi',
    titleKey: 'analytics.demo.tourPriorityTitle',
    subKey: 'analytics.demo.tourPrioritySub',
    testId: 'demo-tour-priority-board',
    icon: Target,
  },
] as const;

function DemoShowcaseWorkspace({
  bundle,
  scenarioId,
  onSelectScenario,
}: {
  bundle: AnalyticsDemoBundle;
  scenarioId: DemoScenarioId;
  onSelectScenario: (id: DemoScenarioId) => void;
}) {
  const {
    activeCourse,
    examAttempts,
    theme,
    toggleTheme,
    toggleUiLocale,
    openQuestionDrawer,
    showToast,
  } = useStudy();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const { mode: interfaceMode, setMode: setInterfaceMode } = useInterfaceMode();

  const [activeTab, setActiveTab] = useState<DemoShowcaseTab>('exam_report');
  const [focusSection, setFocusSection] = useState<AnalyticsFocusSection | null>(null);
  const [activeTourAnchor, setActiveTourAnchor] = useState<AnalyticsAnchorId | null>(null);
  const tourNonceRef = useRef(0);

  const showcaseTabs = useMemo<readonly UnderlineTabItem<DemoShowcaseTab>[]>(
    () => [
      {
        id: 'exam_report',
        label: t('analytics.demo.tabExamReport'),
        icon: <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'demo-tab-exam-report',
      },
      {
        id: 'analytics_hub',
        label: t('analytics.demo.tabAnalyticsHub'),
        icon: <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'demo-tab-analytics-hub',
      },
    ],
    [t],
  );

  const handleSelectShowcaseTab = (next: DemoShowcaseTab) => {
    setActiveTab(next);
    setActiveTourAnchor(null);
    setFocusSection(null);
  };

  const handleSelectPersona = (nextScenarioId: DemoScenarioId) => {
    setActiveTourAnchor(null);
    setFocusSection(null);
    onSelectScenario(nextScenarioId);
  };

  const handleLaunchDiagnosticTour = (item: DiagnosticTourItem) => {
    tourNonceRef.current += 1;
    setActiveTab('analytics_hub');
    setActiveTourAnchor(item.anchorId);
    setFocusSection({
      tab: item.tab,
      weakPresetFilter: item.weakPresetFilter,
      anchorId: item.anchorId,
      nonce: tourNonceRef.current,
    });
  };
  const sortedAttempts = useMemo(
    () =>
      [...examAttempts].sort((a, b) =>
        (b.finishedAt || b.startedAt).localeCompare(a.finishedAt || a.startedAt),
      ),
    [examAttempts],
  );
  const [selectedAttemptId, setSelectedAttemptId] = useState<string>(
    sortedAttempts[0]?.id ?? '',
  );

  useEffect(() => {
    if (!sortedAttempts.some((a) => a.id === selectedAttemptId)) {
      setSelectedAttemptId(sortedAttempts[0]?.id ?? '');
    }
  }, [sortedAttempts, selectedAttemptId]);

  const activeAttempt =
    sortedAttempts.find((a) => a.id === selectedAttemptId) ?? sortedAttempts[0] ?? null;

  const activeAttemptQuestions = useMemo(() => {
    if (!activeAttempt) return [];
    return resolveAttemptQuestions(activeAttempt, activeCourse);
  }, [activeCourse, activeAttempt]);

  const handleExportDemoSnapshot = () => {
    try {
      const payload = {
        ...bundle.snapshot,
        exportedAt: new Date().toISOString(),
        exportedCourseId: activeCourse.meta.id,
        filterDescription: `demo-scenario:${scenarioId}`,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scholarkit-demo-${activeCourse.meta.id}-${scenarioId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(
        isEn
          ? 'Exported simulated snapshot JSON (can be imported into ScholarKit for testing).'
          : '已导出当前模拟测试数据 JSON（可直接导入 ScholarKit 测试恢复）。',
      );
    } catch {
      showToast(isEn ? 'Export failed' : '导出失败');
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Compact Sticky Sandbox Control Bar */}
      <header
        data-testid="analytics-demo-topbar"
        className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-md"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-2.5 space-y-2">
          {/* Row 1: Brand + Primary Showcase Mode Switcher + Theme/Locale Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary-soft text-primary shrink-0">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tracking-tight text-foreground truncate">
                    ScholarKit · {isEn ? 'Analytics & Exam Report Sandbox' : '数据报表与学习分析模拟页'}
                  </span>
                  <Badge variant="ok" className="hidden sm:inline-flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Memory-Only · Zero Local Writes' : '纯内存沙箱 · 零本地写入'}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Primary Showcase View Tabs */}
            <UnderlineTabs<DemoShowcaseTab>
              data-testid="demo-showcase-tabs"
              ariaLabel={isEn ? 'Showcase focus view' : '重点展示视图'}
              size="sm"
              hideBottomBorder
              items={showcaseTabs}
              value={activeTab}
              onChange={handleSelectShowcaseTab}
            />

            {/* Utility Controls */}
            <div className="flex items-center gap-1.5">
              <a
                href="./index.html"
                data-testid="demo-back-to-studio-link"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
                title={isEn ? 'Open full ScholarKit Study & Exam Workbench' : '返回 ScholarKit 完整双语笔记与考场工作台'}
              >
                <ArrowUpRight className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span className="hidden sm:inline">{isEn ? 'Full Studio' : '完整工作台'}</span>
              </a>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="demo-toggle-mode-btn"
                onClick={() =>
                  setInterfaceMode(interfaceMode === 'standard' ? 'advanced' : 'standard')
                }
                title={isEn ? 'Switch Standard / Advanced UI density' : '切换标准 / 进阶模式'}
              >
                <Sliders className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden md:inline">
                  {interfaceMode === 'standard'
                    ? isEn
                      ? 'Standard'
                      : '标准'
                    : isEn
                      ? 'Advanced'
                      : '进阶'}
                </span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="demo-toggle-locale-btn"
                onClick={toggleUiLocale}
              >
                <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{isEn ? '中文' : 'EN'}</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="demo-toggle-theme-btn"
                onClick={toggleTheme}
                aria-label={isEn ? 'Toggle theme' : '切换深浅主题'}
              >
                {theme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-testid="demo-export-json-btn"
                onClick={handleExportDemoSnapshot}
                title={isEn ? 'Download simulated JSON dataset' : '导出本套模拟测试数据 JSON'}
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden lg:inline">{isEn ? 'JSON' : '导出样本'}</span>
              </Button>
            </div>
          </div>

          {/* Row 2: Student Persona Scenario Switcher + Live Dataset Stats */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground mr-1">
                <Database className="h-3 w-3 text-primary" strokeWidth={1.75} />
                {isEn ? 'Simulated Profile:' : '模拟学生画像：'}
              </span>
              {DEMO_SCENARIOS.map((sc) => {
                const active = sc.id === scenarioId;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    data-testid={`demo-scenario-${sc.id}`}
                    aria-pressed={active}
                    onClick={() => handleSelectPersona(sc.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'border-primary bg-primary-soft/65 text-primary'
                        : 'border-border bg-surface-subtle/60 text-foreground/85 hover:border-border-strong hover:text-foreground',
                    )}
                  >
                    <span>{isEn ? sc.labelEn : sc.labelZh}</span>
                    <span className="rounded bg-surface/80 px-1 py-0.2 text-[10px] font-normal text-muted-foreground">
                      {isEn ? sc.badgeEn : sc.badgeZh}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              data-testid="demo-dataset-metrics"
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums"
            >
              <span className="inline-flex items-center gap-1 text-foreground font-medium">
                <Layers className="h-3 w-3 text-primary" strokeWidth={1.75} />
                {activeCourse.meta.code || activeCourse.meta.title.zh}
              </span>
              <span>
                {bundle.summary.moduleCount} {isEn ? 'units' : '单元'} · {bundle.summary.conceptCount}{' '}
                {isEn ? 'concepts' : '知识点'}
              </span>
              <span>
                {bundle.summary.attemptCount} {isEn ? 'exams' : '场模考'} ({bundle.summary.totalTelemetryQuestions}{' '}
                {isEn ? 'items' : '题遥测'})
              </span>
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                {bundle.summary.activeStudyDays} {isEn ? 'active days' : '活跃天'} ·{' '}
                {bundle.summary.reviewLogCount} {isEn ? 'reviews' : '次复习'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-6xl px-4 sm:px-6 pt-5 pb-16 space-y-4">
        {/* Subtle Single-Line Scenario Context Strip */}
        <div
          data-testid="demo-scenario-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
            <p className="text-muted-foreground leading-relaxed">
              <strong className="font-semibold text-foreground">
                {isEn ? bundle.scenario.labelEn : bundle.scenario.labelZh}：
              </strong>
              {isEn ? bundle.scenario.taglineEn : bundle.scenario.taglineZh}
            </p>
          </div>
          {activeTab === 'exam_report' && sortedAttempts.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-[11px] text-muted-foreground">
                {isEn ? 'Switch Attempt:' : '快速切换场次：'}
              </span>
              {sortedAttempts.map((att, idx) => {
                const pct =
                  att.totalMarks > 0 ? Math.round((att.earnedMarks / att.totalMarks) * 100) : 0;
                const isCur = att.id === activeAttempt?.id;
                return (
                  <button
                    key={att.id}
                    type="button"
                    data-testid={`demo-attempt-btn-${idx}`}
                    onClick={() => setSelectedAttemptId(att.id)}
                    className={cn(
                      'rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer tabular-nums',
                      isCur
                        ? 'border-primary bg-primary-soft/65 font-semibold text-primary'
                        : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    #{sortedAttempts.length - idx} · {pct}%
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Plain-Language 1-to-1 Diagnostic Highlights Guided Tour */}
        <section
          data-testid="demo-diagnostic-tour"
          aria-label={t('analytics.demo.tourTitle')}
          className="space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Compass className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              <span>{t('analytics.demo.tourTitle')}</span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {isEn
                ? 'Click any highlight to jump straight to that diagnostic view'
                : '点选任意亮点，直达对应分析视角并自动定位'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {DIAGNOSTIC_TOUR_ITEMS.map((item) => {
              const Icon = item.icon;
              const isCurrent =
                activeTab === 'analytics_hub' && activeTourAnchor === item.anchorId;
              return (
                <button
                  key={item.anchorId}
                  type="button"
                  data-testid={item.testId}
                  aria-pressed={isCurrent}
                  onClick={() => handleLaunchDiagnosticTour(item)}
                  className={cn(
                    'group flex items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isCurrent
                      ? 'border-primary bg-primary-soft/45 text-foreground'
                      : 'border-border bg-surface text-foreground hover:border-border-strong hover:bg-surface-subtle/50',
                  )}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={cn(
                        'mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                        isCurrent
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-surface-subtle text-primary group-hover:bg-primary-soft/60',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0">
                      <div
                        className={cn(
                          'text-xs font-semibold leading-snug truncate',
                          isCurrent ? 'text-primary' : 'text-foreground',
                        )}
                      >
                        {t(item.titleKey)}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground line-clamp-1">
                        {t(item.subKey)}
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight
                    className={cn(
                      'mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5',
                      isCurrent ? 'text-primary' : 'text-muted-foreground/70 group-hover:text-primary',
                    )}
                    strokeWidth={1.75}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* Focused Showcase View */}
        {activeTab === 'exam_report' ? (
          activeAttempt && activeAttemptQuestions.length > 0 ? (
            <ExamDiagnosticWorkspace
              key={`${scenarioId}:${activeAttempt.id}`}
              embedded
              examId={activeAttempt.examId}
              currentAttemptId={activeAttempt.id}
              title={activeAttempt.title || activeAttempt.examId}
              questions={activeAttemptQuestions}
              responses={activeAttempt.responses}
              elapsedSec={activeAttempt.elapsedSec}
              passingPercent={activeAttempt.passingPercent ?? 60}
              availableAttempts={sortedAttempts}
              onSelectAttempt={(id) => setSelectedAttemptId(id)}
              onBack={() => setActiveTab('analytics_hub')}
              onReviewAll={() =>
                showToast(
                  isEn
                    ? 'Demo sandbox: "Review All" would open the question-by-question answer sheet.'
                    : '模拟演示模式：「回看全卷」将在正式题库页打开逐题解析视图。',
                )
              }
              onJumpToQuestion={(qid) => {
                const targetQ = activeAttemptQuestions.find((q) => q.id === qid);
                openQuestionDrawer({
                  examId: activeAttempt.examId,
                  questionId: qid,
                  question: targetQ,
                  examTitle: activeAttempt.title || activeAttempt.examId,
                  response: activeAttempt.responses?.[qid],
                  attemptId: activeAttempt.id,
                  revealSolution: true,
                });
              }}
              onRetryWrong={(wrongQs) =>
                showToast(
                  isEn
                    ? `Demo sandbox: Assembled a focused drill of ${wrongQs.length} missed questions.`
                    : `模拟演示模式：已按当前错题组卷 ${wrongQs.length} 道薄弱专项重练题。`,
                )
              }
            />
          ) : (
            <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              {isEn ? 'No exam questions available in this course bundle.' : '当前课程包中暂无模拟考题。'}
            </div>
          )
        ) : (
          <AnalyticsDashboard
            key={`analytics:${scenarioId}`}
            focusSection={focusSection}
          />
        )}
      </main>

      {/* Real Knowledge Card Side Drawer — Click any concept in charts or tables to inspect! */}
      <ContextDrawer />
    </div>
  );
}

export function AnalyticsDemoApp({ courses }: { courses: CompiledCourse[] }) {
  const [scenarioId, setScenarioId] = useState<DemoScenarioId>('sprint_full');

  const demoBundle = useMemo(() => {
    const base = courses.find((c) => c.meta.id === 'ml-transformer-demo') ?? courses[0];
    return buildAnalyticsDemoDataset(base, scenarioId);
  }, [courses, scenarioId]);

  const demoCourses = useMemo(
    () => [demoBundle.course, ...courses.filter((c) => c.meta.id !== demoBundle.course.meta.id)],
    [demoBundle.course, courses],
  );

  return (
    <StudyProvider
      courses={demoCourses}
      initialRoute={{ view: 'analytics' }}
      isPortable
      sandboxSnapshot={demoBundle.snapshot}
    >
      <DemoShowcaseWorkspace
        bundle={demoBundle}
        scenarioId={scenarioId}
        onSelectScenario={setScenarioId}
      />
    </StudyProvider>
  );
}
