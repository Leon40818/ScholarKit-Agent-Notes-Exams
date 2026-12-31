import type { AiMessageRecord, AiMessageTelemetry } from '@/engine/db';
import { MAX_CONTEXT_WINDOW_TOKENS, MIN_CONTEXT_WINDOW_TOKENS } from '@/engine/ai-config';

export type ContextLimitSource = 'manual' | 'measured' | 'inferred';

export interface ModelContextLimitInfo {
  limitTokens: number;
  source: ContextLimitSource;
  label: string;
}

export interface BudgetCategoryInput {
  key: string;
  label: string;
  tokens: number;
  tone?: string;
}

export interface BudgetBucketItem extends BudgetCategoryInput {
  sharePct: number | null;
}

export type BudgetLevel = 'normal' | 'warn' | 'critical' | 'overflow' | 'unknown';

export interface BudgetBucketsResult {
  used: number;
  budget: number;
  remaining: number;
  usedPct: number | null;
  rawUsedPct: number | null;
  compactLineTokens: number;
  distToCompactTokens: number;
  needsCompactionWarning: boolean;
  level: BudgetLevel;
  buckets: BudgetBucketItem[];
}

export interface TurnCacheHitRateResult {
  hitPct: number | null;
  cachedTokens: number;
  totalInputTokens: number;
}

export interface SessionCacheHitRateResult {
  hitPct: number | null;
  totalCachedTokens: number;
  totalInputTokens: number;
  evaluatedTurns: number;
}

export interface CacheWarmthInfo {
  isWarm: boolean;
  remainingSec: number;
  lastCallAt: number | null;
}

export interface DualCacheMetricsResult {
  turn: TurnCacheHitRateResult;
  session: SessionCacheHitRateResult;
  warmth: CacheWarmthInfo;
  summaryText: string;
}

const PREFIX_CACHE_WARMTH_TTL_SEC = 300;

function isCjkCodePoint(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

/**
 * Bilingual token estimator using deterministic CJK/Latin heuristic:
 * `round(cjkChars * 1.5 + otherChars / 3.8)`.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjkChars = 0;
  for (let i = 0; i < text.length; i++) {
    if (isCjkCodePoint(text.charCodeAt(i))) {
      cjkChars++;
    }
  }
  const otherChars = text.length - cjkChars;
  return Math.max(0, Math.round(cjkChars * 1.5 + otherChars / 3.8));
}

export function formatCompactTokens(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) {
    return '—';
  }
  if (n < 1000) {
    return String(Math.round(n));
  }
  if (n < 1_000_000) {
    const kVal = Math.round((n / 1000) * 10) / 10;
    if (kVal >= 1000) {
      const mVal = Math.round((n / 1_000_000) * 10) / 10;
      return `${mVal.toFixed(1).replace(/\.0$/, '')}M`;
    }
    return `${kVal.toFixed(1).replace(/\.0$/, '')}K`;
  }
  const mVal = Math.round((n / 1_000_000) * 10) / 10;
  return `${mVal.toFixed(1).replace(/\.0$/, '')}M`;
}

export function inferModelContextLimit(
  modelId: string,
  customOverride?: number | null,
  measuredContextWindow?: number | null,
): ModelContextLimitInfo {
  if (
    typeof customOverride === 'number' &&
    Number.isFinite(customOverride) &&
    customOverride >= MIN_CONTEXT_WINDOW_TOKENS
  ) {
    const limitTokens = Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, customOverride));
    return {
      limitTokens,
      source: 'manual',
      label: `自定义 ${formatCompactTokens(limitTokens)}`,
    };
  }

  if (
    typeof measuredContextWindow === 'number' &&
    Number.isFinite(measuredContextWindow) &&
    measuredContextWindow >= MIN_CONTEXT_WINDOW_TOKENS
  ) {
    const limitTokens = Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, measuredContextWindow));
    return {
      limitTokens,
      source: 'measured',
      label: `接口实测 ${formatCompactTokens(limitTokens)}`,
    };
  }

  const normalized = typeof modelId === 'string' ? modelId.trim().toLowerCase() : '';

  if (/gemini[-_/.]?(?:1\.5|2(?:\.\d+)?|3(?:\.\d+)?)/i.test(normalized)) {
    return { limitTokens: 1_000_000, source: 'inferred', label: 'Gemini 1M' };
  }
  if (/claude[-_/.]?(?:3[.-]?[57]|4|sonnet-4|opus-4|haiku-4)/i.test(normalized) || /claude/i.test(normalized)) {
    return { limitTokens: 200_000, source: 'inferred', label: 'Claude 200K' };
  }
  if (/(?:gpt-4o|gpt-4\.1|gpt-5|(?:^|[/:-])o[134](?:$|[-._:]))/i.test(normalized)) {
    return { limitTokens: 128_000, source: 'inferred', label: 'OpenAI 128K' };
  }
  if (/deepseek|1214/i.test(normalized)) {
    return { limitTokens: 128_000, source: 'inferred', label: 'DeepSeek 128K' };
  }
  if (/qwen(?:2\.5|3|-|\/)|qwq/i.test(normalized)) {
    return { limitTokens: 128_000, source: 'inferred', label: 'Qwen 128K' };
  }
  if (/llama|ollama|mistral|gemma|phi|local/i.test(normalized)) {
    return { limitTokens: 32_000, source: 'inferred', label: 'Llama/Ollama 32K' };
  }
  return { limitTokens: 128_000, source: 'inferred', label: '默认 128K' };
}

/**
 * Returns context usage percentage clamped to `[0, 100]`, or `null` when either input
 * is missing/invalid or `limitTokens <= 0`. Never fabricates `0%` for missing data.
 */
export function computeContextUsedPercent(
  usedTokens: number | null | undefined,
  limitTokens: number | null | undefined,
): number | null {
  if (
    usedTokens === null ||
    usedTokens === undefined ||
    limitTokens === null ||
    limitTokens === undefined ||
    !Number.isFinite(usedTokens) ||
    !Number.isFinite(limitTokens) ||
    usedTokens < 0 ||
    limitTokens <= 0
  ) {
    return null;
  }
  return Math.min(100, Math.max(0, (usedTokens / limitTokens) * 100));
}

/**
 * Formats a context/cache percentage without misleading rounding:
 * - `null / undefined / NaN / <0` -> `'—'`
 * - `0` -> `'0%'`
 * - `0 < pct < 0.05` -> `'<0.1%'`
 * - integer after 1-decimal rounding -> `'25%'`
 * - otherwise 1 decimal place -> `'13.6%'`
 */
export function formatContextUsedPercent(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct) || pct < 0) {
    return '—';
  }
  if (pct === 0) return '0%';
  if (pct > 0 && pct < 0.05) return '<0.1%';
  const rounded1 = Math.round(pct * 10) / 10;
  if (Math.abs(rounded1 - Math.round(rounded1)) < 1e-9) {
    return `${Math.round(rounded1)}%`;
  }
  return `${rounded1.toFixed(1)}%`;
}

export function computeBudgetBuckets(input: {
  used: number;
  budget: number;
  compactThresholdRatio?: number;
  categories: readonly BudgetCategoryInput[];
}): BudgetBucketsResult {
  const ratio =
    typeof input.compactThresholdRatio === 'number' &&
    Number.isFinite(input.compactThresholdRatio) &&
    input.compactThresholdRatio > 0 &&
    input.compactThresholdRatio <= 1
      ? input.compactThresholdRatio
      : 0.75;

  const safeUsed =
    typeof input.used === 'number' && Number.isFinite(input.used) && input.used >= 0
      ? Math.round(input.used)
      : 0;

  if (
    typeof input.budget !== 'number' ||
    !Number.isFinite(input.budget) ||
    input.budget <= 0
  ) {
    return {
      used: safeUsed,
      budget: 0,
      remaining: 0,
      usedPct: null,
      rawUsedPct: null,
      compactLineTokens: 0,
      distToCompactTokens: 0,
      needsCompactionWarning: false,
      level: 'unknown',
      buckets: input.categories.map((c) => ({
        ...c,
        tokens: Math.max(0, Math.round(Number.isFinite(c.tokens) ? c.tokens : 0)),
        sharePct: null,
      })),
    };
  }

  const safeBudget = Math.round(input.budget);
  const rawUsedPct = (safeUsed / safeBudget) * 100;
  const usedPct = computeContextUsedPercent(safeUsed, safeBudget);
  const remaining = Math.max(0, safeBudget - safeUsed);
  const compactLineTokens = Math.round(safeBudget * ratio);
  const distToCompactTokens = Math.max(0, compactLineTokens - safeUsed);
  const needsCompactionWarning = safeUsed >= compactLineTokens;

  let level: BudgetLevel = 'normal';
  if (rawUsedPct > 100) {
    level = 'overflow';
  } else if (rawUsedPct >= 90) {
    level = 'critical';
  } else if (rawUsedPct >= ratio * 100) {
    level = 'warn';
  }

  const rawBuckets = input.categories.map((c) => {
    const cleanTokens = Math.max(0, Math.round(Number.isFinite(c.tokens) ? c.tokens : 0));
    return {
      ...c,
      tokens: cleanTokens,
      rawShare: (cleanTokens / safeBudget) * 100,
    };
  });
  // BUG-18 FIX: Calibrate category shares when sum of category tokens exceeds `safeBudget`
  // or rounding pushes total stacked bar share past 100%.
  const sumRawShare = rawBuckets.reduce((s, b) => s + b.rawShare, 0);
  const scale = sumRawShare > 100 ? 100 / sumRawShare : 1;
  const buckets: BudgetBucketItem[] = rawBuckets.map(({ rawShare, ...rest }) => ({
    ...rest,
    sharePct: Math.min(100, Math.max(0, rawShare * scale)),
  }));

  return {
    used: safeUsed,
    budget: safeBudget,
    remaining,
    usedPct,
    rawUsedPct,
    compactLineTokens,
    distToCompactTokens,
    needsCompactionWarning,
    level,
    buckets,
  };
}

/**
 * Computes single-turn prompt cache hit rate.
 * Strictly returns `hitPct: null` when `cachedInputTokens` is absent (never fabricates `0%`).
 * Assumes `promptTokens` already represents total input tokens including cached tokens
 * (normalized inside `ai-client.ts` across OpenAI, DeepSeek, Anthropic, and Gemini).
 */
export function computeTurnCacheHitRate(
  telemetry?: AiMessageTelemetry | null,
): TurnCacheHitRateResult {
  if (!telemetry) {
    return { hitPct: null, cachedTokens: 0, totalInputTokens: 0 };
  }

  const rawPrompt =
    typeof telemetry.promptTokens === 'number' &&
    Number.isFinite(telemetry.promptTokens) &&
    telemetry.promptTokens > 0
      ? telemetry.promptTokens
      : 0;

  if (
    telemetry.cachedInputTokens === undefined ||
    telemetry.cachedInputTokens === null ||
    !Number.isFinite(telemetry.cachedInputTokens) ||
    telemetry.cachedInputTokens < 0
  ) {
    return { hitPct: null, cachedTokens: 0, totalInputTokens: rawPrompt };
  }

  const cachedTokens = Math.round(telemetry.cachedInputTokens);
  const totalInputTokens = rawPrompt > 0 ? Math.round(rawPrompt) : cachedTokens;
  if (totalInputTokens <= 0) {
    return { hitPct: null, cachedTokens: 0, totalInputTokens: 0 };
  }

  const hitPct = Math.min(100, Math.max(0, (cachedTokens / totalInputTokens) * 100));
  return {
    hitPct,
    cachedTokens,
    totalInputTokens,
  };
}

/**
 * Computes session-wide weighted prompt cache hit rate by summing cached tokens
 * and total input tokens across all evaluable assistant turns FIRST, then dividing.
 * Never averages turn-level percentages.
 */
export function computeSessionCacheHitRate(
  messages: readonly AiMessageRecord[],
): SessionCacheHitRateResult {
  let totalCachedTokens = 0;
  let totalInputTokens = 0;
  let evaluatedTurns = 0;

  for (const msg of messages) {
    if (
      msg.role !== 'assistant' ||
      msg.kind === 'context_divider' ||
      msg.kind === 'compaction_anchor'
    ) {
      continue;
    }
    const turn = computeTurnCacheHitRate(msg.telemetry);
    if (turn.hitPct === null || turn.totalInputTokens <= 0) continue;
    totalCachedTokens += turn.cachedTokens;
    totalInputTokens += turn.totalInputTokens;
    evaluatedTurns++;
  }

  if (evaluatedTurns === 0 || totalInputTokens <= 0) {
    return {
      hitPct: null,
      totalCachedTokens: 0,
      totalInputTokens: 0,
      evaluatedTurns: 0,
    };
  }

  return {
    hitPct: Math.min(100, Math.max(0, (totalCachedTokens / totalInputTokens) * 100)),
    totalCachedTokens,
    totalInputTokens,
    evaluatedTurns,
  };
}

export function computeDualCacheMetrics(
  messages: readonly AiMessageRecord[],
  nowMs: number = Date.now(),
): DualCacheMetricsResult {
  let lastAssistant: AiMessageRecord | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (
      m.role === 'assistant' &&
      m.kind !== 'context_divider' &&
      m.kind !== 'compaction_anchor' &&
      !m.error &&
      !m.errorInfo
    ) {
      lastAssistant = m;
      break;
    }
  }

  const turn = computeTurnCacheHitRate(lastAssistant?.telemetry);
  const session = computeSessionCacheHitRate(messages);

  const lastCallAt =
    lastAssistant && typeof lastAssistant.createdAt === 'number' && Number.isFinite(lastAssistant.createdAt)
      ? lastAssistant.createdAt
      : null;

  let warmth: CacheWarmthInfo = {
    isWarm: false,
    remainingSec: 0,
    lastCallAt,
  };
  if (lastCallAt !== null) {
    const elapsedSec = Math.max(0, Math.floor((nowMs - lastCallAt) / 1000));
    const remainingSec = Math.max(0, PREFIX_CACHE_WARMTH_TTL_SEC - elapsedSec);
    warmth = {
      isWarm: remainingSec > 0,
      remainingSec,
      lastCallAt,
    };
  }

  let summaryText = '';
  if (turn.hitPct !== null && session.hitPct !== null) {
    const turnStr = formatContextUsedPercent(turn.hitPct);
    const sessionStr = formatContextUsedPercent(session.hitPct);
    summaryText =
      turnStr !== sessionStr || session.evaluatedTurns > 1
        ? `本轮缓存 ${turnStr} · 累计缓存 ${sessionStr}`
        : `缓存命中 ${turnStr}`;
  } else if (session.hitPct !== null) {
    summaryText = `累计缓存 ${formatContextUsedPercent(session.hitPct)}`;
  } else if (turn.hitPct !== null) {
    summaryText = `本轮缓存 ${formatContextUsedPercent(turn.hitPct)}`;
  }

  return {
    turn,
    session,
    warmth,
    summaryText,
  };
}
