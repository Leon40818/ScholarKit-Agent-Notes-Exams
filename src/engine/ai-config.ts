export type AiProvider = 'openai-compatible' | 'gemini' | 'anthropic';
export type AiStorageMode = 'local' | 'session';
export type AiThinkingMode = 'default' | 'enabled' | 'disabled';
export type AiReasoningEffort = '' | 'minimal' | 'low' | 'medium' | 'high' | 'max';
export type AiContextDepth = 'compact' | 'standard' | 'deep';

export interface AiProfile {
  id: string;
  name: string;
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  /** `-1` means unlimited (omit parameter from request); otherwise integer in [128, 65536]. */
  maxTokens: number;
  thinkingMode: AiThinkingMode;
  thinkingBudget: number | null;
  reasoningEffort: AiReasoningEffort;
  extraBodyJson: string;
  systemAddon: string;
}

export interface AiConfigState {
  activeProfileId: string;
  profiles: AiProfile[];
  storageMode: AiStorageMode;
  useCorsProxy: boolean;
  corsProxyUrl: string;
  enableNoteRag: boolean;
  contextDepth: AiContextDepth;
  enablePersonalMemory: boolean;
}

export interface AiPresetTemplate {
  key: string;
  label: string;
  badge: string;
  description: string;
  provider: AiProvider;
  baseUrl: string;
  defaultModel: string;
  allowsEmptyKey?: boolean;
  defaultMaxTokens?: number;
  defaultThinkingMode?: AiThinkingMode;
  defaultThinkingBudget?: number | null;
  defaultReasoningEffort?: AiReasoningEffort;
}

export const AI_CONFIG_STORAGE_KEY = 'scholarkit:ai-config:v1';
export const AI_CONFIG_CHANGE_EVENT = 'scholarkit:ai-config-changed';
export const DEFAULT_CORS_PROXY_URL = '/api/ai-proxy';
export const DEFAULT_CORS_PROXY_HEALTH_URL = '/api/ai-proxy/health';

export const AI_PRESET_TEMPLATES: AiPresetTemplate[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    badge: 'OpenAI',
    description: '官方 GPT-4o / o 系列接口',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    badge: 'OpenAI 兼容',
    description: '支持 deepseek-chat 与 deepseek-reasoner 思考链',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    badge: 'OpenAI 兼容',
    description: '单 Key 聚合多厂商模型',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
  {
    key: 'siliconflow',
    label: 'SiliconFlow 国内站',
    badge: 'OpenAI 兼容',
    description: '国内低延迟 Qwen / DeepSeek 托管',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3.2',
  },
  {
    key: 'siliconflow-intl',
    label: 'SiliconFlow 国际站',
    badge: 'OpenAI 兼容',
    description: '国际站低延迟，适配 DeepSeek 1214 / V3.2 混合思考调节',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.com/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
    defaultMaxTokens: -1,
    defaultThinkingMode: 'enabled',
    defaultThinkingBudget: 4096,
  },
  {
    key: 'ollama',
    label: '本地 Ollama',
    badge: '本机免 Key',
    description: '完全离线运行本机大模型，无需 API Key',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    allowsEmptyKey: true,
  },
  {
    key: 'custom-openai',
    label: '自定义 OpenAI 兼容',
    badge: 'OpenAI 兼容',
    description: '兼容 OneAPI / NewAPI / vLLM / LiteLLM 等网关',
    provider: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    key: 'gemini',
    label: 'Google Gemini',
    badge: 'Gemini SSE',
    description: 'Google Generative Language 官方流式接口',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude',
    badge: 'Anthropic',
    description: 'Claude Messages 直连浏览器流式接口',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-sonnet-latest',
  },
];

export const PROVIDER_LABEL: Record<AiProvider, string> = {
  'openai-compatible': 'OpenAI 兼容',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
};

export function createProfileFromPreset(
  preset: AiPresetTemplate,
  overrides?: Partial<AiProfile>,
): AiProfile {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `${preset.key}-${suffix}`,
    name: preset.label,
    provider: preset.provider,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.defaultModel,
    temperature: 0.4,
    maxTokens: preset.defaultMaxTokens ?? 2048,
    thinkingMode: preset.defaultThinkingMode ?? 'default',
    thinkingBudget: preset.defaultThinkingBudget ?? null,
    reasoningEffort: preset.defaultReasoningEffort ?? '',
    extraBodyJson: '',
    systemAddon: '',
    ...overrides,
  };
}

export function createDefaultAiConfig(): AiConfigState {
  const defaultProfile: AiProfile = {
    id: 'default-openai',
    name: 'OpenAI',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    temperature: 0.4,
    maxTokens: 2048,
    thinkingMode: 'default',
    thinkingBudget: null,
    reasoningEffort: '',
    extraBodyJson: '',
    systemAddon: '',
  };
  return {
    activeProfileId: defaultProfile.id,
    profiles: [defaultProfile],
    storageMode: 'local',
    useCorsProxy: false,
    corsProxyUrl: DEFAULT_CORS_PROXY_URL,
    enableNoteRag: true,
    contextDepth: 'standard',
    enablePersonalMemory: true,
  };
}

export type ExtraBodyParseResult =
  | { ok: true; value: Record<string, unknown> | null }
  | { ok: false; error: string };

/**
 * Parses an optional user-supplied `extra_body` JSON string.
 * Empty/whitespace returns `{ ok: true, value: null }`.
 * Non-empty values must be a plain JSON object (never arrays or primitives).
 */
export function parseExtraBodyJson(raw: string): ExtraBodyParseResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { ok: true, value: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    return {
      ok: false,
      error: detail
        ? `extra_body JSON 语法无效：${detail}`
        : 'extra_body JSON 语法无效，请检查引号、逗号或大括号格式',
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'extra_body 必须是 JSON 对象（例如 {"top_p": 0.9}），不能是数组或基础类型',
    };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function normalizeProvider(raw: unknown): AiProvider {
  if (raw === 'gemini' || raw === 'anthropic' || raw === 'openai-compatible') {
    return raw;
  }
  return 'openai-compatible';
}

function normalizeMaxTokens(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 2048;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 2048;
  if (num === -1) return -1;
  if (num <= 0) return 2048;
  return Math.round(Math.min(65536, Math.max(128, num)));
}

function normalizeThinkingMode(raw: unknown): AiThinkingMode {
  if (raw === 'default' || raw === 'enabled' || raw === 'disabled') {
    return raw;
  }
  return 'default';
}

function normalizeThinkingBudget(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(65536, Math.max(128, num)));
}

const VALID_REASONING_EFFORTS = new Set<AiReasoningEffort>([
  '',
  'minimal',
  'low',
  'medium',
  'high',
  'max',
]);

function normalizeReasoningEffort(raw: unknown): AiReasoningEffort {
  if (typeof raw === 'string' && VALID_REASONING_EFFORTS.has(raw as AiReasoningEffort)) {
    return raw as AiReasoningEffort;
  }
  return '';
}

function normalizeContextDepth(raw: unknown): AiContextDepth {
  if (raw === 'compact' || raw === 'standard' || raw === 'deep') {
    return raw;
  }
  return 'standard';
}

export function normalizeProfile(raw: Partial<AiProfile>, fallbackIndex: number): AiProfile {
  const provider = normalizeProvider(raw.provider);
  const defaultBase =
    provider === 'gemini'
      ? 'https://generativelanguage.googleapis.com/v1beta'
      : provider === 'anthropic'
        ? 'https://api.anthropic.com'
        : 'https://api.openai.com/v1';
  const defaultModel =
    provider === 'gemini'
      ? 'gemini-2.5-flash'
      : provider === 'anthropic'
        ? 'claude-3-5-sonnet-latest'
        : 'gpt-4o-mini';

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `profile-${fallbackIndex + 1}`,
    name:
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : `配置 ${fallbackIndex + 1}`,
    provider,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : defaultBase,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : defaultModel,
    temperature: clampNumber(raw.temperature, 0, 2, 0.4),
    maxTokens: normalizeMaxTokens(raw.maxTokens),
    thinkingMode: normalizeThinkingMode(raw.thinkingMode),
    thinkingBudget: normalizeThinkingBudget(raw.thinkingBudget),
    reasoningEffort: normalizeReasoningEffort(raw.reasoningEffort),
    extraBodyJson: typeof raw.extraBodyJson === 'string' ? raw.extraBodyJson : '',
    systemAddon: typeof raw.systemAddon === 'string' ? raw.systemAddon : '',
  };
}

export function normalizeAiConfig(raw: unknown, detectedMode?: AiStorageMode): AiConfigState {
  const defaults = createDefaultAiConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const rawProfiles: unknown[] = Array.isArray(obj.profiles) ? obj.profiles : [];
  const profiles =
    rawProfiles.length > 0
      ? rawProfiles
          .filter((p): p is Partial<AiProfile> => Boolean(p && typeof p === 'object'))
          .map((p, idx) => normalizeProfile(p, idx))
      : defaults.profiles;

  const activeProfileId =
    typeof obj.activeProfileId === 'string' &&
    profiles.some((p) => p.id === obj.activeProfileId)
      ? obj.activeProfileId
      : profiles[0].id;

  const storageMode: AiStorageMode =
    detectedMode ??
    (obj.storageMode === 'session' || obj.storageMode === 'local' ? obj.storageMode : 'local');

  return {
    activeProfileId,
    profiles,
    storageMode,
    useCorsProxy: Boolean(obj.useCorsProxy),
    corsProxyUrl:
      typeof obj.corsProxyUrl === 'string' && obj.corsProxyUrl.trim()
        ? obj.corsProxyUrl.trim()
        : DEFAULT_CORS_PROXY_URL,
    enableNoteRag: typeof obj.enableNoteRag === 'boolean' ? obj.enableNoteRag : true,
    contextDepth: normalizeContextDepth(obj.contextDepth),
    enablePersonalMemory:
      typeof obj.enablePersonalMemory === 'boolean' ? obj.enablePersonalMemory : true,
  };
}

export function isHttpOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

export function isLocalOllamaProfile(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'name' | 'id'> | null | undefined,
): boolean {
  if (!profile || profile.provider !== 'openai-compatible') return false;
  try {
    const parsed = new URL(profile.baseUrl);
    const host = parsed.hostname.toLowerCase();
    const isLocalHost =
      host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    if (!isLocalHost) return false;
    return (
      parsed.port === '11434' ||
      /ollama/i.test(profile.name) ||
      /ollama/i.test(profile.id)
    );
  } catch {
    return false;
  }
}

export function isProfileReady(profile: AiProfile | null | undefined): boolean {
  if (!profile) return false;
  if (!profile.baseUrl.trim() || !profile.model.trim()) return false;
  if (profile.apiKey.trim().length > 0) return true;
  return isLocalOllamaProfile(profile);
}

export function getActiveAiProfile(config: AiConfigState): AiProfile {
  return (
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles[0] ??
    createDefaultAiConfig().profiles[0]
  );
}

/**
 * STRICT SECURITY INVARIANT:
 * AI profiles & API keys are ONLY stored in browser localStorage or sessionStorage
 * (never in Dexie IndexedDB and never exported into ProgressSnapshot backups).
 */
export function loadAiConfig(): AiConfigState {
  if (typeof window === 'undefined') return createDefaultAiConfig();
  try {
    const sessionRaw = window.sessionStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (sessionRaw) {
      return normalizeAiConfig(JSON.parse(sessionRaw), 'session');
    }
  } catch {
    // ignore restricted sessionStorage
  }

  try {
    const localRaw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (localRaw) {
      return normalizeAiConfig(JSON.parse(localRaw), 'local');
    }
  } catch {
    // ignore restricted localStorage
  }

  return createDefaultAiConfig();
}

/**
 * Persists AI config strictly to the selected Web Storage tier and immediately
 * wipes the opposite storage tier so no stale API key copy lingers behind.
 */
export function saveAiConfig(next: AiConfigState): AiConfigState {
  const normalized = normalizeAiConfig(next, next.storageMode);
  if (typeof window === 'undefined') return normalized;

  const serialized = JSON.stringify(normalized);
  if (normalized.storageMode === 'session') {
    try {
      window.sessionStorage.setItem(AI_CONFIG_STORAGE_KEY, serialized);
    } catch {
      // ignore storage quota errors
    }
    try {
      window.localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    } catch {
      // ignore
    }
  } else {
    try {
      window.localStorage.setItem(AI_CONFIG_STORAGE_KEY, serialized);
    } catch {
      // ignore storage quota errors
    }
    try {
      window.sessionStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  try {
    window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
  } catch {
    // ignore
  }
  return normalized;
}

export function clearAllAiConfigStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(AI_CONFIG_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
  } catch {
    // ignore
  }
}

export function deriveProxyHealthUrl(proxyUrl: string): string {
  const checked = validateCorsProxyUrl(proxyUrl || DEFAULT_CORS_PROXY_URL);
  if (!checked.ok) return '';
  const trimmed = checked.url.replace(/\/+$/, '');
  if (trimmed.endsWith('/health')) return trimmed;
  return `${trimmed}/health`;
}

export type UrlValidationResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * Validates that an upstream AI API base URL uses strictly `http:` or `https:`.
 */
export function validateAiBaseUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '请填写有效的 API Base URL（以 https:// 或 http:// 开头）' };
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { ok: false, error: 'Base URL 包含非法控制字符' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        ok: false,
        error: `不支持的 Base URL 协议 (${parsed.protocol})，仅允许 https:// 或 http://`,
      };
    }
    return { ok: true, url: trimmed.replace(/\/+$/, '') };
  } catch {
    return { ok: false, error: 'Base URL 格式无效，请填写完整的 https:// 或 http:// 地址' };
  }
}

/**
 * Validates CORS proxy URL strictly:
 * - Allows same-origin relative `/api/...` paths (rejecting protocol-relative `//...`,
 *   backslashes, control chars, or `..` path traversal)
 * - Allows explicit `https://...` URLs
 * - Rejects plaintext `http://`, `javascript:`, `data:`, etc. so API keys are never sent insecurely
 */
export function validateCorsProxyUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, url: DEFAULT_CORS_PROXY_URL };
  }
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) {
    return { ok: false, error: '代理地址包含非法字符，仅允许 https:// 或站内 /api/... 路径' };
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      return { ok: false, error: '不允许协议相对路径 (//...)，请填写 /api/... 或 https://...' };
    }
    try {
      const dummyOrigin = 'https://same-origin.invalid';
      const parsed = new URL(trimmed, dummyOrigin);
      if (parsed.origin !== dummyOrigin) {
        return { ok: false, error: '相对代理路径必须为同源 /api/... 路径' };
      }
      if (parsed.pathname !== '/api' && !parsed.pathname.startsWith('/api/')) {
        return { ok: false, error: '站内代理路径必须以 /api/ 开头（例如 /api/ai-proxy）' };
      }
      return { ok: true, url: `${parsed.pathname}${parsed.search}` };
    } catch {
      return { ok: false, error: '代理路径格式无效，请填写 /api/... 或 https://...' };
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: '远程代理必须使用 https:// 加密协议，或填写同源相对路径 /api/...',
      };
    }
    return { ok: true, url: trimmed };
  } catch {
    return {
      ok: false,
      error: '代理地址格式无效，仅允许 https://... 或相对路径 /api/...',
    };
  }
}

/**
 * Silently probes whether the hosting origin exposes a same-origin CORS proxy.
 * STRICTLY skips any network request on `file:` protocol or invalid proxy URLs!
 */
export async function probeSameOriginProxy(
  url: string = DEFAULT_CORS_PROXY_HEALTH_URL,
): Promise<boolean> {
  if (!isHttpOrigin()) return false;
  const checked = validateCorsProxyUrl(url);
  if (!checked.ok) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(checked.url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
