import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronRight, Flame, Table2 } from 'lucide-react';
import type {
  BloomStatItem,
  ConceptQuadrant,
  ConceptQuadrantPoint,
  ExamTrendItem,
  ForecastDayItem,
  HeatmapDayItem,
  HighLapseCardItem,
  HistogramBucket,
  ModuleMasteryItem,
  RetentionWeekItem,
} from '@/lib/learning-analytics';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { ChartResetButton } from '@/components/charts/ChartResetButton';
import {
  InteractiveChartLegendGroup,
  InteractiveChartLegendItem,
  SVG_MICRO_SCALE_CLASS,
  getSvgMicroScaleStyle,
  toggleMultiSelectKey,
} from '@/components/charts/InteractiveChartLegend';
import { useListView } from '@/hooks/useListView';
import { cn } from '@/lib/utils';

type BilingualTitleMap = Record<string, { en?: string; zh?: string }>;

// ---------------------------------------------------------------------------
// Shared Chart Shell (WCAG AA Chart / Data Table Toggle + Cold-Start Guard)
// ---------------------------------------------------------------------------

export interface ChartCardShellProps {
  id: string;
  title: string;
  subtitle?: string;
  titleAction?: React.ReactNode;
  controls?: React.ReactNode;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  tableCaption?: string;
  tableHeaders: string[];
  tableRows: Array<Array<React.ReactNode>>;
  insight?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function ChartCardShell({
  id,
  title,
  subtitle,
  titleAction,
  controls,
  isEmpty = false,
  emptyTitle,
  emptyDescription,
  tableCaption,
  tableHeaders,
  tableRows,
  insight,
  footer,
  className,
  children,
}: ChartCardShellProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [showTable, setShowTable] = useState(false);

  const resolvedEmptyTitle = emptyTitle ?? (isEn ? 'No visual data yet' : '暂无可视化数据');
  const resolvedEmptyDescription =
    emptyDescription ??
    (isEn
      ? 'Start reviewing flashcards, answering practice questions, or rating concepts to populate this chart.'
      : '开始复习卡片、完成刷题或评估知识点后，此处将自动呈现分析图表。');

  return (
    <section
      data-testid={`chart-card-${id}`}
      className={cn(
        'rounded-xl border border-border bg-surface p-4 sm:p-5 flex flex-col gap-3.5 min-w-0',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-[13rem] flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
            {titleAction}
          </div>
          {subtitle && (
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {controls}
          <button
            type="button"
            data-testid={`chart-table-toggle-${id}`}
            aria-pressed={showTable}
            onClick={() => setShowTable((v) => !v)}
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors duration-150 motion-reduce:transition-none cursor-pointer',
              showTable
                ? 'border-primary/45 bg-primary-soft text-primary'
                : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground hover:bg-surface-subtle',
            )}
            title={
              showTable
                ? isEn
                  ? 'Switch back to SVG chart view'
                  : '切换回 SVG 图表视图'
                : isEn
                  ? 'Switch to accessible raw data table'
                  : '切换为无障碍原始数据表'
            }
          >
            {showTable ? (
              <>
                <BarChart3 className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isEn ? 'Chart' : '图表'}</span>
              </>
            ) : (
              <>
                <Table2 className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isEn ? 'Table' : '数据表'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showTable ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface-subtle/25 max-h-72 overflow-y-auto sk-scroll-pane">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <caption className="sr-only">
              {tableCaption ?? (isEn ? `${title} raw data table` : `${title} 原始数据表`)}
            </caption>
            <thead className="sticky top-0 bg-surface-subtle text-[11px] font-medium text-muted-foreground border-b border-border">
              <tr>
                {tableHeaders.map((h, i) => (
                  <th key={i} scope="col" className="px-3 py-2 whitespace-nowrap font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {tableRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, tableHeaders.length)}
                    className="px-3 py-6 text-center text-muted-foreground"
                  >
                    {isEn ? 'No detailed records yet' : '暂无明细记录'}
                  </td>
                </tr>
              ) : (
                tableRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-surface-subtle/50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-1.5 whitespace-nowrap text-foreground/90">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : isEmpty ? (
        <div className="flex min-h-[168px] flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/30 px-4 py-6 text-center">
          <p className="text-xs font-medium text-foreground">{resolvedEmptyTitle}</p>
          <p className="mt-1 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">
            {resolvedEmptyDescription}
          </p>
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col justify-between min-w-0">{children}</div>
      )}

      {insight && <div className="mt-auto min-w-0">{insight}</div>}

      {footer && (
        <div className={cn('border-t border-border/70 pt-2.5', !insight && 'mt-auto')}>
          {footer}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function safeNum(n: number, fallback = 0): number {
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, safeNum(n, min)));
}

function hashToUnit(str: string, seed = 0): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function formatDurationMin(sec: number, locale: UiLocale): string {
  const m = Math.round(Math.max(0, sec) / 60);
  if (m === 0 && sec > 0) return locale === 'en' ? '<1 min' : '<1 分钟';
  return locale === 'en' ? `${m} min` : `${m} 分钟`;
}

function formatShortDate(isoDate: string): string {
  return isoDate.length >= 10 ? isoDate.slice(5) : isoDate;
}

const MONTH_SHORT_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function localizeStabilityLabel(label: string, locale: UiLocale): string {
  if (locale !== 'en') return label;
  switch (label) {
    case '新卡':
      return 'New';
    case '<1天':
      return '<1d';
    case '1-3天':
      return '1–3d';
    case '4-14天':
      return '4–14d';
    case '15-30天':
      return '15–30d';
    case '30天+':
      return '30d+';
    default:
      return label.replace(/天/g, 'd');
  }
}

function getBloomLabel(item: BloomStatItem, locale: UiLocale): string {
  if (locale !== 'en') return item.labelZh;
  switch (item.level) {
    case 'remember':
      return 'Remember';
    case 'understand':
      return 'Understand';
    case 'apply':
      return 'Apply';
    case 'analyze':
      return 'Analyze';
    default:
      return item.labelZh;
  }
}

function ChartTooltipBox({
  visible,
  align = 'center',
  xPct = 50,
  children,
}: {
  visible: boolean;
  align?: 'left' | 'center' | 'right';
  xPct?: number;
  children: React.ReactNode;
}) {
  if (!visible) return null;
  const clampedX = clamp(xPct, 12, 88);
  const translate =
    align === 'left'
      ? 'translateX(0%)'
      : align === 'right'
        ? 'translateX(-100%)'
        : 'translateX(-50%)';
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ left: `${clampedX}%`, transform: translate }}
      className="pointer-events-none absolute top-1 z-20 max-w-[240px] rounded-lg border border-border-strong bg-surface/95 px-2.5 py-1.5 text-[11px] leading-snug text-foreground shadow-sm backdrop-blur-xs tabular-nums"
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. ActivityHeatmapSvg — 16-week / 365-day calendar + daily/weekly + 5 themes
// ---------------------------------------------------------------------------

type HeatmapMetric = 'totalActivity' | 'fsrsReviewed' | 'examQuestions' | 'aiTurns';
type HeatmapPalette = 'forest' | 'ocean' | 'amber' | 'violet' | 'slate';

const HEATMAP_METRIC_LABELS: Record<HeatmapMetric, { zh: string; en: string }> = {
  totalActivity: { zh: '综合活跃', en: 'Total Activity' },
  fsrsReviewed: { zh: '闪卡复习', en: 'Card Reviews' },
  examQuestions: { zh: '习题数', en: 'Exam Questions' },
  aiTurns: { zh: 'AI 问答', en: 'AI Turns' },
};

const HEATMAP_PALETTES: Record<HeatmapPalette, { labelZh: string; labelEn: string; token: string }> = {
  forest: { labelZh: '林绿', labelEn: 'Forest', token: 'var(--sk-chart-ok, var(--sem-ok))' },
  ocean: { labelZh: '海蓝', labelEn: 'Ocean', token: 'var(--sk-chart-primary, var(--primary))' },
  amber: { labelZh: '琥珀', labelEn: 'Amber', token: 'var(--sk-chart-warn, var(--sem-warn))' },
  violet: { labelZh: '紫罗兰', labelEn: 'Violet', token: 'var(--flag-purple)' },
  slate: { labelZh: '岩灰', labelEn: 'Slate', token: 'var(--foreground)' },
};

function heatmapFill(level: 0 | 1 | 2 | 3 | 4, palette: HeatmapPalette): string {
  if (level === 0) return 'var(--surface-subtle)';
  const token = HEATMAP_PALETTES[palette].token;
  const pct = level === 1 ? 26 : level === 2 ? 48 : level === 3 ? 72 : 95;
  return `color-mix(in oklch, ${token} ${pct}%, var(--surface-subtle))`;
}

function computeLevel(val: number, maxVal: number): 0 | 1 | 2 | 3 | 4 {
  if (val <= 0) return 0;
  if (maxVal <= 4) return Math.min(4, Math.ceil(val)) as 1 | 2 | 3 | 4;
  const r = val / maxVal;
  if (r <= 0.25) return 1;
  if (r <= 0.5) return 2;
  if (r <= 0.75) return 3;
  return 4;
}

export function ActivityHeatmapSvg({
  days,
  currentStreakDays = 0,
  longestStreakDays = 0,
  insight,
  resetSignal,
}: {
  days: HeatmapDayItem[];
  currentStreakDays?: number;
  longestStreakDays?: number;
  insight?: React.ReactNode;
  resetSignal?: number;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [rangeMode, setRangeMode] = useState<'16w' | '365d'>('16w');
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');
  const [metric, setMetric] = useState<HeatmapMetric>('totalActivity');
  const [palette, setPalette] = useState<HeatmapPalette>('forest');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const resetHeatmap = () => {
    setRangeMode('16w');
    setGranularity('daily');
    setMetric('totalActivity');
    setPalette('forest');
    setActiveIdx(null);
  };

  useEffect(() => {
    if (!resetSignal) return;
    resetHeatmap();
  }, [resetSignal]);

  const heatmapDirty =
    rangeMode !== '16w' ||
    granularity !== 'daily' ||
    metric !== 'totalActivity' ||
    palette !== 'forest';

  const metricLabel = isEn ? HEATMAP_METRIC_LABELS[metric].en : HEATMAP_METRIC_LABELS[metric].zh;

  const visibleDays = useMemo(() => {
    if (days.length === 0) return [];
    return rangeMode === '16w' ? days.slice(-112) : days;
  }, [days, rangeMode]);

  const metricValues = useMemo(
    () => visibleDays.map((d) => safeNum(d[metric])),
    [visibleDays, metric],
  );
  const maxDayMetric = useMemo(
    () => metricValues.reduce((m, v) => (v > m ? v : m), 0),
    [metricValues],
  );

  // Build week columns aligned to Monday=0 .. Sunday=6
  const { weekColumns, monthMarkers } = useMemo(() => {
    if (visibleDays.length === 0) {
      return {
        weekColumns: [] as Array<Array<{ day: HeatmapDayItem; val: number; level: 0 | 1 | 2 | 3 | 4; idx: number } | null>>,
        monthMarkers: [] as Array<{ col: number; label: string }>,
      };
    }
    const cols: Array<
      Array<{ day: HeatmapDayItem; val: number; level: 0 | 1 | 2 | 3 | 4; idx: number } | null>
    > = [];
    const firstDate = new Date(`${visibleDays[0].date}T00:00:00`);
    const firstDow = Number.isNaN(firstDate.getTime()) ? 0 : (firstDate.getDay() + 6) % 7;

    let currentCol: Array<{
      day: HeatmapDayItem;
      val: number;
      level: 0 | 1 | 2 | 3 | 4;
      idx: number;
    } | null> = Array(7).fill(null);

    let row = firstDow;
    for (let i = 0; i < visibleDays.length; i++) {
      const day = visibleDays[i];
      const val = metricValues[i];
      currentCol[row] = {
        day,
        val,
        level: computeLevel(val, maxDayMetric),
        idx: i,
      };
      row++;
      if (row === 7) {
        cols.push(currentCol);
        currentCol = Array(7).fill(null);
        row = 0;
      }
    }
    if (currentCol.some(Boolean)) {
      cols.push(currentCol);
    }

    const markers: Array<{ col: number; label: string }> = [];
    let lastMonth = '';
    cols.forEach((col, cIdx) => {
      const firstCell = col.find(Boolean);
      if (!firstCell) return;
      const monthKey = firstCell.day.date.slice(0, 7);
      if (monthKey !== lastMonth) {
        const mNum = Number(firstCell.day.date.slice(5, 7));
        if (markers.length === 0 || cIdx - markers[markers.length - 1].col >= 3) {
          markers.push({
            col: cIdx,
            label: isEn ? (MONTH_SHORT_EN[mNum - 1] ?? String(mNum)) : `${mNum}月`,
          });
          lastMonth = monthKey;
        }
      }
    });

    return { weekColumns: cols, monthMarkers: markers };
  }, [visibleDays, metricValues, maxDayMetric, isEn]);

  const weeklyAgg = useMemo(() => {
    return weekColumns.map((col, idx) => {
      const items = col.filter((c): c is NonNullable<typeof c> => Boolean(c));
      const sum = items.reduce((acc, item) => acc + item.val, 0);
      const fsrs = items.reduce((acc, item) => acc + item.day.fsrsReviewed, 0);
      const exam = items.reduce((acc, item) => acc + item.day.examQuestions, 0);
      const ai = items.reduce((acc, item) => acc + item.day.aiTurns, 0);
      const sec = items.reduce((acc, item) => acc + item.day.activeDurationSec, 0);
      const startDate = items[0]?.day.date ?? '';
      const endDate = items[items.length - 1]?.day.date ?? startDate;
      return { idx, startDate, endDate, sum, fsrs, exam, ai, sec };
    });
  }, [weekColumns]);

  const maxWeekVal = useMemo(
    () => weeklyAgg.reduce((m, w) => (w.sum > m ? w.sum : m), 0),
    [weeklyAgg],
  );

  const summary = useMemo(() => {
    let activeDays = 0;
    let totalMetric = 0;
    for (let i = 0; i < visibleDays.length; i++) {
      const v = metricValues[i];
      totalMetric += v;
      if (v > 0 || visibleDays[i].activeDurationSec > 0) activeDays++;
    }
    return { activeDays, totalMetric };
  }, [visibleDays, metricValues]);

  const tableRows = useMemo(() => {
    const activeOnly = visibleDays.filter(
      (d) => d.totalActivity > 0 || d.activeDurationSec > 0,
    );
    const list = activeOnly.length > 0 ? [...activeOnly].reverse().slice(0, 60) : visibleDays.slice(-14).reverse();
    return list.map((d) => [
      d.date,
      d.totalActivity,
      d.fsrsReviewed,
      d.examQuestions,
      d.aiTurns,
      formatDurationMin(d.activeDurationSec, locale),
    ]);
  }, [visibleDays, locale]);

  const cellSize = rangeMode === '16w' ? 14 : 11;
  const cellGap = rangeMode === '16w' ? 3 : 2.5;
  const step = cellSize + cellGap;
  const padLeft = isEn ? 30 : 24;
  const padTop = 18;
  const dailySvgWidth = Math.max(240, padLeft + weekColumns.length * step + 8);
  const dailySvgHeight = padTop + 7 * step + 4;

  const weeklyW = 680;
  const weeklyH = 148;
  const wPadL = 34;
  const wPadR = 12;
  const wPadT = 16;
  const wPadB = 24;
  const wPlotW = weeklyW - wPadL - wPadR;
  const wPlotH = weeklyH - wPadT - wPadB;

  const activeDay = granularity === 'daily' && activeIdx !== null ? visibleDays[activeIdx] : null;
  const activeWeek = granularity === 'weekly' && activeIdx !== null ? weeklyAgg[activeIdx] : null;
  const tooltipXPct =
    activeIdx === null
      ? 50
      : granularity === 'daily'
        ? (activeIdx / Math.max(1, visibleDays.length - 1)) * 100
        : (activeIdx / Math.max(1, weeklyAgg.length - 1)) * 100;

  return (
    <ChartCardShell
      id="activity-heatmap"
      title={isEn ? 'Study & Review Activity Heatmap' : '学习与复习活跃热力图'}
      titleAction={
        <ChartResetButton
          testId="chart-reset-heatmap"
          active={heatmapDirty}
          onReset={resetHeatmap}
          ariaLabel={isEn ? 'Reset activity heatmap view' : '重置活跃热力图默认视图'}
        />
      }
      subtitle={
        isEn
          ? `Metric: ${metricLabel} (${summary.totalMetric} total · ${summary.activeDays} active days)`
          : `统计口径：${metricLabel}（共 ${summary.totalMetric} 次 · 活跃 ${summary.activeDays} 天）`
      }
      isEmpty={visibleDays.length === 0}
      emptyTitle={isEn ? 'No daily activity recorded yet' : '尚无每日活跃记录'}
      emptyDescription={
        isEn
          ? 'Review flashcards, answer practice questions, or ask the AI tutor to light up daily calendar cells.'
          : '翻卡、答题或提问后会自动点亮每日日历热力格。'
      }
      tableHeaders={
        isEn
          ? ['Date', 'Total Activity', 'Card Reviews', 'Questions', 'AI Turns', 'Focus Time']
          : ['日期', '综合活跃', '闪卡复习', '习题数', 'AI 问答', '专注时长']
      }
      tableRows={tableRows}
      insight={insight}
      controls={
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Range toggle */}
          <SegmentedControl<'16w' | '365d'>
            size="xs"
            ariaLabel={isEn ? 'Heatmap range' : '热力图时间范围'}
            value={rangeMode}
            onChange={(r) => {
              setRangeMode(r);
              setActiveIdx(null);
            }}
            items={[
              { id: '16w', label: isEn ? '16w' : '近16周' },
              { id: '365d', label: isEn ? '365d' : '全年365天' },
            ]}
          />

          {/* Daily vs Weekly */}
          <SegmentedControl<'daily' | 'weekly'>
            size="xs"
            ariaLabel={isEn ? 'Heatmap granularity' : '热力图汇总周期'}
            value={granularity}
            onChange={(g) => {
              setGranularity(g);
              setActiveIdx(null);
            }}
            items={[
              { id: 'daily', label: isEn ? 'Daily' : '按天' },
              { id: 'weekly', label: isEn ? 'Weekly' : '按周' },
            ]}
          />

          {/* Metric selector */}
          <UnifiedSelect<HeatmapMetric>
            size="xs"
            align="end"
            ariaLabel={isEn ? 'Select heatmap metric' : '选择热力图统计指标'}
            value={metric}
            onChange={setMetric}
            minPopoverWidth={144}
            options={(Object.keys(HEATMAP_METRIC_LABELS) as HeatmapMetric[]).map((k) => ({
              value: k,
              label: isEn ? HEATMAP_METRIC_LABELS[k].en : HEATMAP_METRIC_LABELS[k].zh,
            }))}
          />

          {/* 5 palette dots */}
          <div
            role="group"
            aria-label={isEn ? 'Heatmap color palette' : '热力图配色主题'}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/50 px-1.5 h-7"
          >
            {(Object.keys(HEATMAP_PALETTES) as HeatmapPalette[]).map((p) => {
              const active = palette === p;
              const paletteLabel = isEn
                ? HEATMAP_PALETTES[p].labelEn
                : HEATMAP_PALETTES[p].labelZh;
              return (
                <button
                  key={p}
                  type="button"
                  aria-label={isEn ? `Palette: ${paletteLabel}` : `配色：${paletteLabel}`}
                  aria-pressed={active}
                  onClick={() => setPalette(p)}
                  className={cn(
                    'h-3.5 w-3.5 rounded-full transition-transform cursor-pointer',
                    active ? 'ring-2 ring-ring ring-offset-1 ring-offset-surface scale-110' : 'opacity-70 hover:opacity-100',
                  )}
                  style={{ backgroundColor: HEATMAP_PALETTES[p].token }}
                />
              );
            })}
          </div>
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} aria-hidden="true" />
              {isEn ? (
                <>
                  Current streak <strong className="text-foreground">{currentStreakDays}</strong>d ·
                  Longest <strong className="text-foreground">{longestStreakDays}</strong>d
                </>
              ) : (
                <>
                  当前连续 <strong className="text-foreground">{currentStreakDays}</strong> 天 ·
                  历史最长 <strong className="text-foreground">{longestStreakDays}</strong> 天
                </>
              )}
            </span>
          </div>
          <div
            className="flex items-center gap-1.5"
            aria-label={isEn ? 'Color scale legend' : '色阶图例'}
          >
            <span>{isEn ? 'Less' : '少'}</span>
            {([0, 1, 2, 3, 4] as const).map((lv) => (
              <span
                key={lv}
                aria-hidden="true"
                className="h-3 w-3 rounded-[3px] border border-border/70"
                style={{ backgroundColor: heatmapFill(lv, palette) }}
              />
            ))}
            <span>{isEn ? 'More' : '多'}</span>
          </div>
        </div>
      }
    >
      <ChartTooltipBox visible={Boolean(activeDay || activeWeek)} xPct={tooltipXPct}>
        {activeDay ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{activeDay.date}</div>
            <div className="text-muted-foreground">
              {isEn ? 'Total activity' : '综合活跃'}{' '}
              <span className="text-foreground font-medium">{activeDay.totalActivity}</span> ·{' '}
              {isEn ? 'Focus' : '专注'}{' '}
              <span className="text-foreground font-medium">
                {formatDurationMin(activeDay.activeDurationSec, locale)}
              </span>
            </div>
            <div className="text-muted-foreground">
              {isEn ? 'Cards' : '闪卡'} {activeDay.fsrsReviewed} · {isEn ? 'Quiz' : '刷题'} {activeDay.examQuestions} ·
              AI {activeDay.aiTurns}
            </div>
          </div>
        ) : activeWeek ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {formatShortDate(activeWeek.startDate)} – {formatShortDate(activeWeek.endDate)}
            </div>
            <div className="text-muted-foreground">
              {metricLabel}{' '}
              <span className="text-foreground font-medium">{activeWeek.sum}</span> ·{' '}
              {isEn ? 'Focus' : '专注'}{' '}
              <span className="text-foreground font-medium">
                {formatDurationMin(activeWeek.sec, locale)}
              </span>
            </div>
            <div className="text-muted-foreground">
              {isEn ? 'Cards' : '闪卡'} {activeWeek.fsrs} · {isEn ? 'Quiz' : '刷题'} {activeWeek.exam} · AI{' '}
              {activeWeek.ai}
            </div>
          </div>
        ) : null}
      </ChartTooltipBox>

      {granularity === 'daily' ? (
        <div className="overflow-x-auto pb-1 sk-scroll-pane">
          <svg
            viewBox={`0 0 ${dailySvgWidth} ${dailySvgHeight}`}
            className="w-full h-auto block"
            style={{ minWidth: rangeMode === '365d' ? 680 : 320, maxHeight: 170 }}
            role="img"
            aria-label={
              isEn
                ? `Study activity heatmap showing ${rangeMode === '16w' ? 'last 16 weeks' : 'last 365 days'} of ${metricLabel}`
                : `学习活跃热力图，展示${rangeMode === '16w' ? '近 16 周' : '全年 365 天'}的${metricLabel}`
            }
          >
            {/* Month labels */}
            {monthMarkers.map((m) => (
              <text
                key={`${m.col}-${m.label}`}
                x={padLeft + m.col * step}
                y={11}
                fontSize={10}
                fill="var(--muted-foreground)"
              >
                {m.label}
              </text>
            ))}

            {/* Weekday labels (Mon, Wed, Fri) */}
            {[
              { r: 0, label: isEn ? 'Mon' : '一' },
              { r: 2, label: isEn ? 'Wed' : '三' },
              { r: 4, label: isEn ? 'Fri' : '五' },
            ].map((w) => (
              <text
                key={w.r}
                x={padLeft - 6}
                y={padTop + w.r * step + cellSize * 0.78}
                fontSize={isEn ? 9 : 9.5}
                textAnchor="end"
                fill="var(--muted-foreground)"
              >
                {w.label}
              </text>
            ))}

            {/* Heatmap cells */}
            {weekColumns.map((col, cIdx) =>
              col.map((cell, rIdx) => {
                if (!cell) return null;
                const isActive = activeIdx === cell.idx;
                return (
                  <rect
                    key={cell.day.date}
                    x={padLeft + cIdx * step}
                    y={padTop + rIdx * step}
                    width={cellSize}
                    height={cellSize}
                    rx={2.5}
                    fill={heatmapFill(cell.level, palette)}
                    stroke={isActive ? 'var(--foreground)' : 'var(--border)'}
                    strokeWidth={isActive ? 1.5 : 0.6}
                    tabIndex={0}
                    role="img"
                    aria-label={
                      isEn
                        ? `${cell.day.date}: ${metricLabel} ${cell.val}, Cards ${cell.day.fsrsReviewed}, Questions ${cell.day.examQuestions}, AI ${cell.day.aiTurns}`
                        : `${cell.day.date}：${metricLabel} ${cell.val}，闪卡 ${cell.day.fsrsReviewed}，习题 ${cell.day.examQuestions}，AI ${cell.day.aiTurns}`
                    }
                    className="outline-none transition-colors duration-150 motion-reduce:transition-none cursor-pointer"
                    onMouseEnter={() => setActiveIdx(cell.idx)}
                    onMouseLeave={() => setActiveIdx(null)}
                    onFocus={() => setActiveIdx(cell.idx)}
                    onBlur={() => setActiveIdx(null)}
                  />
                );
              }),
            )}
          </svg>
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${weeklyW} ${weeklyH}`}
          className="w-full h-auto block"
          role="img"
          aria-label={
            isEn
              ? `Weekly aggregated ${metricLabel} bar chart`
              : `按周聚合的${metricLabel}柱状图`
          }
        >
          {[0, 0.5, 1].map((t) => {
            const y = wPadT + wPlotH * (1 - t);
            const val = Math.round(maxWeekVal * t);
            return (
              <g key={t}>
                <line
                  x1={wPadL}
                  y1={y}
                  x2={weeklyW - wPadR}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
                <text
                  x={wPadL - 6}
                  y={y + 3}
                  fontSize={9.5}
                  textAnchor="end"
                  fill="var(--muted-foreground)"
                  className="tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}
          {weeklyAgg.map((w, i) => {
            const slotW = wPlotW / Math.max(1, weeklyAgg.length);
            const barW = Math.max(4, slotW * 0.68);
            const x = wPadL + i * slotW + (slotW - barW) / 2;
            const h = maxWeekVal > 0 ? (w.sum / maxWeekVal) * wPlotH : 0;
            const y = wPadT + wPlotH - h;
            const isActive = activeIdx === i;
            const showTick =
              weeklyAgg.length <= 16 ? i % 3 === 0 : i % 8 === 0 || i === weeklyAgg.length - 1;
            return (
              <g key={`${w.startDate}-${i}`}>
                <rect
                  x={x}
                  y={Math.min(y, wPadT + wPlotH - 2)}
                  width={barW}
                  height={Math.max(2, h)}
                  rx={2}
                  fill={
                    w.sum > 0
                      ? HEATMAP_PALETTES[palette].token
                      : 'var(--surface-subtle)'
                  }
                  opacity={isActive ? 1 : w.sum > 0 ? 0.85 : 0.7}
                  stroke={isActive ? 'var(--foreground)' : 'none'}
                  strokeWidth={isActive ? 1.2 : 0}
                  tabIndex={0}
                  role="img"
                  aria-label={
                    isEn
                      ? `${w.startDate} to ${w.endDate}: ${metricLabel} ${w.sum}`
                      : `${w.startDate} 至 ${w.endDate}：${metricLabel} ${w.sum}`
                  }
                  className="outline-none transition-opacity duration-150 motion-reduce:transition-none cursor-pointer"
                  onMouseEnter={() => setActiveIdx(i)}
                  onMouseLeave={() => setActiveIdx(null)}
                  onFocus={() => setActiveIdx(i)}
                  onBlur={() => setActiveIdx(null)}
                />
                {showTick && w.startDate && (
                  <text
                    x={x + barW / 2}
                    y={weeklyH - 6}
                    fontSize={9}
                    textAnchor="middle"
                    fill="var(--muted-foreground)"
                    className="tabular-nums"
                  >
                    {formatShortDate(w.startDate)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 2. StackedForecastBarSvg — 30-day FSRS due forecast with daily capacity line
// ---------------------------------------------------------------------------

export function StackedForecastBarSvg({
  forecast30d,
  peakDay,
  capacity: controlledCapacity,
  onCapacityChange,
  insight,
  resetSignal,
}: {
  forecast30d: ForecastDayItem[];
  peakDay: ForecastDayItem;
  capacity?: number;
  onCapacityChange?: (next: number) => void;
  insight?: React.ReactNode;
  resetSignal?: number;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [internalCapacity, setInternalCapacity] = useState<number>(20);
  const capacity = controlledCapacity ?? internalCapacity;
  const setCapacity = (next: number) => {
    setInternalCapacity(next);
    onCapacityChange?.(next);
  };
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<Array<'regular' | 'learning' | 'boosted'>>([]);
  const [hoveredSeries, setHoveredSeries] = useState<'regular' | 'learning' | 'boosted' | null>(null);
  const [showCapacityLine, setShowCapacityLine] = useState(true);
  const [hoveredCapLine, setHoveredCapLine] = useState(false);

  const resetForecast = () => {
    setSelectedSeries([]);
    setHoveredSeries(null);
    setHoveredIdx(null);
    setShowCapacityLine(true);
    setHoveredCapLine(false);
    setCapacity(20);
  };

  useEffect(() => {
    if (!resetSignal) return;
    setSelectedSeries([]);
    setHoveredSeries(null);
    setHoveredIdx(null);
    setShowCapacityLine(true);
    setHoveredCapLine(false);
  }, [resetSignal]);

  const forecastDirty = selectedSeries.length > 0 || !showCapacityLine || capacity !== 20;

  const seriesTotals = useMemo(
    () => ({
      regular: forecast30d.reduce((s, d) => s + safeNum(d.regularDue), 0),
      learning: forecast30d.reduce((s, d) => s + safeNum(d.learningDue), 0),
      boosted: forecast30d.reduce((s, d) => s + safeNum(d.boostedDue), 0),
    }),
    [forecast30d],
  );

  const weeklyBuckets = useMemo(() => {
    const spans = [
      { id: 'w1', labelZh: '第 1 周 (D1–7)', labelEn: 'Week 1 (D1–7)', start: 0, end: 7 },
      { id: 'w2', labelZh: '第 2 周 (D8–14)', labelEn: 'Week 2 (D8–14)', start: 7, end: 14 },
      { id: 'w3', labelZh: '第 3 周 (D15–21)', labelEn: 'Week 3 (D15–21)', start: 14, end: 21 },
      { id: 'w4', labelZh: '第 4 周 (D22–30)', labelEn: 'Week 4 (D22–30)', start: 21, end: 30 },
    ];
    return spans.map((sp) => {
      const slice = forecast30d.slice(sp.start, sp.end);
      const total = slice.reduce((s, d) => s + safeNum(d.totalDue), 0);
      const avg = slice.length > 0 ? Math.round(total / slice.length) : 0;
      const overDays = slice.filter((d) => safeNum(d.totalDue) > capacity).length;
      return { ...sp, total, avg, overDays };
    });
  }, [forecast30d, capacity]);

  const totalDue30d = useMemo(
    () => forecast30d.reduce((sum, d) => sum + safeNum(d.totalDue), 0),
    [forecast30d],
  );
  const maxBar = useMemo(
    () => forecast30d.reduce((m, d) => Math.max(m, safeNum(d.totalDue)), 0),
    [forecast30d],
  );
  const yMax = Math.max(capacity * 1.15, maxBar * 1.18, 5);

  const W = 540;
  const H = 200;
  const padL = 34;
  const padR = 14;
  const padT = 26;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / Math.max(1, forecast30d.length);
  const barW = Math.max(5, slotW * 0.72);

  const capY = padT + plotH * (1 - clamp(capacity / yMax, 0, 1));
  const active = hoveredIdx !== null ? forecast30d[hoveredIdx] : null;
  const activeXPct =
    hoveredIdx !== null ? ((hoveredIdx + 0.5) / Math.max(1, forecast30d.length)) * 100 : 50;

  return (
    <ChartCardShell
      id="forecast-30d"
      title={isEn ? '30-Day Review Load Forecast' : '未来 30 天到期复习负荷预测'}
      titleAction={
        <ChartResetButton
          testId="chart-reset-forecast"
          active={forecastDirty}
          onReset={resetForecast}
          ariaLabel={isEn ? 'Reset 30-day review forecast chart' : '重置未来 30 天复习负荷图筛选与默认视图'}
        />
      }
      subtitle={
        peakDay.totalDue > 0
          ? isEn
            ? `${totalDue30d} cards over 30d · Peak ${formatShortDate(peakDay.date)} (${peakDay.totalDue})`
            : `30 日合计 ${totalDue30d} 张 · 峰值 ${formatShortDate(peakDay.date)} (${peakDay.totalDue} 张)`
          : isEn
            ? 'No review backlog scheduled over the next 30 days'
            : '未来 30 天暂无待复习卡片积压'
      }
      isEmpty={forecast30d.length === 0 || totalDue30d === 0}
      emptyTitle={isEn ? 'No cards due in the next 30 days' : '未来 30 天无到期复习卡'}
      emptyDescription={
        isEn
          ? 'Once you start flashcard reviews, daily workload and peak days will be projected here.'
          : '开始闪卡复习后，系统会自动预测每日复习压力并标出峰值日。'
      }
      tableHeaders={
        isEn
          ? ['Date', 'Total Due', 'Regular', 'Learning/Relearn', 'Priority Boost']
          : ['日期', '总到期', '常规复习', '学习/重学', '优先强化']
      }
      insight={insight}
      tableRows={forecast30d.map((d) => [
        d.dayOffset === 0
          ? isEn
            ? `${d.date} (Today)`
            : `${d.date} (今日)`
          : d.date,
        d.totalDue,
        d.regularDue,
        d.learningDue,
        d.boostedDue,
      ])}
      controls={
        <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>{isEn ? 'Daily cap' : '日容量线'}</span>
          <UnifiedSelect<string>
            size="xs"
            align="end"
            ariaLabel={isEn ? 'Set daily target capacity reference line' : '设置每日建议容量参考线'}
            value={String(capacity)}
            onChange={(val) => setCapacity(Number(val))}
            minPopoverWidth={104}
            triggerClassName="tabular-nums"
            options={[15, 20, 35, 50].map((v) => ({
              value: String(v),
              label: isEn ? `${v} cards` : `${v} 张`,
            }))}
          />
        </div>
      }
      footer={
        <InteractiveChartLegendGroup ariaLabel={isEn ? 'Filter 30-day review forecast series' : '筛选 30 天复习负荷图例'}>
          <InteractiveChartLegendItem
            mode="series"
            active={selectedSeries.includes('regular')}
            dimmed={selectedSeries.length > 0 && !selectedSeries.includes('regular')}
            hovered={hoveredSeries === 'regular'}
            indicator="square"
            color="var(--sk-chart-primary, var(--primary))"
            label={isEn ? 'Regular review' : '常规复习'}
            count={seriesTotals.regular}
            onToggle={() => setSelectedSeries((prev) => toggleMultiSelectKey(prev, 'regular'))}
            onHoverChange={(h) => setHoveredSeries(h ? 'regular' : null)}
            testId="forecast-legend-regular"
          />
          <InteractiveChartLegendItem
            mode="series"
            active={selectedSeries.includes('learning')}
            dimmed={selectedSeries.length > 0 && !selectedSeries.includes('learning')}
            hovered={hoveredSeries === 'learning'}
            indicator="square"
            color="var(--sk-chart-warn, var(--sem-warn))"
            label={isEn ? 'Learning / relearning' : '学习/重学'}
            count={seriesTotals.learning}
            onToggle={() => setSelectedSeries((prev) => toggleMultiSelectKey(prev, 'learning'))}
            onHoverChange={(h) => setHoveredSeries(h ? 'learning' : null)}
            testId="forecast-legend-learning"
          />
          <InteractiveChartLegendItem
            mode="series"
            active={selectedSeries.includes('boosted')}
            dimmed={selectedSeries.length > 0 && !selectedSeries.includes('boosted')}
            hovered={hoveredSeries === 'boosted'}
            indicator="square"
            color="var(--sk-chart-core, var(--sem-core))"
            label={isEn ? 'Priority boost' : '优先强化'}
            count={seriesTotals.boosted}
            onToggle={() => setSelectedSeries((prev) => toggleMultiSelectKey(prev, 'boosted'))}
            onHoverChange={(h) => setHoveredSeries(h ? 'boosted' : null)}
            testId="forecast-legend-boosted"
          />
          <InteractiveChartLegendItem
            mode="reference"
            active={showCapacityLine}
            hovered={hoveredCapLine}
            indicator="dashed-line"
            color="var(--foreground)"
            label={isEn ? `Daily capacity (${capacity})` : `每日容量线 (${capacity})`}
            onToggle={() => setShowCapacityLine((v) => !v)}
            onHoverChange={setHoveredCapLine}
            testId="forecast-legend-capacity"
          />
        </InteractiveChartLegendGroup>
      }
    >
      <ChartTooltipBox visible={Boolean(active)} xPct={activeXPct}>
        {active && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {active.date}{' '}
              {active.dayOffset === 0
                ? isEn
                  ? '(Today)'
                  : '(今日)'
                : isEn
                  ? `(+${active.dayOffset}d)`
                  : `(+${active.dayOffset}天)`}
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  Total <strong className="text-foreground">{active.totalDue}</strong> cards
                  {active.totalDue > capacity ? ' · Over capacity' : ''}
                </>
              ) : (
                <>
                  合计 <strong className="text-foreground">{active.totalDue}</strong> 张
                  {active.totalDue > capacity ? ' · 超出容量线' : ''}
                </>
              )}
            </div>
            <div className="text-muted-foreground">
              {isEn
                ? `Regular ${active.regularDue} · Learning ${active.learningDue} · Boosted ${active.boostedDue}`
                : `常规 ${active.regularDue} · 学习 ${active.learningDue} · 强化 ${active.boostedDue}`}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label={
          isEn
            ? `30-day review workload stacked bar chart, peak on ${peakDay.date} with ${peakDay.totalDue} cards`
            : `未来 30 天复习负荷堆叠柱状图，峰值日为 ${peakDay.date} 共 ${peakDay.totalDue} 张`
        }
      >
        {/* Horizontal grid lines */}
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="var(--border)"
                strokeDasharray={t === 0 ? undefined : '2 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                fontSize={9.5}
                textAnchor="end"
                fill="var(--muted-foreground)"
                className="tabular-nums"
              >
                {Math.round(yMax * t)}
              </text>
            </g>
          );
        })}

        {/* Stacked bars */}
        {forecast30d.map((d, idx) => {
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const hReg = (d.regularDue / yMax) * plotH;
          const hLearn = (d.learningDue / yMax) * plotH;
          const hBoost = (d.boostedDue / yMax) * plotH;
          const baseY = padT + plotH;
          const yReg = baseY - hReg;
          const yLearn = yReg - hLearn;
          const yBoost = yLearn - hBoost;
          const isPeak = peakDay.totalDue > 0 && d.dayOffset === peakDay.dayOffset;
          const isActive = hoveredIdx === idx;
          const showTick = idx === 0 || idx === 6 || idx === 13 || idx === 20 || idx === 29;

          const getSegOpacity = (key: 'regular' | 'learning' | 'boosted', baseOp: number) => {
            const matched = selectedSeries.length === 0 || selectedSeries.includes(key);
            if (!matched) return 0.16;
            if (hoveredSeries !== null && hoveredSeries !== key) return 0.22;
            if (hoveredCapLine) return 0.3;
            return isActive || hoveredSeries === key ? 1 : baseOp;
          };
          const isSegEmphasized = (key: 'regular' | 'learning' | 'boosted') => {
            const matched = selectedSeries.length === 0 || selectedSeries.includes(key);
            return matched && (isActive || hoveredSeries === key);
          };

          return (
            <g key={d.date}>
              {/* Invisible full-height hit area for comfortable hover/focus */}
              <rect
                x={padL + idx * slotW}
                y={padT}
                width={slotW}
                height={plotH}
                fill={isActive ? 'color-mix(in oklch, var(--primary) 8%, transparent)' : 'transparent'}
                tabIndex={0}
                role="img"
                aria-label={
                  isEn
                    ? `${d.date}: ${d.totalDue} total due, ${d.regularDue} regular, ${d.learningDue} learning, ${d.boostedDue} priority boosted`
                    : `${d.date}：总到期 ${d.totalDue} 张，常规 ${d.regularDue}，学习中 ${d.learningDue}，优先强化 ${d.boostedDue}`
                }
                className="outline-none cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
              />
              {hReg > 0 && (
                <rect
                  x={x}
                  y={yReg}
                  width={barW}
                  height={hReg}
                  fill="var(--sk-chart-primary, var(--primary))"
                  opacity={getSegOpacity('regular', 0.88)}
                  className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
                  style={getSvgMicroScaleStyle(isSegEmphasized('regular'), 'center bottom', 1.04)}
                />
              )}
              {hLearn > 0 && (
                <rect
                  x={x}
                  y={yLearn}
                  width={barW}
                  height={hLearn}
                  fill="var(--sk-chart-warn, var(--sem-warn))"
                  opacity={getSegOpacity('learning', 0.9)}
                  className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
                  style={getSvgMicroScaleStyle(isSegEmphasized('learning'), 'center bottom', 1.04)}
                />
              )}
              {hBoost > 0 && (
                <rect
                  x={x}
                  y={yBoost}
                  width={barW}
                  height={hBoost}
                  rx={1.5}
                  fill="var(--sk-chart-core, var(--sem-core))"
                  opacity={getSegOpacity('boosted', 0.94)}
                  className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
                  style={getSvgMicroScaleStyle(isSegEmphasized('boosted'), 'center bottom', 1.04)}
                />
              )}
              {isPeak && (
                <g className="pointer-events-none">
                  <circle cx={x + barW / 2} cy={Math.max(padT - 5, yBoost - 5)} r={2.8} fill="var(--sk-chart-core, var(--sem-core))" />
                  <text
                    x={clamp(x + barW / 2, padL + 42, W - padR - 42)}
                    y={Math.max(11, yBoost - 10)}
                    fontSize={9.5}
                    fontWeight={600}
                    textAnchor="middle"
                    fill="var(--sk-chart-core-ink, var(--sem-core))"
                    className="tabular-nums"
                  >
                    {isEn
                      ? `Peak ${d.totalDue} (${formatShortDate(d.date)})`
                      : `峰值 ${d.totalDue} (${formatShortDate(d.date)})`}
                  </text>
                </g>
              )}
              {showTick && (
                <text
                  x={x + barW / 2}
                  y={H - 7}
                  fontSize={9}
                  textAnchor="middle"
                  fill="var(--muted-foreground)"
                  className="tabular-nums"
                >
                  {idx === 0 ? (isEn ? 'Today' : '今日') : formatShortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}

        {/* Capacity dashed reference line */}
        {showCapacityLine && (
          <line
            data-testid="forecast-capacity-line"
            x1={padL}
            y1={capY}
            x2={W - padR}
            y2={capY}
            stroke="var(--foreground)"
            strokeOpacity={hoveredCapLine ? 0.95 : 0.55}
            strokeWidth={hoveredCapLine ? 2 : 1.15}
            strokeDasharray="4 3"
            className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
          />
        )}
      </svg>

      {/* 4-Week Review Load Breakdown Strip (Eliminates bottom whitespace & aids weekly pacing) */}
      <div
        data-testid="forecast-weekly-breakdown"
        className="mt-3 pt-2.5 border-t border-border/60 space-y-1.5"
      >
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/90">
            {isEn ? '4-Week Workload Breakdown' : '未来 4 周分周负荷汇总'}
          </span>
          <span className="tabular-nums">
            {isEn ? `Cap ${capacity}/day` : `日容量基准 ${capacity} 张`}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border/70 border border-border/70 rounded-lg bg-surface-subtle/20 tabular-nums">
          {weeklyBuckets.map((wb) => (
            <div key={wb.id} className="px-2.5 py-2 space-y-0.5">
              <div className="text-[10.5px] text-muted-foreground truncate">
                {isEn ? wb.labelEn : wb.labelZh}
              </div>
              <div className="flex items-baseline gap-1.5 font-mono text-xs">
                <strong className="text-foreground">
                  {wb.total} {isEn ? 'cards' : '张'}
                </strong>
                <span className="text-[10px] text-muted-foreground">
                  {isEn ? `~${wb.avg}/d` : `日均 ${wb.avg}`}
                </span>
              </div>
              <div
                className="text-[10px] font-medium"
                style={{
                  color:
                    wb.overDays > 0
                      ? 'var(--sk-chart-core-ink, var(--sem-core))'
                      : wb.total > 0
                        ? 'var(--sk-chart-ok-ink, var(--sem-ok))'
                        : 'var(--muted-foreground)',
                }}
              >
                {wb.overDays > 0
                  ? isEn
                    ? `${wb.overDays}d over cap`
                    : `${wb.overDays} 天超容量`
                  : wb.total > 0
                    ? isEn
                      ? 'Within cap'
                      : '容量充裕'
                    : isEn
                      ? 'Clear'
                      : '暂无到期'}
              </div>
            </div>
          ))}
        </div>
      </div>
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 3. RetentionLineSvg — Weekly Recall Rate vs 90% Target + Estimated Recall Mini-Bar
// ---------------------------------------------------------------------------

export function RetentionLineSvg({
  retentionWeekly,
  retrievabilityHistogram,
  retentionSource,
  retentionDisplayPct,
  insight,
}: {
  retentionWeekly: RetentionWeekItem[];
  retrievabilityHistogram: HistogramBucket[];
  retentionSource: 'actual' | 'estimated' | 'none';
  retentionDisplayPct: number | null;
  insight?: React.ReactNode;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [hoveredWeekIdx, setHoveredWeekIdx] = useState<number | null>(null);
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);

  const actualPoints = useMemo(
    () =>
      retentionWeekly
        .map((w, idx) => ({ ...w, idx }))
        .filter((w) => w.reviewed > 0 && w.retentionPct !== null),
    [retentionWeekly],
  );
  const totalRetrievabilityCards = useMemo(
    () => retrievabilityHistogram.reduce((s, b) => s + b.count, 0),
    [retrievabilityHistogram],
  );
  const maxBucket = useMemo(
    () => retrievabilityHistogram.reduce((m, b) => Math.max(m, b.count), 0),
    [retrievabilityHistogram],
  );

  const isEmpty = actualPoints.length === 0 && totalRetrievabilityCards === 0;

  const W = 540;
  const H = 165;
  const padL = 38;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yMin = 50;
  const yMax = 100;
  const toY = (pct: number) => padT + plotH * (1 - clamp((pct - yMin) / (yMax - yMin), 0, 1));
  const toX = (idx: number) =>
    padL + (idx / Math.max(1, retentionWeekly.length - 1)) * plotW;

  const polylinePts = actualPoints
    .map((p) => `${toX(p.idx).toFixed(1)},${toY(p.retentionPct ?? 0).toFixed(1)}`)
    .join(' ');

  const activeWeek = hoveredWeekIdx !== null ? retentionWeekly[hoveredWeekIdx] : null;
  const activeBucket =
    hoveredBucketIdx !== null ? retrievabilityHistogram[hoveredBucketIdx] : null;

  const subtitle =
    retentionSource === 'actual'
      ? isEn
        ? `Measured Recall Rate: ${retentionDisplayPct}% (Target baseline 90%)`
        : `实测记忆留存率：${retentionDisplayPct}%（目标基线 90%）`
      : retentionSource === 'estimated'
        ? isEn
          ? `No review logs yet — showing estimated recall chance: ${retentionDisplayPct}% (switches to measured curve after first review)`
          : `当前无复习流水，展示预计记住概率：${retentionDisplayPct}%（完成翻卡后自动切换实测曲线）`
        : isEn
          ? 'No reviewed cards yet; complete your first flashcard review to generate the memory curve'
          : '尚无已复习卡片记录，完成首次闪卡翻卡后生成记忆曲线';

  const tableRows: Array<Array<React.ReactNode>> =
    actualPoints.length > 0
      ? retentionWeekly
          .filter((w) => w.reviewed > 0)
          .map((w) => [
            w.weekStartDate,
            w.reviewed,
            w.passed,
            w.retentionPct !== null ? `${w.retentionPct}%` : '—',
          ])
      : retrievabilityHistogram.map((b) => [
          isEn ? `Est. retrievability ${b.label}` : `估算可提取度 ${b.label}`,
          b.count,
          '—',
          totalRetrievabilityCards > 0
            ? `${Math.round((b.count / totalRetrievabilityCards) * 100)}%`
            : '—',
        ]);

  return (
    <ChartCardShell
      id="retention-curve"
      title={isEn ? 'Memory Retention & Estimated Recall' : '真实记忆留存率与预计记住概率'}
      subtitle={subtitle}
      isEmpty={isEmpty}
      emptyTitle={isEn ? 'Waiting for retention samples' : '待积累记忆留存样本'}
      emptyDescription={
        isEn
          ? 'Complete at least one flashcard review to track weekly recall retention and estimated memory distribution.'
          : '完成至少一次闪卡复习后，此处将按周追踪真实留存率并展示卡片预计记住概率分布。'
      }
      tableHeaders={
        actualPoints.length > 0
          ? isEn
            ? ['Week Start', 'Reviews', 'Passed', 'Recall Rate']
            : ['周起始日', '复习次数', '通过次数', '实测留存率']
          : isEn
            ? ['Retrievability Range', 'Cards', 'Note', 'Share']
            : ['可提取度区间', '卡片数', '说明', '占比']
      }
      tableRows={tableRows}
      insight={insight}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 border-t-2 border-primary" />
              {isEn ? 'Weekly recall rate' : '周实测留存率'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 border-t border-dashed border-sem-ok" />
              {isEn ? '90% target baseline' : '90% 理想目标线'}
            </span>
          </div>
          <span className="tabular-nums">
            {isEn
              ? `Est. retrievability covers ${totalRetrievabilityCards} reviewed cards`
              : `估算可提取度覆盖 ${totalRetrievabilityCards} 张已学卡`}
          </span>
        </div>
      }
    >
      <ChartTooltipBox
        visible={Boolean(activeWeek && activeWeek.reviewed > 0) || Boolean(activeBucket)}
        xPct={
          activeWeek && hoveredWeekIdx !== null
            ? (hoveredWeekIdx / Math.max(1, retentionWeekly.length - 1)) * 100
            : hoveredBucketIdx !== null
              ? ((hoveredBucketIdx + 0.5) / Math.max(1, retrievabilityHistogram.length)) * 100
              : 50
        }
      >
        {activeWeek && activeWeek.reviewed > 0 ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {isEn ? `Week ${activeWeek.weekStartDate}` : `周 ${activeWeek.weekStartDate}`}
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  Recall rate <strong className="text-foreground">{activeWeek.retentionPct}%</strong>{' '}
                  (Passed {activeWeek.passed}/{activeWeek.reviewed})
                </>
              ) : (
                <>
                  实测留存 <strong className="text-foreground">{activeWeek.retentionPct}%</strong>（通过{' '}
                  {activeWeek.passed}/{activeWeek.reviewed}）
                </>
              )}
            </div>
          </div>
        ) : activeBucket ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {isEn
                ? `Est. retrievability ${activeBucket.label}`
                : `估算可提取度 ${activeBucket.label}`}
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  <strong className="text-foreground">{activeBucket.count}</strong> cards
                </>
              ) : (
                <>
                  卡片数 <strong className="text-foreground">{activeBucket.count}</strong> 张
                </>
              )}
            </div>
          </div>
        ) : null}
      </ChartTooltipBox>

      {/* Primary Weekly Recall Retention Line */}
      {actualPoints.length > 0 ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block"
          role="img"
          aria-label={
            isEn
              ? '12-week memory retention trend line chart'
              : '近 12 周真实记忆留存率趋势折线图'
          }
        >
          {/* Ideal 85%-95% shaded band */}
          <rect
            x={padL}
            y={toY(95)}
            width={plotW}
            height={toY(85) - toY(95)}
            fill="var(--sk-chart-ok-soft, rgba(16, 185, 129, 0.14))"
          />

          {/* Y axis ticks */}
          {[50, 70, 85, 90, 100].map((v) => {
            const y = toY(v);
            const isTarget = v === 90;
            return (
              <g key={v}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={isTarget ? 'var(--sk-chart-ok, var(--sem-ok))' : 'var(--border)'}
                  strokeWidth={isTarget ? 1.25 : 0.8}
                  strokeDasharray={isTarget ? '4 3' : v === 50 ? undefined : '2 3'}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  fontSize={9}
                  textAnchor="end"
                  fill={isTarget ? 'var(--sk-chart-ok-ink, var(--sem-ok))' : 'var(--muted-foreground)'}
                  fontWeight={isTarget ? 600 : 400}
                  className="tabular-nums"
                >
                  {v}%
                </text>
              </g>
            );
          })}

          {/* Polyline */}
          {actualPoints.length >= 2 && (
            <polyline
              fill="none"
              stroke="var(--primary)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePts}
            />
          )}

          {/* Data nodes */}
          {actualPoints.map((p) => {
            const cx = toX(p.idx);
            const cy = toY(p.retentionPct ?? 0);
            const isActive = hoveredWeekIdx === p.idx;
            return (
              <circle
                key={p.weekStartDate}
                cx={cx}
                cy={cy}
                r={isActive ? 5 : 3.5}
                fill="var(--surface)"
                stroke="var(--primary)"
                strokeWidth={2}
                tabIndex={0}
                role="img"
                aria-label={
                  isEn
                    ? `Week ${p.weekStartDate}: recall retention ${p.retentionPct}%, passed ${p.passed}/${p.reviewed}`
                    : `周 ${p.weekStartDate}：实测留存率 ${p.retentionPct}%，通过 ${p.passed}/${p.reviewed}`
                }
                className="outline-none cursor-pointer transition-[r] duration-150 motion-reduce:transition-none"
                onMouseEnter={() => setHoveredWeekIdx(p.idx)}
                onMouseLeave={() => setHoveredWeekIdx(null)}
                onFocus={() => setHoveredWeekIdx(p.idx)}
                onBlur={() => setHoveredWeekIdx(null)}
              />
            );
          })}

          {/* X week labels */}
          {retentionWeekly.map((w, idx) =>
            idx % 2 === 0 || idx === retentionWeekly.length - 1 ? (
              <text
                key={w.weekStartDate}
                x={toX(idx)}
                y={H - 7}
                fontSize={9}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                className="tabular-nums"
              >
                {w.weekLabel}
              </text>
            ) : null,
          )}
        </svg>
      ) : (
        <div className="rounded-lg border border-border/80 bg-surface-subtle/35 px-3 py-2 text-[11.5px] text-muted-foreground">
          {isEn ? (
            <>
              No review logs yet; showing{' '}
              <strong className="mx-0.5 text-foreground">estimated recall probability</strong>{' '}
              distribution from existing cards as a memory health baseline.
            </>
          ) : (
            <>
              尚无复习流水，暂以既有卡片的
              <strong className="mx-1 text-foreground">预计记住概率</strong>
              分布展示记忆健康度。
            </>
          )}
        </div>
      )}

      {/* Mini Retrievability Histogram (Always visible when reviewed cards exist) */}
      {totalRetrievabilityCards > 0 && (
        <div className="mt-3 pt-2.5 border-t border-border/60">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground/90">
              {isEn ? 'Estimated Retrievability Distribution' : '估算可提取度分布'}
            </span>
            <span className="tabular-nums">
              {isEn
                ? `${totalRetrievabilityCards} reviewed cards`
                : `共 ${totalRetrievabilityCards} 张已复习卡`}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {retrievabilityHistogram.map((b, idx) => {
              const pctH = maxBucket > 0 ? Math.max(8, Math.round((b.count / maxBucket) * 44)) : 4;
              const barColor =
                idx === 0
                  ? 'var(--sk-chart-core, var(--sem-core))'
                  : idx === 1
                    ? 'var(--sk-chart-l2, var(--sem-l2))'
                    : idx === 2
                      ? 'var(--sk-chart-warn, var(--sem-warn))'
                      : idx === 3
                        ? 'var(--sk-chart-l4, var(--sem-l4))'
                        : 'var(--sk-chart-ok, var(--sem-ok))';
              return (
                <div
                  key={b.label}
                  tabIndex={0}
                  role="img"
                  aria-label={
                    isEn
                      ? `Estimated retrievability ${b.label}: ${b.count} cards`
                      : `估算可提取度 ${b.label}：${b.count} 张`
                  }
                  onMouseEnter={() => setHoveredBucketIdx(idx)}
                  onMouseLeave={() => setHoveredBucketIdx(null)}
                  onFocus={() => setHoveredBucketIdx(idx)}
                  onBlur={() => setHoveredBucketIdx(null)}
                  className="flex flex-col items-center gap-1 rounded-md p-1 hover:bg-surface-subtle/70 outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-default"
                >
                  <span className="text-[10.5px] font-medium text-foreground tabular-nums">
                    {b.count}
                  </span>
                  <div className="flex h-11 w-full items-end justify-center">
                    <div
                      className="w-6 rounded-t-xs transition-all duration-200 motion-reduce:transition-none"
                      style={{
                        height: b.count > 0 ? pctH : 3,
                        backgroundColor: b.count > 0 ? barColor : 'var(--border)',
                      }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground tabular-nums">{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 4. StabilityHistogramSvg — FSRS stability buckets + clickable high-lapse cards
// ---------------------------------------------------------------------------

const STABILITY_COLORS = [
  'var(--sk-chart-neutral, var(--sem-neutral))',
  'var(--sk-chart-core, var(--sem-core))',
  'var(--sk-chart-l2, var(--sem-l2))',
  'var(--sk-chart-warn, var(--sem-warn))',
  'var(--sk-chart-l4, var(--sem-l4))',
  'var(--sk-chart-ok, var(--sem-ok))',
];

export function StabilityHistogramSvg({
  stabilityHistogram,
  highLapseCards,
  onSelectConcept,
  conceptTitles,
  insight,
}: {
  stabilityHistogram: HistogramBucket[];
  highLapseCards: HighLapseCardItem[];
  onSelectConcept: (conceptId: string) => void;
  conceptTitles?: BilingualTitleMap;
  insight?: React.ReactNode;
}) {
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const lapseListView = useListView({
    items: highLapseCards,
    initialPageSize: 10,
  });

  const resolveCardTitle = (card: HighLapseCardItem) =>
    conceptTitles?.[card.conceptId] ? pickText(conceptTitles[card.conceptId], card.title) : card.title;

  const totalCards = useMemo(
    () => stabilityHistogram.reduce((sum, b) => sum + safeNum(b.count), 0),
    [stabilityHistogram],
  );
  const maxCount = useMemo(
    () => stabilityHistogram.reduce((m, b) => Math.max(m, safeNum(b.count)), 0),
    [stabilityHistogram],
  );

  const W = 520;
  const H = 172;
  const padL = 34;
  const padR = 14;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / Math.max(1, stabilityHistogram.length);
  const barW = Math.min(44, slotW * 0.62);

  const active = hoveredIdx !== null ? stabilityHistogram[hoveredIdx] : null;
  const activeXPct =
    hoveredIdx !== null
      ? ((hoveredIdx + 0.5) / Math.max(1, stabilityHistogram.length)) * 100
      : 50;

  return (
    <ChartCardShell
      id="stability-histogram"
      title={isEn ? 'Memory Strength Distribution & Stubborn Cards' : '记忆牢固度分布与常忘卡片'}
      insight={insight}
      subtitle={
        isEn
          ? `${totalCards} total cards · Frequent forgets (≥ 2): ${highLapseCards.length}`
          : `全部 ${totalCards} 张记忆卡 · 多次遗忘（≥ 2 次）：${highLapseCards.length} 张`
      }
      isEmpty={totalCards === 0}
      emptyTitle={isEn ? 'No flashcards yet' : '尚无记忆卡片'}
      emptyDescription={
        isEn
          ? 'Cards will be grouped by memory strength once you start reviewing flashcards.'
          : '进入闪卡复习并完成评级后，卡片会按记忆牢固程度自动分组展示。'
      }
      tableHeaders={isEn ? ['Strength Bucket', 'Cards', 'Share'] : ['牢固度区间', '卡片数', '占比']}
      tableRows={stabilityHistogram.map((b) => [
        localizeStabilityLabel(b.label, locale),
        b.count,
        totalCards > 0 ? `${Math.round((b.count / totalCards) * 100)}%` : '0%',
      ])}
      footer={
        highLapseCards.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              {isEn
                ? `Stubborn cards (${highLapseCards.length}) — click to open concept drawer`
                : `常忘卡片速达（共 ${highLapseCards.length} 张，点击查看原知识卡）`}
            </div>
            <div className="divide-y divide-border/60 rounded-lg border border-border bg-surface-subtle/30">
              {lapseListView.pageItems.map((card) => (
                <button
                  key={card.cardId}
                  type="button"
                  onClick={() => onSelectConcept(card.conceptId)}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span className="min-w-0 truncate text-foreground">{resolveCardTitle(card)}</span>
                  <span className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    <span className="text-sem-core font-medium">
                      {isEn ? `${card.lapses} forgets` : `遗忘 ${card.lapses} 次`}
                    </span>
                    {card.stabilityDays !== null && (
                      <span>{isEn ? `${card.stabilityDays}d` : `牢固 ${card.stabilityDays}天`}</span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                  </span>
                </button>
              ))}
            </div>
            <ListPaginationBar
              testId="high-lapse-pagination"
              totalItems={lapseListView.filteredCount}
              page={lapseListView.page}
              totalPages={lapseListView.totalPages}
              pageSize={lapseListView.pageSize}
              startIndex={lapseListView.startIndex}
              endIndex={lapseListView.endIndex}
              onPageChange={lapseListView.setPage}
              onPageSizeChange={lapseListView.setPageSize}
            />
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {isEn
              ? 'No high-lapse cards yet (cards with 2 or more lapses will appear here for focused breakdown).'
              : '暂无高遗忘卡（连续遗忘 ≥ 2 次的卡片会自动汇总于此便于重点拆解）。'}
          </p>
        )
      }
    >
      <ChartTooltipBox visible={Boolean(active)} xPct={activeXPct}>
        {active && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {isEn
                ? `Stability bucket: ${localizeStabilityLabel(active.label, locale)}`
                : `稳定性区间：${active.label}`}
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  <strong className="text-foreground">{active.count}</strong> cards (
                  {totalCards > 0 ? Math.round((active.count / totalCards) * 100) : 0}%)
                </>
              ) : (
                <>
                  卡片数 <strong className="text-foreground">{active.count}</strong> 张（
                  {totalCards > 0 ? Math.round((active.count / totalCards) * 100) : 0}%）
                </>
              )}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label={
          isEn ? 'Memory strength distribution histogram' : '记忆牢固度分布直方图'
        }
      >
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="var(--border)"
                strokeDasharray={t === 0 ? undefined : '2 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                fontSize={9.5}
                textAnchor="end"
                fill="var(--muted-foreground)"
                className="tabular-nums"
              >
                {Math.round(maxCount * t)}
              </text>
            </g>
          );
        })}

        {stabilityHistogram.map((b, idx) => {
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const h = maxCount > 0 ? (b.count / maxCount) * plotH : 0;
          const y = padT + plotH - h;
          const color = STABILITY_COLORS[idx % STABILITY_COLORS.length];
          const isActive = hoveredIdx === idx;
          const bucketLabel = localizeStabilityLabel(b.label, locale);
          return (
            <g key={b.label}>
              <rect
                x={x}
                y={b.count > 0 ? y : padT + plotH - 2}
                width={barW}
                height={b.count > 0 ? h : 2}
                rx={3}
                fill={b.count > 0 ? color : 'var(--border)'}
                opacity={isActive ? 1 : 0.88}
                stroke={isActive ? 'var(--foreground)' : 'none'}
                strokeWidth={isActive ? 1.2 : 0}
                tabIndex={0}
                role="img"
                aria-label={
                  isEn
                    ? `Stability ${bucketLabel}: ${b.count} cards`
                    : `稳定性 ${b.label}：${b.count} 张`
                }
                className="outline-none cursor-pointer transition-opacity duration-150 motion-reduce:transition-none"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
              />
              <text
                x={x + barW / 2}
                y={Math.max(padT - 3, y - 4)}
                fontSize={10}
                textAnchor="middle"
                fill="var(--foreground)"
                fontWeight={500}
                className="tabular-nums pointer-events-none"
              >
                {b.count}
              </text>
              <text
                x={x + barW / 2}
                y={H - 8}
                fontSize={10}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                className="tabular-nums"
              >
                {bucketLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 5. ModuleMasteryBarSvg — 100% stacked horizontal bars per module (click-through)
// ---------------------------------------------------------------------------

const MASTERY_SEGMENTS: Array<{
  key: 'lv5' | 'lv4' | 'lv3' | 'lv2' | 'lv1' | 'unassessed';
  labelZh: string;
  labelEn: string;
  color: string;
}> = [
  { key: 'lv5', labelZh: '5分 精通', labelEn: 'Lv5 Mastered', color: 'var(--sk-chart-ok, var(--sem-ok))' },
  { key: 'lv4', labelZh: '4分 熟练', labelEn: 'Lv4 Proficient', color: 'var(--sk-chart-l4, var(--sem-l4))' },
  { key: 'lv3', labelZh: '3分 模糊', labelEn: 'Lv3 Shaky', color: 'var(--sk-chart-warn, var(--sem-warn))' },
  { key: 'lv2', labelZh: '2分 较弱', labelEn: 'Lv2 Weak', color: 'var(--sk-chart-l2, var(--sem-l2))' },
  { key: 'lv1', labelZh: '1分 陌生', labelEn: 'Lv1 Unfamiliar', color: 'var(--sk-chart-core, var(--sem-core))' },
  { key: 'unassessed', labelZh: '未评估', labelEn: 'Unrated', color: 'var(--muted)' },
];

export function ModuleMasteryBarSvg({
  moduleMastery,
  onSelectModule,
  moduleTitles,
  weakConcepts,
  onSelectConcept,
  conceptTitles,
  insight,
}: {
  moduleMastery: ModuleMasteryItem[];
  onSelectModule: (moduleId: string) => void;
  moduleTitles?: BilingualTitleMap;
  weakConcepts?: ConceptQuadrantPoint[];
  onSelectConcept?: (conceptId: string) => void;
  conceptTitles?: BilingualTitleMap;
  insight?: React.ReactNode;
}) {
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const activeMod = hoveredIdx !== null ? moduleMastery[hoveredIdx] : null;

  const resolveModuleTitle = (mod: ModuleMasteryItem) =>
    moduleTitles?.[mod.moduleId] ? pickText(moduleTitles[mod.moduleId], mod.titleZh) : mod.titleZh;

  const funnelStats = useMemo(() => {
    let total = 0;
    let proficient = 0;
    let shaky = 0;
    let unassessed = 0;
    for (const m of moduleMastery) {
      total += m.total;
      proficient += m.levels[4] + m.levels[5];
      shaky += m.levels[1] + m.levels[2] + m.levels[3];
      unassessed += m.unassessed;
    }
    const rated = total - unassessed;
    const coveragePct = total > 0 ? Math.round((rated / total) * 100) : 0;
    return { total, proficient, shaky, unassessed, coveragePct };
  }, [moduleMastery]);

  const priorityWeakList = useMemo(() => {
    if (!weakConcepts || weakConcepts.length === 0) return [];
    return [...weakConcepts]
      .filter((p) => p.masteryScore > 0 && p.masteryScore <= 3)
      .sort(
        (a, b) =>
          a.masteryScore - b.masteryScore || b.frictionScore - a.frictionScore,
      )
      .slice(0, 3);
  }, [weakConcepts]);

  return (
    <ChartCardShell
      id="module-mastery"
      title={isEn ? 'Mastery Distribution by Module' : '各章节掌握度分布'}
      insight={insight}
      subtitle={
        isEn
          ? '100% stacked breakdown (click any module row to open notes)'
          : '100% 堆叠占比（点击任意章节行直达讲义）'
      }
      isEmpty={moduleMastery.length === 0}
      emptyTitle={isEn ? 'No modules available in this course' : '当前课程暂无章节数据'}
      emptyDescription={
        isEn
          ? 'Load a course containing study modules to inspect per-module mastery breakdown.'
          : '加载包含讲义章节的课程后，此处将按章汇总熟练度分布。'
      }
      tableHeaders={
        isEn
          ? ['Module', 'Concepts', 'Lv5', 'Lv4', 'Lv3', 'Lv2', 'Lv1', 'Unrated', 'Proficient']
          : ['章节', '知识点总数', '5分', '4分', '3分', '2分', '1分', '未评', '达标率']
      }
      tableRows={moduleMastery.map((m) => {
        const modTitle = resolveModuleTitle(m);
        return [
          m.week ? `W${m.week} ${modTitle}` : modTitle,
          m.total,
          m.levels[5],
          m.levels[4],
          m.levels[3],
          m.levels[2],
          m.levels[1],
          m.unassessed,
          `${m.proficientPct}%`,
        ];
      })}
      footer={
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          {MASTERY_SEGMENTS.map((seg) => (
            <span key={seg.key} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-xs border border-border/50"
                style={{ backgroundColor: seg.color }}
              />
              {isEn ? seg.labelEn : seg.labelZh}
            </span>
          ))}
        </div>
      }
    >
      <ChartTooltipBox visible={Boolean(activeMod)} xPct={50}>
        {activeMod && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{resolveModuleTitle(activeMod)}</div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  Proficient (Lv4–5) <strong className="text-foreground">{activeMod.proficientPct}%</strong> ·{' '}
                  {activeMod.total} items
                </>
              ) : (
                <>
                  达标(4–5分) <strong className="text-foreground">{activeMod.proficientPct}%</strong> · 共{' '}
                  {activeMod.total} 项
                </>
              )}
            </div>
            <div className="text-muted-foreground">
              {isEn
                ? `Lv5:${activeMod.levels[5]} · Lv4:${activeMod.levels[4]} · Lv3:${activeMod.levels[3]} · Lv2:${activeMod.levels[2]} · Lv1:${activeMod.levels[1]} · Unrated:${activeMod.unassessed}`
                : `5分:${activeMod.levels[5]} · 4分:${activeMod.levels[4]} · 3分:${activeMod.levels[3]} · 2分:${activeMod.levels[2]} · 1分:${activeMod.levels[1]} · 未评:${activeMod.unassessed}`}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1 sk-scroll-pane">
        {moduleMastery.map((mod, idx) => {
          const modTitle = resolveModuleTitle(mod);
          const total = Math.max(1, mod.total);
          const counts = [
            mod.levels[5],
            mod.levels[4],
            mod.levels[3],
            mod.levels[2],
            mod.levels[1],
            mod.unassessed,
          ];
          let cursor = 0;
          return (
            <button
              key={mod.moduleId}
              type="button"
              onClick={() => onSelectModule(mod.moduleId)}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              className="group w-full rounded-lg border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-surface-subtle/50 transition-colors cursor-pointer"
              aria-label={
                isEn
                  ? `Open module ${modTitle}: ${mod.proficientPct}% proficient, ${mod.total} concepts`
                  : `跳转章节 ${modTitle}：达标率 ${mod.proficientPct}%，共 ${mod.total} 个知识点`
              }
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-medium text-foreground group-hover:text-primary">
                  {mod.week ? (
                    <span className="mr-1.5 font-mono text-[10.5px] text-muted-foreground">
                      W{mod.week}
                    </span>
                  ) : null}
                  {modTitle}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {isEn ? `${mod.proficientPct}% · ${mod.total}` : `${mod.proficientPct}% · ${mod.total}项`}
                </span>
              </div>
              <svg
                viewBox="0 0 300 10"
                preserveAspectRatio="none"
                className="h-2.5 w-full rounded-full overflow-hidden bg-surface-subtle block"
                aria-hidden="true"
              >
                {counts.map((cnt, sIdx) => {
                  const width = (cnt / total) * 300;
                  const x = cursor;
                  cursor += width;
                  if (width <= 0) return null;
                  return (
                    <rect
                      key={MASTERY_SEGMENTS[sIdx].key}
                      x={x}
                      y={0}
                      width={width}
                      height={10}
                      fill={MASTERY_SEGMENTS[sIdx].color}
                    />
                  );
                })}
              </svg>
            </button>
          );
        })}
      </div>

      {/* Course Mastery Funnel Strip + Quick-Jump Weakest Concepts (Balances height beside Stability + High-Lapse list) */}
      <div
        data-testid="module-mastery-funnel"
        className="mt-3 pt-2.5 border-t border-border/60 space-y-2.5"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border/70 rounded-lg border border-border/70 bg-surface-subtle/20 tabular-nums">
          <div className="px-2.5 py-2 space-y-0.5">
            <div className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Rated Coverage' : '自评覆盖率'}
            </div>
            <div className="font-mono text-xs font-semibold text-foreground">
              {funnelStats.coveragePct}%
            </div>
          </div>
          <div className="px-2.5 py-2 space-y-0.5">
            <div className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Proficient (4–5)' : '熟练 (4–5分)'}
            </div>
            <div
              className="font-mono text-xs font-semibold"
              style={{ color: 'var(--sk-chart-ok-ink, var(--sem-ok))' }}
            >
              {funnelStats.proficient} {isEn ? 'items' : '项'}
            </div>
          </div>
          <div className="px-2.5 py-2 space-y-0.5">
            <div className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Needs Polish (1–3)' : '待打磨 (1–3分)'}
            </div>
            <div
              className="font-mono text-xs font-semibold"
              style={{ color: 'var(--sk-chart-warn-ink, var(--sem-warn))' }}
            >
              {funnelStats.shaky} {isEn ? 'items' : '项'}
            </div>
          </div>
          <div className="px-2.5 py-2 space-y-0.5">
            <div className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Unrated' : '尚未评估'}
            </div>
            <div className="font-mono text-xs font-semibold text-muted-foreground">
              {funnelStats.unassessed} {isEn ? 'items' : '项'}
            </div>
          </div>
        </div>

        {priorityWeakList.length > 0 && onSelectConcept && (
          <div className="space-y-1">
            <div className="text-[10.5px] font-medium text-muted-foreground">
              {isEn
                ? 'Priority concepts to lift (click to open drawer)'
                : '优先提拉薄弱知识点（点击抽屉复盘）'}
            </div>
            <div className="divide-y divide-border/60 rounded-lg border border-border/75 bg-surface-subtle/25">
              {priorityWeakList.map((pt) => {
                const cTitle = conceptTitles?.[pt.conceptId]
                  ? pickText(conceptTitles[pt.conceptId], pt.titleZh)
                  : pt.titleZh;
                return (
                  <button
                    key={pt.conceptId}
                    type="button"
                    onClick={() => onSelectConcept(pt.conceptId)}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-surface-subtle transition-colors cursor-pointer"
                  >
                    <span className="min-w-0 truncate text-foreground">{cTitle}</span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                      <span
                        className="font-semibold"
                        style={{
                          color:
                            pt.masteryScore <= 2
                              ? 'var(--sk-chart-core-ink, var(--sem-core))'
                              : 'var(--sk-chart-warn-ink, var(--sem-warn))',
                        }}
                      >
                        {isEn ? `Lv${pt.masteryScore}` : `${pt.masteryScore}分`}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 6. ExamTrendAndBloomSvg — Exam Score % + Guess Markers & 4-Tier Bloom Bars
// ---------------------------------------------------------------------------

export function ExamTrendAndBloomSvg({
  examTrend,
  bloomStats,
  insight,
  resetSignal,
}: {
  examTrend: ExamTrendItem[];
  bloomStats: BloomStatItem[];
  insight?: React.ReactNode;
  resetSignal?: number;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [hoveredExamIdx, setHoveredExamIdx] = useState<number | null>(null);
  const [hoveredBloomIdx, setHoveredBloomIdx] = useState<number | null>(null);
  const [showScoreLine, setShowScoreLine] = useState(true);
  const [showGuessMarkers, setShowGuessMarkers] = useState(true);
  const [showTargetLine, setShowTargetLine] = useState(true);
  const [hoveredTrendLegend, setHoveredTrendLegend] = useState<'score' | 'guess' | 'target' | null>(null);
  const [selectedDepths, setSelectedDepths] = useState<string[]>([]);

  const resetExamTrend = () => {
    setShowScoreLine(true);
    setShowGuessMarkers(true);
    setShowTargetLine(true);
    setSelectedDepths([]);
    setHoveredExamIdx(null);
    setHoveredBloomIdx(null);
    setHoveredTrendLegend(null);
  };

  useEffect(() => {
    if (!resetSignal) return;
    resetExamTrend();
  }, [resetSignal]);

  const examTrendDirty =
    !showScoreLine || !showGuessMarkers || !showTargetLine || selectedDepths.length > 0;

  const hasBloomData = bloomStats.some((b) => b.answered > 0);
  const isEmpty = examTrend.length === 0 && !hasBloomData;

  const W = 520;
  const H = 148;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const toY = (pct: number) => padT + plotH * (1 - clamp(pct / 100, 0, 1));
  const toX = (idx: number) =>
    examTrend.length <= 1
      ? padL + plotW / 2
      : padL + (idx / (examTrend.length - 1)) * plotW;

  const scoreLinePts = examTrend
    .map((e, idx) => `${toX(idx).toFixed(1)},${toY(e.scorePct).toFixed(1)}`)
    .join(' ');

  const activeExam = hoveredExamIdx !== null ? examTrend[hoveredExamIdx] : null;
  const activeBloom = hoveredBloomIdx !== null ? bloomStats[hoveredBloomIdx] : null;

  const tableRows: Array<Array<React.ReactNode>> = [
    ...examTrend.map((e) => [
      isEn ? `Exam · ${e.dateLabel}` : `模考 · ${e.dateLabel}`,
      e.examTitle,
      `${e.scorePct}%`,
      isEn
        ? `Guess ${e.guessRatioPct}% · ${formatDurationMin(e.elapsedSec, locale)}`
        : `蒙对率 ${e.guessRatioPct}% · ${formatDurationMin(e.elapsedSec, locale)}`,
    ]),
    ...bloomStats.map((b) => {
      const bloomLabel = getBloomLabel(b, locale);
      return [
        `${isEn ? 'Depth' : '考察深度'} · ${bloomLabel}`,
        isEn ? `${b.correct}/${b.answered} Qs` : `${b.correct}/${b.answered} 题`,
        b.accuracyPct !== null ? `${b.accuracyPct}%` : '—',
        b.answered > 0
          ? isEn
            ? 'Attempted'
            : '已作答统计'
          : isEn
            ? 'Not started'
            : '待作答',
      ];
    }),
  ];

  return (
    <ChartCardShell
      id="exam-bloom"
      title={isEn ? 'Exam Score Trend × Thinking Depth' : '模考得分趋势 × 考察深度分层'}
      titleAction={
        <ChartResetButton
          testId="chart-reset-exam-trend"
          active={examTrendDirty}
          onReset={resetExamTrend}
          ariaLabel={isEn ? 'Reset exam trend & depth chart' : '重置模考得分趋势与考察深度图筛选'}
        />
      }
      insight={insight}
      subtitle={
        isEn
          ? 'Track exam scores, low-confidence guess rates, and 4-tier thinking depth accuracy'
          : '追踪历次模考得分、蒙对占比及四级考察深度正确率'
      }
      isEmpty={isEmpty}
      emptyTitle={isEn ? 'No exam or question attempts yet' : '尚无模考与答题统计'}
      emptyDescription={
        isEn
          ? 'Complete a mock exam or practice drill to plot score trends, guess markers, and thinking-depth accuracy.'
          : '完成一场模拟测验或练习题后，将自动绘制得分曲线、蒙对标记与考察深度分层分析。'
      }
      tableHeaders={
        isEn
          ? ['Dimension', 'Item', 'Score / Accuracy', 'Details']
          : ['维度', '项目', '正确/得分率', '补充说明']
      }
      tableRows={tableRows}
      footer={
        <InteractiveChartLegendGroup ariaLabel={isEn ? 'Toggle exam score trend layers' : '切换模考趋势图例'}>
          <InteractiveChartLegendItem
            mode="reference"
            active={showScoreLine}
            hovered={hoveredTrendLegend === 'score'}
            indicator="solid-line"
            color="var(--sk-chart-primary, var(--primary))"
            label={isEn ? 'Exam score %' : '模考得分率'}
            onToggle={() => setShowScoreLine((v) => !v)}
            onHoverChange={(h) => setHoveredTrendLegend(h ? 'score' : null)}
            testId="exam-trend-legend-score"
          />
          <InteractiveChartLegendItem
            mode="reference"
            active={showGuessMarkers}
            hovered={hoveredTrendLegend === 'guess'}
            indicator="diamond"
            color="var(--sk-chart-warn, var(--sem-warn))"
            label={isEn ? 'Includes guessed responses' : '含蒙对作答标记'}
            onToggle={() => setShowGuessMarkers((v) => !v)}
            onHoverChange={(h) => setHoveredTrendLegend(h ? 'guess' : null)}
            testId="exam-trend-legend-guess"
          />
          <InteractiveChartLegendItem
            mode="reference"
            active={showTargetLine}
            hovered={hoveredTrendLegend === 'target'}
            indicator="dashed-line"
            color="var(--sk-chart-ok, var(--sem-ok))"
            label={isEn ? '80% target line' : '80% 达标线'}
            onToggle={() => setShowTargetLine((v) => !v)}
            onHoverChange={(h) => setHoveredTrendLegend(h ? 'target' : null)}
            testId="exam-trend-legend-target"
          />
        </InteractiveChartLegendGroup>
      }
    >
      <ChartTooltipBox
        visible={Boolean(activeExam || activeBloom)}
        xPct={
          activeExam && hoveredExamIdx !== null
            ? examTrend.length <= 1
              ? 50
              : (hoveredExamIdx / (examTrend.length - 1)) * 100
            : 50
        }
      >
        {activeExam ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {activeExam.examTitle} ({activeExam.dateLabel})
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  Score <strong className="text-foreground">{activeExam.scorePct}%</strong> · Guess{' '}
                  <strong className="text-sem-warn">{activeExam.guessRatioPct}%</strong>
                </>
              ) : (
                <>
                  得分率 <strong className="text-foreground">{activeExam.scorePct}%</strong> · 蒙对率{' '}
                  <strong className="text-sem-warn">{activeExam.guessRatioPct}%</strong>
                </>
              )}
            </div>
            <div className="text-muted-foreground">
              {isEn
                ? `Time ${formatDurationMin(activeExam.elapsedSec, locale)}`
                : `用时 ${formatDurationMin(activeExam.elapsedSec, locale)}`}
            </div>
          </div>
        ) : activeBloom ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {isEn ? 'Depth' : '考察深度'} · {getBloomLabel(activeBloom, locale)}
            </div>
            <div className="text-muted-foreground">
              {isEn ? (
                <>
                  Accuracy{' '}
                  <strong className="text-foreground">
                    {activeBloom.accuracyPct !== null ? `${activeBloom.accuracyPct}%` : '—'}
                  </strong>{' '}
                  ({activeBloom.correct}/{activeBloom.answered} Qs)
                </>
              ) : (
                <>
                  正确率{' '}
                  <strong className="text-foreground">
                    {activeBloom.accuracyPct !== null ? `${activeBloom.accuracyPct}%` : '—'}
                  </strong>{' '}
                  （{activeBloom.correct}/{activeBloom.answered} 题）
                </>
              )}
            </div>
          </div>
        ) : null}
      </ChartTooltipBox>

      {/* Top: Exam Score Polyline */}
      {examTrend.length > 0 ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block"
          role="img"
          aria-label={
            isEn
              ? 'Exam score trend and guess marker line chart'
              : '历次模考得分率与蒙对标记折线图'
          }
        >
          {[0, 50, 80, 100].map((v) => {
            if (v === 80 && !showTargetLine) return null;
            const y = toY(v);
            const isTarget = v === 80;
            return (
              <g key={v}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={isTarget ? 'var(--sk-chart-ok, var(--sem-ok))' : 'var(--border)'}
                  strokeDasharray={v === 0 ? undefined : '3 3'}
                  strokeWidth={isTarget && hoveredTrendLegend === 'target' ? 2 : 1}
                  strokeOpacity={isTarget ? (hoveredTrendLegend === 'target' ? 1 : 0.65) : 1}
                  className={SVG_MICRO_SCALE_CLASS}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  fontSize={9}
                  textAnchor="end"
                  fill="var(--muted-foreground)"
                  className="tabular-nums"
                >
                  {v}%
                </text>
              </g>
            );
          })}

          {showScoreLine && examTrend.length >= 2 && (
            <polyline
              fill="none"
              stroke="var(--primary)"
              strokeWidth={hoveredTrendLegend === 'score' ? 2.8 : 2}
              strokeOpacity={hoveredTrendLegend !== null && hoveredTrendLegend !== 'score' ? 0.25 : 1}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={scoreLinePts}
              className={SVG_MICRO_SCALE_CLASS}
            />
          )}

          {examTrend.map((item, idx) => {
            const cx = toX(idx);
            const cy = toY(item.scorePct);
            const isActive = hoveredExamIdx === idx;
            const hasGuess = item.guessRatioPct > 0;
            const emphasizeGuess = hasGuess && (isActive || hoveredTrendLegend === 'guess');
            const emphasizeNode = isActive || hoveredTrendLegend === 'score';
            return (
              <g key={item.attemptId}>
                {showGuessMarkers && hasGuess && (
                  <rect
                    x={cx - 4.5}
                    y={cy - 4.5}
                    width={9}
                    height={9}
                    transform={`rotate(45 ${cx} ${cy})`}
                    fill="var(--sk-chart-warn-soft, var(--sem-warn-soft))"
                    stroke="var(--sk-chart-warn, var(--sem-warn))"
                    strokeWidth={emphasizeGuess ? 2 : 1.35}
                    opacity={hoveredTrendLegend !== null && hoveredTrendLegend !== 'guess' ? 0.25 : 1}
                    className={cn('pointer-events-none', SVG_MICRO_SCALE_CLASS)}
                  />
                )}
                {showScoreLine && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={emphasizeNode ? 5.2 : 3.2}
                    fill="var(--surface)"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    opacity={hoveredTrendLegend !== null && hoveredTrendLegend !== 'score' && !(hoveredTrendLegend === 'guess' && hasGuess) ? 0.28 : 1}
                    tabIndex={0}
                    role="img"
                    aria-label={
                      isEn
                        ? `${item.examTitle} (${item.dateLabel}): score ${item.scorePct}%, guess ratio ${item.guessRatioPct}%`
                        : `${item.examTitle} (${item.dateLabel})：得分率 ${item.scorePct}%，蒙对率 ${item.guessRatioPct}%`
                    }
                    className={cn('outline-none cursor-pointer', SVG_MICRO_SCALE_CLASS)}
                    onMouseEnter={() => setHoveredExamIdx(idx)}
                    onMouseLeave={() => setHoveredExamIdx(null)}
                    onFocus={() => setHoveredExamIdx(idx)}
                    onBlur={() => setHoveredExamIdx(null)}
                  />
                )}
                <text
                  x={cx}
                  y={H - 6}
                  fontSize={9}
                  textAnchor="middle"
                  fill="var(--muted-foreground)"
                  className="tabular-nums"
                >
                  {item.dateLabel}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <div className="rounded-lg border border-border/80 bg-surface-subtle/35 px-3 py-2 text-[11.5px] text-muted-foreground">
          {isEn ? 'No submitted mock exams yet.' : '尚无已提交模考记录。'}
        </div>
      )}

      {/* Bottom: 4-tier Thinking Depth Accuracy Bars */}
      <div className="mt-3 pt-2.5 border-t border-border/60 space-y-2">
        <div className="text-[11px] font-medium text-muted-foreground">
          {isEn ? 'Accuracy by Thinking Depth' : '各考察深度正确率'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {bloomStats.map((b, idx) => {
            const pct = b.accuracyPct;
            const bloomLabel = getBloomLabel(b, locale);
            const isSelected = selectedDepths.includes(b.level);
            const isDimmed = selectedDepths.length > 0 && !isSelected;
            const barColor =
              pct === null
                ? 'var(--border)'
                : pct >= 80
                  ? 'var(--sk-chart-ok, var(--sem-ok))'
                  : pct >= 60
                    ? 'var(--sk-chart-warn, var(--sem-warn))'
                    : 'var(--sk-chart-core, var(--sem-core))';
            return (
              <button
                key={b.level}
                type="button"
                aria-pressed={isSelected}
                aria-label={
                  isEn
                    ? `${bloomLabel}: ${pct !== null ? `${pct}% accuracy` : 'not attempted yet'}, ${b.answered} questions`
                    : `${b.labelZh}：${pct !== null ? `正确率 ${pct}%` : '暂未作答'}，共 ${b.answered} 题`
                }
                onClick={() => setSelectedDepths((prev) => toggleMultiSelectKey(prev, b.level))}
                onMouseEnter={() => setHoveredBloomIdx(idx)}
                onMouseLeave={() => setHoveredBloomIdx(null)}
                onFocus={() => setHoveredBloomIdx(idx)}
                onBlur={() => setHoveredBloomIdx(null)}
                className={cn(
                  'rounded-lg border px-2.5 py-2 text-left space-y-1.5 cursor-pointer outline-none',
                  'transition-[transform,opacity,border-color,background-color] duration-150 ease-out',
                  'hover:scale-[1.03] active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none',
                  'focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected
                    ? 'border-primary/60 bg-primary-soft/20'
                    : isDimmed
                      ? 'border-border/55 bg-surface-subtle/15 opacity-50 hover:opacity-100'
                      : 'border-border/70 bg-surface-subtle/30 hover:border-border-strong',
                )}
              >
                <div className="flex items-center justify-between text-[11.5px] tabular-nums">
                  <span className="font-medium text-foreground">{bloomLabel}</span>
                  <span className="text-muted-foreground">
                    {pct !== null ? (
                      <>
                        <strong className="text-foreground">{pct}%</strong> ({b.correct}/{b.answered})
                      </>
                    ) : isEn ? (
                      '— (N/A)'
                    ) : (
                      '— (未作答)'
                    )}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-surface-subtle overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200 motion-reduce:transition-none"
                    style={{
                      width: `${pct !== null ? clamp(pct, 4, 100) : 0}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 7. WeaknessQuadrantSvg — 2D Mastery vs Friction Scatter / Bubble Chart
// ---------------------------------------------------------------------------

const QUADRANT_META: Record<
  ConceptQuadrant,
  {
    labelZh: string;
    labelEn: string;
    shortLabelZh: string;
    shortLabelEn: string;
    color: string;
  }
> = {
  stuck: {
    labelZh: '重点卡点区',
    labelEn: 'Stuck Zone',
    shortLabelZh: '重点卡点',
    shortLabelEn: 'Stuck',
    color: 'var(--sk-chart-core, var(--sem-core))',
  },
  mastered_hot: {
    labelZh: '高频巩固区',
    labelEn: 'Reinforce Zone',
    shortLabelZh: '高频巩固',
    shortLabelEn: 'Reinforce',
    color: 'var(--sk-chart-warn, var(--sem-warn))',
  },
  unstarted: {
    labelZh: '未启动区',
    labelEn: 'Unstarted',
    shortLabelZh: '未启动',
    shortLabelEn: 'Unstarted',
    color: 'var(--sk-chart-neutral, var(--sem-neutral))',
  },
  solid: {
    labelZh: '稳固区',
    labelEn: 'Solid Zone',
    shortLabelZh: '稳固',
    shortLabelEn: 'Solid',
    color: 'var(--sk-chart-ok, var(--sem-ok))',
  },
};

export function WeaknessQuadrantSvg({
  points,
  onSelectConcept,
  conceptTitles,
  insight,
  resetSignal,
}: {
  points: ConceptQuadrantPoint[];
  onSelectConcept: (conceptId: string) => void;
  conceptTitles?: BilingualTitleMap;
  insight?: React.ReactNode;
  resetSignal?: number;
}) {
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';
  const [selectedQuads, setSelectedQuads] = useState<ConceptQuadrant[]>([]);
  const [hoveredQuad, setHoveredQuad] = useState<ConceptQuadrant | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const resetWeakness = () => {
    setSelectedQuads([]);
    setHoveredQuad(null);
    setHoveredId(null);
  };

  useEffect(() => {
    if (!resetSignal) return;
    resetWeakness();
  }, [resetSignal]);

  const weaknessDirty = selectedQuads.length > 0;

  const resolveConceptTitle = (p: ConceptQuadrantPoint) =>
    conceptTitles?.[p.conceptId] ? pickText(conceptTitles[p.conceptId], p.titleZh) : p.titleZh;
  const getQuadLabel = (q: ConceptQuadrant) =>
    isEn ? QUADRANT_META[q].labelEn : QUADRANT_META[q].labelZh;
  const getQuadShortLabel = (q: ConceptQuadrant) =>
    isEn ? QUADRANT_META[q].shortLabelEn : QUADRANT_META[q].shortLabelZh;
  const formatMasteryScore = (score: number) =>
    score > 0 ? (isEn ? `Lv${score}` : `${score}分`) : isEn ? 'Unrated' : '未评';

  const quadCounts = useMemo(() => {
    const counts: Record<ConceptQuadrant, number> = {
      stuck: 0,
      mastered_hot: 0,
      unstarted: 0,
      solid: 0,
    };
    for (const p of points) counts[p.quadrant]++;
    return counts;
  }, [points]);

  const visiblePoints = points;

  const maxFriction = useMemo(
    () => points.reduce((m, p) => Math.max(m, safeNum(p.frictionScore)), 0),
    [points],
  );
  const yMax = Math.max(6, Math.ceil(maxFriction * 1.15));
  const yDivider = 3; // matches learning-analytics.ts quadrant threshold
  const xDivider = 3.5; // separates Lv0-3 from Lv4-5 cleanly

  const W = 540;
  const H = 248;
  const padL = 40;
  const padR = 18;
  const padT = 22;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const toX = (val: number) => padL + clamp(val / 5.3, 0, 1) * plotW;
  const toY = (val: number) => padT + plotH * (1 - clamp(val / yMax, 0, 1));

  // Deterministic non-crossing jitter so overlapping bubbles remain clickable
  const plottedPoints = useMemo(() => {
    return visiblePoints.map((p) => {
      const jx = (hashToUnit(p.conceptId, 11) - 0.5) * 0.36;
      const jy = (hashToUnit(p.conceptId, 37) - 0.5) * 0.34;
      const minX = p.masteryScore >= 4 ? xDivider + 0.14 : 0.08;
      const maxX = p.masteryScore >= 4 ? 5.18 : xDivider - 0.14;
      const minY = p.frictionScore >= yDivider ? yDivider + 0.16 : 0.12;
      const maxY = p.frictionScore >= yDivider ? yMax - 0.2 : yDivider - 0.16;
      const plotX = clamp(p.masteryScore + jx, minX, maxX);
      const plotY = clamp(p.frictionScore + jy, minY, maxY);
      const r = 4.2 + Math.min(7.5, Math.sqrt(Math.max(0, p.frictionScore)) * 1.65);
      return { p, cx: toX(plotX), cy: toY(plotY), r };
    });
  }, [visiblePoints, yMax]);

  const activePoint = hoveredId ? points.find((p) => p.conceptId === hoveredId) ?? null : null;
  const activePlotted = hoveredId
    ? plottedPoints.find((item) => item.p.conceptId === hoveredId)
    : null;
  const activeXPct = activePlotted ? ((activePlotted.cx - padL) / plotW) * 100 : 50;

  const sortedForTable = useMemo(
    () =>
      [...points]
        .sort((a, b) => b.frictionScore - a.frictionScore || a.masteryScore - b.masteryScore)
        .slice(0, 60),
    [points],
  );

  return (
    <ChartCardShell
      id="weakness-quadrant"
      title={isEn ? 'Weakness & Friction Quadrant' : '薄弱与困扰四象限诊断图'}
      titleAction={
        <ChartResetButton
          testId="chart-reset-weakness"
          active={weaknessDirty}
          onReset={resetWeakness}
          ariaLabel={isEn ? 'Reset weakness quadrant filter' : '重置薄弱知识点象限图筛选'}
        />
      }
      insight={insight}
      subtitle={
        isEn
          ? 'X: Mastery (0–5) · Y: Friction (AI asks + mistakes + lapses) · Click a bubble to open concept'
          : '横轴：掌握度 (0–5) · 纵轴：困扰指数（AI 追问 + 错题 + 闪卡遗忘）· 点击气泡打开知识卡'
      }
      isEmpty={points.length === 0}
      emptyTitle={isEn ? 'No concept distribution yet' : '尚无知识点分布'}
      emptyDescription={
        isEn
          ? 'Load course concepts to plot stuck and solid quadrants.'
          : '加载课程知识点后将自动定位卡点区与稳固区。'
      }
      tableHeaders={
        isEn
          ? ['Concept', 'Quadrant', 'Mastery', 'Friction', 'AI Asks', 'Open Errors', 'Lapses']
          : ['知识点', '象限', '掌握度', '困扰指数', 'AI 追问', '未解错题', '遗忘数']
      }
      tableRows={sortedForTable.map((p) => [
        resolveConceptTitle(p),
        getQuadLabel(p.quadrant),
        formatMasteryScore(p.masteryScore),
        p.frictionScore,
        p.aiAskCount,
        p.unresolvedWrongCount,
        p.fsrsLapses,
      ])}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <InteractiveChartLegendGroup ariaLabel={isEn ? 'Filter quadrants (multi-select)' : '按象限多选筛选'}>
            {(['stuck', 'mastered_hot', 'unstarted', 'solid'] as const).map((q) => {
              const active = selectedQuads.includes(q);
              const hoveredByBubble = activePoint?.quadrant === q;
              return (
                <InteractiveChartLegendItem
                  key={q}
                  mode="series"
                  active={active}
                  dimmed={selectedQuads.length > 0 && !active}
                  hovered={hoveredQuad === q || hoveredByBubble}
                  indicator="dot"
                  color={QUADRANT_META[q].color}
                  label={getQuadLabel(q)}
                  count={quadCounts[q]}
                  onToggle={() => setSelectedQuads((prev) => toggleMultiSelectKey(prev, q))}
                  onHoverChange={(h) => setHoveredQuad(h ? q : null)}
                  testId={`weakness-quad-legend-${q}`}
                />
              );
            })}
          </InteractiveChartLegendGroup>
          {selectedQuads.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedQuads([])}
              className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
            >
              {isEn ? `Show all (${points.length})` : `显示全部 (${points.length})`}
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
        <button
          type="button"
          onClick={() => setSelectedQuads([])}
          aria-pressed={selectedQuads.length === 0}
          className={cn(
            'rounded-full border px-2 py-0.5 cursor-pointer tabular-nums transition-colors',
            selectedQuads.length === 0
              ? 'border-foreground/50 bg-surface font-semibold text-foreground'
              : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {isEn ? 'All' : '全部'} {points.length}
        </button>
        {(['stuck', 'mastered_hot', 'unstarted', 'solid'] as const).map((q) => {
          const active = selectedQuads.includes(q);
          return (
            <InteractiveChartLegendItem
              key={q}
              mode="series"
              active={active}
              dimmed={selectedQuads.length > 0 && !active}
              hovered={hoveredQuad === q || activePoint?.quadrant === q}
              indicator="dot"
              color={QUADRANT_META[q].color}
              label={getQuadShortLabel(q)}
              count={quadCounts[q]}
              onToggle={() => setSelectedQuads((prev) => toggleMultiSelectKey(prev, q))}
              onHoverChange={(h) => setHoveredQuad(h ? q : null)}
              testId={`weakness-quad-chip-${q}`}
            />
          );
        })}
      </div>

      <ChartTooltipBox visible={Boolean(activePoint)} xPct={activeXPct}>
        {activePoint && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{resolveConceptTitle(activePoint)}</div>
            <div className="text-muted-foreground">
              {getQuadLabel(activePoint.quadrant)} · {isEn ? 'Mastery' : '掌握度'}{' '}
              <strong className="text-foreground">
                {formatMasteryScore(activePoint.masteryScore)}
              </strong>{' '}
              · {isEn ? 'Friction' : '困扰'}{' '}
              <strong className="text-foreground">{activePoint.frictionScore}</strong>
            </div>
            <div className="text-muted-foreground">
              {isEn
                ? `AI asks ${activePoint.aiAskCount} · Errors ${activePoint.unresolvedWrongCount} · Lapses ${activePoint.fsrsLapses} (click to open)`
                : `AI 追问 ${activePoint.aiAskCount} · 错题 ${activePoint.unresolvedWrongCount} · 遗忘 ${activePoint.fsrsLapses}（点击打开）`}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label={
          isEn
            ? 'Mastery vs friction four-quadrant scatter plot; click any bubble to open its concept drawer'
            : '掌握度与困扰指数四象限散点图，点击任意气泡可打开对应知识点抽屉'
        }
      >
        {/* Subtle stuck quadrant wash */}
        <rect
          x={padL}
          y={padT}
          width={toX(xDivider) - padL}
          height={toY(yDivider) - padT}
          fill="color-mix(in srgb, var(--sk-chart-core, var(--sem-core)) 6%, transparent)"
        />
        {/* Subtle solid quadrant wash */}
        <rect
          x={toX(xDivider)}
          y={toY(yDivider)}
          width={W - padR - toX(xDivider)}
          height={padT + plotH - toY(yDivider)}
          fill="color-mix(in srgb, var(--sk-chart-ok, var(--sem-ok)) 6%, transparent)"
        />

        {/* Plot border */}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="var(--border)"
        />

        {/* Quadrant dashed dividers */}
        <line
          x1={toX(xDivider)}
          y1={padT}
          x2={toX(xDivider)}
          y2={padT + plotH}
          stroke="var(--border-strong)"
          strokeDasharray="4 3"
        />
        <line
          x1={padL}
          y1={toY(yDivider)}
          x2={W - padR}
          y2={toY(yDivider)}
          stroke="var(--border-strong)"
          strokeDasharray="4 3"
        />

        {/* Quadrant corner labels */}
        <text x={padL + 6} y={padT + 13} fontSize={9.5} fontWeight={600} fill="var(--sk-chart-core-ink, var(--sem-core))">
          {getQuadLabel('stuck')}
        </text>
        <text
          x={W - padR - 6}
          y={padT + 13}
          fontSize={9.5}
          fontWeight={600}
          textAnchor="end"
          fill="var(--sk-chart-warn-ink, var(--sem-warn))"
        >
          {getQuadLabel('mastered_hot')}
        </text>
        <text x={padL + 6} y={padT + plotH - 6} fontSize={9.5} fill="var(--muted-foreground)">
          {getQuadLabel('unstarted')}
        </text>
        <text
          x={W - padR - 6}
          y={padT + plotH - 6}
          fontSize={9.5}
          fontWeight={600}
          textAnchor="end"
          fill="var(--sk-chart-ok-ink, var(--sem-ok))"
        >
          {getQuadLabel('solid')}
        </text>

        {/* X axis ticks (0..5) */}
        {[0, 1, 2, 3, 4, 5].map((score) => (
          <text
            key={score}
            x={toX(score)}
            y={H - 10}
            fontSize={9.5}
            textAnchor="middle"
            fill="var(--muted-foreground)"
            className="tabular-nums"
          >
            {score === 0 ? (isEn ? 'N/A' : '未评') : isEn ? `Lv${score}` : `${score}分`}
          </text>
        ))}

        {/* Y axis ticks */}
        {[0, yDivider, yMax].map((val) => (
          <text
            key={val}
            x={padL - 6}
            y={toY(val) + 3}
            fontSize={9.5}
            textAnchor="end"
            fill="var(--muted-foreground)"
            className="tabular-nums"
          >
            {val}
          </text>
        ))}

        {/* Interactive concept bubbles */}
        {plottedPoints.map(({ p, cx, cy, r }) => {
          const isActive = hoveredId === p.conceptId;
          const matchesQuad = selectedQuads.length === 0 || selectedQuads.includes(p.quadrant);
          const isQuadHovered = hoveredQuad === p.quadrant;
          const isSoftenedByHover = hoveredQuad !== null && hoveredQuad !== p.quadrant;
          const isEmphasized = (isActive || isQuadHovered) && matchesQuad;
          const color = QUADRANT_META[p.quadrant].color;
          const title = resolveConceptTitle(p);
          const quadLabel = getQuadLabel(p.quadrant);
          const masteryStr = formatMasteryScore(p.masteryScore);
          return (
            <circle
              key={p.conceptId}
              cx={cx}
              cy={cy}
              r={isActive ? r + 2 : r}
              fill={color}
              fillOpacity={
                !matchesQuad
                  ? 0.14
                  : isSoftenedByHover
                    ? 0.18
                    : isEmphasized
                      ? 0.96
                      : 0.74
              }
              stroke={isActive ? 'var(--foreground)' : 'var(--surface)'}
              strokeWidth={isActive ? 1.8 : 1}
              tabIndex={matchesQuad ? 0 : -1}
              role="button"
              aria-label={
                isEn
                  ? `${title}: ${quadLabel}, mastery ${masteryStr}, friction ${p.frictionScore}, press Enter to open concept card`
                  : `${title}：${quadLabel}，掌握度 ${masteryStr}，困扰指数 ${p.frictionScore}，回车打开知识卡`
              }
              className={cn(
                'outline-none',
                matchesQuad ? 'cursor-pointer' : 'pointer-events-none',
                SVG_MICRO_SCALE_CLASS,
              )}
              style={getSvgMicroScaleStyle(isEmphasized, 'center', isActive ? 1.15 : 1.08)}
              onMouseEnter={() => setHoveredId(p.conceptId)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(p.conceptId)}
              onBlur={() => setHoveredId(null)}
              onClick={() => onSelectConcept(p.conceptId)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectConcept(p.conceptId);
                }
              }}
            />
          );
        })}
      </svg>
    </ChartCardShell>
  );
}
