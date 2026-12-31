import Dexie, { type Table } from 'dexie';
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
  type AiEmbeddingConfig,
} from './ai-config';
import { redactSecrets } from './ai-client';
import {
  checkRemoteProxyTargetSafety,
  shouldEngageCorsProxy,
} from './ai-rerank';
import type { CompiledCourse, SearchDocument } from '@schema/index';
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

export function resolveEmbeddingEndpointUrl(
  cfg: ResolvedEmbeddingConfig,
  batch = false,
): string {
  const checked = validateAiBaseUrl(cfg.baseUrl);
  if (!checked.ok) throw new Error(checked.error);
  const base = checked.url;
  if (checked.rawOverride) return base;

  if (cfg.provider === 'gemini') {
    const withVer = /\/v\d+(?:alpha|beta)?(?:\/|$)/i.test(new URL(base).pathname)
      ? base
      : `${base}/v1beta`;
    const cleanModel = cfg.model.replace(/^models\//, '');
    const action = batch ? 'batchEmbedContents' : 'embedContent';
    return `${withVer}/models/${encodeURIComponent(cleanModel)}:${action}`;
  }

  const pathname = new URL(base).pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/embeddings')) return base;
  return pathname === '' || pathname === '/' ? `${base}/v1/embeddings` : `${base}/embeddings`;
}

async function fetchJsonWithOptionalProxy(
  targetUrl: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    signal?: AbortSignal;
    secrets?: readonly string[];
  },
): Promise<unknown> {
  const secrets = [...(options?.secrets ?? [])];
  if (headers.Authorization?.startsWith('Bearer ')) {
    const token = headers.Authorization.slice('Bearer '.length).trim();
    if (token.length >= 6) secrets.push(token);
  }
  if (headers['x-goog-api-key'] && headers['x-goog-api-key'].trim().length >= 6) {
    secrets.push(headers['x-goog-api-key'].trim());
  }

  const proxyEngaged = shouldEngageCorsProxy(options);
  if (proxyEngaged) {
    const checkedProxy = validateCorsProxyUrl(
      options?.corsProxyUrl?.trim() || DEFAULT_CORS_PROXY_URL,
    );
    if (!checkedProxy.ok) {
      // Fail-Closed (EGM R1-P0-3): NEVER silently fall through to direct connection
      throw new Error(
        redactSecrets(`CORS proxy validation failed: ${checkedProxy.error}`, secrets),
      );
    }
    const targetSafety = checkRemoteProxyTargetSafety(targetUrl);
    if (!targetSafety.ok) {
      // Fail-Closed Anti-SSRF: block loopback, RFC1918/ULA/link-local, and non-HTTPS targets
      throw new Error(
        redactSecrets(`CORS proxy target blocked: ${targetSafety.reason}`, secrets),
      );
    }

    let res: Response;
    try {
      res = await fetch(checkedProxy.url, {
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
    } catch (err) {
      if (options?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(redactSecrets(msg, secrets));
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        redactSecrets(`Embedding HTTP ${res.status}: ${text.slice(0, 180)}`, secrets),
      );
    }
    return res.json();
  }

  let res: Response;
  try {
    res = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options?.signal,
    });
  } catch (err) {
    if (options?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(redactSecrets(msg, secrets));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      redactSecrets(`Embedding HTTP ${res.status}: ${text.slice(0, 180)}`, secrets),
    );
  }
  return res.json();
}

export async function requestEmbeddings(
  cfg: ResolvedEmbeddingConfig,
  texts: readonly string[],
  options?: { useCorsProxy?: boolean; corsProxyUrl?: string; signal?: AbortSignal },
): Promise<number[][]> {
  if (texts.length === 0) return [];

  if (cfg.provider === 'gemini') {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : {}),
    };
    const cleanModel = cfg.model.replace(/^models\//, '');

    // Use Gemini :batchEmbedContents when indexing multiple chunks (16x faster)
    if (texts.length > 1) {
      const batchUrl = resolveEmbeddingEndpointUrl(cfg, true);
      try {
        const requests = texts.map((text) => ({
          model: `models/${cleanModel}`,
          content: { parts: [{ text: text.slice(0, 4000) }] },
          ...(cfg.dimensions && cfg.dimensions > 0
            ? { outputDimensionality: cfg.dimensions }
            : {}),
        }));
        const payload = (await fetchJsonWithOptionalProxy(
          batchUrl,
          headers,
          { requests },
          options,
        )) as { embeddings?: Array<{ values?: number[] }> };
        if (
          Array.isArray(payload?.embeddings) &&
          payload.embeddings.length === texts.length
        ) {
          const batchOut: number[][] = [];
          let allValid = true;
          for (const item of payload.embeddings) {
            if (!Array.isArray(item?.values) || item.values.length === 0) {
              allValid = false;
              break;
            }
            batchOut.push(item.values);
          }
          if (allValid) return batchOut;
        }
      } catch (err) {
        if (options?.signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        // Never amplify auth/quota/rate-limit errors into 16 sequential :embedContent calls
        if (/HTTP\s+(?:401|402|403|429)\b/.test(msg)) throw err;
        // Fallback to sequential :embedContent only for custom proxies lacking :batchEmbedContents
      }
    }

    const singleUrl = resolveEmbeddingEndpointUrl(cfg, false);
    const out: number[][] = [];
    for (const text of texts) {
      const payload = (await fetchJsonWithOptionalProxy(
        singleUrl,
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

  const url = resolveEmbeddingEndpointUrl(cfg, false);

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

// In-memory `(courseId::modelFingerprint)` CachedVectorRecord[] LRU cache (EGM R1-P1-2)
// Eliminates duplicate IDB reads between coverage check and cosine scoring (0 reads on hit).
const MAX_COURSE_VECTOR_MEM_ENTRIES = 8;
const courseVectorMemoryCache = new Map<string, CachedVectorRecord[]>();
const inflightCourseVectorLoads = new Map<string, Promise<CachedVectorRecord[]>>();
let vectorIdbReadCounter = 0;

function makeCourseVectorCacheKey(courseId: string, modelFingerprint: string): string {
  return `${courseId}::${modelFingerprint}`;
}

export function clearInMemoryCourseVectorCache(courseId?: string, modelFingerprint?: string): void {
  if (!courseId) {
    courseVectorMemoryCache.clear();
    inflightCourseVectorLoads.clear();
    return;
  }
  if (modelFingerprint) {
    const exactKey = makeCourseVectorCacheKey(courseId, modelFingerprint);
    courseVectorMemoryCache.delete(exactKey);
    inflightCourseVectorLoads.delete(exactKey);
    return;
  }
  const prefix = `${courseId}::`;
  for (const key of Array.from(courseVectorMemoryCache.keys())) {
    if (key.startsWith(prefix)) courseVectorMemoryCache.delete(key);
  }
  for (const key of Array.from(inflightCourseVectorLoads.keys())) {
    if (key.startsWith(prefix)) inflightCourseVectorLoads.delete(key);
  }
}

export function getVectorIdbReadCount(): number {
  return vectorIdbReadCounter;
}

export function resetVectorIdbReadCount(): void {
  vectorIdbReadCounter = 0;
}

function storeCourseVectorMemoryCache(key: string, rows: CachedVectorRecord[]): void {
  if (courseVectorMemoryCache.has(key)) {
    courseVectorMemoryCache.delete(key);
  } else if (courseVectorMemoryCache.size >= MAX_COURSE_VECTOR_MEM_ENTRIES) {
    const oldest = courseVectorMemoryCache.keys().next().value;
    if (oldest !== undefined) courseVectorMemoryCache.delete(oldest);
  }
  courseVectorMemoryCache.set(key, rows);
}

export async function loadCachedVectorsForCourse(
  courseId: string,
  modelFingerprint: string,
): Promise<CachedVectorRecord[]> {
  const cacheKey = makeCourseVectorCacheKey(courseId, modelFingerprint);
  const memHit = courseVectorMemoryCache.get(cacheKey);
  if (memHit) {
    // Refresh LRU order and return a shallow copy so callers cannot mutate cached array
    courseVectorMemoryCache.delete(cacheKey);
    courseVectorMemoryCache.set(cacheKey, memHit);
    return [...memHit];
  }

  const existingLoad = inflightCourseVectorLoads.get(cacheKey);
  if (existingLoad) {
    const rows = await existingLoad;
    return [...rows];
  }

  const loadPromise = (async (): Promise<CachedVectorRecord[]> => {
    vectorIdbReadCounter++;
    if (!hasIndexedDb()) {
      const rows = Array.from(memoryVectorFallback.values()).filter(
        (r) => r.courseId === courseId && r.modelFingerprint === modelFingerprint,
      );
      storeCourseVectorMemoryCache(cacheKey, rows);
      return rows;
    }
    try {
      const rows = await vectorDb.vectors
        .where('[courseId+modelFingerprint]')
        .equals([courseId, modelFingerprint])
        .toArray();
      storeCourseVectorMemoryCache(cacheKey, rows);
      return rows;
    } catch {
      const rows = Array.from(memoryVectorFallback.values()).filter(
        (r) => r.courseId === courseId && r.modelFingerprint === modelFingerprint,
      );
      storeCourseVectorMemoryCache(cacheKey, rows);
      return rows;
    }
  })();

  inflightCourseVectorLoads.set(cacheKey, loadPromise);
  try {
    const rows = await loadPromise;
    return [...rows];
  } finally {
    inflightCourseVectorLoads.delete(cacheKey);
  }
}

export async function putCachedVectors(records: readonly CachedVectorRecord[]): Promise<void> {
  if (records.length === 0) return;
  for (const r of records) {
    clearInMemoryCourseVectorCache(r.courseId, r.modelFingerprint);
  }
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
  clearInMemoryCourseVectorCache(courseId);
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
 * Deletes ONLY `user_note` cached vectors (preserving public course vectors)
 * when user resets vault secrets / signs out.
 */
export async function clearUserNoteVectors(courseId?: string): Promise<number> {
  clearInMemoryCourseVectorCache(courseId);
  let deleted = 0;
  for (const [k, v] of memoryVectorFallback.entries()) {
    if (courseId && v.courseId !== courseId) continue;
    if (v.chunkId.includes(':user_note:')) {
      memoryVectorFallback.delete(k);
      deleted++;
    }
  }
  if (hasIndexedDb()) {
    try {
      const rows = courseId
        ? await vectorDb.vectors.where('courseId').equals(courseId).toArray()
        : await vectorDb.vectors.toArray();
      const ids = rows.filter((r) => r.chunkId.includes(':user_note:')).map((r) => r.id);
      if (ids.length > 0) {
        await vectorDb.vectors.bulkDelete(ids);
        deleted = Math.max(deleted, ids.length);
      }
    } catch {
      // ignore IndexedDB fallback errors
    }
  }
  return deleted;
}

export interface CourseVectorCoverage {
  totalChunks: number;
  validCachedCount: number;
  coverageRatio: number;
  isComplete: boolean;
}

/**
 * Exact coverage probe aligned with the 95% semantic search coverage gate.
 */
export async function getCourseVectorCoverage(
  courseId: string,
  chunks: readonly PassageChunk[],
  modelFingerprint: string,
  minCoverageRatio = 0.95,
): Promise<CourseVectorCoverage> {
  if (chunks.length === 0) {
    return { totalChunks: 0, validCachedCount: 0, coverageRatio: 0, isComplete: false };
  }
  const cached = await loadCachedVectorsForCourse(courseId, modelFingerprint);
  const hashByChunk = new Map(chunks.map((c) => [c.chunkId, c.contentHash]));
  let valid = 0;
  const seen = new Set<string>();
  for (const rec of cached) {
    if (seen.has(rec.chunkId)) continue;
    if (hashByChunk.get(rec.chunkId) === rec.contentHash) {
      seen.add(rec.chunkId);
      valid++;
    }
  }
  const coverageRatio = valid / chunks.length;
  return {
    totalChunks: chunks.length,
    validCachedCount: valid,
    coverageRatio,
    isComplete: coverageRatio >= minCoverageRatio,
  };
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

function isUserNotePassageChunk(chunk: PassageChunk): boolean {
  return chunk.blockType === 'user_note' || chunk.chunkId.includes(':user_note:');
}

export interface DecoupledVectorCoverage {
  courseTotal: number;
  courseCached: number;
  courseCoverage: number;
  noteTotal: number;
  noteCached: number;
  noteCoverage: number;
  dirtyNoteChunks: PassageChunk[];
  validRecordsByChunk: Map<string, CachedVectorRecord>;
  passedGate: boolean;
}

/**
 * Evaluates course-body vector coverage independently from incremental `user_note` chunks
 * in a SINGLE cached memory/IDB read (`specs/07` §2.1 & Gate G8):
 * As soon as `courseChunks` reach `>= minCoverageRatio` (default 0.95), semantic vector search
 * is unlocked even if the learner just added 20 unembedded personal notes!
 */
export async function evaluateDecoupledVectorCoverage(
  courseId: string,
  courseChunks: readonly PassageChunk[],
  noteChunks: readonly PassageChunk[],
  modelFingerprint: string,
  minCoverageRatio = 0.95,
): Promise<DecoupledVectorCoverage> {
  const validRecordsByChunk = new Map<string, CachedVectorRecord>();
  if (courseChunks.length === 0 && noteChunks.length === 0) {
    return {
      courseTotal: 0,
      courseCached: 0,
      courseCoverage: 0,
      noteTotal: 0,
      noteCached: 0,
      noteCoverage: 1,
      dirtyNoteChunks: [],
      validRecordsByChunk,
      passedGate: false,
    };
  }

  const cached = await loadCachedVectorsForCourse(courseId, modelFingerprint);
  const cachedByChunkId = new Map<string, CachedVectorRecord>();
  for (const rec of cached) {
    if (!cachedByChunkId.has(rec.chunkId)) {
      cachedByChunkId.set(rec.chunkId, rec);
    }
  }

  let courseCached = 0;
  for (const ch of courseChunks) {
    const rec = cachedByChunkId.get(ch.chunkId);
    if (rec && rec.contentHash === ch.contentHash) {
      courseCached++;
      validRecordsByChunk.set(ch.chunkId, rec);
    }
  }

  let noteCached = 0;
  const dirtyNoteChunks: PassageChunk[] = [];
  for (const ch of noteChunks) {
    const rec = cachedByChunkId.get(ch.chunkId);
    if (rec && rec.contentHash === ch.contentHash) {
      noteCached++;
      validRecordsByChunk.set(ch.chunkId, rec);
    } else {
      dirtyNoteChunks.push(ch);
    }
  }

  const courseCoverage = courseChunks.length > 0 ? courseCached / courseChunks.length : 0;
  const noteCoverage = noteChunks.length > 0 ? noteCached / noteChunks.length : 1;
  const passedGate =
    courseChunks.length > 0
      ? courseCoverage >= minCoverageRatio
      : noteChunks.length > 0 && noteCoverage >= minCoverageRatio;

  return {
    courseTotal: courseChunks.length,
    courseCached,
    courseCoverage,
    noteTotal: noteChunks.length,
    noteCached,
    noteCoverage,
    dirtyNoteChunks,
    validRecordsByChunk,
    passedGate,
  };
}

/**
 * Scores a single course's cached vectors (both course body AND any already-embedded `user_note` chunks)
 * against an already-quantized query vector, decoupling the 95% coverage gate so unembedded new
 * personal notes never stall semantic vector search for the course!
 */
export async function scoreCourseVectorsWithQueryVec(
  courseId: string,
  chunks: readonly PassageChunk[],
  qQuery: Int8Array,
  modelFingerprint: string,
  options?: { minCoverageRatio?: number; extraNoteChunks?: readonly PassageChunk[] },
): Promise<{
  scores: Map<string, number>;
  coverageRatio: number;
  noteCoverageRatio: number;
  dirtyNoteChunks: PassageChunk[];
  passedGate: boolean;
}> {
  const minCoverage = options?.minCoverageRatio ?? 0.95;
  const scores = new Map<string, number>();
  if ((chunks.length === 0 && !(options?.extraNoteChunks?.length)) || qQuery.length === 0) {
    return {
      scores,
      coverageRatio: 0,
      noteCoverageRatio: 1,
      dirtyNoteChunks: [],
      passedGate: false,
    };
  }

  // Automatically partition mixed `[...courseChunks, ...noteChunks]` arrays!
  const courseChunks: PassageChunk[] = [];
  const noteChunks: PassageChunk[] = [];
  const seenNoteIds = new Set<string>();
  for (const ch of chunks) {
    if (isUserNotePassageChunk(ch)) {
      if (!seenNoteIds.has(ch.chunkId)) {
        seenNoteIds.add(ch.chunkId);
        noteChunks.push(ch);
      }
    } else {
      courseChunks.push(ch);
    }
  }
  for (const ch of options?.extraNoteChunks ?? []) {
    if (!seenNoteIds.has(ch.chunkId)) {
      seenNoteIds.add(ch.chunkId);
      noteChunks.push(ch);
    }
  }

  const evaluated = await evaluateDecoupledVectorCoverage(
    courseId,
    courseChunks,
    noteChunks,
    modelFingerprint,
    minCoverage,
  );
  if (!evaluated.passedGate) {
    return {
      scores,
      coverageRatio: evaluated.courseCoverage,
      noteCoverageRatio: evaluated.noteCoverage,
      dirtyNoteChunks: evaluated.dirtyNoteChunks,
      passedGate: false,
    };
  }

  for (const [chunkId, rec] of evaluated.validRecordsByChunk.entries()) {
    if (rec.qVec.length !== qQuery.length) continue;
    const sim = cosineSimilarityInt8(qQuery, rec.qVec);
    if (sim > 0) scores.set(chunkId, sim);
  }
  return {
    scores,
    coverageRatio: evaluated.courseCoverage,
    noteCoverageRatio: evaluated.noteCoverage,
    dirtyNoteChunks: evaluated.dirtyNoteChunks,
    passedGate: true,
  };
}

/**
 * Computes semantic cosine similarity map for `query` strictly when course-body cached vector
 * coverage >= 95% AND modelFingerprint matches (decoupled from unembedded `user_note` chunks,
 * reusing the 64-entry `semanticQueryVecLru` & billing gates).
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
    extraNoteChunks?: readonly PassageChunk[];
    timeoutMs?: number;
    secrets?: readonly string[];
  },
): Promise<{
  scores: Map<string, number>;
  coverageRatio: number;
  noteCoverageRatio: number;
  fromCache: boolean;
  passedGate: boolean;
}> {
  const minCoverage = options?.minCoverageRatio ?? 0.95;
  const scores = new Map<string, number>();
  if ((chunks.length === 0 && !(options?.extraNoteChunks?.length)) || !query.trim()) {
    return {
      scores,
      coverageRatio: 0,
      noteCoverageRatio: 1,
      fromCache: false,
      passedGate: false,
    };
  }

  const courseChunks: PassageChunk[] = [];
  const noteChunks: PassageChunk[] = [];
  const seenNoteIds = new Set<string>();
  for (const ch of chunks) {
    if (isUserNotePassageChunk(ch)) {
      if (!seenNoteIds.has(ch.chunkId)) {
        seenNoteIds.add(ch.chunkId);
        noteChunks.push(ch);
      }
    } else {
      courseChunks.push(ch);
    }
  }
  for (const ch of options?.extraNoteChunks ?? []) {
    if (!seenNoteIds.has(ch.chunkId)) {
      seenNoteIds.add(ch.chunkId);
      noteChunks.push(ch);
    }
  }

  const evaluated = await evaluateDecoupledVectorCoverage(
    courseId,
    courseChunks,
    noteChunks,
    cfg.fingerprint,
    minCoverage,
  );
  if (!evaluated.passedGate) {
    return {
      scores,
      coverageRatio: evaluated.courseCoverage,
      noteCoverageRatio: evaluated.noteCoverage,
      fromCache: false,
      passedGate: false,
    };
  }

  const gated = await embedSearchQueryWithBillingGates(query, cfg, {
    useCorsProxy: options?.useCorsProxy,
    corsProxyUrl: options?.corsProxyUrl,
    signal: options?.signal,
    timeoutMs: options?.timeoutMs ?? 4_500,
    extraSecrets: options?.secrets,
    allowLongNaturalQuery: true,
  });

  if (!gated.qVec || gated.qVec.length === 0) {
    return {
      scores,
      coverageRatio: evaluated.courseCoverage,
      noteCoverageRatio: evaluated.noteCoverage,
      fromCache: gated.fromCache,
      passedGate: false,
    };
  }

  if (evaluated.dirtyNoteChunks.length > 0) {
    scheduleDirtyUserNoteVectorSync(courseId, evaluated.dirtyNoteChunks, cfg, {
      useCorsProxy: options?.useCorsProxy,
      corsProxyUrl: options?.corsProxyUrl,
    });
  }

  for (const [chunkId, rec] of evaluated.validRecordsByChunk.entries()) {
    if (rec.qVec.length !== gated.qVec.length) continue;
    const sim = cosineSimilarityInt8(gated.qVec, rec.qVec);
    if (sim > 0) scores.set(chunkId, sim);
  }

  return {
    scores,
    coverageRatio: evaluated.courseCoverage,
    noteCoverageRatio: evaluated.noteCoverage,
    fromCache: gated.fromCache,
    passedGate: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Single-Flight Course Vector Index Coordinator (cross-tab navigator.locks safe)
// ─────────────────────────────────────────────────────────────────────────────

export interface VectorSyncProgressSnapshot {
  jobKey: string;
  courseId: string;
  fingerprint: string;
  status: 'idle' | 'running' | 'done' | 'error' | 'cancelled';
  done: number;
  total: number;
  coverageRatio: number;
  error?: string;
}

type VectorSyncListener = (snap: VectorSyncProgressSnapshot) => void;

interface ActiveVectorSyncJob {
  snapshot: VectorSyncProgressSnapshot;
  controller: AbortController;
  listeners: Set<VectorSyncListener>;
  promise: Promise<VectorSyncProgressSnapshot>;
}

const activeVectorSyncJobs = new Map<string, ActiveVectorSyncJob>();

function buildSyncJobKey(courseId: string, fingerprint: string): string {
  return `${courseId}::${fingerprint}`;
}

function notifyVectorJob(job: ActiveVectorSyncJob): void {
  const copy = { ...job.snapshot };
  for (const fn of job.listeners) {
    try {
      fn(copy);
    } catch {
      // ignore listener error
    }
  }
}

export function getCourseVectorSyncSnapshot(
  courseId: string,
  fingerprint: string,
): VectorSyncProgressSnapshot | null {
  const job = activeVectorSyncJobs.get(buildSyncJobKey(courseId, fingerprint));
  return job ? { ...job.snapshot } : null;
}

export function subscribeCourseVectorSync(
  courseId: string,
  fingerprint: string,
  listener: VectorSyncListener,
): () => void {
  const key = buildSyncJobKey(courseId, fingerprint);
  const job = activeVectorSyncJobs.get(key);
  if (!job) return () => undefined;
  job.listeners.add(listener);
  listener({ ...job.snapshot });
  return () => {
    job.listeners.delete(listener);
  };
}

export function cancelCourseVectorSync(courseId: string, fingerprint: string): void {
  const key = buildSyncJobKey(courseId, fingerprint);
  const job = activeVectorSyncJobs.get(key);
  if (!job) return;
  job.controller.abort();
  job.snapshot = { ...job.snapshot, status: 'cancelled' };
  notifyVectorJob(job);
  activeVectorSyncJobs.delete(key);
}

const dirtyNoteDebounceTimers = new Map<string, ReturnType<typeof globalThis.setTimeout>>();
const DIRTY_NOTE_SYNC_DEBOUNCE_MS = 3_000;

export function clearPendingDirtyNoteSyncTimers(): void {
  for (const timer of dirtyNoteDebounceTimers.values()) {
    globalThis.clearTimeout(timer);
  }
  dirtyNoteDebounceTimers.clear();
}

/**
 * Schedules a non-blocking 3s-debounced background incremental embedding pass
 * ONLY for dirty `user_note` chunks via the Single-Flight coordinator (`specs/07` §2.1 & R1-P2-3).
 */
export function scheduleDirtyUserNoteVectorSync(
  courseId: string,
  dirtyNoteChunks: readonly PassageChunk[],
  cfg: ResolvedEmbeddingConfig,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    debounceMs?: number;
  },
): void {
  if (dirtyNoteChunks.length === 0 || !cfg.enabled) return;
  const jobKey = buildSyncJobKey(courseId, cfg.fingerprint);
  const prevTimer = dirtyNoteDebounceTimers.get(jobKey);
  if (prevTimer !== undefined) {
    globalThis.clearTimeout(prevTimer);
  }
  const chunksSnapshot = [...dirtyNoteChunks];
  const delay = Math.max(50, options?.debounceMs ?? DIRTY_NOTE_SYNC_DEBOUNCE_MS);
  const timer = globalThis.setTimeout(() => {
    dirtyNoteDebounceTimers.delete(jobKey);
    // Skip if a full-course sync job is already running on the Single-Flight coordinator
    const activeJob = activeVectorSyncJobs.get(jobKey);
    if (activeJob && activeJob.snapshot.status === 'running') return;
    startOrSubscribeCourseVectorSync(courseId, chunksSnapshot, cfg, {
      useCorsProxy: options?.useCorsProxy,
      corsProxyUrl: options?.corsProxyUrl,
    });
  }, delay);
  dirtyNoteDebounceTimers.set(jobKey, timer);
}

export function abortAllVectorSyncJobs(): void {
  clearPendingDirtyNoteSyncTimers();
  for (const [, job] of activeVectorSyncJobs.entries()) {
    job.controller.abort();
    job.snapshot = { ...job.snapshot, status: 'cancelled' };
    notifyVectorJob(job);
  }
  activeVectorSyncJobs.clear();
}

export function startOrSubscribeCourseVectorSync(
  courseId: string,
  chunks: readonly PassageChunk[],
  cfg: ResolvedEmbeddingConfig,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    onProgress?: VectorSyncListener;
  },
): {
  jobKey: string;
  promise: Promise<VectorSyncProgressSnapshot>;
  unsubscribe: () => void;
} {
  const jobKey = buildSyncJobKey(courseId, cfg.fingerprint);
  const existing = activeVectorSyncJobs.get(jobKey);
  if (existing && existing.snapshot.status === 'running') {
    const listener = options?.onProgress;
    if (listener) {
      existing.listeners.add(listener);
      listener({ ...existing.snapshot });
    }
    return {
      jobKey,
      promise: existing.promise,
      unsubscribe: () => {
        if (listener) existing.listeners.delete(listener);
      },
    };
  }

  const controller = new AbortController();
  const listeners = new Set<VectorSyncListener>();
  if (options?.onProgress) listeners.add(options.onProgress);

  const job: ActiveVectorSyncJob = {
    snapshot: {
      jobKey,
      courseId,
      fingerprint: cfg.fingerprint,
      status: 'running',
      done: 0,
      total: chunks.length,
      coverageRatio: 0,
    },
    controller,
    listeners,
    promise: Promise.resolve({
      jobKey,
      courseId,
      fingerprint: cfg.fingerprint,
      status: 'idle',
      done: 0,
      total: chunks.length,
      coverageRatio: 0,
    }),
  };

  const runCore = async (): Promise<VectorSyncProgressSnapshot> => {
    try {
      const initialCov = await getCourseVectorCoverage(courseId, chunks, cfg.fingerprint);
      job.snapshot = {
        ...job.snapshot,
        done: initialCov.validCachedCount,
        total: chunks.length,
        coverageRatio: initialCov.coverageRatio,
      };
      notifyVectorJob(job);

      const res = await syncCourseVectorIndex(courseId, chunks, cfg, {
        useCorsProxy: options?.useCorsProxy,
        corsProxyUrl: options?.corsProxyUrl,
        signal: controller.signal,
        onProgress: (done, total) => {
          job.snapshot = {
            ...job.snapshot,
            done,
            total,
            coverageRatio: total > 0 ? done / total : 0,
          };
          notifyVectorJob(job);
        },
      });

      job.snapshot = {
        ...job.snapshot,
        status: 'done',
        done: res.cachedCount,
        total: chunks.length,
        coverageRatio: res.coverageRatio,
      };
      notifyVectorJob(job);
      return { ...job.snapshot };
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');
      job.snapshot = {
        ...job.snapshot,
        status: isAbort ? 'cancelled' : 'error',
        error: isAbort ? undefined : err instanceof Error ? err.message : String(err),
      };
      notifyVectorJob(job);
      return { ...job.snapshot };
    } finally {
      activeVectorSyncJobs.delete(jobKey);
    }
  };

  const locksApi =
    typeof navigator !== 'undefined' &&
    'locks' in navigator &&
    typeof (navigator as Navigator & { locks?: { request?: unknown } }).locks?.request ===
      'function'
      ? (
          navigator as Navigator & {
            locks: {
              request: <T>(
                name: string,
                opts: { mode: 'exclusive' },
                cb: () => Promise<T>,
              ) => Promise<T>;
            };
          }
        ).locks
      : null;

  job.promise = locksApi
    ? locksApi.request(`scholarkit-vec-sync:${jobKey}`, { mode: 'exclusive' }, runCore)
    : runCore();

  activeVectorSyncJobs.set(jobKey, job);
  notifyVectorJob(job);

  return {
    jobKey,
    promise: job.promise,
    unsubscribe: () => {
      if (options?.onProgress) job.listeners.delete(options.onProgress);
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// L3 Semantic Search 5-Gate Billing Shield, Secret Egress Filter & RRF Fusion
// ─────────────────────────────────────────────────────────────────────────────

const QUERY_LRU_CAP = 64;
const QUERY_LRU_TTL_MS = 15 * 60 * 1000;
const REMOTE_RATE_WINDOW_MS = 60_000;
const REMOTE_RATE_MAX_TOKENS = 15;

interface CachedQueryVecEntry {
  qVec: Int8Array;
  expiresAt: number;
}

const semanticQueryVecLru = new Map<string, CachedQueryVecEntry>();
const remoteRequestTimestamps: number[] = [];
let remoteCircuitOpenUntil = 0;

export function clearSemanticQueryVectorCache(): void {
  semanticQueryVecLru.clear();
  remoteRequestTimestamps.length = 0;
  remoteCircuitOpenUntil = 0;
}

export function isLoopbackEmbeddingEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(
    baseUrl.trim(),
  );
}

const SENSITIVE_EGRESS_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/i,
  /\bsk_enc_v2:/i,
  /-----BEGIN\s+[A-Z ]*PRIVATE KEY-----/i,
];

/**
 * Secret-pattern egress filter: prevents accidentally pasted API keys / tokens
 * from ever being sent to an external embedding endpoint.
 */
export function containsSensitiveSecretPattern(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  for (let i = 0; i < SENSITIVE_EGRESS_PATTERNS.length; i++) {
    if (SENSITIVE_EGRESS_PATTERNS[i].test(trimmed)) return true;
  }
  return false;
}

/**
 * Gate 2: Minimum semantic query length (>= 2 CJK chars OR >= 3 non-question-number ASCII chars).
 */
export function isEligibleForSemanticQuery(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  if (containsSensitiveSecretPattern(trimmed)) return false;
  // Skip bare exam question numbers like Q12, #4, T03, 12
  if (/^[#qQtT]?\d+(?:[.-]\d+)?[a-z]?$/.test(trimmed)) return false;
  const cjkMatches = trimmed.match(/[\u4e00-\u9fff]/g);
  if (cjkMatches && cjkMatches.length >= 2) return true;
  const asciiAlpha = trimmed.replace(/[^a-zA-Z0-9]/g, '');
  if (asciiAlpha.length >= 3 && /[a-zA-Z]/.test(asciiAlpha)) return true;
  return false;
}

export interface SemanticEmbedGateResult {
  qVec: Int8Array | null;
  fromCache: boolean;
  blockedReason?: 'secret_pattern' | 'rate_limited' | 'circuit_open' | 'ineligible';
  retryAfterMs?: number;
}

/**
 * Embeds a search query through Gates 2, 4, and 5 (secret filter, 15/min remote token
 * bucket + 401/402/429 circuit breaker, and 64-entry 15-min memory LRU cache).
 * Supports `timeoutMs` (default 4500ms for RAG queries) and explicit secret redaction.
 */
export async function embedSearchQueryWithBillingGates(
  query: string,
  cfg: ResolvedEmbeddingConfig,
  options?: {
    useCorsProxy?: boolean;
    corsProxyUrl?: string;
    signal?: AbortSignal;
    nowMs?: number;
    timeoutMs?: number;
    allowLongNaturalQuery?: boolean;
    aiConfig?: Partial<AiConfigState> | null;
    extraSecrets?: readonly string[];
  },
): Promise<SemanticEmbedGateResult> {
  const trimmed = query.trim();
  const normalized = trimmed.replace(/\s+/g, ' ').toLowerCase();
  const secrets = collectSecretsForRedaction(options?.aiConfig ?? null, [
    cfg.apiKey,
    ...(options?.extraSecrets ?? []),
  ]);

  if (containsSensitiveSecretPattern(trimmed)) {
    return { qVec: null, fromCache: false, blockedReason: 'secret_pattern' };
  }
  for (const s of secrets) {
    if (s.length >= 8 && trimmed.includes(s)) {
      return { qVec: null, fromCache: false, blockedReason: 'secret_pattern' };
    }
  }

  const eligible =
    isEligibleForSemanticQuery(trimmed) ||
    (Boolean(options?.allowLongNaturalQuery) && trimmed.length >= 12);
  if (!eligible) {
    return { qVec: null, fromCache: false, blockedReason: 'ineligible' };
  }

  const now = options?.nowMs ?? Date.now();
  const lruKey = `${cfg.fingerprint}::${normalized}`;
  const hit = semanticQueryVecLru.get(lruKey);
  if (hit && hit.expiresAt > now) {
    semanticQueryVecLru.delete(lruKey);
    semanticQueryVecLru.set(lruKey, hit);
    return { qVec: hit.qVec, fromCache: true };
  }
  if (hit) semanticQueryVecLru.delete(lruKey);

  const isLocal = isLoopbackEmbeddingEndpoint(cfg.baseUrl);
  if (!isLocal) {
    if (remoteCircuitOpenUntil > now) {
      return {
        qVec: null,
        fromCache: false,
        blockedReason: 'circuit_open',
        retryAfterMs: remoteCircuitOpenUntil - now,
      };
    }
    // Prune timestamps older than 60s
    while (
      remoteRequestTimestamps.length > 0 &&
      now - remoteRequestTimestamps[0] >= REMOTE_RATE_WINDOW_MS
    ) {
      remoteRequestTimestamps.shift();
    }
    if (remoteRequestTimestamps.length >= REMOTE_RATE_MAX_TOKENS) {
      const retryAfterMs = Math.max(
        1000,
        REMOTE_RATE_WINDOW_MS - (now - remoteRequestTimestamps[0]),
      );
      return {
        qVec: null,
        fromCache: false,
        blockedReason: 'rate_limited',
        retryAfterMs,
      };
    }
    remoteRequestTimestamps.push(now);
  }

  const timeoutController =
    options?.timeoutMs && options.timeoutMs > 0 ? new AbortController() : null;
  let timedOut = false;
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  const onExternalAbort = () => timeoutController?.abort();

  if (timeoutController) {
    if (options?.signal?.aborted) {
      timeoutController.abort();
    } else {
      options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
      timer = globalThis.setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, options!.timeoutMs);
    }
  }

  try {
    const [vec] = await requestEmbeddings(cfg, [trimmed], {
      useCorsProxy: options?.useCorsProxy,
      corsProxyUrl: options?.corsProxyUrl,
      signal: timeoutController ? timeoutController.signal : options?.signal,
    });
    if (!vec || vec.length === 0) {
      return { qVec: null, fromCache: false };
    }
    const { q } = quantizeVectorInt8(vec);
    if (semanticQueryVecLru.size >= QUERY_LRU_CAP) {
      const oldest = semanticQueryVecLru.keys().next().value;
      if (oldest !== undefined) semanticQueryVecLru.delete(oldest);
    }
    semanticQueryVecLru.set(lruKey, { qVec: q, expiresAt: now + QUERY_LRU_TTL_MS });
    return { qVec: q, fromCache: false };
  } catch (err) {
    if (options?.signal?.aborted) {
      throw err;
    }
    if (timedOut) {
      throw new Error(`Query embedding timed out after ${options?.timeoutMs}ms`);
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(rawMsg, secrets);
    if (!isLocal && /HTTP\s+(?:401|402|429)\b/.test(rawMsg)) {
      remoteCircuitOpenUntil = now + 45_000;
    }
    throw new Error(safeMsg);
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
    if (timeoutController) {
      options?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Deterministically maps `PassageChunk` similarity scores to `SearchDocument` IDs:
 * - Direct `concept` & `module` aggregation (max)
 * - Gentle `0.85x` propagation to linked `term` & `question` search docs
 */
export function mapPassageScoresToSearchDocs(
  course: CompiledCourse,
  chunks: readonly PassageChunk[],
  chunkScores: ReadonlyMap<string, number>,
): Map<string, number> {
  const conceptScores = new Map<string, number>();
  const moduleScores = new Map<string, number>();
  const chunkById = new Map(chunks.map((c) => [c.chunkId, c]));

  for (const [chunkId, sim] of chunkScores.entries()) {
    const ch = chunkById.get(chunkId);
    if (!ch || sim <= 0) continue;
    if (ch.conceptId) {
      const prev = conceptScores.get(ch.conceptId) ?? 0;
      if (sim > prev) conceptScores.set(ch.conceptId, sim);
    }
    for (const cid of ch.conceptIds) {
      const prev = conceptScores.get(cid) ?? 0;
      if (sim > prev) conceptScores.set(cid, sim);
    }
    if (ch.moduleId) {
      const prevM = moduleScores.get(ch.moduleId) ?? 0;
      if (sim > prevM) moduleScores.set(ch.moduleId, sim);
    }
  }

  const questionConceptMap = new Map<string, string[]>();
  for (const exam of course.exams) {
    for (const q of exam.questions) {
      questionConceptMap.set(`${exam.id}:${q.id}`, q.conceptIds);
    }
  }

  const docScores = new Map<string, number>();
  for (const doc of course.searchDocs) {
    if (doc.kind === 'concept') {
      const s = conceptScores.get(doc.targetId) ?? 0;
      if (s > 0) docScores.set(doc.id, s);
    } else if (doc.kind === 'module' && doc.moduleId) {
      const s = moduleScores.get(doc.moduleId) ?? 0;
      if (s > 0) docScores.set(doc.id, s);
    } else if (doc.kind === 'term') {
      const s = (conceptScores.get(doc.targetId) ?? 0) * 0.85;
      if (s > 0) docScores.set(doc.id, s);
    } else if (doc.kind === 'question' && doc.examId) {
      const cids = questionConceptMap.get(`${doc.examId}:${doc.targetId}`) ?? [];
      let best = 0;
      for (const cid of cids) {
        const sc = conceptScores.get(cid) ?? 0;
        if (sc > best) best = sc;
      }
      if (best > 0) docScores.set(doc.id, best * 0.85);
    }
  }
  return docScores;
}

export interface TieredFusionInput {
  l1Docs: ReadonlyArray<{ doc: SearchDocument; score: number }>;
  l2Docs: ReadonlyArray<{ doc: SearchDocument; score: number }>;
  l25PartialDocs?: ReadonlyArray<{
    doc: SearchDocument;
    score: number;
    matchedTerms?: string[];
  }>;
  semanticDocScores: ReadonlyMap<string, number>;
  docLookup: ReadonlyMap<string, SearchDocument>;
  limit?: number;
}

export interface TieredFusionHit {
  doc: SearchDocument;
  matchTier: 'exact' | 'fuzzy' | 'partial' | 'semantic';
  score: number;
  semanticScore?: number;
  matchedTerms?: string[];
}

const SECONDARY_TIER_ORDER: Record<'fuzzy' | 'partial' | 'semantic', number> = {
  fuzzy: 0,
  partial: 1,
  semantic: 2,
};

/**
 * Dual cosine + variance floor + relative cliff gate & tiered RRF fusion:
 * - When L1+L2+L2.5 literal/partial hits exist: semantic floor `>= 0.38`
 * - When zero literal/partial hits exist: strict floor `>= 0.46` + variance floor
 *   (`top1 >= 0.48 || top1 - median >= 0.08`) + relative cliff (`score >= top1 - 0.14`)
 * - L1 exact hits stay strictly on top; L2 (`fuzzy`), L2.5 (`partial`) & L3 (`semantic`)
 *   fuse cleanly via RRF (`1 / (60 + rank)`) while preserving `partial` tier and `matchedTerms`.
 */
export function fuseTieredSearchResults(input: TieredFusionInput): TieredFusionHit[] {
  const limit = input.limit ?? 24;
  const l25PartialDocs = input.l25PartialDocs ?? [];
  const hasLiteralHits =
    input.l1Docs.length > 0 || input.l2Docs.length > 0 || l25PartialDocs.length > 0;

  // Filter semantic candidates through dual cosine & variance noise gate
  const sortedSem = Array.from(input.semanticDocScores.entries())
    .filter(([, s]) => Number.isFinite(s) && s > 0)
    .sort((a, b) => b[1] - a[1]);

  const acceptedSem: Array<[string, number]> = [];
  if (sortedSem.length > 0) {
    const top1 = sortedSem[0][1];
    const median = sortedSem[Math.floor(sortedSem.length / 2)][1];
    const floor = hasLiteralHits ? 0.38 : 0.46;
    const passesVariance = hasLiteralHits || top1 >= 0.48 || top1 - median >= 0.08;
    const cliff = top1 - 0.14;
    if (top1 >= floor && passesVariance) {
      for (const [docId, s] of sortedSem) {
        if (s < floor) break;
        if (!hasLiteralHits && s < cliff) break;
        acceptedSem.push([docId, s]);
        if (acceptedSem.length >= limit) break;
      }
    }
  }

  const out: TieredFusionHit[] = [];
  const seen = new Set<string>();
  const semScoreMap = new Map(acceptedSem);

  // Tier 1: L1 exact hits strictly at top
  for (const h of input.l1Docs) {
    if (seen.has(h.doc.id)) continue;
    seen.add(h.doc.id);
    out.push({
      doc: h.doc,
      matchTier: 'exact',
      score: h.score,
      semanticScore: semScoreMap.get(h.doc.id),
    });
    if (out.length >= limit) return out;
  }

  // Tier 2 + Tier 2.5 + Tier 3: RRF fusion (k=60) for fuzzy, partial & semantic results
  const rrfScores = new Map<
    string,
    {
      doc: SearchDocument;
      rrf: number;
      tier: 'fuzzy' | 'partial' | 'semantic';
      sem?: number;
      matchedTerms?: string[];
    }
  >();
  const K = 60;

  let l2Rank = 0;
  for (const h of input.l2Docs) {
    if (seen.has(h.doc.id)) continue;
    l2Rank++;
    const add = 1 / (K + l2Rank);
    rrfScores.set(h.doc.id, {
      doc: h.doc,
      rrf: add,
      tier: 'fuzzy',
      sem: semScoreMap.get(h.doc.id),
    });
  }

  let l25Rank = 0;
  for (const h of l25PartialDocs) {
    if (seen.has(h.doc.id)) continue;
    l25Rank++;
    const add = 1 / (K + l25Rank);
    const prev = rrfScores.get(h.doc.id);
    if (prev) {
      prev.rrf += add;
    } else {
      rrfScores.set(h.doc.id, {
        doc: h.doc,
        rrf: add,
        tier: 'partial',
        sem: semScoreMap.get(h.doc.id),
        matchedTerms: h.matchedTerms && h.matchedTerms.length > 0 ? [...h.matchedTerms] : undefined,
      });
    }
  }

  let l3Rank = 0;
  for (const [docId, semScore] of acceptedSem) {
    if (seen.has(docId)) continue;
    const doc = input.docLookup.get(docId);
    if (!doc) continue;
    l3Rank++;
    const add = 1 / (K + l3Rank);
    const prev = rrfScores.get(docId);
    if (prev) {
      prev.rrf += add;
      prev.sem = semScore;
    } else {
      rrfScores.set(docId, { doc, rrf: add, tier: 'semantic', sem: semScore });
    }
  }

  const secondary = Array.from(rrfScores.values()).sort((a, b) => {
    if (b.rrf !== a.rrf) return b.rrf - a.rrf;
    return SECONDARY_TIER_ORDER[a.tier] - SECONDARY_TIER_ORDER[b.tier];
  });
  for (const item of secondary) {
    out.push({
      doc: item.doc,
      matchTier: item.tier,
      score: item.rrf,
      semanticScore: item.sem,
      ...(item.tier === 'partial' && item.matchedTerms?.length
        ? { matchedTerms: item.matchedTerms }
        : {}),
    });
    if (out.length >= limit) break;
  }

  return out;
}

if (typeof window !== 'undefined') {
  window.addEventListener(AI_VAULT_RESET_EVENT, (ev) => {
    abortAllVectorSyncJobs();
    clearInMemoryCourseVectorCache();
    clearSemanticQueryVectorCache();
    const reason = (ev as CustomEvent<{ reason?: string }>).detail?.reason;
    if (reason === 'reset') {
      void clearUserNoteVectors();
    }
  });
}
