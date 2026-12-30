/**
 * High-SNR Local Exam Behavioral Telemetry & Adaptive Signal Degradation Engine (v4.4).
 *
 * Design invariants:
 * - Captures ONLY 4 high-SNR local signals (<= 220B/question, zero `pointermove`, 100% local & opt-out):
 *   L1 Active vs Idle focus time + explicit-navigation visitCount
 *   L2 Time to first action (reading latency vs decision time)
 *   L3 Elimination audit (eliminatedCount, eliminatedCorrectKey, eliminationSequence)
 *   L4 Desktop semantic zone dwell & option hover alternations / contested pair
 * - `inferBehavioralCertainty()` is STRICTLY blind to `isCorrect` / `earnedMarks` (impossible to leak).
 * - `computeAdaptiveSignalProfile()` is evaluated ONCE on the base attempt/course set so chart modes
 *   never flicker when slice filters are clicked.
 */

export type TelemetryInputModality = 'mouse' | 'touch' | 'keyboard' | 'mixed';

export interface QuestionTelemetry {
  /** Monotonic focused seconds (clamped <= 2s/tick; sleep/blur/hidden/idle > 45s go to idleTimeSec). */
  activeTimeSec: number;
  /** Seconds spent away from tab, unfocused, or idle (> 45s inactivity). */
  idleTimeSec?: number;
  /** Explicit navigation entry count (incremented only in nav handlers, StrictMode-safe). */
  visitCount?: number;
  /** Focused seconds from first question entry until first option/input/elimination action. */
  timeToFirstActionSec?: number;
  /** Total distinct options struck out at any point during this question. */
  eliminatedCount?: number;
  /** High-alert signal: learner crossed out the true correct option key (even if later restored). */
  eliminatedCorrectKey?: boolean;
  /** Ordered keys struck out (capped at 6 short keys). */
  eliminationSequence?: string[];
  /** Detected primary interaction modality for this question. */
  inputModality?: TelemetryInputModality;
  /** Semantic zone dwell milliseconds (only `stem`, `opt:<K>`, `input`, `rubric`). */
  zoneDwellMs?: Record<string, number>;
  /** Count of back-and-forth mouse hovers between distinct option rows. */
  optionHoverAlternations?: number;
  /** Top two contested option keys when learner oscillated or dwelled >= 4s on both. */
  contestedPair?: [string, string];
}

export type SignalCoverageTier = 'full' | 'partial' | 'degraded';

export interface AdaptiveSignalProfile {
  baseQuestionCount: number;
  answeredObjectiveCount: number;
  explicitConfidenceCount: number;
  explicitConfidenceRate: number;
  explicitConfidenceTier: SignalCoverageTier;
  mouseDwellCount: number;
  mouseDwellCoverageRate: number;
  mouseDwellTier: SignalCoverageTier;
  eliminationUsedCount: number;
  eliminationUsageRate: number;
  eliminationBlockEnabled: boolean;
  masteryRatedCount: number;
  masteryTotalCount: number;
  masteryRatingRate: number;
  masteryRatingTier: SignalCoverageTier;
}

/**
 * Strictly mutually-exclusive & collectively-exhaustive (MECE) behavioral certainty classification.
 * Computed WITHOUT ever looking at `isCorrect` or `earnedMarks`.
 */
export type BehavioralCertainty =
  | 'unanswered'
  | 'rapid_guess'
  | 'stalled'
  | 'hesitant'
  | 'decisive';

export interface BehavioralCertaintyInput {
  questionType: string;
  isObjective: boolean;
  answered: boolean;
  /** Character length of text response for non-objective questions. */
  answerTextLength?: number;
  activeTimeSec: number;
  /** Expected time budget (seconds) for this question. */
  budgetSec: number;
  eliminatedCount?: number;
  answerChangeCount?: number;
  visitCount?: number;
  optionHoverAlternations?: number;
  contestedPair?: [string, string];
  zoneDwellMs?: Record<string, number>;
  inputModality?: TelemetryInputModality;
}

const VALID_MODALITIES = new Set<TelemetryInputModality>(['mouse', 'touch', 'keyboard', 'mixed']);
const VALID_ZONE_KEY_RE = /^(?:stem|input|rubric|opt:[A-Za-z0-9]{1,4})$/;
const MAX_SEC = 86_400; // 24h upper clamp
const MAX_DWELL_MS = 3_600_000; // 1h upper clamp

function clampInt(raw: unknown, min: number, max: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

/**
 * Validates and bounds imported or persisted `QuestionTelemetry` records.
 * Rejects prototype-pollution keys, oversized arrays, and negative/NaN timings while
 * keeping serialized footprint compact (<= 220B per question in normal usage).
 */
export function normalizeQuestionTelemetry(raw: unknown): QuestionTelemetry | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;

  const activeTimeSec = clampInt(obj.activeTimeSec, 0, MAX_SEC);
  const idleTimeSec = clampInt(obj.idleTimeSec, 0, MAX_SEC);
  const visitCount = clampInt(obj.visitCount, 1, 999);
  const timeToFirstActionSec = clampInt(obj.timeToFirstActionSec, 0, MAX_SEC);
  const eliminatedCount = clampInt(obj.eliminatedCount, 0, 20);
  const eliminatedCorrectKey =
    typeof obj.eliminatedCorrectKey === 'boolean' ? obj.eliminatedCorrectKey : undefined;
  const optionHoverAlternations = clampInt(obj.optionHoverAlternations, 0, 500);

  let eliminationSequence: string[] | undefined;
  if (Array.isArray(obj.eliminationSequence)) {
    const seq: string[] = [];
    for (const item of obj.eliminationSequence) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().slice(0, 4);
      if (clean && !seq.includes(clean)) seq.push(clean);
      if (seq.length >= 6) break;
    }
    if (seq.length > 0) eliminationSequence = seq;
  }

  const inputModality =
    typeof obj.inputModality === 'string' &&
    VALID_MODALITIES.has(obj.inputModality as TelemetryInputModality)
      ? (obj.inputModality as TelemetryInputModality)
      : undefined;

  let zoneDwellMs: Record<string, number> | undefined;
  if (obj.zoneDwellMs && typeof obj.zoneDwellMs === 'object' && !Array.isArray(obj.zoneDwellMs)) {
    const cleanZones: Record<string, number> = {};
    const entries = Object.entries(obj.zoneDwellMs as Record<string, unknown>)
      .filter(([k]) => VALID_ZONE_KEY_RE.test(k))
      .map(([k, v]) => [k, clampInt(v, 0, MAX_DWELL_MS)] as const)
      .filter((pair): pair is readonly [string, number] => pair[1] !== undefined && pair[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    for (const [k, v] of entries) {
      // Round to nearest 100ms for compactness while keeping 0.1s display fidelity
      cleanZones[k] = Math.round(v / 100) * 100;
    }
    if (Object.keys(cleanZones).length > 0) zoneDwellMs = cleanZones;
  }

  let contestedPair: [string, string] | undefined;
  if (
    Array.isArray(obj.contestedPair) &&
    obj.contestedPair.length === 2 &&
    typeof obj.contestedPair[0] === 'string' &&
    typeof obj.contestedPair[1] === 'string'
  ) {
    const a = obj.contestedPair[0].trim().slice(0, 4);
    const b = obj.contestedPair[1].trim().slice(0, 4);
    if (a && b && a !== b) contestedPair = [a, b];
  }

  if (
    activeTimeSec === undefined &&
    idleTimeSec === undefined &&
    visitCount === undefined &&
    timeToFirstActionSec === undefined &&
    eliminatedCount === undefined &&
    eliminatedCorrectKey === undefined &&
    !eliminationSequence &&
    !inputModality &&
    !zoneDwellMs &&
    optionHoverAlternations === undefined &&
    !contestedPair
  ) {
    return undefined;
  }

  const out: QuestionTelemetry = {
    activeTimeSec: activeTimeSec ?? 0,
  };
  if (idleTimeSec && idleTimeSec > 0) out.idleTimeSec = idleTimeSec;
  if (visitCount && visitCount > 1) out.visitCount = visitCount;
  if (timeToFirstActionSec !== undefined) out.timeToFirstActionSec = timeToFirstActionSec;
  if (eliminatedCount && eliminatedCount > 0) out.eliminatedCount = eliminatedCount;
  if (eliminatedCorrectKey) out.eliminatedCorrectKey = true;
  if (eliminationSequence) out.eliminationSequence = eliminationSequence;
  if (inputModality) out.inputModality = inputModality;
  if (zoneDwellMs) out.zoneDwellMs = zoneDwellMs;
  if (optionHoverAlternations && optionHoverAlternations > 0) {
    out.optionHoverAlternations = optionHoverAlternations;
  }
  if (contestedPair) out.contestedPair = contestedPair;
  return out;
}

/**
 * Computes Wise rapid-guessing threshold (seconds) clamped to avoid penalizing
 * short True/False items or fast keyboard-only power users.
 */
export function computeRapidGuessThresholdSec(
  questionType: string,
  budgetSec: number,
  inputModality?: TelemetryInputModality,
): number {
  const safeBudget = Math.max(10, Number.isFinite(budgetSec) ? budgetSec : 60);
  if (inputModality === 'keyboard') {
    return Math.max(2, Math.min(8, Math.round(0.08 * safeBudget)));
  }
  const minSec = questionType === 'true_false' ? 2 : 4;
  return Math.max(minSec, Math.min(15, Math.round(0.15 * safeBudget)));
}

/**
 * Infers MECE behavioral certainty strictly from behavioral process signals.
 * NEVER receives or inspects `isCorrect` or `earnedMarks` (zero data leakage).
 */
export function inferBehavioralCertainty(input: BehavioralCertaintyInput): BehavioralCertainty {
  if (!input.answered) return 'unanswered';

  const t = Math.max(0, Number.isFinite(input.activeTimeSec) ? input.activeTimeSec : 0);
  const E = Math.max(15, Number.isFinite(input.budgetSec) ? input.budgetSec : 60);
  const elim = Math.max(0, input.eliminatedCount ?? 0);
  const changes = Math.max(0, input.answerChangeCount ?? 0);
  const visits = Math.max(1, input.visitCount ?? 1);
  const hoverAlts = Math.max(0, input.optionHoverAlternations ?? 0);
  const textLen = Math.max(0, input.answerTextLength ?? 0);

  // 1. Rapid guess (strictly requires zero deliberate process actions)
  if (input.isObjective) {
    const rapidSec = computeRapidGuessThresholdSec(input.questionType, E, input.inputModality);
    if (t > 0 && t < rapidSec && elim === 0 && changes === 0 && hoverAlts === 0) {
      return 'rapid_guess';
    }
  } else {
    if (t > 0 && t < 5 && textLen < 6) {
      return 'rapid_guess';
    }
  }

  // 2. Stalled (prolonged time budget overrun or repeated returns with overrun)
  if ((t > 1.5 * E && t >= 30) || (visits >= 3 && t > 1.2 * E)) {
    return 'stalled';
  }

  // 3. Hesitant (answer revisions, option hover oscillation, contested pair dwell >= 4s each, or revisited overrun)
  let contestedBothOver4s = false;
  if (input.contestedPair && input.zoneDwellMs) {
    const [k1, k2] = input.contestedPair;
    const d1 = input.zoneDwellMs[`opt:${k1}`] ?? 0;
    const d2 = input.zoneDwellMs[`opt:${k2}`] ?? 0;
    contestedBothOver4s = d1 >= 4000 && d2 >= 4000;
  }
  if (changes >= 1 || hoverAlts >= 3 || contestedBothOver4s || (visits >= 2 && t > E)) {
    return 'hesitant';
  }

  // 4. Decisive
  return 'decisive';
}

/**
 * Checks whether a question has meaningful mouse semantic dwell data for inline dwell bar rendering.
 */
export function hasMouseZoneDwellData(telemetry?: QuestionTelemetry): boolean {
  if (!telemetry?.zoneDwellMs) return false;
  const totalMs = Object.values(telemetry.zoneDwellMs).reduce((s, v) => s + v, 0);
  return totalMs >= 500;
}

/**
 * Computes top two contested options from `zoneDwellMs` when both options have >= 4s dwell
 * or option hover alternations >= 2.
 */
export function deriveContestedOptionPair(
  zoneDwellMs?: Record<string, number>,
  optionHoverAlternations = 0,
): [string, string] | undefined {
  if (!zoneDwellMs) return undefined;
  const optEntries = Object.entries(zoneDwellMs)
    .filter(([k, ms]) => k.startsWith('opt:') && ms >= 1500)
    .map(([k, ms]) => [k.slice(4), ms] as const)
    .sort((a, b) => b[1] - a[1]);
  if (optEntries.length < 2) return undefined;
  const [first, second] = optEntries;
  if ((first[1] >= 4000 && second[1] >= 4000) || (optionHoverAlternations >= 2 && second[1] >= 2000)) {
    return [first[0], second[0]];
  }
  return undefined;
}

export interface AdaptiveSignalBaseItem {
  isObjective: boolean;
  answered: boolean;
  hasExplicitConfidence: boolean;
  hasMouseDwell: boolean;
  usedElimination: boolean;
}

/**
 * Evaluates signal coverage tiers ONCE on the base attempt/course question set
 * so interactive slice filters never cause mode-switching UI flicker.
 */
export function computeAdaptiveSignalProfile(params: {
  items: readonly AdaptiveSignalBaseItem[];
  masteryRatedCount: number;
  masteryTotalCount: number;
}): AdaptiveSignalProfile {
  const baseQuestionCount = params.items.length;
  const answeredObjective = params.items.filter((i) => i.isObjective && i.answered);
  const answeredObjectiveCount = answeredObjective.length;

  const explicitConfidenceCount = params.items.filter((i) => i.hasExplicitConfidence).length;
  const explicitConfidenceRate =
    baseQuestionCount > 0 ? explicitConfidenceCount / baseQuestionCount : 0;
  const explicitConfidenceTier: SignalCoverageTier =
    explicitConfidenceRate >= 0.3 && explicitConfidenceCount >= 3
      ? 'full'
      : explicitConfidenceCount >= 1
        ? 'partial'
        : 'degraded';

  const mouseDwellCount = params.items.filter((i) => i.hasMouseDwell).length;
  const mouseDwellCoverageRate = baseQuestionCount > 0 ? mouseDwellCount / baseQuestionCount : 0;
  const mouseDwellTier: SignalCoverageTier =
    mouseDwellCoverageRate >= 0.3 && mouseDwellCount >= 2
      ? 'full'
      : mouseDwellCount >= 1
        ? 'partial'
        : 'degraded';

  const eliminationUsedCount = answeredObjective.filter((i) => i.usedElimination).length;
  const eliminationUsageRate =
    answeredObjectiveCount > 0 ? eliminationUsedCount / answeredObjectiveCount : 0;
  const eliminationBlockEnabled = eliminationUsageRate >= 0.15 && eliminationUsedCount >= 3;

  const masteryTotalCount = Math.max(0, params.masteryTotalCount);
  const masteryRatedCount = Math.max(0, Math.min(masteryTotalCount, params.masteryRatedCount));
  const masteryRatingRate = masteryTotalCount > 0 ? masteryRatedCount / masteryTotalCount : 0;
  const masteryRatingTier: SignalCoverageTier =
    masteryRatingRate >= 0.3 && masteryRatedCount >= 2
      ? 'full'
      : masteryRatedCount >= 1
        ? 'partial'
        : 'degraded';

  return {
    baseQuestionCount,
    answeredObjectiveCount,
    explicitConfidenceCount,
    explicitConfidenceRate,
    explicitConfidenceTier,
    mouseDwellCount,
    mouseDwellCoverageRate,
    mouseDwellTier,
    eliminationUsedCount,
    eliminationUsageRate,
    eliminationBlockEnabled,
    masteryRatedCount,
    masteryTotalCount,
    masteryRatingRate,
    masteryRatingTier,
  };
}

export function getBehavioralCertaintyLabel(
  certainty: BehavioralCertainty,
  locale: 'zh-CN' | 'en',
): string {
  if (locale === 'en') {
    switch (certainty) {
      case 'unanswered':
        return 'Unanswered';
      case 'rapid_guess':
        return 'Rushed Guess';
      case 'stalled':
        return 'Stalled';
      case 'hesitant':
        return 'Hesitant';
      case 'decisive':
        return 'Decisive';
    }
  }
  switch (certainty) {
    case 'unanswered':
      return '未作答';
    case 'rapid_guess':
      return '匆忙盲选';
    case 'stalled':
      return '明显卡壳';
    case 'hesitant':
      return '反复纠结';
    case 'decisive':
      return '果断作答';
  }
}

export function getCertaintyBinaryGroup(
  certainty: BehavioralCertainty,
): 'confident' | 'uncertain' | 'unanswered' {
  if (certainty === 'unanswered') return 'unanswered';
  return certainty === 'decisive' ? 'confident' : 'uncertain';
}
