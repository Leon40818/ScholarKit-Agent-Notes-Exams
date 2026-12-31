import type { StoredFsrsCard } from '@/engine/db';
import {
  applyFsrsGrade,
  deserializeCard,
  getCardQueueState,
  type ReviewGradeKey,
} from '@/engine/fsrs';
import { parseExamDateTimeMs } from '@/lib/exam-sprint';

export type SchedulingMode = 'cram' | 'long_term' | 'fsrs';

export type ExamHorizonPhase =
  | 'no_exam'
  | 'expired'
  | 'last_30m_readonly'
  | 'lte_6h'
  | 'h6_to_24h'
  | 'd1_to_3d'
  | 'd3_to_21d'
  | 'gt_21d';

export interface SrsFormulaVars {
  score: number; // [0, 100]
  reps: number; // >= 0
  lapses: number; // >= 0
  remainingHours: number; // > 0
}

export interface FormulaEvalResult {
  ok: boolean;
  hours?: number;
  error?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Strictly Iterative Zero-Eval RPN Expression VM (v4.5 T8.2)
// Hard limits: <= 256 chars, <= 128 tokens, <= 16 paren depth, <= 128 RPN ops.
// Whitelist lookup via ES Map (immune to prototype pollution).
// ─────────────────────────────────────────────────────────────────────────────

const MAX_FORMULA_CHARS = 256;
const MAX_TOKENS = 128;
const MAX_PAREN_DEPTH = 16;
const MAX_RPN_OPS = 128;
const MIN_INTERVAL_HOURS = 3 / 60; // 3 minutes
const MAX_INTERVAL_HOURS = 365 * 24; // 365 days

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: 'score' | 'reps' | 'lapses' | 'remainingHours' }
  | { kind: 'fn'; name: string }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '^' | 'u-' | 'u+' }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' };

const ALLOWED_VARS = new Map<string, keyof SrsFormulaVars>([
  ['score', 'score'],
  ['reps', 'reps'],
  ['lapses', 'lapses'],
  ['remainingHours', 'remainingHours'],
]);

interface FnSpec {
  arity: number;
  apply: (args: number[]) => number;
}

const ALLOWED_FUNCTIONS = new Map<string, FnSpec>([
  ['min', { arity: 2, apply: ([a, b]) => Math.min(a, b) }],
  ['max', { arity: 2, apply: ([a, b]) => Math.max(a, b) }],
  ['round', { arity: 1, apply: ([a]) => Math.round(a) }],
  ['floor', { arity: 1, apply: ([a]) => Math.floor(a) }],
  ['ceil', { arity: 1, apply: ([a]) => Math.ceil(a) }],
  ['pow', { arity: 2, apply: ([a, b]) => Math.pow(a, b) }],
  ['exp', { arity: 1, apply: ([a]) => Math.exp(Math.max(-50, Math.min(50, a))) }],
  ['log', { arity: 1, apply: ([a]) => (a > 0 ? Math.log(a) : Number.NaN) }],
]);

export const FORMULA_FUNCTIONS_META: ReadonlyArray<{
  name: string;
  syntax: string;
  labelZh: string;
  labelEn: string;
}> = [
  { name: 'min', syntax: 'min(a, b)', labelZh: '取较小值', labelEn: 'Minimum' },
  { name: 'max', syntax: 'max(a, b)', labelZh: '取较大值', labelEn: 'Maximum' },
  { name: 'round', syntax: 'round(x)', labelZh: '四舍五入', labelEn: 'Round' },
  { name: 'floor', syntax: 'floor(x)', labelZh: '向下取整', labelEn: 'Floor' },
  { name: 'ceil', syntax: 'ceil(x)', labelZh: '向上取整', labelEn: 'Ceil' },
  { name: 'pow', syntax: 'pow(a, b)', labelZh: '乘方 a^b', labelEn: 'Power' },
  { name: 'exp', syntax: 'exp(x)', labelZh: '自然指数 e^x', labelEn: 'Exponential' },
  { name: 'log', syntax: 'log(x)', labelZh: '自然对数 ln(x)', labelEn: 'Natural log' },
];

export const FORMULA_VARS_META: ReadonlyArray<{
  name: keyof SrsFormulaVars;
  labelZh: string;
  labelEn: string;
  unitZh: string;
}> = [
  { name: 'score', labelZh: '记忆分 (0–100)', labelEn: 'Memory score (0–100)', unitZh: '分' },
  { name: 'reps', labelZh: '已复习次数', labelEn: 'Total reviews', unitZh: '次' },
  { name: 'lapses', labelZh: '遗忘次数 (lapses)', labelEn: 'Lapses', unitZh: '次' },
  { name: 'remainingHours', labelZh: '距考剩余小时', labelEn: 'Hours until exam', unitZh: '小时' },
];

function opPrecedence(op: string): number {
  switch (op) {
    case '+':
    case '-':
      return 1;
    case '*':
    case '/':
      return 2;
    case 'u-':
    case 'u+':
      return 3;
    case '^':
      return 4;
    default:
      return 0;
  }
}

function isRightAssociative(op: string): boolean {
  return op === '^' || op === 'u-' || op === 'u+';
}

function tokenizeFormula(input: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const expr = input.trim();
  if (!expr) return { ok: false, error: 'Formula is empty' };
  if (expr.length > MAX_FORMULA_CHARS) {
    return { ok: false, error: `Formula exceeds ${MAX_FORMULA_CHARS} character limit` };
  }

  const tokens: Token[] = [];
  let i = 0;
  const n = expr.length;

  const prevExpectsUnary = (): boolean => {
    if (tokens.length === 0) return true;
    const prev = tokens[tokens.length - 1];
    return prev.kind === 'op' || prev.kind === 'lparen' || prev.kind === 'comma';
  };

  while (i < n) {
    const ch = expr[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    if (tokens.length >= MAX_TOKENS) {
      return { ok: false, error: `Formula exceeds ${MAX_TOKENS} token limit` };
    }

    // Number literal (digits + optional single decimal point)
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let start = i;
      let seenDot = false;
      while (i < n) {
        const c = expr[i];
        if (c >= '0' && c <= '9') {
          i++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          i++;
        } else {
          break;
        }
      }
      const raw = expr.slice(start, i);
      const val = Number(raw);
      if (!Number.isFinite(val)) {
        return { ok: false, error: `Invalid number literal "${raw}"` };
      }
      tokens.push({ kind: 'num', value: val });
      continue;
    }

    // Identifier (whitelisted variable or function)
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < n) {
        const c = expr[i];
        if (
          (c >= 'a' && c <= 'z') ||
          (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') ||
          c === '_'
        ) {
          i++;
        } else {
          break;
        }
      }
      const ident = expr.slice(start, i);
      const fn = ALLOWED_FUNCTIONS.get(ident);
      if (fn) {
        tokens.push({ kind: 'fn', name: ident });
        continue;
      }
      const v = ALLOWED_VARS.get(ident);
      if (v) {
        tokens.push({ kind: 'var', name: v });
        continue;
      }
      return { ok: false, error: `Disallowed identifier "${ident}"` };
    }

    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      if ((ch === '+' || ch === '-') && prevExpectsUnary()) {
        tokens.push({ kind: 'op', op: ch === '-' ? 'u-' : 'u+' });
      } else {
        tokens.push({ kind: 'op', op: ch });
      }
      i++;
      continue;
    }

    return { ok: false, error: `Unsupported character "${ch}"` };
  }

  return { ok: true, tokens };
}

type RpnOp =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: keyof SrsFormulaVars }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '^' | 'u-' | 'u+' }
  | { kind: 'fn'; name: string; argCount: number };

function compileToRpn(tokens: readonly Token[]): { ok: true; rpn: RpnOp[] } | { ok: false; error: string } {
  const output: RpnOp[] = [];
  const opStack: Array<
    | { kind: 'op'; op: '+' | '-' | '*' | '/' | '^' | 'u-' | 'u+' }
    | { kind: 'fn'; name: string }
    | { kind: 'lparen'; isFnCall: boolean; argCount: number }
  > = [];

  let parenDepth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (output.length > MAX_RPN_OPS) {
      return { ok: false, error: `Expression exceeds ${MAX_RPN_OPS} RPN operations` };
    }

    if (tok.kind === 'num') {
      output.push({ kind: 'num', value: tok.value });
    } else if (tok.kind === 'var') {
      output.push({ kind: 'var', name: tok.name });
    } else if (tok.kind === 'fn') {
      const next = tokens[i + 1];
      if (!next || next.kind !== 'lparen') {
        return { ok: false, error: `Function "${tok.name}" must be followed by "("` };
      }
      opStack.push({ kind: 'fn', name: tok.name });
    } else if (tok.kind === 'lparen') {
      parenDepth++;
      if (parenDepth > MAX_PAREN_DEPTH) {
        return { ok: false, error: `Parentheses depth exceeds ${MAX_PAREN_DEPTH}` };
      }
      const prevOnStack = opStack[opStack.length - 1];
      const isFnCall = Boolean(prevOnStack && prevOnStack.kind === 'fn');
      const nextTok = tokens[i + 1];
      const initialArgCount = isFnCall && nextTok && nextTok.kind !== 'rparen' ? 1 : 0;
      opStack.push({ kind: 'lparen', isFnCall, argCount: initialArgCount });
    } else if (tok.kind === 'comma') {
      let foundParen = false;
      while (opStack.length > 0) {
        const top = opStack[opStack.length - 1];
        if (top.kind === 'lparen') {
          if (!top.isFnCall) {
            return { ok: false, error: 'Unexpected comma outside function call' };
          }
          top.argCount++;
          foundParen = true;
          break;
        }
        const popped = opStack.pop()!;
        if (popped.kind === 'op') {
          output.push({ kind: 'op', op: popped.op });
        } else {
          return { ok: false, error: 'Malformed function arguments' };
        }
      }
      if (!foundParen) {
        return { ok: false, error: 'Misplaced comma' };
      }
    } else if (tok.kind === 'rparen') {
      if (parenDepth <= 0) {
        return { ok: false, error: 'Mismatched closing parenthesis' };
      }
      parenDepth--;
      let closedParen: { kind: 'lparen'; isFnCall: boolean; argCount: number } | null = null;
      while (opStack.length > 0) {
        const popped = opStack.pop()!;
        if (popped.kind === 'lparen') {
          closedParen = popped;
          break;
        }
        if (popped.kind === 'op') {
          output.push({ kind: 'op', op: popped.op });
        } else {
          return { ok: false, error: 'Malformed expression inside parentheses' };
        }
      }
      if (!closedParen) {
        return { ok: false, error: 'Mismatched parentheses' };
      }
      if (closedParen.isFnCall) {
        const fnTop = opStack.pop();
        if (!fnTop || fnTop.kind !== 'fn') {
          return { ok: false, error: 'Missing function name' };
        }
        const spec = ALLOWED_FUNCTIONS.get(fnTop.name);
        if (!spec || spec.arity !== closedParen.argCount) {
          return {
            ok: false,
            error: `Function "${fnTop.name}" expects ${spec?.arity ?? '?'} argument(s), got ${closedParen.argCount}`,
          };
        }
        output.push({ kind: 'fn', name: fnTop.name, argCount: closedParen.argCount });
      }
    } else if (tok.kind === 'op') {
      // Prefix unary operators (u- / u+) apply directly to the following operand
      // and must NEVER pop an already-stacked binary operator such as `^` (fixes `2^-1`).
      if (tok.op === 'u-' || tok.op === 'u+') {
        opStack.push({ kind: 'op', op: tok.op });
      } else {
        const prec = opPrecedence(tok.op);
        const rightAssoc = isRightAssociative(tok.op);
        while (opStack.length > 0) {
          const top = opStack[opStack.length - 1];
          if (top.kind !== 'op') break;
          const topPrec = opPrecedence(top.op);
          if ((!rightAssoc && prec <= topPrec) || (rightAssoc && prec < topPrec)) {
            opStack.pop();
            output.push({ kind: 'op', op: top.op });
          } else {
            break;
          }
        }
        opStack.push({ kind: 'op', op: tok.op });
      }
    }
  }

  while (opStack.length > 0) {
    const popped = opStack.pop()!;
    if (popped.kind === 'lparen' || popped.kind === 'fn') {
      return { ok: false, error: 'Unclosed parenthesis' };
    }
    output.push({ kind: 'op', op: popped.op });
  }

  if (output.length === 0 || output.length > MAX_RPN_OPS) {
    return { ok: false, error: `Invalid or oversized RPN program (${output.length} ops)` };
  }
  return { ok: true, rpn: output };
}

/**
 * Evaluates a user formula into a finite, clamped interval in HOURS using strictly iterative RPN.
 */
export function evaluateSafeSrsFormulaHours(
  expr: string,
  vars: SrsFormulaVars,
  maxHours = MAX_INTERVAL_HOURS,
): FormulaEvalResult {
  const tokenized = tokenizeFormula(expr);
  if (!tokenized.ok) return { ok: false, error: tokenized.error };
  const compiled = compileToRpn(tokenized.tokens);
  if (!compiled.ok) return { ok: false, error: compiled.error };

  const stack: number[] = [];
  for (const op of compiled.rpn) {
    if (op.kind === 'num') {
      stack.push(op.value);
    } else if (op.kind === 'var') {
      const val = vars[op.name];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { ok: false, error: `Non-finite variable "${op.name}"` };
      }
      stack.push(val);
    } else if (op.kind === 'op') {
      if (op.op === 'u-' || op.op === 'u+') {
        if (stack.length < 1) return { ok: false, error: 'Missing operand for unary operator' };
        const a = stack.pop()!;
        const res = op.op === 'u-' ? -a : a;
        if (!Number.isFinite(res)) return { ok: false, error: 'Non-finite unary result' };
        stack.push(res);
      } else {
        if (stack.length < 2) return { ok: false, error: `Missing operands for "${op.op}"` };
        const b = stack.pop()!;
        const a = stack.pop()!;
        let res = Number.NaN;
        if (op.op === '+') res = a + b;
        else if (op.op === '-') res = a - b;
        else if (op.op === '*') res = a * b;
        else if (op.op === '/') {
          if (b === 0) return { ok: false, error: 'Division by zero' };
          res = a / b;
        } else if (op.op === '^') {
          if (Math.abs(b) > 50) return { ok: false, error: 'Exponent magnitude out of safe range' };
          res = Math.pow(a, b);
        }
        if (!Number.isFinite(res)) return { ok: false, error: `Non-finite result in "${op.op}"` };
        stack.push(res);
      }
    } else if (op.kind === 'fn') {
      const spec = ALLOWED_FUNCTIONS.get(op.name);
      if (!spec || stack.length < op.argCount) {
        return { ok: false, error: `Invalid call to "${op.name}"` };
      }
      const args = stack.splice(stack.length - op.argCount, op.argCount);
      const res = spec.apply(args);
      if (!Number.isFinite(res)) {
        return { ok: false, error: `Function "${op.name}" produced non-finite value` };
      }
      stack.push(res);
    }
  }

  if (stack.length !== 1 || !Number.isFinite(stack[0])) {
    return { ok: false, error: 'Formula did not reduce to a single finite number' };
  }

  const safeMax = Math.max(MIN_INTERVAL_HOURS, Math.min(MAX_INTERVAL_HOURS, maxHours));
  const clamped = Math.max(MIN_INTERVAL_HOURS, Math.min(safeMax, stack[0]));
  return { ok: true, hours: clamped };
}

const SANDBOX_BOUNDARY_VECTORS: readonly SrsFormulaVars[] = [
  { score: 0, reps: 0, lapses: 0, remainingHours: 0.5 },
  { score: 100, reps: 20, lapses: 0, remainingHours: 0.5 },
  { score: 0, reps: 5, lapses: 4, remainingHours: 500 },
  { score: 100, reps: 30, lapses: 1, remainingHours: 500 },
];

/**
 * Sandbox pre-check executed before persisting or importing a custom formula:
 * tests all 4 corner vectors (`score ∈ {0, 100} × remainingHours ∈ {0.5, 500}`).
 */
export function validateCustomFormulaSandbox(expr: string): { ok: boolean; error?: string } {
  for (const vec of SANDBOX_BOUNDARY_VECTORS) {
    const res = evaluateSafeSrsFormulaHours(expr, vec);
    if (!res.ok || typeof res.hours !== 'number' || !Number.isFinite(res.hours)) {
      return {
        ok: false,
        error: res.error ?? 'Formula failed boundary validation',
      };
    }
  }
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// Four-Stage Exact-Exam-Time Adaptive Scheduler (v4.5 T8.2)
// ─────────────────────────────────────────────────────────────────────────────

export function resolveExamHorizonPhase(
  examDateTime?: string,
  nowMs = Date.now(),
): {
  phase: ExamHorizonPhase;
  examAtMs: number | null;
  rawRemainingMs: number | null;
  remainingHours: number | null;
} {
  if (!examDateTime || !examDateTime.trim()) {
    return { phase: 'no_exam', examAtMs: null, rawRemainingMs: null, remainingHours: null };
  }
  const examAtMs = parseExamDateTimeMs(examDateTime);
  if (examAtMs === null) {
    return { phase: 'no_exam', examAtMs: null, rawRemainingMs: null, remainingHours: null };
  }
  const rawRemainingMs = examAtMs - nowMs;
  const remainingHours = rawRemainingMs / 3_600_000;
  if (rawRemainingMs <= 0) {
    return { phase: 'expired', examAtMs, rawRemainingMs, remainingHours };
  }
  if (rawRemainingMs <= 30 * 60_000) {
    return { phase: 'last_30m_readonly', examAtMs, rawRemainingMs, remainingHours };
  }
  if (remainingHours <= 6) {
    return { phase: 'lte_6h', examAtMs, rawRemainingMs, remainingHours };
  }
  if (remainingHours <= 24) {
    return { phase: 'h6_to_24h', examAtMs, rawRemainingMs, remainingHours };
  }
  if (remainingHours <= 72) {
    return { phase: 'd1_to_3d', examAtMs, rawRemainingMs, remainingHours };
  }
  if (remainingHours <= 21 * 24) {
    return { phase: 'd3_to_21d', examAtMs, rawRemainingMs, remainingHours };
  }
  return { phase: 'gt_21d', examAtMs, rawRemainingMs, remainingHours };
}

/**
 * Lazy initialization of continuous `memoryScore` [0..100] from existing ts-fsrs card state.
 */
export function initMemoryScoreFromCard(card: StoredFsrsCard): number {
  if (typeof card.memoryScore === 'number' && Number.isFinite(card.memoryScore)) {
    return Math.max(0, Math.min(100, card.memoryScore));
  }
  const state = getCardQueueState(card.cardJson);
  if (state === 'new') return 0;
  if (state === 'learning' || state === 'relearning') {
    return Math.min(35, 15 + Math.min(4, card.reps) * 5);
  }
  try {
    const parsed = deserializeCard(card.cardJson);
    const stability = Math.max(0, Number(parsed.stability ?? 0));
    return Math.max(35, Math.min(95, Math.round((35 + 22 * Math.log2(1 + stability)) * 10) / 10));
  } catch {
    return 40;
  }
}

export interface AdaptiveScheduleInput {
  card: StoredFsrsCard;
  grade: ReviewGradeKey;
  mode: SchedulingMode;
  nowMs: number;
  requestRetention?: number;
  examDateTime?: string;
  customFormula?: string;
  customFormulaEnabled?: boolean;
}

export interface AdaptiveScheduleOutput {
  dueAt: number;
  learningDueAt?: number;
  nextMemoryScore: number;
  /** True when ts-fsrs stability/difficulty should be updated (always true in fsrs mode; >=12h or first review in cram/long_term). */
  shouldUpdateLongTermFsrs: boolean;
  /** Set when consolidated card crosses examAt - 30m in cram mode so it releases gently without suspended=true. */
  cramCompletedForExamAt?: string;
  examPhase: ExamHorizonPhase;
  intervalHours: number;
}

const GRADE_SCORE_DELTA_BASE: Record<ReviewGradeKey, number> = {
  again: -28,
  hard: 8,
  good: 22,
  easy: 36,
};

/**
 * Computes next due timestamp, continuous memory score, anti-thundering-herd exam scaling,
 * and ts-fsrs stability freeze rules across all 3 scheduling presets + optional RPN custom formula.
 */
export function computeAdaptiveSchedule(input: AdaptiveScheduleInput): AdaptiveScheduleOutput {
  const { card, grade, mode, nowMs, requestRetention, examDateTime, customFormula, customFormulaEnabled } = input;
  const horizon = resolveExamHorizonPhase(examDateTime, nowMs);
  const prevState = getCardQueueState(card.cardJson);
  const prevScore = initMemoryScoreFromCard(card);

  // Determine whether long-term ts-fsrs should advance (protects AnalyticsDashboard stability from high-freq cram distortion)
  const lastReviewedAt = card.lastReviewedAt ?? 0;
  const hoursSinceLast = lastReviewedAt > 0 ? (nowMs - lastReviewedAt) / 3_600_000 : Infinity;
  const shouldUpdateLongTermFsrs =
    mode === 'fsrs' || prevState === 'new' || hoursSinceLast >= 12;

  // Step scale adapts to exam proximity in cram mode
  let stepScale = 1.0;
  let horizonCapHours = MAX_INTERVAL_HOURS;
  if (mode === 'cram' && horizon.remainingHours !== null && horizon.remainingHours > 0.5) {
    if (horizon.phase === 'lte_6h') {
      stepScale = 0.45;
      horizonCapHours = Math.max(0.25, horizon.remainingHours * 0.7);
    } else if (horizon.phase === 'h6_to_24h') {
      stepScale = 0.6;
      horizonCapHours = Math.max(1, horizon.remainingHours * 0.75);
    } else if (horizon.phase === 'd1_to_3d') {
      stepScale = 0.8;
      horizonCapHours = Math.max(6, horizon.remainingHours * 0.8);
    } else if (horizon.phase === 'd3_to_21d') {
      stepScale = 0.95;
      horizonCapHours = Math.max(18, horizon.remainingHours * 0.85);
    }
  }

  // Score update
  const rawDelta = GRADE_SCORE_DELTA_BASE[grade] * (grade === 'again' ? 1 : stepScale);
  const nextMemoryScore =
    grade === 'again'
      ? Math.max(5, Math.min(40, Math.round((prevScore + rawDelta) * 10) / 10))
      : Math.max(0, Math.min(100, Math.round((prevScore + rawDelta) * 10) / 10));

  // Mode 3: Standard smart memory curve (ts-fsrs) + Day-1 Easy <= 4 days cap
  if (mode === 'fsrs' && !(customFormulaEnabled && customFormula?.trim())) {
    const prevCard = deserializeCard(card.cardJson);
    const nextCard = applyFsrsGrade(prevCard, grade, new Date(nowMs), requestRetention);
    let dueAt = nextCard.due.getTime();
    if (prevState === 'new' && grade === 'easy') {
      const fourDaysCap = nowMs + 4 * 86_400_000;
      if (dueAt > fourDaysCap) dueAt = fourDaysCap;
    }
    const intervalHours = Math.max(MIN_INTERVAL_HOURS, (dueAt - nowMs) / 3_600_000);
    return {
      dueAt,
      learningDueAt: intervalHours < 20 ? dueAt : undefined,
      nextMemoryScore,
      shouldUpdateLongTermFsrs: true,
      examPhase: horizon.phase,
      intervalHours,
    };
  }

  // Mode 1 (cram) or Mode 2 (long_term) or custom RPN formula
  const effectiveRemainingHours =
    horizon.remainingHours !== null && horizon.remainingHours > 0.5
      ? horizon.remainingHours
      : 168; // fallback 7 days when no active exam or expired

  let intervalHours: number;

  if (customFormulaEnabled && customFormula?.trim()) {
    const evalRes = evaluateSafeSrsFormulaHours(
      customFormula,
      {
        score: nextMemoryScore,
        reps: card.reps + 1,
        lapses: card.lapses + (grade === 'again' ? 1 : 0),
        remainingHours: effectiveRemainingHours,
      },
      horizonCapHours,
    );
    if (evalRes.ok && typeof evalRes.hours === 'number') {
      intervalHours = evalRes.hours;
    } else {
      // Safe preset fallback on runtime formula anomaly
      intervalHours = computeDefaultScoreIntervalHours(nextMemoryScore, grade, mode, effectiveRemainingHours, horizonCapHours);
    }
  } else {
    intervalHours = computeDefaultScoreIntervalHours(
      nextMemoryScore,
      grade,
      mode,
      effectiveRemainingHours,
      horizonCapHours,
    );
  }

  let dueAt = nowMs + Math.round(intervalHours * 3_600_000);
  let cramCompletedForExamAt: string | undefined;

  // Anti-T-30m thundering herd guard in active cram window (never locks expired exam!)
  if (
    mode === 'cram' &&
    examDateTime &&
    horizon.examAtMs !== null &&
    horizon.rawRemainingMs !== null &&
    horizon.rawRemainingMs > 30 * 60_000
  ) {
    const bufferCutoffMs = horizon.examAtMs - 30 * 60_000;
    if (dueAt > bufferCutoffMs) {
      const nextConsecPass =
        grade === 'good' || grade === 'easy' ? (card.consecutivePassCount ?? 0) + 1 : 0;
      const isConsolidated =
        nextMemoryScore >= 75 || (grade === 'easy' && nextConsecPass >= 2);
      if (isConsolidated) {
        // Gracefully release past exam without setting suspended=true
        cramCompletedForExamAt = examDateTime;
        dueAt = Math.max(dueAt, horizon.examAtMs + 24 * 3_600_000);
      } else {
        // Smooth proportional scaling into remaining buffer so cards never pile up at the exact T-30m millisecond
        const availMs = Math.max(3 * 60_000, bufferCutoffMs - nowMs);
        const scaledMs = Math.min(dueAt - nowMs, Math.max(3 * 60_000, Math.round(availMs * 0.75)));
        dueAt = nowMs + scaledMs;
      }
      intervalHours = Math.max(MIN_INTERVAL_HOURS, (dueAt - nowMs) / 3_600_000);
    }
  }

  return {
    dueAt,
    learningDueAt: intervalHours < 20 ? dueAt : undefined,
    nextMemoryScore,
    shouldUpdateLongTermFsrs,
    ...(cramCompletedForExamAt ? { cramCompletedForExamAt } : {}),
    examPhase: horizon.phase,
    intervalHours,
  };
}

function computeDefaultScoreIntervalHours(
  nextScore: number,
  grade: ReviewGradeKey,
  mode: SchedulingMode,
  remainingHours: number,
  horizonCapHours: number,
): number {
  if (grade === 'again') {
    return mode === 'cram' && remainingHours <= 6 ? 3 / 60 : 5 / 60;
  }
  if (grade === 'hard') {
    if (mode === 'cram' && remainingHours <= 6) {
      return Math.max(5 / 60, Math.min(0.75, remainingHours * 0.12));
    }
    return Math.min(horizonCapHours, Math.max(0.25, 0.35 * Math.pow(1.03, nextScore)));
  }

  // Score-driven exponential curve (hours)
  const baseHours =
    mode === 'cram'
      ? 0.25 * Math.pow(1.055, nextScore) * (grade === 'easy' ? 1.45 : 1.0)
      : 1.5 * Math.pow(1.072, nextScore) * (grade === 'easy' ? 1.4 : 1.0);

  if (mode === 'cram' && remainingHours <= 24) {
    const scaled = Math.min(baseHours, remainingHours * (grade === 'easy' ? 0.55 : 0.32));
    return Math.max(MIN_INTERVAL_HOURS, Math.min(horizonCapHours, scaled));
  }

  return Math.max(MIN_INTERVAL_HOURS, Math.min(horizonCapHours, baseHours));
}
