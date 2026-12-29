import React, { useMemo, useState } from 'react';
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
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Shared Chart Shell (WCAG AA Chart / Data Table Toggle + Cold-Start Guard)
// ---------------------------------------------------------------------------

export interface ChartCardShellProps {
  id: string;
  title: string;
  subtitle?: string;
  controls?: React.ReactNode;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  tableCaption?: string;
  tableHeaders: string[];
  tableRows: Array<Array<React.ReactNode>>;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function ChartCardShell({
  id,
  title,
  subtitle,
  controls,
  isEmpty = false,
  emptyTitle = '暂无可视化数据',
  emptyDescription = '开始复习卡片、完成刷题或评估知识点后，此处将自动呈现分析图表。',
  tableCaption,
  tableHeaders,
  tableRows,
  footer,
  className,
  children,
}: ChartCardShellProps) {
  const [showTable, setShowTable] = useState(false);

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
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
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
            title={showTable ? '切换回 SVG 图表视图' : '切换为无障碍原始数据表'}
          >
            {showTable ? (
              <>
                <BarChart3 className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>图表</span>
              </>
            ) : (
              <>
                <Table2 className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>数据表</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showTable ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface-subtle/25 max-h-72 overflow-y-auto sk-scroll-pane">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <caption className="sr-only">{tableCaption ?? `${title} 原始数据表`}</caption>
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
                    暂无明细记录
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
          <p className="text-xs font-medium text-foreground">{emptyTitle}</p>
          <p className="mt-1 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">
            {emptyDescription}
          </p>
        </div>
      ) : (
        <div className="relative min-w-0">{children}</div>
      )}

      {footer && <div className="border-t border-border/70 pt-2.5">{footer}</div>}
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

function formatDurationMin(sec: number): string {
  const m = Math.round(Math.max(0, sec) / 60);
  if (m === 0 && sec > 0) return '<1 分钟';
  return `${m} 分钟`;
}

function formatShortDate(isoDate: string): string {
  return isoDate.length >= 10 ? isoDate.slice(5) : isoDate;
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

const HEATMAP_METRIC_LABELS: Record<HeatmapMetric, string> = {
  totalActivity: '综合活跃',
  fsrsReviewed: 'FSRS 复习',
  examQuestions: '习题数',
  aiTurns: 'AI 问答',
};

const HEATMAP_PALETTES: Record<HeatmapPalette, { label: string; token: string }> = {
  forest: { label: '林绿', token: 'var(--sem-ok)' },
  ocean: { label: '海蓝', token: 'var(--primary)' },
  amber: { label: '琥珀', token: 'var(--sem-warn)' },
  violet: { label: '紫罗兰', token: 'var(--flag-purple)' },
  slate: { label: '岩灰', token: 'var(--foreground)' },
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
}: {
  days: HeatmapDayItem[];
  currentStreakDays?: number;
  longestStreakDays?: number;
}) {
  const [rangeMode, setRangeMode] = useState<'16w' | '365d'>('16w');
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');
  const [metric, setMetric] = useState<HeatmapMetric>('totalActivity');
  const [palette, setPalette] = useState<HeatmapPalette>('forest');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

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
          markers.push({ col: cIdx, label: `${mNum}月` });
          lastMonth = monthKey;
        }
      }
    });

    return { weekColumns: cols, monthMarkers: markers };
  }, [visibleDays, metricValues, maxDayMetric]);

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
      formatDurationMin(d.activeDurationSec),
    ]);
  }, [visibleDays]);

  const cellSize = rangeMode === '16w' ? 14 : 11;
  const cellGap = rangeMode === '16w' ? 3 : 2.5;
  const step = cellSize + cellGap;
  const padLeft = 24;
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
      title="学习与复习活跃热力图"
      subtitle={`统计口径：${HEATMAP_METRIC_LABELS[metric]}（共 ${summary.totalMetric} 次 · 活跃 ${summary.activeDays} 天）`}
      isEmpty={visibleDays.length === 0}
      emptyTitle="尚无每日活跃记录"
      emptyDescription="翻卡、答题或提问后会自动点亮每日日历热力格。"
      tableHeaders={['日期', '综合活跃', 'FSRS 复习', '习题数', 'AI 问答', '专注时长']}
      tableRows={tableRows}
      controls={
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Range toggle */}
          <div className="inline-flex rounded-md border border-border bg-surface-subtle/60 p-0.5 text-[11px]">
            {(['16w', '365d'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRangeMode(r);
                  setActiveIdx(null);
                }}
                aria-pressed={rangeMode === r}
                className={cn(
                  'rounded px-2 py-0.5 transition-colors cursor-pointer',
                  rangeMode === r
                    ? 'bg-surface font-medium text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {r === '16w' ? '近16周' : '全年365天'}
              </button>
            ))}
          </div>

          {/* Daily vs Weekly */}
          <div className="inline-flex rounded-md border border-border bg-surface-subtle/60 p-0.5 text-[11px]">
            {(['daily', 'weekly'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGranularity(g);
                  setActiveIdx(null);
                }}
                aria-pressed={granularity === g}
                className={cn(
                  'rounded px-2 py-0.5 transition-colors cursor-pointer',
                  granularity === g
                    ? 'bg-surface font-medium text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {g === 'daily' ? '按天' : '按周'}
              </button>
            ))}
          </div>

          {/* Metric selector */}
          <select
            aria-label="选择热力图统计指标"
            value={metric}
            onChange={(e) => setMetric(e.target.value as HeatmapMetric)}
            className="h-7 rounded-md border border-border bg-surface px-2 text-[11px] text-foreground focus:border-primary focus:outline-none cursor-pointer"
          >
            {(Object.keys(HEATMAP_METRIC_LABELS) as HeatmapMetric[]).map((k) => (
              <option key={k} value={k}>
                {HEATMAP_METRIC_LABELS[k]}
              </option>
            ))}
          </select>

          {/* 5 palette dots */}
          <div
            role="group"
            aria-label="热力图配色主题"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/50 px-1.5 h-7"
          >
            {(Object.keys(HEATMAP_PALETTES) as HeatmapPalette[]).map((p) => {
              const active = palette === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-label={`配色：${HEATMAP_PALETTES[p].label}`}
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
              当前连续 <strong className="text-foreground">{currentStreakDays}</strong> 天 · 历史最长{' '}
              <strong className="text-foreground">{longestStreakDays}</strong> 天
            </span>
          </div>
          <div className="flex items-center gap-1.5" aria-label="色阶图例">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lv) => (
              <span
                key={lv}
                aria-hidden="true"
                className="h-3 w-3 rounded-[3px] border border-border/70"
                style={{ backgroundColor: heatmapFill(lv, palette) }}
              />
            ))}
            <span>多</span>
          </div>
        </div>
      }
    >
      <ChartTooltipBox visible={Boolean(activeDay || activeWeek)} xPct={tooltipXPct}>
        {activeDay ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{activeDay.date}</div>
            <div className="text-muted-foreground">
              综合活跃 <span className="text-foreground font-medium">{activeDay.totalActivity}</span> · 专注{' '}
              <span className="text-foreground font-medium">{formatDurationMin(activeDay.activeDurationSec)}</span>
            </div>
            <div className="text-muted-foreground">
              FSRS {activeDay.fsrsReviewed} · 刷题 {activeDay.examQuestions} · AI {activeDay.aiTurns}
            </div>
          </div>
        ) : activeWeek ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {formatShortDate(activeWeek.startDate)} – {formatShortDate(activeWeek.endDate)}
            </div>
            <div className="text-muted-foreground">
              {HEATMAP_METRIC_LABELS[metric]}{' '}
              <span className="text-foreground font-medium">{activeWeek.sum}</span> · 专注{' '}
              <span className="text-foreground font-medium">{formatDurationMin(activeWeek.sec)}</span>
            </div>
            <div className="text-muted-foreground">
              FSRS {activeWeek.fsrs} · 刷题 {activeWeek.exam} · AI {activeWeek.ai}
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
            aria-label={`学习活跃热力图，展示${rangeMode === '16w' ? '近 16 周' : '全年 365 天'}的${HEATMAP_METRIC_LABELS[metric]}`}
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
              { r: 0, label: '一' },
              { r: 2, label: '三' },
              { r: 4, label: '五' },
            ].map((w) => (
              <text
                key={w.r}
                x={padLeft - 6}
                y={padTop + w.r * step + cellSize * 0.78}
                fontSize={9.5}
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
                    aria-label={`${cell.day.date}：${HEATMAP_METRIC_LABELS[metric]} ${cell.val}，FSRS ${cell.day.fsrsReviewed}，习题 ${cell.day.examQuestions}，AI ${cell.day.aiTurns}`}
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
          aria-label={`按周聚合的${HEATMAP_METRIC_LABELS[metric]}柱状图`}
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
                  aria-label={`${w.startDate} 至 ${w.endDate}：${HEATMAP_METRIC_LABELS[metric]} ${w.sum}`}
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
}: {
  forecast30d: ForecastDayItem[];
  peakDay: ForecastDayItem;
}) {
  const [capacity, setCapacity] = useState<number>(20);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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
      title="未来 30 天 FSRS 到期负荷预测"
      subtitle={
        peakDay.totalDue > 0
          ? `30 日合计 ${totalDue30d} 张 · 峰值 ${formatShortDate(peakDay.date)} (${peakDay.totalDue} 张)`
          : '未来 30 天暂无待复习卡片积压'
      }
      isEmpty={forecast30d.length === 0 || totalDue30d === 0}
      emptyTitle="未来 30 天无到期复习卡"
      emptyDescription="生成或开始 FSRS 间隔复习后，系统会自动预测每日复习压力并标出峰值日。"
      tableHeaders={['日期', '总到期', '常规复习', '学习/重学', '优先强化']}
      tableRows={forecast30d.map((d) => [
        d.dayOffset === 0 ? `${d.date} (今日)` : d.date,
        d.totalDue,
        d.regularDue,
        d.learningDue,
        d.boostedDue,
      ])}
      controls={
        <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <span>日容量线</span>
          <select
            aria-label="设置每日建议容量参考线"
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="h-7 rounded-md border border-border bg-surface px-1.5 text-[11px] text-foreground tabular-nums cursor-pointer"
          >
            {[15, 20, 35, 50].map((v) => (
              <option key={v} value={v}>
                {v} 张
              </option>
            ))}
          </select>
        </label>
      }
      footer={
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: 'var(--primary)' }} />
            常规复习
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: 'var(--sem-warn)' }} />
            学习/重学
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: 'var(--sem-core)' }} />
            优先强化
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-foreground/60" />
            每日容量线 ({capacity})
          </span>
        </div>
      }
    >
      <ChartTooltipBox visible={Boolean(active)} xPct={activeXPct}>
        {active && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              {active.date} {active.dayOffset === 0 ? '(今日)' : `(+${active.dayOffset}天)`}
            </div>
            <div className="text-muted-foreground">
              合计 <strong className="text-foreground">{active.totalDue}</strong> 张
              {active.totalDue > capacity ? ' · 超出容量线' : ''}
            </div>
            <div className="text-muted-foreground">
              常规 {active.regularDue} · 学习 {active.learningDue} · 强化 {active.boostedDue}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label={`未来 30 天 FSRS 复习负荷堆叠柱状图，峰值日为 ${peakDay.date} 共 ${peakDay.totalDue} 张`}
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
                aria-label={`${d.date}：总到期 ${d.totalDue} 张，常规 ${d.regularDue}，学习中 ${d.learningDue}，优先强化 ${d.boostedDue}`}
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
                  fill="var(--primary)"
                  opacity={isActive ? 1 : 0.88}
                  className="pointer-events-none"
                />
              )}
              {hLearn > 0 && (
                <rect
                  x={x}
                  y={yLearn}
                  width={barW}
                  height={hLearn}
                  fill="var(--sem-warn)"
                  opacity={isActive ? 1 : 0.9}
                  className="pointer-events-none"
                />
              )}
              {hBoost > 0 && (
                <rect
                  x={x}
                  y={yBoost}
                  width={barW}
                  height={hBoost}
                  rx={1.5}
                  fill="var(--sem-core)"
                  opacity={isActive ? 1 : 0.94}
                  className="pointer-events-none"
                />
              )}
              {isPeak && (
                <g className="pointer-events-none">
                  <circle cx={x + barW / 2} cy={Math.max(padT - 5, yBoost - 5)} r={2.8} fill="var(--sem-core)" />
                  <text
                    x={clamp(x + barW / 2, padL + 42, W - padR - 42)}
                    y={Math.max(11, yBoost - 10)}
                    fontSize={9.5}
                    fontWeight={600}
                    textAnchor="middle"
                    fill="var(--sem-core)"
                    className="tabular-nums"
                  >
                    峰值 {d.totalDue} ({formatShortDate(d.date)})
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
                  {idx === 0 ? '今日' : formatShortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}

        {/* Capacity dashed reference line */}
        <line
          x1={padL}
          y1={capY}
          x2={W - padR}
          y2={capY}
          stroke="var(--foreground)"
          strokeOpacity={0.55}
          strokeWidth={1.15}
          strokeDasharray="4 3"
          className="pointer-events-none"
        />
      </svg>
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 3. RetentionLineSvg — Weekly True Retention vs 90% Target + Retrievability Mini-Bar
// ---------------------------------------------------------------------------

export function RetentionLineSvg({
  retentionWeekly,
  retrievabilityHistogram,
  retentionSource,
  retentionDisplayPct,
}: {
  retentionWeekly: RetentionWeekItem[];
  retrievabilityHistogram: HistogramBucket[];
  retentionSource: 'actual' | 'estimated' | 'none';
  retentionDisplayPct: number | null;
}) {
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
      ? `实测 True Retention：${retentionDisplayPct}%（目标基线 90%）`
      : retentionSource === 'estimated'
        ? `当前无复习流水，展示估算可提取度：${retentionDisplayPct}%（完成翻卡后自动切换实测曲线）`
        : '尚无已复习卡片记录，完成首次 FSRS 翻卡后生成记忆曲线';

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
          `估算可提取度 ${b.label}`,
          b.count,
          '—',
          totalRetrievabilityCards > 0
            ? `${Math.round((b.count / totalRetrievabilityCards) * 100)}%`
            : '—',
        ]);

  return (
    <ChartCardShell
      id="retention-curve"
      title="真实留存率与估算可提取度"
      subtitle={subtitle}
      isEmpty={isEmpty}
      emptyTitle="待积累记忆留存样本"
      emptyDescription="完成至少一次 FSRS 复习后，此处将按周追踪 True Retention 并展示卡片估算可提取度分布。"
      tableHeaders={
        actualPoints.length > 0
          ? ['周起始日', '复习次数', '通过次数', '实测留存率']
          : ['可提取度区间', '卡片数', '说明', '占比']
      }
      tableRows={tableRows}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 border-t-2 border-primary" />
              周实测留存率
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 border-t border-dashed border-sem-ok" />
              90% 理想目标线
            </span>
          </div>
          <span className="tabular-nums">
            估算可提取度覆盖 {totalRetrievabilityCards} 张已学卡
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
            <div className="font-semibold text-foreground">周 {activeWeek.weekStartDate}</div>
            <div className="text-muted-foreground">
              实测留存 <strong className="text-foreground">{activeWeek.retentionPct}%</strong>（通过{' '}
              {activeWeek.passed}/{activeWeek.reviewed}）
            </div>
          </div>
        ) : activeBucket ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              估算可提取度 {activeBucket.label}
            </div>
            <div className="text-muted-foreground">
              卡片数 <strong className="text-foreground">{activeBucket.count}</strong> 张
            </div>
          </div>
        ) : null}
      </ChartTooltipBox>

      {/* Primary Weekly True Retention Line */}
      {actualPoints.length > 0 ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block"
          role="img"
          aria-label="近 12 周 FSRS 真实留存率趋势折线图"
        >
          {/* Ideal 85%-95% shaded band */}
          <rect
            x={padL}
            y={toY(95)}
            width={plotW}
            height={toY(85) - toY(95)}
            fill="color-mix(in oklch, var(--sem-ok) 12%, transparent)"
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
                  stroke={isTarget ? 'var(--sem-ok)' : 'var(--border)'}
                  strokeWidth={isTarget ? 1.25 : 0.8}
                  strokeDasharray={isTarget ? '4 3' : v === 50 ? undefined : '2 3'}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  fontSize={9}
                  textAnchor="end"
                  fill={isTarget ? 'var(--sem-ok)' : 'var(--muted-foreground)'}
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
                aria-label={`周 ${p.weekStartDate}：实测留存率 ${p.retentionPct}%，通过 ${p.passed}/${p.reviewed}`}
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
          尚无 FSRS 复习流水，暂以既有卡片的
          <strong className="mx-1 text-foreground">估算可提取度 R(t)</strong>
          分布展示记忆健康度。
        </div>
      )}

      {/* Mini Retrievability Histogram (Always visible when reviewed cards exist) */}
      {totalRetrievabilityCards > 0 && (
        <div className="mt-3 pt-2.5 border-t border-border/60">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground/90">估算可提取度分布</span>
            <span className="tabular-nums">共 {totalRetrievabilityCards} 张已复习卡</span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {retrievabilityHistogram.map((b, idx) => {
              const pctH = maxBucket > 0 ? Math.max(8, Math.round((b.count / maxBucket) * 44)) : 4;
              const barColor =
                idx === 0
                  ? 'var(--sem-core)'
                  : idx === 1
                    ? 'var(--sem-l2)'
                    : idx === 2
                      ? 'var(--sem-warn)'
                      : idx === 3
                        ? 'var(--sem-l4)'
                        : 'var(--sem-ok)';
              return (
                <div
                  key={b.label}
                  tabIndex={0}
                  role="img"
                  aria-label={`估算可提取度 ${b.label}：${b.count} 张`}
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
  'var(--sem-neutral)',
  'var(--sem-core)',
  'var(--sem-l2)',
  'var(--sem-warn)',
  'var(--sem-l4)',
  'var(--sem-ok)',
];

export function StabilityHistogramSvg({
  stabilityHistogram,
  highLapseCards,
  onSelectConcept,
}: {
  stabilityHistogram: HistogramBucket[];
  highLapseCards: HighLapseCardItem[];
  onSelectConcept: (conceptId: string) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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
      title="FSRS 稳定性分布与高遗忘卡"
      subtitle={`全部 ${totalCards} 张记忆卡 · 高遗忘卡 (lapses ≥ 2)：${highLapseCards.length} 张`}
      isEmpty={totalCards === 0}
      emptyTitle="尚无 FSRS 记忆卡片"
      emptyDescription="进入 FSRS 间隔复习并完成评估后，卡片会按记忆稳定性自动归档分桶。"
      tableHeaders={['稳定性区间', '卡片数', '占比']}
      tableRows={stabilityHistogram.map((b) => [
        b.label,
        b.count,
        totalCards > 0 ? `${Math.round((b.count / totalCards) * 100)}%` : '0%',
      ])}
      footer={
        highLapseCards.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              高遗忘卡速达（点击打开知识溯源抽屉）
            </div>
            <div className="divide-y divide-border/60 rounded-lg border border-border bg-surface-subtle/30">
              {highLapseCards.slice(0, 5).map((card) => (
                <button
                  key={card.cardId}
                  type="button"
                  onClick={() => onSelectConcept(card.conceptId)}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span className="min-w-0 truncate text-foreground">{card.title}</span>
                  <span className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    <span className="text-sem-core font-medium">遗忘 {card.lapses} 次</span>
                    {card.stabilityDays !== null && <span>S={card.stabilityDays}天</span>}
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            暂无高遗忘卡（连续遗忘 ≥ 2 次的卡片会自动汇总于此便于重点拆解）。
          </p>
        )
      }
    >
      <ChartTooltipBox visible={Boolean(active)} xPct={activeXPct}>
        {active && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">稳定性区间：{active.label}</div>
            <div className="text-muted-foreground">
              卡片数 <strong className="text-foreground">{active.count}</strong> 张（
              {totalCards > 0 ? Math.round((active.count / totalCards) * 100) : 0}%）
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label="FSRS 记忆稳定性分布直方图"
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
                aria-label={`稳定性 ${b.label}：${b.count} 张`}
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
                {b.label}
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
  label: string;
  color: string;
}> = [
  { key: 'lv5', label: '5分 精通', color: 'var(--sem-ok)' },
  { key: 'lv4', label: '4分 熟练', color: 'var(--sem-l4)' },
  { key: 'lv3', label: '3分 模糊', color: 'var(--sem-warn)' },
  { key: 'lv2', label: '2分 较弱', color: 'var(--sem-l2)' },
  { key: 'lv1', label: '1分 陌生', color: 'var(--sem-core)' },
  { key: 'unassessed', label: '未评估', color: 'var(--muted)' },
];

export function ModuleMasteryBarSvg({
  moduleMastery,
  onSelectModule,
}: {
  moduleMastery: ModuleMasteryItem[];
  onSelectModule: (moduleId: string) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const activeMod = hoveredIdx !== null ? moduleMastery[hoveredIdx] : null;

  return (
    <ChartCardShell
      id="module-mastery"
      title="各章节掌握度分布"
      subtitle="100% 堆叠占比（点击任意章节行直达讲义）"
      isEmpty={moduleMastery.length === 0}
      emptyTitle="当前课程暂无章节数据"
      emptyDescription="加载包含讲义章节的课程后，此处将按章汇总熟练度分布。"
      tableHeaders={['章节', '知识点总数', '5分', '4分', '3分', '2分', '1分', '未评', '达标率']}
      tableRows={moduleMastery.map((m) => [
        m.week ? `W${m.week} ${m.titleZh}` : m.titleZh,
        m.total,
        m.levels[5],
        m.levels[4],
        m.levels[3],
        m.levels[2],
        m.levels[1],
        m.unassessed,
        `${m.proficientPct}%`,
      ])}
      footer={
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          {MASTERY_SEGMENTS.map((seg) => (
            <span key={seg.key} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-xs border border-border/50"
                style={{ backgroundColor: seg.color }}
              />
              {seg.label}
            </span>
          ))}
        </div>
      }
    >
      <ChartTooltipBox visible={Boolean(activeMod)} xPct={50}>
        {activeMod && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{activeMod.titleZh}</div>
            <div className="text-muted-foreground">
              达标(4–5分) <strong className="text-foreground">{activeMod.proficientPct}%</strong> · 共{' '}
              {activeMod.total} 项
            </div>
            <div className="text-muted-foreground">
              5分:{activeMod.levels[5]} · 4分:{activeMod.levels[4]} · 3分:{activeMod.levels[3]} · 2分:
              {activeMod.levels[2]} · 1分:{activeMod.levels[1]} · 未评:{activeMod.unassessed}
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1 sk-scroll-pane">
        {moduleMastery.map((mod, idx) => {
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
              aria-label={`跳转章节 ${mod.titleZh}：达标率 ${mod.proficientPct}%，共 ${mod.total} 个知识点`}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-medium text-foreground group-hover:text-primary">
                  {mod.week ? (
                    <span className="mr-1.5 font-mono text-[10.5px] text-muted-foreground">
                      W{mod.week}
                    </span>
                  ) : null}
                  {mod.titleZh}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {mod.proficientPct}% · {mod.total}项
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
    </ChartCardShell>
  );
}

// ---------------------------------------------------------------------------
// 6. ExamTrendAndBloomSvg — Exam Score % + Guess Markers & 4-Tier Bloom Bars
// ---------------------------------------------------------------------------

export function ExamTrendAndBloomSvg({
  examTrend,
  bloomStats,
}: {
  examTrend: ExamTrendItem[];
  bloomStats: BloomStatItem[];
}) {
  const [hoveredExamIdx, setHoveredExamIdx] = useState<number | null>(null);
  const [hoveredBloomIdx, setHoveredBloomIdx] = useState<number | null>(null);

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
      `模考 · ${e.dateLabel}`,
      e.examTitle,
      `${e.scorePct}%`,
      `蒙对率 ${e.guessRatioPct}% · ${formatDurationMin(e.elapsedSec)}`,
    ]),
    ...bloomStats.map((b) => [
      `Bloom · ${b.labelZh}`,
      `${b.correct}/${b.answered} 题`,
      b.accuracyPct !== null ? `${b.accuracyPct}%` : '—',
      b.answered > 0 ? '已作答统计' : '待作答',
    ]),
  ];

  return (
    <ChartCardShell
      id="exam-bloom"
      title="模考得分趋势 × Bloom 认知层级"
      subtitle="追踪历次模考得分、蒙对占比及四级认知正确率"
      isEmpty={isEmpty}
      emptyTitle="尚无模考与答题统计"
      emptyDescription="完成一场模拟测验或练习题后，将自动绘制得分曲线、蒙对标记与 Bloom 认知层级分析。"
      tableHeaders={['维度', '项目', '正确/得分率', '补充说明']}
      tableRows={tableRows}
      footer={
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 border-t-2 border-primary" />
            模考得分率
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rotate-45 border border-sem-warn bg-surface inline-block" />
            含蒙对作答标记
          </span>
        </div>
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
              得分率 <strong className="text-foreground">{activeExam.scorePct}%</strong> · 蒙对率{' '}
              <strong className="text-sem-warn">{activeExam.guessRatioPct}%</strong>
            </div>
            <div className="text-muted-foreground">用时 {formatDurationMin(activeExam.elapsedSec)}</div>
          </div>
        ) : activeBloom ? (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">
              Bloom · {activeBloom.labelZh} ({activeBloom.level})
            </div>
            <div className="text-muted-foreground">
              正确率{' '}
              <strong className="text-foreground">
                {activeBloom.accuracyPct !== null ? `${activeBloom.accuracyPct}%` : '—'}
              </strong>{' '}
              （{activeBloom.correct}/{activeBloom.answered} 题）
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
          aria-label="历次模考得分率与蒙对标记折线图"
        >
          {[0, 50, 80, 100].map((v) => {
            const y = toY(v);
            return (
              <g key={v}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={v === 80 ? 'var(--sem-ok)' : 'var(--border)'}
                  strokeDasharray={v === 0 ? undefined : '3 3'}
                  strokeOpacity={v === 80 ? 0.65 : 1}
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

          {examTrend.length >= 2 && (
            <polyline
              fill="none"
              stroke="var(--primary)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={scoreLinePts}
            />
          )}

          {examTrend.map((item, idx) => {
            const cx = toX(idx);
            const cy = toY(item.scorePct);
            const isActive = hoveredExamIdx === idx;
            const hasGuess = item.guessRatioPct > 0;
            return (
              <g key={item.attemptId}>
                {hasGuess && (
                  <rect
                    x={cx - 4.5}
                    y={cy - 4.5}
                    width={9}
                    height={9}
                    transform={`rotate(45 ${cx} ${cy})`}
                    fill="var(--sem-warn-soft)"
                    stroke="var(--sem-warn)"
                    strokeWidth={1.35}
                    className="pointer-events-none"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isActive ? 5 : 3.2}
                  fill="var(--surface)"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  tabIndex={0}
                  role="img"
                  aria-label={`${item.examTitle} (${item.dateLabel})：得分率 ${item.scorePct}%，蒙对率 ${item.guessRatioPct}%`}
                  className="outline-none cursor-pointer"
                  onMouseEnter={() => setHoveredExamIdx(idx)}
                  onMouseLeave={() => setHoveredExamIdx(null)}
                  onFocus={() => setHoveredExamIdx(idx)}
                  onBlur={() => setHoveredExamIdx(null)}
                />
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
          尚无已提交模考记录。
        </div>
      )}

      {/* Bottom: 4-tier Bloom Accuracy Bars */}
      <div className="mt-3 pt-2.5 border-t border-border/60 space-y-2">
        <div className="text-[11px] font-medium text-muted-foreground">
          Bloom 认知层级正确率
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {bloomStats.map((b, idx) => {
            const pct = b.accuracyPct;
            const barColor =
              pct === null
                ? 'var(--border)'
                : pct >= 80
                  ? 'var(--sem-ok)'
                  : pct >= 60
                    ? 'var(--sem-warn)'
                    : 'var(--sem-core)';
            return (
              <div
                key={b.level}
                tabIndex={0}
                role="img"
                aria-label={`Bloom ${b.labelZh}：${pct !== null ? `正确率 ${pct}%` : '暂未作答'}，共 ${b.answered} 题`}
                onMouseEnter={() => setHoveredBloomIdx(idx)}
                onMouseLeave={() => setHoveredBloomIdx(null)}
                onFocus={() => setHoveredBloomIdx(idx)}
                onBlur={() => setHoveredBloomIdx(null)}
                className="rounded-lg border border-border/70 bg-surface-subtle/30 px-2.5 py-2 space-y-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center justify-between text-[11.5px] tabular-nums">
                  <span className="font-medium text-foreground">{b.labelZh}</span>
                  <span className="text-muted-foreground">
                    {pct !== null ? (
                      <>
                        <strong className="text-foreground">{pct}%</strong> ({b.correct}/{b.answered})
                      </>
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
              </div>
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
  { label: string; color: string; shortDesc: string }
> = {
  stuck: { label: '重点卡点区', color: 'var(--sem-core)', shortDesc: '低掌握 × 高困扰' },
  mastered_hot: { label: '高频巩固区', color: 'var(--sem-warn)', shortDesc: '高掌握 × 高困扰' },
  unstarted: { label: '未启动区', color: 'var(--sem-neutral)', shortDesc: '低掌握 × 低困扰' },
  solid: { label: '稳固区', color: 'var(--sem-ok)', shortDesc: '高掌握 × 低困扰' },
};

export function WeaknessQuadrantSvg({
  points,
  onSelectConcept,
}: {
  points: ConceptQuadrantPoint[];
  onSelectConcept: (conceptId: string) => void;
}) {
  const [filterQuad, setFilterQuad] = useState<ConceptQuadrant | 'all'>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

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

  const visiblePoints = useMemo(
    () => (filterQuad === 'all' ? points : points.filter((p) => p.quadrant === filterQuad)),
    [points, filterQuad],
  );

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
      title="薄弱与困扰四象限诊断图"
      subtitle="横轴：掌握度 (0–5) · 纵轴：困扰指数（AI 追问 + 错题 + FSRS 遗忘）· 点击气泡打开知识卡"
      isEmpty={points.length === 0}
      emptyTitle="尚无知识点分布"
      emptyDescription="加载课程知识点后将自动定位卡点区与稳固区。"
      tableHeaders={['知识点', '象限', '掌握度', '困扰指数', 'AI 追问', '未解错题', '遗忘数']}
      tableRows={sortedForTable.map((p) => [
        p.titleZh,
        QUADRANT_META[p.quadrant].label,
        p.masteryScore > 0 ? `${p.masteryScore}分` : '未评',
        p.frictionScore,
        p.aiAskCount,
        p.unresolvedWrongCount,
        p.fsrsLapses,
      ])}
      footer={
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          {(['stuck', 'mastered_hot', 'unstarted', 'solid'] as const).map((q) => (
            <span key={q} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: QUADRANT_META[q].color }}
              />
              {QUADRANT_META[q].label} ({quadCounts[q]})
            </span>
          ))}
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={() => setFilterQuad('all')}
          aria-pressed={filterQuad === 'all'}
          className={cn(
            'rounded border px-1.5 py-0.5 cursor-pointer tabular-nums transition-colors',
            filterQuad === 'all'
              ? 'border-foreground/50 bg-surface font-semibold text-foreground'
              : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          全部 {points.length}
        </button>
        {(['stuck', 'mastered_hot', 'unstarted', 'solid'] as const).map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setFilterQuad((prev) => (prev === q ? 'all' : q))}
            aria-pressed={filterQuad === q}
            className={cn(
              'rounded border px-1.5 py-0.5 cursor-pointer tabular-nums transition-colors',
              filterQuad === q
                ? 'border-foreground/50 bg-surface font-semibold text-foreground'
                : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {QUADRANT_META[q].label.replace('区', '')} {quadCounts[q]}
          </button>
        ))}
      </div>

      <ChartTooltipBox visible={Boolean(activePoint)} xPct={activeXPct}>
        {activePoint && (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{activePoint.titleZh}</div>
            <div className="text-muted-foreground">
              {QUADRANT_META[activePoint.quadrant].label} · 掌握度{' '}
              <strong className="text-foreground">
                {activePoint.masteryScore > 0 ? `${activePoint.masteryScore}分` : '未评'}
              </strong>{' '}
              · 困扰 <strong className="text-foreground">{activePoint.frictionScore}</strong>
            </div>
            <div className="text-muted-foreground">
              AI 追问 {activePoint.aiAskCount} · 错题 {activePoint.unresolvedWrongCount} · 遗忘{' '}
              {activePoint.fsrsLapses}（点击打开）
            </div>
          </div>
        )}
      </ChartTooltipBox>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label="掌握度与困扰指数四象限散点图，点击任意气泡可打开对应知识点抽屉"
      >
        {/* Subtle stuck quadrant wash */}
        <rect
          x={padL}
          y={padT}
          width={toX(xDivider) - padL}
          height={toY(yDivider) - padT}
          fill="color-mix(in oklch, var(--sem-core) 6%, transparent)"
        />
        {/* Subtle solid quadrant wash */}
        <rect
          x={toX(xDivider)}
          y={toY(yDivider)}
          width={W - padR - toX(xDivider)}
          height={padT + plotH - toY(yDivider)}
          fill="color-mix(in oklch, var(--sem-ok) 5%, transparent)"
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
        <text x={padL + 6} y={padT + 13} fontSize={9.5} fontWeight={600} fill="var(--sem-core)">
          重点卡点区
        </text>
        <text
          x={W - padR - 6}
          y={padT + 13}
          fontSize={9.5}
          fontWeight={600}
          textAnchor="end"
          fill="var(--sem-warn)"
        >
          高频巩固区
        </text>
        <text x={padL + 6} y={padT + plotH - 6} fontSize={9.5} fill="var(--muted-foreground)">
          未启动区
        </text>
        <text
          x={W - padR - 6}
          y={padT + plotH - 6}
          fontSize={9.5}
          fontWeight={600}
          textAnchor="end"
          fill="var(--sem-ok)"
        >
          稳固区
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
            {score === 0 ? '未评' : `${score}分`}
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
          const color = QUADRANT_META[p.quadrant].color;
          return (
            <circle
              key={p.conceptId}
              cx={cx}
              cy={cy}
              r={isActive ? r + 2 : r}
              fill={color}
              fillOpacity={isActive ? 0.95 : 0.72}
              stroke={isActive ? 'var(--foreground)' : 'var(--surface)'}
              strokeWidth={isActive ? 1.8 : 1}
              tabIndex={0}
              role="button"
              aria-label={`${p.titleZh}：${QUADRANT_META[p.quadrant].label}，掌握度 ${p.masteryScore > 0 ? `${p.masteryScore}分` : '未评'}，困扰指数 ${p.frictionScore}，回车打开知识卡`}
              className="outline-none cursor-pointer transition-all duration-150 motion-reduce:transition-none"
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
