/**
 * Deterministic, zero-LLM, bilingual rule-routed pedagogical insights engine
 * covering all 13 analytical charts (6 Exam Diagnostic modules + 7 Global Learning Analytics charts).
 *
 * Strictly adheres to Contract C6 (zero psychometric/academic jargon in student-facing strings:
 * never emits IRT / Guttman / Kruger / Dunning / OLAP / FSRS / Bloom / Leech / Retrievability).
 */

import type { AssessmentType, DifficultyBand } from '@schema/index';
import type {
  AnswerChangeAuditDiagnostic,
  AssessmentTypeDiagnostic,
  ConceptRemediationRow,
  ConfidenceCalibrationDiagnostic,
  CrossMatrixResult,
  DifficultyBandDiagnostic,
  EliminationAuditSummary,
  ModuleDiagnosticRow,
  PacingAndStaminaDiagnostic,
  QuestionDiagnosticFact,
  RootCauseCandidate,
} from '@/lib/exam-diagnostics';
import type {
  BloomStatItem,
  ConceptQuadrantPoint,
  ExamTrendItem,
  ForecastDayItem,
  HeatmapDayItem,
  HighLapseCardItem,
  HistogramBucket,
  ModuleMasteryItem,
  RetentionWeekItem,
} from '@/lib/learning-analytics';

export type InsightSeverity = 'critical' | 'warning' | 'opportunity' | 'healthy' | 'info';

export type InsightChartId =
  | 'assessment_type'
  | 'difficulty_matrix'
  | 'weakness_rose'
  | 'self_vs_exam'
  | 'pacing_pulse'
  | 'habits_certainty'
  | 'activity_heatmap'
  | 'forecast_30d'
  | 'retention_line'
  | 'stability_histogram'
  | 'module_mastery'
  | 'exam_trend_bloom'
  | 'weakness_quadrant';

export type ChartInsightActionKind =
  | 'filter_type'
  | 'filter_band'
  | 'filter_module'
  | 'filter_concept'
  | 'filter_over_budget'
  | 'filter_eliminated'
  | 'open_concept'
  | 'open_module'
  | 'open_question'
  | 'jump_flashcards';

export interface ChartInsightAction {
  labelZh: string;
  labelEn: string;
  kind: ChartInsightActionKind;
  payload?: string;
}

export interface ChartInsightResult {
  chartId: InsightChartId;
  tierId: string;
  severity: InsightSeverity;
  tagZh: string;
  tagEn: string;
  headlineZh: string;
  headlineEn: string;
  diagnosisZh: string;
  diagnosisEn: string;
  actionTipZh: string;
  actionTipEn: string;
  cta?: ChartInsightAction;
}

/**
 * Formats numbers cleanly without IEEE 754 floating-point artifacts
 * (e.g. `19.200000000000003` -> `"19.2"`, `15.0` -> `"15"`).
 */
export function formatCleanDecimal(value: number, maxDecimals = 1): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(maxDecimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function bandRangeLabel(band: DifficultyBand): string {
  switch (band) {
    case 'easy':
      return '1–2';
    case 'lower_medium':
      return '3–4';
    case 'medium':
      return '5–6';
    case 'upper_medium':
      return '7–8';
    case 'hard':
      return '9–10';
  }
}

function bandShortZh(band: DifficultyBand): string {
  switch (band) {
    case 'easy':
      return '入门基础 (1–2)';
    case 'lower_medium':
      return '常规基础 (3–4)';
    case 'medium':
      return '中档进阶 (5–6)';
    case 'upper_medium':
      return '综合拔高 (7–8)';
    case 'hard':
      return '压轴难题 (9–10)';
  }
}

function bandShortEn(band: DifficultyBand): string {
  switch (band) {
    case 'easy':
      return 'Introductory (1–2)';
    case 'lower_medium':
      return 'Foundational (3–4)';
    case 'medium':
      return 'Intermediate (5–6)';
    case 'upper_medium':
      return 'Advanced (7–8)';
    case 'hard':
      return 'Stretch (9–10)';
  }
}

function depthPlainZh(level: BloomStatItem['level']): string {
  switch (level) {
    case 'remember':
      return '记忆辨识';
    case 'understand':
      return '概念理解';
    case 'apply':
      return '迁移应用';
    case 'analyze':
      return '综合分析';
  }
}

function depthPlainEn(level: BloomStatItem['level']): string {
  switch (level) {
    case 'remember':
      return 'Recall';
    case 'understand':
      return 'Comprehension';
    case 'apply':
      return 'Application';
    case 'analyze':
      return 'Analysis';
  }
}

// ---------------------------------------------------------------------------
// PART A: 6 Exam Diagnostic Report Charts
// ---------------------------------------------------------------------------

/** 1. Assessment Type Dual-Axis Chart (`assessment_type`) */
export function routeAssessmentTypeInsight(
  types: readonly AssessmentTypeDiagnostic[],
  overallScorePct: number,
): ChartInsightResult {
  const totalQ = types.reduce((s, t) => s + t.questionCount, 0);
  if (types.length === 0 || totalQ < 2) {
    return {
      chartId: 'assessment_type',
      tierId: 'small_sample',
      severity: 'info',
      tagZh: '样本偏少',
      tagEn: 'Small Sample',
      headlineZh: '当前筛选下题量不足，暂不做题型强弱定性',
      headlineEn: 'Too few items in this slice for a type-level verdict',
      diagnosisZh: `当前仅包含 ${totalQ} 道题，单题波动会放大题型得分率差异，建议放宽筛选或结合整卷查看。`,
      diagnosisEn: `Only ${totalQ} item(s) match this filter, so single-item variance dominates. Clear filters to compare types reliably.`,
      actionTipZh: '取消单一筛选条件后，再对比各题型的得分率与平均用时差值。',
      actionTipEn: 'Reset narrow filters to compare time and accuracy across all question types.',
    };
  }

  const sortedByScore = [...types].sort(
    (a, b) => a.accuracyPct - b.accuracyPct || b.lostMarks - a.lostMarks,
  );
  const weakest = sortedByScore[0];
  const highTimeLowScore = sortedByScore.find(
    (t) => t.accuracyPct < 65 && t.avgBudgetSec > 0 && t.timeBudgetRatio > 1.25,
  );

  if (highTimeLowScore) {
    const ratioPct = Math.round((highTimeLowScore.timeBudgetRatio - 1) * 100);
    return {
      chartId: 'assessment_type',
      tierId: 'high_time_low_score',
      severity: 'critical',
      tagZh: '高耗低效',
      tagEn: 'High-Time Bottleneck',
      headlineZh: `「${highTimeLowScore.labelZh}」耗时长且失分最多`,
      headlineEn: `"${highTimeLowScore.labelEn}" takes too long and loses points`,
      diagnosisZh: `该题型均耗 ${highTimeLowScore.avgActiveSec}s（超出建议 ${highTimeLowScore.avgBudgetSec}s 约 ${ratioPct}%），但得分率仅 ${highTimeLowScore.accuracyPct}%（占全卷失分 ${highTimeLowScore.lostSharePct}%），说明解题步骤或套路不熟导致边算边卡。`,
      diagnosisEn: `Averaged ${highTimeLowScore.avgActiveSec}s (+${ratioPct}% over ${highTimeLowScore.avgBudgetSec}s budget) yet scored ${highTimeLowScore.accuracyPct}% (${highTimeLowScore.lostSharePct}% of lost marks), showing slow procedural recall under pressure.`,
      actionTipZh: '优先为该题型提炼 3 步固定解题检查单，先限时练熟练度再求提速。',
      actionTipEn: 'Build a concise 3-step checklist for this question type and run timed micro-drills.',
      cta: {
        labelZh: `只看${highTimeLowScore.shortZh}`,
        labelEn: `Filter ${highTimeLowScore.shortEn}`,
        kind: 'filter_type',
        payload: highTimeLowScore.type,
      },
    };
  }

  const rushedWeak = sortedByScore.find(
    (t) => t.accuracyPct < 65 && t.avgBudgetSec > 0 && t.timeBudgetRatio < 0.75,
  );
  if (rushedWeak) {
    return {
      chartId: 'assessment_type',
      tierId: 'rushed_weak_type',
      severity: 'warning',
      tagZh: '快答易漏',
      tagEn: 'Rushed Errors',
      headlineZh: `「${rushedWeak.labelZh}」审题偏急导致非必要失分`,
      headlineEn: `"${rushedWeak.labelEn}" shows rushed, avoidable misses`,
      diagnosisZh: `该题型均耗仅 ${rushedWeak.avgActiveSec}s（低于建议用时 ${rushedWeak.avgBudgetSec}s），但得分率停在 ${rushedWeak.accuracyPct}%，往往是漏看限定条件或凭第一直觉过快落笔。`,
      diagnosisEn: `Averaged just ${rushedWeak.avgActiveSec}s vs ${rushedWeak.avgBudgetSec}s suggested, yet scored ${rushedWeak.accuracyPct}%, pointing to skipped constraints or premature picks.`,
      actionTipZh: '做这类题时强制留出 5 秒圈画题干限定词，落笔前复核一次反例。',
      actionTipEn: 'Spend 5 extra seconds underlining constraints and checking one counterexample before locking in.',
      cta: {
        labelZh: `复盘${rushedWeak.shortZh}`,
        labelEn: `Inspect ${rushedWeak.shortEn}`,
        kind: 'filter_type',
        payload: rushedWeak.type,
      },
    };
  }

  if (weakest.accuracyPct < 70 && overallScorePct - weakest.accuracyPct >= 15) {
    const gap = Math.round(overallScorePct - weakest.accuracyPct);
    return {
      chartId: 'assessment_type',
      tierId: 'single_type_bottleneck',
      severity: 'warning',
      tagZh: '单题型偏科',
      tagEn: 'Single-Type Gap',
      headlineZh: `「${weakest.labelZh}」明显拖累整卷得分`,
      headlineEn: `"${weakest.labelEn}" drags down your overall score`,
      diagnosisZh: `该题型得分率 ${weakest.accuracyPct}%，低于整卷平均（${overallScorePct}%）达 ${gap} 个百分点，共丢 ${weakest.lostMarks} 分，是当前性价比最高的专项提分突破口。`,
      diagnosisEn: `Scored ${weakest.accuracyPct}%—${gap} pts below your ${overallScorePct}% paper average (${weakest.lostMarks} marks lost)—making it your highest-leverage fix.`,
      actionTipZh: '集中抽取该题型的失分题对照标准解析，归纳高频干扰项或易漏采分点。',
      actionTipEn: 'Review missed items of this type side by side to spot recurring traps or missed rubric points.',
      cta: {
        labelZh: `聚焦${weakest.shortZh}`,
        labelEn: `Focus ${weakest.shortEn}`,
        kind: 'filter_type',
        payload: weakest.type,
      },
    };
  }

  if (types.every((t) => t.accuracyPct >= 80)) {
    const fastestStrong = [...types].sort((a, b) => a.timeBudgetRatio - b.timeBudgetRatio)[0];
    return {
      chartId: 'assessment_type',
      tierId: 'balanced_strong',
      severity: 'healthy',
      tagZh: '全题型稳健',
      tagEn: 'Balanced Strength',
      headlineZh: '各考察题型均达到 80% 以上熟练线',
      headlineEn: 'Every question type clears the 80% proficiency bar',
      diagnosisZh: `已测 ${types.length} 类题型发挥均衡，其中「${fastestStrong.labelZh}」表现尤为利落（${fastestStrong.accuracyPct}% · 均耗 ${fastestStrong.avgActiveSec}s）。`,
      diagnosisEn: `All ${types.length} tested types are solid, led by "${fastestStrong.labelEn}" (${fastestStrong.accuracyPct}% in ${fastestStrong.avgActiveSec}s avg).`,
      actionTipZh: '保持当前做题节奏，可转向更高难度变式题或综合大题进一步拉开优势。',
      actionTipEn: 'Keep this pace and shift study time toward harder synthesis or edge-case drills.',
    };
  }

  return {
    chartId: 'assessment_type',
    tierId: 'steady_room',
    severity: 'opportunity',
    tagZh: '仍有提分空间',
    tagEn: 'Room to Sharpen',
    headlineZh: `各题型表现平稳，「${weakest.labelZh}」可优先补强`,
    headlineEn: `Steady across types; sharpen "${weakest.labelEn}" first`,
    diagnosisZh: `最弱题型为「${weakest.labelZh}」（${weakest.accuracyPct}%，均耗 ${weakest.avgActiveSec}s / 建议 ${weakest.avgBudgetSec}s），尚未出现严重偏科，但集中订正可稳步拔高总分。`,
    diagnosisEn: `Lowest type is "${weakest.labelEn}" (${weakest.accuracyPct}%, avg ${weakest.avgActiveSec}s vs ${weakest.avgBudgetSec}s budget)—tightening it yields steady gains.`,
    actionTipZh: '优先把该题型里失分的几道题加入错题重练，巩固答题规范。',
    actionTipEn: 'Queue the missed items from this type for a quick follow-up retry.',
    cta:
      weakest.wrongQuestionIds.length > 0
        ? {
            labelZh: `筛出${weakest.shortZh}`,
            labelEn: `View ${weakest.shortEn}`,
            kind: 'filter_type',
            payload: weakest.type,
          }
        : undefined,
  };
}

/** 2. Difficulty Ladder & Cross-Matrix (`difficulty_matrix`) */
export function routeDifficultyMatrixInsight(
  bands: readonly DifficultyBandDiagnostic[],
  cliff: {
    detected: boolean;
    fromBand: DifficultyBand;
    toBand: DifficultyBand;
    dropPct: number;
    summaryZh: string;
    summaryEn: string;
  } | null,
  unitByType: CrossMatrixResult,
  tierByType: CrossMatrixResult,
): ChartInsightResult {
  const populated = bands.filter((b) => b.questionCount > 0);
  if (populated.length === 0) {
    return {
      chartId: 'difficulty_matrix',
      tierId: 'small_sample',
      severity: 'info',
      tagZh: '暂无分级',
      tagEn: 'No Band Data',
      headlineZh: '当前筛选下暂无难度分级数据',
      headlineEn: 'No difficulty-band items in the current view',
      diagnosisZh: '调整或清空筛选条件后即可查看不同难度梯度的得分曲线与交叉热点。',
      diagnosisEn: 'Clear or widen filters to inspect score progression across difficulty bands.',
      actionTipZh: '完成包含基础与进阶题的练习后，这里会自动识别能力断层。',
      actionTipEn: 'Complete a mixed-difficulty set to surface where performance drops.',
    };
  }

  // 1) Foundation leak: bands 1-2 or 3-4 below 75%
  const foundationBands = populated.filter(
    (b) => b.band === 'easy' || b.band === 'lower_medium',
  );
  const foundationTotalMarks = foundationBands.reduce((s, b) => s + b.totalMarks, 0);
  const foundationEarnedMarks = foundationBands.reduce((s, b) => s + b.earnedMarks, 0);
  const foundationPct =
    foundationTotalMarks > 0 ? Math.round((foundationEarnedMarks / foundationTotalMarks) * 100) : 100;
  const worstFoundation = [...foundationBands].sort((a, b) => a.accuracyPct - b.accuracyPct)[0];

  if (foundationBands.length > 0 && foundationPct < 75) {
    return {
      chartId: 'difficulty_matrix',
      tierId: 'foundation_leak',
      severity: 'critical',
      tagZh: '基础漏洞',
      tagEn: 'Foundation Leak',
      headlineZh: `基础档（1–4 级）得分率仅 ${foundationPct}%，先补地基`,
      headlineEn: `Foundational items (1–4) are at ${foundationPct}% — patch basics first`,
      diagnosisZh: `本应稳拿的基础送分题出现明显失血，其中「${bandShortZh(worstFoundation.band)}」仅 ${worstFoundation.accuracyPct}%（${worstFoundation.questionCount} 题）。基础概念没夯实时，强攻难题收益极低。`,
      diagnosisEn: `Core easy-to-medium points are leaking, especially ${bandShortEn(worstFoundation.band)} at ${worstFoundation.accuracyPct}% (${worstFoundation.questionCount} items). Fix basics before grinding hard sets.`,
      actionTipZh: '先把基础档失分题对应的定义、前提条件和公式边界回读一遍并重做。',
      actionTipEn: 'Re-read core definitions and preconditions for missed foundational items, then redo them.',
      cta: {
        labelZh: `筛出 ${worstFoundation.rangeLabel} 档题`,
        labelEn: `Filter ${worstFoundation.rangeLabel} Band`,
        kind: 'filter_band',
        payload: worstFoundation.band,
      },
    };
  }

  // 2) Difficulty cliff: >= 20% drop between adjacent bands
  if (cliff && cliff.detected) {
    const fromLabel = bandRangeLabel(cliff.fromBand);
    const toLabel = bandRangeLabel(cliff.toBand);
    return {
      chartId: 'difficulty_matrix',
      tierId: 'difficulty_cliff',
      severity: 'warning',
      tagZh: '迁移断层',
      tagEn: 'Transfer Cliff',
      headlineZh: `从 ${fromLabel} 升到 ${toLabel} 级骤降 ${cliff.dropPct}%`,
      headlineEn: `Sharp ${cliff.dropPct}% drop from ${fromLabel} to ${toLabel}`,
      diagnosisZh: `你在「${bandShortZh(cliff.fromBand)}」还能稳住，但一进入「${bandShortZh(cliff.toBand)}」正确率陡降 ${cliff.dropPct} 个百分点，典型表现为「听懂定义、换个情境或加一步推导就卡住」。`,
      diagnosisEn: `You hold steady on ${bandShortEn(cliff.fromBand)} but drop ${cliff.dropPct} pts at ${bandShortEn(cliff.toBand)}—a classic sign of knowing definitions without enough transfer practice.`,
      actionTipZh: '不要再重复刷低难记忆题，集中精做 3–5 道断崖档位变式题并自己讲清每步因果。',
      actionTipEn: 'Skip easy recall drills and work through 3–5 varied problems at this cliff band while explaining each step aloud.',
      cta: {
        labelZh: `聚焦 ${toLabel} 断崖档`,
        labelEn: `Focus ${toLabel} Band`,
        kind: 'filter_band',
        payload: cliff.toBand,
      },
    };
  }

  // 3) Matrix hotspot: find worst unit x type or tier x type cell with >= 2 questions and < 55%
  const findHotspot = (matrix: CrossMatrixResult) => {
    let best: {
      rowId: string;
      rowZh: string;
      rowEn: string;
      colId: AssessmentType;
      colZh: string;
      colEn: string;
      scorePct: number;
      count: number;
    } | null = null;
    for (const row of matrix.rows) {
      for (const col of matrix.cols) {
        const cell = matrix.cells[row.id]?.[col.id];
        if (!cell || cell.questionCount < 2 || cell.scorePct >= 55) continue;
        if (!best || cell.scorePct < best.scorePct || cell.questionCount > best.count) {
          best = {
            rowId: row.id,
            rowZh: row.labelZh,
            rowEn: row.labelEn,
            colId: col.id,
            colZh: col.labelZh,
            colEn: col.labelEn,
            scorePct: cell.scorePct,
            count: cell.questionCount,
          };
        }
      }
    }
    return best;
  };
  const hotspot = findHotspot(unitByType) ?? findHotspot(tierByType);
  if (hotspot) {
    return {
      chartId: 'difficulty_matrix',
      tierId: 'matrix_hotspot',
      severity: 'warning',
      tagZh: '交叉黑洞',
      tagEn: 'Combo Hotspot',
      headlineZh: `「${hotspot.rowZh} × ${hotspot.colZh}」仅 ${hotspot.scorePct}%`,
      headlineEn: `"${hotspot.rowEn} × ${hotspot.colEn}" sits at ${hotspot.scorePct}%`,
      diagnosisZh: `交叉矩阵暴露出局部薄弱组合：该格共 ${hotspot.count} 题但得分率不足 55%，说明该板块一遇到这类考法就容易失守。`,
      diagnosisEn: `Cross-breakdown flags a concentrated weak spot: ${hotspot.count} items in this cell scored only ${hotspot.scorePct}%.`,
      actionTipZh: '切换到「单元 × 考法」矩阵点击该深色格，把这组题集中拆解一次即可止血。',
      actionTipEn: 'Switch to the cross-matrix view and click that hotspot cell to drill those exact questions together.',
      cta: {
        labelZh: `只看${hotspot.colZh}`,
        labelEn: `Filter ${hotspot.colEn}`,
        kind: 'filter_type',
        payload: hotspot.colId,
      },
    };
  }

  // 4) Challenge ceiling: only 7-10 < 65%
  const challengeBands = populated.filter(
    (b) => b.band === 'upper_medium' || b.band === 'hard',
  );
  const worstChallenge = [...challengeBands].sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
  if (worstChallenge && worstChallenge.accuracyPct < 65) {
    return {
      chartId: 'difficulty_matrix',
      tierId: 'challenge_ceiling',
      severity: 'opportunity',
      tagZh: '压轴瓶颈',
      tagEn: 'Stretch Ceiling',
      headlineZh: `中低档已稳，提分空间集中在 ${worstChallenge.rangeLabel} 拔高档`,
      headlineEn: `Basics are solid; gains now sit in the ${worstChallenge.rangeLabel} stretch tier`,
      diagnosisZh: `基础与中档发挥良好，主要丢分集中在「${bandShortZh(worstChallenge.band)}」（${worstChallenge.accuracyPct}% · ${worstChallenge.questionCount} 题），属于典型的综合串联瓶颈。`,
      diagnosisEn: `Core tiers are secure; misses concentrate in ${bandShortEn(worstChallenge.band)} (${worstChallenge.accuracyPct}%, ${worstChallenge.questionCount} items), where multiple ideas combine.`,
      actionTipZh: '拆解难题时先画出“已知条件 → 中间桥梁结论 → 目标”的推理链，专门练跨知识点联立。',
      actionTipEn: 'Map out "Given → Intermediate Bridge → Goal" on hard items to strengthen multi-concept linking.',
      cta: {
        labelZh: `攻克 ${worstChallenge.rangeLabel} 难题`,
        labelEn: `Drill ${worstChallenge.rangeLabel}`,
        kind: 'filter_band',
        payload: worstChallenge.band,
      },
    };
  }

  // 5) All solid >= 80%
  if (populated.every((b) => b.accuracyPct >= 80)) {
    return {
      chartId: 'difficulty_matrix',
      tierId: 'solid_ladder',
      severity: 'healthy',
      tagZh: '阶梯全优',
      tagEn: 'Full-Ladder Mastery',
      headlineZh: '从基础到高难全梯度稳超 80%',
      headlineEn: 'Every tested difficulty tier clears 80%',
      diagnosisZh: `已覆盖的 ${populated.length} 个难度梯度没有出现明显断层，知识迁移与抗压表现都很扎实。`,
      diagnosisEn: `No accuracy cliff across all ${populated.length} difficulty tiers—your transfer and exam execution are cohesive.`,
      actionTipZh: '可以适当缩短每题预算时间做限时演练，把优势转化为更稳定的考场速度。',
      actionTipEn: 'Try slightly tighter timing budgets to turn this mastery into effortless exam speed.',
    };
  }

  const weakestBand = [...populated].sort((a, b) => a.accuracyPct - b.accuracyPct)[0];
  return {
    chartId: 'difficulty_matrix',
    tierId: 'steady_ladder',
    severity: 'opportunity',
    tagZh: '平稳过渡',
    tagEn: 'Gradual Slope',
    headlineZh: `各难度档平缓过渡，「${weakestBand.rangeLabel}」档可小幅拔高`,
    headlineEn: `Smooth difficulty curve; polish the ${weakestBand.rangeLabel} band next`,
    diagnosisZh: `未出现陡峭断层，当前最低为「${bandShortZh(weakestBand.band)}」（${weakestBand.accuracyPct}%），属于正常难度衰减区间。`,
    diagnosisEn: `No abrupt cliff; the lowest tier is ${bandShortEn(weakestBand.band)} at ${weakestBand.accuracyPct}%, within normal gradual decay.`,
    actionTipZh: '复盘该档位错题的解题关键转折点，有助于带动更高难度档同步提升。',
    actionTipEn: 'Review the key turning step in missed items from this band to lift higher tiers too.',
    cta: {
      labelZh: `查看 ${weakestBand.rangeLabel} 档`,
      labelEn: `Inspect ${weakestBand.rangeLabel}`,
      kind: 'filter_band',
      payload: weakestBand.band,
    },
  };
}

/** 3. Weakness Gap Rose Chart (`weakness_rose`) */
export function routeWeaknessRoseInsight(
  modules: readonly ModuleDiagnosticRow[],
  concepts: readonly ConceptRemediationRow[],
  rootCauses: readonly RootCauseCandidate[],
): ChartInsightResult {
  const missedModules = modules.filter((m) => m.totalMarks > m.earnedMarks);
  const missedConcepts = concepts.filter((c) => c.totalMarks > c.earnedMarks);
  const totalLostMarks = modules.reduce((s, m) => s + Math.max(0, m.totalMarks - m.earnedMarks), 0);

  if (totalLostMarks === 0 && missedConcepts.length === 0) {
    return {
      chartId: 'weakness_rose',
      tierId: 'no_loss',
      severity: 'healthy',
      tagZh: '零失分覆盖',
      tagEn: 'Zero Score Gaps',
      headlineZh: '当前范围内各单元与知识点均满分通过',
      headlineEn: 'Full marks across every unit and concept in this slice',
      diagnosisZh: '本范围内未检测到失分缺口，花瓣图所有扇区均处于满格达标状态。',
      diagnosisEn: 'No lost marks detected in the active slice; every unit and concept slice is complete.',
      actionTipZh: '可结合「自评对照」确认是否存在蒙对项，或直接进入下一套综合卷检验。',
      actionTipEn: 'Check "Self vs Exam" to ensure no lucky guesses hide behind full marks, then advance.',
    };
  }

  // Prefer concept concentration if concepts are available, fallback to modules
  const rankedConcepts = [...missedConcepts].sort(
    (a, b) => b.totalMarks - b.earnedMarks - (a.totalMarks - a.earnedMarks) || b.gapScore - a.gapScore,
  );
  const rankedModules = [...missedModules].sort(
    (a, b) => b.totalMarks - b.earnedMarks - (a.totalMarks - a.earnedMarks) || b.gapScore - a.gapScore,
  );

  const conceptLostTotal = rankedConcepts.reduce((s, c) => s + Math.max(0, c.totalMarks - c.earnedMarks), 0);
  const top2ConceptLost = rankedConcepts
    .slice(0, 2)
    .reduce((s, c) => s + Math.max(0, c.totalMarks - c.earnedMarks), 0);
  const top2ConceptShare = conceptLostTotal > 0 ? Math.round((top2ConceptLost / conceptLostTotal) * 100) : 0;

  const top2ModuleLost = rankedModules
    .slice(0, 2)
    .reduce((s, m) => s + Math.max(0, m.totalMarks - m.earnedMarks), 0);
  const top2ModuleShare = totalLostMarks > 0 ? Math.round((top2ModuleLost / totalLostMarks) * 100) : 0;

  // Check concentrated hotspots (>= 65% of total loss from top 2)
  if ((rankedConcepts.length >= 2 && top2ConceptShare >= 65) || (rankedModules.length >= 1 && top2ModuleShare >= 65)) {
    const useConcept = rankedConcepts.length >= 1 && top2ConceptShare >= 65;
    if (useConcept) {
      const top1 = rankedConcepts[0];
      const top2 = rankedConcepts[1];
      const namesZh = top2 ? `「${top1.titleZh}」与「${top2.titleZh}」` : `「${top1.titleZh}」`;
      const namesEn = top2 ? `"${top1.titleEn}" and "${top2.titleEn}"` : `"${top1.titleEn}"`;
      return {
        chartId: 'weakness_rose',
        tierId: 'concentrated_hotspots',
        severity: 'critical',
        tagZh: '靶点高度集中',
        tagEn: 'Concentrated Gaps',
        headlineZh: `前 2 个薄弱点就占了 ${top2ConceptShare}% 失分`,
        headlineEn: `Top 2 weak concepts account for ${top2ConceptShare}% of lost marks`,
        diagnosisZh: `失分并未铺满全课，而是高度扎堆在 ${namesZh}（最高缺口 ${top1.gapScore}%，失分 ${top1.missedQuestionIds.length} 题）。定点打穿就能快速回血。`,
        diagnosisEn: `Losses cluster tightly around ${namesEn} (largest gap ${top1.gapScore}%, ${top1.missedQuestionIds.length} missed items)—fixing these recovers most lost points fast.`,
        actionTipZh: '直接点开最突出花瓣对应的原知识卡，用自己话复述核心推导并补做关联闪卡。',
        actionTipEn: 'Open the longest petal’s concept card, re-explain its core mechanism in your own words, and drill its flashcards.',
        cta: {
          labelZh: '直达头号薄弱知识卡',
          labelEn: 'Open Top Weak Concept',
          kind: 'open_concept',
          payload: top1.conceptId,
        },
      };
    } else if (rankedModules.length > 0) {
      const m1 = rankedModules[0];
      const m2 = rankedModules[1];
      const namesZh = m2 ? `「${m1.titleZh}」与「${m2.titleZh}」` : `「${m1.titleZh}」`;
      const namesEn = m2 ? `"${m1.titleEn}" and "${m2.titleEn}"` : `"${m1.titleEn}"`;
      return {
        chartId: 'weakness_rose',
        tierId: 'concentrated_hotspots',
        severity: 'critical',
        tagZh: '靶点高度集中',
        tagEn: 'Concentrated Gaps',
        headlineZh: `失分高度集中在 ${namesZh}`,
        headlineEn: `Lost marks cluster tightly in ${namesEn}`,
        diagnosisZh: `${namesZh} 合计占去全卷 ${top2ModuleShare}% 的失分（主弱单元得分率 ${m1.scorePct}%，失分 ${m1.wrongCount} 题），无需盲目全书重看。`,
        diagnosisEn: `${namesEn} drive ${top2ModuleShare}% of total lost marks (${m1.scorePct}% score, ${m1.wrongCount} misses in the weakest unit).`,
        actionTipZh: '先点击最长花瓣筛选出该单元错题，集中通读该单元核心概念卡后再重测。',
        actionTipEn: 'Click the longest petal to isolate that unit’s misses and review its core notes before retrying.',
        cta: {
          labelZh: `筛出该单元 (${m1.wrongCount}题)`,
          labelEn: `Filter Unit (${m1.wrongCount} misses)`,
          kind: 'filter_module',
          payload: m1.moduleId,
        },
      };
    }
  }

  // Upstream root cause chain (>= 2 downstream missed)
  const strongRoot = rootCauses.find((rc) => rc.downstreamMissedCount >= 2);
  if (strongRoot) {
    return {
      chartId: 'weakness_rose',
      tierId: 'upstream_root_cause',
      severity: 'critical',
      tagZh: '前置根因传导',
      tagEn: 'Upstream Root Cause',
      headlineZh: `「${strongRoot.titleZh}」连带引发 ${strongRoot.downstreamMissedCount} 处下游失分`,
      headlineEn: `"${strongRoot.titleEn}" cascades into ${strongRoot.downstreamMissedCount} downstream misses`,
      diagnosisZh: `表面上看多个知识点在丢分，但追根溯源都卡在前置概念「${strongRoot.titleZh}」未打通，属于典型的“上游堵、下游全错”。`,
      diagnosisEn: `Multiple apparent gaps trace back to one shaky prerequisite: "${strongRoot.titleEn}", which blocks ${strongRoot.downstreamMissedCount} dependent topics.`,
      actionTipZh: '先别逐个修补下游错题，先把这个前置知识卡彻底讲通，下游题往往迎刃而解。',
      actionTipEn: 'Patch this upstream prerequisite first—downstream misses usually clear up once the base clicks.',
      cta: {
        labelZh: '先补前置根因卡',
        labelEn: 'Open Upstream Concept',
        kind: 'open_concept',
        payload: strongRoot.conceptId,
      },
    };
  }

  // Dispersed gaps across >= 4 modules with no single module > 40%
  const topModuleShare =
    totalLostMarks > 0 && rankedModules[0]
      ? Math.round(((rankedModules[0].totalMarks - rankedModules[0].earnedMarks) / totalLostMarks) * 100)
      : 0;
  if (rankedModules.length >= 4 && topModuleShare <= 40) {
    return {
      chartId: 'weakness_rose',
      tierId: 'dispersed_gaps',
      severity: 'warning',
      tagZh: '多点分散失分',
      tagEn: 'Dispersed Gaps',
      headlineZh: `失分分散在 ${rankedModules.length} 个单元，无单一主因`,
      headlineEn: `Losses spread across ${rankedModules.length} units with no single culprit`,
      diagnosisZh: `最高失分单元「${rankedModules[0].titleZh}」仅占总失分的 ${topModuleShare}%，说明并非某一章没学，而是多章细节遗忘或跨章串记混淆。`,
      diagnosisEn: `Even the weakest unit ("${rankedModules[0].titleEn}") explains only ${topModuleShare}% of lost marks, pointing to scattered forgetting or cross-chapter mix-ups.`,
      actionTipZh: '用「跨单元穿插闪卡复习」代替逐章通读，强迫大脑在不同章节概念间做区分提取。',
      actionTipEn: 'Use interleaved flashcards across chapters instead of re-reading one chapter at a time to sharpen distinctions.',
      cta: {
        labelZh: '去穿插刷闪卡',
        labelEn: 'Start Interleaved Cards',
        kind: 'jump_flashcards',
      },
    };
  }

  const primary = rankedConcepts[0];
  const fallbackMod = rankedModules[0];
  return {
    chartId: 'weakness_rose',
    tierId: 'mild_gaps',
    severity: 'opportunity',
    tagZh: '局部微调',
    tagEn: 'Targeted Polish',
    headlineZh: primary
      ? `整体可控，优先修补「${primary.titleZh}」`
      : fallbackMod
        ? `整体可控，优先修补「${fallbackMod.titleZh}」`
        : '存在少量局部失分，定点订正即可',
    headlineEn: primary
      ? `Manageable gaps—patch "${primary.titleEn}" first`
      : fallbackMod
        ? `Manageable gaps—patch "${fallbackMod.titleEn}" first`
        : 'Minor isolated gaps ready for quick review',
    diagnosisZh: primary
      ? `失分范围较收敛，其中「${primary.titleZh}」得分率 ${primary.scorePct}%（失分 ${primary.missedQuestionIds.length} 题），补齐后整卷质量会明显上升。`
      : `仅少数单元出现零星失分，集中复盘最长花瓣对应的错题即可快速清零。`,
    diagnosisEn: primary
      ? `Gaps are well-contained; "${primary.titleEn}" sits at ${primary.scorePct}% (${primary.missedQuestionIds.length} missed) and is quick to close.`
      : 'Only a few isolated misses remain—review the longest petal to close them cleanly.',
    cta: primary
      ? {
          labelZh: '打开该知识卡',
          labelEn: 'Open Concept Card',
          kind: 'open_concept',
          payload: primary.conceptId,
        }
      : fallbackMod
        ? {
            labelZh: '筛选该单元错题',
            labelEn: 'Filter Unit Misses',
            kind: 'filter_module',
            payload: fallbackMod.moduleId,
          }
        : undefined,
    actionTipZh: '把对应薄弱点标记为低熟练度并加入优先复习队列，3 天内完成二次检验。',
    actionTipEn: 'Lower the mastery rating on this concept so it surfaces in your next 3-day review cycle.',
  };
}

/** 4. Self-Rating vs Exam Reality (`self_vs_exam`) */
export function routeSelfVsExamInsight(
  modules: readonly ModuleDiagnosticRow[],
  hasMasteryRatings: boolean,
): ChartInsightResult {
  if (modules.length === 0) {
    return {
      chartId: 'self_vs_exam',
      tierId: 'small_sample',
      severity: 'info',
      tagZh: '暂无对照',
      tagEn: 'No Comparison',
      headlineZh: '当前筛选范围下暂无可对比的单元数据',
      headlineEn: 'No unit data available for comparison in this slice',
      diagnosisZh: '放宽筛选后可查看各单元「笔记自评」与「实考得分」之间的偏差。',
      diagnosisEn: 'Widen filters to compare self-rated mastery against actual exam scores per unit.',
      actionTipZh: '平时阅读讲义时顺手给每个知识点打 1–5 分掌握度，考后就能精准发现盲区。',
      actionTipEn: 'Rate concepts 1–5 while reading notes so exam reports can flag blind spots automatically.',
    };
  }

  if (!hasMasteryRatings) {
    const slowestWeak = [...modules].sort(
      (a, b) => a.scorePct - b.scorePct || b.avgActiveSec - a.avgActiveSec,
    )[0];
    return {
      chartId: 'self_vs_exam',
      tierId: 'degraded_no_rating',
      severity: 'info',
      tagZh: '未启自评对照',
      tagEn: 'No Self-Ratings Yet',
      headlineZh: '尚未给讲义打掌握分，已切换为「得分率 × 用时」视图',
      headlineEn: 'No note ratings yet—showing Score % vs Focus Time instead',
      diagnosisZh: `当前暂无笔记自评记录；按实考对比，「${slowestWeak.titleZh}」得分率最低（${slowestWeak.scorePct}%，均耗 ${slowestWeak.avgActiveSec}s），建议作为首轮复盘单元。`,
      diagnosisEn: `Without self-ratings, "${slowestWeak.titleEn}" stands out as lowest (${slowestWeak.scorePct}%, avg ${slowestWeak.avgActiveSec}s) and should be reviewed first.`,
      actionTipZh: '在知识卡顶栏随手点选 1–5 分掌握度，下次考后就能自动揪出“以为会了却考砸”的假熟练盲区。',
      actionTipEn: 'Tap a 1–5 mastery score on concept cards while studying to unlock blind-spot detection on your next exam.',
      cta: {
        labelZh: '筛出最弱单元',
        labelEn: 'Filter Weakest Unit',
        kind: 'filter_module',
        payload: slowestWeak.moduleId,
      },
    };
  }

  const rated = modules.filter((m) => m.masteryRatedCount > 0);
  if (rated.length === 0) {
    return routeSelfVsExamInsight(modules, false);
  }

  const overEstimated = [...rated]
    .map((m) => ({ mod: m, gap: m.masteryScore - m.scorePct }))
    .filter((x) => x.gap >= 20)
    .sort((a, b) => b.gap - a.gap);

  if (overEstimated.length > 0) {
    const worst = overEstimated[0];
    const gapStr = formatCleanDecimal(worst.gap);
    return {
      chartId: 'self_vs_exam',
      tierId: 'illusion_of_competence',
      severity: 'critical',
      tagZh: '假熟练预警',
      tagEn: 'Fluency Illusion',
      headlineZh: `「${worst.mod.titleZh}」自评比实考高出 ${gapStr}%`,
      headlineEn: `"${worst.mod.titleEn}" rated ${gapStr}% higher than exam reality`,
      diagnosisZh: `你在笔记中给该单元自评 ${formatCleanDecimal(worst.mod.masteryScore)}%，但本场实考仅得 ${formatCleanDecimal(worst.mod.scorePct)}%（落差 ${gapStr} 个百分点）。看懂讲义带来的“熟悉感”掩盖了合上书后独立提取的漏洞。`,
      diagnosisEn: `You rated this unit ${formatCleanDecimal(worst.mod.masteryScore)}% in notes but scored ${formatCleanDecimal(worst.mod.scorePct)}% on the exam (−${gapStr} pts). Recognition while reading felt like mastery, but recall broke under test conditions.`,
      actionTipZh: '立刻下调该单元薄弱知识点的自评分，改用“遮挡挖空 + 空白纸默写推导”代替反复通读讲义。',
      actionTipEn: 'Lower your mastery rating for this unit and switch from re-reading to cloze recall and blank-page retrieval.',
      cta: {
        labelZh: '筛出该高估单元',
        labelEn: 'Filter Overrated Unit',
        kind: 'filter_module',
        payload: worst.mod.moduleId,
      },
    };
  }

  const underEstimated = [...rated]
    .map((m) => ({ mod: m, gap: m.scorePct - m.masteryScore }))
    .filter((x) => x.gap >= 18)
    .sort((a, b) => b.gap - a.gap);

  if (underEstimated.length > 0) {
    const best = underEstimated[0];
    const gapStr = formatCleanDecimal(best.gap);
    return {
      chartId: 'self_vs_exam',
      tierId: 'underestimated_confidence',
      severity: 'opportunity',
      tagZh: '低估实力',
      tagEn: 'Hidden Strength',
      headlineZh: `「${best.mod.titleZh}」实考比自评高出 ${gapStr}%`,
      headlineEn: `"${best.mod.titleEn}" outperformed your self-rating by ${gapStr}%`,
      diagnosisZh: `你对该单元自评仅 ${formatCleanDecimal(best.mod.masteryScore)}%，但考场上拿到了 ${formatCleanDecimal(best.mod.scorePct)}%，说明你的真实应用能力比自己感觉的更扎实，不必过度焦虑。`,
      diagnosisEn: `You self-rated ${formatCleanDecimal(best.mod.masteryScore)}% yet scored ${formatCleanDecimal(best.mod.scorePct)}%—your actual command is stronger than it feels.`,
      actionTipZh: '顺手把该单元稳妥拿分的知识点调高至 4–5 分，把有限精力省下来投向真正的薄弱区。',
      actionTipEn: 'Raise mastery ratings on solid concepts here so your review queue shifts focus to genuine weak spots.',
    };
  }

  if (rated.every((m) => Math.abs(m.masteryScore - m.scorePct) <= 15)) {
    return {
      chartId: 'self_vs_exam',
      tierId: 'well_calibrated',
      severity: 'healthy',
      tagZh: '自我认知精准',
      tagEn: 'Well Calibrated',
      headlineZh: '全卷各单元自评与实考偏差均在 15% 以内',
      headlineEn: 'Self-ratings match exam outcomes within 15% across every unit',
      diagnosisZh: `已对照 ${rated.length} 个单元，你对自己“哪里会、哪里没把握”的判断非常客观，没有出现明显假熟练盲区。`,
      diagnosisEn: `Across ${rated.length} rated unit(s), your self-assessment aligns closely with test performance with no blind-spot inflation.`,
      actionTipZh: '继续保持这种如实打分习惯，直接按笔记低分项排期复习即可高效提分。',
      actionTipEn: 'Keep rating honestly—you can trust your low-rated notes directly to guide what to study next.',
    };
  }

  const maxDrift = [...rated].sort(
    (a, b) => Math.abs(b.masteryScore - b.scorePct) - Math.abs(a.masteryScore - a.scorePct),
  )[0];
  const drift = maxDrift.masteryScore - maxDrift.scorePct;
  const driftStr = drift > 0 ? `+${formatCleanDecimal(drift)}` : formatCleanDecimal(drift);
  return {
    chartId: 'self_vs_exam',
    tierId: 'mixed_calibration',
    severity: 'opportunity',
    tagZh: '局部小偏差',
    tagEn: 'Mild Calibration Drift',
    headlineZh: `整体判断基本准确，「${maxDrift.titleZh}」略有落差`,
    headlineEn: `Mostly calibrated; mild gap on "${maxDrift.titleEn}"`,
    diagnosisZh: `最大偏差出现在「${maxDrift.titleZh}」（自评 ${formatCleanDecimal(maxDrift.masteryScore)}% vs 实考 ${formatCleanDecimal(maxDrift.scorePct)}%，差 ${driftStr}%），属轻度波动范围。`,
    diagnosisEn: `Largest drift is on "${maxDrift.titleEn}" (self ${maxDrift.masteryScore}% vs exam ${maxDrift.scorePct}%), a mild gap worth a quick calibration.`,
    actionTipZh: '考后顺手按本场真实表现微调该单元知识点的掌握度评分。',
    actionTipEn: 'Nudge this unit’s mastery ratings in your notes to reflect today’s exam outcome.',
  };
}

/** 5. Full-Exam Pacing Pulse (`pacing_pulse`) */
export function routePacingPulseInsight(
  pacing: PacingAndStaminaDiagnostic,
): ChartInsightResult {
  const pts = pacing.points;
  if (pts.length < 3) {
    return {
      chartId: 'pacing_pulse',
      tierId: 'small_sample',
      severity: 'info',
      tagZh: '样本偏少',
      tagEn: 'Few Items',
      headlineZh: '当前题量不足 3 题，暂不评估前中后段耐力曲线',
      headlineEn: 'Fewer than 3 items—stamina trend requires a wider slice',
      diagnosisZh: `当前仅统计 ${pts.length} 题（均耗 ${pacing.avgActualSec}s / 建议 ${pacing.avgEstimatedSec}s），切回「全卷」即可完整诊断考场节奏与体能衰减。`,
      diagnosisEn: `Only ${pts.length} item(s) in view (avg ${pacing.avgActualSec}s vs ${pacing.avgEstimatedSec}s budget). Switch to "All" for a full pacing curve.`,
      actionTipZh: '点击左上角「全卷」胶囊查看整场考试的用时波动与超时峰值。',
      actionTipEn: 'Click the "All" pill above to inspect full-exam pacing and stamina.',
    };
  }

  const staminaDrop = pacing.earlyAccuracyPct - pacing.lateAccuracyPct;
  const timeSinks = pacing.timeSinks;
  const missedPoints = pts.filter((p) => !p.isCorrect && p.answered);

  // 1) Late-stage stamina drop
  if (pacing.endCollapseDetected || staminaDrop >= 15) {
    const worstSink = timeSinks[0] ?? [...pts].sort((a, b) => b.actualSec - a.actualSec)[0];
    const dropStr = formatCleanDecimal(Math.max(0, staminaDrop));
    return {
      chartId: 'pacing_pulse',
      tierId: 'end_stamina_drop',
      severity: 'critical',
      tagZh: '后程滑坡',
      tagEn: 'Late Fatigue Drop',
      headlineZh: `后 1/3 正确率较前段骤降 ${dropStr}%，考场后劲不足`,
      headlineEn: `Last-third accuracy dropped ${dropStr}% vs the opening third`,
      diagnosisZh: `三段走势为「前 ${pacing.earlyAccuracyPct}% → 中 ${pacing.midAccuracyPct}% → 后 ${pacing.lateAccuracyPct}%」${timeSinks.length > 0 ? `，且中前段在 Q${worstSink.index + 1}（${worstSink.actualSec}s）等题上消耗过多精力` : ''}，导致后段赶时间或注意力疲劳频频失手。`,
      diagnosisEn: `Accuracy slid from ${pacing.earlyAccuracyPct}% (early) → ${pacing.midAccuracyPct}% (mid) → ${pacing.lateAccuracyPct}% (late)${timeSinks.length > 0 ? `, compounded by heavy drains like Q${worstSink.index + 1} (${worstSink.actualSec}s)` : ''}.`,
      actionTipZh: '给每道题设定“1.5 倍建议时间硬止损线”：到点还没思路就先标旗跳过，保住后段易拿分。',
      actionTipEn: 'Enforce a hard 1.5× budget stop-loss: flag and skip stalled questions to protect late-stage points.',
      cta: worstSink
        ? {
            labelZh: `查看耗时峰值 Q${worstSink.index + 1}`,
            labelEn: `Inspect Peak Q${worstSink.index + 1}`,
            kind: 'open_question',
            payload: worstSink.questionId,
          }
        : undefined,
    };
  }

  // 2) Time-sink traps (>= 1 question > 1.5x budget AND missed)
  if (timeSinks.length > 0) {
    const topSinks = [...timeSinks].sort((a, b) => b.actualSec - a.actualSec).slice(0, 2);
    const labelList = topSinks.map((p) => `Q${p.index + 1}（${p.actualSec}s）`).join('、');
    const labelListEn = topSinks.map((p) => `Q${p.index + 1} (${p.actualSec}s)`).join(', ');
    const totalWasted = timeSinks.reduce((s, p) => s + p.actualSec, 0);
    return {
      chartId: 'pacing_pulse',
      tierId: 'time_sink_traps',
      severity: 'warning',
      tagZh: '死磕失分',
      tagEn: 'Time-Sink Traps',
      headlineZh: `${timeSinks.length} 道题耗时超标却仍失分，白耗 ${totalWasted}s`,
      headlineEn: `${timeSinks.length} over-budget question(s) still missed (${totalWasted}s drained)`,
      diagnosisZh: `重点卡壳发生在 ${labelList}，远超单题建议用时却没拿到分。死磕单题不仅本身没得分，还会挤压其他题的检查时间。`,
      diagnosisEn: `Stalled longest on ${labelListEn}—spending well past budget without earning marks steals checking time from solvable items.`,
      actionTipZh: '遇到 90 秒仍无清晰突破口的题先写下关键中间式并标旗，全卷做完再回头二战。',
      actionTipEn: 'When stuck past 90s with no clear path, jot down partial work, flag it, and return on a second pass.',
      cta: {
        labelZh: `查看首号卡壳题 Q${topSinks[0].index + 1}`,
        labelEn: `Inspect Q${topSinks[0].index + 1}`,
        kind: 'open_question',
        payload: topSinks[0].questionId,
      },
    };
  }

  // 3) Rushed errors (missed items avg time < 0.55x avg suggested budget)
  if (missedPoints.length > 0) {
    const avgMissedSec =
      missedPoints.reduce((s, p) => s + p.actualSec, 0) / missedPoints.length;
    const avgMissedBudget =
      missedPoints.reduce((s, p) => s + p.estimatedSec, 0) / missedPoints.length;
    if (avgMissedBudget > 0 && avgMissedSec / avgMissedBudget < 0.55) {
      const fastestMiss = [...missedPoints].sort((a, b) => a.actualSec - b.actualSec)[0];
      return {
        chartId: 'pacing_pulse',
        tierId: 'rushed_errors',
        severity: 'warning',
        tagZh: '冲动快错',
        tagEn: 'Rushed Misses',
        headlineZh: `失分题均耗仅 ${Math.round(avgMissedSec)}s，审题偏快易踩坑`,
        headlineEn: `Missed items averaged just ${Math.round(avgMissedSec)}s—moving too fast`,
        diagnosisZh: `失分题平均只用了建议时间的 ${Math.round((avgMissedSec / avgMissedBudget) * 100)}%（如 Q${fastestMiss.index + 1} 仅 ${fastestMiss.actualSec}s），时间明明充裕却因为落笔太急而丢分。`,
        diagnosisEn: `Missed questions used only ${Math.round((avgMissedSec / avgMissedBudget) * 100)}% of budget (e.g., Q${fastestMiss.index + 1} in ${fastestMiss.actualSec}s), signaling preventable haste.`,
        actionTipZh: '利用你充裕的时间余量，给每道选择题强加一步“核对最容易看反的否定词/单位”。',
        actionTipEn: 'Use your time cushion to run a quick check on negations, edge cases, and units before submitting.',
        cta: {
          labelZh: `复盘快错题 Q${fastestMiss.index + 1}`,
          labelEn: `Inspect Q${fastestMiss.index + 1}`,
          kind: 'open_question',
          payload: fastestMiss.questionId,
        },
      };
    }
  }

  // 4) Slow warmup (late accuracy >= early + 15%)
  if (pacing.lateAccuracyPct - pacing.earlyAccuracyPct >= 15) {
    return {
      chartId: 'pacing_pulse',
      tierId: 'slow_warmup',
      severity: 'opportunity',
      tagZh: '慢热渐佳',
      tagEn: 'Slow Warmup',
      headlineZh: `后程越做越顺（${pacing.earlyAccuracyPct}% → ${pacing.lateAccuracyPct}%），开局易丢分`,
      headlineEn: `Strong finish (${pacing.earlyAccuracyPct}% → ${pacing.lateAccuracyPct}%), shaky opening`,
      diagnosisZh: `前 1/3 正确率（${pacing.earlyAccuracyPct}%）明显低于后 1/3（${pacing.lateAccuracyPct}%），说明进入答题状态较慢，前几题容易因紧张或未热身而失手。`,
      diagnosisEn: `Your opening third (${pacing.earlyAccuracyPct}%) trailed your final third (${pacing.lateAccuracyPct}%), indicating a slow entry into exam focus.`,
      actionTipZh: '开考前先花 3 分钟扫 2 道基础闪卡热身；交卷前务必回头重点复查前 3 题。',
      actionTipEn: 'Warm up with 2 easy flashcards before exams and always re-check your first 3 answers at the end.',
    };
  }

  return {
    chartId: 'pacing_pulse',
    tierId: 'steady_pacing',
    severity: 'healthy',
    tagZh: '稳健节奏型',
    tagEn: 'Steady Pacing',
    headlineZh: `全程节奏稳健（均 ${pacing.avgActualSec}s / 预算 ${pacing.avgEstimatedSec}s）`,
    headlineEn: `Balanced pacing throughout (${pacing.avgActualSec}s avg vs ${pacing.avgEstimatedSec}s budget)`,
    diagnosisZh: `前/中/后三段正确率保持平稳（${pacing.earlyAccuracyPct}% → ${pacing.midAccuracyPct}% → ${pacing.lateAccuracyPct}%），且没有出现死磕黑洞题，考场时间分配非常健康。`,
    diagnosisEn: `Accuracy held steady across all three thirds (${pacing.earlyAccuracyPct}% → ${pacing.midAccuracyPct}% → ${pacing.lateAccuracyPct}%) with zero time-sink traps.`,
    actionTipZh: '维持当前时间分配策略，把富余时间用于复核标记了“犹豫”的题目即可。',
    actionTipEn: 'Keep this pacing rhythm and direct spare minutes strictly to flagged or hesitant items.',
  };
}

/** 6. Confidence & Habits Panel (`habits_certainty`) */
export function routeHabitsCertaintyInsight(
  facts: readonly QuestionDiagnosticFact[],
  confidence: ConfidenceCalibrationDiagnostic,
  elimination: EliminationAuditSummary,
  answerChange: AnswerChangeAuditDiagnostic,
  scorePct: number,
  trueMasteryPct: number,
): ChartInsightResult {
  if (facts.length === 0) {
    return {
      chartId: 'habits_certainty',
      tierId: 'small_sample',
      severity: 'info',
      tagZh: '暂无行为样本',
      tagEn: 'No Habit Data',
      headlineZh: '当前筛选下暂无作答过程行为记录',
      headlineEn: 'No process-habit signals in the active slice',
      diagnosisZh: '清空筛选后可汇总查看审题把握度、排除法准确度与改答案盈亏情况。',
      diagnosisEn: 'Clear filters to inspect confidence calibration, option elimination, and answer revisions.',
      actionTipZh: '答题时善用排除划线与把握度标记，系统会自动帮你复盘做题习惯。',
      actionTipEn: 'Use option strike-through and confidence markers while practicing to track exam habits.',
    };
  }

  // 1) Eliminated correct option >= 1
  if (elimination.eliminatedCorrectCount > 0) {
    const firstId = elimination.eliminatedCorrectQuestionIds[0];
    const firstFact = facts.find((f) => f.questionId === firstId);
    const qLabel = firstFact ? `Q${firstFact.index + 1}` : '#1';
    return {
      chartId: 'habits_certainty',
      tierId: 'eliminated_correct',
      severity: 'critical',
      tagZh: '误排正解',
      tagEn: 'Crossed Out Right Answer',
      headlineZh: `有 ${elimination.eliminatedCorrectCount} 道题亲手把正确答案划掉了`,
      headlineEn: `You crossed out the correct option on ${elimination.eliminatedCorrectCount} question(s)`,
      diagnosisZh: `在 ${qLabel} 等题中，你用排除法主动划掉了正确选项。这往往比“不会做”更危险——说明对某条核心判据存在反向误解。`,
      diagnosisEn: `On ${qLabel} and similar items, elimination removed the right answer—signaling a reversed rule or misconception rather than mere forgetting.`,
      actionTipZh: '立刻回看这几道误排题，写下“当初为什么觉得它是错的”，把反向误区连根拔除。',
      actionTipEn: 'Review each crossed-out item and write one sentence explaining why your elimination rule misfired.',
      cta: {
        labelZh: `筛出 ${elimination.eliminatedCorrectCount} 道误排题`,
        labelEn: `Filter ${elimination.eliminatedCorrectCount} Item(s)`,
        kind: 'filter_eliminated',
      },
    };
  }

  // 2) Overconfident blindspots (sure + wrong >= 1)
  if (confidence.highRiskBlindspots.length > 0) {
    const firstId = confidence.highRiskBlindspots[0];
    const firstFact = facts.find((f) => f.questionId === firstId);
    const qLabel = firstFact ? `Q${firstFact.index + 1}` : '#1';
    return {
      chartId: 'habits_certainty',
      tierId: 'overconfident_blindspot',
      severity: 'critical',
      tagZh: '高自信失手',
      tagEn: 'Overconfident Miss',
      headlineZh: `${confidence.highRiskBlindspots.length} 道“很有把握”的题反而做错了`,
      headlineEn: `${confidence.highRiskBlindspots.length} high-confidence answer(s) turned out wrong`,
      diagnosisZh: `${qLabel} 等题你在作答时非常笃定却失分了。高自信失误最容易在正式考场反复重演，因为大脑会自动跳过对这类题的复查。`,
      diagnosisEn: `You felt certain on ${qLabel} yet missed it. High-confidence errors repeat most often on real exams because you rarely double-check them.`,
      actionTipZh: '将这几道题制成反例对比闪卡（正面写易错直觉，背面写反例条件），打破思维定势。',
      actionTipEn: 'Turn these into contrast flashcards (trap intuition on front, counterexample on back) to break the reflex.',
      cta: firstFact
        ? {
            labelZh: `查看高自信失手题 ${qLabel}`,
            labelEn: `Inspect ${qLabel}`,
            kind: 'open_question',
            payload: firstFact.questionId,
          }
        : undefined,
    };
  }

  // 3) Answer revision rightToWrong > wrongToRight
  if (answerChange.rightToWrong > answerChange.wrongToRight && answerChange.rightToWrong > 0) {
    return {
      chartId: 'habits_certainty',
      tierId: 'wrong_answer_change',
      severity: 'warning',
      tagZh: '过度怀疑改错',
      tagEn: 'Second-Guessing Loss',
      headlineZh: `改答案净亏：由对改错 ${answerChange.rightToWrong} 次 > 改对 ${answerChange.wrongToRight} 次`,
      headlineEn: `Answer edits lost marks: ${answerChange.rightToWrong} right→wrong vs ${answerChange.wrongToRight} wrong→right`,
      diagnosisZh: `你在 ${answerChange.questionsChanged} 道题上改动了答案，结果大多把原本的第一直觉正解改丢了，属于考场过度自我怀疑的典型表现。`,
      diagnosisEn: `Across ${answerChange.questionsChanged} revised items, switching away from your first pick cost more points than it saved.`,
      actionTipZh: '立一条考场铁律：除非找到明确反例或算错步骤，否则绝不凭“感觉不太对”推翻第一选项。',
      actionTipEn: 'Adopt a strict rule: never override your first pick unless you spot a concrete flaw or calculation error.',
    };
  }

  // 4) Lucky guess inflation >= 15% of questions
  const luckyCount = confidence.luckyGuesses.length;
  const luckySharePct = facts.length > 0 ? Math.round((luckyCount / facts.length) * 100) : 0;
  const inflationGap = Math.max(0, scorePct - trueMasteryPct);
  const inflationGapStr = formatCleanDecimal(inflationGap);
  if (luckyCount > 0 && (luckySharePct >= 15 || inflationGap >= 12)) {
    return {
      chartId: 'habits_certainty',
      tierId: 'lucky_guess_inflation',
      severity: 'warning',
      tagZh: '蒙对虚高',
      tagEn: 'Guess Inflation',
      headlineZh: `有 ${luckyCount} 题属于蒙对，真实掌握比卷面低 ${inflationGapStr}%`,
      headlineEn: `${luckyCount} lucky guess(es) inflate score by ${inflationGapStr}% above real mastery`,
      diagnosisZh: `卷面得分率 ${scorePct}%，但剔除把握极低的蒙对项后稳妥掌握仅 ${trueMasteryPct}%（蒙对占比 ${luckySharePct}%）。换一套选项排列就可能翻车。`,
      diagnosisEn: `Paper score is ${scorePct}%, but excluding low-confidence guesses leaves ${trueMasteryPct}% solid mastery (${luckySharePct}% guessed)—fragile on a retest.`,
      actionTipZh: '不要因为标绿就跳过这几题，把蒙对题当成错题一样看懂每个干扰项为什么错。',
      actionTipEn: 'Treat guessed-right items like misses: verify why every distractor is wrong before moving on.',
      cta: {
        labelZh: `查看首道蒙对题`,
        labelEn: 'Inspect Guessed Item',
        kind: 'open_question',
        payload: confidence.luckyGuesses[0],
      },
    };
  }

  return {
    chartId: 'habits_certainty',
    tierId: 'healthy_habits',
    severity: 'healthy',
    tagZh: '习惯健康稳健',
    tagEn: 'Sound Exam Habits',
    headlineZh: '审题把握度准确，无误排正解或盲目改错',
    headlineEn: 'Well-calibrated certainty with no costly elimination or second-guessing traps',
    diagnosisZh: `卷面得分 ${scorePct}% 与稳妥掌握 ${trueMasteryPct}% 贴合紧密，${answerChange.wrongToRight > 0 ? `且改答案净赚 ${answerChange.wrongToRight - answerChange.rightToWrong} 题，` : ''}整体应试策略成熟。`,
    diagnosisEn: `Paper score (${scorePct}%) tracks real mastery (${trueMasteryPct}%) closely${answerChange.wrongToRight > 0 ? `, with answer edits netting +${answerChange.wrongToRight - answerChange.rightToWrong} gain` : ''}.`,
    actionTipZh: '保持当前“有据才改、善用排除”的答题习惯，把精力聚焦在知识内容本身。',
    actionTipEn: 'Maintain this evidence-based exam discipline and invest study energy into content depth.',
  };
}

// ---------------------------------------------------------------------------
// PART B: 7 Global Learning Analytics Charts
// ---------------------------------------------------------------------------

/** 7. Activity Heatmap (`activity_heatmap`) */
export function routeActivityHeatmapInsight(
  days: readonly HeatmapDayItem[],
  currentStreakDays: number,
  longestStreakDays: number,
): ChartInsightResult {
  const activeDays = days.filter((d) => d.totalActivity > 0);
  if (activeDays.length < 3) {
    return {
      chartId: 'activity_heatmap',
      tierId: 'cold_start',
      severity: 'info',
      tagZh: '刚起步阶段',
      tagEn: 'Getting Started',
      headlineZh: `累计活跃 ${activeDays.length} 天，先建立每天 10 分钟小节律`,
      headlineEn: `${activeDays.length} active day(s) so far—build a 10-minute daily rhythm first`,
      diagnosisZh: '近期学习记录还较少，短期内不用追求单日大负荷，先把“每天打开练一点”的惯性跑起来最关键。',
      diagnosisEn: 'Activity history is still fresh. Consistency beats volume early on—focus on showing up briefly every day.',
      actionTipZh: '设定每天固定时段完成 5–10 张闪卡，连续打卡 3 天就能看到稳定曲线。',
      actionTipEn: 'Pick one fixed daily slot for 5–10 flashcards to lock in a 3-day starter streak.',
      cta: {
        labelZh: '刷几张闪卡热身',
        labelEn: 'Do a Quick Card Set',
        kind: 'jump_flashcards',
      },
    };
  }

  const recent30 = days.slice(-30);
  const recent30Total = recent30.reduce((s, d) => s + d.totalActivity, 0);
  const top3Sum = [...recent30]
    .sort((a, b) => b.totalActivity - a.totalActivity)
    .slice(0, 3)
    .reduce((s, d) => s + d.totalActivity, 0);
  const top3RatioPct = recent30Total > 0 ? Math.round((top3Sum / recent30Total) * 100) : 0;
  const active30Count = recent30.filter((d) => d.totalActivity > 0).length;

  // Count trailing consecutive zero days
  let trailingGap = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].totalActivity > 0) break;
    trailingGap++;
  }

  if (recent30Total >= 12 && top3RatioPct >= 65) {
    return {
      chartId: 'activity_heatmap',
      tierId: 'cram_burst',
      severity: 'warning',
      tagZh: '集中突击型',
      tagEn: 'Cramming Bursts',
      headlineZh: `近 30 天有 ${top3RatioPct}% 的学习量挤在短短 3 天里`,
      headlineEn: `${top3RatioPct}% of your last 30 days' work happened in just 3 days`,
      diagnosisZh: `近 30 天共活跃 ${active30Count} 天，但负荷呈“脉冲式突击”。大脑在单日突击后 48 小时内遗忘极快，同样的总时长拆散到多天记住的量会翻倍。`,
      diagnosisEn: `Active ${active30Count} days in the last month, heavily bunched into spikes. Splitting the same hours across more days dramatically improves long-term recall.`,
      actionTipZh: '把一次 2 小时突击拆成连续 4 天每天 25 分钟，给记忆留出睡眠巩固窗口。',
      actionTipEn: 'Split a 2-hour cram session into four 25-minute days so sleep consolidation does the heavy lifting.',
    };
  }

  if (trailingGap >= 4 && currentStreakDays === 0) {
    return {
      chartId: 'activity_heatmap',
      tierId: 'streak_gap_alert',
      severity: 'warning',
      tagZh: '中断提醒',
      tagEn: 'Streak Gap',
      headlineZh: `已连续 ${trailingGap} 天未记录学习，尽快轻重启防遗忘滑坡`,
      headlineEn: `${trailingGap} days since your last session—restart light to stop decay`,
      diagnosisZh: `你曾保持过最长 ${longestStreakDays} 天连续记录，现在已停档 ${trailingGap} 天；中断超过 4 天后到期卡片容易迅速滚雪球。`,
      diagnosisEn: `Your best streak was ${longestStreakDays} days, and ${trailingGap} idle days allow due cards to snowball quickly.`,
      actionTipZh: '今天不必一次清完所有欠账，先花 5 分钟清掉 10 张高优到期卡把节奏接上。',
      actionTipEn: 'Don’t try to clear everything at once—knock out 10 priority cards in 5 minutes to restart momentum.',
      cta: {
        labelZh: '立刻重启今日复习',
        labelEn: 'Restart Today’s Review',
        kind: 'jump_flashcards',
      },
    };
  }

  return {
    chartId: 'activity_heatmap',
    tierId: 'steady_spacing',
    severity: 'healthy',
    tagZh: '间隔稳健',
    tagEn: 'Steady Spacing',
    headlineZh: `学习分布均匀（当前连续 ${currentStreakDays} 天 · 近 30 天活跃 ${active30Count} 天）`,
    headlineEn: `Well-spaced rhythm (${currentStreakDays}-day streak · ${active30Count} active days this month)`,
    diagnosisZh: `近 30 天最高 3 天仅占 ${top3RatioPct}%，没有出现过度突击或长期断档，这是最省力且最利于长期记忆固化的节奏。`,
    diagnosisEn: `Your busiest 3 days represent only ${top3RatioPct}% of monthly volume—consistent spacing without cramming spikes.`,
    actionTipZh: '继续保持这种细水长流的分散练习，考前只需微调复习密度即可从容应对。',
    actionTipEn: 'Keep this low-stress spaced rhythm; you will only need light tuning before exams.',
  };
}

/** 8. 30-Day Review Workload Forecast (`forecast_30d`) */
export function routeForecast30dInsight(
  forecast30d: readonly ForecastDayItem[],
  peakDay: ForecastDayItem,
  dailyCapacity = 20,
): ChartInsightResult {
  const total30 = forecast30d.reduce((s, d) => s + d.totalDue, 0);
  if (forecast30d.length === 0 || total30 === 0) {
    return {
      chartId: 'forecast_30d',
      tierId: 'light_capacity',
      severity: 'info',
      tagZh: '负荷极轻',
      tagEn: 'Light Queue',
      headlineZh: '未来 30 天暂无积压复习任务，可从容添加新卡',
      headlineEn: 'No upcoming review backlog over the next 30 days',
      diagnosisZh: '当前预测队列为空，说明还没有进入间隔循环的复习卡片，可放心地从讲义重点开始第一轮抽认卡学习。',
      diagnosisEn: 'Your forecast queue is clear—no cards are scheduled yet, so you have full headroom to begin new cards.',
      actionTipZh: '从最重要的一章开始激活 10–15 张新卡，系统会自动错峰排布后续复习日。',
      actionTipEn: 'Start 10–15 cards from your top-priority chapter to build a balanced review schedule.',
      cta: {
        labelZh: '去开启闪卡学习',
        labelEn: 'Start Flashcards',
        kind: 'jump_flashcards',
      },
    };
  }

  const next3 = forecast30d.slice(0, 3);
  const next3Peak = next3.reduce((m, d) => (d.totalDue > m.totalDue ? d : m), next3[0]);
  const todayDue = forecast30d[0]?.totalDue ?? 0;
  const next7 = forecast30d.slice(0, 7);
  const next7Total = next7.reduce((s, d) => s + d.totalDue, 0);
  const next7Avg = next7Total / Math.max(1, next7.length);
  const avg30 = total30 / Math.max(1, forecast30d.length);

  if (todayDue >= 35 || next3Peak.totalDue >= 45 || next3Peak.totalDue > dailyCapacity * 1.6) {
    return {
      chartId: 'forecast_30d',
      tierId: 'near_term_overload',
      severity: 'critical',
      tagZh: '近期爆仓预警',
      tagEn: 'Near-Term Overload',
      headlineZh: `未来 3 天峰值达 ${next3Peak.totalDue} 张（今日待复 ${todayDue} 张）`,
      headlineEn: `Near-term surge hits ${next3Peak.totalDue} cards (${todayDue} due today)`,
      diagnosisZh: `${next3Peak.date.slice(5)} 预计将迎来 ${next3Peak.totalDue} 张集中到期（超出日容量线 ${dailyCapacity} 张），如果同时继续猛加新卡，极易形成越攒越多的复习雪球。`,
      diagnosisEn: `${next3Peak.date.slice(5)} peaks at ${next3Peak.totalDue} due cards (above your ${dailyCapacity}-card target). Adding new cards now risks snowballing the backlog.`,
      actionTipZh: '未来 2 天暂时把「每日新卡上限」调低至 0–5 张，优先清掉优先强化与重学卡。',
      actionTipEn: 'Temporarily lower daily new cards to 0–5 for 2 days and clear priority and relearning cards first.',
      cta: {
        labelZh: '立刻削峰清卡',
        labelEn: 'Trim Queue Now',
        kind: 'jump_flashcards',
      },
    };
  }

  if (peakDay.totalDue >= 18 && avg30 > 0 && peakDay.totalDue >= avg30 * 2.2) {
    const spikeRatioStr = formatCleanDecimal(peakDay.totalDue / avg30);
    return {
      chartId: 'forecast_30d',
      tierId: 'spike_day_ahead',
      severity: 'warning',
      tagZh: '峰值日错峰',
      tagEn: 'Upcoming Spike',
      headlineZh: `${peakDay.date.slice(5)} 将出现 ${peakDay.totalDue} 张小高峰（日均的 ${spikeRatioStr} 倍）`,
      headlineEn: `${peakDay.date.slice(5)} spikes to ${peakDay.totalDue} cards (${spikeRatioStr}× avg)`,
      diagnosisZh: `未来 7 天合计 ${next7Total} 张整体可控，但 ${peakDay.date.slice(5)} 单日扎堆到期偏多，通常是因为某一天集中学了一大批新卡。`,
      diagnosisEn: `Next 7 days total ${next7Total} cards, but ${peakDay.date.slice(5)} clusters tightly—usually echoing a heavy earlier new-card batch.`,
      actionTipZh: '可在复习设置里勾选「提前拉取高优卡」，提前 1–2 天分摊掉峰值日的一部分压力。',
      actionTipEn: 'Enable early priority pull-ahead in review settings to smooth out that spike 1–2 days early.',
    };
  }

  if (next7Avg < 8) {
    return {
      chartId: 'forecast_30d',
      tierId: 'light_capacity',
      severity: 'opportunity',
      tagZh: '余量充裕',
      tagEn: 'Plenty of Capacity',
      headlineZh: `未来 7 天日均仅 ${Math.round(next7Avg)} 张（共 ${next7Total} 张），有余力提速`,
      headlineEn: `Only ~${Math.round(next7Avg)} cards/day over the next 7 days (${next7Total} total)`,
      diagnosisZh: `近期复习负荷远低于每日容量线（${dailyCapacity} 张），峰值日也仅 ${peakDay.totalDue} 张，当前时间预算非常宽裕。`,
      diagnosisEn: `Workload sits well below your ${dailyCapacity}-card daily budget (peak ${peakDay.totalDue}), leaving comfortable room.`,
      actionTipZh: '若临近测验或还有未学章节，可适度把每日新卡上限提高 5–10 张加快推进。',
      actionTipEn: 'If exams are approaching, safely raise your daily new-card cap by 5–10 to accelerate coverage.',
    };
  }

  return {
    chartId: 'forecast_30d',
    tierId: 'balanced_load',
    severity: 'healthy',
    tagZh: '负荷均衡',
    tagEn: 'Balanced Load',
    headlineZh: `未来 7 天共 ${next7Total} 张，峰值 ${peakDay.totalDue} 张走势平稳`,
    headlineEn: `Smooth 7-day load (${next7Total} cards; peak ${peakDay.totalDue})`,
    diagnosisZh: `未来 30 天复习曲线平缓过渡，峰值日（${peakDay.date.slice(5)}）控制在舒适容量范围内，不会打乱日常课程安排。`,
    diagnosisEn: `Your 30-day review curve stays smooth with the peak on ${peakDay.date.slice(5)} well within daily capacity.`,
    actionTipZh: '维持现有每日新卡配额与复习节奏即可稳步推进。',
    actionTipEn: 'Keep your current daily new-card cap and review rhythm.',
  };
}

/** 9. Memory Retention Line (`retention_line`) */
export function routeRetentionLineInsight(
  retentionWeekly: readonly RetentionWeekItem[],
  retrievabilityHistogram: readonly HistogramBucket[],
  retentionSource: 'actual' | 'estimated' | 'none',
  retentionDisplayPct: number | null,
  targetRetentionPct = 90,
): ChartInsightResult {
  const reviewedTotal = retentionWeekly.reduce((s, w) => s + w.reviewed, 0);
  const estCards = retrievabilityHistogram.reduce((s, b) => s + b.count, 0);

  if (retentionSource !== 'actual' || reviewedTotal < 5 || retentionDisplayPct === null) {
    const estPctStr = retentionDisplayPct !== null ? formatCleanDecimal(retentionDisplayPct) : null;
    return {
      chartId: 'retention_line',
      tierId: 'estimated_cold',
      severity: 'info',
      tagZh: '模型估算期',
      tagEn: 'Estimated Baseline',
      headlineZh:
        estPctStr !== null
          ? `暂无足够实测记录，当前估算记住率为 ${estPctStr}%`
          : '尚无足够复习日志，完成几轮抽认卡后将呈现真实留存曲线',
      headlineEn:
        estPctStr !== null
          ? `Too few review logs yet—estimated recall sits around ${estPctStr}%`
          : 'Complete a few review sessions to plot your real recall curve',
      diagnosisZh:
        estCards > 0
          ? `目前已覆盖 ${estCards} 张已学卡的预计记住概率分布，但近 12 周实测样本仅 ${reviewedTotal} 次，待多练几轮后曲线会切换为你的真实回忆率。`
          : '尚未积累有效复习日志，系统将在你完成多天复习评级后自动绘出周度真实回忆趋势。',
      diagnosisEn:
        estCards > 0
          ? `Showing estimated recall across ${estCards} studied cards (${reviewedTotal} recent logs). A few more sessions will switch this to measured recall.`
          : 'No real review logs yet; weekly measured recall will populate automatically after several sessions.',
      actionTipZh: '打分时如实区分“忘了”与“勉强想起”，不要为了好看一律点良好，这样间隔排期才越用越准。',
      actionTipEn: 'Grade honestly between "Again" and "Hard" rather than clicking Good by habit—accurate grading sharpens spacing.',
    };
  }

  const retStr = formatCleanDecimal(retentionDisplayPct);
  const targetStr = formatCleanDecimal(targetRetentionPct);
  const diff = retentionDisplayPct - targetRetentionPct;
  const absDiffStr = formatCleanDecimal(Math.abs(diff));
  if (retentionDisplayPct < 80) {
    return {
      chartId: 'retention_line',
      tierId: 'retention_low',
      severity: 'critical',
      tagZh: '遗忘偏快',
      tagEn: 'Low Retention',
      headlineZh: `实测记住率 ${retStr}%，低于 ${targetStr}% 目标 ${absDiffStr}%`,
      headlineEn: `Measured recall is ${retStr}%, ${absDiffStr}% below your ${targetStr}% goal`,
      diagnosisZh: `近 12 周共实测 ${reviewedTotal} 次，回忆成功率偏低，说明要么一次塞入太多大段复杂卡片，要么复习间隔拉得偏长导致反复忘光重背。`,
      diagnosisEn: `Across ${reviewedTotal} logged reviews, recall lags your target—usually caused by oversized cards or intervals stretching faster than understanding.`,
      actionTipZh: '把容易反复忘的长卡片拆成“一卡一问”，或在设置中适度提高目标记住率并减少每日新卡。',
      actionTipEn: 'Split dense cards into one atomic prompt each, or slightly tighten target retention while trimming new cards.',
    };
  }

  if (retentionDisplayPct > 95) {
    return {
      chartId: 'retention_line',
      tierId: 'over_reviewing',
      severity: 'opportunity',
      tagZh: '复习略过勤',
      tagEn: 'Over-Reviewing',
      headlineZh: `记住率高达 ${retStr}%，其实可以适当拉长间隔省时间`,
      headlineEn: `Recall is ${retStr}%—you can stretch intervals and save time`,
      diagnosisZh: `你的记忆非常牢固（高出 ${targetStr}% 目标线 ${absDiffStr}%），但超过 95% 往往意味着在已经很熟的卡片上投入了过多重复刷卡时间。`,
      diagnosisEn: `Your memory is rock solid (+${absDiffStr}% over your ${targetStr}% target), which also means extra time is going into cards you already know well.`,
      actionTipZh: '可在复习设置中把目标记住率微调至 88%–90%，能省下 20%–30% 刷卡耗时用来攻克难题。',
      actionTipEn: 'Trimming target retention to 88–90% in settings can cut review volume by 20–30% without hurting exam scores.',
    };
  }

  return {
    chartId: 'retention_line',
    tierId: 'golden_zone',
    severity: 'healthy',
    tagZh: '黄金性价比区',
    tagEn: 'Optimal Zone',
    headlineZh: `实测记住率 ${retStr}%，正落在 85%–94% 黄金高效区间`,
    headlineEn: `Measured recall at ${retStr}%—right inside the 85–94% sweet spot`,
    diagnosisZh: `基于 ${reviewedTotal} 次真实复习统计，既保证了高掌握度，又刚好在“快忘未忘”时触发提取强化，单位时间记忆产出最高。`,
    diagnosisEn: `Across ${reviewedTotal} reviews, you are retrieving right before forgetting—maximizing retention per minute spent.`,
    actionTipZh: '当前复习节奏参数非常匹配你的记忆曲线，无需折腾设置，保持即可。',
    actionTipEn: 'Your spacing settings fit your memory curve well—keep going without tweaking parameters.',
  };
}

/** 10. Memory Stability Histogram & Stubborn Cards (`stability_histogram`) */
export function routeStabilityHistogramInsight(
  stabilityHistogram: readonly HistogramBucket[],
  highLapseCards: readonly HighLapseCardItem[],
): ChartInsightResult {
  const totalCards = stabilityHistogram.reduce((s, b) => s + b.count, 0);
  if (totalCards === 0) {
    return {
      chartId: 'stability_histogram',
      tierId: 'building_stage',
      severity: 'info',
      tagZh: '等待积累',
      tagEn: 'Building Stage',
      headlineZh: '开始复习闪卡后，这里会按记忆牢固程度自动分组',
      headlineEn: 'Cards group by memory durability once you start reviewing',
      diagnosisZh: '系统会统计每张卡目前能稳稳记住多少天，并把反复忘掉的顽固卡自动拎出来方便重点拆解。',
      diagnosisEn: 'As you review, each card’s durability in days grows here and repeatedly forgotten cards surface automatically.',
      actionTipZh: '先完成第一批闪卡学习，建立初始记忆基线。',
      actionTipEn: 'Complete your first flashcard batch to establish a baseline.',
    };
  }

  const stubborn3Plus = highLapseCards.filter((c) => c.lapses >= 3);
  if (stubborn3Plus.length >= 2) {
    const worst = [...stubborn3Plus].sort((a, b) => b.lapses - a.lapses)[0];
    return {
      chartId: 'stability_histogram',
      tierId: 'leech_cluster',
      severity: 'critical',
      tagZh: '顽固硬骨头',
      tagEn: 'Stubborn Cards',
      headlineZh: `发现 ${stubborn3Plus.length} 张反复遗忘 ≥3 次的硬骨头卡`,
      headlineEn: `${stubborn3Plus.length} stubborn cards forgotten 3+ times need restructuring`,
      diagnosisZh: `其中「${worst.title}」已累计遗忘 ${worst.lapses} 次。同一张卡连忘 3 次以上，靠机械重复很难记住，通常是因为概念没理解透或题面信息塞得太满。`,
      diagnosisEn: `"${worst.title}" has been forgotten ${worst.lapses} times. Repeating a card 3+ times without fixing it rarely works—the prompt is usually overloaded or unanchored.`,
      actionTipZh: '点击下方常忘卡片打开原知识卡：加一句生活类比口诀，或把长卡片一拆为二。',
      actionTipEn: 'Click the top stubborn card below to add a personal mnemonic or split it into two simpler prompts.',
      cta: {
        labelZh: '拆解头号顽固卡',
        labelEn: 'Open Hardest Concept',
        kind: 'open_concept',
        payload: worst.conceptId,
      },
    };
  }

  // Short-term buckets: indices 0, 1, 2 (New, <1d, 1-3d)
  const shortTermCount = stabilityHistogram.slice(0, 3).reduce((s, b) => s + b.count, 0);
  const shortTermPct = Math.round((shortTermCount / totalCards) * 100);
  // Long-term buckets: last 2 (>= 14d or >= 21d)
  const matureCount = stabilityHistogram.slice(-2).reduce((s, b) => s + b.count, 0);
  const maturePct = Math.round((matureCount / totalCards) * 100);

  if (shortTermPct >= 65) {
    return {
      chartId: 'stability_histogram',
      tierId: 'short_term_pileup',
      severity: 'warning',
      tagZh: '短期堆积',
      tagEn: 'Short-Term Heavy',
      headlineZh: `${shortTermPct}% 的卡片还停留在 3 天内短期记忆区`,
      headlineEn: `${shortTermPct}% of cards are still in short-term (<3d) memory`,
      diagnosisZh: `共 ${totalCards} 张卡中，有 ${shortTermCount} 张尚未跨过 3 天巩固门槛。此时切忌盲目扩增新卡，否则短期卡会挤占所有复习精力。`,
      diagnosisEn: `${shortTermCount} of ${totalCards} cards haven’t crossed the 3-day durability mark yet—adding too many new cards now will crowd out consolidation.`,
      actionTipZh: '接下来 3–4 天以巩固现有卡片为主，等一半以上卡片跃迁到 7 天+ 再恢复新增节奏。',
      actionTipEn: 'Prioritize consolidating existing cards for 3–4 days until more graduate past 7 days.',
    };
  }

  if (maturePct >= 40) {
    return {
      chartId: 'stability_histogram',
      tierId: 'maturing_memory',
      severity: 'healthy',
      tagZh: '长时固化良好',
      tagEn: 'Maturing Memory',
      headlineZh: `已有 ${maturePct}%（${matureCount} 张）卡片进入长时牢固记忆`,
      headlineEn: `${maturePct}% (${matureCount} cards) have graduated into durable long-term memory`,
      diagnosisZh: `记忆分布正向右侧高牢固度区间健康迁移${highLapseCards.length > 0 ? `，仅剩 ${highLapseCards.length} 张次高频遗忘卡需顺手打磨` : '，且暂无顽固干扰卡'}。`,
      diagnosisEn: `Your deck is maturing smoothly to the right${highLapseCards.length > 0 ? `, with just ${highLapseCards.length} occasional slip card(s) to polish` : ' with zero stubborn cards'}.`,
      actionTipZh: '长时区卡片几乎不占日常耗时，可以把主要精力放心投入新章节或综合刷题。',
      actionTipEn: 'Durable cards cost almost no daily effort—invest your free time in new chapters or practice exams.',
    };
  }

  return {
    chartId: 'stability_histogram',
    tierId: 'building_stage',
    severity: 'opportunity',
    tagZh: '稳步过渡中',
    tagEn: 'Consolidating',
    headlineZh: `卡片正从短期向长期稳步过渡（长期占比 ${maturePct}%）`,
    headlineEn: `Cards are steadily graduating to long-term memory (${maturePct}% mature)`,
    diagnosisZh: `共 ${totalCards} 张记忆卡分布相对均衡，短期区占 ${shortTermPct}%、长时区占 ${maturePct}%，随着再完成 1–2 轮间隔复习，右移趋势会更明显。`,
    diagnosisEn: `Across ${totalCards} cards, ${shortTermPct}% are short-term and ${maturePct}% are long-term—one or two more cycles will lock them in.`,
    actionTipZh: '按时清掉每日到期卡即可自然推动卡片跨过 14 天稳定线。',
    actionTipEn: 'Clearing daily due cards on schedule will steadily push these past the 14-day stability threshold.',
  };
}

/** 11. Module Mastery Distribution (`module_mastery`) */
export function routeModuleMasteryInsight(
  moduleMastery: readonly ModuleMasteryItem[],
): ChartInsightResult {
  const totalConcepts = moduleMastery.reduce((s, m) => s + m.total, 0);
  if (moduleMastery.length === 0 || totalConcepts === 0) {
    return {
      chartId: 'module_mastery',
      tierId: 'mostly_unassessed',
      severity: 'info',
      tagZh: '暂无章节数据',
      tagEn: 'No Modules Yet',
      headlineZh: '加载课程讲义后即可按章节追踪掌握进度',
      headlineEn: 'Load course modules to track per-chapter mastery',
      diagnosisZh: '本图表按章节汇总 1–5 分掌握度分布，帮助你一眼找出整门课最薄弱的短板章节。',
      diagnosisEn: 'This view rolls up 1–5 mastery ratings per chapter so bottlenecks stand out immediately.',
      actionTipZh: '打开讲义章节开始阅读并随手标记掌握程度。',
      actionTipEn: 'Open a chapter and rate concepts as you study.',
    };
  }

  const totalUnassessed = moduleMastery.reduce((s, m) => s + m.unassessed, 0);
  const unassessedPct = Math.round((totalUnassessed / totalConcepts) * 100);
  const totalProficient = moduleMastery.reduce((s, m) => s + m.levels[4] + m.levels[5], 0);
  const overallProficientPct = Math.round((totalProficient / totalConcepts) * 100);

  if (unassessedPct >= 60) {
    const firstUnrated = [...moduleMastery].sort((a, b) => b.unassessed - a.unassessed)[0];
    return {
      chartId: 'module_mastery',
      tierId: 'mostly_unassessed',
      severity: 'info',
      tagZh: '大量待自评',
      tagEn: 'Mostly Unrated',
      headlineZh: `尚有 ${unassessedPct}%（${totalUnassessed} 个）知识点未评估掌握度`,
      headlineEn: `${unassessedPct}% (${totalUnassessed}) of concepts are still unrated`,
      diagnosisZh: `其中「${firstUnrated.titleZh}」还有 ${firstUnrated.unassessed} 个知识点空白。未打分时，系统无法精准区分“没学过”还是“已掌握”，会降低复习推荐效率。`,
      diagnosisEn: `"${firstUnrated.titleZh}" alone has ${firstUnrated.unassessed} unrated concept(s). Rating concepts unlocks accurate weak-spot routing.`,
      actionTipZh: '花 5 分钟快速通扫该章节标题与定义，随手点选 1–5 分建立课程全景掌握地图。',
      actionTipEn: 'Skim that chapter for 5 minutes and tap 1–5 ratings to light up your mastery map.',
      cta: {
        labelZh: '打开该章开始自评',
        labelEn: 'Open Chapter to Rate',
        kind: 'open_module',
        payload: firstUnrated.moduleId,
      },
    };
  }

  const weakest = [...moduleMastery].sort((a, b) => a.proficientPct - b.proficientPct)[0];
  if (moduleMastery.length >= 2 && overallProficientPct - weakest.proficientPct >= 25) {
    const gap = overallProficientPct - weakest.proficientPct;
    return {
      chartId: 'module_mastery',
      tierId: 'bottleneck_unit',
      severity: 'warning',
      tagZh: '短板章节',
      tagEn: 'Bottleneck Chapter',
      headlineZh: `「${weakest.titleZh}」达标率仅 ${weakest.proficientPct}%，落后全课 ${gap}%`,
      headlineEn: `"${weakest.titleZh}" lags at ${weakest.proficientPct}% (${gap}% below course avg)`,
      diagnosisZh: `全课整体达标率 ${overallProficientPct}%，但该章明显掉队（4–5 分仅占 ${weakest.proficientPct}%，1–2 分薄弱项 ${weakest.levels[1] + weakest.levels[2]} 个），是典型的木桶短板。`,
      diagnosisEn: `Course average is ${overallProficientPct}%, while this chapter sits at ${weakest.proficientPct}% with ${weakest.levels[1] + weakest.levels[2]} weak concepts—your clearest bottleneck.`,
      actionTipZh: '直接点击该章节行进入讲义，筛选“薄弱(1–3分)”集中打通后再做本单元练习。',
      actionTipEn: 'Click that chapter row, filter to Weak (1–3) concepts, and clear them before running a chapter drill.',
      cta: {
        labelZh: '直达短板章节',
        labelEn: 'Open Weakest Chapter',
        kind: 'open_module',
        payload: weakest.moduleId,
      },
    };
  }

  if (overallProficientPct >= 80) {
    return {
      chartId: 'module_mastery',
      tierId: 'high_mastery',
      severity: 'healthy',
      tagZh: '全课扎实',
      tagEn: 'Strong Coverage',
      headlineZh: `全课达标率已达 ${overallProficientPct}%，各章节推进均衡`,
      headlineEn: `Course mastery reached ${overallProficientPct}% with solid chapter balance`,
      diagnosisZh: `共 ${moduleMastery.length} 个章节中，${totalProficient}/${totalConcepts} 个知识点已进入 4–5 分熟练区，知识骨架非常完整。`,
      diagnosisEn: `${totalProficient} of ${totalConcepts} concepts across ${moduleMastery.length} chapters are proficient (Lv4–5).`,
      actionTipZh: '接下来用全真综合模考替代按章复习，验证跨章节联合解题能力。',
      actionTipEn: 'Shift from chapter reviews to full mixed mock exams to verify cross-chapter integration.',
    };
  }

  return {
    chartId: 'module_mastery',
    tierId: 'steady_progress',
    severity: 'opportunity',
    tagZh: '稳步推进',
    tagEn: 'Steady Progress',
    headlineZh: `全课达标率 ${overallProficientPct}%，可优先提拉「${weakest.titleZh}」`,
    headlineEn: `Course mastery at ${overallProficientPct}%—lift "${weakest.titleZh}" next`,
    diagnosisZh: `各章节进度较为接近，当前偏低的「${weakest.titleZh}」（${weakest.proficientPct}%）还有 ${weakest.levels[1] + weakest.levels[2] + weakest.levels[3]} 个 1–3 分知识点待打磨。`,
    diagnosisEn: `Chapters are progressing evenly; "${weakest.titleZh}" (${weakest.proficientPct}%) has ${weakest.levels[1] + weakest.levels[2] + weakest.levels[3]} concepts at Lv1–3 to polish.`,
    actionTipZh: '点击该章节行把 3 分“模糊”项集中过一遍挖空回忆，很容易冲上 4 分熟练区。',
    actionTipEn: 'Open that chapter and run cloze recall on Lv3 shaky concepts to push them into Lv4 proficiency.',
    cta: {
      labelZh: '去巩固该章节',
      labelEn: 'Review Chapter',
      kind: 'open_module',
      payload: weakest.moduleId,
    },
  };
}

/** 12. Exam Trend & Thinking Depth (`exam_trend_bloom`) */
export function routeExamTrendBloomInsight(
  examTrend: readonly ExamTrendItem[],
  bloomStats: readonly BloomStatItem[],
): ChartInsightResult {
  const answeredDepths = bloomStats.filter((b) => b.answered > 0 && b.accuracyPct !== null);

  if (examTrend.length === 0 && answeredDepths.length === 0) {
    return {
      chartId: 'exam_trend_bloom',
      tierId: 'single_attempt',
      severity: 'info',
      tagZh: '等待首测',
      tagEn: 'No Attempts Yet',
      headlineZh: '完成首场模拟测验后，自动绘制得分走势与思维深度剖面',
      headlineEn: 'Complete your first mock exam to chart score trend and thinking depth',
      diagnosisZh: '这里会同时追踪你的历次得分曲线、蒙对占比，以及从「记忆辨识」到「综合分析」四个深度的正确率变化。',
      diagnosisEn: 'Tracks exam scores, guess rates, and accuracy from basic recall up to complex analysis.',
      actionTipZh: '学完 1–2 个章节后做一次限时小测，比被动多看两遍讲义更能暴露盲区。',
      actionTipEn: 'Take a timed quiz after 1–2 chapters—testing surfaces gaps far faster than re-reading.',
    };
  }

  // Check score regression if >= 2 attempts
  if (examTrend.length >= 2) {
    const latest = examTrend[examTrend.length - 1];
    const prev = examTrend[examTrend.length - 2];
    const delta = latest.scorePct - prev.scorePct;
    if (delta <= -10) {
      return {
        chartId: 'exam_trend_bloom',
        tierId: 'score_regression',
        severity: 'critical',
        tagZh: '近期成绩回落',
        tagEn: 'Score Dip',
        headlineZh: `最近一场（${latest.scorePct}%）较前次下降 ${Math.abs(delta)}%`,
        headlineEn: `Latest exam (${latest.scorePct}%) dipped ${Math.abs(delta)}% from the prior attempt`,
        diagnosisZh: `从「${prev.examTitle}」（${prev.scorePct}%）回落至「${latest.examTitle}」（${latest.scorePct}%）${latest.guessRatioPct >= 15 ? `，且蒙对率达 ${latest.guessRatioPct}%` : ''}。回落往往发生在进入新综合章节或久未复习旧章之后。`,
        diagnosisEn: `Dropped from ${prev.scorePct}% (${prev.examTitle}) to ${latest.scorePct}% (${latest.examTitle})${latest.guessRatioPct >= 15 ? ` with ${latest.guessRatioPct}% guessed` : ''}, often triggered by harder synthesis topics or stale recall.`,
        actionTipZh: '先打开本场考后诊断报告，优先清零其中标记的薄弱知识点与高频错题。',
        actionTipEn: 'Open this attempt’s diagnostic report and clear its top weak concepts before taking another full mock.',
      };
    }
  }

  // Higher-order thinking gap: (apply + analyze) <= (remember + understand) - 18%
  const lower = answeredDepths.filter((b) => b.level === 'remember' || b.level === 'understand');
  const higher = answeredDepths.filter((b) => b.level === 'apply' || b.level === 'analyze');
  const lowerTotal = lower.reduce((s, b) => s + b.answered, 0);
  const lowerCorrect = lower.reduce((s, b) => s + b.correct, 0);
  const higherTotal = higher.reduce((s, b) => s + b.answered, 0);
  const higherCorrect = higher.reduce((s, b) => s + b.correct, 0);

  if (lowerTotal >= 2 && higherTotal >= 2) {
    const lowerPct = Math.round((lowerCorrect / lowerTotal) * 100);
    const higherPct = Math.round((higherCorrect / higherTotal) * 100);
    const gap = lowerPct - higherPct;
    if (gap >= 18) {
      const worstHigher = [...higher].sort(
        (a, b) => (a.accuracyPct ?? 100) - (b.accuracyPct ?? 100),
      )[0];
      return {
        chartId: 'exam_trend_bloom',
        tierId: 'higher_order_gap',
        severity: 'warning',
        tagZh: '高阶应用断层',
        tagEn: 'Higher-Order Gap',
        headlineZh: `记忆理解很稳（${lowerPct}%），但应用分析骤降至 ${higherPct}%`,
        headlineEn: `Strong recall/understanding (${lowerPct}%), but application/analysis drops to ${higherPct}%`,
        diagnosisZh: `「${depthPlainZh(worstHigher.level)}」层正确率仅 ${worstHigher.accuracyPct}%（${worstHigher.correct}/${worstHigher.answered} 题），比基础记忆理解低了 ${gap} 个百分点。说明死记概念已经过关，缺的是变式拆解训练。`,
        diagnosisEn: `${depthPlainEn(worstHigher.level)} accuracy sits at ${worstHigher.accuracyPct}% (${worstHigher.correct}/${worstHigher.answered})—${gap} pts behind basic recall/comprehension.`,
        actionTipZh: '减少纯概念背诵，改为专门练“给新场景选方法 / 比较两方案取舍 / 自己造反例”的综合题。',
        actionTipEn: 'Cut back on rote review and drill scenario-based problems that ask you to choose methods, compare trade-offs, or build counterexamples.',
      };
    }
  }

  // Single attempt baseline
  if (examTrend.length === 1) {
    const only = examTrend[0];
    return {
      chartId: 'exam_trend_bloom',
      tierId: 'single_attempt',
      severity: 'info',
      tagZh: '首场基线已立',
      tagEn: 'Baseline Set',
      headlineZh: `已建立首场基线（${only.scorePct}%），再考 1 场即可观测提分斜率`,
      headlineEn: `First exam baseline set at ${only.scorePct}%—one more attempt unlocks trend tracking`,
      diagnosisZh: `首场「${only.examTitle}」得分 ${only.scorePct}%（蒙对占比 ${only.guessRatioPct}%），针对性订正错题后 3–5 天再做一次测试，最能检验真实增长。`,
      diagnosisEn: `Baseline "${only.examTitle}" scored ${only.scorePct}% (${only.guessRatioPct}% guessed). Retesting 3–5 days after targeted review will reveal true growth.`,
      actionTipZh: '先消化完首场暴露的薄弱点，再开启第二场模考对比进步幅度。',
      actionTipEn: 'Patch the weak spots from this baseline before running your second mock to measure real gains.',
    };
  }

  // Upward momentum >= +8%
  if (examTrend.length >= 2) {
    const latest = examTrend[examTrend.length - 1];
    const prev = examTrend[examTrend.length - 2];
    const delta = latest.scorePct - prev.scorePct;
    if (delta >= 8) {
      return {
        chartId: 'exam_trend_bloom',
        tierId: 'upward_momentum',
        severity: 'healthy',
        tagZh: '稳步爬坡',
        tagEn: 'Upward Momentum',
        headlineZh: `最近一场提升 +${delta}%（达 ${latest.scorePct}%），复习策略见效`,
        headlineEn: `Up +${delta}% to ${latest.scorePct}% on your latest exam—your study loop is working`,
        diagnosisZh: `对比前一次（${prev.scorePct}%），得分显著走高${latest.guessRatioPct <= prev.guessRatioPct ? '且蒙对率并未膨胀' : '（注意结合蒙对率巩固不稳项）'}，说明此前的错题订正与闪卡复习正在转化为考场实力。`,
        diagnosisEn: `Rose from ${prev.scorePct}% to ${latest.scorePct}%${latest.guessRatioPct <= prev.guessRatioPct ? ' without inflating guesswork' : ' (still double-check guessed answers)'}, confirming your review loop pays off.`,
        actionTipZh: '沿用当前“测验暴露盲区 → 错题/闪卡定向修补 → 复测”的闭环继续推进。',
        actionTipEn: 'Keep repeating this "Test → Targeted Fix → Retest" loop.',
      };
    }
  }

  const weakestDepth = [...answeredDepths].sort(
    (a, b) => (a.accuracyPct ?? 100) - (b.accuracyPct ?? 100),
  )[0];
  return {
    chartId: 'exam_trend_bloom',
    tierId: 'plateau_steady',
    severity: 'opportunity',
    tagZh: '平台稳态',
    tagEn: 'Steady Plateau',
    headlineZh: weakestDepth
      ? `历次发挥平稳，突破口在「${depthPlainZh(weakestDepth.level)}」层（${weakestDepth.accuracyPct}%）`
      : '历次模考成绩走势平稳',
    headlineEn: weakestDepth
      ? `Steady scores—next breakthrough sits in ${depthPlainEn(weakestDepth.level)} (${weakestDepth.accuracyPct}%)`
      : 'Mock exam performance is holding steady',
    diagnosisZh: weakestDepth
      ? `近期模考分数波动较小，四级思维深度中最弱项为「${depthPlainZh(weakestDepth.level)}」（${weakestDepth.correct}/${weakestDepth.answered} 题），专项攻克该层能帮你打破分数平台期。`
      : '历次模考发挥稳定，可适当挑战更高难度模拟卷检验上限。',
    diagnosisEn: weakestDepth
      ? `Scores are stable; ${depthPlainEn(weakestDepth.level)} (${weakestDepth.correct}/${weakestDepth.answered}) is your softest layer and key to breaking the plateau.`
      : 'Performance is consistent—consider raising difficulty to push your ceiling.',
    actionTipZh: '专门挑出该思维深度的错题做同类对比总结，提炼通用审题切入点。',
    actionTipEn: 'Compare missed items in that thinking tier side by side to generalize the entry strategy.',
  };
}

/** 13. Weakness & Friction Quadrant (`weakness_quadrant`) */
export function routeWeaknessQuadrantInsight(
  points: readonly ConceptQuadrantPoint[],
): ChartInsightResult {
  if (points.length === 0) {
    return {
      chartId: 'weakness_quadrant',
      tierId: 'unstarted_backlog',
      severity: 'info',
      tagZh: '暂无分布',
      tagEn: 'No Data Yet',
      headlineZh: '加载知识点并积累刷题/复习数据后自动定位四象限',
      headlineEn: 'Study and practice to map concepts across the four diagnostic quadrants',
      diagnosisZh: '系统会结合你的自评掌握度与错题/追问/遗忘阻力，帮你把知识点分成卡点、假熟练、未启动和稳固四类。',
      diagnosisEn: 'Combines mastery ratings with mistakes, AI questions, and forgets to separate stuck topics from solid ones.',
      actionTipZh: '点击任意气泡即可直接在右侧抽屉打开原知识卡复盘。',
      actionTipEn: 'Click any bubble to open its concept card directly in the side drawer.',
    };
  }

  const stuck = points
    .filter((p) => p.quadrant === 'stuck')
    .sort((a, b) => b.frictionScore - a.frictionScore || a.masteryScore - b.masteryScore);
  const masteredHot = points
    .filter((p) => p.quadrant === 'mastered_hot')
    .sort((a, b) => b.frictionScore - a.frictionScore);
  const unstarted = points.filter((p) => p.quadrant === 'unstarted');
  const solid = points.filter((p) => p.quadrant === 'solid');

  // 1) Stuck cluster (high friction + low mastery)
  if (stuck.length > 0) {
    const top1 = stuck[0];
    const top2 = stuck[1];
    const namesZh = top2 ? `「${top1.titleZh}」与「${top2.titleZh}」` : `「${top1.titleZh}」`;
    const namesEn = top2 ? `"${top1.titleZh}" and "${top2.titleZh}"` : `"${top1.titleZh}"`;
    return {
      chartId: 'weakness_quadrant',
      tierId: 'stuck_cluster',
      severity: 'critical',
      tagZh: '深水卡点预警',
      tagEn: 'Stuck Zone Alert',
      headlineZh: `左上「重点卡点区」积压 ${stuck.length} 个高阻力知识点`,
      headlineEn: `${stuck.length} high-friction concept(s) sit in the top-left Stuck Zone`,
      diagnosisZh: `最棘手的是 ${namesZh}（最高阻力信号 ${top1.frictionScore}：含错题 ${top1.unresolvedWrongCount}、遗忘 ${top1.fsrsLapses}、追问 ${top1.aiAskCount}），属于低掌握且高频卡壳的核心痛点。`,
      diagnosisEn: `Led by ${namesEn} (friction ${top1.frictionScore}: ${top1.unresolvedWrongCount} errors, ${top1.fsrsLapses} forgets, ${top1.aiAskCount} AI asks)—low mastery paired with repeated trouble.`,
      actionTipZh: '直接点击左上红区最大的气泡打开原知识卡，逐句对照推导并重做关联错题。',
      actionTipEn: 'Click the largest red bubble to inspect its concept card, walk through the derivation, and redo linked misses.',
      cta: {
        labelZh: '攻克头号卡点知识卡',
        labelEn: 'Open Top Stuck Concept',
        kind: 'open_concept',
        payload: top1.conceptId,
      },
    };
  }

  // 2) Mastered_hot (high self-rating yet high friction = false mastery / recurring slip)
  if (masteredHot.length > 0) {
    const top1 = masteredHot[0];
    return {
      chartId: 'weakness_quadrant',
      tierId: 'false_mastery_hot',
      severity: 'warning',
      tagZh: '高频假熟练',
      tagEn: 'Fragile Mastery',
      headlineZh: `右上区有 ${masteredHot.length} 个“自评高分但频频卡壳”的脆弱点`,
      headlineEn: `${masteredHot.length} high-rated concept(s) still trigger frequent mistakes or forgets`,
      diagnosisZh: `如「${top1.titleZh}」你自评达 ${top1.masteryScore} 分，却仍产生 ${top1.frictionScore} 项阻力信号（错题 ${top1.unresolvedWrongCount} · 遗忘 ${top1.fsrsLapses}），说明存在容易忽视的边界条件或易混陷阱。`,
      diagnosisEn: `"${top1.titleZh}" is rated Lv${top1.masteryScore} yet carries ${top1.frictionScore} friction points (${top1.unresolvedWrongCount} errors, ${top1.fsrsLapses} forgets)—likely hidden edge cases.`,
      actionTipZh: '点开该气泡补充一条“易错边界批注”，避免考前因为觉得熟了而漏复查。',
      actionTipEn: 'Open that bubble and add a brief edge-case note so you don’t skip it before exams.',
      cta: {
        labelZh: '复核该高频巩固点',
        labelEn: 'Inspect Fragile Concept',
        kind: 'open_concept',
        payload: top1.conceptId,
      },
    };
  }

  // 3) Unstarted backlog >= 50%
  const unstartedPct = Math.round((unstarted.length / points.length) * 100);
  if (unstartedPct >= 50) {
    const first = unstarted[0];
    return {
      chartId: 'weakness_quadrant',
      tierId: 'unstarted_backlog',
      severity: 'opportunity',
      tagZh: '待启动偏多',
      tagEn: 'Unstarted Backlog',
      headlineZh: `${unstartedPct}%（${unstarted.length} 个）知识点尚未启动巩固`,
      headlineEn: `${unstartedPct}% (${unstarted.length}) of concepts are still in the Unstarted Zone`,
      diagnosisZh: `目前无严重深水卡点，但超过一半知识点还停留在左下未启动区，需尽快展开首轮讲义精读与闪卡激活。`,
      diagnosisEn: `No severe stuck spots yet, but over half the course sits untouched in the bottom-left zone.`,
      actionTipZh: '每天挑选 3–5 个未启动区核心点完成首轮阅读自评，先把右下稳固区铺开。',
      actionTipEn: 'Activate 3–5 unstarted concepts daily to build out your bottom-right Solid Zone.',
      cta: first
        ? {
            labelZh: '打开首个待启动点',
            labelEn: 'Open Unstarted Concept',
            kind: 'open_concept',
            payload: first.conceptId,
          }
        : undefined,
    };
  }

  const solidPct = Math.round((solid.length / points.length) * 100);
  return {
    chartId: 'weakness_quadrant',
    tierId: 'solid_dominant',
    severity: 'healthy',
    tagZh: '稳固区主导',
    tagEn: 'Solid Dominant',
    headlineZh: `${solidPct}%（${solid.length}/${points.length}）知识点稳居右下稳固区`,
    headlineEn: `${solidPct}% (${solid.length}/${points.length}) of concepts sit cleanly in the Solid Zone`,
    diagnosisZh: `无高阻力卡点且无假熟练隐患，绝大多数知识点已达成“高掌握、低摩擦”的理想状态。`,
    diagnosisEn: `Zero stuck or fragile concepts—the vast majority combine high mastery with low friction.`,
    actionTipZh: '定期做少量穿插抽测保持手感即可，把主力时间投入综合应用与真题演练。',
    actionTipEn: 'Run occasional interleaved checks to keep recall fresh and focus on comprehensive practice.',
  };
}
