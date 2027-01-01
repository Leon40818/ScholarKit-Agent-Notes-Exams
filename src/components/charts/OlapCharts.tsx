import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Gauge,
  Hourglass,
  Info,
  Layers,
  Sparkles,
  Strikethrough,
} from 'lucide-react';
import type { AssessmentType, CompiledCourse, DifficultyBand } from '@schema/index';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import type {
  AssessmentTypeDiagnostic,
  ConceptLongitudinalPoint,
  ConceptRemediationRow,
  CrossMatrixResult,
  DifficultyBandDiagnostic,
  DifficultyTier3,
  EliminationAuditSummary,
  LossReasonKey,
  ModuleDiagnosticRow,
  PacingAndStaminaDiagnostic,
  QuestionDiagnosticFact,
  SpeedAccuracyDiagnostic,
  TypeTimingDrilldownResult,
  AnswerChangeAuditDiagnostic,
  ConfidenceCalibrationDiagnostic,
} from '@/lib/exam-diagnostics';
import {
  getBehavioralCertaintyLabel,
  hasMouseZoneDwellData,
  type AdaptiveSignalProfile,
  type BehavioralCertainty,
} from '@/lib/exam-telemetry';
import {
  CHART_COLORS,
  clampNum,
  computeMovingAverage,
  describeDonutWedgePath,
  formatCompactSec,
  polarToCartesian,
  scorePctFillColor,
  scorePctInkColor,
  truncateLabel,
} from '@/components/charts/chart-primitives';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// 1. Dual-Axis Assessment Type Chart (Avg Active Time Bars + Accuracy Line)
// ---------------------------------------------------------------------------

export function AssessmentTypeDualAxisChart({
  types,
  selectedTypes,
  onSelectType,
  onDrillType,
}: {
  types: readonly AssessmentTypeDiagnostic[];
  selectedTypes: readonly AssessmentType[];
  onSelectType: (type: AssessmentType) => void;
  onDrillType?: (type: AssessmentType) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [hovered, setHovered] = useState<AssessmentType | null>(null);
  const [showAllTypes, setShowAllTypes] = useState(false);

  if (types.length === 0) {
    return (
      <div className="flex min-h-[210px] items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/30 p-4 text-center text-xs text-muted-foreground">
        {isEn
          ? 'No assessment type metadata on these questions yet.'
          : '本卷题目尚未标注考察类型，可先通过右侧按单元与题号节奏定位薄弱项。'}
      </div>
    );
  }

  const displayTypes = showAllTypes ? types : types.slice(0, 8);
  const hasHiddenTypes = types.length > 8;
  const svgW = 540;
  const svgH = 228;
  const padL = 42;
  const padR = 40;
  const padT = 22;
  const padB = 54;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxSec = Math.max(
    60,
    ...displayTypes.map((t) => Math.max(t.avgActiveSec, t.avgBudgetSec) * 1.15),
  );
  const slotW = plotW / Math.max(1, displayTypes.length);
  const barW = Math.min(34, Math.max(14, slotW * 0.48));

  const linePts = displayTypes.map((t, i) => {
    const cx = padL + i * slotW + slotW / 2;
    const y = padT + plotH * (1 - clampNum(t.accuracyPct, 0, 100) / 100);
    return { cx, y, item: t };
  });
  const polylinePoints = linePts.map((p) => `${p.cx.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const activeHover = displayTypes.find((t) => t.type === hovered) ?? null;

  return (
    <div className="flex flex-1 flex-col justify-between gap-2.5">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-primary/35 border border-primary/60" />
            {isEn ? 'Avg focus time (left)' : '平均专注用时（左轴）'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: CHART_COLORS.ok }} />
            {isEn ? 'Score % (right)' : '得分率 %（右轴）'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 border-t border-dashed border-muted-foreground" />
            {isEn ? 'Suggested time' : '建议用时'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {hasHiddenTypes && (
            <button
              type="button"
              onClick={() => setShowAllTypes((v) => !v)}
              className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer"
            >
              {showAllTypes
                ? isEn
                  ? 'Top 8'
                  : '仅看前 8 类'
                : isEn
                  ? `Show all ${types.length}`
                  : `展开全部 ${types.length} 类`}
            </button>
          )}
          <span className="text-[10.5px]">
            {isEn ? 'Click bar to focus & inspect questions' : '点击任意题型柱即可联动下钻'}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label={isEn ? 'Assessment type time and score chart' : '各考察类型用时与得分率双轴图'}
        className="w-full h-auto overflow-visible select-none"
      >
        {/* Horizontal Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = padT + plotH * (1 - f);
          const secTick = Math.round(maxSec * f);
          const pctTick = Math.round(f * 100);
          return (
            <g key={f}>
              <line
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke={CHART_COLORS.border}
                strokeDasharray={f === 0 ? undefined : '2,3'}
                strokeWidth={1}
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill={CHART_COLORS.muted}
                className="font-mono"
              >
                {secTick}s
              </text>
              <text
                x={svgW - padR + 6}
                y={y + 3.5}
                textAnchor="start"
                fontSize={10}
                fill={CHART_COLORS.muted}
                className="font-mono"
              >
                {pctTick}%
              </text>
            </g>
          );
        })}

        {/* Bars & Budget Markers */}
        {displayTypes.map((t, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const barH = (clampNum(t.avgActiveSec, 0, maxSec) / maxSec) * plotH;
          const barY = padT + plotH - barH;
          const budgetY = padT + plotH - (clampNum(t.avgBudgetSec, 0, maxSec) / maxSec) * plotH;
          const isSelected = selectedTypes.includes(t.type);
          const isDimmed = selectedTypes.length > 0 && !isSelected;
          const isOver = t.avgBudgetSec > 0 && t.avgActiveSec > t.avgBudgetSec * 1.25;

          return (
            <g
              key={t.type}
              role="button"
              tabIndex={0}
              aria-label={`${isEn ? t.labelEn : t.labelZh}: ${t.accuracyPct}%, ${t.avgActiveSec}s`}
              onClick={() => onSelectType(t.type)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectType(t.type);
                }
              }}
              onMouseEnter={() => setHovered(t.type)}
              onMouseLeave={() => setHovered(null)}
              className="cursor-pointer focus:outline-none"
              style={{ opacity: isDimmed ? 0.35 : 1, transition: 'opacity 140ms ease' }}
            >
              {/* Full-slot invisible hit target for easy click/touch */}
              <rect
                x={padL + i * slotW + 2}
                y={padT}
                width={Math.max(16, slotW - 4)}
                height={plotH + 34}
                fill="transparent"
              />
              <rect
                x={cx - barW / 2}
                y={barY}
                width={barW}
                height={Math.max(2, barH)}
                rx={4}
                fill={
                  isSelected
                    ? CHART_COLORS.primary
                    : isOver
                      ? CHART_COLORS.warnSoft
                      : CHART_COLORS.primarySoft
                }
                stroke={
                  isSelected
                    ? CHART_COLORS.primary
                    : isOver
                      ? CHART_COLORS.warn
                      : CHART_COLORS.primary
                }
                strokeWidth={isSelected ? 1.8 : 1.1}
              />
              {/* Suggested budget tick */}
              {t.avgBudgetSec > 0 && (
                <line
                  x1={cx - barW / 2 - 4}
                  x2={cx + barW / 2 + 4}
                  y1={budgetY}
                  y2={budgetY}
                  stroke={CHART_COLORS.muted}
                  strokeWidth={1.3}
                  strokeDasharray="3,2"
                />
              )}
              <text
                x={cx}
                y={padT + plotH + 15}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={isSelected ? 600 : 500}
                fill={isSelected ? CHART_COLORS.primary : CHART_COLORS.fg}
              >
                {truncateLabel(isEn ? t.shortEn : t.shortZh, isEn ? 9 : 5)}
              </text>
              <text
                x={cx}
                y={padT + plotH + 29}
                textAnchor="middle"
                fontSize={9.5}
                fill={CHART_COLORS.muted}
                className="font-mono"
              >
                {t.questionCount}
                {isEn ? 'q' : '题'}
              </text>
            </g>
          );
        })}

        {/* Accuracy Polyline & Points */}
        {linePts.length > 1 && (
          <polyline
            fill="none"
            stroke={CHART_COLORS.ok}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
            className="pointer-events-none"
          />
        )}
        {linePts.map(({ cx, y, item }) => (
          <g key={`pt-${item.type}`} className="pointer-events-none">
            <circle
              cx={cx}
              cy={y}
              r={selectedTypes.includes(item.type) ? 5 : 3.8}
              fill={CHART_COLORS.surface}
              stroke={scorePctFillColor(item.accuracyPct)}
              strokeWidth={2}
            />
            <text
              x={cx}
              y={Math.max(12, y - 8)}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={600}
              fill={scorePctInkColor(item.accuracyPct)}
              className="font-mono"
            >
              {item.accuracyPct}%
            </text>
          </g>
        ))}
      </svg>
      </div>

      {/* Detail Strip (Aligned height with sibling chart readout strip) */}
      <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11.5px]">
        {activeHover ? (
          <>
            <span className="font-medium text-foreground">
              {isEn ? activeHover.labelEn : activeHover.labelZh}
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {isEn
                ? `${activeHover.accuracyPct}% (${activeHover.earnedMarks}/${activeHover.totalMarks} pts) · Avg ${activeHover.avgActiveSec}s vs ${activeHover.avgBudgetSec}s`
                : `得分率 ${activeHover.accuracyPct}%（${activeHover.earnedMarks}/${activeHover.totalMarks} 分）· 均耗 ${activeHover.avgActiveSec}s（建议 ${activeHover.avgBudgetSec}s）`}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            {isEn
              ? 'Click any bar to filter and expand per-question timing inline below.'
              : '悬停查看用时与得分差距；点击柱条即在下方同屏展开逐题下钻。'}
          </span>
        )}
        {selectedTypes.length === 1 && onDrillType && (
          <button
            type="button"
            onClick={() => onDrillType(selectedTypes[0])}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
          >
            {isEn ? 'Open per-question timing' : '细看该题型逐题用时'}
            <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Difficulty Ladder + Low-Sparsity Cross-Matrices (Unit x Type / Tier3 x Type)
// ---------------------------------------------------------------------------

export function DifficultyLadderAndMatrixChart({
  bands,
  cliff,
  selectedBands,
  onSelectBand,
  unitByType,
  difficultyTierByType,
  selectedModules,
  selectedTypes,
  selectedTiers,
  onSelectMatrixCell,
}: {
  bands: readonly DifficultyBandDiagnostic[];
  cliff: { detected: boolean; summaryZh: string; summaryEn: string } | null;
  selectedBands: readonly DifficultyBand[];
  onSelectBand: (band: DifficultyBand) => void;
  unitByType: CrossMatrixResult;
  difficultyTierByType: CrossMatrixResult;
  selectedModules: readonly string[];
  selectedTypes: readonly AssessmentType[];
  selectedTiers: readonly DifficultyTier3[];
  onSelectMatrixCell: (params: {
    moduleId?: string;
    tier?: DifficultyTier3;
    type: AssessmentType;
  }) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [subMode, setSubMode] = useState<'ladder' | 'unit_matrix' | 'tier_matrix'>('ladder');

  const canUnitMatrix = unitByType.rows.length > 0 && unitByType.cols.length > 0;
  const canTierMatrix = difficultyTierByType.rows.length > 0 && difficultyTierByType.cols.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<'ladder' | 'tier_matrix' | 'unit_matrix'>
          size="xs"
          ariaLabel={isEn ? 'Difficulty view mode' : '难度分布视图切换'}
          value={subMode}
          onChange={setSubMode}
          items={[
            { id: 'ladder', label: isEn ? 'Difficulty Ladder' : '难度阶梯' },
            ...(canTierMatrix
              ? [{ id: 'tier_matrix' as const, label: isEn ? 'Difficulty × Type' : '难度 × 考法' }]
              : []),
            ...(canUnitMatrix
              ? [{ id: 'unit_matrix' as const, label: isEn ? 'Unit × Type' : '单元 × 考法' }]
              : []),
          ]}
        />
        {subMode !== 'ladder' && !difficultyTierByType.enabled && (
          <span className="text-[10.5px] text-muted-foreground">
            {isEn ? 'Small paper (<15q): sparse cells shown as —' : '题量较少（<15题），空档以 — 标示'}
          </span>
        )}
      </div>

      {subMode === 'ladder' ? (
        <div className="space-y-2.5">
          {bands.map((b) => {
            const isSel = selectedBands.includes(b.band);
            const isDim = selectedBands.length > 0 && !isSel;
            return (
              <button
                key={b.band}
                type="button"
                onClick={() => onSelectBand(b.band)}
                className={cn(
                  'w-full rounded-lg border px-3 py-2 text-left transition-all cursor-pointer',
                  isSel
                    ? 'border-primary bg-primary-soft/35'
                    : 'border-border/80 bg-surface-subtle/25 hover:border-primary/40',
                  isDim && 'opacity-45',
                )}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                      {b.rangeLabel}
                    </span>
                    <span className="font-medium text-foreground">
                      {isEn ? b.labelEn : b.labelZh}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      ({b.questionCount} {isEn ? 'q' : '题'})
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums">
                    <span className="text-[11px] text-muted-foreground">
                      {isEn ? `avg ${b.avgTimeSec}s` : `均 ${b.avgTimeSec}s`}
                    </span>
                    <span
                      className="font-semibold"
                      style={{ color: scorePctInkColor(b.accuracyPct) }}
                    >
                      {b.accuracyPct}%
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${clampNum(b.accuracyPct, 0, 100)}%`,
                      backgroundColor: scorePctFillColor(b.accuracyPct),
                    }}
                  />
                </div>
              </button>
            );
          })}

          {cliff && cliff.detected && (
            <div className="flex items-start gap-2 rounded-lg border border-sem-warn/35 bg-sem-warn-soft/50 px-3 py-2 text-[11.5px] text-foreground">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
              <span>{isEn ? cliff.summaryEn : cliff.summaryZh}</span>
            </div>
          )}
        </div>
      ) : (
        <CrossMatrixTable
          matrix={subMode === 'unit_matrix' ? unitByType : difficultyTierByType}
          kind={subMode === 'unit_matrix' ? 'unit' : 'tier'}
          selectedRowIds={subMode === 'unit_matrix' ? selectedModules : selectedTiers}
          selectedCols={selectedTypes}
          onSelectCell={(rowId, colId) => {
            if (subMode === 'unit_matrix') {
              onSelectMatrixCell({ moduleId: rowId, type: colId });
            } else {
              onSelectMatrixCell({ tier: rowId as DifficultyTier3, type: colId });
            }
          }}
        />
      )}
    </div>
  );
}

function CrossMatrixTable({
  matrix,
  kind,
  selectedRowIds,
  selectedCols,
  onSelectCell,
}: {
  matrix: CrossMatrixResult;
  kind: 'unit' | 'tier';
  selectedRowIds: readonly string[];
  selectedCols: readonly AssessmentType[];
  onSelectCell: (rowId: string, colId: AssessmentType) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [showAllCols, setShowAllCols] = useState(false);
  const visibleCols = showAllCols ? matrix.cols : matrix.cols.slice(0, 6);

  return (
    <div className="space-y-1.5">
      {matrix.cols.length > 6 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowAllCols((v) => !v)}
            className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer"
          >
            {showAllCols
              ? isEn
                ? 'Compact (6 columns)'
                : '收起至前 6 列'
              : isEn
                ? `Show all ${matrix.cols.length} columns`
                : `展开全部 ${matrix.cols.length} 个考察类型列`}
          </button>
        </div>
      )}
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-xs tabular-nums">
        <thead className="bg-surface-subtle/60 border-b border-border text-[10.5px] text-muted-foreground">
          <tr>
            <th className="px-2.5 py-2 text-left font-medium">
              {kind === 'unit'
                ? isEn
                  ? 'Unit'
                  : '单元'
                : isEn
                  ? 'Difficulty'
                  : '难度档'}
            </th>
            {visibleCols.map((col) => (
              <th key={col.id} className="px-2 py-2 text-center font-medium whitespace-nowrap">
                {truncateLabel(isEn ? col.labelEn : col.labelZh, isEn ? 8 : 5)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {matrix.rows.map((row) => (
            <tr key={row.id}>
              <td className="px-2.5 py-2 font-medium text-foreground whitespace-nowrap max-w-[140px] truncate">
                {truncateLabel(isEn ? row.labelEn : row.labelZh, 18)}
              </td>
              {visibleCols.map((col) => {
                const cell = matrix.cells[row.id]?.[col.id] ?? null;
                if (!cell) {
                  return (
                    <td
                      key={col.id}
                      className="px-2 py-2 text-center font-mono text-muted-foreground/50"
                      title={isEn ? 'No questions in this cell' : '该组合暂无题目'}
                    >
                      —
                    </td>
                  );
                }
                const active =
                  selectedRowIds.includes(row.id) && selectedCols.includes(col.id);
                return (
                  <td key={col.id} className="p-1 text-center">
                    <button
                      type="button"
                      onClick={() => onSelectCell(row.id, col.id)}
                      className={cn(
                        'w-full rounded px-1.5 py-1.5 font-mono text-[11px] font-semibold transition-all cursor-pointer border',
                        active
                          ? 'ring-2 ring-primary border-primary'
                          : 'border-transparent hover:border-primary/45',
                      )}
                      style={{
                        backgroundColor:
                          cell.scorePct >= 80
                            ? CHART_COLORS.okSoft
                            : cell.scorePct >= 60
                              ? CHART_COLORS.warnSoft
                              : CHART_COLORS.coreSoft,
                        color: scorePctInkColor(cell.scorePct),
                      }}
                      title={`${isEn ? row.labelEn : row.labelZh} × ${isEn ? col.labelEn : col.labelZh}: ${cell.scorePct}% (${cell.questionCount}${isEn ? 'q' : '题'}, ${cell.avgActiveSec}s)`}
                    >
                      <div>{cell.scorePct}%</div>
                      <div className="text-[9.5px] font-normal opacity-80">
                        {cell.questionCount}
                        {isEn ? 'q' : '题'}
                      </div>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Gap-First Donut Nightingale Rose (Module <-> Concept Drill-Down)
// ---------------------------------------------------------------------------

interface RoseSlice {
  id: string;
  /** Compact label reserved strictly for SVG outer ticks (never leaks into detail bar). */
  shortLabel: string;
  /** Complete untruncated title shown in the unified bottom detail strip. */
  fullLabel: string;
  gapScore: number;
  scorePct: number;
  questionCount: number;
  wrongCount: number;
  avgActiveSec: number;
  masteryScore: number;
  isAggregateOthers?: boolean;
  drillConceptIds?: string[];
}

export function GapFirstNightingaleRoseChart({
  modules,
  concepts,
  selectedModuleIds,
  selectedConceptIds,
  onSelectModule,
  onSelectConcept,
}: {
  modules: readonly ModuleDiagnosticRow[];
  concepts: readonly ConceptRemediationRow[];
  selectedModuleIds: readonly string[];
  selectedConceptIds: readonly string[];
  onSelectModule: (moduleId: string) => void;
  onSelectConcept: (conceptId: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [granularity, setGranularity] = useState<'module' | 'concept'>('module');
  const [activeSliceId, setActiveSliceId] = useState<string | null>(null);

  const slices: RoseSlice[] = useMemo(() => {
    if (granularity === 'module' && modules.length > 0) {
      const sorted = [...modules].sort((a, b) => b.gapScore - a.gapScore);
      const top = sorted.slice(0, 11);
      const rest = sorted.slice(11);
      const mapped: RoseSlice[] = top.map((m) => {
        const full =
          m.week != null
            ? isEn
              ? `W${m.week} · ${m.titleEn}`
              : `第${m.week}周 · ${m.titleZh}`
            : isEn
              ? m.titleEn
              : m.titleZh;
        return {
          id: m.moduleId,
          shortLabel:
            m.week != null
              ? isEn
                ? `W${m.week}`
                : `第${m.week}周`
              : truncateLabel(isEn ? m.titleEn : m.titleZh, 7),
          fullLabel: full,
          gapScore: m.gapScore,
          scorePct: m.scorePct,
          questionCount: m.questionCount,
          wrongCount: m.wrongCount,
          avgActiveSec: m.avgActiveSec,
          masteryScore: m.masteryScore,
          drillConceptIds: m.conceptIds,
        };
      });
      if (rest.length > 0) {
        const sumEarned = rest.reduce((s, r) => s + r.earnedMarks, 0);
        const sumTotal = rest.reduce((s, r) => s + r.totalMarks, 0);
        const avgPct = sumTotal > 0 ? Math.round((sumEarned / sumTotal) * 100) : 100;
        const othersLabel = isEn ? `Others (${rest.length})` : `其余 ${rest.length} 个单元`;
        mapped.push({
          id: '__others__',
          shortLabel: isEn ? `Others (${rest.length})` : `其余 ${rest.length} 单元`,
          fullLabel: othersLabel,
          gapScore: Math.max(0, 100 - avgPct),
          scorePct: avgPct,
          questionCount: rest.reduce((s, r) => s + r.questionCount, 0),
          wrongCount: rest.reduce((s, r) => s + r.wrongCount, 0),
          avgActiveSec: Math.round(
            rest.reduce((s, r) => s + r.avgActiveSec, 0) / Math.max(1, rest.length),
          ),
          masteryScore: Math.round(
            rest.reduce((s, r) => s + r.masteryScore, 0) / Math.max(1, rest.length),
          ),
          isAggregateOthers: true,
        });
      }
      return mapped;
    }

    const sortedC = [...concepts].sort(
      (a, b) => b.gapScore - a.gapScore || b.remediationPriority - a.remediationPriority,
    );
    const topC = sortedC.slice(0, 11);
    const restC = sortedC.slice(11);
    const mappedC: RoseSlice[] = topC.map((c) => {
      const full = isEn ? c.titleEn : c.titleZh;
      return {
        id: c.conceptId,
        shortLabel: truncateLabel(full, isEn ? 10 : 7),
        fullLabel: full,
        gapScore: c.gapScore,
        scorePct: c.scorePct,
        questionCount: c.questionIds.length,
        wrongCount: c.missedQuestionIds.length,
        avgActiveSec: c.avgActiveSec,
        masteryScore: c.masteryScore,
      };
    });
    if (restC.length > 0) {
      const sumE = restC.reduce((s, r) => s + r.earnedMarks, 0);
      const sumT = restC.reduce((s, r) => s + r.totalMarks, 0);
      const avgPct = sumT > 0 ? Math.round((sumE / sumT) * 100) : 100;
      mappedC.push({
        id: '__others__',
        shortLabel: isEn ? `Others (${restC.length})` : `其余 ${restC.length} 点`,
        fullLabel: isEn ? `Other ${restC.length} concepts` : `其余 ${restC.length} 个知识点`,
        gapScore: Math.max(0, 100 - avgPct),
        scorePct: avgPct,
        questionCount: restC.reduce((s, r) => s + r.questionIds.length, 0),
        wrongCount: restC.reduce((s, r) => s + r.missedQuestionIds.length, 0),
        avgActiveSec: Math.round(
          restC.reduce((s, r) => s + r.avgActiveSec, 0) / Math.max(1, restC.length),
        ),
        masteryScore: Math.round(
          restC.reduce((s, r) => s + r.masteryScore, 0) / Math.max(1, restC.length),
        ),
        isAggregateOthers: true,
      });
    }
    return mappedC;
  }, [granularity, modules, concepts, isEn]);

  const effectiveGranularity =
    granularity === 'module' && modules.length === 0 ? 'concept' : granularity;
  const activeSlice =
    slices.find((s) => s.id === activeSliceId) ??
    slices.find((s) =>
      effectiveGranularity === 'module'
        ? selectedModuleIds.includes(s.id)
        : selectedConceptIds.includes(s.id),
    ) ??
    slices[0] ??
    null;

  if (slices.length === 0) {
    return (
      <div className="flex min-h-[210px] items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/30 p-4 text-xs text-muted-foreground">
        {isEn ? 'No unit or concept links found on this exam.' : '当前试卷暂无关联知识点数据。'}
      </div>
    );
  }

  // Generous horizontal viewBox (380x252) guarantees outer radial labels NEVER collide or clip
  const svgW = 380;
  const svgH = 252;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const maxR = 88;
  // Strictly enforce innerRadius >= 28% of maxR to avoid central congestion & small hit targets
  const innerR = 30;
  const stepDeg = 360 / slices.length;
  const gapDeg = slices.length > 1 ? 2.4 : 0;

  return (
    <div className="flex flex-1 flex-col justify-between gap-2.5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<'module' | 'concept'>
            size="xs"
            ariaLabel={isEn ? 'Weakness chart granularity' : '薄弱花瓣图聚合粒度'}
            value={effectiveGranularity}
            onChange={(next) => {
              setGranularity(next);
              setActiveSliceId(null);
            }}
            items={
              [
                ...(modules.length > 0
                  ? [{ id: 'module' as const, label: isEn ? 'By Unit' : '按单元汇总' }]
                  : []),
                { id: 'concept' as const, label: isEn ? 'By Concept' : '按知识点细看' },
              ] as SegmentedControlItem<'module' | 'concept'>[]
            }
          />
          <span className="text-[10.5px] text-muted-foreground">
            {isEn ? 'Larger petal = bigger score gap' : '花瓣越长 = 失分缺口越大'}
          </span>
        </div>

        {/* Centered Full-Breathing Rose SVG (Zero side-card overlap & zero duplicate readout!) */}
        <div className="flex items-center justify-center py-0.5">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            role="img"
            aria-label={isEn ? 'Gap-first donut rose chart' : '缺口优先薄弱分布花瓣图'}
            className="mx-auto w-full max-w-[380px] h-[238px] overflow-visible select-none"
          >
            {/* Reference concentric rings */}
            {[0.33, 0.66, 1].map((f) => (
              <circle
                key={f}
                cx={cx}
                cy={cy}
                r={innerR + (maxR - innerR) * f}
                fill="none"
                stroke={CHART_COLORS.border}
                strokeDasharray="2,3"
                strokeWidth={0.9}
              />
            ))}

            {slices.map((sl, i) => {
              const start = i * stepDeg + gapDeg / 2;
              const end = (i + 1) * stepDeg - gapDeg / 2;
              const mid = (start + end) / 2;
              const normGap = clampNum(sl.gapScore, 8, 100) / 100;
              const outerR = innerR + 13 + (maxR - innerR - 13) * normGap;
              const hitPath = describeDonutWedgePath(cx, cy, innerR - 4, maxR + 20, start, end);
              const petalPath = describeDonutWedgePath(cx, cy, innerR, outerR, start, end);
              const labelPos = polarToCartesian(cx, cy, maxR + 15, mid);

              const isSelected =
                effectiveGranularity === 'module'
                  ? selectedModuleIds.includes(sl.id)
                  : selectedConceptIds.includes(sl.id);
              const isActive = activeSlice?.id === sl.id;
              const fill = scorePctFillColor(sl.scorePct);

              return (
                <g
                  key={sl.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${sl.fullLabel}: ${sl.scorePct}%`}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setActiveSliceId(sl.id);
                  }}
                  onClick={(e) => {
                    const isTouch =
                      'pointerType' in e.nativeEvent &&
                      (e.nativeEvent as PointerEvent).pointerType === 'touch';
                    if (isTouch && activeSliceId !== sl.id) {
                      setActiveSliceId(sl.id);
                      return;
                    }
                    setActiveSliceId(sl.id);
                    if (sl.isAggregateOthers) return;
                    if (effectiveGranularity === 'module') onSelectModule(sl.id);
                    else onSelectConcept(sl.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveSliceId(sl.id);
                      if (!sl.isAggregateOthers) {
                        if (effectiveGranularity === 'module') onSelectModule(sl.id);
                        else onSelectConcept(sl.id);
                      }
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <path d={hitPath} fill="transparent" />
                  <path
                    d={petalPath}
                    fill={fill}
                    fillOpacity={isSelected || isActive ? 0.88 : 0.54}
                    stroke={isSelected ? CHART_COLORS.fg : fill}
                    strokeWidth={isSelected ? 1.8 : 1.15}
                    style={{ transition: 'fill-opacity 140ms ease' }}
                  />
                  {slices.length <= 10 && (
                    <text
                      x={labelPos.x}
                      y={labelPos.y + 3}
                      textAnchor={
                        labelPos.x < cx - 10 ? 'end' : labelPos.x > cx + 10 ? 'start' : 'middle'
                      }
                      fontSize={10}
                      fontWeight={isSelected || isActive ? 600 : 500}
                      fill={isSelected ? CHART_COLORS.primary : CHART_COLORS.muted}
                    >
                      {sl.shortLabel}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Hollow Center Readout */}
            <circle cx={cx} cy={cy} r={innerR - 1} fill={CHART_COLORS.surface} />
            <text
              x={cx}
              y={cy - 2}
              textAnchor="middle"
              fontSize={13}
              fontWeight={700}
              fill={activeSlice ? scorePctInkColor(activeSlice.scorePct) : CHART_COLORS.fg}
              className="font-mono"
            >
              {activeSlice ? `${activeSlice.scorePct}%` : '—'}
            </text>
            <text
              x={cx}
              y={cy + 11}
              textAnchor="middle"
              fontSize={8.5}
              fill={CHART_COLORS.muted}
            >
              {isEn ? 'Score' : '得分率'}
            </text>
          </svg>
        </div>
      </div>

      {/* Single Unified Full-Width Detail Strip (Zero duplication; untruncated fullLabel + 4D metrics + direct focus action) */}
      <div
        data-testid="rose-detail-strip"
        className="rounded-lg border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11.5px] space-y-1.5"
      >
        {activeSlice ? (
          <>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span
                title={activeSlice.fullLabel}
                data-testid="rose-detail-full-title"
                className="min-w-0 flex-1 truncate font-semibold text-foreground"
              >
                {activeSlice.fullLabel}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <Badge
                  size="compact"
                  variant={
                    activeSlice.scorePct >= 80
                      ? 'ok'
                      : activeSlice.scorePct >= 60
                        ? 'warn'
                        : 'core'
                  }
                  className="tabular-nums"
                >
                  {activeSlice.scorePct}%
                </Badge>
                {!activeSlice.isAggregateOthers && (
                  <button
                    type="button"
                    data-testid="rose-detail-focus-btn"
                    onClick={() => {
                      if (effectiveGranularity === 'module') onSelectModule(activeSlice.id);
                      else onSelectConcept(activeSlice.id);
                    }}
                    className="inline-flex h-6 items-center gap-1 rounded-md border border-primary/35 bg-primary-soft/65 px-2 text-[10.5px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isEn ? 'Focus' : '联动聚焦'}
                  </button>
                )}
                {!activeSlice.isAggregateOthers && effectiveGranularity === 'module' && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectModule(activeSlice.id);
                      setGranularity('concept');
                    }}
                    className="inline-flex h-6 items-center rounded-md border border-border bg-surface px-2 text-[10.5px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isEn ? 'Concepts' : '细看知识点'}
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              <span>
                {isEn ? 'Gap ' : '失分缺口 '}
                <strong className="text-sem-core">{activeSlice.gapScore}%</strong>
              </span>
              <span>
                {isEn ? 'Miss ' : '失分/总题 '}
                <strong className="text-foreground">
                  {activeSlice.wrongCount}/{activeSlice.questionCount}
                </strong>
              </span>
              <span>
                {isEn ? 'Avg ' : '均耗专注 '}
                <strong className="text-foreground">{activeSlice.avgActiveSec}s</strong>
              </span>
              <span>
                {isEn ? 'Self ' : '笔记自评 '}
                <strong className="text-foreground">
                  {activeSlice.masteryScore > 0 ? `${activeSlice.masteryScore}%` : '—'}
                </strong>
              </span>
            </div>
          </>
        ) : (
          <span className="text-muted-foreground">
            {isEn
              ? 'Click any petal to filter or inspect concepts inline below.'
              : '点击任意花瓣即可联动筛选，支持多选并在下方同屏对比。'}
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Thought-I-Knew vs Exam Score Dumbbell (Auto-Degrades on Zero Self-Rating)
// ---------------------------------------------------------------------------

export function getVisibleModuleRows<T>(
  modules: readonly T[],
  showAll: boolean,
  limit = 8,
  isPinned?: (item: T) => boolean,
): { rows: readonly T[]; hasHidden: boolean; hiddenCount: number } {
  const hasHidden = modules.length > limit;
  if (showAll || !hasHidden) {
    return { rows: modules, hasHidden, hiddenCount: 0 };
  }
  const head = modules.slice(0, limit);
  const pinnedTail = isPinned ? modules.slice(limit).filter(isPinned) : [];
  const rows = pinnedTail.length > 0 ? [...head, ...pinnedTail] : head;
  return {
    rows,
    hasHidden,
    hiddenCount: Math.max(0, modules.length - rows.length),
  };
}

export function SelfVsExamDumbbellChart({
  modules,
  adaptiveProfile,
  selectedModuleIds,
  onSelectModule,
  defaultShowAll = false,
}: {
  modules: readonly ModuleDiagnosticRow[];
  adaptiveProfile: AdaptiveSignalProfile;
  selectedModuleIds: readonly string[];
  onSelectModule: (moduleId: string) => void;
  defaultShowAll?: boolean;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [showAll, setShowAll] = useState(defaultShowAll);
  const hasMasteryRatings = adaptiveProfile.masteryRatingTier !== 'degraded';

  if (modules.length === 0) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/30 p-4 text-xs text-muted-foreground">
        {isEn ? 'No module comparison data yet.' : '当前暂无按单元对比数据。'}
      </div>
    );
  }

  const { rows, hasHidden } = getVisibleModuleRows(modules, showAll, 8, (m) =>
    selectedModuleIds.includes(m.moduleId),
  );
  const maxAvgSec = Math.max(60, ...modules.map((r) => r.avgActiveSec));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        {hasMasteryRatings ? (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-primary bg-surface" />
              {isEn ? 'Self-rated mastery' : '笔记自评掌握'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: CHART_COLORS.ok }}
              />
              {isEn ? 'Actual exam score' : '本场实考得分'}
            </span>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Info className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
            {isEn
              ? 'No note mastery ratings yet — automatically showing Score % vs Avg Focus Time.'
              : '尚未在笔记中自评掌握度，已自动切换为「各单元实考得分率 vs 平均用时」。'}
          </span>
        )}
        {hasHidden && (
          <button
            type="button"
            data-testid="self-vs-exam-toggle-all"
            aria-expanded={showAll}
            onClick={() => setShowAll((v) => !v)}
            className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer shrink-0"
          >
            {showAll
              ? isEn
                ? 'Collapse'
                : '收起'
              : isEn
                ? `Show all (${modules.length})`
                : `展开全部 (${modules.length})`}
          </button>
        )}
      </div>

      <div className="space-y-2">
        {rows.map((m) => {
          const isSel = selectedModuleIds.includes(m.moduleId);
          const isDim = selectedModuleIds.length > 0 && !isSel;
          const label =
            m.week != null
              ? isEn
                ? `W${m.week} · ${m.titleEn}`
                : `第${m.week}周 · ${m.titleZh}`
              : isEn
                ? m.titleEn
                : m.titleZh;
          const selfPct = m.masteryRatedCount > 0 ? m.masteryScore : null;
          const gap = selfPct !== null ? selfPct - m.scorePct : 0; // positive = overestimated blindspot

          return (
            <button
              key={m.moduleId}
              type="button"
              data-testid={`self-vs-exam-row-${m.moduleId}`}
              onClick={() => onSelectModule(m.moduleId)}
              className={cn(
                'w-full rounded-lg border px-3 py-2 text-left transition-all cursor-pointer',
                isSel
                  ? 'border-primary bg-primary-soft/30'
                  : 'border-border/80 bg-surface-subtle/20 hover:border-primary/40',
                isDim && 'opacity-45',
              )}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-foreground">{label}</span>
                {hasMasteryRatings && selfPct !== null ? (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums">
                    <span className="text-muted-foreground">
                      {isEn ? `Self ${selfPct}%` : `自评 ${selfPct}%`}
                    </span>
                    <span className="mx-1 text-muted-foreground">→</span>
                    <span
                      className="font-semibold"
                      style={{ color: scorePctInkColor(m.scorePct) }}
                    >
                      {isEn ? `Exam ${m.scorePct}%` : `实考 ${m.scorePct}%`}
                    </span>
                    {gap >= 20 && (
                      <span className="ml-1.5 rounded bg-sem-core-soft px-1 py-0.5 text-[10px] font-semibold text-sem-core">
                        {isEn ? 'Overestimated' : '高估盲区'}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums">
                    <span
                      className="font-semibold"
                      style={{ color: scorePctInkColor(m.scorePct) }}
                    >
                      {m.scorePct}%
                    </span>
                    <span className="ml-2 text-muted-foreground">{m.avgActiveSec}s</span>
                  </span>
                )}
              </div>

              {hasMasteryRatings && selfPct !== null ? (
                <div className="relative mt-2 h-4 w-full">
                  <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-subtle" />
                  <div
                    className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
                    style={{
                      left: `${Math.min(selfPct, m.scorePct)}%`,
                      width: `${Math.max(1, Math.abs(selfPct - m.scorePct))}%`,
                      backgroundColor: gap >= 15 ? CHART_COLORS.core : CHART_COLORS.ok,
                      opacity: 0.45,
                    }}
                  />
                  {/* Self rating ring */}
                  <span
                    className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-surface"
                    style={{ left: `${clampNum(selfPct, 2, 98)}%` }}
                  />
                  {/* Exam score solid dot */}
                  <span
                    className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{
                      left: `${clampNum(m.scorePct, 2, 98)}%`,
                      backgroundColor: scorePctFillColor(m.scorePct),
                    }}
                  />
                </div>
              ) : (
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${clampNum(m.scorePct, 0, 100)}%`,
                        backgroundColor: scorePctFillColor(m.scorePct),
                      }}
                    />
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full bg-primary/60"
                      style={{
                        width: `${clampNum((m.avgActiveSec / maxAvgSec) * 100, 4, 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Full-Exam Pacing Pulse (Quick Range Pills + Desktop Brush Selection)
// ---------------------------------------------------------------------------

export function PacingPulseChart({
  pacing,
  totalQuestionCount,
  activeRange,
  onlyOverBudget,
  onSelectRange,
  onToggleOverBudget,
  onClickQuestion,
}: {
  pacing: PacingAndStaminaDiagnostic;
  totalQuestionCount: number;
  activeRange?: [number, number];
  onlyOverBudget?: boolean;
  onSelectRange: (range: [number, number] | undefined) => void;
  onToggleOverBudget: () => void;
  onClickQuestion?: (questionId: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [brushDrag, setBrushDrag] = useState<{
    start: number;
    current: number;
    startX: number;
    movedPx: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const pts = pacing.points;
  if (pts.length === 0) {
    return (
      <div className="flex min-h-[190px] items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/30 p-4 text-xs text-muted-foreground">
        {isEn ? 'No question pacing records yet.' : '当前暂无逐题节奏数据。'}
      </div>
    );
  }

  const svgW = 580;
  const svgH = 196;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxSec = Math.max(
    60,
    ...pts.map((p) => Math.max(p.actualSec, p.estimatedSec) * 1.15),
  );
  const slotW = plotW / Math.max(1, pts.length);
  const barW = Math.max(4, Math.min(22, slotW * 0.68));
  const ma = computeMovingAverage(
    pts.map((p) => p.actualSec),
    3,
  );
  const maPoints = ma
    .map((v, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const y = padT + plotH * (1 - clampNum(v, 0, maxSec) / maxSec);
      return `${cx.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const avgBudgetY =
    padT + plotH * (1 - clampNum(pacing.avgEstimatedSec, 0, maxSec) / maxSec);

  const third = Math.max(1, Math.ceil(totalQuestionCount / 3));
  const quickRanges: Array<{ id: string; label: string; range?: [number, number] }> = [
    { id: 'all', label: isEn ? 'All' : '全卷', range: undefined },
    { id: 'early', label: isEn ? 'First 1/3' : '前 1/3', range: [0, Math.max(0, third - 1)] },
    {
      id: 'mid',
      label: isEn ? 'Mid 1/3' : '中 1/3',
      range: [third, Math.min(totalQuestionCount - 1, third * 2 - 1)],
    },
    {
      id: 'late',
      label: isEn ? 'Last 1/3' : '后 1/3',
      range: [Math.min(totalQuestionCount - 1, third * 2), Math.max(0, totalQuestionCount - 1)],
    },
  ];

  const clientXToSlotIdx = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * svgW - padL;
    return clampNum(Math.floor(relX / Math.max(1, slotW)), 0, pts.length - 1);
  };

  const inspectedIdx = hoveredIdx ?? pinnedIdx;
  const hoveredPoint = inspectedIdx !== null ? pts[inspectedIdx] ?? null : null;
  const pinnedPoint = pinnedIdx !== null ? pts[pinnedIdx] ?? null : null;
  const brushRange: [number, number] | null =
    brushDrag && brushDrag.movedPx >= 6
      ? [Math.min(brushDrag.start, brushDrag.current), Math.max(brushDrag.start, brushDrag.current)]
      : null;

  const avgDeltaPct =
    pacing.avgEstimatedSec > 0
      ? Math.round(((pacing.avgActualSec - pacing.avgEstimatedSec) / pacing.avgEstimatedSec) * 100)
      : 0;
  const overBudgetPoints = [...pts]
    .filter((p) => p.isOverBudget)
    .sort((a, b) => b.actualSec - b.estimatedSec - (a.actualSec - a.estimatedSec));
  const peakQuestions = (
    overBudgetPoints.length > 0
      ? overBudgetPoints
      : [...pts].sort((a, b) => b.actualSec - a.actualSec)
  ).slice(0, 2);
  const timeSinkPoints = pts.filter((p) => p.isTimeSink);
  const timeSinkTotalSec = timeSinkPoints.reduce((sum, p) => sum + p.actualSec, 0);
  const staminaDiff = pacing.lateAccuracyPct - pacing.earlyAccuracyPct;
  const staminaState: 'drop' | 'warmup' | 'steady' =
    pacing.endCollapseDetected || staminaDiff <= -15
      ? 'drop'
      : staminaDiff >= 15
        ? 'warmup'
        : 'steady';

  return (
    <div className="space-y-2.5">
      {/* Touch-Friendly Quick Range Pills + Over-Budget Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {quickRanges.map((qr) => {
            const isActive =
              !onlyOverBudget &&
              ((!qr.range && !activeRange) ||
                (Boolean(qr.range && activeRange) &&
                  qr.range![0] === activeRange![0] &&
                  qr.range![1] === activeRange![1]));
            return (
              <button
                key={qr.id}
                type="button"
                onClick={() => onSelectRange(qr.range)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                  isActive
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-surface-subtle/50 text-muted-foreground hover:text-foreground',
                )}
              >
                {qr.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onToggleOverBudget}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
              onlyOverBudget
                ? 'border-sem-warn bg-sem-warn-soft text-sem-warn'
                : 'border-border bg-surface-subtle/50 text-muted-foreground hover:text-foreground',
            )}
          >
            {isEn ? 'Over Budget Only' : '仅看超时题'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: CHART_COLORS.ok }} />
            {isEn ? 'Correct' : '正确'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: CHART_COLORS.warn }} />
            {isEn ? 'Missed' : '失分'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: CHART_COLORS.core }} />
            {isEn ? 'Time sink' : '超时卡壳'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block w-3 border-t border-dashed"
              style={{ borderColor: CHART_COLORS.warn }}
            />
            {isEn ? 'Budget' : '预算线'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block w-3 border-t-2"
              style={{ borderColor: CHART_COLORS.primary }}
            />
            {isEn ? '3Q trend' : '3题均线'}
          </span>
        </div>
      </div>

      {/* Interactive SVG with Desktop Drag-Brush (Decoupled from Drawer Open to prevent accidental pops) */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label={isEn ? 'Per-question pacing pulse chart' : '全卷逐题答题节奏图'}
        className="w-full h-auto overflow-visible select-none cursor-crosshair"
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const idx = clientXToSlotIdx(e.clientX);
          setBrushDrag({ start: idx, current: idx, startX: e.clientX, movedPx: 0 });
        }}
        onPointerMove={(e) => {
          if (!brushDrag) return;
          const idx = clientXToSlotIdx(e.clientX);
          const movedPx = Math.max(brushDrag.movedPx, Math.abs(e.clientX - brushDrag.startX));
          if (idx !== brushDrag.current || movedPx !== brushDrag.movedPx) {
            setBrushDrag({ ...brushDrag, current: idx, movedPx });
          }
        }}
        onPointerUp={(e) => {
          if (!brushDrag) return;
          e.currentTarget.releasePointerCapture?.(e.pointerId);
          const lo = Math.min(brushDrag.start, brushDrag.current);
          const hi = Math.max(brushDrag.start, brushDrag.current);
          const wasDrag = brushDrag.movedPx >= 6;
          setBrushDrag(null);
          if (wasDrag && hi - lo >= 1) {
            onSelectRange([pts[lo].index, pts[hi].index]);
          } else if (!wasDrag && pts[lo]) {
            // Single click pins question safely in readout bar (never abruptly opens drawer!)
            setPinnedIdx((prev) => (prev === lo ? null : lo));
          }
        }}
        onDoubleClick={(e) => {
          const idx = clientXToSlotIdx(e.clientX);
          if (pts[idx] && onClickQuestion) {
            onClickQuestion(pts[idx].questionId);
          }
        }}
        onPointerLeave={() => {
          setHoveredIdx(null);
          if (brushDrag) setBrushDrag(null);
        }}
      >
        {[0, 0.5, 1].map((f) => {
          const y = padT + plotH * (1 - f);
          return (
            <g key={f}>
              <line
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke={CHART_COLORS.border}
                strokeDasharray={f === 0 ? undefined : '2,3'}
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize={9.5}
                fill={CHART_COLORS.muted}
                className="font-mono"
              >
                {Math.round(maxSec * f)}s
              </text>
            </g>
          );
        })}

        {/* Average Suggested Time Reference Line */}
        <line
          x1={padL}
          x2={svgW - padR}
          y1={avgBudgetY}
          y2={avgBudgetY}
          stroke={CHART_COLORS.warn}
          strokeWidth={1.2}
          strokeDasharray="4,3"
        />

        {/* Persistent Active Range Highlight (keeps full exam context interactive) */}
        {activeRange && !brushRange && (() => {
          const loSlot = pts.findIndex((p) => p.index >= activeRange[0]);
          let hiSlot = -1;
          for (let k = pts.length - 1; k >= 0; k--) {
            if (pts[k].index <= activeRange[1]) {
              hiSlot = k;
              break;
            }
          }
          if (loSlot < 0 || hiSlot < loSlot) return null;
          return (
            <rect
              x={padL + loSlot * slotW}
              y={padT}
              width={(hiSlot - loSlot + 1) * slotW}
              height={plotH}
              fill={CHART_COLORS.primarySoft}
              stroke={CHART_COLORS.primary}
              strokeOpacity={0.45}
              strokeWidth={1}
              className="pointer-events-none"
            />
          );
        })()}

        {/* Active Brush Highlight */}
        {brushRange && (
          <rect
            x={padL + brushRange[0] * slotW}
            y={padT}
            width={(brushRange[1] - brushRange[0] + 1) * slotW}
            height={plotH}
            fill={CHART_COLORS.primarySoft}
            stroke={CHART_COLORS.primary}
            strokeWidth={1}
          />
        )}

        {/* Per-Question Focus Time Bars */}
        {pts.map((p, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const barH = (clampNum(p.actualSec, 0, maxSec) / maxSec) * plotH;
          const y = padT + plotH - barH;
          const fill = p.isTimeSink
            ? CHART_COLORS.core
            : p.isCorrect
              ? CHART_COLORS.ok
              : CHART_COLORS.warn;
          const inActiveSlice =
            (!activeRange || (p.index >= activeRange[0] && p.index <= activeRange[1])) &&
            (!onlyOverBudget || p.isOverBudget);
          const showLabel = pts.length <= 20 || i % Math.ceil(pts.length / 12) === 0 || i === pts.length - 1;

          return (
            <g
              key={p.questionId}
              onMouseEnter={() => setHoveredIdx(i)}
            >
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={Math.max(2, barH)}
                rx={2.5}
                fill={fill}
                fillOpacity={!inActiveSlice ? 0.2 : hoveredIdx === i || pinnedIdx === i ? 0.95 : 0.72}
                stroke={pinnedIdx === i ? CHART_COLORS.fg : 'none'}
                strokeWidth={pinnedIdx === i ? 1.4 : 0}
              />
              {p.isTimeSink && (
                <circle cx={cx} cy={Math.max(padT + 3, y - 5)} r={2.5} fill={CHART_COLORS.core} />
              )}
              {showLabel && (
                <text
                  x={cx}
                  y={padT + plotH + 14}
                  textAnchor="middle"
                  fontSize={9}
                  fill={CHART_COLORS.muted}
                  className="font-mono"
                >
                  Q{p.index + 1}
                </text>
              )}
            </g>
          );
        })}

        {/* 3-Question Moving Average Trendline */}
        {pts.length >= 3 && (
          <polyline
            fill="none"
            stroke={CHART_COLORS.primary}
            strokeWidth={1.8}
            strokeLinejoin="round"
            points={maPoints}
            className="pointer-events-none"
          />
        )}
      </svg>

      {/* Hover / Pinned Readout Bar (Explicit Safe Question Drawer Trigger — Zero Accidental Opens) */}
      <div
        data-testid="pacing-readout-bar"
        className="flex min-h-[34px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface-subtle/35 px-3 py-1.5 text-[11px] tabular-nums"
      >
        {hoveredPoint ? (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-medium text-foreground">
                Q{hoveredPoint.index + 1} ·{' '}
                {hoveredPoint.isCorrect
                  ? isEn
                    ? 'Correct'
                    : '正确'
                  : hoveredPoint.answered
                    ? isEn
                      ? 'Missed'
                      : '失分'
                    : isEn
                      ? 'Unanswered'
                      : '未作答'}
              </span>
              <span className="font-mono text-muted-foreground">
                {isEn
                  ? `Focus ${hoveredPoint.actualSec}s / Budget ${hoveredPoint.estimatedSec}s${hoveredPoint.idleSec > 0 ? ` (+${hoveredPoint.idleSec}s away)` : ''}`
                  : `专注 ${hoveredPoint.actualSec}s / 建议 ${hoveredPoint.estimatedSec}s${hoveredPoint.idleSec > 0 ? `（离屏 ${hoveredPoint.idleSec}s）` : ''}`}
              </span>
            </div>
            {onClickQuestion && pinnedPoint && (
              <button
                type="button"
                data-testid="pacing-open-pinned-question-btn"
                onClick={() => onClickQuestion(pinnedPoint.questionId)}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-primary/35 bg-primary-soft/65 px-2 text-[10.5px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
              >
                <span>{isEn ? `Inspect Q${pinnedPoint.index + 1}` : `查看 Q${pinnedPoint.index + 1} 原题`}</span>
                <ArrowUpRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              </button>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">
            {isEn
              ? 'Drag bars to filter a stage · Click a bar to inspect safely (or double-click for drawer).'
              : '拖拽柱子框选题段筛选 · 单击锁定下方信息条（防误触抽屉），双击或点按钮查看原题。'}
          </span>
        )}
        {pacing.endCollapseDetected && !pinnedPoint && (
          <span className="font-medium text-sem-core">
            {isEn ? 'Late-stage drop detected' : '后段正确率明显滑坡'}
          </span>
        )}
      </div>

      {/* 4-Column Hairline Pacing Micro-KPI Strip (Fills vertical balance & enables 1-click question drawer) */}
      <div
        data-testid="pacing-micro-kpi-strip"
        className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border/70 border-y border-border/70 bg-surface-subtle/20"
      >
        {/* KPI 1: Avg Focus vs Budget */}
        <div className="px-2.5 py-2 space-y-1">
          <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Gauge className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{isEn ? 'Avg vs Budget' : '均题用时 / 预算'}</span>
          </div>
          <div className="flex items-baseline gap-1.5 font-mono text-xs tabular-nums">
            <strong className="text-foreground">{pacing.avgActualSec}s</strong>
            <span className="text-[10.5px] text-muted-foreground">/ {pacing.avgEstimatedSec}s</span>
          </div>
          <div
            className="text-[10.5px] font-medium tabular-nums"
            style={{
              color:
                avgDeltaPct > 15
                  ? CHART_COLORS.coreInk
                  : avgDeltaPct > 0
                    ? CHART_COLORS.warnInk
                    : CHART_COLORS.okInk,
            }}
          >
            {avgDeltaPct > 15
              ? isEn
                ? `+${avgDeltaPct}% tight`
                : `+${avgDeltaPct}% 偏紧`
              : avgDeltaPct < -10
                ? isEn
                  ? `${avgDeltaPct}% headroom`
                  : `${avgDeltaPct}% 充裕`
                : isEn
                  ? `${avgDeltaPct >= 0 ? '+' : ''}${avgDeltaPct}% on pace`
                  : `${avgDeltaPct >= 0 ? '+' : ''}${avgDeltaPct}% 贴合预算`}
          </div>
        </div>

        {/* KPI 2: Peak Over-Budget Questions (Click opens Question Drawer) */}
        <div className="px-2.5 py-2 space-y-1">
          <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Clock className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {overBudgetPoints.length > 0
                ? isEn
                  ? 'Peak Over-Budget'
                  : '超时卡壳峰值'
                : isEn
                  ? 'Longest Questions'
                  : '耗时最高题目'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {peakQuestions.map((pq) => (
              <button
                key={pq.questionId}
                type="button"
                data-testid={`pacing-peak-q-${pq.questionId}`}
                onClick={() => onClickQuestion?.(pq.questionId)}
                disabled={!onClickQuestion}
                className={cn(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors',
                  pq.isTimeSink
                    ? 'border-sem-core/40 bg-sem-core-soft/50 text-sem-core hover:border-sem-core'
                    : pq.isOverBudget
                      ? 'border-sem-warn/40 bg-sem-warn-soft/50 text-sem-warn hover:border-sem-warn'
                      : 'border-border bg-surface text-foreground hover:border-primary/50',
                  onClickQuestion ? 'cursor-pointer' : 'cursor-default',
                )}
                title={
                  isEn
                    ? `Click to inspect Q${pq.index + 1} (${pq.actualSec}s vs ${pq.estimatedSec}s budget)`
                    : `点击在右侧抽屉查看 Q${pq.index + 1}（用时 ${pq.actualSec}s / 建议 ${pq.estimatedSec}s）`
                }
              >
                <span className="font-semibold">Q{pq.index + 1}</span>
                <span>{pq.actualSec}s</span>
              </button>
            ))}
          </div>
        </div>

        {/* KPI 3: Three-Stage Stamina Curve */}
        <div className="px-2.5 py-2 space-y-1">
          <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Activity className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{isEn ? '3-Stage Stamina' : '三段耐力曲线'}</span>
          </div>
          <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums text-foreground">
            <span>{pacing.earlyAccuracyPct}%</span>
            <span className="text-muted-foreground">→</span>
            <span>{pacing.midAccuracyPct}%</span>
            <span className="text-muted-foreground">→</span>
            <strong
              style={{
                color:
                  staminaState === 'drop'
                    ? CHART_COLORS.coreInk
                    : staminaState === 'warmup'
                      ? CHART_COLORS.okInk
                      : undefined,
              }}
            >
              {pacing.lateAccuracyPct}%
            </strong>
          </div>
          <div
            className="text-[10.5px] font-medium"
            style={{
              color:
                staminaState === 'drop'
                  ? CHART_COLORS.coreInk
                  : staminaState === 'warmup'
                    ? CHART_COLORS.okInk
                    : CHART_COLORS.muted,
            }}
          >
            {staminaState === 'drop'
              ? isEn
                ? 'Late fatigue drop'
                : '后程滑坡'
              : staminaState === 'warmup'
                ? isEn
                  ? 'Slow warmup, strong finish'
                  : '慢热渐佳'
                : isEn
                  ? 'Steady endurance'
                  : '稳健推进'}
          </div>
        </div>

        {/* KPI 4: Time-Sink Traps (Click filters over-budget) */}
        <div className="px-2.5 py-2 space-y-1">
          <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Hourglass className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{isEn ? 'Time-Sink Traps' : '低效耗损题'}</span>
          </div>
          <div className="flex items-baseline justify-between gap-1 font-mono text-xs tabular-nums">
            <strong
              style={{
                color: timeSinkPoints.length > 0 ? CHART_COLORS.coreInk : CHART_COLORS.okInk,
              }}
            >
              {timeSinkPoints.length} {isEn ? 'qs' : '题'}
            </strong>
            <span className="text-[10.5px] text-muted-foreground">
              {timeSinkPoints.length > 0
                ? formatCompactSec(timeSinkTotalSec, locale)
                : isEn
                  ? `${overBudgetPoints.length} over`
                  : `超时 ${overBudgetPoints.length} 题`}
            </span>
          </div>
          {overBudgetPoints.length > 0 ? (
            <button
              type="button"
              onClick={onToggleOverBudget}
              className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer text-left"
            >
              {onlyOverBudget
                ? isEn
                  ? 'Showing over-budget'
                  : '已筛选超时题'
                : isEn
                  ? 'Filter over-budget →'
                  : '一键筛出超时题 →'}
            </button>
          ) : (
            <div className="text-[10.5px] text-muted-foreground">
              {isEn ? 'Zero time-sink traps' : '无死磕失分题'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. Confidence, Reading vs Decision, Elimination & Answer-Change Habits Panel
// ---------------------------------------------------------------------------

export function ConfidenceAndHabitsPanel({
  facts,
  adaptiveProfile,
  confidenceCalibration,
  eliminationAudit,
  answerChangeAudit,
  quadrants,
  selectedCertainties,
  onSelectCertainty,
  onFilterEliminatedCorrect,
  onFilterLossReason,
}: {
  facts: readonly QuestionDiagnosticFact[];
  adaptiveProfile: AdaptiveSignalProfile;
  confidenceCalibration: ConfidenceCalibrationDiagnostic;
  eliminationAudit: EliminationAuditSummary;
  answerChangeAudit: AnswerChangeAuditDiagnostic;
  quadrants?: SpeedAccuracyDiagnostic;
  selectedCertainties: readonly BehavioralCertainty[];
  onSelectCertainty: (c: BehavioralCertainty) => void;
  onFilterEliminatedCorrect: () => void;
  onFilterLossReason?: (reason: LossReasonKey) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const useExplicit = adaptiveProfile.explicitConfidenceTier !== 'degraded';

  const quadTotal = quadrants
    ? quadrants.counts.fast_right +
      quadrants.counts.slow_right +
      quadrants.counts.fast_wrong +
      quadrants.counts.slow_wrong
    : 0;

  // Average reading latency vs decision time where recorded
  const latencyFacts = facts.filter(
    (f) => f.timeToFirstActionSec !== undefined && f.activeTimeSec > 0,
  );
  const avgReadSec =
    latencyFacts.length > 0
      ? Math.round(
          latencyFacts.reduce((s, f) => s + (f.timeToFirstActionSec ?? 0), 0) / latencyFacts.length,
        )
      : null;
  const avgDecisionSec =
    latencyFacts.length > 0
      ? Math.round(
          latencyFacts.reduce((s, f) => s + (f.decisionTimeSec ?? 0), 0) / latencyFacts.length,
        )
      : null;

  const certaintyRows: BehavioralCertainty[] = ['decisive', 'hesitant', 'stalled', 'rapid_guess'];

  return (
    <div className="space-y-3 text-xs">
      {/* Speed × Accuracy 4-Quadrant Distribution Strip (Complements Pacing Pulse side-by-side) */}
      {quadrants && quadTotal > 0 && (
        <div
          data-testid="speed-accuracy-quadrant-strip"
          className="space-y-2 pb-2.5 border-b border-border/75"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              {isEn ? 'Speed × Accuracy Quadrants' : '速度 × 准确率四象限分布'}
            </span>
            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {quadTotal} {isEn ? 'items' : '题'}
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
            {(
              [
                ['fast_right', CHART_COLORS.ok],
                ['slow_right', CHART_COLORS.primary],
                ['fast_wrong', CHART_COLORS.warn],
                ['slow_wrong', CHART_COLORS.core],
              ] as const
            ).map(([k, color]) => {
              const cnt = quadrants.counts[k];
              if (cnt <= 0) return null;
              return (
                <div
                  key={k}
                  style={{ width: `${(cnt / quadTotal) * 100}%`, backgroundColor: color }}
                />
              );
            })}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 tabular-nums">
            {(
              [
                {
                  key: 'fast_right' as const,
                  labelZh: '快而准',
                  labelEn: 'Fast & Right',
                  color: CHART_COLORS.ok,
                  ink: CHART_COLORS.okInk,
                  lossReason: undefined,
                },
                {
                  key: 'slow_right' as const,
                  labelZh: '稳而慢',
                  labelEn: 'Slow & Right',
                  color: CHART_COLORS.primary,
                  ink: CHART_COLORS.primary,
                  lossReason: undefined,
                },
                {
                  key: 'fast_wrong' as const,
                  labelZh: '冲动快错',
                  labelEn: 'Rushed Miss',
                  color: CHART_COLORS.warn,
                  ink: CHART_COLORS.warnInk,
                  lossReason: 'rushed_mistake' as LossReasonKey,
                },
                {
                  key: 'slow_wrong' as const,
                  labelZh: '死磕慢错',
                  labelEn: 'Slow Miss',
                  color: CHART_COLORS.core,
                  ink: CHART_COLORS.coreInk,
                  lossReason: 'time_sink' as LossReasonKey,
                },
              ] as const
            ).map((q) => {
              const cnt = quadrants.counts[q.key];
              const pct = Math.round((cnt / quadTotal) * 100);
              const clickable = Boolean(q.lossReason && onFilterLossReason && cnt > 0);
              return clickable ? (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => onFilterLossReason?.(q.lossReason!)}
                  className="rounded-lg border border-border/80 bg-surface-subtle/30 px-2 py-1.5 text-left hover:border-primary/45 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: q.color }} />
                    <span className="truncate">{isEn ? q.labelEn : q.labelZh}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1 font-mono text-xs">
                    <strong style={{ color: q.ink }}>{cnt}</strong>
                    <span className="text-[10px] text-muted-foreground">{pct}%</span>
                  </div>
                </button>
              ) : (
                <div
                  key={q.key}
                  className="rounded-lg border border-border/75 bg-surface-subtle/20 px-2 py-1.5"
                >
                  <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: q.color }} />
                    <span className="truncate">{isEn ? q.labelEn : q.labelZh}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1 font-mono text-xs">
                    <strong style={{ color: cnt > 0 ? q.ink : undefined }}>{cnt}</strong>
                    <span className="text-[10px] text-muted-foreground">{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Adaptive Certainty / Confidence Calibration Matrix */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-foreground">
            {useExplicit
              ? isEn
                ? 'Confidence vs Actual Outcome'
                : '自我把握度 × 实际正误'
              : isEn
                ? 'Answer Stability vs Outcome (Auto-Inferred)'
                : '答题稳健度 × 实际正误（自动推断）'}
          </span>
          {!useExplicit && (
            <div
              data-testid="adaptive-confidence-privacy-note"
              className="flex items-start gap-1.5 rounded-lg border border-border/80 bg-surface-subtle/40 px-2.5 py-1.5 text-[11px] text-muted-foreground"
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'No confidence tags were marked in this exam; stability was estimated locally from your pacing, edits, and eliminations (no screen recording, zero upload, toggleable in Settings).'
                  : '本场未标记答题信心，已根据您的用时、改选与划除节奏在本地自动估算（不录屏、不上传，可在设置关闭）。'}
              </span>
            </div>
          )}
        </div>

        {useExplicit ? (
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            {(
              [
                ['sure', isEn ? 'Confident' : '确定', 'ok'],
                ['unsure', isEn ? 'Unsure' : '犹豫', 'warn'],
                ['guess', isEn ? 'Guess' : '蒙的', 'core'],
              ] as const
            ).map(([key, label]) => {
              const cell = confidenceCalibration.matrix[key];
              const total = cell.right + cell.wrong;
              const acc = total > 0 ? Math.round((cell.right / total) * 100) : null;
              return (
                <div
                  key={key}
                  className="rounded-lg border border-border bg-surface-subtle/35 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">{label}</span>
                    <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                      {acc !== null ? `${acc}%` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="text-sem-ok">
                      {isEn ? `✓ ${cell.right}` : `对 ${cell.right}`}
                    </span>
                    <span className="text-sem-core">
                      {isEn ? `✕ ${cell.wrong}` : `错 ${cell.wrong}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
            {certaintyRows.map((c) => {
              const cell = confidenceCalibration.behavioralMatrix[c];
              const total = cell.right + cell.wrong;
              const isSel = selectedCertainties.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onSelectCertainty(c)}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition-colors cursor-pointer space-y-1',
                    isSel
                      ? 'border-primary bg-primary-soft/35'
                      : 'border-border bg-surface-subtle/35 hover:border-primary/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-foreground truncate">
                      {getBehavioralCertaintyLabel(c, locale)}
                    </span>
                    <span className="font-mono text-[10.5px] text-muted-foreground">{total}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="text-sem-ok">✓ {cell.right}</span>
                    <span className="text-sem-core">✕ {cell.wrong}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          {isEn
            ? confidenceCalibration.calibrationNoteEn
            : confidenceCalibration.calibrationNoteZh}
        </p>
      </div>

      {/* Reading vs Decision Stacked Split Bar */}
      {avgReadSec !== null && avgDecisionSec !== null && avgReadSec + avgDecisionSec > 0 && (
        <div className="rounded-lg border border-border/80 bg-surface-subtle/25 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-medium text-foreground">
              {isEn ? 'Reading vs Decision Split' : '读题启动 vs 思考决策拆解'}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `Read ${avgReadSec}s · Decide ${avgDecisionSec}s`
                : `读题 ${avgReadSec}s · 决策 ${avgDecisionSec}s`}
            </span>
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
            <div
              className="h-full bg-primary/70"
              style={{
                width: `${clampNum((avgReadSec / (avgReadSec + avgDecisionSec)) * 100, 5, 95)}%`,
              }}
              title={isEn ? `Reading latency ${avgReadSec}s` : `读题启动 ${avgReadSec}s`}
            />
            <div
              className="h-full bg-sem-warn/70"
              style={{
                width: `${clampNum((avgDecisionSec / (avgReadSec + avgDecisionSec)) * 100, 5, 95)}%`,
              }}
              title={isEn ? `Decision time ${avgDecisionSec}s` : `思考决策 ${avgDecisionSec}s`}
            />
          </div>
        </div>
      )}

      {/* Elimination Audit & Answer-Change Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {(adaptiveProfile.eliminationBlockEnabled || eliminationAudit.eliminatedCorrectCount > 0) && (
          <div className="rounded-lg border border-border/80 bg-surface-subtle/25 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Strikethrough className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {isEn ? 'Option Elimination' : '排除法使用效果'}
              </span>
              {eliminationAudit.usedAccuracyPct !== null && (
                <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                  {eliminationAudit.usedAccuracyPct}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `Used on ${eliminationAudit.usedQuestionCount} items (${eliminationAudit.totalEliminations} strike-outs).`
                : `在 ${eliminationAudit.usedQuestionCount} 题使用排除法（共划除 ${eliminationAudit.totalEliminations} 项）。`}
            </p>
            {eliminationAudit.eliminatedCorrectCount > 0 && (
              <button
                type="button"
                onClick={onFilterEliminatedCorrect}
                className="inline-flex items-center gap-1 rounded bg-sem-core-soft px-2 py-1 text-[11px] font-medium text-sem-core hover:underline cursor-pointer"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                {isEn
                  ? `Struck out correct answer on ${eliminationAudit.eliminatedCorrectCount} item(s) — filter`
                  : `有 ${eliminationAudit.eliminatedCorrectCount} 题误排了正确答案 · 点击定位`}
              </button>
            )}
          </div>
        )}

        <div className="rounded-lg border border-border/80 bg-surface-subtle/25 p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              {isEn ? 'Answer Revision Audit' : '改答案盈亏统计'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {answerChangeAudit.questionsChanged > 0
                ? `${answerChangeAudit.wrongToRight}↑ / ${answerChangeAudit.rightToWrong}↓`
                : isEn
                  ? '0 edits'
                  : '0 次修改'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn ? answerChangeAudit.verdictEn : answerChangeAudit.verdictZh}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. Single-Type Per-Question Timing Drill-Down (N >= 6 Typical Range Guard)
// ---------------------------------------------------------------------------

export function TypeTimingDrilldownChart({
  drilldown,
  onClickQuestion,
  onBack,
}: {
  drilldown: TypeTimingDrilldownResult;
  onClickQuestion?: (questionId: string) => void;
  onBack: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const maxSec = Math.max(
    60,
    drilldown.typicalRange?.outlierThresholdSec ?? 0,
    ...drilldown.items.map((i) => Math.max(i.activeSec, i.budgetSec) * 1.1),
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            {isEn
              ? `${drilldown.labelEn} · Per-Question Focus Time`
              : `${drilldown.labelZh} · 逐题专注用时分布`}
          </h4>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {isEn
              ? `${drilldown.items.length} items · Score ${drilldown.accuracyPct}% · Avg ${drilldown.avgActiveSec}s (budget ${drilldown.avgBudgetSec}s)`
              : `共 ${drilldown.items.length} 题 · 得分率 ${drilldown.accuracyPct}% · 均耗 ${drilldown.avgActiveSec}s（建议 ${drilldown.avgBudgetSec}s）`}
          </p>
        </div>
        <Button size="xs" variant="outline" onClick={onBack}>
          {isEn ? 'Back to full pacing' : '返回全卷节奏'}
        </Button>
      </div>

      {drilldown.typicalRange ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-surface-subtle/35 px-3 py-1.5 text-[11px] text-muted-foreground tabular-nums">
          <span>
            {isEn ? 'Typical range:' : '常见用时区间：'}
            <strong className="ml-1 font-mono text-foreground">
              {drilldown.typicalRange.q1Sec}s – {drilldown.typicalRange.q3Sec}s
            </strong>
          </span>
          <span>
            {isEn ? 'Median:' : '中位数：'}
            <strong className="ml-1 font-mono text-foreground">
              {drilldown.typicalRange.medianSec}s
            </strong>
          </span>
          <span>
            {isEn ? 'Long-tail threshold:' : '耗时偏长线：'}
            <strong className="ml-1 font-mono text-sem-warn">
              {drilldown.typicalRange.outlierThresholdSec}s
            </strong>
          </span>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {isEn
            ? 'Fewer than 6 items in this type; showing direct comparison against each item budget.'
            : '该题型样本少于 6 题，暂不划定四分位区间，直接对照每题建议用时评估。'}
        </p>
      )}

      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 sk-scroll-pane">
        {drilldown.items.map((item) => {
          const pctW = clampNum((item.activeSec / maxSec) * 100, 2, 100);
          const budgetPct = clampNum((item.budgetSec / maxSec) * 100, 2, 98);
          return (
            <button
              key={item.questionId}
              type="button"
              onClick={() => onClickQuestion?.(item.questionId)}
              className="flex w-full items-center gap-2.5 rounded-md border border-border/70 bg-surface px-2.5 py-1.5 text-left hover:border-primary/45 cursor-pointer"
            >
              <span className="w-9 shrink-0 font-mono text-[11px] font-semibold text-foreground tabular-nums">
                Q{item.index + 1}
              </span>
              <div className="relative flex-1 h-4 rounded bg-surface-subtle overflow-hidden">
                {drilldown.typicalRange && (
                  <div
                    className="absolute inset-y-0 bg-primary/10"
                    style={{
                      left: `${clampNum((drilldown.typicalRange.q1Sec / maxSec) * 100, 0, 100)}%`,
                      width: `${clampNum(((drilldown.typicalRange.q3Sec - drilldown.typicalRange.q1Sec) / maxSec) * 100, 2, 100)}%`,
                    }}
                  />
                )}
                <div
                  className="absolute inset-y-0.5 left-0 rounded-r"
                  style={{
                    width: `${pctW}%`,
                    backgroundColor: item.isCorrect
                      ? CHART_COLORS.ok
                      : item.isOutlier
                        ? CHART_COLORS.core
                        : CHART_COLORS.warn,
                    opacity: 0.78,
                  }}
                />
                <div
                  className="absolute inset-y-0 w-0.5 bg-foreground/45"
                  style={{ left: `${budgetPct}%` }}
                  title={isEn ? `Suggested ${item.budgetSec}s` : `建议用时 ${item.budgetSec}s`}
                />
              </div>
              <span className="w-16 shrink-0 text-right font-mono text-[11px] tabular-nums">
                <strong className={item.isOutlier ? 'text-sem-core' : 'text-foreground'}>
                  {item.activeSec}s
                </strong>
                <span className="text-muted-foreground">/{item.budgetSec}</span>
              </span>
              <span className={cn('w-4 text-center text-xs', item.isCorrect ? 'text-sem-ok' : 'text-sem-core')}>
                {item.isCorrect ? '✓' : '✕'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 8. Single-Concept Longitudinal Profile Chart
// ---------------------------------------------------------------------------

export function MultiConceptComparisonDock({
  rows,
  onDrillSingle,
  onOpenNote,
  onClose,
}: {
  rows: readonly ConceptRemediationRow[];
  onDrillSingle: (conceptId: string) => void;
  onOpenNote: (conceptId: string) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const sorted = useMemo(
    () =>
      [...rows].sort(
        (a, b) => b.gapScore - a.gapScore || b.missedQuestionIds.length - a.missedQuestionIds.length,
      ),
    [rows],
  );
  const avgScore =
    sorted.length > 0
      ? Math.round(sorted.reduce((s, r) => s + r.scorePct, 0) / sorted.length)
      : 0;
  const totalMissed = sorted.reduce((s, r) => s + r.missedQuestionIds.length, 0);
  const totalDueCards = sorted.reduce((s, r) => s + r.dueCardCount, 0);

  return (
    <div data-testid="multi-concept-comparison-dock" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            {isEn
              ? `Multi-Concept Comparison (${sorted.length} selected)`
              : `已选 ${sorted.length} 个知识点横向对比剖析`}
          </h4>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {isEn
              ? `Avg score ${avgScore}% · ${totalMissed} missed items across selection · ${totalDueCards} due flashcards · Click any row for its trend`
              : `所选平均得分率 ${avgScore}% · 合计失分 ${totalMissed} 题 · 关联待复闪卡 ${totalDueCards} 张 · 点击任一行查看单点历次走势`}
          </p>
        </div>
        <Button size="xs" variant="outline" onClick={onClose}>
          {isEn ? 'Close comparison' : '收起对比'}
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {sorted.map((row) => (
          <div
            key={row.conceptId}
            data-testid={`multi-concept-row-${row.conceptId}`}
            className="flex flex-col justify-between gap-1.5 rounded-lg border border-border/80 bg-surface p-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => onDrillSingle(row.conceptId)}
                className="min-w-0 flex-1 text-left font-medium text-foreground hover:text-primary transition-colors cursor-pointer line-clamp-1"
                title={isEn ? row.titleEn : row.titleZh}
              >
                {isEn ? row.titleEn : row.titleZh}
              </button>
              <span
                className="shrink-0 font-mono text-[11px] font-semibold tabular-nums"
                style={{ color: scorePctInkColor(row.scorePct) }}
              >
                {row.scorePct}%
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${clampNum(row.scorePct, 4, 100)}%`,
                  backgroundColor: scorePctFillColor(row.scorePct),
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground tabular-nums">
              <span className="font-mono">
                {isEn
                  ? `Gap ${row.gapScore}% · Miss ${row.missedQuestionIds.length}/${row.questionIds.length} · ${row.avgActiveSec}s · ${row.dueCardCount} due`
                  : `缺口 ${row.gapScore}% · 失分 ${row.missedQuestionIds.length}/${row.questionIds.length} · 均耗 ${row.avgActiveSec}s · 待复 ${row.dueCardCount}`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDrillSingle(row.conceptId)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft/60 cursor-pointer"
                >
                  {isEn ? 'Trend' : '看走势'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenNote(row.conceptId)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  {isEn ? 'Card' : '原卡'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MultiTypeComparisonDock({
  types,
  onDrillSingleType,
  onClose,
}: {
  types: readonly AssessmentTypeDiagnostic[];
  onDrillSingleType: (type: AssessmentType) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const sorted = useMemo(
    () => [...types].sort((a, b) => a.accuracyPct - b.accuracyPct || b.avgActiveSec - a.avgActiveSec),
    [types],
  );

  return (
    <div data-testid="multi-type-comparison-dock" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            {isEn
              ? `Multi-Type Comparison (${sorted.length} selected)`
              : `已选 ${sorted.length} 类考察题型横向对比`}
          </h4>
          <p className="text-[11px] text-muted-foreground">
            {isEn
              ? 'Sorted from lowest to highest accuracy · Click any type to inspect per-question timing.'
              : '按得分率由低到高排序 · 点击任意题型查看逐题耗时明细。'}
          </p>
        </div>
        <Button size="xs" variant="outline" onClick={onClose}>
          {isEn ? 'Close comparison' : '收起对比'}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {sorted.map((t) => {
          const timeDelta = t.avgActiveSec - t.avgBudgetSec;
          return (
            <button
              key={t.type}
              type="button"
              onClick={() => onDrillSingleType(t.type)}
              className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-surface p-2.5 text-left text-xs hover:border-primary/45 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {isEn ? t.labelEn : t.labelZh}
                </span>
                <span
                  className="font-mono font-semibold tabular-nums"
                  style={{ color: scorePctInkColor(t.accuracyPct) }}
                >
                  {t.accuracyPct}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${clampNum(t.accuracyPct, 4, 100)}%`,
                    backgroundColor: scorePctFillColor(t.accuracyPct),
                  }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground tabular-nums">
                <span>
                  {isEn ? `${t.questionCount} items` : `${t.questionCount} 题`}
                </span>
                <span>
                  {t.avgActiveSec}s / {t.avgBudgetSec}s
                  {timeDelta > 0 ? ` (+${timeDelta}s)` : ''}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ConceptLongitudinalChart({
  conceptRow,
  history,
  onOpenNote,
  onBack,
}: {
  conceptRow: ConceptRemediationRow;
  history: readonly ConceptLongitudinalPoint[];
  onOpenNote: (conceptId: string) => void;
  onBack: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const svgW = 500;
  const svgH = 156;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-foreground">
            {isEn ? conceptRow.titleEn : conceptRow.titleZh}
          </h4>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {isEn
              ? `This exam ${conceptRow.scorePct}% · Linked flashcards ${conceptRow.linkedCardCount} (${conceptRow.dueCardCount} due · ${conceptRow.totalCardLapses} lapses)`
              : `本场得分率 ${conceptRow.scorePct}% · 关联闪卡 ${conceptRow.linkedCardCount} 张（待复习 ${conceptRow.dueCardCount} · 遗忘 ${conceptRow.totalCardLapses} 次）`}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="xs" variant="soft" onClick={() => onOpenNote(conceptRow.conceptId)}>
            <BookOpen className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Open concept card' : '打开原知识卡'}
          </Button>
          <Button size="xs" variant="outline" onClick={onBack}>
            {isEn ? 'Back' : '返回'}
          </Button>
        </div>
      </div>

      {history.length < 2 ? (
        <div className="rounded-lg border border-dashed border-border bg-surface-subtle/30 p-4 text-xs text-muted-foreground">
          {isEn
            ? `This concept has appeared in ${history.length} completed attempt so far. Complete another exam covering it to plot your improvement trend.`
            : `该知识点目前在 ${history.length} 场已完成测验中出现过，再完成一次相关测验后即可绘制纵向掌握走势。`}
        </div>
      ) : (
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto overflow-visible">
          {[0, 50, 100].map((pct) => {
            const y = padT + plotH * (1 - pct / 100);
            return (
              <g key={pct}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke={CHART_COLORS.border}
                  strokeDasharray={pct === 0 ? undefined : '2,3'}
                />
                <text
                  x={padL - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={9.5}
                  fill={CHART_COLORS.muted}
                  className="font-mono"
                >
                  {pct}%
                </text>
              </g>
            );
          })}
          <polyline
            fill="none"
            stroke={CHART_COLORS.primary}
            strokeWidth={2}
            points={history
              .map((pt, i) => {
                const x = padL + (i / Math.max(1, history.length - 1)) * plotW;
                const y = padT + plotH * (1 - clampNum(pt.scorePct, 0, 100) / 100);
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ')}
          />
          {history.map((pt, i) => {
            const x = padL + (i / Math.max(1, history.length - 1)) * plotW;
            const y = padT + plotH * (1 - clampNum(pt.scorePct, 0, 100) / 100);
            return (
              <g key={pt.attemptId}>
                <circle
                  cx={x}
                  cy={y}
                  r={4}
                  fill={CHART_COLORS.surface}
                  stroke={scorePctFillColor(pt.scorePct)}
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={Math.max(11, y - 8)}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={600}
                  fill={scorePctInkColor(pt.scorePct)}
                  className="font-mono"
                >
                  {pt.scorePct}%
                </text>
                <text
                  x={x}
                  y={padT + plotH + 15}
                  textAnchor="middle"
                  fontSize={9}
                  fill={CHART_COLORS.muted}
                  className="font-mono"
                >
                  {pt.dateIso.slice(5, 10)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 9. Inline Accordion Behavior Detail (Mouse Dwell Heatmap OR Touch Stage Timeline)
// ---------------------------------------------------------------------------

export function QuestionBehaviorInlineDetail({
  fact,
  course,
  onOpenConcept,
  onAskAi,
  onJumpReview,
}: {
  fact: QuestionDiagnosticFact;
  course: CompiledCourse;
  onOpenConcept: (conceptId: string) => void;
  onAskAi: (fact: QuestionDiagnosticFact) => void;
  onJumpReview?: (questionId: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const hasDwell = hasMouseZoneDwellData(fact.telemetry);
  const dwellEntries = useMemo(() => {
    if (!fact.telemetry?.zoneDwellMs) return [];
    const total = Object.values(fact.telemetry.zoneDwellMs).reduce((s, v) => s + v, 0);
    if (total <= 0) return [];
    return Object.entries(fact.telemetry.zoneDwellMs)
      .sort((a, b) => b[1] - a[1])
      .map(([zone, ms]) => ({
        zone,
        label:
          zone === 'stem'
            ? isEn
              ? 'Stem'
              : '题干'
            : zone === 'input'
              ? isEn
                ? 'Answer Box'
                : '作答区'
              : zone === 'rubric'
                ? isEn
                  ? 'Rubric'
                  : '评分点'
                : zone.startsWith('opt:')
                  ? isEn
                    ? `Option ${zone.slice(4)}`
                    : `选项 ${zone.slice(4)}`
                  : zone,
        sec: Number((ms / 1000).toFixed(1)),
        pct: Math.round((ms / total) * 100),
      }));
  }, [fact.telemetry, isEn]);

  const contestedPair = fact.telemetry?.contestedPair;
  const contestedDetail = useMemo(() => {
    if (!contestedPair || !fact.telemetry?.zoneDwellMs) return null;
    const [k1, k2] = contestedPair;
    const s1 = ((fact.telemetry.zoneDwellMs[`opt:${k1}`] ?? 0) / 1000).toFixed(1);
    const s2 = ((fact.telemetry.zoneDwellMs[`opt:${k2}`] ?? 0) / 1000).toFixed(1);
    const alts = fact.telemetry.optionHoverAlternations ?? 0;
    return isEn
      ? `Contested options: ${k1} (${s1}s) ⇄ ${k2} (${s2}s)${alts > 0 ? ` · ${alts} switches` : ''}`
      : `纠结选项对：${k1} (${s1}s) ⇄ ${k2} (${s2}s)${alts > 0 ? ` · 来回对比 ${alts} 次` : ''}`;
  }, [contestedPair, fact.telemetry, isEn]);

  const ZONE_FILLS = [
    CHART_COLORS.primary,
    CHART_COLORS.warn,
    CHART_COLORS.core,
    CHART_COLORS.ok,
    CHART_COLORS.muted,
  ];

  return (
    <div className="space-y-3 text-xs">
      {/* Stem Preview + Quick Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 text-foreground/90 leading-relaxed line-clamp-2">
          <span className="mr-1.5 font-mono font-semibold text-primary">Q{fact.index + 1}.</span>
          {fact.question.stemPlain}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onJumpReview && (
            <Button size="xs" variant="outline" onClick={() => onJumpReview(fact.questionId)}>
              <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Inspect question' : '查看原题与解析'}
            </Button>
          )}
          <Button size="xs" variant="soft" onClick={() => onAskAi(fact)}>
            <Sparkles className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Ask AI' : '问 AI 助教'}
          </Button>
        </div>
      </div>

      {/* Behavior Signal Block: Semantic Dwell Heatmap (Desktop Mouse) OR Stage Timeline (Touch / Legacy) */}
      {hasDwell && dwellEntries.length > 0 ? (
        <div className="rounded-lg border border-border/80 bg-surface p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {isEn ? 'Attention Dwell Distribution' : '页面阅读停留分布'}
            </span>
            {contestedDetail && (
              <span className="rounded bg-sem-warn-soft px-2 py-0.5 font-mono text-[11px] font-medium text-sem-warn tabular-nums">
                {contestedDetail}
              </span>
            )}
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
            {dwellEntries.map((entry, idx) => (
              <div
                key={entry.zone}
                style={{
                  width: `${Math.max(4, entry.pct)}%`,
                  backgroundColor: ZONE_FILLS[idx % ZONE_FILLS.length],
                  opacity: 0.78,
                }}
                title={`${entry.label}: ${entry.sec}s (${entry.pct}%)`}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground tabular-nums">
            {dwellEntries.map((entry, idx) => (
              <span key={entry.zone} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: ZONE_FILLS[idx % ZONE_FILLS.length] }}
                />
                <span>{entry.label}</span>
                <strong className="font-mono text-foreground">{entry.sec}s</strong>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-border/80 bg-surface p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Clock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {isEn ? 'Answer Stage Timeline' : '答题过程时间线'}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `Visits ${fact.visitCount} · Focus ${formatCompactSec(fact.activeTimeSec, locale)}`
                : `进题 ${fact.visitCount} 次 · 专注 ${formatCompactSec(fact.activeTimeSec, locale)}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
            <span className="rounded border border-border bg-surface-subtle/60 px-2 py-0.5">
              {isEn ? 'Read' : '读题启动'}:{' '}
              <strong className="text-foreground">
                {fact.timeToFirstActionSec !== undefined ? `${fact.timeToFirstActionSec}s` : '—'}
              </strong>
            </span>
            <span>→</span>
            <span className="rounded border border-border bg-surface-subtle/60 px-2 py-0.5">
              {isEn ? 'Eliminate' : '排除干扰'}:{' '}
              <strong className={fact.eliminatedCorrectKey ? 'text-sem-core' : 'text-foreground'}>
                {fact.eliminationSequence.length > 0
                  ? fact.eliminationSequence.join(' → ')
                  : isEn
                    ? 'None'
                    : '未划除'}
              </strong>
            </span>
            <span>→</span>
            <span className="rounded border border-border bg-surface-subtle/60 px-2 py-0.5">
              {isEn ? 'Revisions' : '改选'}:{' '}
              <strong className="text-foreground">
                {fact.answerChangeCount > 0
                  ? `${fact.answerChangeCount}${isEn ? '×' : ' 次'}`
                  : isEn
                    ? 'First pick kept'
                    : '未修改'}
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* Linked Concepts */}
      {fact.conceptIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">
            {isEn ? 'Linked concepts:' : '关联知识点：'}
          </span>
          {fact.conceptIds.map((cid) => {
            const c = course.concepts[cid]?.concept;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => onOpenConcept(cid)}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground hover:border-primary/50 hover:text-primary cursor-pointer"
              >
                <BookOpen className="h-3 w-3 text-primary" strokeWidth={1.75} />
                {c ? (isEn ? c.titleEn : c.titleZh) : cid}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
