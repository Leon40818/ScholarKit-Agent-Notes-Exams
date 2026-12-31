import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_CORS_PROXY_URL,
  getActiveAiProfile,
  getEnabledApiKeys,
  isHttpOrigin,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiConfigState,
  type AiEmbeddingConfig,
} from './ai-config';
import type { PassageChunk } from './rag-chunks';

/**
 * Tier 1 (.skemb) & Tier 2 (BYOK) Quantized Int8 Vector Record.
 * STRICT ISOLATION INVARIANT:
 * Stored ONLY in dedicated `ScholarKitVectorCacheDB` — NEVER in `ScholarKitDB`
 * and NEVER exported into `.scholarkit.json` progress backups.
 */
export interface CachedVectorRecord {
  /** Composite key: `${courseId}::${modelFingerprint}::${chunkId}` */
  id: string;
  courseId: string;
  chunkId: string;
  contentHash: string;
  modelFingerprint: string;
  dim: number;
  scale: number;
  /** Quantized signed Int8 bytes stored compactly as ArrayBuffer / Int8Array. */
  qVec: Int8Array;
  updatedAt: number;
}

export interface SkembBundleV1 {
  format: 'skemb-v1';
  courseId: string;
  modelFingerprint: string;
  dim: number;
  chunks: Array<{
    chunkId: string;
    contentHash: string;
    scale: number;
    /** Base64-encoded Int8Array bytes */
    qBase64: string;
  }>;
}

class ScholarKitVectorCacheDB extends Dexie {
  vectors!: Table<CachedVectorRecord, string>;

  constructor() {
    super('ScholarKitVectorCacheDB');
    this.version(1).stores({
      vectors: 'id, courseId, [courseId+modelFingerprint], updatedAt',
    });
  }
}

const vectorDb = new ScholarKitVectorCacheDB();
const memoryVectorFallback = new Map<string, CachedVectorRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function quantizeVectorInt8(vec: readonly number[]): { q: Int8Array; scale: number } {
  let maxAbs = 0;
  for (let i = 0; i < vec.length; i++) {
    const abs = Math.abs(vec[i]);
    if (abs > maxAbs) maxAbs = abs;
  }
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const q = new Int8Array(vec.length);
  if (maxAbs > 0) {
    for (let i = 0; i < vec.length; i++) {
      q[i] = Math.max(-127, Math.min(127, Math.round(vec[i] / scale)));
    }
  }
  return { q, scale };
}

export function dequantizeVectorInt8(q: Int8Array, scale: number): Float32Array {
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) {
    out[i] = q[i] * scale;
  }
  return out;
}

export function cosineSimilarityInt8(a: Int8Array, b: Int8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA * normB);
  return denom > 0 ? dot / denom : 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToInt8(b64: string): Int8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int8Array(u8.buffer);
}

export function encodeSkembBundle(
  courseId: string,
  modelFingerprint: string,
  entries: ReadonlyArray<{ chunkId: string; contentHash: string; vector: readonly number[] }>,
): SkembBundleV1 {
  const dim = entries[0]?.vector.length ?? 0;
  return {
    format: 'skemb-v1',
    courseId,
    modelFingerprint,
    dim,
    chunks: entries.map((e) => {
      const { q, scale } = quantizeVectorInt8(e.vector);
      return {
        chunkId: e.chunkId,
        contentHash: e.contentHash,
        scale,
        qBase64: bytesToBase64(new Uint8Array(q.buffer, q.byteOffset, q.byteLength)),
      };
    }),
  };
}

export function decodeSkembBundle(bundle: SkembBundleV1): CachedVectorRecord[] {
  if (!bundle || bundle.format !== 'skemb-v1' || !Array.isArray(bundle.chunks)) return [];
  const now = Date.now();
  return bundle.chunks.map((c) => ({
    id: `${bundle.courseId}::${bundle.modelFingerprint}::${c.chunkId}`,
    courseId: bundle.courseId,
    chunkId: c.chunkId,
    contentHash: c.contentHash,
    modelFingerprint: bundle.modelFingerprint,
    dim: bundle.dim,
    scale: c.scale,
    qVec: base64ToInt8(c.qBase64),
    updatedAt: now,
  }));
}

export function buildEmbeddingFingerprint(cfg: {
  provider: string;
  baseUrl: string;
  model: string;
  dimensions?: number | null;
}): string {
  const cleanBase = cfg.baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  const cleanModel = cfg.model.trim().toLowerCase();
  const dimPart = cfg.dimensions && cfg.dimensions > 0 ? `@${cfg.dimensions}` : '';
  return `${cfg.provider}:${cleanBase}:${cleanModel}${dimPart}`;
}

export interface ResolvedEmbeddingConfig {
  enabled: boolean;
  provider: 'openai-compatible' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions?: number | null;
  fingerprint: string;
}

/**
 * Detects whether the active chat provider exposes an `/embeddings` (or Gemini `embedContent`) endpoint
 * so "Reuse chat API" can warn clearly when the active chat provider is Anthropic/DeepSeek/xAI/Moonshot.
 */
export function checkChatProfileSupportsEmbeddingReuse(profile: {
  provider: string;
  baseUrl: string;
  name?: string;
}): { supported: boolean; reasonZh?: string; reasonEn?: string } {
  const base = (profile.baseUrl || '').toLowerCase();
  if (profile.provider === 'anthropic' || base.includes('anthropic.com')) {
    return {
      supported: false,
      reasonZh: 'Anthropic Claude 官方接口暂不提供向量模型，请切换为「独立向量接口」（如 SiliconFlow / OpenAI / Gemini / Ollama）。',
      reasonEn: 'Anthropic does not offer an embeddings endpoint. Switch to Custom Embedding API (e.g. SiliconFlow / OpenAI / Gemini / Ollama).',
    };
  }
  if (base.includes('api.deepseek.com')) {
    return {
      supported: false,
      reasonZh: 'DeepSeek 官方接口暂不提供向量模型，请切换为「独立向量接口」（推荐 SiliconFlow 免费 BAAI/bge-m3 或本机 Ollama）。',
      reasonEn: 'DeepSeek official API does not expose embeddings. Switch to Custom Embedding API (e.g. SiliconFlow BAAI/bge-m3 or local Ollama).',
    };
  }
  if (base.includes('api.x.ai') || base.includes('moonshot.cn') || base.includes('api.groq.com')) {
    return {
      supported: false,
      reasonZh: '当前聊天服务商暂不提供独立向量接口，请改用「独立向量接口」配置专用向量服务。',
      reasonEn: 'This chat provider does not expose an embeddings endpoint. Switch to Custom Embedding API.',
    };
  }
  return { supported: true };
}

/** Suggests the canonical zero-friction embedding model when reusing an active chat provider. */
export function suggestEmbeddingModelForProfile(profile: {
  provider: string;
  baseUrl: string;
}): { provider: 'openai-compatible' | 'gemini'; model: string; baseUrl: string } {
  const base = profile.baseUrl.trim().replace(/\/+$/, '');
  if (profile.provider === 'gemini') {
    return {
      provider: 'gemini',
      baseUrl: base || 'https://generativelanguage.googleapis.com/v1beta',
      model: 'text-embedding-004',
    };
  }
  if (/siliconflow/i.test(base)) {
    return {
      provider: 'openai-compatible',
      baseUrl: base,
      model: 'BAAI/bge-m3',
    };
  }
  if (/11434|ollama/i.test(base)) {
    return {
      provider: 'openai-compatible',
      baseUrl: base || 'http://127.0.0.1:11434/v1',
      model: 'nomic-embed-text',
    };
  }
  if (/openai\.com/i.test(base)) {
    return {
      provider: 'openai-compatible',
      baseUrl: base,
      model: 'text-embedding-3-small',
    };
  }
  return {
    provider: 'openai-compatible',
    baseUrl: base || 'https://api.openai.com/v1',
    model: 'text-embedding-3-small',
  };
}

/**
 * Unified 3A + 3B Embedding Config Resolver:
 * - `mode === 'reuse_chat'`: reuses active chat profile's API key & base URL with recommended model
 * - `mode === 'custom'`: uses independent custom Embedding API Provider / Base URL / Key / Model
 */
export function resolveEffectiveEmbeddingConfig(
  aiConfig: AiConfigState,
): ResolvedEmbeddingConfig | null {
  const emb: AiEmbeddingConfig | undefined = aiConfig.embedding;
  if (!emb || !emb.enabled) return null;

  if (emb.mode === 'reuse_chat') {
    const activeProfile = getActiveAiProfile(aiConfig);
    const suggested = suggestEmbeddingModelForProfile(activeProfile);
    const key = getEnabledApiKeys(activeProfile)[0]?.key ?? '';
    const model = emb.model.trim() || suggested.model;
    const baseUrl = suggested.baseUrl;
    const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(baseUrl);
    if (!baseUrl || !model || (!key && !isLoopback)) return null;
    return {
      enabled: true,
      provider: suggested.provider,
      baseUrl,
      apiKey: key,
      model,
      dimensions: emb.dimensions,
      fingerprint: buildEmbeddingFingerprint({
        provider: suggested.provider,
        baseUrl,
        model,
        dimensions: emb.dimensions,
      }),
    };
  }

  const baseUrl = emb.baseUrl.trim();
  const model = emb.model.trim();
  const apiKey = emb.apiKey.trim();
  const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(baseUrl);
  if (!baseUrl || !model || (!apiKey && !isLoopback)) return null;
  const provider = emb.provider === 'gemini' ? 'gemini' : 'openai-compatible';
  return {
    enabled: true,
    provider,
    baseUrl,
    apiKey,
    model,
    dimensions: emb.dimensions,
    fingerprint: buildEmbeddingFingerprint({
      provider,
      baseUrl,
      model,
      dimensions: emb.dimensions,
    }),
  };
}

export function resolveEmbeddingEndpointUrl(cfg: ResolvedEmbeddingConfig): string {
  const checked = validateAiBaseUrl(cfg.baseUrl);
  if (!checked.ok) throw new Error(checked.error);
  const base = checked.url;
  if (checked.rawOverride) return base;

  if (cfg.provider === 'gemini') {
    const withVer = /\/v\d+(?:alpha|beta)?(?:\/|$)/i.test(new URL(base).pathname)
      ? base
      : `${base}/v1beta`;
    const cleanModel = cfg.model.replace(/^models\//, '');
    return `${withVer}/models/${encodeURIComponent(cleanModel)}:embedContent`;
  }

  const pathname = new URL(base).pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/embeddings')) return base;
  return pathname === '' || pathname === '/' ? `${base}/v1/embeddings` : `${base}/embeddings`;
}

async function fetchJsonWithOptionalProxy(
  targetUrl: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  options?: { useCorsProxy?: boolean; corsProxyUrl?: string; signal?: AbortSignal },
): Promise<unknown> {
  const canUseProxy = Boolean(options?.useCorsProxy && isHttpOrigin());
  if (canUseProxy) {
    const checkedProxy = validateCorsProxyUrl(options?.corsProxyUrl || DEFAULT_CORS_PROXY_URL);
    if (checkedProxy.ok) {
      const res = await fetch(checkedProxy.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          method: 'POST',
          headers,
          body,
        }),
        signal: options?.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Embedding HTTP ${res.status}: ${text.slice(0, 180)}`);
      }
      return res.json();
    }
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options?.signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Embedding HTTP ${res.status}: ${text.slice(0, 180)}`);
  }
  return res.json();
}

export async function requestEmbeddings(
  cfg: ResolvedEmbeddingConfig,
  texts: readonly string[],
  options?: { useCorsProxy?: boolean; corsProxyUrl?: string; signal?: AbortSignal },
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const url = resolveEmbeddingEndpointUrl(cfg);

  if (cfg.provider === 'gemini') {
    const out: number[][] = [];
    for (const text of texts) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : {}),
      };
      const payload = (await fetchJsonWithOptionalProxy(
        url,
        headers,
        {
          content: { parts: [{ text: text.slice(0, 4000) }] },
          ...(cfg.dimensions && cfg.dimensions > 0 ? { outputDimensionality: cfg.dimensions } : {}),
        },
        options,
      )) as { embedding?: { values?: number[] } };
      const vec = payload?.embedding?.values;
      if (!Array.isArray(vec) || vec.length === 0) {
        throw new Error('Gemini embedding response missing values[]');
      }
      out.push(vec);
    }
    return out;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
  };
  const body: Record<string, unknown> = {
    model: cfg.model,
    input: texts.map((t) => t.slice(0, 4000)),
  };
  if (cfg.dimensions && cfg.dimensions > 0) {
    body.dimensions = cfg.dimensions;
  }
  const payload = (await fetchJsonWithOptionalProxy(url, headers, body, options)) as {
    data?: Array<{ index?: number; embedding?: number[] }>;
  };
  if (!Array.isArray(payload?.data)) {
    throw new Error('Embedding response missing data[]');
  }
  const sorted = [...payload.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return sorted.map((d) => {
    if (!Array.isArray(d.embedding)) {
      throw new Error('Embedding entry missing numeric array');
    }
    return d.embedding;
  });
}

export async function loadCachedVectorsForCourse(
  courseId: string,
  modelFingerprint: string,
): Promise<CachedVectorRecord[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryVectorFallback.values()).filter(
      (r) => r.courseId === courseId && r.modelFingerprint === modelFingerprint,
    );
  }
  try {
    return await vectorDb.vectors
      .where('[courseId+modelFingerprint]')
      .equals([courseId, modelFingerprint])
      .toArray();
  } catch {
    return Array.from(memoryVectorFallback.values()).filter(
      (r) => r.courseId === courseId && r.modelFingerprint === modelFingerprint,
    );
  }
}

export async function putCachedVectors(records: readonly CachedVectorRecord[]): Promise<void> {
  if (records.length === 0) return;
  if (!hasIndexedDb()) {
    for (const r of records) memoryVectorFallback.set(r.id, r);
    return;
  }
  try {
    await vectorDb.vectors.bulkPut([...records]);
  } catch {
    for (const r of records) memoryVectorFallback.set(r.id, r);
  }
}

export async function getVectorCacheStats(courseId?: string): Promise<{
  totalVectors: number;
  estimatedBytes: number;
}> {
  const list = hasIndexedDb()
    ? await vectorDb.vectors
        .toArray()
        .catch(() => Array.from(memoryVectorFallback.values()))
    : Array.from(memoryVectorFallback.values());
  const scoped = courseId ? list.filter((r) => r.courseId === courseId) : list;
  const estimatedBytes = scoped.reduce((sum, r) => sum + (r.qVec?.byteLength ?? 0) + 96, 0);
  return { totalVectors: scoped.length, estimatedBytes };
}

export async function clearVectorCache(courseId?: string): Promise<void> {
  if (courseId) {
    for (const [k, v] of memoryVectorFallback.entries()) {
      if (v.courseId === courseId) memoryVectorFallback.delete(k);
    }
    if (hasIndexedDb()) {
      await vectorDb.vectors.where('courseId').equals(courseId).delete().catch(() => undefined);
    }
    return;
  }
  memoryVectorFallback.clear();
  if (hasIndexedDb()) {
    await vectorDb.vectors.clear().catch(() => undefined);
  }
}

/**
 * Incrementally indexes missing/changed chunks (`contentHash` mismatch) into
 * isolated `ScholarKitVectorCacheDB` in batches of 16.
 */
export async function syncCourseVectorIndex(
  courseId: string,
  chunks: readonly PassageChunk[],
  cfg: ResolvedEmbeddingConfig,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<{ cachedCount: number; newlyEmbedded: number; coverageRatio: number }> {
  const existing = await loadCachedVectorsForCourse(courseId, cfg.fingerprint);
  const existingByChunk = new Map(existing.map((r) => [r.chunkId, r]));

  const missing = chunks.filter((ch) => {
    const prev = existingByChunk.get(ch.chunkId);
    return !prev || prev.contentHash !== ch.contentHash;
  });

  let newlyEmbedded = 0;
  const BATCH_SIZE = 16;
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const vectors = await requestEmbeddings(
      cfg,
      batch.map((b) => b.combinedText),
      options,
    );
    const now = Date.now();
    const toStore: CachedVectorRecord[] = [];
    for (let j = 0; j < batch.length; j++) {
      const vec = vectors[j];
      if (!vec) continue;
      const { q, scale } = quantizeVectorInt8(vec);
      toStore.push({
        id: `${courseId}::${cfg.fingerprint}::${batch[j].chunkId}`,
        courseId,
        chunkId: batch[j].chunkId,
        contentHash: batch[j].contentHash,
        modelFingerprint: cfg.fingerprint,
        dim: vec.length,
        scale,
        qVec: q,
        updatedAt: now,
      });
    }
    await putCachedVectors(toStore);
    newlyEmbedded += toStore.length;
    const baseCached = chunks.length - missing.length;
    options?.onProgress?.(baseCached + newlyEmbedded, chunks.length);
  }

  const totalCached = chunks.length - missing.length + newlyEmbedded;
  const coverageRatio = chunks.length > 0 ? totalCached / chunks.length : 0;
  return { cachedCount: totalCached, newlyEmbedded, coverageRatio };
}

const attemptedPrebuiltSkembKeys = new Set<string>();

/**
 * Tier-1 optional prebuilt `.skemb.json` hydration for hosted HTTP(S) Studio builds.
 * STRICT PRIVACY INVARIANT: Never fetches anything on `file://` (portable offline builds).
 */
export async function tryHydratePrebuiltSkemb(
  courseId: string,
  expectedFingerprint: string,
  options?: { signal?: AbortSignal },
): Promise<number> {
  if (!isHttpOrigin()) return 0;
  const key = `${courseId}::${expectedFingerprint}`;
  if (attemptedPrebuiltSkembKeys.has(key)) return 0;
  attemptedPrebuiltSkembKeys.add(key);

  try {
    const res = await fetch(`./skemb/${encodeURIComponent(courseId)}.skemb.json`, {
      method: 'GET',
      cache: 'force-cache',
      signal: options?.signal,
    });
    if (!res.ok) return 0;
    const bundle = (await res.json()) as SkembBundleV1;
    if (
      !bundle ||
      bundle.format !== 'skemb-v1' ||
      bundle.courseId !== courseId ||
      bundle.modelFingerprint !== expectedFingerprint
    ) {
      return 0;
    }
    const decoded = decodeSkembBundle(bundle);
    if (decoded.length > 0) {
      await putCachedVectors(decoded);
    }
    return decoded.length;
  } catch {
    return 0;
  }
}

/**
 * Computes semantic cosine similarity map for `query` strictly when cached vector
 * coverage >= 95% AND modelFingerprint matches (zero-noise coverage gate).
 */
export async function querySemanticScoresWithCoverageGate(
  courseId: string,
  chunks: readonly PassageChunk[],
  query: string,
  cfg: ResolvedEmbeddingConfig,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    signal?: AbortSignal;
    minCoverageRatio?: number;
  },
): Promise<{ scores: Map<string, number>; coverageRatio: number; passedGate: boolean }> {
  const minCoverage = options?.minCoverageRatio ?? 0.95;
  const scores = new Map<string, number>();
  if (chunks.length === 0 || !query.trim()) {
    return { scores, coverageRatio: 0, passedGate: false };
  }

  const cached = await loadCachedVectorsForCourse(courseId, cfg.fingerprint);
  const validByChunk = new Map<string, CachedVectorRecord>();
  const hashByChunk = new Map(chunks.map((c) => [c.chunkId, c.contentHash]));
  for (const rec of cached) {
    if (hashByChunk.get(rec.chunkId) === rec.contentHash) {
      validByChunk.set(rec.chunkId, rec);
    }
  }

  const coverageRatio = validByChunk.size / chunks.length;
  if (coverageRatio < minCoverage) {
    return { scores, coverageRatio, passedGate: false };
  }

  const [queryVec] = await requestEmbeddings(cfg, [query], options);
  if (!queryVec || queryVec.length === 0) {
    return { scores, coverageRatio, passedGate: false };
  }
  const { q: qQuery } = quantizeVectorInt8(queryVec);
  for (const [chunkId, rec] of validByChunk.entries()) {
    if (rec.qVec.length !== qQuery.length) continue;
    const sim = cosineSimilarityInt8(qQuery, rec.qVec);
    if (sim > 0) scores.set(chunkId, sim);
  }
  return { scores, coverageRatio, passedGate: true };
}
