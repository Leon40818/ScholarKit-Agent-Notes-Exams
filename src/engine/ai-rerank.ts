/**
 * ScholarKit v4.8 Multi-Provider Cross-Encoder Rerank Engine (Clean-Room MIT).
 *
 * Capabilities & Security Invariants:
 * - Multi-provider protocol normalization:
 *   * `openai-compatible` / SiliconFlow / Jina (`{baseUrl}/rerank` -> `results[]`)
 *   * `cohere` (`{baseUrl}/v2/rerank` -> `results[]`)
 *   * `voyage` (`{baseUrl}/rerank` -> `data[]`)
 *   * `dashscope` (`{origin}/api/v1/services/rerank/text-rerank/text-rerank` -> `output.results[]`)
 * - Raw logit auto-Sigmoid normalization when any returned score falls outside `[0, 1]`,
 *   filtering `NaN`/`Infinity` and safely handling partial `top_n` index subsets (`0 <= idx < N`).
 * - Strict Fail-Closed CORS Proxy & Anti-SSRF Guard:
 *   * Never falls back to direct connection when `useCorsProxy` is enabled and `validateCorsProxyUrl` fails.
 *   * Blocks loopback (`localhost`, `127.0.0.0/8`, `::1`), RFC1918/link-local/ULA private IPs
 *     (`10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `fc00::/7`, `fe80::/10`), and non-`https://`
 *     targets from routing through a remote proxy.
 *   * NEVER forwards `customHeadersJson`; sanitizes all error strings via `redactSecrets`.
 * - Session-level Rerank LRU cache (cap 24, TTL 10 min, cleared on `AI_VAULT_RESET_EVENT`)
 *   enabling 0ms / $0 local `Top-N` & `Threshold` slider re-slicing in the retrieval sandbox.
 */

import {
  AI_VAULT_RESET_EVENT,
  DEFAULT_CORS_PROXY_URL,
  collectSecretsForRedaction,
  getActiveAiProfile,
  getEnabledApiKeys,
  isHttpOrigin,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiConfigState,
  type AiRerankConfig,
  type AiRerankProvider,
} from './ai-config';
import { redactSecrets } from './ai-client';
import { computeContentHash } from './rag-chunks';

export const MAX_RERANK_DOCUMENTS = 24;
export const MAX_RERANK_DOC_CHARS = 1_600;
export const DEFAULT_RERANK_TIMEOUT_MS = 5_000;
export const DEFAULT_RERANK_THRESHOLD = 0.35;
export const DEFAULT_RERANK_TOP_N = 5;

const RERANK_LRU_CAP = 24;
const RERANK_LRU_TTL_MS = 10 * 60 * 1000;

export interface ResolvedRerankConfig {
  enabled: boolean;
  provider: AiRerankProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  topN: number;
  threshold: number;
  fingerprint: string;
}

export interface RerankScoreItem {
  index: number;
  score: number;
}

export interface ParsedRerankPayload {
  items: RerankScoreItem[];
  normalizedFromLogits: boolean;
}

export interface RerankTransportOptions {
  useCorsProxy?: boolean;
  corsProxyUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  aiConfig?: Partial<AiConfigState> | null;
  extraSecrets?: readonly string[];
  nowMs?: number;
  bypassCache?: boolean;
}

export class RerankHttpError extends Error {
  readonly status?: number;
  readonly persistentError: boolean;

  constructor(message: string, options?: { status?: number; persistentError?: boolean }) {
    super(message);
    this.name = 'RerankHttpError';
    this.status = options?.status;
    this.persistentError = Boolean(options?.persistentError);
  }
}

export interface RerankExecutionResult {
  scoreKind: 'relevance' | 'ranking';
  used: boolean;
  attempted: boolean;
  cacheHit: boolean;
  latencyMs: number;
  normalizedFromLogits: boolean;
  scoresByIndex: Map<number, number>;
  degraded: boolean;
  persistentError: boolean;
  httpStatus?: number;
  errorReason?: string;
  provider?: AiRerankProvider;
  model?: string;
}

export interface RerankProbeResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  topScore?: number;
  normalizedFromLogits?: boolean;
  httpStatus?: number;
  persistentError?: boolean;
}

interface CachedRerankLruEntry {
  scoresEntries: ReadonlyArray<readonly [number, number]>;
  normalizedFromLogits: boolean;
  expiresAt: number;
}

const sessionRerankLru = new Map<string, CachedRerankLruEntry>();

export function clearRerankSessionCache(): void {
  sessionRerankLru.clear();
}

export function getRerankSessionCacheSize(): number {
  return sessionRerankLru.size;
}

export function buildRerankFingerprint(cfg: {
  provider: string;
  baseUrl: string;
  model: string;
}): string {
  const cleanBase = cfg.baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  const cleanModel = cfg.model.trim().toLowerCase();
  return `${cfg.provider.trim().toLowerCase()}:${cleanBase}:${cleanModel}`;
}

export function isLoopbackHttpEndpoint(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl.trim());
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
  } catch {
    return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(baseUrl.trim());
  }
}

/**
 * Checks whether a target URL is forbidden from being routed through a remote CORS proxy (SSRF & cleartext guard).
 * Blocks:
 * - Non-HTTPS targets (`http://`, `file://`, etc.)
 * - Loopback (`localhost`, `*.localhost`, `127.0.0.0/8`, `0.0.0.0/8`, `::1`, `::`)
 * - RFC1918 private IPv4 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`)
 * - Link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`) & CGNAT (`100.64.0.0/10`)
 * - IPv6 ULA (`fc00::/7`) & IPv4-mapped IPv6 (`::ffff:...`) pointing to private/loopback ranges
 */
export function checkRemoteProxyTargetSafety(
  targetUrl: string,
): { ok: true } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { ok: false, reason: 'Invalid target URL for remote proxy' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'Remote CORS proxy strictly requires an https:// target endpoint',
    };
  }

  const rawHost = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (!rawHost) {
    return { ok: false, reason: 'Missing target hostname for remote proxy' };
  }

  if (
    rawHost === 'localhost' ||
    rawHost.endsWith('.localhost') ||
    rawHost === '::1' ||
    rawHost === '::' ||
    rawHost === '0:0:0:0:0:0:0:1' ||
    rawHost === '0:0:0:0:0:0:0:0'
  ) {
    return {
      ok: false,
      reason: 'Loopback target addresses cannot be routed through a remote CORS proxy',
    };
  }

  const checkIpv4Octets = (a: number, b: number): { ok: true } | { ok: false; reason: string } => {
    if (a === 127 || a === 0) {
      return { ok: false, reason: 'Loopback IPv4 target blocked from remote proxy' };
    }
    if (
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return {
        ok: false,
        reason: 'Private or link-local IPv4 target blocked from remote proxy',
      };
    }
    return { ok: true };
  };

  const ipv4Match = rawHost.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = [
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4]),
    ];
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return { ok: false, reason: 'Invalid IPv4 literal in target URL' };
    }
    return checkIpv4Octets(octets[0], octets[1]);
  }

  // Block pure numeric / hex hostnames if not already normalized by WHATWG URL parser
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(rawHost)) {
    return { ok: false, reason: 'Numeric IP literal blocked from remote proxy' };
  }

  // IPv6 checks (including IPv4-mapped `::ffff:a.b.c.d` and `::ffff:7f00:0001`)
  if (rawHost.includes(':')) {
    if (/^(?:fc|fd)[0-9a-f]{0,2}:/i.test(rawHost)) {
      return { ok: false, reason: 'ULA private IPv6 target blocked from remote proxy' };
    }
    if (/^fe[89ab][0-9a-f]:/i.test(rawHost)) {
      return { ok: false, reason: 'Link-local IPv6 target blocked from remote proxy' };
    }
    const v4MappedDots = rawHost.match(/::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i);
    if (v4MappedDots) {
      return checkIpv4Octets(Number(v4MappedDots[1]), Number(v4MappedDots[2]));
    }
    const v4MappedHex = rawHost.match(/::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (v4MappedHex) {
      const hi = parseInt(v4MappedHex[1], 16);
      const a = (hi >> 8) & 0xff;
      const b = hi & 0xff;
      return checkIpv4Octets(a, b);
    }
  }

  return { ok: true };
}

/**
 * Determines whether CORS proxy routing should be engaged:
 * - In Node unit tests (`typeof window === 'undefined'`), honors `useCorsProxy === true` directly so
 *   Fail-Closed proxy & SSRF unit tests execute deterministically.
 * - In browser `http:` / `https:` origins, honors `useCorsProxy === true`.
 * - In offline `file://` portable builds, skips relative `/api/...` proxy paths unless an explicit
 *   non-relative proxy URL was configured.
 */
export function shouldEngageCorsProxy(options?: {
  useCorsProxy?: boolean;
  corsProxyUrl?: string;
}): boolean {
  if (!options?.useCorsProxy) return false;
  if (typeof window === 'undefined') return true;
  if (isHttpOrigin()) return true;
  const rawProxy = (options.corsProxyUrl ?? '').trim();
  return rawProxy.length > 0 && !rawProxy.startsWith('/');
}

/**
 * Checks whether the active chat profile natively exposes a `/rerank` endpoint
 * when `rerank.mode === 'reuse_chat'`.
 */
export function checkChatProfileSupportsRerankReuse(profile: {
  provider: string;
  baseUrl: string;
  name?: string;
}): { supported: boolean; reasonZh?: string; reasonEn?: string } {
  const base = (profile.baseUrl || '').trim().toLowerCase();
  if (profile.provider === 'anthropic' || base.includes('anthropic.com')) {
    return {
      supported: false,
      reasonZh: 'Anthropic 官方接口不提供重排模型，请切换为「独立自定义重排 API」（如 SiliconFlow / Jina / Cohere）。',
      reasonEn: 'Anthropic does not expose a rerank endpoint. Switch to Custom Rerank API (e.g. SiliconFlow / Jina / Cohere).',
    };
  }
  if (profile.provider === 'gemini' || base.includes('generativelanguage.googleapis.com')) {
    return {
      supported: false,
      reasonZh: 'Gemini 官方接口不提供通用 /rerank 端点，请切换为「独立自定义重排 API」（推荐 SiliconFlow BAAI/bge-reranker-v2-m3）。',
      reasonEn: 'Gemini official API does not expose a /rerank endpoint. Switch to Custom Rerank API.',
    };
  }
  if (
    base.includes('api.openai.com') ||
    base.includes('api.deepseek.com') ||
    base.includes('api.x.ai') ||
    base.includes('moonshot.cn') ||
    base.includes('api.groq.com')
  ) {
    return {
      supported: false,
      reasonZh: '当前主聊天服务商官方接口暂未提供 /rerank 重排端点，请切换至「独立自定义重排 API」（如 SiliconFlow / Jina / Cohere / DashScope）。',
      reasonEn: 'The active chat provider does not offer a /rerank endpoint. Switch to Custom Rerank API.',
    };
  }
  return { supported: true };
}

/**
 * Suggests zero-config provider & canonical rerank model when reusing a chat profile.
 */
export function suggestRerankModelForProfile(profile: {
  provider: string;
  baseUrl: string;
}): { provider: AiRerankProvider; model: string; baseUrl: string } {
  const base = (profile.baseUrl || '').trim().replace(/\/+$/, '');
  const lower = base.toLowerCase();
  if (lower.includes('jina.ai')) {
    return {
      provider: 'jina',
      baseUrl: base || 'https://api.jina.ai/v1',
      model: 'jina-reranker-v2-base-multilingual',
    };
  }
  if (lower.includes('cohere.com') || lower.includes('cohere.ai')) {
    return {
      provider: 'cohere',
      baseUrl: base || 'https://api.cohere.com',
      model: 'rerank-v3.5',
    };
  }
  if (lower.includes('voyageai.com')) {
    return {
      provider: 'voyage',
      baseUrl: base || 'https://api.voyageai.com/v1',
      model: 'rerank-2',
    };
  }
  if (lower.includes('dashscope.aliyuncs.com')) {
    return {
      provider: 'dashscope',
      baseUrl: 'https://dashscope.aliyuncs.com',
      model: 'gte-rerank-v2',
    };
  }
  return {
    provider: 'openai-compatible',
    baseUrl: base || 'https://api.siliconflow.com/v1',
    model: 'BAAI/bge-reranker-v2-m3',
  };
}

function clampTopN(raw: unknown, fallback = DEFAULT_RERANK_TOP_N): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(2, Math.min(12, Math.round(n)));
}

function clampThreshold(raw: unknown, fallback = DEFAULT_RERANK_THRESHOLD): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(0, Math.min(0.9, n)) * 100) / 100;
}

export function resolveEffectiveRerankConfig(
  aiConfig: AiConfigState,
): ResolvedRerankConfig | null {
  const rr: AiRerankConfig | undefined = aiConfig.rerank;
  if (!rr || !rr.enabled) return null;

  const topN = clampTopN(rr.topN ?? aiConfig.ragTopN, DEFAULT_RERANK_TOP_N);
  const threshold = clampThreshold(rr.threshold, DEFAULT_RERANK_THRESHOLD);

  if (rr.mode === 'reuse_chat') {
    const activeProfile = getActiveAiProfile(aiConfig);
    if (!checkChatProfileSupportsRerankReuse(activeProfile).supported) {
      return null;
    }
    const suggested = suggestRerankModelForProfile(activeProfile);
    const apiKey = getEnabledApiKeys(activeProfile)[0]?.key?.trim() ?? '';
    const baseUrl = suggested.baseUrl.trim();
    const model = rr.model.trim() || suggested.model;
    const isLoopback = isLoopbackHttpEndpoint(baseUrl);
    if (!baseUrl || !model || (!apiKey && !isLoopback)) return null;
    return {
      enabled: true,
      provider: suggested.provider,
      baseUrl,
      apiKey,
      model,
      topN,
      threshold,
      fingerprint: buildRerankFingerprint({
        provider: suggested.provider,
        baseUrl,
        model,
      }),
    };
  }

  const baseUrl = rr.baseUrl.trim();
  const model = rr.model.trim();
  const apiKey = rr.apiKey.trim();
  const isLoopback = isLoopbackHttpEndpoint(baseUrl);
  if (!baseUrl || !model || (!apiKey && !isLoopback)) return null;
  const provider: AiRerankProvider =
    rr.provider === 'cohere' ||
    rr.provider === 'jina' ||
    rr.provider === 'dashscope' ||
    rr.provider === 'voyage'
      ? rr.provider
      : 'openai-compatible';

  return {
    enabled: true,
    provider,
    baseUrl,
    apiKey,
    model,
    topN,
    threshold,
    fingerprint: buildRerankFingerprint({ provider, baseUrl, model }),
  };
}

/**
 * Resolves the canonical `/rerank` endpoint URL across all 5 supported provider families.
 */
export function resolveRerankEndpointUrl(
  cfg: Pick<ResolvedRerankConfig, 'provider' | 'baseUrl'>,
): string {
  const checked = validateAiBaseUrl(cfg.baseUrl);
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  const base = checked.url;
  if (checked.rawOverride) return base;

  const parsed = new URL(base);
  const pathname = parsed.pathname.replace(/\/+$/, '');

  if (cfg.provider === 'cohere') {
    if (/\/rerank$/i.test(pathname)) return base;
    if (/\/v[12]$/i.test(pathname)) return `${base}/rerank`;
    return `${base}/v2/rerank`;
  }

  if (cfg.provider === 'dashscope') {
    if (/\/rerank$/i.test(pathname) || /\/text-rerank\/text-rerank$/i.test(pathname)) {
      return base;
    }
    if (/\/compatible-mode\/v1$/i.test(pathname)) {
      return `${parsed.origin}/api/v1/services/rerank/text-rerank/text-rerank`;
    }
    return `${base}/api/v1/services/rerank/text-rerank/text-rerank`;
  }

  // `openai-compatible` (SiliconFlow / vLLM / TEI / LocalAI), `jina`, `voyage`
  if (/\/rerank$/i.test(pathname)) return base;
  return pathname === '' || pathname === '/' ? `${base}/v1/rerank` : `${base}/rerank`;
}

/**
 * Numerically stable Sigmoid mapping raw cross-encoder logits (-inf, +inf) into (0, 1).
 */
export function sigmoidNormalizeScore(logit: number): number {
  if (logit >= 0) {
    const z = Math.exp(-logit);
    return 1 / (1 + z);
  }
  const z = Math.exp(logit);
  return z / (1 + z);
}

/**
 * Parses heterogeneous multi-vendor rerank JSON responses (`results[]`, `data[]`,
 * `output.results[]`, or root array), enforces index bounds & NaN filtering, and
 * automatically applies Sigmoid normalization when any score falls outside `[0, 1]`.
 */
export function parseRerankResponsePayload(
  payload: unknown,
  documentCount: number,
): ParsedRerankPayload {
  if (documentCount <= 0 || payload === null || payload === undefined) {
    return { items: [], normalizedFromLogits: false };
  }

  let rawList: unknown[] | null = null;
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.results)) {
      rawList = obj.results;
    } else if (Array.isArray(obj.data)) {
      rawList = obj.data;
    } else if (
      obj.output &&
      typeof obj.output === 'object' &&
      Array.isArray((obj.output as Record<string, unknown>).results)
    ) {
      rawList = (obj.output as Record<string, unknown>).results as unknown[];
    }
  }

  if (!rawList || rawList.length === 0) {
    return { items: [], normalizedFromLogits: false };
  }

  const bestByIndex = new Map<number, number>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const rawIdx = typeof item.index === 'number' ? item.index : Number(item.index);
    if (!Number.isInteger(rawIdx) || rawIdx < 0 || rawIdx >= documentCount) {
      continue;
    }
    const rawScoreVal =
      item.relevance_score ?? item.relevanceScore ?? item.score ?? item.logit;
    const numScore =
      typeof rawScoreVal === 'number' ? rawScoreVal : Number(rawScoreVal);
    if (!Number.isFinite(numScore)) {
      continue;
    }
    const prev = bestByIndex.get(rawIdx);
    if (prev === undefined || numScore > prev) {
      bestByIndex.set(rawIdx, numScore);
    }
  }

  if (bestByIndex.size === 0) {
    return { items: [], normalizedFromLogits: false };
  }

  let hasOutOfUnitRange = false;
  for (const score of bestByIndex.values()) {
    if (score < 0 || score > 1) {
      hasOutOfUnitRange = true;
      break;
    }
  }

  const items: RerankScoreItem[] = [];
  for (const [index, rawScore] of bestByIndex.entries()) {
    const score = hasOutOfUnitRange ? sigmoidNormalizeScore(rawScore) : rawScore;
    if (Number.isFinite(score)) {
      items.push({ index, score });
    }
  }

  items.sort((a, b) => b.score - a.score || a.index - b.index);
  return {
    items,
    normalizedFromLogits: hasOutOfUnitRange,
  };
}

function createAbortError(message = 'Rerank request aborted'): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function buildRequestBodyForProvider(
  cfg: Pick<ResolvedRerankConfig, 'provider' | 'model'>,
  endpointUrl: string,
  query: string,
  clippedDocs: readonly string[],
  topN: number,
): Record<string, unknown> {
  if (cfg.provider === 'dashscope' && /\/services\/rerank\//i.test(endpointUrl)) {
    return {
      model: cfg.model,
      input: {
        query,
        documents: clippedDocs,
      },
      parameters: {
        top_n: topN,
        return_documents: false,
      },
    };
  }
  if (cfg.provider === 'voyage') {
    return {
      model: cfg.model,
      query,
      documents: clippedDocs,
      top_k: topN,
      truncation: true,
    };
  }
  return {
    model: cfg.model,
    query,
    documents: clippedDocs,
    top_n: topN,
    return_documents: false,
  };
}

function collectRerankSecrets(
  cfg: Pick<ResolvedRerankConfig, 'apiKey'>,
  options?: RerankTransportOptions,
): string[] {
  return collectSecretsForRedaction(options?.aiConfig ?? null, [
    cfg.apiKey,
    ...(options?.extraSecrets ?? []),
  ]);
}

function buildRerankLruKey(
  fingerprint: string,
  query: string,
  clippedDocs: readonly string[],
  docHashes?: readonly string[],
): string {
  const normQuery = query.replace(/\s+/g, ' ').trim().toLowerCase();
  const hashesCsv = clippedDocs
    .map((doc, idx) => docHashes?.[idx] || computeContentHash(doc))
    .join(',');
  return `${fingerprint}::${normQuery}::${hashesCsv}`;
}

/**
 * Low-level strict multi-vendor rerank transport.
 * Enforces Fail-Closed proxy validation, SSRF target blocking, zero `customHeadersJson`
 * forwarding, secret redaction on all errors, and immediate `AbortError` propagation.
 */
export async function requestRerankScores(
  cfg: ResolvedRerankConfig,
  query: string,
  documents: readonly string[],
  options?: RerankTransportOptions & { docHashes?: readonly string[]; requestTopN?: number },
): Promise<ParsedRerankPayload & { cacheHit: boolean }> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const cleanQuery = query.trim();
  const slicedDocs = documents
    .slice(0, MAX_RERANK_DOCUMENTS)
    .map((d) => d.slice(0, MAX_RERANK_DOC_CHARS));
  if (!cleanQuery || slicedDocs.length === 0) {
    return { items: [], normalizedFromLogits: false, cacheHit: false };
  }

  const secrets = collectRerankSecrets(cfg, options);
  const now = options?.nowMs ?? Date.now();
  const lruKey = buildRerankLruKey(
    cfg.fingerprint,
    cleanQuery,
    slicedDocs,
    options?.docHashes,
  );

  if (!options?.bypassCache) {
    const cached = sessionRerankLru.get(lruKey);
    if (cached && cached.expiresAt > now) {
      sessionRerankLru.delete(lruKey);
      sessionRerankLru.set(lruKey, cached);
      return {
        items: cached.scoresEntries
          .filter(([idx]) => idx >= 0 && idx < slicedDocs.length)
          .map(([index, score]) => ({ index, score })),
        normalizedFromLogits: cached.normalizedFromLogits,
        cacheHit: true,
      };
    }
    if (cached) sessionRerankLru.delete(lruKey);
  }

  let targetUrl: string;
  try {
    targetUrl = resolveRerankEndpointUrl(cfg);
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err), secrets);
    throw new RerankHttpError(msg, { persistentError: false });
  }

  // Strictly minimal headers: NEVER forward `customHeadersJson`!
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(cfg.apiKey.trim() ? { Authorization: `Bearer ${cfg.apiKey.trim()}` } : {}),
  };

  // Request scores for all candidate docs (<=24) so Session LRU supports 0ms Top-N & Threshold re-slicing
  const effectiveRequestTopN = Math.min(
    slicedDocs.length,
    Math.max(1, options?.requestTopN ?? slicedDocs.length),
  );
  const body = buildRequestBodyForProvider(
    cfg,
    targetUrl,
    cleanQuery.slice(0, 1200),
    slicedDocs,
    effectiveRequestTopN,
  );

  const proxyEngaged = shouldEngageCorsProxy(options);
  let proxyEndpoint = '';
  if (proxyEngaged) {
    const checkedProxy = validateCorsProxyUrl(
      options?.corsProxyUrl?.trim() || DEFAULT_CORS_PROXY_URL,
    );
    if (!checkedProxy.ok) {
      // Fail-Closed: NEVER fall through to direct fetch when proxy validation fails
      throw new RerankHttpError(
        redactSecrets(`CORS proxy validation failed: ${checkedProxy.error}`, secrets),
        { persistentError: false },
      );
    }
    const targetSafety = checkRemoteProxyTargetSafety(targetUrl);
    if (!targetSafety.ok) {
      // Fail-Closed Anti-SSRF: NEVER route loopback, RFC1918, ULA, or non-HTTPS via remote proxy
      throw new RerankHttpError(
        redactSecrets(`CORS proxy target blocked: ${targetSafety.reason}`, secrets),
        { persistentError: false },
      );
    }
    proxyEndpoint = checkedProxy.url;
  }

  const timeoutMs = Math.max(200, options?.timeoutMs ?? DEFAULT_RERANK_TIMEOUT_MS);
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  if (options?.signal) {
    if (options.signal.aborted) {
      throw createAbortError();
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = proxyEngaged
      ? await fetch(proxyEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: targetUrl,
            method: 'POST',
            headers,
            body,
          }),
          signal: controller.signal,
        })
      : await fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });

    if (options?.signal?.aborted) {
      throw createAbortError();
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const status = res.status;
      const persistentError = status === 401 || status === 403 || status === 404;
      const cleanSnippet = redactSecrets(errText.replace(/\s+/g, ' ').trim(), secrets).slice(
        0,
        180,
      );
      const detail = cleanSnippet ? `: ${cleanSnippet}` : '';
      throw new RerankHttpError(`Rerank HTTP ${status}${detail}`, {
        status,
        persistentError,
      });
    }

    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      throw new RerankHttpError('Malformed JSON in rerank response', {
        persistentError: false,
      });
    }

    const parsed = parseRerankResponsePayload(payload, slicedDocs.length);
    if (parsed.items.length === 0) {
      throw new RerankHttpError('Rerank response contained 0 valid document indices', {
        persistentError: false,
      });
    }

    if (!options?.bypassCache) {
      if (sessionRerankLru.size >= RERANK_LRU_CAP) {
        const oldestKey = sessionRerankLru.keys().next().value;
        if (oldestKey !== undefined) sessionRerankLru.delete(oldestKey);
      }
      sessionRerankLru.set(lruKey, {
        scoresEntries: parsed.items.map((it) => [it.index, it.score] as const),
        normalizedFromLogits: parsed.normalizedFromLogits,
        expiresAt: (options?.nowMs ?? Date.now()) + RERANK_LRU_TTL_MS,
      });
    }

    return {
      ...parsed,
      cacheHit: false,
    };
  } catch (err) {
    // External caller abort MUST immediately rethrow AbortError without silent fallback!
    if (options?.signal?.aborted) {
      throw createAbortError();
    }
    if (timedOut) {
      throw new RerankHttpError(`Rerank request timed out after ${timeoutMs}ms`, {
        persistentError: false,
      });
    }
    if (err instanceof RerankHttpError) {
      throw new RerankHttpError(redactSecrets(err.message, secrets), {
        status: err.status,
        persistentError: err.persistentError,
      });
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new RerankHttpError(redactSecrets(rawMsg || 'Rerank network error', secrets), {
      persistentError: false,
    });
  } finally {
    globalThis.clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * High-level Stage-3 Cross-Encoder Rerank executor implementing the full fallback matrix:
 * - HTTP 401 / 403 / 404 -> fallback `scoreKind: 'ranking'`, `persistentError: true`
 * - HTTP 400 / 422 / 429 / 5xx / timeout / CORS / proxy / malformed JSON / 0 valid indices
 *   -> fallback `scoreKind: 'ranking'`, `persistentError: false`
 * - External `AbortSignal.aborted` -> immediately rethrows `AbortError`
 */
export async function rerankDocumentsWithFallback(
  cfg: ResolvedRerankConfig | null,
  query: string,
  documents: readonly string[],
  options?: RerankTransportOptions & { docHashes?: readonly string[] },
): Promise<RerankExecutionResult> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  if (!cfg || !cfg.enabled || documents.length === 0 || !query.trim()) {
    return {
      scoreKind: 'ranking',
      used: false,
      attempted: false,
      cacheHit: false,
      latencyMs: 0,
      normalizedFromLogits: false,
      scoresByIndex: new Map(),
      degraded: false,
      persistentError: false,
    };
  }

  const startedAt = Date.now();
  try {
    const res = await requestRerankScores(cfg, query, documents, options);
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const scoresByIndex = new Map<number, number>();
    for (const item of res.items) {
      scoresByIndex.set(item.index, item.score);
    }
    return {
      scoreKind: 'relevance',
      used: true,
      attempted: true,
      cacheHit: res.cacheHit,
      latencyMs,
      normalizedFromLogits: res.normalizedFromLogits,
      scoresByIndex,
      degraded: false,
      persistentError: false,
      provider: cfg.provider,
      model: cfg.model,
    };
  } catch (err) {
    if (options?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const secrets = collectRerankSecrets(cfg, options);
    const status = err instanceof RerankHttpError ? err.status : undefined;
    const persistentError =
      err instanceof RerankHttpError
        ? err.persistentError
        : status === 401 || status === 403 || status === 404;
    const errorReason = redactSecrets(
      err instanceof Error ? err.message : String(err),
      secrets,
    ).slice(0, 200);

    return {
      scoreKind: 'ranking',
      used: false,
      attempted: true,
      cacheHit: false,
      latencyMs,
      normalizedFromLogits: false,
      scoresByIndex: new Map(),
      degraded: true,
      persistentError,
      ...(status !== undefined ? { httpStatus: status } : {}),
      errorReason,
      provider: cfg.provider,
      model: cfg.model,
    };
  }
}

/**
 * Lightweight live probe for Step 4 "Test Rerank" button & diagnostics.
 */
export async function testRerankConnection(
  cfg: ResolvedRerankConfig,
  options?: RerankTransportOptions,
): Promise<RerankProbeResult> {
  const startedAt = Date.now();
  const sampleQuery = 'Why does Strict Two-Phase Locking prevent cascading aborts?';
  const sampleDocs = [
    'Strict 2PL holds all exclusive write locks until transaction commit or abort, preventing dirty reads and cascading rollbacks.',
    'CSS Grid Layout arranges user interface containers along rows and columns.',
  ];
  try {
    const res = await requestRerankScores(cfg, sampleQuery, sampleDocs, {
      ...options,
      bypassCache: true,
      timeoutMs: options?.timeoutMs ?? DEFAULT_RERANK_TIMEOUT_MS,
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const topScore = res.items[0]?.score ?? 0;
    return {
      ok: true,
      latencyMs,
      topScore,
      normalizedFromLogits: res.normalizedFromLogits,
      message: `Rerank OK (${latencyMs}ms · top=${topScore.toFixed(3)}${res.normalizedFromLogits ? ' · sigmoid' : ''})`,
    };
  } catch (err) {
    if (options?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const secrets = collectRerankSecrets(cfg, options);
    const status = err instanceof RerankHttpError ? err.status : undefined;
    const persistentError = err instanceof RerankHttpError ? err.persistentError : false;
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), secrets);
    return {
      ok: false,
      latencyMs,
      message: safeMsg,
      ...(status !== undefined ? { httpStatus: status } : {}),
      persistentError,
    };
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener(AI_VAULT_RESET_EVENT, () => {
    clearRerankSessionCache();
  });
}
