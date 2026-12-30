import {
  decryptSecretWithPassphrase,
  encryptSecretWithPassphrase,
  isEncryptedSecret,
} from '@/lib/crypto-vault';

export type AiProvider = 'openai-compatible' | 'openai-responses' | 'gemini' | 'anthropic';
export type AiStorageMode = 'local' | 'session';
export type AiThinkingMode = 'default' | 'enabled' | 'disabled';
export type AiReasoningEffort = '' | 'minimal' | 'low' | 'medium' | 'high' | 'max';
export type AiContextDepth = 'compact' | 'standard' | 'deep';
export type AiPresetCategory = 'official' | 'cloud' | 'local';
export type AiModelCapability = 'reasoning' | 'vision' | 'function-call' | 'free';

export interface AiApiKeyEntry {
  id: string;
  key: string;
  label: string;
  enabled: boolean;
}

export interface AiModelEntry {
  id: string;
  name?: string;
  group?: string;
  capabilities?: AiModelCapability[];
}

export interface AiProfile {
  id: string;
  name: string;
  provider: AiProvider;
  baseUrl: string;
  /** Synced with the first enabled key in `apiKeys` for lossless backward compatibility. */
  apiKey: string;
  apiKeys: AiApiKeyEntry[];
  model: string;
  models: AiModelEntry[];
  temperatureEnabled: boolean;
  temperature: number;
  topPEnabled: boolean;
  topP: number;
  frequencyPenaltyEnabled: boolean;
  frequencyPenalty: number;
  presencePenaltyEnabled: boolean;
  presencePenalty: number;
  /** `-1` means unlimited (omit parameter from request); otherwise integer in [128, 65536]. */
  maxTokens: number;
  thinkingMode: AiThinkingMode;
  thinkingBudget: number | null;
  reasoningEffort: AiReasoningEffort;
  extraBodyJson: string;
  customHeadersJson: string;
  streamEnabled: boolean;
  timeoutSec: number;
  retryCount: number;
  fallbackProfileId: string | null;
  fallbackModel: string | null;
  systemAddon: string;
  enableAnthropicPromptCache?: boolean;
  contextWindowOverride?: number | null;
}

export type AiAutoDistillMemoryMode = 'staging' | 'auto_safe';
export type AiEmbeddingMode = 'reuse_chat' | 'custom';
export type AiImageProtocol = 'siliconflow-images' | 'openai-images' | 'gemini-image';
export type AiImageAspectRatio = '1:1' | '16:9' | '4:3' | '3:4';
export type AiWebSearchProvider = 'tavily' | 'serper' | 'brave' | 'exa' | 'searxng';
export type AiWebSearchRoutingMode = 'auto' | 'provider_only' | 'native_only';

export interface AiEmbeddingConfig {
  enabled: boolean;
  mode: AiEmbeddingMode;
  provider: 'openai-compatible' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions?: number | null;
}

export interface AiImageGenConfig {
  enabled: boolean;
  mode: AiEmbeddingMode;
  protocol: AiImageProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultAspectRatio: AiImageAspectRatio;
}

export interface AiWebSearchConfig {
  enabled: boolean;
  routingMode: AiWebSearchRoutingMode;
  provider: AiWebSearchProvider;
  apiKey: string;
  searxngBaseUrl: string;
  includeImages: boolean;
  includeVideos: boolean;
  maxWebResults: number;
  maxMediaResults: number;
}

export interface AiPlantUmlConfig {
  endpoint: string;
  rememberAllowRemote: boolean;
}

export const DEFAULT_PLANTUML_ENDPOINT = 'https://www.plantuml.com/plantuml/svg/';

export interface AiConfigState {
  activeProfileId: string;
  profiles: AiProfile[];
  storageMode: AiStorageMode;
  useCorsProxy: boolean;
  corsProxyUrl: string;
  enableNoteRag: boolean;
  contextDepth: AiContextDepth;
  enablePersonalMemory: boolean;
  autoCompactEnabled: boolean;
  autoAddWeaknessFromAi: boolean;
  /** Session-boundary background Track B memory distillation toggle. */
  autoDistillEnabled: boolean;
  /** 'staging' -> 1-click inbox confirmation; 'auto_safe' -> direct unpinned auto-save after hard pipeline. */
  autoDistillMemoryMode: AiAutoDistillMemoryMode;
  /** Tier-2 BYOK semantic embedding config (keys strictly isolated in Web Storage). */
  embedding?: AiEmbeddingConfig;
  /** Independent image generation API config (keys strictly isolated in Web Storage). */
  imageGen?: AiImageGenConfig;
  /** Opt-in remote PlantUML rendering endpoint & privacy consent flag. */
  plantuml?: AiPlantUmlConfig;
  /** Web search & rich media retrieval config (keys strictly isolated in Web Storage). */
  webSearch?: AiWebSearchConfig;
  /** Optional local WebCrypto PBKDF2 + AES-256-GCM passphrase vault flag. */
  vaultEncrypted?: boolean;
  /** Encrypted verifier sentinel so unlock validates passphrase even when all keys are empty. */
  vaultVerifier?: string;
}

export interface AiPresetTemplate {
  key: string;
  label: string;
  badge: string;
  description: string;
  category: AiPresetCategory;
  docsUrl?: string;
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

const KEY_ROTATION_STORAGE_KEY = 'scholarkit:ai-key-rotation:v1';
const keyRotationMemoryCursors = new Map<string, number>();

export const AI_PRESET_TEMPLATES: AiPresetTemplate[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    badge: 'OpenAI Chat',
    description: '官方 GPT-4o / GPT-5 / o 系列 Chat Completions 接口',
    category: 'official',
    docsUrl: 'https://platform.openai.com/api-keys',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    key: 'openai-responses',
    label: 'OpenAI Responses',
    badge: 'Responses',
    description: 'OpenAI 新一代 Responses API（原生推理与指令分离）',
    category: 'official',
    docsUrl: 'https://platform.openai.com/api-keys',
    provider: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    badge: 'OpenAI Chat',
    description: '支持 deepseek-chat 与 deepseek-reasoner 思考链',
    category: 'official',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    key: 'gemini',
    label: 'Google Gemini',
    badge: 'Gemini SSE',
    description: 'Google Generative Language 官方流式接口',
    category: 'official',
    docsUrl: 'https://aistudio.google.com/apikey',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude',
    badge: 'Anthropic',
    description: 'Claude Messages 直连浏览器流式接口',
    category: 'official',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-sonnet-latest',
  },
  {
    key: 'xai',
    label: 'xAI Grok',
    badge: 'OpenAI Chat',
    description: 'xAI 官方 Grok 推理与对话模型接口',
    category: 'official',
    docsUrl: 'https://console.x.ai/',
    provider: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
  },
  {
    key: 'moonshot',
    label: 'Moonshot Kimi',
    badge: 'OpenAI Chat',
    description: '月之暗面 Kimi 长上下文官方接口',
    category: 'official',
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
    provider: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2-0711-preview',
  },
  {
    key: 'zhipu',
    label: '智谱 BigModel',
    badge: 'OpenAI Chat',
    description: '智谱开放平台 GLM 系列模型接口',
    category: 'official',
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
  },
  {
    key: 'dashscope',
    label: '阿里云百炼 DashScope',
    badge: 'OpenAI Chat',
    description: '通义千问 Qwen / QwQ OpenAI 兼容模式',
    category: 'official',
    docsUrl: 'https://bailian.console.aliyun.com/',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    badge: '云聚合',
    description: '单 Key 聚合多厂商模型与免费额度模型',
    category: 'cloud',
    docsUrl: 'https://openrouter.ai/keys',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
  {
    key: 'siliconflow',
    label: 'SiliconFlow 国内站',
    badge: '云托管',
    description: '国内低延迟 Qwen / DeepSeek 托管',
    category: 'cloud',
    docsUrl: 'https://cloud.siliconflow.cn/account/ak',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3.2',
  },
  {
    key: 'siliconflow-intl',
    label: 'SiliconFlow 国际站',
    badge: '云托管',
    description: '国际站低延迟，适配 DeepSeek 1214 / V3.2 混合思考调节',
    category: 'cloud',
    docsUrl: 'https://cloud.siliconflow.com/account/ak',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.com/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash-1214',
    defaultMaxTokens: -1,
    defaultThinkingMode: 'enabled',
    defaultThinkingBudget: 4096,
  },
  {
    key: 'groq',
    label: 'Groq',
    badge: '高速推理',
    description: 'LPU 超低延迟开源模型托管服务',
    category: 'cloud',
    docsUrl: 'https://console.groq.com/keys',
    provider: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    key: 'together',
    label: 'Together AI',
    badge: '云托管',
    description: '高吞吐开源大模型云端推理平台',
    category: 'cloud',
    docsUrl: 'https://api.together.xyz/settings/api-keys',
    provider: 'openai-compatible',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
  },
  {
    key: 'custom-openai',
    label: '自定义 OpenAI 兼容',
    badge: '自定义网关',
    description: '兼容 OneAPI / NewAPI / vLLM / LiteLLM 等网关',
    category: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    key: 'ollama',
    label: '本地 Ollama',
    badge: '本机免 Key',
    description: '完全离线运行本机大模型，无需 API Key',
    category: 'local',
    docsUrl: 'https://ollama.com/download',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    allowsEmptyKey: true,
  },
  {
    key: 'lmstudio',
    label: '本地 LM Studio',
    badge: '本机免 Key',
    description: '连接本机 LM Studio Local Server（默认 1234 端口）',
    category: 'local',
    docsUrl: 'https://lmstudio.ai/',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    allowsEmptyKey: true,
  },
];

export const PROVIDER_LABEL: Record<AiProvider, string> = {
  'openai-compatible': 'OpenAI Chat',
  'openai-responses': 'OpenAI Responses',
  gemini: 'Google Gemini',
  anthropic: 'Anthropic Claude',
};

export function deriveModelGroupName(modelId: string, fallback = '其他'): string {
  const trimmed = typeof modelId === 'string' ? modelId.trim() : '';
  if (!trimmed) return fallback;
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx > 0) {
    return trimmed.slice(0, slashIdx).trim() || fallback;
  }
  const dashIdx = trimmed.indexOf('-');
  if (dashIdx > 0) {
    return trimmed.slice(0, dashIdx).trim() || fallback;
  }
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    return trimmed.slice(0, colonIdx).trim() || fallback;
  }
  return trimmed;
}

const REASONING_MODEL_PATTERN =
  /deepseek-r1|deepseek-reasoner|1214|v3\.2|v4\.1|qwq|thinking|claude-3[.-]7|claude-4|claude-(?:sonnet|opus|haiku)-4|gemini-2\.5|gemini-3|gpt-5|(^|[/:-])o[134]($|[-._:])/i;
const VISION_MODEL_PATTERN =
  /gpt-4o|gpt-4\.1|gpt-5|(^|[/:-])o[34]($|[-._:])|claude-3|claude-4|claude-(?:sonnet|opus|haiku)-4|gemini|vision|(^|[/._-])vl($|[/._-])|glm-4v|pixtral|llava|internvl|minicpm-v|grok-2-vision|grok-4|llama-4/i;
const FUNCTION_CALL_CANDIDATE_PATTERN =
  /gpt-4|gpt-5|(^|[/:-])o[34]($|[-._:])|claude-3|claude-4|claude-(?:sonnet|opus|haiku)-4|gemini|deepseek|qwen|glm-4|kimi|moonshot|grok|llama-3|mistral/i;
const NON_CHAT_MODEL_PATTERN = /r1-distill|embed|rerank|whisper|tts|dall-e|moderation/i;
const FREE_MODEL_PATTERN = /(?::free|-free)(?:$|\b)/i;

export function inferModelCapabilities(modelId: string): AiModelCapability[] {
  const id = typeof modelId === 'string' ? modelId.trim() : '';
  if (!id) return [];
  const caps: AiModelCapability[] = [];
  if (REASONING_MODEL_PATTERN.test(id)) {
    caps.push('reasoning');
  }
  if (VISION_MODEL_PATTERN.test(id)) {
    caps.push('vision');
  }
  if (FUNCTION_CALL_CANDIDATE_PATTERN.test(id) && !NON_CHAT_MODEL_PATTERN.test(id)) {
    caps.push('function-call');
  }
  if (FREE_MODEL_PATTERN.test(id)) {
    caps.push('free');
  }
  return caps;
}

export function createModelEntry(id: string, name?: string): AiModelEntry {
  const cleanId = id.trim();
  const cleanName = name?.trim();
  return {
    id: cleanId,
    ...(cleanName && cleanName !== cleanId ? { name: cleanName } : {}),
    group: deriveModelGroupName(cleanId),
    capabilities: inferModelCapabilities(cleanId),
  };
}

export function maskApiKey(key: string): string {
  const trimmed = typeof key === 'string' ? key.trim() : '';
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '****';
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export function parseMultiApiKeysInput(raw: string): string[] {
  if (typeof raw !== 'string') return [];
  const parts = raw.split(/[\r\n,，]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const cleaned = part.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

export function getEnabledApiKeys(
  profile: Pick<AiProfile, 'apiKey' | 'apiKeys'> | null | undefined,
): AiApiKeyEntry[] {
  if (!profile) return [];
  if (Array.isArray(profile.apiKeys) && profile.apiKeys.length > 0) {
    return profile.apiKeys.filter(
      (entry) => Boolean(entry && entry.enabled && typeof entry.key === 'string' && entry.key.trim().length > 0),
    );
  }
  const single = typeof profile.apiKey === 'string' ? profile.apiKey.trim() : '';
  if (single) {
    return [{ id: 'key-primary', key: single, label: '默认 Key', enabled: true }];
  }
  return [];
}

function readRotationCursor(profileId: string): number {
  const mem = keyRotationMemoryCursors.get(profileId);
  if (mem !== undefined) return mem;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(KEY_ROTATION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const val = parsed?.[profileId];
        if (typeof val === 'number' && Number.isInteger(val) && val >= 0) {
          keyRotationMemoryCursors.set(profileId, val);
          return val;
        }
      }
    } catch {
      // ignore restricted sessionStorage
    }
  }
  return 0;
}

function writeRotationCursor(profileId: string, nextCursor: number): void {
  keyRotationMemoryCursors.set(profileId, nextCursor);
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(KEY_ROTATION_STORAGE_KEY);
      const parsed: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      parsed[profileId] = nextCursor;
      window.sessionStorage.setItem(KEY_ROTATION_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      // ignore restricted sessionStorage
    }
  }
}

export function resetApiKeyRotationCursors(): void {
  keyRotationMemoryCursors.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(KEY_ROTATION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function selectRotatingApiKey(profile: AiProfile): {
  key: string;
  entry: AiApiKeyEntry | null;
  poolSize: number;
} {
  const enabled = getEnabledApiKeys(profile);
  if (enabled.length === 0) {
    return { key: '', entry: null, poolSize: 0 };
  }
  if (enabled.length === 1) {
    return { key: enabled[0].key, entry: enabled[0], poolSize: 1 };
  }
  const cursor = readRotationCursor(profile.id);
  const idx = cursor % enabled.length;
  const entry = enabled[idx];
  writeRotationCursor(profile.id, (idx + 1) % enabled.length);
  return { key: entry.key, entry, poolSize: enabled.length };
}

export function getOrderedFallbackKeys(
  profile: AiProfile,
  failedKeyId: string | null,
): AiApiKeyEntry[] {
  const enabled = getEnabledApiKeys(profile);
  if (enabled.length === 0) return [];
  if (!failedKeyId) return [...enabled];
  const failedIdx = enabled.findIndex((entry) => entry.id === failedKeyId);
  if (failedIdx < 0) return [...enabled];
  if (enabled.length === 1) return [];
  return [...enabled.slice(failedIdx + 1), ...enabled.slice(0, failedIdx)];
}

export function createProfileFromPreset(
  preset: AiPresetTemplate,
  overrides?: Partial<AiProfile>,
): AiProfile {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const model = overrides?.model?.trim() || preset.defaultModel;
  return normalizeProfile(
    {
      id: `${preset.key}-${suffix}`,
      name: preset.label,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      apiKey: '',
      apiKeys: [],
      model,
      models: [createModelEntry(model)],
      temperatureEnabled: false,
      temperature: 0.4,
      topPEnabled: false,
      topP: 0.9,
      frequencyPenaltyEnabled: false,
      frequencyPenalty: 0,
      presencePenaltyEnabled: false,
      presencePenalty: 0,
      maxTokens: preset.defaultMaxTokens ?? 2048,
      thinkingMode: preset.defaultThinkingMode ?? 'default',
      thinkingBudget: preset.defaultThinkingBudget ?? null,
      reasoningEffort: preset.defaultReasoningEffort ?? '',
      extraBodyJson: '',
      customHeadersJson: '',
      streamEnabled: true,
      timeoutSec: 45,
      retryCount: 2,
      fallbackProfileId: null,
      fallbackModel: null,
      systemAddon: '',
      enableAnthropicPromptCache: false,
      contextWindowOverride: null,
      ...overrides,
    },
    0,
  );
}

export function createDefaultAiConfig(): AiConfigState {
  const defaultProfile: AiProfile = {
    id: 'default-openai',
    name: 'OpenAI',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    apiKeys: [],
    model: 'gpt-4o-mini',
    models: [createModelEntry('gpt-4o-mini')],
    temperatureEnabled: false,
    temperature: 0.4,
    topPEnabled: false,
    topP: 0.9,
    frequencyPenaltyEnabled: false,
    frequencyPenalty: 0,
    presencePenaltyEnabled: false,
    presencePenalty: 0,
    maxTokens: 2048,
    thinkingMode: 'default',
    thinkingBudget: null,
    reasoningEffort: '',
    extraBodyJson: '',
    customHeadersJson: '',
    streamEnabled: true,
    timeoutSec: 45,
    retryCount: 2,
    fallbackProfileId: null,
    fallbackModel: null,
    systemAddon: '',
    enableAnthropicPromptCache: false,
    contextWindowOverride: null,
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
    autoCompactEnabled: false,
    autoAddWeaknessFromAi: false,
    autoDistillEnabled: true,
    autoDistillMemoryMode: 'staging',
    embedding: {
      enabled: false,
      mode: 'reuse_chat',
      provider: 'openai-compatible',
      baseUrl: 'https://api.siliconflow.com/v1',
      apiKey: '',
      model: 'BAAI/bge-m3',
      dimensions: null,
    },
    imageGen: {
      enabled: false,
      mode: 'reuse_chat',
      protocol: 'siliconflow-images',
      baseUrl: 'https://api.siliconflow.com/v1',
      apiKey: '',
      model: 'black-forest-labs/FLUX.1-schnell',
      defaultAspectRatio: '16:9',
    },
    plantuml: {
      endpoint: DEFAULT_PLANTUML_ENDPOINT,
      rememberAllowRemote: false,
    },
    webSearch: {
      enabled: false,
      routingMode: 'auto',
      provider: 'tavily',
      apiKey: '',
      searxngBaseUrl: '',
      includeImages: true,
      includeVideos: true,
      maxWebResults: 6,
      maxMediaResults: 6,
    },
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

export type CustomHeadersParseResult =
  | { ok: true; value: Record<string, string> | null }
  | { ok: false; error: string };

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'content-length',
  'origin',
  'referer',
  'cookie',
  'proxy-authorization',
]);
const PROTO_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_HEADER_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * Validates optional user-supplied custom HTTP headers JSON.
 * Ensures a plain object with safe string header names/values,
 * blocking control characters, prototype pollution keys, and unsafe browser headers.
 */
export function parseCustomHeadersJson(raw: string): CustomHeadersParseResult {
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
        ? `自定义请求头 JSON 语法无效：${detail}`
        : '自定义请求头 JSON 语法无效，请检查 JSON 对象格式',
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      error: '自定义请求头必须是 JSON 对象（例如 {"X-Title": "ScholarKit"}）',
    };
  }

  const out: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(parsed as Record<string, unknown>)) {
    if (PROTO_POLLUTION_KEYS.has(rawKey)) {
      return { ok: false, error: `自定义请求头包含非法键名：${rawKey}` };
    }
    const key = rawKey.trim();
    if (!key || !VALID_HEADER_NAME_REGEX.test(key)) {
      return { ok: false, error: `自定义请求头名称非法：「${rawKey}」` };
    }
    if (FORBIDDEN_HEADER_NAMES.has(key.toLowerCase())) {
      return { ok: false, error: `出于安全限制，不允许覆盖请求头：${key}` };
    }
    if (typeof rawVal !== 'string') {
      return { ok: false, error: `请求头「${key}」的值必须是字符串` };
    }
    if (/[\r\n\u0000-\u001F\u007F]/.test(rawVal)) {
      return { ok: false, error: `请求头「${key}」的值包含非法换行或控制字符` };
    }
    out[key] = rawVal;
  }

  return { ok: true, value: Object.keys(out).length > 0 ? out : null };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function normalizeProvider(raw: unknown): AiProvider {
  if (
    raw === 'gemini' ||
    raw === 'anthropic' ||
    raw === 'openai-compatible' ||
    raw === 'openai-responses'
  ) {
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

function normalizeContextWindowOverride(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(10_000_000, Math.max(1024, num)));
}

const VALID_CAPABILITIES = new Set<AiModelCapability>([
  'reasoning',
  'vision',
  'function-call',
  'free',
]);

function normalizeApiKeys(rawKeys: unknown, rawApiKey: unknown): {
  apiKeys: AiApiKeyEntry[];
  apiKey: string;
} {
  const legacyKey = typeof rawApiKey === 'string' ? rawApiKey.trim() : '';
  const seenKeys = new Set<string>();
  const normalized: AiApiKeyEntry[] = [];

  if (Array.isArray(rawKeys)) {
    for (let i = 0; i < rawKeys.length; i++) {
      const item = rawKeys[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<AiApiKeyEntry>;
      const key = typeof obj.key === 'string' ? obj.key.trim() : '';
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `key-${i + 1}`;
      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 48)
          : normalized.length === 0
            ? '默认 Key'
            : `Key ${normalized.length + 1}`;
      normalized.push({
        id,
        key,
        label,
        enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      });
    }
  }

  // Legacy migration or single-key input when `apiKeys` is absent/empty
  if (normalized.length === 0 && legacyKey) {
    normalized.push({
      id: 'key-primary',
      key: legacyKey,
      label: '默认 Key',
      enabled: true,
    });
  }

  const firstEnabled = normalized.find((entry) => entry.enabled);
  return {
    apiKeys: normalized,
    apiKey: firstEnabled ? firstEnabled.key : '',
  };
}

function normalizeModels(rawModels: unknown, activeModel: string): AiModelEntry[] {
  const seen = new Set<string>();
  const out: AiModelEntry[] = [];

  if (Array.isArray(rawModels)) {
    for (const item of rawModels) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<AiModelEntry>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined;
      const group =
        typeof obj.group === 'string' && obj.group.trim()
          ? obj.group.trim()
          : deriveModelGroupName(id);
      const capabilities = Array.isArray(obj.capabilities)
        ? Array.from(
            new Set(
              obj.capabilities.filter(
                (c): c is AiModelCapability =>
                  typeof c === 'string' && VALID_CAPABILITIES.has(c as AiModelCapability),
              ),
            ),
          )
        : inferModelCapabilities(id);
      out.push({
        id,
        ...(name && name !== id ? { name } : {}),
        group,
        capabilities,
      });
    }
  }

  if (out.length === 0 && activeModel.trim()) {
    out.push(createModelEntry(activeModel));
  }

  return out;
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

  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : `profile-${fallbackIndex + 1}`;
  const model =
    typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : defaultModel;
  const { apiKeys, apiKey } = normalizeApiKeys(raw.apiKeys, raw.apiKey);
  const models = normalizeModels(raw.models, model);
  const temperature = clampNumber(raw.temperature, 0, 2, 0.4);
  const temperatureEnabled =
    typeof raw.temperatureEnabled === 'boolean'
      ? raw.temperatureEnabled
      : raw.temperature !== undefined && Number.isFinite(Number(raw.temperature)) && Number(raw.temperature) !== 0.4;

  const rawFallbackProfileId =
    typeof raw.fallbackProfileId === 'string' ? raw.fallbackProfileId.trim() : '';
  const fallbackProfileId =
    rawFallbackProfileId && rawFallbackProfileId !== id ? rawFallbackProfileId : null;
  const rawFallbackModel =
    typeof raw.fallbackModel === 'string' ? raw.fallbackModel.trim() : '';
  const fallbackModel = rawFallbackModel || null;

  return {
    id,
    name:
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : `配置 ${fallbackIndex + 1}`,
    provider,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : defaultBase,
    apiKey,
    apiKeys,
    model,
    models,
    temperatureEnabled,
    temperature,
    topPEnabled: Boolean(raw.topPEnabled),
    topP: clampNumber(raw.topP, 0, 1, 0.9),
    frequencyPenaltyEnabled: Boolean(raw.frequencyPenaltyEnabled),
    frequencyPenalty: clampNumber(raw.frequencyPenalty, -2, 2, 0),
    presencePenaltyEnabled: Boolean(raw.presencePenaltyEnabled),
    presencePenalty: clampNumber(raw.presencePenalty, -2, 2, 0),
    maxTokens: normalizeMaxTokens(raw.maxTokens),
    thinkingMode: normalizeThinkingMode(raw.thinkingMode),
    thinkingBudget: normalizeThinkingBudget(raw.thinkingBudget),
    reasoningEffort: normalizeReasoningEffort(raw.reasoningEffort),
    extraBodyJson: typeof raw.extraBodyJson === 'string' ? raw.extraBodyJson : '',
    customHeadersJson: typeof raw.customHeadersJson === 'string' ? raw.customHeadersJson : '',
    streamEnabled: typeof raw.streamEnabled === 'boolean' ? raw.streamEnabled : true,
    timeoutSec: Math.round(clampNumber(raw.timeoutSec, 10, 180, 45)),
    retryCount: Math.round(clampNumber(raw.retryCount, 0, 3, 2)),
    fallbackProfileId,
    fallbackModel,
    systemAddon: typeof raw.systemAddon === 'string' ? raw.systemAddon : '',
    enableAnthropicPromptCache: Boolean(raw.enableAnthropicPromptCache),
    contextWindowOverride: normalizeContextWindowOverride(raw.contextWindowOverride),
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
    autoCompactEnabled: Boolean(obj.autoCompactEnabled),
    autoAddWeaknessFromAi: Boolean(obj.autoAddWeaknessFromAi),
    autoDistillEnabled:
      typeof obj.autoDistillEnabled === 'boolean' ? obj.autoDistillEnabled : true,
    autoDistillMemoryMode:
      obj.autoDistillMemoryMode === 'auto_safe' ? 'auto_safe' : 'staging',
    embedding: normalizeEmbeddingConfig(obj.embedding, defaults.embedding!),
    imageGen: normalizeImageGenConfig(obj.imageGen, defaults.imageGen!),
    plantuml: normalizePlantUmlConfig(obj.plantuml, defaults.plantuml!),
    webSearch: normalizeWebSearchConfig(obj.webSearch, defaults.webSearch!),
    vaultEncrypted: Boolean(obj.vaultEncrypted),
    ...(typeof obj.vaultVerifier === 'string' && obj.vaultVerifier.trim()
      ? { vaultVerifier: obj.vaultVerifier.trim() }
      : {}),
  };
}

function normalizeEmbeddingConfig(
  raw: unknown,
  fallback: AiEmbeddingConfig,
): AiEmbeddingConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const rawDim = obj.dimensions;
  const dimNum = typeof rawDim === 'number' ? rawDim : Number(rawDim);
  const dimensions =
    rawDim !== null && rawDim !== undefined && rawDim !== '' && Number.isFinite(dimNum) && dimNum >= 64
      ? Math.round(Math.min(4096, dimNum))
      : null;
  return {
    enabled: Boolean(obj.enabled),
    mode: obj.mode === 'custom' ? 'custom' : 'reuse_chat',
    provider: obj.provider === 'gemini' ? 'gemini' : 'openai-compatible',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : fallback.baseUrl,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '',
    model: typeof obj.model === 'string' ? obj.model.trim() : fallback.model,
    dimensions,
  };
}

function normalizeImageGenConfig(
  raw: unknown,
  fallback: AiImageGenConfig,
): AiImageGenConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const protocol: AiImageProtocol =
    obj.protocol === 'openai-images' ||
    obj.protocol === 'gemini-image' ||
    obj.protocol === 'siliconflow-images'
      ? obj.protocol
      : fallback.protocol;
  const defaultAspectRatio: AiImageAspectRatio =
    obj.defaultAspectRatio === '1:1' ||
    obj.defaultAspectRatio === '16:9' ||
    obj.defaultAspectRatio === '4:3' ||
    obj.defaultAspectRatio === '3:4'
      ? obj.defaultAspectRatio
      : fallback.defaultAspectRatio;
  // Legacy `autoTriggerPolicy` is intentionally ignored on read for zero-breakage upgrades.
  return {
    enabled: Boolean(obj.enabled),
    mode: obj.mode === 'custom' ? 'custom' : 'reuse_chat',
    protocol,
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : fallback.baseUrl,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '',
    model: typeof obj.model === 'string' ? obj.model.trim() : fallback.model,
    defaultAspectRatio,
  };
}

function normalizeWebSearchConfig(
  raw: unknown,
  fallback: AiWebSearchConfig,
): AiWebSearchConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const provider: AiWebSearchProvider =
    obj.provider === 'tavily' ||
    obj.provider === 'serper' ||
    obj.provider === 'brave' ||
    obj.provider === 'exa' ||
    obj.provider === 'searxng'
      ? obj.provider
      : fallback.provider;
  const routingMode: AiWebSearchRoutingMode =
    obj.routingMode === 'auto' ||
    obj.routingMode === 'provider_only' ||
    obj.routingMode === 'native_only'
      ? obj.routingMode
      : fallback.routingMode;
  const rawSearx = typeof obj.searxngBaseUrl === 'string' ? obj.searxngBaseUrl.trim() : '';
  const searxngBaseUrl = /^https?:\/\//i.test(rawSearx) ? rawSearx.replace(/\/+$/, '') : '';
  const maxWebResults = Math.round(clampNumber(obj.maxWebResults, 3, 10, fallback.maxWebResults));
  const maxMediaResults = Math.round(
    clampNumber(obj.maxMediaResults, 2, 8, fallback.maxMediaResults),
  );
  return {
    enabled: Boolean(obj.enabled),
    routingMode,
    provider,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '',
    searxngBaseUrl,
    includeImages: typeof obj.includeImages === 'boolean' ? obj.includeImages : fallback.includeImages,
    includeVideos: typeof obj.includeVideos === 'boolean' ? obj.includeVideos : fallback.includeVideos,
    maxWebResults,
    maxMediaResults,
  };
}

/**
 * Collects all configured API keys across chat profiles, embedding, imageGen, and webSearch
 * so error messages and logs can be deterministically scrubbed before display/storage.
 */
export function collectSecretsForRedaction(
  config?: Partial<AiConfigState> | null,
  extra?: readonly (string | null | undefined)[],
): string[] {
  const set = new Set<string>();
  const add = (val: unknown) => {
    if (typeof val === 'string') {
      const t = val.trim();
      if (t.length >= 6) set.add(t);
    }
  };
  if (config) {
    for (const p of config.profiles ?? []) {
      add(p.apiKey);
      for (const entry of p.apiKeys ?? []) add(entry?.key);
    }
    add(config.embedding?.apiKey);
    add(config.imageGen?.apiKey);
    add(config.webSearch?.apiKey);
  }
  for (const item of extra ?? []) add(item);
  return Array.from(set);
}

function normalizePlantUmlConfig(
  raw: unknown,
  fallback: AiPlantUmlConfig,
): AiPlantUmlConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const rawEndpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  const validEndpoint = /^https?:\/\//i.test(rawEndpoint) ? rawEndpoint : fallback.endpoint;
  return {
    endpoint: validEndpoint,
    rememberAllowRemote: Boolean(obj.rememberAllowRemote),
  };
}

export function isHttpOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

function parseCandidateBaseUrl(raw: string): URL | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  const candidate = trimmed.endsWith('#') ? trimmed.slice(0, -1).trim() : trimmed;
  if (!candidate) return null;
  try {
    return new URL(candidate);
  } catch {
    return null;
  }
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

export function isLocalOllamaProfile(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'name' | 'id'> | null | undefined,
): boolean {
  if (!profile || profile.provider !== 'openai-compatible') return false;
  const parsed = parseCandidateBaseUrl(profile.baseUrl);
  if (!parsed || !isLoopbackHost(parsed.hostname)) return false;
  return (
    parsed.port === '11434' ||
    /ollama/i.test(profile.name) ||
    /ollama/i.test(profile.id)
  );
}

export function allowsEmptyApiKey(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'name' | 'id'> | null | undefined,
): boolean {
  if (!profile) return false;
  if (profile.provider !== 'openai-compatible' && profile.provider !== 'openai-responses') {
    return false;
  }
  const parsed = parseCandidateBaseUrl(profile.baseUrl);
  if (!parsed) return false;
  return isLoopbackHost(parsed.hostname);
}

export function isProfileReady(profile: AiProfile | null | undefined): boolean {
  if (!profile) return false;
  if (!profile.baseUrl.trim() || !profile.model.trim()) return false;
  if (getEnabledApiKeys(profile).length > 0) return true;
  return allowsEmptyApiKey(profile);
}

export function getActiveAiProfile(config: AiConfigState): AiProfile {
  return (
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles[0] ??
    createDefaultAiConfig().profiles[0]
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Verified Official API Key Portal Direct Links (All 25 External Providers)
// ─────────────────────────────────────────────────────────────────────────────

export interface ApiKeyPortalLink {
  url: string;
  labelZh: string;
  labelEn: string;
  isLocal?: boolean;
}

const WEB_SEARCH_KEY_PORTALS: Record<AiWebSearchProvider, ApiKeyPortalLink> = {
  tavily: {
    url: 'https://app.tavily.com',
    labelZh: '免费申请 Key',
    labelEn: 'Get Free Key',
  },
  serper: {
    url: 'https://serper.dev',
    labelZh: '申请 Key',
    labelEn: 'Get Key',
  },
  brave: {
    url: 'https://brave.com/search/api',
    labelZh: '申请 Key',
    labelEn: 'Get Key',
  },
  exa: {
    url: 'https://dashboard.exa.ai',
    labelZh: '申请 Key',
    labelEn: 'Get Key',
  },
  searxng: {
    url: 'https://docs.searxng.org/',
    labelZh: '自建部署文档',
    labelEn: 'Self-Host Docs',
    isLocal: true,
  },
};

export function resolveWebSearchKeyPortal(provider: AiWebSearchProvider): ApiKeyPortalLink {
  return WEB_SEARCH_KEY_PORTALS[provider] ?? WEB_SEARCH_KEY_PORTALS.tavily;
}

export function resolveChatKeyPortal(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'name' | 'id'>,
): ApiKeyPortalLink | null {
  const urlLower = (profile.baseUrl || '').toLowerCase();
  const nameLower = `${profile.name || ''} ${profile.id || ''}`.toLowerCase();

  if (urlLower.includes('localhost:11434') || urlLower.includes('127.0.0.1:11434') || nameLower.includes('ollama')) {
    return { url: 'https://ollama.com/download', labelZh: '下载与指南', labelEn: 'Download & Guide', isLocal: true };
  }
  if (urlLower.includes('localhost:1234') || urlLower.includes('127.0.0.1:1234') || nameLower.includes('lm studio') || nameLower.includes('lmstudio')) {
    return { url: 'https://lmstudio.ai/', labelZh: '下载与指南', labelEn: 'Download & Guide', isLocal: true };
  }
  if (urlLower.includes('deepseek.com') || nameLower.includes('deepseek')) {
    return { url: 'https://platform.deepseek.com/api_keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (profile.provider === 'gemini' || urlLower.includes('generativelanguage.googleapis.com') || nameLower.includes('gemini')) {
    return { url: 'https://aistudio.google.com/apikey', labelZh: '获取免费/付费 Key', labelEn: 'Get API Key' };
  }
  if (profile.provider === 'anthropic' || urlLower.includes('anthropic.com') || nameLower.includes('claude')) {
    return { url: 'https://console.anthropic.com/settings/keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('api.x.ai') || nameLower.includes('grok') || nameLower.includes('xai')) {
    return { url: 'https://console.x.ai/', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('moonshot.cn') || nameLower.includes('kimi') || nameLower.includes('moonshot')) {
    return { url: 'https://platform.moonshot.cn/console/api-keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('bigmodel.cn') || nameLower.includes('智谱') || nameLower.includes('glm') || nameLower.includes('zhipu')) {
    return { url: 'https://open.bigmodel.cn/usercenter/apikeys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('dashscope.aliyuncs.com') || nameLower.includes('百炼') || nameLower.includes('dashscope') || nameLower.includes('qwen')) {
    return { url: 'https://bailian.console.aliyun.com/', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('openrouter.ai') || nameLower.includes('openrouter')) {
    return { url: 'https://openrouter.ai/keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('siliconflow.cn')) {
    return { url: 'https://cloud.siliconflow.cn/account/ak', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('siliconflow.com') || nameLower.includes('siliconflow') || nameLower.includes('硅基')) {
    return { url: 'https://cloud.siliconflow.com/account/ak', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('groq.com') || nameLower.includes('groq')) {
    return { url: 'https://console.groq.com/keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (urlLower.includes('together.xyz') || nameLower.includes('together')) {
    return { url: 'https://api.together.xyz/settings/api-keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  if (profile.provider === 'openai-responses' || urlLower.includes('api.openai.com') || nameLower.includes('openai')) {
    return { url: 'https://platform.openai.com/api-keys', labelZh: '获取 API Key', labelEn: 'Get API Key' };
  }
  // Fallback to matching preset docsUrl if available
  const preset = AI_PRESET_TEMPLATES.find((t) => t.baseUrl && urlLower.includes(t.baseUrl.toLowerCase().replace(/^https?:\/\//, '')));
  if (preset?.docsUrl) {
    return {
      url: preset.docsUrl,
      labelZh: preset.allowsEmptyKey ? '下载与指南' : '获取 API Key',
      labelEn: preset.allowsEmptyKey ? 'Download & Guide' : 'Get API Key',
      isLocal: Boolean(preset.allowsEmptyKey),
    };
  }
  return null;
}

export function resolveImageKeyPortal(
  imageConfig: Pick<AiImageGenConfig, 'protocol' | 'baseUrl'>,
): ApiKeyPortalLink {
  const urlLower = (imageConfig.baseUrl || '').toLowerCase();
  if (imageConfig.protocol === 'gemini-image' || urlLower.includes('googleapis.com')) {
    return { url: 'https://aistudio.google.com/apikey', labelZh: '获取绘图 Key', labelEn: 'Get Image Key' };
  }
  if (imageConfig.protocol === 'openai-images' || urlLower.includes('api.openai.com')) {
    return { url: 'https://platform.openai.com/api-keys', labelZh: '获取绘图 Key', labelEn: 'Get Image Key' };
  }
  if (urlLower.includes('siliconflow.cn')) {
    return { url: 'https://cloud.siliconflow.cn/account/ak', labelZh: '获取绘图 Key', labelEn: 'Get Image Key' };
  }
  return { url: 'https://cloud.siliconflow.com/account/ak', labelZh: '获取绘图 Key', labelEn: 'Get Image Key' };
}

export function resolveEmbeddingKeyPortal(
  embConfig: Pick<AiEmbeddingConfig, 'provider' | 'baseUrl'>,
): ApiKeyPortalLink {
  const urlLower = (embConfig.baseUrl || '').toLowerCase();
  if (embConfig.provider === 'gemini' || urlLower.includes('googleapis.com')) {
    return { url: 'https://aistudio.google.com/apikey', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  if (urlLower.includes('localhost:11434') || urlLower.includes('127.0.0.1:11434')) {
    return { url: 'https://ollama.com/download', labelZh: '下载与指南', labelEn: 'Download & Guide', isLocal: true };
  }
  if (urlLower.includes('siliconflow.cn')) {
    return { url: 'https://cloud.siliconflow.cn/account/ak', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  if (urlLower.includes('siliconflow.com')) {
    return { url: 'https://cloud.siliconflow.com/account/ak', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  if (urlLower.includes('api.openai.com')) {
    return { url: 'https://platform.openai.com/api-keys', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  if (urlLower.includes('bigmodel.cn')) {
    return { url: 'https://open.bigmodel.cn/usercenter/apikeys', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  if (urlLower.includes('dashscope.aliyuncs.com')) {
    return { url: 'https://bailian.console.aliyun.com/', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
  }
  return { url: 'https://cloud.siliconflow.com/account/ak', labelZh: '获取向量 Key', labelEn: 'Get Embed Key' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Optional WebCrypto Passphrase Vault (In-Memory Closure Only, Zero Plaintext On Disk)
// ─────────────────────────────────────────────────────────────────────────────

const VAULT_VERIFIER_PLAINTEXT = 'scholarkit-vault-verifier:v1';
let vaultPassphraseInMemory: string | null = null;
let unlockedConfigCache: AiConfigState | null = null;
let vaultPersistSeq = 0;

function hasAnyEncryptedSecrets(cfg: AiConfigState): boolean {
  if (cfg.vaultEncrypted) return true;
  if (isEncryptedSecret(cfg.vaultVerifier)) return true;
  for (const p of cfg.profiles) {
    if (isEncryptedSecret(p.apiKey)) return true;
    if (p.apiKeys?.some((k) => isEncryptedSecret(k.key))) return true;
  }
  if (isEncryptedSecret(cfg.embedding?.apiKey)) return true;
  if (isEncryptedSecret(cfg.imageGen?.apiKey)) return true;
  if (isEncryptedSecret(cfg.webSearch?.apiKey)) return true;
  return false;
}

/**
 * Merges non-secret updates onto an existing locked vault payload without ever
 * wiping or downgrading encrypted API keys stored on disk.
 */
function preserveLockedEncryptedSecrets(
  next: AiConfigState,
  storedLocked: AiConfigState,
): AiConfigState {
  const storedById = new Map<string, AiProfile>(storedLocked.profiles.map((p) => [p.id, p]));
  const mergedProfiles = next.profiles.map((p) => {
    const prev = storedById.get(p.id);
    if (!prev) return p;
    return {
      ...p,
      apiKey: p.apiKey || prev.apiKey,
      apiKeys:
        (p.apiKeys ?? []).some((k) => Boolean(k.key))
          ? p.apiKeys
          : prev.apiKeys,
    };
  });
  return {
    ...next,
    vaultEncrypted: true,
    vaultVerifier: storedLocked.vaultVerifier,
    profiles: mergedProfiles,
    embedding: next.embedding
      ? {
          ...next.embedding,
          apiKey: next.embedding.apiKey || storedLocked.embedding?.apiKey || '',
        }
      : storedLocked.embedding,
    imageGen: next.imageGen
      ? {
          ...next.imageGen,
          apiKey: next.imageGen.apiKey || storedLocked.imageGen?.apiKey || '',
        }
      : storedLocked.imageGen,
    webSearch: next.webSearch
      ? {
          ...next.webSearch,
          apiKey: next.webSearch.apiKey || storedLocked.webSearch?.apiKey || '',
        }
      : storedLocked.webSearch,
  };
}

function readRawStoredAiConfig(): AiConfigState | null {
  if (typeof window === 'undefined') return null;
  try {
    const sessionRaw = window.sessionStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (sessionRaw) return normalizeAiConfig(JSON.parse(sessionRaw), 'session');
  } catch {
    // ignore
  }
  try {
    const localRaw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (localRaw) return normalizeAiConfig(JSON.parse(localRaw), 'local');
  } catch {
    // ignore
  }
  return null;
}

function writeRawStoredAiConfig(cfg: AiConfigState): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(cfg);
  if (cfg.storageMode === 'session') {
    try {
      window.sessionStorage.setItem(AI_CONFIG_STORAGE_KEY, serialized);
    } catch {
      // ignore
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
      // ignore
    }
    try {
      window.sessionStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

function redactLockedSecretsForSyncRead(cfg: AiConfigState): AiConfigState {
  return {
    ...cfg,
    profiles: cfg.profiles.map((p) => ({
      ...p,
      apiKey: isEncryptedSecret(p.apiKey) ? '' : p.apiKey,
      apiKeys: (p.apiKeys ?? []).map((k) => ({
        ...k,
        key: isEncryptedSecret(k.key) ? '' : k.key,
      })),
    })),
    embedding: cfg.embedding
      ? { ...cfg.embedding, apiKey: isEncryptedSecret(cfg.embedding.apiKey) ? '' : cfg.embedding.apiKey }
      : undefined,
    imageGen: cfg.imageGen
      ? { ...cfg.imageGen, apiKey: isEncryptedSecret(cfg.imageGen.apiKey) ? '' : cfg.imageGen.apiKey }
      : undefined,
    webSearch: cfg.webSearch
      ? { ...cfg.webSearch, apiKey: isEncryptedSecret(cfg.webSearch.apiKey) ? '' : cfg.webSearch.apiKey }
      : undefined,
  };
}

async function encryptConfigSecrets(
  cfg: AiConfigState,
  passphrase: string,
): Promise<AiConfigState> {
  const profiles: AiProfile[] = [];
  for (const p of cfg.profiles) {
    const encApiKey = p.apiKey ? await encryptSecretWithPassphrase(p.apiKey, passphrase) : '';
    const encPool: AiApiKeyEntry[] = [];
    for (const entry of p.apiKeys ?? []) {
      encPool.push({
        ...entry,
        key: entry.key ? await encryptSecretWithPassphrase(entry.key, passphrase) : '',
      });
    }
    profiles.push({
      ...p,
      apiKey: encApiKey,
      apiKeys: encPool,
    });
  }
  const vaultVerifier = await encryptSecretWithPassphrase(VAULT_VERIFIER_PLAINTEXT, passphrase);
  return {
    ...cfg,
    vaultEncrypted: true,
    vaultVerifier,
    profiles,
    embedding: cfg.embedding
      ? {
          ...cfg.embedding,
          apiKey: cfg.embedding.apiKey
            ? await encryptSecretWithPassphrase(cfg.embedding.apiKey, passphrase)
            : '',
        }
      : undefined,
    imageGen: cfg.imageGen
      ? {
          ...cfg.imageGen,
          apiKey: cfg.imageGen.apiKey
            ? await encryptSecretWithPassphrase(cfg.imageGen.apiKey, passphrase)
            : '',
        }
      : undefined,
    webSearch: cfg.webSearch
      ? {
          ...cfg.webSearch,
          apiKey: cfg.webSearch.apiKey
            ? await encryptSecretWithPassphrase(cfg.webSearch.apiKey, passphrase)
            : '',
        }
      : undefined,
  };
}

async function decryptConfigSecrets(
  cfg: AiConfigState,
  passphrase: string,
): Promise<AiConfigState> {
  if (cfg.vaultVerifier) {
    const verified = await decryptSecretWithPassphrase(cfg.vaultVerifier, passphrase);
    if (verified !== VAULT_VERIFIER_PLAINTEXT) {
      throw new Error('Incorrect passphrase or corrupted vault verifier.');
    }
  }
  const profiles: AiProfile[] = [];
  for (const p of cfg.profiles) {
    const decApiKey = p.apiKey ? await decryptSecretWithPassphrase(p.apiKey, passphrase) : '';
    const decPool: AiApiKeyEntry[] = [];
    for (const entry of p.apiKeys ?? []) {
      decPool.push({
        ...entry,
        key: entry.key ? await decryptSecretWithPassphrase(entry.key, passphrase) : '',
      });
    }
    profiles.push({
      ...p,
      apiKey: decApiKey,
      apiKeys: decPool,
    });
  }
  const vaultVerifier = await encryptSecretWithPassphrase(VAULT_VERIFIER_PLAINTEXT, passphrase);
  return {
    ...cfg,
    vaultEncrypted: true,
    vaultVerifier,
    profiles,
    embedding: cfg.embedding
      ? {
          ...cfg.embedding,
          apiKey: cfg.embedding.apiKey
            ? await decryptSecretWithPassphrase(cfg.embedding.apiKey, passphrase)
            : '',
        }
      : undefined,
    imageGen: cfg.imageGen
      ? {
          ...cfg.imageGen,
          apiKey: cfg.imageGen.apiKey
            ? await decryptSecretWithPassphrase(cfg.imageGen.apiKey, passphrase)
            : '',
        }
      : undefined,
    webSearch: cfg.webSearch
      ? {
          ...cfg.webSearch,
          apiKey: cfg.webSearch.apiKey
            ? await decryptSecretWithPassphrase(cfg.webSearch.apiKey, passphrase)
            : '',
        }
      : undefined,
  };
}

export function isAiVaultLocked(): boolean {
  if (unlockedConfigCache && vaultPassphraseInMemory) return false;
  const raw = readRawStoredAiConfig();
  return Boolean(raw && hasAnyEncryptedSecrets(raw));
}

export function isAiVaultUnlocked(): boolean {
  return Boolean(unlockedConfigCache && vaultPassphraseInMemory);
}

export function lockAiVaultInMemory(): void {
  vaultPersistSeq++;
  vaultPassphraseInMemory = null;
  unlockedConfigCache = null;
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }
}

export async function enableAiVaultEncryption(
  passphrase: string,
  configOverride?: AiConfigState,
): Promise<AiConfigState> {
  const seq = ++vaultPersistSeq;
  const source = configOverride ?? loadAiConfig();
  const base = normalizeAiConfig(source, source.storageMode);
  const encrypted = await encryptConfigSecrets(base, passphrase);
  if (seq !== vaultPersistSeq) {
    return unlockedConfigCache ?? loadAiConfig();
  }
  vaultPassphraseInMemory = passphrase;
  unlockedConfigCache = { ...base, vaultEncrypted: true, vaultVerifier: encrypted.vaultVerifier };
  writeRawStoredAiConfig(encrypted);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }
  return unlockedConfigCache;
}

export async function unlockAiVault(
  passphrase: string,
): Promise<{ ok: true; config: AiConfigState } | { ok: false; error: string }> {
  const raw = readRawStoredAiConfig();
  if (!raw || !hasAnyEncryptedSecrets(raw)) {
    const fallback = raw ?? createDefaultAiConfig();
    return { ok: true, config: fallback };
  }
  try {
    const decrypted = await decryptConfigSecrets(raw, passphrase);
    vaultPersistSeq++;
    vaultPassphraseInMemory = passphrase;
    unlockedConfigCache = decrypted;
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
    }
    return { ok: true, config: decrypted };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unlock failed',
    };
  }
}

export async function disableAiVaultEncryption(): Promise<AiConfigState> {
  vaultPersistSeq++;
  const current = unlockedConfigCache ?? loadAiConfig();
  const plain: AiConfigState = { ...current, vaultEncrypted: false };
  delete plain.vaultVerifier;
  vaultPassphraseInMemory = null;
  unlockedConfigCache = null;
  writeRawStoredAiConfig(plain);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }
  return plain;
}

export async function saveAiConfigAsync(next: AiConfigState): Promise<AiConfigState> {
  const normalized = normalizeAiConfig(next, next.storageMode);
  if (typeof window === 'undefined') return normalized;

  if (normalized.vaultEncrypted && vaultPassphraseInMemory) {
    const seq = ++vaultPersistSeq;
    const pass = vaultPassphraseInMemory;
    unlockedConfigCache = { ...normalized, vaultEncrypted: true };
    const encrypted = await encryptConfigSecrets(normalized, pass);
    if (seq === vaultPersistSeq && vaultPassphraseInMemory === pass) {
      unlockedConfigCache = { ...normalized, vaultEncrypted: true, vaultVerifier: encrypted.vaultVerifier };
      writeRawStoredAiConfig(encrypted);
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
    }
    return unlockedConfigCache ?? loadAiConfig();
  }
  return saveAiConfig(normalized);
}

/**
 * STRICT SECURITY INVARIANT:
 * AI profiles & API keys are ONLY stored in browser localStorage or sessionStorage
 * (never in Dexie IndexedDB and never exported into ProgressSnapshot backups).
 */
export function loadAiConfig(): AiConfigState {
  if (typeof window === 'undefined') return createDefaultAiConfig();
  if (unlockedConfigCache && vaultPassphraseInMemory) {
    return unlockedConfigCache;
  }
  const stored = readRawStoredAiConfig();
  if (!stored) return createDefaultAiConfig();
  if (hasAnyEncryptedSecrets(stored)) {
    return redactLockedSecretsForSyncRead(stored);
  }
  return stored;
}

/**
 * Persists AI config strictly to the selected Web Storage tier and immediately
 * wipes the opposite storage tier so no stale API key copy lingers behind.
 */
export function saveAiConfig(next: AiConfigState): AiConfigState {
  const normalized = normalizeAiConfig(next, next.storageMode);
  if (typeof window === 'undefined') return normalized;

  if (normalized.vaultEncrypted && vaultPassphraseInMemory) {
    const seq = ++vaultPersistSeq;
    const pass = vaultPassphraseInMemory;
    unlockedConfigCache = { ...normalized, vaultEncrypted: true };
    void encryptConfigSecrets(normalized, pass)
      .then((encrypted) => {
        if (seq !== vaultPersistSeq || vaultPassphraseInMemory !== pass) return;
        if (unlockedConfigCache) {
          unlockedConfigCache = { ...unlockedConfigCache, vaultVerifier: encrypted.vaultVerifier };
        }
        writeRawStoredAiConfig(encrypted);
      })
      .catch(() => undefined);
  } else {
    const existingRaw = readRawStoredAiConfig();
    if (existingRaw && hasAnyEncryptedSecrets(existingRaw) && !vaultPassphraseInMemory) {
      // Vault is locked: preserve all encrypted secrets on disk while saving non-secret fields safely
      vaultPersistSeq++;
      const preserved = preserveLockedEncryptedSecrets(normalized, existingRaw);
      writeRawStoredAiConfig(preserved);
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
      return redactLockedSecretsForSyncRead(preserved);
    }
    vaultPersistSeq++;
    vaultPassphraseInMemory = null;
    unlockedConfigCache = null;
    const plain = { ...normalized, vaultEncrypted: false };
    delete plain.vaultVerifier;
    writeRawStoredAiConfig(plain);
  }

  try {
    window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
  } catch {
    // ignore
  }
  return normalized;
}

export function clearAllAiConfigStorage(): void {
  vaultPersistSeq++;
  vaultPassphraseInMemory = null;
  unlockedConfigCache = null;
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

export type AiBaseUrlValidationResult =
  | { ok: true; url: string; rawOverride: boolean }
  | { ok: false; error: string };

/**
 * Validates that an upstream AI API base URL uses strictly `http:` or `https:`.
 * Supports a trailing `#` suffix to force verbatim endpoint resolution without auto-appending paths.
 */
export function validateAiBaseUrl(raw: string): AiBaseUrlValidationResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { ok: false, error: '请填写有效的 API Base URL（以 https:// 或 http:// 开头）' };
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { ok: false, error: 'Base URL 包含非法控制字符' };
  }
  const rawOverride = trimmed.endsWith('#');
  const candidate = rawOverride ? trimmed.slice(0, -1).trim() : trimmed;
  if (!candidate) {
    return { ok: false, error: '请填写有效的 API Base URL（# 之前不能为空）' };
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        ok: false,
        error: `不支持的 Base URL 协议 (${parsed.protocol})，仅允许 https:// 或 http://`,
      };
    }
    return {
      ok: true,
      url: rawOverride ? candidate : candidate.replace(/\/+$/, ''),
      rawOverride,
    };
  } catch {
    return { ok: false, error: 'Base URL 格式无效，请填写完整的 https:// 或 http:// 地址' };
  }
}

export function hasApiVersionSegment(pathname: string): boolean {
  return /\/v\d+(?:alpha|beta)?(?:\/|$)/i.test(pathname);
}

export function resolveProviderEndpointUrl(params: {
  provider: AiProvider;
  baseUrl: string;
  model?: string;
  operation: 'chat' | 'models';
  stream?: boolean;
}): AiBaseUrlValidationResult {
  const checked = validateAiBaseUrl(params.baseUrl);
  if (!checked.ok) return checked;

  const { url: base, rawOverride } = checked;

  if (rawOverride) {
    if (params.operation === 'chat') {
      return { ok: true, url: base, rawOverride: true };
    }
    const clean = base.replace(/\/+$/, '');
    if (/\/(?:chat\/completions|responses|messages)$/.test(clean)) {
      return {
        ok: true,
        url: clean.replace(/\/(?:chat\/completions|responses|messages)$/, '/models'),
        rawOverride: true,
      };
    }
    if (clean.endsWith('/models')) {
      return { ok: true, url: clean, rawOverride: true };
    }
    return { ok: true, url: `${clean}/models`, rawOverride: true };
  }

  const parsed = new URL(base);
  const normalizedPathname = parsed.pathname.replace(/\/+$/, '');
  const isRootPath = normalizedPathname === '' || normalizedPathname === '/';

  if (params.provider === 'gemini') {
    const baseWithVer = hasApiVersionSegment(normalizedPathname) ? base : `${base}/v1beta`;
    if (params.operation === 'models') {
      const modelsUrl = normalizedPathname.endsWith('/models') ? base : `${baseWithVer}/models`;
      return { ok: true, url: modelsUrl, rawOverride: false };
    }
    const cleanModel = (params.model ?? '').trim().replace(/^models\//, '');
    if (!cleanModel) {
      return { ok: false, error: '请填写有效的 Gemini 模型名称' };
    }
    const suffix = params.stream === false ? ':generateContent' : ':streamGenerateContent?alt=sse';
    const chatUrl = `${baseWithVer}/models/${encodeURIComponent(cleanModel)}${suffix}`;
    return { ok: true, url: chatUrl, rawOverride: false };
  }

  if (params.provider === 'anthropic') {
    if (params.operation === 'models') {
      if (normalizedPathname.endsWith('/messages')) {
        return {
          ok: true,
          url: base.replace(/\/messages$/, '/models'),
          rawOverride: false,
        };
      }
      if (normalizedPathname.endsWith('/models')) {
        return { ok: true, url: base, rawOverride: false };
      }
      if (normalizedPathname.endsWith('/v1')) {
        return { ok: true, url: `${base}/models`, rawOverride: false };
      }
      return { ok: true, url: `${base}/v1/models`, rawOverride: false };
    }

    if (normalizedPathname.endsWith('/messages')) {
      return { ok: true, url: base, rawOverride: false };
    }
    if (normalizedPathname.endsWith('/v1')) {
      return { ok: true, url: `${base}/messages`, rawOverride: false };
    }
    return { ok: true, url: `${base}/v1/messages`, rawOverride: false };
  }

  if (params.provider === 'openai-responses') {
    if (params.operation === 'models') {
      if (normalizedPathname.endsWith('/responses')) {
        return {
          ok: true,
          url: base.replace(/\/responses$/, '/models'),
          rawOverride: false,
        };
      }
      if (normalizedPathname.endsWith('/models')) {
        return { ok: true, url: base, rawOverride: false };
      }
      return {
        ok: true,
        url: isRootPath ? `${base}/v1/models` : `${base}/models`,
        rawOverride: false,
      };
    }

    if (normalizedPathname.endsWith('/responses')) {
      return { ok: true, url: base, rawOverride: false };
    }
    return {
      ok: true,
      url: isRootPath ? `${base}/v1/responses` : `${base}/responses`,
      rawOverride: false,
    };
  }

  // Default: openai-compatible
  if (params.operation === 'models') {
    if (normalizedPathname.endsWith('/chat/completions')) {
      return {
        ok: true,
        url: base.replace(/\/chat\/completions$/, '/models'),
        rawOverride: false,
      };
    }
    if (normalizedPathname.endsWith('/models')) {
      return { ok: true, url: base, rawOverride: false };
    }
    return {
      ok: true,
      url: isRootPath ? `${base}/v1/models` : `${base}/models`,
      rawOverride: false,
    };
  }

  if (normalizedPathname.endsWith('/chat/completions')) {
    return { ok: true, url: base, rawOverride: false };
  }
  return {
    ok: true,
    url: isRootPath ? `${base}/v1/chat/completions` : `${base}/chat/completions`,
    rawOverride: false,
  };
}

export function previewProviderEndpointUrl(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'model' | 'streamEnabled'>,
): string | null {
  const resolved = resolveProviderEndpointUrl({
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    model: profile.model,
    operation: 'chat',
    stream: profile.streamEnabled,
  });
  return resolved.ok ? resolved.url : null;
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
