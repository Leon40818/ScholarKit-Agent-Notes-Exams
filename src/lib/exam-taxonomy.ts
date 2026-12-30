import type {
  AssessmentType,
  CognitiveLevel,
  DifficultyBand,
  DifficultyScore,
  ObjectiveAssessmentType,
  SubjectiveAssessmentType,
} from '@schema/index';

/**
 * Browser-safe (zero-zod) taxonomy metadata for 1-10 difficulty scores
 * and 16 cross-disciplinary assessment types (9 objective + 7 subjective).
 */

export const DIFFICULTY_BAND_ORDER: readonly DifficultyBand[] = [
  'easy',
  'lower_medium',
  'medium',
  'upper_medium',
  'hard',
];

export interface DifficultyBandMeta {
  band: DifficultyBand;
  rangeLabel: string;
  minScore: number;
  maxScore: number;
  labelZh: string;
  labelEn: string;
  targetWordsMax: number;
  estSecRange: [number, number];
}

export const DIFFICULTY_BAND_META: Record<DifficultyBand, DifficultyBandMeta> = {
  easy: {
    band: 'easy',
    rangeLabel: '1–2',
    minScore: 1,
    maxScore: 2,
    labelZh: '简单',
    labelEn: 'Easy',
    targetWordsMax: 65,
    estSecRange: [35, 45],
  },
  lower_medium: {
    band: 'lower_medium',
    rangeLabel: '3–4',
    minScore: 3,
    maxScore: 4,
    labelZh: '中下',
    labelEn: 'Lower-Medium',
    targetWordsMax: 95,
    estSecRange: [50, 60],
  },
  medium: {
    band: 'medium',
    rangeLabel: '5–6',
    minScore: 5,
    maxScore: 6,
    labelZh: '中等',
    labelEn: 'Medium',
    targetWordsMax: 135,
    estSecRange: [75, 85],
  },
  upper_medium: {
    band: 'upper_medium',
    rangeLabel: '7–8',
    minScore: 7,
    maxScore: 8,
    labelZh: '中上',
    labelEn: 'Upper-Medium',
    targetWordsMax: 155,
    estSecRange: [95, 105],
  },
  hard: {
    band: 'hard',
    rangeLabel: '9–10',
    minScore: 9,
    maxScore: 10,
    labelZh: '困难',
    labelEn: 'Hard',
    targetWordsMax: 180,
    estSecRange: [120, 135],
  },
};

export function getDifficultyBand(score: number): DifficultyBand {
  if (score <= 2) return 'easy';
  if (score <= 4) return 'lower_medium';
  if (score <= 6) return 'medium';
  if (score <= 8) return 'upper_medium';
  return 'hard';
}

/** Graceful fallback difficulty score for legacy exams without explicit `difficultyScore`. */
export function inferFallbackDifficultyScore(cognitiveLevel: CognitiveLevel): DifficultyScore {
  switch (cognitiveLevel) {
    case 'recall':
      return 2;
    case 'understanding':
      return 4;
    case 'application':
      return 6;
    case 'analysis':
      return 8;
  }
}

export interface AssessmentTypeMeta {
  id: AssessmentType;
  category: 'objective' | 'subjective';
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  strategyTipZh: string;
  strategyTipEn: string;
}

export const OBJECTIVE_ASSESSMENT_LIST: readonly ObjectiveAssessmentType[] = [
  'concept_definition',
  'boundary_discrimination',
  'clue_evidence',
  'logical_inference',
  'scenario_selection',
  'visual_data_transfer',
  'calculation_trace',
  'exception_violation',
  'misconception_critique',
];

export const SUBJECTIVE_ASSESSMENT_LIST: readonly SubjectiveAssessmentType[] = [
  'scenario_recall_definition',
  'scenario_calculation',
  'trace_execution',
  'comparative_tradeoff',
  'diagnosis_and_fix',
  'solution_design',
  'proof_and_argument',
];

export const ASSESSMENT_TYPE_META: Record<AssessmentType, AssessmentTypeMeta> = {
  concept_definition: {
    id: 'concept_definition',
    category: 'objective',
    labelZh: '定义与核心机制',
    labelEn: 'Concept & Mechanism',
    shortZh: '定义机制',
    shortEn: 'Definition',
    strategyTipZh: '回归核心概念卡，用「一句话因果机制」而非死记词组做辨别。',
    strategyTipEn: 'Anchor on the causal mechanism of each concept rather than rote phrasing.',
  },
  boundary_discrimination: {
    id: 'boundary_discrimination',
    category: 'objective',
    labelZh: '近邻易混辨析',
    labelEn: 'Boundary Discrimination',
    shortZh: '易混辨析',
    shortEn: 'Boundary',
    strategyTipZh: '重点刷对照表里的 `[!]` 关键分水岭行，明确「成立条件与反例」。',
    strategyTipEn: 'Drill key `[!]` contrast rows and isolate the exact decision boundary.',
  },
  clue_evidence: {
    id: 'clue_evidence',
    category: 'objective',
    labelZh: '线索定位与证据匹配',
    labelEn: 'Clue & Evidence Matching',
    shortZh: '线索证据',
    shortEn: 'Evidence',
    strategyTipZh: '先圈出题干中的决定性约束词（时间顺序/前提条件），再逐项做证据核对。',
    strategyTipEn: 'Underline decisive constraint clues in the stem before reading options.',
  },
  logical_inference: {
    id: 'logical_inference',
    category: 'objective',
    labelZh: '逻辑推理与隐含前提',
    labelEn: 'Logical Inference',
    shortZh: '逻辑推理',
    shortEn: 'Inference',
    strategyTipZh: '写出「前提 → 中间推论 → 结论」链条，警惕跳步或过度外推的选项。',
    strategyTipEn: 'Map Premise -> Bridge -> Conclusion and reject over-extrapolated leaps.',
  },
  scenario_selection: {
    id: 'scenario_selection',
    category: 'objective',
    labelZh: '场景应用与方案选型',
    labelEn: 'Scenario & Trade-off Selection',
    shortZh: '场景选型',
    shortEn: 'Selection',
    strategyTipZh: '先提取题干约束（如读写比/容量/安全要求），按约束逐一淘汰不匹配方案。',
    strategyTipEn: 'Extract hard workload constraints first and eliminate unfit options.',
  },
  visual_data_transfer: {
    id: 'visual_data_transfer',
    category: 'objective',
    labelZh: '图表/代码/数据二阶迁移',
    labelEn: 'Visual & Code Transfer',
    shortZh: '图表代码',
    shortEn: 'Visual/Code',
    strategyTipZh: '先看坐标轴、箭头方向与初始状态，把图示转译为 2 条规则后再作答。',
    strategyTipEn: 'Read axes, arrow directions, and initial states before checking choices.',
  },
  calculation_trace: {
    id: 'calculation_trace',
    category: 'objective',
    labelZh: '计算推导与状态追踪',
    labelEn: 'Calculation & State Trace',
    shortZh: '计算追踪',
    shortEn: 'Calc/Trace',
    strategyTipZh: '务必在草稿纸列出中间状态表，核对单位换算与边界项（如 +/-1）。',
    strategyTipEn: 'Write intermediate states on the scratchpad and verify units/off-by-one bounds.',
  },
  exception_violation: {
    id: 'exception_violation',
    category: 'objective',
    labelZh: '反向排除与违背判定',
    labelEn: 'Exception & Violation',
    shortZh: '反向排错',
    shortEn: 'Violation',
    strategyTipZh: '圈出 NOT / EXCEPT / VIOLATED 反向词，对每个选项独立标 T/F 再反选。',
    strategyTipEn: 'Mark NOT/EXCEPT cues and label each option T/F independently.',
  },
  misconception_critique: {
    id: 'misconception_critique',
    category: 'objective',
    labelZh: '误区诊断与论断评判',
    labelEn: 'Misconception Critique',
    shortZh: '误区评判',
    shortEn: 'Critique',
    strategyTipZh: '拆解论断里的「半真半假」前半句与后半句，寻找最小反例推翻错误因果。',
    strategyTipEn: 'Split half-true claims into premise vs. rationale and test with a minimal counterexample.',
  },
  scenario_recall_definition: {
    id: 'scenario_recall_definition',
    category: 'subjective',
    labelZh: '情境默写与概念阐释',
    labelEn: 'Contextual Recall & Explanation',
    shortZh: '情境阐释',
    shortEn: 'Explain',
    strategyTipZh: '采用「核心术语 + 机理一句话 + 贴合本题情境落点」三段式作答。',
    strategyTipEn: 'Structure as: exact term + causal mechanism + direct tie-back to the scenario.',
  },
  scenario_calculation: {
    id: 'scenario_calculation',
    category: 'subjective',
    labelZh: '结合场景建模计算',
    labelEn: 'Applied Modeling & Calculation',
    shortZh: '建模计算',
    shortEn: 'Modeling',
    strategyTipZh: '先写出公式与符号定义，再代入数值并检查量级与单位，保证步骤分拿满。',
    strategyTipEn: 'State formula and variable mapping first, then substitute values with units.',
  },
  trace_execution: {
    id: 'trace_execution',
    category: 'subjective',
    labelZh: '分步推演与过程追踪',
    labelEn: 'Step-by-Step Execution Trace',
    shortZh: '分步追踪',
    shortEn: 'Trace',
    strategyTipZh: '按时间步/阶段编号逐行写清状态变化与触发条件，不跳关键中间态。',
    strategyTipEn: 'Enumerate every step/phase explicitly with state deltas and trigger conditions.',
  },
  comparative_tradeoff: {
    id: 'comparative_tradeoff',
    category: 'subjective',
    labelZh: '对比分析与方案权衡',
    labelEn: 'Comparative Trade-off Analysis',
    shortZh: '对比权衡',
    shortEn: 'Trade-off',
    strategyTipZh: '至少覆盖「优势机制 + 适用前提 + 固有局限/风险 + 缓解措施」四维度。',
    strategyTipEn: 'Cover mechanism advantage, preconditions, inherent risk, and mitigation.',
  },
  diagnosis_and_fix: {
    id: 'diagnosis_and_fix',
    category: 'subjective',
    labelZh: '根因诊断与修复设计',
    labelEn: 'Root-Cause Diagnosis & Fix',
    shortZh: '诊断修复',
    shortEn: 'Diagnose/Fix',
    strategyTipZh: '严格按「定位违规点 → 推演故障后果 → 给出精确修复改动」三步写出得分点。',
    strategyTipEn: 'Follow: pinpoint violation -> trace failure impact -> specify exact minimal fix.',
  },
  solution_design: {
    id: 'solution_design',
    category: 'subjective',
    labelZh: '开放式方案/架构/实验设计',
    labelEn: 'Open-Ended Solution Design',
    shortZh: '方案设计',
    shortEn: 'Design',
    strategyTipZh: '先列约束与目标，再给架构/流程设计，最后补充边界异常与验证指标。',
    strategyTipEn: 'List constraints, propose structured design, and close with edge cases & metrics.',
  },
  proof_and_argument: {
    id: 'proof_and_argument',
    category: 'subjective',
    labelZh: '严密证明与批判论述',
    labelEn: 'Formal Proof & Critique',
    shortZh: '证明论述',
    shortEn: 'Proof',
    strategyTipZh: '明确假设、给出反例或归纳步骤，确保每一步推导有严格逻辑依据。',
    strategyTipEn: 'State assumptions explicitly and justify each deductive step or counterexample.',
  },
};

export function getAssessmentTypeLabel(type: AssessmentType, locale: 'zh-CN' | 'en'): string {
  const meta = ASSESSMENT_TYPE_META[type];
  if (!meta) return type;
  return locale === 'en' ? meta.labelEn : meta.labelZh;
}

export function getAssessmentTypeShort(type: AssessmentType, locale: 'zh-CN' | 'en'): string {
  const meta = ASSESSMENT_TYPE_META[type];
  if (!meta) return type;
  return locale === 'en' ? meta.shortEn : meta.shortZh;
}

export function getDifficultyBadgeLabel(
  score: number,
  locale: 'zh-CN' | 'en',
): string {
  const band = DIFFICULTY_BAND_META[getDifficultyBand(score)];
  return locale === 'en' ? `D${score} · ${band.labelEn}` : `难度 ${score}/10 · ${band.labelZh}`;
}
