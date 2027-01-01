import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Info,
  Layers,
  Repeat,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { CompiledCourse, MasteryStatus } from '@schema/index';
import type {
  ConceptProgressRecord,
  ExamAttemptRecord,
  StoredFsrsCard,
} from '@/engine/db';
import {
  ACTIONABLE_COHORT_ORDER,
  PENETRATION_COHORT_META,
  buildConceptPenetrationMatrix,
  buildCrossExamTypeDrift,
  buildSamePaperLongitudinalSeries,
  type ActionablePenetrationCohort,
  type ConceptPenetrationMatrixResult,
  type CrossExamTypeDriftResult,
  type DriftTrendDirection,
  type LongitudinalPlainInsight,
  type LongitudinalTone,
  type PenetrationCohortKey,
  type QuestionTransitionBucket,
  type SamePaperLongitudinalResult,
} from '@/lib/exam-longitudinal';
import {
  CHART_COLORS,
  clampNum,
  formatCompactSec,
  scorePctFillColor,
  scorePctInkColor,
} from '@/components/charts/chart-primitives';
import {
  InteractiveChartLegendGroup,
  InteractiveChartLegendItem,
  SVG_MICRO_SCALE_CLASS,
  getSvgMicroScaleStyle,
  toggleMultiSelectKey,
} from '@/components/charts/InteractiveChartLegend';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { ChartResetButton } from '@/components/charts/ChartResetButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Public Callback & Component Contracts
// ---------------------------------------------------------------------------

export interface ExamArchiveQuestionTarget {
  examId: string;
  questionId: string;
  attemptId?: string;
  examTitle?: string;
}

export interface ExamArchiveLongitudinalPanelsProps {
  course: CompiledCourse;
  attempts: readonly ExamAttemptRecord[];
  conceptProgress: Record<string, ConceptProgressRecord>;
  fsrsCards: readonly StoredFsrsCard[];
  getConceptStatus: (conceptId: string) => MasteryStatus;
  onOpenQuestionDrawer: (target: ExamArchiveQuestionTarget) => void;
  onOpenConceptDrawer: (conceptId: string) => void;
  onBoostConcepts?: (conceptIds: string[]) => Promise<void> | void;
  className?: string;
}

// ---------------------------------------------------------------------------
// Shared Hairline Left-Bar Insight Strip (C12 Canvas-First, Zero Card Soup)
// ---------------------------------------------------------------------------

const TONE_STYLES: Record<
  LongitudinalTone,
  { border: string; bg: string; ink: string; Icon: typeof Info }
> = {
  ok: {
    border: CHART_COLORS.ok,
    bg: 'color-mix(in srgb, var(--sk-chart-ok, var(--sem-ok)) 5%, transparent)',
    ink: CHART_COLORS.okInk,
    Icon: CheckCircle2,
  },
  warn: {
    border: CHART_COLORS.warn,
    bg: 'color-mix(in srgb, var(--sk-chart-warn, var(--sem-warn)) 6%, transparent)',
    ink: CHART_COLORS.warnInk,
    Icon: AlertTriangle,
  },
  core: {
    border: CHART_COLORS.core,
    bg: 'color-mix(in srgb, var(--sk-chart-core, var(--sem-core)) 5%, transparent)',
    ink: CHART_COLORS.coreInk,
    Icon: AlertOctagon,
  },
  primary: {
    border: CHART_COLORS.primary,
    bg: 'color-mix(in srgb, var(--sk-chart-primary, var(--primary)) 5%, transparent)',
    ink: CHART_COLORS.primary,
    Icon: TrendingUp,
  },
  neutral: {
    border: 'var(--border-strong)',
    bg: 'color-mix(in srgb, var(--surface-subtle) 50%, transparent)',
    ink: CHART_COLORS.muted,
    Icon: Info,
  },
};

function HairlineInsightStrip({
  insight,
  testId,
}: {
  insight: LongitudinalPlainInsight;
  testId?: string;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const st = TONE_STYLES[insight.tone];
  const Icon = st.Icon;

  return (
    <aside
      data-testid={testId}
      className="border-l-[3px] pl-3.5 py-2 space-y-1"
      style={{ borderLeftColor: st.border, backgroundColor: st.bg }}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} style={{ color: st.ink }} />
        <span>{isEn ? insight.headlineEn : insight.headlineZh}</span>
      </div>
      <p className="text-[11.5px] leading-relaxed text-foreground/85">
        {isEn ? insight.detailEn : insight.detailZh}
      </p>
      <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
        <Compass
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          strokeWidth={1.75}
          style={{ color: st.ink }}
        />
        <span>{isEn ? insight.tipEn : insight.tipZh}</span>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Module 1: Same-Paper Multi-Attempt Longitudinal Panel
// ---------------------------------------------------------------------------

function SamePaperLongitudinalPanel({
  data,
  onOpenQuestionDrawer,
}: {
  data: SamePaperLongitudinalResult;
  onOpenQuestionDrawer: (target: ExamArchiveQuestionTarget) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [selectedExamId, setSelectedExamId] = useState<string>(data.papers[0]?.examId ?? '');
  const [funnelBaseline, setFunnelBaseline] = useState<'first' | 'prev'>('first');
  const [selectedBuckets, setSelectedBuckets] = useState<QuestionTransitionBucket[]>([]);
  const [hoveredBucket, setHoveredBucket] = useState<QuestionTransitionBucket | null>(null);
  const [hoveredAttemptIdx, setHoveredAttemptIdx] = useState<number | null>(null);
  const [showScoreLine, setShowScoreLine] = useState(true);
  const [showMasteryLine, setShowMasteryLine] = useState(true);
  const [showAvgSecBars, setShowAvgSecBars] = useState(true);
  const [hoveredSeries, setHoveredSeries] = useState<'score' | 'mastery' | 'sec' | null>(null);

  const activePaper =
    data.papers.find((p) => p.examId === selectedExamId) ?? data.papers[0] ?? null;

  if (!activePaper) {
    return (
      <section
        data-testid="longitudinal-same-paper-panel"
        className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn ? 'Same-Paper Multi-Attempt Trajectory' : '同卷多刷时序演进与逐题攻克漏斗'}
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {isEn
              ? `${data.totalCourseAttempts} attempt(s) across ${data.distinctExamCount} paper(s)`
              : `当前共 ${data.totalCourseAttempts} 场作答，覆盖 ${data.distinctExamCount} 套试卷`}
          </span>
        </div>
        <div className="border-l-2 border-border-strong pl-3.5 py-1.5 text-xs text-muted-foreground leading-relaxed">
          {isEn
            ? 'Retake any mock exam at least twice to track score & pacing curves and reveal newly mastered vs. persistent missed questions.'
            : '任意一套模拟卷完成 2 次及以上作答后，系统将自动绘制得分率、真实掌握率与耗时演进曲线，并标出「新攻克 / 顽固连错 / 波动复发」题号供一键复盘。'}
        </div>
      </section>
    );
  }

  const pts = activePaper.points;
  const funnel =
    funnelBaseline === 'first'
      ? activePaper.firstToLatestFunnel
      : activePaper.previousToLatestFunnel;

  // Dual-axis SVG coordinates
  const svgW = 580;
  const svgH = 188;
  const padL = 38;
  const padR = 40;
  const padT = 22;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxSec = Math.max(60, ...pts.map((p) => p.avgActiveSec * 1.25));
  const slotW = plotW / Math.max(1, pts.length);
  const barW = Math.min(34, Math.max(14, slotW * 0.36));

  const toX = (i: number) => padL + i * slotW + slotW / 2;
  const toPctY = (pct: number) => padT + plotH * (1 - clampNum(pct, 0, 100) / 100);
  const toSecY = (sec: number) => padT + plotH * (1 - clampNum(sec, 0, maxSec) / maxSec);

  const scorePoly = pts.map((p, i) => `${toX(i).toFixed(1)},${toPctY(p.scorePct).toFixed(1)}`).join(' ');
  const masteryPoly = pts
    .map((p, i) => `${toX(i).toFixed(1)},${toPctY(p.trueMasteryPct).toFixed(1)}`)
    .join(' ');
  const inspectedPt = hoveredAttemptIdx !== null ? pts[hoveredAttemptIdx] ?? null : pts[pts.length - 1];

  const bucketDefs: Array<{
    key: QuestionTransitionBucket;
    labelZh: string;
    labelEn: string;
    subZh: string;
    subEn: string;
    color: string;
    ink: string;
    items: typeof funnel.newlyMastered;
  }> = [
    {
      key: 'newlyMastered',
      labelZh: '新攻克',
      labelEn: 'Newly Mastered',
      subZh: '错 → 对',
      subEn: 'Miss → Right',
      color: CHART_COLORS.ok,
      ink: CHART_COLORS.okInk,
      items: funnel.newlyMastered,
    },
    {
      key: 'steadyMastered',
      labelZh: '稳固保持',
      labelEn: 'Steady Mastered',
      subZh: '对 → 对',
      subEn: 'Right → Right',
      color: CHART_COLORS.primary,
      ink: CHART_COLORS.primary,
      items: funnel.steadyMastered,
    },
    {
      key: 'persistentMissed',
      labelZh: '顽固连错',
      labelEn: 'Persistent Miss',
      subZh: '错 → 错',
      subEn: 'Miss → Miss',
      color: CHART_COLORS.core,
      ink: CHART_COLORS.coreInk,
      items: funnel.persistentMissed,
    },
    {
      key: 'regressed',
      labelZh: '波动复发',
      labelEn: 'Regressed',
      subZh: '对 → 错',
      subEn: 'Right → Miss',
      color: CHART_COLORS.warn,
      ink: CHART_COLORS.warnInk,
      items: funnel.regressed,
    },
  ];

  // Default visible question chips: prioritize selected buckets; when none selected, surface persistentMissed + regressed + newlyMastered
  const visibleBucketDefs =
    selectedBuckets.length > 0
      ? bucketDefs.filter((b) => selectedBuckets.includes(b.key))
      : bucketDefs.filter(
          (b) =>
            (b.key === 'persistentMissed' || b.key === 'regressed' || b.key === 'newlyMastered') &&
            b.items.length > 0,
        );

  const samePaperDirty =
    !showScoreLine ||
    !showMasteryLine ||
    !showAvgSecBars ||
    selectedBuckets.length > 0 ||
    funnelBaseline !== 'first' ||
    hoveredAttemptIdx !== null;

  const resetSamePaperPanel = () => {
    setShowScoreLine(true);
    setShowMasteryLine(true);
    setShowAvgSecBars(true);
    setSelectedBuckets([]);
    setFunnelBaseline('first');
    setHoveredAttemptIdx(null);
    setHoveredSeries(null);
    setHoveredBucket(null);
  };

  return (
    <section
      data-testid="longitudinal-same-paper-panel"
      className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Header + Multi-Paper Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Repeat className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn ? 'Same-Paper Multi-Attempt Trajectory' : '同卷多刷时序演进与逐题攻克漏斗'}
            </h2>
            <ChartResetButton
              testId="chart-reset-same-paper"
              active={samePaperDirty}
              onReset={resetSamePaperPanel}
              ariaLabel={
                isEn
                  ? 'Reset same-paper trajectory chart & funnel'
                  : '重置同卷多刷曲线显隐、迁移漏斗与对比基准'
              }
            />
            {data.papers.length === 1 && (
              <Badge size="compact" variant="primary" className="tabular-nums">
                {activePaper.attemptCount} {isEn ? 'attempts' : '次作答'}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {isEn
              ? 'Compare repeated attempts on the same paper across score, solid mastery, pacing, and question-by-question transitions.'
              : '纵向追踪同一试卷的得分率、真实掌握率与用时变化，点击任意失分/复发题号直达原题复盘。'}
          </p>
        </div>

        {data.papers.length > 1 && (
          <UnifiedSelect<string>
            data-testid="same-paper-selector"
            size="sm"
            align="end"
            value={activePaper.examId}
            onChange={(nextExamId) => {
              setSelectedExamId(nextExamId);
              setSelectedBuckets([]);
              setHoveredAttemptIdx(null);
              setHoveredBucket(null);
              setHoveredSeries(null);
            }}
            ariaLabel={isEn ? 'Select repeated exam paper' : '选择同卷多刷试卷'}
            wrapOptionLabels
            preferredPopoverWidth={460}
            className="w-full sm:w-auto sm:min-w-[340px] md:min-w-[420px] max-w-[540px]"
            triggerClassName="bg-surface-subtle/60 hover:bg-surface-subtle border-border"
            options={data.papers.map((p) => {
              const firstPt = p.points[0];
              const latestPt = p.points[p.points.length - 1];
              const deltaStr =
                p.scoreDeltaFirstToLatest > 0
                  ? `+${p.scoreDeltaFirstToLatest}%`
                  : `${p.scoreDeltaFirstToLatest}%`;
              const dateSpan =
                firstPt && latestPt && firstPt.dateLabel !== latestPt.dateLabel
                  ? `${firstPt.dateLabel} → ${latestPt.dateLabel}`
                  : latestPt?.dateLabel ?? '';
              return {
                value: p.examId,
                label: p.title,
                title: p.title,
                badge: isEn ? `${p.attemptCount} runs` : `${p.attemptCount} 次作答`,
                description: isEn
                  ? `Latest ${latestPt?.scorePct ?? 0}% (${deltaStr}) · ${dateSpan}`
                  : `最近得分 ${latestPt?.scorePct ?? 0}%（首末 ${deltaStr}）· ${dateSpan}`,
              };
            })}
            renderTriggerValue={(selected) => {
              if (!selected) return null;
              const matched = data.papers.find((p) => p.examId === selected.value);
              const countLabel = matched
                ? isEn
                  ? `${matched.attemptCount} runs`
                  : `${matched.attemptCount} 次作答`
                : selected.badge;
              return (
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden">
                  <span
                    className="truncate font-medium text-foreground"
                    title={selected.label}
                  >
                    {selected.label}
                  </span>
                  {countLabel ? (
                    <span className="shrink-0 rounded bg-primary-soft/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-primary tabular-nums">
                      {countLabel}
                    </span>
                  ) : null}
                </span>
              );
            }}
          />
        )}
      </div>

      {/* Hairline Asymmetric Longitudinal KPI Strip (Swiss Number-Unit + Personal Growth Delta + Mastery Framing) */}
      {(() => {
        const firstPt = pts[0];
        const latestPt = pts[pts.length - 1];
        const repairedCount = activePaper.firstToLatestFunnel.newlyMastered.length;
        const stubbornCount = activePaper.firstToLatestFunnel.persistentMissed.length;
        const scoreDelta = activePaper.scoreDeltaFirstToLatest;
        const masteryDelta = activePaper.trueMasteryDeltaFirstToLatest;
        const secDelta = activePaper.avgSecDeltaFirstToLatest;
        const overBudgetDelta = activePaper.overBudgetDeltaFirstToLatest;

        return (
          <div
            data-testid="same-paper-kpi-strip"
            className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border/75 border-y border-border/75 py-3 tabular-nums"
          >
            {/* Cell 1 (lg:col-span-4): Latest Exam Score + Prominent Personal Growth Delta */}
            <div className="lg:col-span-4 px-3 py-1.5 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground/85">
                  {isEn ? 'Latest Exam Score' : '最新实考得分率'}
                </span>
                <span className="font-mono text-[10.5px]">
                  {isEn ? `First ${firstPt.scorePct}%` : `首考 ${firstPt.scorePct}%`}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-2">
                <div className="flex items-baseline gap-0.5">
                  <span
                    className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight leading-none"
                    style={{ color: scorePctInkColor(latestPt.scorePct) }}
                  >
                    {latestPt.scorePct}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">%</span>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold',
                    scoreDelta > 0
                      ? 'bg-sem-ok-soft text-sem-ok'
                      : scoreDelta < 0
                        ? 'bg-sem-core-soft text-sem-core'
                        : 'bg-surface-subtle text-muted-foreground',
                  )}
                >
                  {scoreDelta > 0 ? (
                    <ArrowUpRight className="h-3 w-3" strokeWidth={2} />
                  ) : scoreDelta < 0 ? (
                    <ArrowDownRight className="h-3 w-3" strokeWidth={2} />
                  ) : null}
                  {scoreDelta > 0 ? `+${scoreDelta}%` : `${scoreDelta}%`}
                </span>
              </div>

              <div className="text-[11px] text-muted-foreground">
                {scoreDelta > 0
                  ? isEn
                    ? `Up ${scoreDelta} pts across ${activePaper.attemptCount} attempts`
                    : `${activePaper.attemptCount} 次复刷累计提分 +${scoreDelta}%`
                  : scoreDelta < 0
                    ? isEn
                      ? `Down ${Math.abs(scoreDelta)} pts vs attempt #1`
                      : `较首考回落 ${Math.abs(scoreDelta)}%，重点核查下方复发题`
                    : isEn
                      ? `Steady across ${activePaper.attemptCount} attempts`
                      : `与首考得分持平（共 ${activePaper.attemptCount} 场）`}
              </div>
            </div>

            {/* Cells 2-4 (lg:col-span-8 -> 3 equal subordinate cells) */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/75">
              {/* Cell 2: Solid Mastery */}
              <div className="px-3 py-1.5 flex flex-col justify-between gap-1.5">
                <div className="text-[11px] text-muted-foreground">
                  {isEn ? 'Solid Mastery' : '真实掌握率'}
                </div>
                <div className="flex items-baseline gap-2">
                  <div className="flex items-baseline gap-0.5">
                    <span className="font-mono text-xl sm:text-2xl font-bold tracking-tight leading-none text-foreground">
                      {latestPt.trueMasteryPct}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">%</span>
                  </div>
                  <span
                    className="font-mono text-[11px] font-semibold"
                    style={{
                      color:
                        masteryDelta > 0
                          ? CHART_COLORS.okInk
                          : masteryDelta < 0
                            ? CHART_COLORS.coreInk
                            : CHART_COLORS.muted,
                    }}
                  >
                    {masteryDelta > 0 ? `+${masteryDelta}%` : `${masteryDelta}%`}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {isEn
                    ? `First attempt ${firstPt.trueMasteryPct}%`
                    : `首考扎实率 ${firstPt.trueMasteryPct}%`}
                </div>
              </div>

              {/* Cell 3: Avg Focus Time (Pace Improvement) */}
              <div className="px-3 py-1.5 flex flex-col justify-between gap-1.5">
                <div className="text-[11px] text-muted-foreground">
                  {isEn ? 'Avg Focus Time' : '均题专注耗时'}
                </div>
                <div className="flex items-baseline gap-2">
                  <div className="flex items-baseline gap-0.5">
                    <span className="font-mono text-xl sm:text-2xl font-bold tracking-tight leading-none text-foreground">
                      {latestPt.avgActiveSec}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">s</span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold',
                      secDelta < 0
                        ? 'bg-sem-ok-soft text-sem-ok'
                        : secDelta > 10
                          ? 'bg-sem-warn-soft text-sem-warn'
                          : 'text-muted-foreground',
                    )}
                  >
                    {secDelta < 0
                      ? isEn
                        ? `${Math.abs(secDelta)}s faster`
                        : `提速 ${Math.abs(secDelta)}s`
                      : secDelta > 0
                        ? `+${secDelta}s`
                        : '0s'}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {isEn
                    ? `First ${firstPt.avgActiveSec}s · Over-budget ${latestPt.overBudgetCount}${overBudgetDelta !== 0 ? ` (${overBudgetDelta > 0 ? `+${overBudgetDelta}` : overBudgetDelta})` : ''}`
                    : `首考 ${firstPt.avgActiveSec}s · 超时 ${latestPt.overBudgetCount} 题${overBudgetDelta !== 0 ? `（${overBudgetDelta > 0 ? `+${overBudgetDelta}` : overBudgetDelta}）` : ''}`}
                </div>
              </div>

              {/* Cell 4: Mastery Framing — Error Recovery & Stubborn Closure */}
              <div className="px-3 py-1.5 flex flex-col justify-between gap-1.5">
                <div className="text-[11px] text-muted-foreground">
                  {isEn ? 'Error Recovery' : '错题攻克闭环'}
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      'font-mono text-xl sm:text-2xl font-bold tracking-tight leading-none',
                      repairedCount > 0 ? 'text-sem-ok' : 'text-foreground',
                    )}
                  >
                    {repairedCount}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {isEn ? 'fixed' : '道已修复'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px]">
                  <span className={repairedCount > 0 ? 'font-medium text-sem-ok' : 'text-muted-foreground'}>
                    {isEn
                      ? `Fixed ${repairedCount} past error${repairedCount === 1 ? '' : 's'}`
                      : `已修复 ${repairedCount} 道历史错题`}
                  </span>
                  <span aria-hidden="true" className="text-muted-foreground/60">·</span>
                  <span
                    className={
                      stubbornCount > 0 ? 'font-medium text-sem-core' : 'text-muted-foreground'
                    }
                  >
                    {isEn
                      ? `${stubbornCount} stubborn left`
                      : `待闭环 ${stubbornCount} 道顽固题`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Main Split: Dual-Axis SVG Trajectory (Left) + Clickable Question Transition Funnel (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:divide-x divide-border/75">
        {/* Left: Dual-Axis SVG Trendline */}
        <div className="lg:col-span-7 space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <InteractiveChartLegendGroup ariaLabel={isEn ? 'Toggle trend series' : '切换时序图例'}>
              <InteractiveChartLegendItem
                mode="reference"
                active={showScoreLine}
                hovered={hoveredSeries === 'score'}
                indicator="solid-line"
                color={CHART_COLORS.primary}
                label={isEn ? 'Score %' : '实考得分率'}
                onToggle={() => setShowScoreLine((v) => !v)}
                onHoverChange={(h) => setHoveredSeries(h ? 'score' : null)}
                testId="same-paper-legend-score"
              />
              <InteractiveChartLegendItem
                mode="reference"
                active={showMasteryLine}
                hovered={hoveredSeries === 'mastery'}
                indicator="dashed-line"
                color={CHART_COLORS.ok}
                label={isEn ? 'Solid Mastery %' : '真实掌握率'}
                onToggle={() => setShowMasteryLine((v) => !v)}
                onHoverChange={(h) => setHoveredSeries(h ? 'mastery' : null)}
                testId="same-paper-legend-mastery"
              />
              <InteractiveChartLegendItem
                mode="reference"
                active={showAvgSecBars}
                hovered={hoveredSeries === 'sec'}
                indicator="square"
                color={CHART_COLORS.warn}
                label={isEn ? 'Avg sec (right)' : '均题耗时（右轴）'}
                onToggle={() => setShowAvgSecBars((v) => !v)}
                onHoverChange={(h) => setHoveredSeries(h ? 'sec' : null)}
                testId="same-paper-legend-sec"
              />
            </InteractiveChartLegendGroup>
          </div>

          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            role="img"
            aria-label={isEn ? 'Same-paper multi-attempt trajectory' : '同卷多刷得分与用时双轴演进图'}
            className="w-full h-auto overflow-visible select-none"
          >
            {[0, 50, 80, 100].map((v) => {
              const y = toPctY(v);
              return (
                <g key={v}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke={v === 80 ? CHART_COLORS.ok : CHART_COLORS.border}
                    strokeOpacity={v === 80 ? 0.5 : 1}
                    strokeDasharray={v === 0 ? undefined : '2,3'}
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={9.5}
                    fill={CHART_COLORS.muted}
                    className="font-mono"
                  >
                    {v}%
                  </text>
                  <text
                    x={svgW - padR + 6}
                    y={y + 3}
                    textAnchor="start"
                    fontSize={9.5}
                    fill={CHART_COLORS.muted}
                    className="font-mono"
                  >
                    {Math.round((v / 100) * maxSec)}s
                  </text>
                </g>
              );
            })}

            {/* Avg Focus Time Background Bars */}
            {showAvgSecBars &&
              pts.map((p, i) => {
                const cx = toX(i);
                const y = toSecY(p.avgActiveSec);
                const h = padT + plotH - y;
                const isEmph = hoveredAttemptIdx === i || hoveredSeries === 'sec';
                const isSoft = hoveredSeries !== null && hoveredSeries !== 'sec';
                return (
                  <rect
                    key={`bar-${p.attemptId}`}
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(2, h)}
                    rx={3}
                    fill={CHART_COLORS.warnSoft}
                    stroke={CHART_COLORS.warn}
                    strokeWidth={isEmph ? 1.5 : 1}
                    fillOpacity={isSoft ? 0.2 : isEmph ? 0.9 : 0.65}
                    className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
                    style={getSvgMicroScaleStyle(isEmph, 'center bottom', 1.04)}
                  />
                );
              })}

            {/* True Mastery Dashed Polyline */}
            {showMasteryLine && pts.length >= 2 && (
              <polyline
                fill="none"
                stroke={CHART_COLORS.ok}
                strokeWidth={hoveredSeries === 'mastery' ? 2.5 : 1.7}
                strokeOpacity={hoveredSeries !== null && hoveredSeries !== 'mastery' ? 0.25 : 0.9}
                strokeDasharray="4,3"
                strokeLinejoin="round"
                points={masteryPoly}
                className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
              />
            )}

            {/* Score Solid Polyline */}
            {showScoreLine && pts.length >= 2 && (
              <polyline
                fill="none"
                stroke={CHART_COLORS.primary}
                strokeWidth={hoveredSeries === 'score' ? 2.8 : 2.1}
                strokeOpacity={hoveredSeries !== null && hoveredSeries !== 'score' ? 0.25 : 1}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={scorePoly}
                className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
              />
            )}

            {/* Interactive Attempt Columns & Nodes */}
            {pts.map((p, i) => {
              const cx = toX(i);
              const sy = toPctY(p.scorePct);
              const my = toPctY(p.trueMasteryPct);
              const isHov = hoveredAttemptIdx === i;
              return (
                <g
                  key={p.attemptId}
                  onMouseEnter={() => setHoveredAttemptIdx(i)}
                  onMouseLeave={() => setHoveredAttemptIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={padL + i * slotW}
                    y={padT}
                    width={slotW}
                    height={plotH + 24}
                    fill="transparent"
                  />
                  {showMasteryLine && (
                    <circle
                      cx={cx}
                      cy={my}
                      r={isHov || hoveredSeries === 'mastery' ? 4.5 : 3.2}
                      fill={CHART_COLORS.surface}
                      stroke={CHART_COLORS.ok}
                      strokeWidth={1.8}
                      opacity={hoveredSeries !== null && hoveredSeries !== 'mastery' ? 0.25 : 1}
                      className={SVG_MICRO_SCALE_CLASS}
                    />
                  )}
                  {showScoreLine && (
                    <>
                      <circle
                        cx={cx}
                        cy={sy}
                        r={isHov || hoveredSeries === 'score' ? 5.2 : 3.8}
                        fill={CHART_COLORS.surface}
                        stroke={CHART_COLORS.primary}
                        strokeWidth={2.2}
                        opacity={hoveredSeries !== null && hoveredSeries !== 'score' ? 0.25 : 1}
                        className={SVG_MICRO_SCALE_CLASS}
                      />
                      <text
                        x={cx}
                        y={Math.max(12, sy - 8)}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={600}
                        fill={CHART_COLORS.primary}
                        className="font-mono"
                      >
                        {p.scorePct}%
                      </text>
                    </>
                  )}
                  <text
                    x={cx}
                    y={padT + plotH + 14}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={isHov ? 600 : 500}
                    fill={isHov ? CHART_COLORS.fg : CHART_COLORS.muted}
                    className="font-mono"
                  >
                    #{p.attemptNumber} · {p.dateLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Single-Line Readout Strip */}
          {inspectedPt && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">
                {isEn
                  ? `Attempt #${inspectedPt.attemptNumber} (${inspectedPt.dateLabel})`
                  : `第 ${inspectedPt.attemptNumber} 次作答（${inspectedPt.dateLabel}）`}
              </span>
              <span className="font-mono">
                {isEn
                  ? `Score ${inspectedPt.scorePct}% · Mastery ${inspectedPt.trueMasteryPct}% · Avg ${inspectedPt.avgActiveSec}s · Over budget ${inspectedPt.overBudgetCount}`
                  : `得分 ${inspectedPt.scorePct}% · 真实掌握 ${inspectedPt.trueMasteryPct}% · 均耗 ${inspectedPt.avgActiveSec}s · 超时 ${inspectedPt.overBudgetCount} 题`}
              </span>
            </div>
          )}
        </div>

        {/* Right: 4-Bucket Clickable Question Transition Funnel */}
        <div className="lg:col-span-5 lg:pl-6 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {isEn ? 'Question Outcome Transitions' : '逐题攻克迁移漏斗'}
            </span>
            {pts.length >= 3 ? (
              <SegmentedControl<'first' | 'prev'>
                size="xs"
                ariaLabel={isEn ? 'Comparison baseline' : '对比基准'}
                value={funnelBaseline}
                onChange={setFunnelBaseline}
                items={
                  [
                    { id: 'first', label: isEn ? 'First → Latest' : '首考 → 末考' },
                    { id: 'prev', label: isEn ? 'Prev → Latest' : '上次 → 本次' },
                  ] as SegmentedControlItem<'first' | 'prev'>[]
                }
              />
            ) : (
              <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {funnel.fromLabel} → {funnel.toLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 tabular-nums">
            {bucketDefs.map((b) => {
              const isSelected = selectedBuckets.includes(b.key);
              const isDimmed = selectedBuckets.length > 0 && !isSelected;
              const isHov = hoveredBucket === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  data-testid={`transition-bucket-${b.key}`}
                  aria-pressed={isSelected}
                  onClick={() =>
                    setSelectedBuckets((prev) => toggleMultiSelectKey(prev, b.key))
                  }
                  onMouseEnter={() => setHoveredBucket(b.key)}
                  onMouseLeave={() => setHoveredBucket(null)}
                  className={cn(
                    'rounded-lg border px-2.5 py-2 text-left cursor-pointer',
                    'transition-[transform,opacity,border-color,background-color] duration-150 ease-out',
                    'hover:scale-[1.03] active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none',
                    isSelected
                      ? 'shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                      : isDimmed
                        ? 'border-border/60 bg-transparent opacity-50 hover:opacity-100'
                        : 'border-border/75 bg-surface-subtle/25 hover:border-border-strong',
                  )}
                  style={
                    isSelected
                      ? {
                          borderColor: `color-mix(in srgb, ${b.color} 70%, var(--border))`,
                          backgroundColor: `color-mix(in srgb, ${b.color} 11%, var(--surface))`,
                        }
                      : isHov
                        ? { borderColor: `color-mix(in srgb, ${b.color} 55%, var(--border))` }
                        : undefined
                  }
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: b.color }}
                      />
                      {isEn ? b.labelEn : b.labelZh}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {isEn ? b.subEn : b.subZh}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 font-mono text-sm">
                    <strong style={{ color: b.items.length > 0 ? b.ink : undefined }}>
                      {b.items.length}
                    </strong>
                    <span className="text-[10.5px] text-muted-foreground">
                      {isEn ? 'qs' : '题'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Clickable Question Number Pills -> Open Question Drawer */}
          <div className="space-y-2 pt-1">
            {visibleBucketDefs.length > 0 ? (
              visibleBucketDefs.map((b) =>
                b.items.length > 0 ? (
                  <div key={`list-${b.key}`} className="space-y-1">
                    <div className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? `${b.labelEn} (${b.items.length})` : `${b.labelZh}（${b.items.length} 题 · 点击直达原题）`}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {b.items.map((item) => (
                        <button
                          key={`${b.key}-${item.questionId}`}
                          type="button"
                          data-testid={`transition-question-pill-${item.questionId}`}
                          title={`${item.stemPreview} (${item.fromActiveSec}s → ${item.toActiveSec}s)`}
                          onClick={() =>
                            onOpenQuestionDrawer({
                              examId: item.examId,
                              questionId: item.questionId,
                              attemptId: item.latestAttemptId,
                              examTitle: activePaper.title,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-surface-subtle/35 px-2 py-0.5 font-mono text-[11px] text-foreground transition-[transform,border-color] duration-150 hover:scale-[1.04] hover:border-primary/60 hover:text-primary motion-reduce:transform-none cursor-pointer"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: b.color }}
                          />
                          <span>Q{item.questionNumber}</span>
                          <ArrowUpRight className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null,
              )
            ) : (
              <p className="text-[11px] text-muted-foreground">
                {isEn
                  ? 'Click any bucket above to inspect its question numbers.'
                  : '点击上方任意漏斗格即可展开对应题号并一键复盘。'}
              </p>
            )}
          </div>
        </div>
      </div>

      <HairlineInsightStrip insight={activePaper.insight} testId="same-paper-insight" />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Module 2: Cross-Exam Assessment Type & Difficulty Band Drift Panel
// ---------------------------------------------------------------------------

function CrossExamTypeDriftPanel({
  data,
  onOpenQuestionDrawer,
}: {
  data: CrossExamTypeDriftResult;
  onOpenQuestionDrawer: (target: ExamArchiveQuestionTarget) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [selectedTrends, setSelectedTrends] = useState<DriftTrendDirection[]>([]);
  const [hoveredTrend, setHoveredTrend] = useState<DriftTrendDirection | null>(null);
  const [expandedType, setExpandedType] = useState<string | null>(null);

  const trendCounts = useMemo(() => {
    const counts: Record<DriftTrendDirection, number> = {
      improving: 0,
      steady: 0,
      declining: 0,
      single: 0,
    };
    for (const row of data.assessmentTypes) counts[row.trend]++;
    return counts;
  }, [data.assessmentTypes]);

  const visibleTypes = useMemo(
    () =>
      selectedTrends.length === 0
        ? data.assessmentTypes
        : data.assessmentTypes.filter((r) => selectedTrends.includes(r.trend)),
    [data.assessmentTypes, selectedTrends],
  );

  const hasAssessmentTypes = data.assessmentTypes.length > 0;
  const hasDifficultyBands = data.difficultyBands.length > 0;

  if (data.attemptCount === 0 || (!hasAssessmentTypes && !hasDifficultyBands)) {
    return (
      <section
        data-testid="longitudinal-type-drift-panel"
        className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            {isEn ? 'Cross-Exam Type & Difficulty Drift' : '跨卷考察题型与 5 档难度演变'}
          </h2>
        </div>
        <HairlineInsightStrip insight={data.insight} testId="type-drift-insight" />
      </section>
    );
  }

  const typeDriftDirty = selectedTrends.length > 0 || expandedType !== null;
  const resetTypeDriftPanel = () => {
    setSelectedTrends([]);
    setHoveredTrend(null);
    setExpandedType(null);
  };

  return (
    <section
      data-testid="longitudinal-type-drift-panel"
      className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Header + Multi-Select Trend Filter Legend */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn ? 'Cross-Exam Type & Difficulty Drift' : '跨卷考察题型与 5 档难度演变'}
            </h2>
            <ChartResetButton
              testId="chart-reset-type-drift"
              active={typeDriftDirty}
              onReset={resetTypeDriftPanel}
              ariaLabel={
                isEn
                  ? 'Reset cross-exam type drift filter & expanded rows'
                  : '重置跨卷题型演变筛选与展开行'
              }
            />
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {isEn ? `${data.attemptCount} exam(s)` : `跨 ${data.attemptCount} 场汇总`}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {hasAssessmentTypes
              ? isEn
                ? 'Hollow dot = early attempts · Solid dot = recent attempts. Click any row to inspect per-exam trend and missed items.'
                : '空心圆 = 早期场次得分率，实心圆 = 近期场次得分率；点击任意题型展开历场趋势与错题直达。'
              : isEn
                ? 'Questions in this course have no fine-grained type tags yet; tracking cross-exam accuracy and focus time across difficulty bands below.'
                : '当前课程试题未标注细分考察题型，已自动按 5 档难度带统计跨卷得分率与用时演变。'}
          </p>
        </div>

        {hasAssessmentTypes && (
          <InteractiveChartLegendGroup ariaLabel={isEn ? 'Filter question types by drift direction' : '按演变方向多选筛选题型'}>
            {(
              [
                { key: 'improving' as const, zh: '进步中', en: 'Improving', color: CHART_COLORS.ok },
                { key: 'steady' as const, zh: '平稳', en: 'Steady', color: CHART_COLORS.primary },
                { key: 'declining' as const, zh: '下滑中', en: 'Declining', color: CHART_COLORS.core },
                { key: 'single' as const, zh: '单场基线', en: 'Baseline', color: CHART_COLORS.neutral },
              ] as const
            ).map((item) => {
              if (trendCounts[item.key] === 0) return null;
              const active = selectedTrends.includes(item.key);
              return (
                <InteractiveChartLegendItem
                  key={item.key}
                  mode="series"
                  active={active}
                  dimmed={selectedTrends.length > 0 && !active}
                  hovered={hoveredTrend === item.key}
                  indicator="dot"
                  color={item.color}
                  label={isEn ? item.en : item.zh}
                  count={trendCounts[item.key]}
                  onToggle={() => setSelectedTrends((prev) => toggleMultiSelectKey(prev, item.key))}
                  onHoverChange={(h) => setHoveredTrend(h ? item.key : null)}
                  testId={`type-drift-legend-${item.key}`}
                />
              );
            })}
          </InteractiveChartLegendGroup>
        )}
      </div>

      {/* 2 Highlight Callout Strips (Fastest Improving & Persistent Weak) */}
      {hasAssessmentTypes && (data.fastestImprovingType || data.persistentWeakType) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-border/75 border-y border-border/75 py-2.5 text-xs">
          <div className="px-3 py-1 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <ArrowUpRight className="h-3.5 w-3.5 text-sem-ok shrink-0" strokeWidth={1.75} />
              {isEn ? 'Fastest Improving Type' : '进步最快题型'}
            </span>
            {data.fastestImprovingType ? (
              <span className="font-medium text-foreground tabular-nums">
                {isEn ? data.fastestImprovingType.shortEn : data.fastestImprovingType.shortZh}{' '}
                <strong className="font-mono text-sem-ok">
                  +{data.fastestImprovingType.accuracyDeltaPct}%
                </strong>
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
          <div className="px-3 py-1 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <TrendingDown className="h-3.5 w-3.5 text-sem-core shrink-0" strokeWidth={1.75} />
              {isEn ? 'Persistent Cross-Exam Weak Type' : '跨卷顽固失分题型'}
            </span>
            {data.persistentWeakType ? (
              <span className="font-medium text-foreground tabular-nums">
                {isEn ? data.persistentWeakType.shortEn : data.persistentWeakType.shortZh}{' '}
                <strong className="font-mono text-sem-core">
                  {data.persistentWeakType.recentAccuracyPct}%
                </strong>
              </span>
            ) : (
              <span className="text-sem-ok font-medium">
                {isEn ? 'None (<70%)' : '暂无持续偏弱项'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Assessment Type Dumbbell / Arrow-Target Drift Rows */}
      {hasAssessmentTypes && (
      <div className="divide-y divide-border/70">
        {visibleTypes.map((row) => {
          const isOpen = expandedType === row.type;
          const isHovMatch = hoveredTrend === row.trend;
          const isHovDim = hoveredTrend !== null && hoveredTrend !== row.trend;
          const deltaColor =
            row.accuracyDeltaPct === null
              ? CHART_COLORS.muted
              : row.accuracyDeltaPct >= 5
                ? CHART_COLORS.okInk
                : row.accuracyDeltaPct <= -5
                  ? CHART_COLORS.coreInk
                  : CHART_COLORS.primary;
          const lineColor =
            row.accuracyDeltaPct === null
              ? scorePctFillColor(row.overallAccuracyPct)
              : row.accuracyDeltaPct >= 5
                ? CHART_COLORS.ok
                : row.accuracyDeltaPct <= -5
                  ? CHART_COLORS.core
                  : CHART_COLORS.primary;

          const earlyPos = clampNum(row.earlyAccuracyPct, 0, 100);
          const recentPos = clampNum(row.recentAccuracyPct, 0, 100);
          const minPos = Math.min(earlyPos, recentPos);
          const span = Math.abs(recentPos - earlyPos);

          return (
            <div
              key={row.type}
              data-testid={`type-drift-row-${row.type}`}
              className={cn(
                'transition-opacity duration-150',
                isHovDim && 'opacity-35',
              )}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setExpandedType((prev) => (prev === row.type ? null : row.type))}
                className={cn(
                  'w-full py-2.5 px-1.5 text-left grid grid-cols-1 md:grid-cols-12 items-center gap-2.5 cursor-pointer rounded-md',
                  'transition-[transform,background-color] duration-150 ease-out hover:bg-surface-subtle/40 hover:scale-[1.005] motion-reduce:transform-none',
                  isHovMatch && 'bg-surface-subtle/45',
                )}
              >
                {/* Left: Expand icon + Type name + category */}
                <div className="md:col-span-4 flex items-center gap-2 min-w-0">
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.75} />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.75} />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-foreground truncate">
                        {isEn ? row.labelEn : row.labelZh}
                      </span>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {row.category === 'objective'
                          ? isEn
                            ? 'Obj'
                            : '客观'
                          : isEn
                            ? 'Subj'
                            : '主观'}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-muted-foreground font-mono tabular-nums">
                      {isEn
                        ? `${row.totalQuestions} Qs · ${row.attemptSpanCount} exam(s)`
                        : `${row.totalQuestions} 题 · 跨 ${row.attemptSpanCount} 场`}
                    </div>
                  </div>
                </div>

                {/* Middle: Early -> Recent Arrow-Target Track */}
                <div className="md:col-span-5 flex items-center gap-2.5">
                  <span className="w-9 text-right font-mono text-[11px] text-muted-foreground tabular-nums shrink-0">
                    {row.earlyAccuracyPct}%
                  </span>
                  <div className="relative flex-1 h-4 flex items-center">
                    <div className="w-full h-1 rounded-full bg-surface-subtle" />
                    {/* 75% guide tick */}
                    <div
                      className="absolute top-0.5 bottom-0.5 w-px bg-border-strong/70"
                      style={{ left: '75%' }}
                    />
                    {/* Delta connector segment */}
                    {row.accuracyDeltaPct !== null && span > 0 && (
                      <div
                        className="absolute h-1.5 rounded-full"
                        style={{
                          left: `${minPos}%`,
                          width: `${Math.max(1.5, span)}%`,
                          backgroundColor: lineColor,
                          opacity: 0.72,
                        }}
                      />
                    )}
                    {/* Early hollow circle */}
                    {row.accuracyDeltaPct !== null && (
                      <span
                        className="absolute h-2.5 w-2.5 -ml-1.25 rounded-full border-[1.75px] bg-surface"
                        style={{ left: `${earlyPos}%`, borderColor: lineColor }}
                        title={isEn ? `Early ${row.earlyAccuracyPct}%` : `早期 ${row.earlyAccuracyPct}%`}
                      />
                    )}
                    {/* Recent solid circle */}
                    <span
                      className="absolute h-3 w-3 -ml-1.5 rounded-full shadow-xs"
                      style={{
                        left: `${recentPos}%`,
                        backgroundColor: scorePctFillColor(row.recentAccuracyPct),
                      }}
                      title={isEn ? `Recent ${row.recentAccuracyPct}%` : `近期 ${row.recentAccuracyPct}%`}
                    />
                  </div>
                  <span
                    className="w-10 font-mono text-[11.5px] font-semibold tabular-nums shrink-0"
                    style={{ color: scorePctInkColor(row.recentAccuracyPct) }}
                  >
                    {row.recentAccuracyPct}%
                  </span>
                </div>

                {/* Right: Accuracy Delta & Focus Time Drift */}
                <div className="md:col-span-3 flex items-center justify-end gap-2.5 font-mono text-[11px] tabular-nums">
                  <span className="font-semibold" style={{ color: deltaColor }}>
                    {row.accuracyDeltaPct === null
                      ? isEn
                        ? '1st'
                        : '首场'
                      : row.accuracyDeltaPct > 0
                        ? `+${row.accuracyDeltaPct}%`
                        : `${row.accuracyDeltaPct}%`}
                  </span>
                  <span className="text-muted-foreground">
                    {row.secDelta === null
                      ? formatCompactSec(row.overallAvgSec, locale)
                      : `${row.earlyAvgSec}s→${row.recentAvgSec}s`}
                  </span>
                </div>
              </button>

              {/* Expanded Details: Per-Attempt Mini-Trajectory + Clickable Missed Questions */}
              {isOpen && (
                <div className="pb-3 pt-1 pl-6 pr-2 space-y-2.5 text-xs">
                  <p className="text-[11.5px] text-muted-foreground leading-relaxed">
                    <strong className="font-medium text-foreground">
                      {isEn ? 'Targeted strategy: ' : '破题建议：'}
                    </strong>
                    {isEn ? row.strategyTipEn : row.strategyTipZh}
                  </p>

                  {row.points.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.points.map((pt, idx) => (
                        <span
                          key={`${row.type}-${pt.attemptId}`}
                          className="inline-flex items-center gap-1.5 rounded border border-border/75 bg-surface-subtle/30 px-2 py-0.5 font-mono text-[10.5px] tabular-nums"
                        >
                          <span className="text-muted-foreground">
                            {pt.dateLabel}
                          </span>
                          <strong style={{ color: scorePctInkColor(pt.accuracyPct) }}>
                            {pt.accuracyPct}%
                          </strong>
                          <span className="text-muted-foreground">{pt.avgActiveSec}s</span>
                          {idx < row.points.length - 1 && (
                            <ArrowRight className="h-2.5 w-2.5 text-muted-foreground/70" strokeWidth={1.75} />
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {row.recentMissedQuestions.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-medium text-muted-foreground">
                        {isEn ? 'Recent missed questions (click to inspect)' : '近期该题型失分题（点击直达原题抽屉）'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {row.recentMissedQuestions.map((mq) => (
                          <button
                            key={`${mq.attemptId}-${mq.questionId}`}
                            type="button"
                            onClick={() =>
                              onOpenQuestionDrawer({
                                examId: mq.examId,
                                questionId: mq.questionId,
                                attemptId: mq.attemptId,
                                examTitle: mq.examTitle,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-md border border-sem-core/35 bg-sem-core-soft/25 px-2 py-0.5 text-[11px] text-foreground hover:border-sem-core hover:scale-[1.03] transition-transform duration-150 motion-reduce:transform-none cursor-pointer"
                            title={mq.stemPreview}
                          >
                            <span className="font-mono font-semibold text-sem-core">
                              Q{mq.questionNumber}
                            </span>
                            <span className="max-w-[180px] truncate text-muted-foreground">
                              {mq.stemPreview}
                            </span>
                            <ArrowUpRight className="h-3 w-3 text-sem-core shrink-0" strokeWidth={1.75} />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* 5-Band Difficulty Drift Strip (Hairline Separated) */}
      {data.difficultyBands.length > 0 && (
        <div className={cn('space-y-2', hasAssessmentTypes && 'pt-3 border-t border-border/70')}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">
              {isEn ? '5-Band Difficulty Evolution' : '5 档难度带得分率与用时迁移'}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {isEn ? 'Early → Recent accuracy & avg time' : '早期 → 近期得分率及均题耗时'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-border/70 border-y border-border/70 py-2 tabular-nums">
            {data.difficultyBands.map((b) => {
              const delta = b.accuracyDeltaPct;
              return (
                <div
                  key={b.band}
                  data-testid={`difficulty-drift-band-${b.band}`}
                  className="px-2.5 py-1 space-y-1 transition-transform duration-150 hover:scale-[1.02] motion-reduce:transform-none"
                >
                  <div className="flex items-center justify-between gap-1 text-[10.5px]">
                    <span className="font-medium text-foreground">
                      {isEn ? b.labelEn : b.labelZh}
                    </span>
                    <span className="font-mono text-muted-foreground">{b.rangeLabel}</span>
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono text-xs">
                    <strong style={{ color: scorePctInkColor(b.recentAccuracyPct) }}>
                      {b.recentAccuracyPct}%
                    </strong>
                    {delta !== null ? (
                      <span
                        className="inline-flex items-center text-[10.5px] font-medium"
                        style={{
                          color:
                            delta > 0
                              ? CHART_COLORS.okInk
                              : delta < 0
                                ? CHART_COLORS.coreInk
                                : CHART_COLORS.muted,
                        }}
                      >
                        {delta > 0 ? (
                          <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                        ) : delta < 0 ? (
                          <ArrowDownRight className="h-3 w-3" strokeWidth={1.75} />
                        ) : null}
                        {delta > 0 ? `+${delta}%` : `${delta}%`}
                      </span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">
                        {b.questionCount}
                        {isEn ? 'q' : '题'}
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface-subtle overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${clampNum(b.recentAccuracyPct, 4, 100)}%`,
                        backgroundColor: scorePctFillColor(b.recentAccuracyPct),
                      }}
                    />
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {b.secDelta !== null
                      ? `${b.earlyAvgSec}s → ${b.recentAvgSec}s`
                      : `${b.overallAvgSec}s · ${b.questionCount}${isEn ? 'q' : '题'}`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <HairlineInsightStrip insight={data.insight} testId="type-drift-insight" />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Module 3: 4-Layer Concept Penetration Matrix Panel
// ---------------------------------------------------------------------------

const COHORT_COLOR: Record<PenetrationCohortKey, string> = {
  false_mastery_blindspot: CHART_COLORS.warn,
  full_chain_hardcore: CHART_COLORS.core,
  retention_slip_risk: CHART_COLORS.primary,
  underestimated_solid: CHART_COLORS.ok,
  balanced_track: CHART_COLORS.neutral,
};

const COHORT_BADGE_VARIANT: Record<
  PenetrationCohortKey,
  'warn' | 'core' | 'primary' | 'ok' | 'neutral'
> = {
  false_mastery_blindspot: 'warn',
  full_chain_hardcore: 'core',
  retention_slip_risk: 'primary',
  underestimated_solid: 'ok',
  balanced_track: 'neutral',
};

function ConceptPenetrationMatrixPanel({
  data,
  onOpenConceptDrawer,
  onOpenQuestionDrawer,
  onBoostConcepts,
}: {
  data: ConceptPenetrationMatrixResult;
  onOpenConceptDrawer: (conceptId: string) => void;
  onOpenQuestionDrawer: (target: ExamArchiveQuestionTarget) => void;
  onBoostConcepts?: (conceptIds: string[]) => Promise<void> | void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [selectedCohorts, setSelectedCohorts] = useState<ActionablePenetrationCohort[]>([]);
  const [hoveredCohort, setHoveredCohort] = useState<ActionablePenetrationCohort | null>(null);
  const [includeBalanced, setIncludeBalanced] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);
  const [boostingAll, setBoostingAll] = useState(false);
  const [boostedAllDone, setBoostedAllDone] = useState(false);
  const [boostedSingleIds, setBoostedSingleIds] = useState<Record<string, boolean>>({});

  const visibleRows = useMemo(() => {
    if (selectedCohorts.length > 0) {
      return data.rows.filter(
        (r) =>
          r.cohort !== 'balanced_track' &&
          selectedCohorts.includes(r.cohort as ActionablePenetrationCohort),
      );
    }
    if (includeBalanced || data.actionableRows.length === 0) {
      return data.rows;
    }
    return data.actionableRows;
  }, [data.rows, data.actionableRows, selectedCohorts, includeBalanced]);

  const displayedRows = showAllRows ? visibleRows : visibleRows.slice(0, 12);

  const handleBulkBoost = async () => {
    if (!onBoostConcepts || data.priorityBoostConceptIds.length === 0 || boostingAll) return;
    setBoostingAll(true);
    try {
      await onBoostConcepts(data.priorityBoostConceptIds);
      setBoostedAllDone(true);
    } finally {
      setBoostingAll(false);
    }
  };

  const handleSingleBoost = async (conceptId: string) => {
    if (!onBoostConcepts) return;
    await onBoostConcepts([conceptId]);
    setBoostedSingleIds((prev) => ({ ...prev, [conceptId]: true }));
  };

  const penetrationDirty = selectedCohorts.length > 0 || includeBalanced || showAllRows;
  const resetPenetrationPanel = () => {
    setSelectedCohorts([]);
    setHoveredCohort(null);
    setIncludeBalanced(false);
    setShowAllRows(false);
  };

  return (
    <section
      data-testid="longitudinal-penetration-panel"
      className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Header + Bulk Flashcard Boost CTA */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn
                ? '4-Layer Concept Penetration Matrix'
                : '知识点 × 笔记自评 × 闪卡稳固度 × 模考实得四层穿透矩阵'}
            </h2>
            <ChartResetButton
              testId="chart-reset-penetration"
              active={penetrationDirty}
              onReset={resetPenetrationPanel}
              ariaLabel={
                isEn
                  ? 'Reset 4-layer penetration matrix filters'
                  : '重置四层穿透矩阵筛选与展开状态'
              }
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {isEn
              ? 'Cross-checks self-ratings, flashcard recall stability, deduplicated exam scores, and objective vs. subjective gaps.'
              : '横向打通笔记自评、闪卡遗忘保持率、历次模考去重得分与选择/大题差值，精准定位隐藏盲区与高价值提分点。'}
          </p>
        </div>

        {onBoostConcepts && data.priorityBoostConceptIds.length > 0 && (
          <Button
            size="xs"
            variant={boostedAllDone ? 'secondary' : 'default'}
            data-testid="penetration-bulk-boost-btn"
            disabled={boostingAll}
            onClick={() => void handleBulkBoost()}
          >
            {boostedAllDone ? (
              <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
            ) : (
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>
              {boostedAllDone
                ? isEn
                  ? `Boosted ${data.priorityBoostConceptIds.length} concept(s)`
                  : `已加入今日优先闪卡 (${data.priorityBoostConceptIds.length})`
                : isEn
                  ? `Boost Top ${data.priorityBoostConceptIds.length} to Flashcards`
                  : `一键加入今日优先闪卡 (${data.priorityBoostConceptIds.length})`}
            </span>
          </Button>
        )}
      </div>

      {/* 4 Actionable Cohort Multi-Select Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InteractiveChartLegendGroup ariaLabel={isEn ? 'Filter concepts by penetration cohort' : '按四类穿透诊断多选筛选'}>
          {ACTIONABLE_COHORT_ORDER.map((cohortKey) => {
            const meta = PENETRATION_COHORT_META[cohortKey];
            const count = data.countsByCohort[cohortKey];
            const active = selectedCohorts.includes(cohortKey);
            return (
              <InteractiveChartLegendItem
                key={cohortKey}
                mode="series"
                size="sm"
                active={active}
                dimmed={selectedCohorts.length > 0 && !active}
                hovered={hoveredCohort === cohortKey}
                indicator="dot"
                color={COHORT_COLOR[cohortKey]}
                label={isEn ? meta.labelEn : meta.labelZh}
                count={count}
                title={isEn ? meta.descEn : meta.descZh}
                onToggle={() =>
                  setSelectedCohorts((prev) => toggleMultiSelectKey(prev, cohortKey))
                }
                onHoverChange={(h) => setHoveredCohort(h ? cohortKey : null)}
                testId={`penetration-cohort-chip-${cohortKey}`}
              />
            );
          })}
        </InteractiveChartLegendGroup>

        <div className="flex items-center gap-2 text-[11px]">
          {selectedCohorts.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedCohorts([])}
              className="font-medium text-primary hover:underline cursor-pointer"
            >
              {isEn ? 'Reset cohorts' : '显示全部重点'}
            </button>
          )}
          {data.countsByCohort.balanced_track > 0 && selectedCohorts.length === 0 && (
            <button
              type="button"
              onClick={() => setIncludeBalanced((v) => !v)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {includeBalanced
                ? isEn
                  ? 'Hide on-track items'
                  : '仅看 4 类重点'
                : isEn
                  ? `+ Show ${data.countsByCohort.balanced_track} on-track`
                  : `+ 含 ${data.countsByCohort.balanced_track} 个稳步推进`}
            </button>
          )}
        </div>
      </div>

      {/* Hairline Table / Ledger Rows (Zero Card Soup) */}
      {displayedRows.length > 0 ? (
        <div className="border-t border-border/75">
          {/* Column Header Row (Desktop) */}
          <div className="hidden md:grid grid-cols-12 gap-3 py-2 px-1.5 text-[10.5px] font-medium text-muted-foreground border-b border-border/70">
            <div className="col-span-4">{isEn ? 'Concept & Diagnosis' : '知识点与诊断结论'}</div>
            <div className="col-span-1 text-center">{isEn ? 'Self' : '笔记自评'}</div>
            <div className="col-span-2 text-center">{isEn ? 'Flashcard Stability' : '闪卡稳固度'}</div>
            <div className="col-span-2 text-center">{isEn ? 'Exam Score' : '模考去重得分'}</div>
            <div className="col-span-1 text-center">{isEn ? 'Obj / Subj' : '选择 / 大题'}</div>
            <div className="col-span-2 text-right">{isEn ? 'Actions' : '快捷直达'}</div>
          </div>

          <div className="divide-y divide-border/70">
            {displayedRows.map((row) => {
              const meta = PENETRATION_COHORT_META[row.cohort];
              const isHovDim =
                hoveredCohort !== null && row.cohort !== hoveredCohort;
              const isBoosted = boostedSingleIds[row.conceptId] || boostedAllDone;

              return (
                <div
                  key={row.conceptId}
                  data-testid={`penetration-row-${row.conceptId}`}
                  className={cn(
                    'grid grid-cols-1 md:grid-cols-12 items-center gap-2.5 py-2.5 px-1.5 text-xs',
                    'transition-[opacity,background-color] duration-150 hover:bg-surface-subtle/35',
                    isHovDim && 'opacity-35',
                  )}
                >
                  {/* Concept + Cohort Tag + Reason */}
                  <div className="md:col-span-4 min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenConceptDrawer(row.conceptId)}
                        className="font-medium text-foreground hover:text-primary hover:underline truncate cursor-pointer text-left"
                      >
                        {isEn ? row.titleEn : row.titleZh}
                      </button>
                      <Badge size="compact" variant={COHORT_BADGE_VARIANT[row.cohort]}>
                        {isEn ? meta.shortEn : meta.shortZh}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {isEn ? row.reasonEn : row.reasonZh}
                    </p>
                  </div>

                  {/* Layer 1: Self Rating */}
                  <div className="md:col-span-1 flex md:justify-center items-center gap-1 font-mono text-[11.5px] tabular-nums">
                    <span className="md:hidden text-muted-foreground text-[10.5px]">
                      {isEn ? 'Self:' : '自评:'}
                    </span>
                    <span
                      className={cn(
                        'font-semibold',
                        row.selfRating >= 4
                          ? 'text-sem-ok'
                          : row.selfRating >= 3
                            ? 'text-sem-warn'
                            : row.selfRating > 0
                              ? 'text-sem-core'
                              : 'text-muted-foreground',
                      )}
                    >
                      {row.selfRating > 0 ? `${row.selfRating}/5` : isEn ? 'N/A' : '未评'}
                    </span>
                  </div>

                  {/* Layer 2: Flashcard Stability & Lapses */}
                  <div className="md:col-span-2 flex md:flex-col md:items-center gap-1.5 md:gap-0 font-mono text-[11px] tabular-nums">
                    <span className="md:hidden text-muted-foreground text-[10.5px]">
                      {isEn ? 'Memory:' : '闪卡:'}
                    </span>
                    {row.flashcardCount > 0 ? (
                      <>
                        <span
                          className="font-semibold"
                          style={{
                            color:
                              row.avgRetentionPct !== null
                                ? scorePctInkColor(row.avgRetentionPct)
                                : CHART_COLORS.muted,
                          }}
                        >
                          {row.avgRetentionPct !== null
                            ? isEn
                              ? `${row.avgRetentionPct}% recall`
                              : `保持 ${row.avgRetentionPct}%`
                            : isEn
                              ? `${row.flashcardCount} new`
                              : `${row.flashcardCount} 张待首刷`}
                        </span>
                        <span className="text-[10.5px] text-muted-foreground">
                          {isEn
                            ? `${row.flashcardTotalLapses} lapse(s)`
                            : `遗忘 ${row.flashcardTotalLapses} 次`}
                          {row.avgStabilityDays !== null ? ` · ${row.avgStabilityDays}d` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {isEn ? 'No cards' : '暂无闪卡'}
                      </span>
                    )}
                  </div>

                  {/* Layer 3: Cross-Exam Deduplicated Score */}
                  <div className="md:col-span-2 flex md:flex-col md:items-center gap-1.5 md:gap-0 font-mono text-[11px] tabular-nums">
                    <span className="md:hidden text-muted-foreground text-[10.5px]">
                      {isEn ? 'Exam:' : '模考:'}
                    </span>
                    {row.examScorePct !== null ? (
                      <>
                        <strong style={{ color: scorePctInkColor(row.examScorePct) }}>
                          {row.examScorePct}%
                        </strong>
                        <span className="text-[10.5px] text-muted-foreground">
                          {row.examEarnedMarks}/{row.examTotalMarks} · {row.examQuestionCount}
                          {isEn ? 'q' : '题'}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">{isEn ? 'Untested' : '未考过'}</span>
                    )}
                  </div>

                  {/* Layer 4: Objective vs Subjective Split */}
                  <div className="md:col-span-1 flex md:justify-center items-center font-mono text-[10.5px] tabular-nums text-muted-foreground">
                    {row.objPct !== null && row.subPct !== null ? (
                      <span title={isEn ? 'Objective vs Subjective %' : '选择题 vs 大题得分率'}>
                        <strong className="text-foreground">{row.objPct}</strong>/
                        <strong style={{ color: scorePctInkColor(row.subPct) }}>{row.subPct}</strong>
                      </span>
                    ) : row.objPct !== null ? (
                      <span>{isEn ? `O ${row.objPct}%` : `选 ${row.objPct}%`}</span>
                    ) : row.subPct !== null ? (
                      <span>{isEn ? `S ${row.subPct}%` : `大 ${row.subPct}%`}</span>
                    ) : (
                      <span>—</span>
                    )}
                  </div>

                  {/* Direct Action Callbacks */}
                  <div className="md:col-span-2 flex flex-wrap items-center md:justify-end gap-1">
                    <button
                      type="button"
                      data-testid={`penetration-open-concept-${row.conceptId}`}
                      onClick={() => onOpenConceptDrawer(row.conceptId)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-border/80 bg-surface-subtle/35 px-2 text-[10.5px] font-medium text-foreground hover:border-primary/60 hover:text-primary hover:scale-[1.03] transition-transform duration-150 motion-reduce:transform-none cursor-pointer"
                    >
                      <BookOpen className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>{isEn ? 'Card' : '知识卡'}</span>
                    </button>

                    {row.latestMissedQuestion && (
                      <button
                        type="button"
                        data-testid={`penetration-open-question-${row.conceptId}`}
                        onClick={() =>
                          onOpenQuestionDrawer({
                            examId: row.latestMissedQuestion!.examId,
                            questionId: row.latestMissedQuestion!.questionId,
                            attemptId: row.latestMissedQuestion!.attemptId,
                            examTitle: row.latestMissedQuestion!.examTitle,
                          })
                        }
                        className="inline-flex h-6 items-center gap-0.5 rounded border border-sem-core/35 bg-sem-core-soft/25 px-1.5 text-[10.5px] font-medium text-sem-core hover:border-sem-core hover:scale-[1.03] transition-transform duration-150 motion-reduce:transform-none cursor-pointer"
                        title={isEn ? 'Inspect latest missed question' : '查看最近关联错题'}
                      >
                        <span>{isEn ? 'Miss' : '错题'}</span>
                        <ArrowUpRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      </button>
                    )}

                    {onBoostConcepts && row.cohort !== 'underestimated_solid' && row.cohort !== 'balanced_track' && (
                      <button
                        type="button"
                        data-testid={`penetration-boost-single-${row.conceptId}`}
                        disabled={isBoosted}
                        onClick={() => void handleSingleBoost(row.conceptId)}
                        className={cn(
                          'inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors',
                          isBoosted
                            ? 'border-sem-ok/40 bg-sem-ok-soft/30 text-sem-ok cursor-default'
                            : 'border-primary/35 bg-primary-soft/45 text-primary hover:bg-primary-soft cursor-pointer',
                        )}
                      >
                        {isBoosted ? (
                          <Check className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        ) : (
                          <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        )}
                        <span>{isBoosted ? (isEn ? 'Boosted' : '已加练') : isEn ? 'Boost' : '加练'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {visibleRows.length > 12 && (
            <div className="pt-2.5 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                {showAllRows
                  ? isEn
                    ? 'Show top 12'
                    : '收起至前 12 条'
                  : isEn
                    ? `Show all ${visibleRows.length} concepts`
                    : `展开全部 ${visibleRows.length} 个知识点`}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="border-t border-border/75 py-5 text-center text-xs text-muted-foreground">
          {selectedCohorts.length > 0
            ? isEn
              ? 'No concepts match the selected diagnostic cohort(s).'
              : '所选穿透诊断分类下暂无知识点，可点击芯片切换其他分类。'
            : isEn
              ? 'Complete a mock exam or flashcard review to populate the 4-layer penetration matrix.'
              : '完成模拟测验或闪卡复习后，四层穿透诊断明细将自动生成。'}
        </div>
      )}

      <HairlineInsightStrip insight={data.insight} testId="penetration-matrix-insight" />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Composite Export: All 3 Longitudinal & Penetration Modules
// ---------------------------------------------------------------------------

export function ExamArchiveLongitudinalPanels({
  course,
  attempts,
  conceptProgress,
  fsrsCards,
  getConceptStatus,
  onOpenQuestionDrawer,
  onOpenConceptDrawer,
  onBoostConcepts,
  className,
}: ExamArchiveLongitudinalPanelsProps) {
  const samePaperData = useMemo(
    () =>
      buildSamePaperLongitudinalSeries({
        attempts,
        course,
        getConceptStatus,
        fsrsCards,
      }),
    [attempts, course, getConceptStatus, fsrsCards],
  );

  const typeDriftData = useMemo(
    () =>
      buildCrossExamTypeDrift({
        attempts,
        course,
        getConceptStatus,
        fsrsCards,
      }),
    [attempts, course, getConceptStatus, fsrsCards],
  );

  const penetrationData = useMemo(
    () =>
      buildConceptPenetrationMatrix({
        attempts,
        course,
        conceptProgress,
        fsrsCards,
      }),
    [attempts, course, conceptProgress, fsrsCards],
  );

  return (
    <div
      data-testid="exam-archive-longitudinal-panels"
      className={cn('space-y-8', className)}
    >
      <SamePaperLongitudinalPanel
        data={samePaperData}
        onOpenQuestionDrawer={onOpenQuestionDrawer}
      />
      <CrossExamTypeDriftPanel
        data={typeDriftData}
        onOpenQuestionDrawer={onOpenQuestionDrawer}
      />
      <ConceptPenetrationMatrixPanel
        data={penetrationData}
        onOpenConceptDrawer={onOpenConceptDrawer}
        onOpenQuestionDrawer={onOpenQuestionDrawer}
        onBoostConcepts={onBoostConcepts}
      />
    </div>
  );
}
