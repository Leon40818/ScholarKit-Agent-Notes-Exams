import {
  createVaultKeySession,
  decryptWithVaultKey,
  encryptWithVaultKey,
  isEncryptedSecret,
  isWebCryptoVaultSupported,
  validateVaultPassphrase,
} from '@/lib/crypto-vault';

export const MIN_CONTEXT_WINDOW_TOKENS = 1_024;
export const MAX_CONTEXT_WINDOW_TOKENS = 10_000_000;

export type AiProvider = 'openai-compatible' | 'openai-responses' | 'gemini' | 'anthropic';
export type AiStorageMode = 'local' | 'session';
export type AiThinkingMode = 'default' | 'enabled' | 'disabled';
export type AiReasoningEffort = '' | 'minimal' | 'low' | 'medium' | 'high' | 'max';
export type AiContextDepth = 'compact' | 'standard' | 'deep';
export type AiPresetCategory = 'official' | 'cloud' | 'local';
export type AiModelCapability = 'reasoning' | 'vision' | 'function-call' | 'free';
export type AiModelKind = 'chat' | 'embedding' | 'rerank' | 'image';
export type AiRerankProvider =
  | 'openai-compatible'
  | 'cohere'
  | 'jina'
  | 'dashscope'
  | 'voyage';
export type AiRagTopologyMode = 'intent_auto' | 'focus_only' | 'always_neighbors';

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
  /** Measured context window from provider `/models` or `/api/show` (never overrides manual `contextWindowOverride`). */
  contextWindow?: number;
  /** Measured max output tokens from provider metadata when reported. */
  maxOutputTokens?: number;
  /** Distinguishes chat vs embedding vs image models returned by `/models`. */
  modelKind?: AiModelKind;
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
export type AiWebSearchMediaPolicy = 'auto' | 'off' | 'always';

export interface AiEmbeddingConfig {
  enabled: boolean;
  mode: AiEmbeddingMode;
  provider: 'openai-compatible' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions?: number | null;
}

export interface AiRerankConfig {
  enabled: boolean;
  /** 'reuse_chat' reuses the active chat profile's baseUrl & API key (e.g. SiliconFlow /v1/rerank). */
  mode: AiEmbeddingMode;
  provider: AiRerankProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Final retained highest-relevance passage count (default 5, range 2..12). */
  topN: number;
  /** Relevance hard threshold in [0, 0.90] (default 0.35; applies when scoreKind === 'relevance'). */
  threshold: number;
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
  includeImages: AiWebSearchMediaPolicy;
  includeVideos: AiWebSearchMediaPolicy;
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
  /** Cross-encoder precision rerank config (7th vault secret slot, keys isolated in Web Storage). */
  rerank?: AiRerankConfig;
  /** Maximum retrieved course passages per turn (default 5, range 2..12; synced with rerank.topN). */
  ragTopN?: number;
  /** Prerequisite/sibling topology expansion mode (default 'intent_auto'). */
  ragTopologyMode?: AiRagTopologyMode;
  /** Enables local zero-cost kb_search / kb_read agent tools during answers (default true). */
  enableKbAgentTools?: boolean;
  /** Independent image generation API config (keys strictly isolated in Web Storage). */
  imageGen?: AiImageGenConfig;
  /** Opt-in remote PlantUML rendering endpoint & privacy consent flag. */
  plantuml?: AiPlantUmlConfig;
  /** Web search & rich media retrieval config (keys strictly isolated in Web Storage). */
  webSearch?: AiWebSearchConfig;
  /** Optional local WebCrypto PBKDF2 + AES-256-GCM passphrase vault flag (`sk_enc_v2`). */
  vaultEncrypted?: boolean;
  /** Shared 16-byte base64 salt for single-derivation `sk_enc_v2` vault encryption. */
  vaultSalt?: string;
  /** Encrypted verifier sentinel so unlock validates passphrase even when all keys are empty. */
  vaultVerifier?: string;
  /** Remembers user preference when explicitly choosing "Skip protection & save". */
  vaultOnboardingSkipped?: boolean;
  /** Marks that Step 1 initial connection setup has been completed (unlocks Steps 2–5). */
  setupCompleted?: boolean;
  /** Local-only exam behavioral telemetry toggle (default true, zero remote upload). */
  examTelemetryEnabled?: boolean;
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
export const AI_VAULT_RESET_EVENT = 'scholarkit:ai-vault-reset';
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
    autoDistillEnabled: false,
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
    rerank: {
      enabled: false,
      mode: 'reuse_chat',
      provider: 'openai-compatible',
      baseUrl: 'https://api.siliconflow.com/v1',
      apiKey: '',
      model: 'BAAI/bge-reranker-v2-m3',
      topN: 5,
      threshold: 0.35,
    },
    ragTopN: 5,
    ragTopologyMode: 'intent_auto',
    enableKbAgentTools: true,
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
      includeImages: 'auto',
      includeVideos: 'auto',
      maxWebResults: 6,
      maxMediaResults: 6,
    },
    examTelemetryEnabled: true,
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
export const SENSITIVE_HEADER_KEY_RE = /auth|key|token|secret|signature|bearer/i;

export function isSensitiveHeaderName(name: string): boolean {
  return SENSITIVE_HEADER_KEY_RE.test(name.trim());
}

/**
 * Extracts secret values from `customHeadersJson` entries whose header name matches
 * sensitive auth patterns (including bearer token bodies) for deterministic redaction.
 */
export function extractSensitiveHeaderSecrets(rawJson: string | undefined | null): string[] {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) return [];
  if (isEncryptedSecret(rawJson)) return [];
  const parsed = parseCustomHeadersJson(rawJson);
  if (!parsed.ok || !parsed.value) return [];
  const secrets: string[] = [];
  for (const [k, v] of Object.entries(parsed.value)) {
    if (!isSensitiveHeaderName(k)) continue;
    const trimmed = v.trim();
    if (trimmed.length >= 6) secrets.push(trimmed);
    const bearerMatch = trimmed.match(/^bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1].trim().length >= 6) {
      secrets.push(bearerMatch[1].trim());
    }
  }
  return secrets;
}

export function hasSensitiveCustomHeaders(rawJson: string | undefined | null): boolean {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) return false;
  if (isEncryptedSecret(rawJson)) return true;
  const parsed = parseCustomHeadersJson(rawJson);
  if (!parsed.ok || !parsed.value) return false;
  return Object.keys(parsed.value).some((k) => isSensitiveHeaderName(k));
}

export interface RedactedCustomHeaderEntry {
  key: string;
  sensitive: boolean;
  /** Only populated for non-sensitive headers; strictly omitted for sensitive headers. */
  value?: string;
  /** Irreversible mask shown for persisted sensitive headers. */
  maskedValue?: string;
  tailHint?: string;
}

export function redactCustomHeadersForUi(
  rawJson: string | undefined | null,
  vaultLocked = false,
): {
  entries: RedactedCustomHeaderEntry[];
  nonSensitiveJson: string;
  hasSensitive: boolean;
  lockedEncrypted: boolean;
} {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) {
    return { entries: [], nonSensitiveJson: '', hasSensitive: false, lockedEncrypted: false };
  }
  if (isEncryptedSecret(rawJson)) {
    return { entries: [], nonSensitiveJson: '', hasSensitive: true, lockedEncrypted: true };
  }
  const parsed = parseCustomHeadersJson(rawJson);
  if (!parsed.ok || !parsed.value) {
    return { entries: [], nonSensitiveJson: rawJson, hasSensitive: false, lockedEncrypted: false };
  }
  const entries: RedactedCustomHeaderEntry[] = [];
  const nonSensitiveObj: Record<string, string> = {};
  let hasSensitive = false;
  for (const [key, val] of Object.entries(parsed.value)) {
    if (isSensitiveHeaderName(key)) {
      hasSensitive = true;
      const trimmed = val.trim();
      entries.push({
        key,
        sensitive: true,
        maskedValue: vaultLocked ? '••••' : formatWriteOnlySecretMask(trimmed),
        tailHint: vaultLocked ? '' : trimmed.slice(-4),
      });
    } else {
      nonSensitiveObj[key] = val;
      entries.push({
        key,
        sensitive: false,
        value: val,
      });
    }
  }
  return {
    entries,
    nonSensitiveJson:
      Object.keys(nonSensitiveObj).length > 0 ? JSON.stringify(nonSensitiveObj, null, 2) : '',
    hasSensitive,
    lockedEncrypted: false,
  };
}

export function formatWriteOnlySecretMask(secret: string): string {
  const trimmed = typeof secret === 'string' ? secret.trim() : '';
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  const tail = trimmed.slice(-4);
  const prefixMatch = trimmed.match(/^(sk-[a-zA-Z0-9_-]{0,4}|Bearer\s+|AIza|tvly-|BSA|exa-)/i);
  if (prefixMatch && prefixMatch[0].length + 4 < trimmed.length) {
    return `${prefixMatch[0]}••••${tail}`;
  }
  return `••••${tail}`;
}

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
  return Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, Math.max(MIN_CONTEXT_WINDOW_TOKENS, num)));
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
      const rawCtx = obj.contextWindow;
      const contextWindow =
        typeof rawCtx === 'number' &&
        Number.isFinite(rawCtx) &&
        rawCtx >= MIN_CONTEXT_WINDOW_TOKENS
          ? Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, rawCtx))
          : undefined;
      const rawMaxOut = obj.maxOutputTokens;
      const maxOutputTokens =
        typeof rawMaxOut === 'number' && Number.isFinite(rawMaxOut) && rawMaxOut >= 64
          ? Math.round(Math.min(MAX_CONTEXT_WINDOW_TOKENS, rawMaxOut))
          : undefined;
      const modelKind: AiModelKind | undefined =
        obj.modelKind === 'chat' ||
        obj.modelKind === 'embedding' ||
        obj.modelKind === 'rerank' ||
        obj.modelKind === 'image'
          ? obj.modelKind
          : undefined;
      out.push({
        id,
        ...(name && name !== id ? { name } : {}),
        group,
        capabilities,
        ...(contextWindow ? { contextWindow } : {}),
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
        ...(modelKind ? { modelKind } : {}),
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
      typeof obj.autoDistillEnabled === 'boolean' ? obj.autoDistillEnabled : false,
    autoDistillMemoryMode:
      obj.autoDistillMemoryMode === 'auto_safe' ? 'auto_safe' : 'staging',
    embedding: normalizeEmbeddingConfig(obj.embedding, defaults.embedding!),
    ...(() => {
      const normalizedRerank = normalizeRerankConfig(
        obj.rerank,
        defaults.rerank!,
        obj.ragTopN,
      );
      const explicitTopN =
        obj.ragTopN !== undefined
          ? Math.round(clampNumber(obj.ragTopN, 2, 12, normalizedRerank.topN))
          : normalizedRerank.topN;
      const syncedRerank: AiRerankConfig =
        obj.rerank &&
        typeof obj.rerank === 'object' &&
        (obj.rerank as Record<string, unknown>).topN !== undefined
          ? normalizedRerank
          : { ...normalizedRerank, topN: explicitTopN };
      const ragTopologyMode: AiRagTopologyMode =
        obj.ragTopologyMode === 'focus_only' ||
        obj.ragTopologyMode === 'always_neighbors' ||
        obj.ragTopologyMode === 'intent_auto'
          ? obj.ragTopologyMode
          : 'intent_auto';
      const enableKbAgentTools =
        typeof obj.enableKbAgentTools === 'boolean' ? obj.enableKbAgentTools : true;
      return {
        rerank: syncedRerank,
        ragTopN: syncedRerank.topN,
        ragTopologyMode,
        enableKbAgentTools,
      };
    })(),
    imageGen: normalizeImageGenConfig(obj.imageGen, defaults.imageGen!),
    plantuml: normalizePlantUmlConfig(obj.plantuml, defaults.plantuml!),
    webSearch: normalizeWebSearchConfig(obj.webSearch, defaults.webSearch!),
    vaultEncrypted: Boolean(obj.vaultEncrypted),
    ...(typeof obj.vaultSalt === 'string' && obj.vaultSalt.trim()
      ? { vaultSalt: obj.vaultSalt.trim() }
      : {}),
    ...(typeof obj.vaultVerifier === 'string' && obj.vaultVerifier.trim()
      ? { vaultVerifier: obj.vaultVerifier.trim() }
      : {}),
    ...(obj.vaultOnboardingSkipped ? { vaultOnboardingSkipped: true } : {}),
    ...(obj.setupCompleted ? { setupCompleted: true } : {}),
    examTelemetryEnabled:
      typeof obj.examTelemetryEnabled === 'boolean' ? obj.examTelemetryEnabled : true,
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

function normalizeRerankConfig(
  raw: unknown,
  fallback: AiRerankConfig,
  topLevelRagTopN?: unknown,
): AiRerankConfig {
  const defaultTopN = Math.round(clampNumber(topLevelRagTopN, 2, 12, fallback.topN));
  if (!raw || typeof raw !== 'object') {
    return { ...fallback, topN: defaultTopN };
  }
  const obj = raw as Record<string, unknown>;
  const provider: AiRerankProvider =
    obj.provider === 'openai-compatible' ||
    obj.provider === 'cohere' ||
    obj.provider === 'jina' ||
    obj.provider === 'dashscope' ||
    obj.provider === 'voyage'
      ? obj.provider
      : fallback.provider;
  const topN = Math.round(clampNumber(obj.topN ?? topLevelRagTopN, 2, 12, defaultTopN));
  const rawThreshold = clampNumber(obj.threshold, 0, 0.9, fallback.threshold);
  const threshold = Math.round(rawThreshold * 100) / 100;
  return {
    enabled: Boolean(obj.enabled),
    mode: obj.mode === 'custom' ? 'custom' : 'reuse_chat',
    provider,
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : fallback.baseUrl,
    apiKey: typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '',
    model:
      typeof obj.model === 'string' && obj.model.trim()
        ? obj.model.trim()
        : fallback.model,
    topN,
    threshold,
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

function normalizeWebSearchMediaPolicy(
  raw: unknown,
  fallback: AiWebSearchMediaPolicy,
): AiWebSearchMediaPolicy {
  if (raw === 'auto' || raw === 'off' || raw === 'always') return raw;
  return fallback;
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
    includeImages: normalizeWebSearchMediaPolicy(obj.includeImages, fallback.includeImages),
    includeVideos: normalizeWebSearchMediaPolicy(obj.includeVideos, fallback.includeVideos),
    maxWebResults,
    maxMediaResults,
  };
}

/**
 * Collects all configured secrets across all 7 slots (chat profiles, key pools, custom sensitive headers,
 * embedding, rerank, imageGen, and webSearch) so error messages and logs are deterministically scrubbed.
 */
export function collectSecretsForRedaction(
  config?: Partial<AiConfigState> | null,
  extra?: readonly (string | null | undefined)[],
): string[] {
  const set = new Set<string>();
  const add = (val: unknown) => {
    if (typeof val === 'string') {
      const t = val.trim();
      if (t.length >= 6 && !isEncryptedSecret(t)) set.add(t);
    }
  };
  if (config) {
    for (const p of config.profiles ?? []) {
      add(p.apiKey);
      for (const entry of p.apiKeys ?? []) add(entry?.key);
      for (const hs of extractSensitiveHeaderSecrets(p.customHeadersJson)) add(hs);
    }
    add(config.embedding?.apiKey);
    add(config.rerank?.apiKey);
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

export type ProfileReadinessDiagnosis =
  | { ready: true }
  | {
      ready: false;
      reason: 'vault_locked' | 'missing_connection' | 'missing_model';
      targetTab: 'connection' | 'models' | 'transport';
    };

/**
 * Diagnoses why a profile cannot send requests yet and routes directly to the
 * exact workflow step (Step 1 connection/key, Step 2 model, or Step 5 unlock).
 */
export function diagnoseProfileReadiness(
  profile: AiProfile | null | undefined,
  vaultLocked = isAiVaultLocked(),
): ProfileReadinessDiagnosis {
  if (vaultLocked) {
    return { ready: false, reason: 'vault_locked', targetTab: 'transport' };
  }
  if (!profile || !profile.baseUrl.trim()) {
    return { ready: false, reason: 'missing_connection', targetTab: 'connection' };
  }
  if (!allowsEmptyApiKey(profile) && getEnabledApiKeys(profile).length === 0) {
    return { ready: false, reason: 'missing_connection', targetTab: 'connection' };
  }
  if (!profile.model.trim()) {
    return { ready: false, reason: 'missing_model', targetTab: 'models' };
  }
  return { ready: true };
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

export function resolveRerankKeyPortal(
  rerankConfig: Pick<AiRerankConfig, 'provider' | 'baseUrl'>,
): ApiKeyPortalLink {
  const urlLower = (rerankConfig.baseUrl || '').toLowerCase();
  if (rerankConfig.provider === 'cohere' || urlLower.includes('cohere.com')) {
    return {
      url: 'https://dashboard.cohere.com/api-keys',
      labelZh: '获取重排 Key',
      labelEn: 'Get Rerank Key',
    };
  }
  if (rerankConfig.provider === 'jina' || urlLower.includes('jina.ai')) {
    return {
      url: 'https://jina.ai/reranker/',
      labelZh: '获取重排 Key',
      labelEn: 'Get Rerank Key',
    };
  }
  if (rerankConfig.provider === 'voyage' || urlLower.includes('voyageai.com')) {
    return {
      url: 'https://dash.voyageai.com/api-keys',
      labelZh: '获取重排 Key',
      labelEn: 'Get Rerank Key',
    };
  }
  if (rerankConfig.provider === 'dashscope' || urlLower.includes('dashscope.aliyuncs.com')) {
    return {
      url: 'https://bailian.console.aliyun.com/',
      labelZh: '获取重排 Key',
      labelEn: 'Get Rerank Key',
    };
  }
  if (urlLower.includes('siliconflow.cn')) {
    return {
      url: 'https://cloud.siliconflow.cn/account/ak',
      labelZh: '获取重排 Key',
      labelEn: 'Get Rerank Key',
    };
  }
  return {
    url: 'https://cloud.siliconflow.com/account/ak',
    labelZh: '获取重排 Key',
    labelEn: 'Get Rerank Key',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Write-Only Secret Isolation DTO + sk_enc_v2 Single-Derivation Vault (All 7 Slots)
// ─────────────────────────────────────────────────────────────────────────────

export type SecretSlotStatus = 'empty' | 'persisted_locked' | 'vault_locked';

export interface SecretSlotSummary {
  status: SecretSlotStatus;
  maskedPreview: string;
  tailHint: string;
  length: number;
}

export type SecretSlotIntent =
  | { action: 'keep' }
  | { action: 'replace'; value: string }
  | { action: 'clear' };

export interface ProfileKeyPoolPatchEntry {
  id: string;
  label: string;
  enabled: boolean;
  intent: SecretSlotIntent;
}

export interface ProfileSecretPatch {
  primaryKey?: SecretSlotIntent;
  /** When present, reconciles pool entries by id using explicit keep/replace/clear intents. */
  apiKeys?: ProfileKeyPoolPatchEntry[];
  /** Non-sensitive custom headers JSON plus per-header write-only intents for sensitive headers. */
  customHeaders?: {
    nonSensitiveJson: string;
    sensitivePatches: Record<string, SecretSlotIntent>;
  };
}

export interface AiConfigSecretPatches {
  profiles?: Record<string, ProfileSecretPatch>;
  embeddingApiKey?: SecretSlotIntent;
  rerankApiKey?: SecretSlotIntent;
  imageGenApiKey?: SecretSlotIntent;
  webSearchApiKey?: SecretSlotIntent;
}

export interface ProfileSecretUiSummary {
  primaryKey: SecretSlotSummary;
  apiKeys: Array<{
    id: string;
    label: string;
    enabled: boolean;
    secret: SecretSlotSummary;
  }>;
  customHeaders: ReturnType<typeof redactCustomHeadersForUi>;
}

export interface SanitizedAiConfigSnapshot {
  /** Safe config clone with all 7 secret slots stripped from DOM/React state. */
  config: AiConfigState;
  vaultLocked: boolean;
  profiles: Record<string, ProfileSecretUiSummary>;
  embeddingApiKey: SecretSlotSummary;
  rerankApiKey: SecretSlotSummary;
  imageGenApiKey: SecretSlotSummary;
  webSearchApiKey: SecretSlotSummary;
}

const VAULT_VERIFIER_PLAINTEXT = 'scholarkit-vault-verifier:v2';
let vaultPassphraseInMemory: string | null = null;
let unlockedConfigCache: AiConfigState | null = null;
let vaultPersistSeq = 0;

export function describeSecretSlot(
  rawValue: string | undefined | null,
  vaultLocked: boolean,
): SecretSlotSummary {
  const trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!trimmed) {
    return { status: 'empty', maskedPreview: '', tailHint: '', length: 0 };
  }
  if (vaultLocked || isEncryptedSecret(trimmed)) {
    return {
      status: 'vault_locked',
      maskedPreview: '••••••••',
      tailHint: '',
      length: 0,
    };
  }
  return {
    status: 'persisted_locked',
    maskedPreview: formatWriteOnlySecretMask(trimmed),
    tailHint: trimmed.slice(-4),
    length: trimmed.length,
  };
}

export function hasAnyConfiguredSecret(cfg: AiConfigState | null | undefined): boolean {
  if (!cfg) return false;
  for (const p of cfg.profiles) {
    if (p.apiKey.trim()) return true;
    if (p.apiKeys?.some((k) => k.key.trim().length > 0)) return true;
    if (hasSensitiveCustomHeaders(p.customHeadersJson)) return true;
  }
  if (cfg.embedding?.apiKey.trim()) return true;
  if (cfg.rerank?.apiKey.trim()) return true;
  if (cfg.imageGen?.apiKey.trim()) return true;
  if (cfg.webSearch?.apiKey.trim()) return true;
  return false;
}

/**
 * Returns true when saving `next` should gently prompt the user to set a local vault passphrase:
 * - WebCrypto vault is supported in this environment (`https:` / `localhost`; skipped cleanly on `file://` if unavailable)
 * - Not already encrypted & user has not explicitly skipped onboarding
 * - Target storage is durable (`local`) and contains at least one configured secret
 * - Either a new secret was added/replaced, or storage switched from `session` -> `local` with existing secrets.
 */
export function shouldPromptVaultOnboarding(
  prev: AiConfigState | null | undefined,
  next: AiConfigState,
  secretMutated = false,
): boolean {
  if (!isWebCryptoVaultSupported()) return false;
  if (next.vaultEncrypted || next.vaultOnboardingSkipped) return false;
  if (next.storageMode !== 'local') return false;
  if (!hasAnyConfiguredSecret(next)) return false;
  if (secretMutated) return true;
  if (prev && prev.storageMode === 'session' && next.storageMode === 'local') return true;
  if (!prev || !hasAnyConfiguredSecret(prev)) return true;
  return false;
}

function hasAnyEncryptedSecrets(cfg: AiConfigState): boolean {
  if (cfg.vaultEncrypted) return true;
  if (isEncryptedSecret(cfg.vaultVerifier)) return true;
  for (const p of cfg.profiles) {
    if (isEncryptedSecret(p.apiKey)) return true;
    if (p.apiKeys?.some((k) => isEncryptedSecret(k.key))) return true;
    if (isEncryptedSecret(p.customHeadersJson)) return true;
  }
  if (isEncryptedSecret(cfg.embedding?.apiKey)) return true;
  if (isEncryptedSecret(cfg.rerank?.apiKey)) return true;
  if (isEncryptedSecret(cfg.imageGen?.apiKey)) return true;
  if (isEncryptedSecret(cfg.webSearch?.apiKey)) return true;
  return false;
}

export type AiSetupState =
  | 'uninitialized'
  | 'legacy_plaintext'
  | 'local_keyless'
  | 'session_ephemeral'
  | 'encrypted_unlocked'
  | 'encrypted_locked';

export interface AiSetupStatus {
  state: AiSetupState;
  isInitialized: boolean;
  requiresPassphraseForLocalSecret: boolean;
  webCryptoSupported: boolean;
  hasAnySecret: boolean;
  hasEncryptedSecret: boolean;
}

/**
 * 6-state initialization classifier for the 5-step AI setup workflow:
 * - `encrypted_unlocked` / `encrypted_locked`: all 5 steps unlocked
 * - `legacy_plaintext`: pre-upgrade local plaintext user -> NEVER locked out (`isInitialized: true`)
 * - `local_keyless`: local Ollama/LM Studio with zero secrets -> completed Step 1 without password
 * - `session_ephemeral`: tab-only session mode (or file:// without WebCrypto)
 * - `uninitialized`: fresh user or post-reset -> Steps 2–5 softly locked until Step 1 completes
 */
export function getAiSetupState(cfgOverride?: AiConfigState | null): AiSetupStatus {
  const webCryptoSupported = isWebCryptoVaultSupported();
  const raw = cfgOverride !== undefined ? cfgOverride : readRawStoredAiConfig();

  if (!raw) {
    return {
      state: 'uninitialized',
      isInitialized: false,
      requiresPassphraseForLocalSecret: webCryptoSupported,
      webCryptoSupported,
      hasAnySecret: false,
      hasEncryptedSecret: false,
    };
  }

  const hasEncryptedSecret = hasAnyEncryptedSecrets(raw);
  const hasAnySecret = hasEncryptedSecret || hasAnyConfiguredSecret(raw);

  if (hasEncryptedSecret) {
    const unlocked = isAiVaultUnlocked();
    return {
      state: unlocked ? 'encrypted_unlocked' : 'encrypted_locked',
      isInitialized: true,
      requiresPassphraseForLocalSecret: false,
      webCryptoSupported,
      hasAnySecret: true,
      hasEncryptedSecret: true,
    };
  }

  if (!webCryptoSupported) {
    const initialized = Boolean(raw.setupCompleted || hasAnySecret);
    return {
      state: initialized ? 'session_ephemeral' : 'uninitialized',
      isInitialized: initialized,
      requiresPassphraseForLocalSecret: false,
      webCryptoSupported: false,
      hasAnySecret,
      hasEncryptedSecret: false,
    };
  }

  if (raw.storageMode === 'session') {
    const initialized = Boolean(raw.setupCompleted || hasAnySecret);
    return {
      state: initialized ? 'session_ephemeral' : 'uninitialized',
      isInitialized: initialized,
      requiresPassphraseForLocalSecret: false,
      webCryptoSupported: true,
      hasAnySecret,
      hasEncryptedSecret: false,
    };
  }

  if (hasAnySecret) {
    return {
      state: 'legacy_plaintext',
      isInitialized: true,
      requiresPassphraseForLocalSecret: true,
      webCryptoSupported: true,
      hasAnySecret: true,
      hasEncryptedSecret: false,
    };
  }

  if (raw.setupCompleted) {
    return {
      state: 'local_keyless',
      isInitialized: true,
      requiresPassphraseForLocalSecret: true,
      webCryptoSupported: true,
      hasAnySecret: false,
      hasEncryptedSecret: false,
    };
  }

  return {
    state: 'uninitialized',
    isInitialized: false,
    requiresPassphraseForLocalSecret: true,
    webCryptoSupported: true,
    hasAnySecret: false,
    hasEncryptedSecret: false,
  };
}

/**
 * Strictly preserves all 6 encrypted secret slots AND freezes `provider`/`baseUrl`
 * + `profiles` membership while vault is locked to block cross-provider secret exfiltration.
 */
function preserveLockedEncryptedSecrets(
  next: AiConfigState,
  storedLocked: AiConfigState,
): AiConfigState {
  const nextById = new Map<string, AiProfile>(next.profiles.map((p) => [p.id, p]));
  // Freeze profile membership while locked (ignore additions/deletions)
  const mergedProfiles = storedLocked.profiles.map((prev) => {
    const incoming = nextById.get(prev.id);
    if (!incoming) return prev;
    const prevHasEncSlot =
      isEncryptedSecret(prev.apiKey) ||
      Boolean(prev.apiKeys?.some((k) => isEncryptedSecret(k.key))) ||
      isEncryptedSecret(prev.customHeadersJson);
    return {
      ...incoming,
      // Hard anti-exfiltration freeze: never mutate provider/baseUrl on a locked encrypted profile
      provider: prevHasEncSlot ? prev.provider : incoming.provider,
      baseUrl: prevHasEncSlot ? prev.baseUrl : incoming.baseUrl,
      apiKey: prev.apiKey,
      apiKeys: prev.apiKeys,
      customHeadersJson:
        isEncryptedSecret(prev.customHeadersJson) ||
        hasSensitiveCustomHeaders(prev.customHeadersJson)
          ? prev.customHeadersJson
          : incoming.customHeadersJson,
    };
  });

  const hasAnyLockedProfile = storedLocked.profiles.some(
    (p) =>
      isEncryptedSecret(p.apiKey) ||
      Boolean(p.apiKeys?.some((k) => isEncryptedSecret(k.key))) ||
      isEncryptedSecret(p.customHeadersJson),
  );
  const embLocked =
    hasAnyLockedProfile ||
    Boolean(storedLocked.embedding && isEncryptedSecret(storedLocked.embedding.apiKey));
  const rerankLocked =
    Boolean(storedLocked.vaultEncrypted) ||
    hasAnyEncryptedSecrets(storedLocked) ||
    Boolean(storedLocked.rerank && isEncryptedSecret(storedLocked.rerank.apiKey));
  const imgLocked =
    hasAnyLockedProfile ||
    Boolean(storedLocked.imageGen && isEncryptedSecret(storedLocked.imageGen.apiKey));
  const webLocked =
    hasAnyLockedProfile ||
    Boolean(storedLocked.webSearch && isEncryptedSecret(storedLocked.webSearch.apiKey));

  return {
    ...next,
    activeProfileId: mergedProfiles.some((p) => p.id === next.activeProfileId)
      ? next.activeProfileId
      : storedLocked.activeProfileId,
    storageMode: storedLocked.storageMode,
    useCorsProxy: storedLocked.useCorsProxy,
    corsProxyUrl: storedLocked.corsProxyUrl,
    vaultEncrypted: true,
    vaultSalt: storedLocked.vaultSalt,
    vaultVerifier: storedLocked.vaultVerifier,
    ...(storedLocked.setupCompleted ? { setupCompleted: true } : {}),
    profiles: mergedProfiles,
    embedding: next.embedding
      ? {
          ...next.embedding,
          mode: embLocked && storedLocked.embedding ? storedLocked.embedding.mode : next.embedding.mode,
          provider: embLocked && storedLocked.embedding ? storedLocked.embedding.provider : next.embedding.provider,
          baseUrl: embLocked && storedLocked.embedding ? storedLocked.embedding.baseUrl : next.embedding.baseUrl,
          apiKey: storedLocked.embedding?.apiKey || '',
        }
      : storedLocked.embedding,
    rerank: next.rerank
      ? {
          ...next.rerank,
          mode: rerankLocked && storedLocked.rerank ? storedLocked.rerank.mode : next.rerank.mode,
          provider:
            rerankLocked && storedLocked.rerank
              ? storedLocked.rerank.provider
              : next.rerank.provider,
          baseUrl:
            rerankLocked && storedLocked.rerank
              ? storedLocked.rerank.baseUrl
              : next.rerank.baseUrl,
          apiKey: storedLocked.rerank?.apiKey || '',
        }
      : storedLocked.rerank,
    imageGen: next.imageGen
      ? {
          ...next.imageGen,
          mode: imgLocked && storedLocked.imageGen ? storedLocked.imageGen.mode : next.imageGen.mode,
          protocol: imgLocked && storedLocked.imageGen ? storedLocked.imageGen.protocol : next.imageGen.protocol,
          baseUrl: imgLocked && storedLocked.imageGen ? storedLocked.imageGen.baseUrl : next.imageGen.baseUrl,
          apiKey: storedLocked.imageGen?.apiKey || '',
        }
      : storedLocked.imageGen,
    webSearch: next.webSearch
      ? {
          ...next.webSearch,
          provider: webLocked && storedLocked.webSearch ? storedLocked.webSearch.provider : next.webSearch.provider,
          apiKey: storedLocked.webSearch?.apiKey || '',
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
      customHeadersJson: isEncryptedSecret(p.customHeadersJson) ? '' : p.customHeadersJson,
    })),
    embedding: cfg.embedding
      ? { ...cfg.embedding, apiKey: isEncryptedSecret(cfg.embedding.apiKey) ? '' : cfg.embedding.apiKey }
      : undefined,
    rerank: cfg.rerank
      ? { ...cfg.rerank, apiKey: isEncryptedSecret(cfg.rerank.apiKey) ? '' : cfg.rerank.apiKey }
      : undefined,
    imageGen: cfg.imageGen
      ? { ...cfg.imageGen, apiKey: isEncryptedSecret(cfg.imageGen.apiKey) ? '' : cfg.imageGen.apiKey }
      : undefined,
    webSearch: cfg.webSearch
      ? { ...cfg.webSearch, apiKey: isEncryptedSecret(cfg.webSearch.apiKey) ? '' : cfg.webSearch.apiKey }
      : undefined,
  };
}

/**
 * Single-derivation `sk_enc_v2` encryption: runs PBKDF2-SHA256 ONCE per save,
 * encrypting all 6 secret slots (including `customHeadersJson`) with independent 12B IVs.
 */
async function encryptConfigSecrets(
  cfg: AiConfigState,
  passphrase: string,
): Promise<AiConfigState> {
  const { saltB64, key } = await createVaultKeySession(passphrase, undefined, ['encrypt']);
  const profiles: AiProfile[] = [];
  for (const p of cfg.profiles) {
    const encApiKey = p.apiKey ? await encryptWithVaultKey(p.apiKey, key) : '';
    const encPool: AiApiKeyEntry[] = [];
    for (const entry of p.apiKeys ?? []) {
      encPool.push({
        ...entry,
        key: entry.key ? await encryptWithVaultKey(entry.key, key) : '',
      });
    }
    const encHeaders = p.customHeadersJson.trim()
      ? await encryptWithVaultKey(p.customHeadersJson, key)
      : '';
    profiles.push({
      ...p,
      apiKey: encApiKey,
      apiKeys: encPool,
      customHeadersJson: encHeaders,
    });
  }
  const vaultVerifier = await encryptWithVaultKey(VAULT_VERIFIER_PLAINTEXT, key);
  return {
    ...cfg,
    vaultEncrypted: true,
    vaultSalt: saltB64,
    vaultVerifier,
    profiles,
    embedding: cfg.embedding
      ? {
          ...cfg.embedding,
          apiKey: cfg.embedding.apiKey
            ? await encryptWithVaultKey(cfg.embedding.apiKey, key)
            : '',
        }
      : undefined,
    rerank: cfg.rerank
      ? {
          ...cfg.rerank,
          apiKey: cfg.rerank.apiKey
            ? await encryptWithVaultKey(cfg.rerank.apiKey, key)
            : '',
        }
      : undefined,
    imageGen: cfg.imageGen
      ? {
          ...cfg.imageGen,
          apiKey: cfg.imageGen.apiKey
            ? await encryptWithVaultKey(cfg.imageGen.apiKey, key)
            : '',
        }
      : undefined,
    webSearch: cfg.webSearch
      ? {
          ...cfg.webSearch,
          apiKey: cfg.webSearch.apiKey
            ? await encryptWithVaultKey(cfg.webSearch.apiKey, key)
            : '',
        }
      : undefined,
  };
}

/**
 * Single-derivation `sk_enc_v2` decryption: runs PBKDF2-SHA256 ONCE per unlock
 * with zero redundant re-encryption on unlock.
 */
async function decryptConfigSecrets(
  cfg: AiConfigState,
  passphrase: string,
): Promise<AiConfigState> {
  if (!cfg.vaultSalt) {
    throw new Error('Missing sk_enc_v2 vault salt.');
  }
  const { key } = await createVaultKeySession(passphrase, cfg.vaultSalt, ['decrypt']);
  if (cfg.vaultVerifier) {
    const verified = await decryptWithVaultKey(cfg.vaultVerifier, key);
    if (verified !== VAULT_VERIFIER_PLAINTEXT) {
      throw new Error('Incorrect passphrase or corrupted vault verifier.');
    }
  }
  const profiles: AiProfile[] = [];
  for (const p of cfg.profiles) {
    const decApiKey = p.apiKey ? await decryptWithVaultKey(p.apiKey, key) : '';
    const decPool: AiApiKeyEntry[] = [];
    for (const entry of p.apiKeys ?? []) {
      decPool.push({
        ...entry,
        key: entry.key ? await decryptWithVaultKey(entry.key, key) : '',
      });
    }
    const decHeaders = p.customHeadersJson
      ? await decryptWithVaultKey(p.customHeadersJson, key)
      : '';
    profiles.push({
      ...p,
      apiKey: decApiKey,
      apiKeys: decPool,
      customHeadersJson: decHeaders,
    });
  }
  return {
    ...cfg,
    vaultEncrypted: true,
    vaultSalt: cfg.vaultSalt,
    vaultVerifier: cfg.vaultVerifier,
    profiles,
    embedding: cfg.embedding
      ? {
          ...cfg.embedding,
          apiKey: cfg.embedding.apiKey
            ? await decryptWithVaultKey(cfg.embedding.apiKey, key)
            : '',
        }
      : undefined,
    rerank: cfg.rerank
      ? {
          ...cfg.rerank,
          apiKey: cfg.rerank.apiKey
            ? await decryptWithVaultKey(cfg.rerank.apiKey, key)
            : '',
        }
      : undefined,
    imageGen: cfg.imageGen
      ? {
          ...cfg.imageGen,
          apiKey: cfg.imageGen.apiKey
            ? await decryptWithVaultKey(cfg.imageGen.apiKey, key)
            : '',
        }
      : undefined,
    webSearch: cfg.webSearch
      ? {
          ...cfg.webSearch,
          apiKey: cfg.webSearch.apiKey
            ? await decryptWithVaultKey(cfg.webSearch.apiKey, key)
            : '',
        }
      : undefined,
  };
}

/**
 * Returns a UI-safe sanitized snapshot where real persisted plaintext secrets NEVER enter
 * React state or DOM inputs. UI only receives irreversible masks & slot statuses.
 */
export function getSanitizedAiConfigForUi(): SanitizedAiConfigSnapshot {
  const locked = isAiVaultLocked();
  const rawStored = readRawStoredAiConfig();
  const source = locked ? (rawStored ?? createDefaultAiConfig()) : loadAiConfig();

  const profilesSummary: Record<string, ProfileSecretUiSummary> = {};
  const sanitizedProfiles: AiProfile[] = source.profiles.map((p) => {
    const headersUi = redactCustomHeadersForUi(p.customHeadersJson, locked);
    profilesSummary[p.id] = {
      primaryKey: describeSecretSlot(p.apiKey, locked),
      apiKeys: (p.apiKeys ?? []).map((entry) => ({
        id: entry.id,
        label: entry.label,
        enabled: entry.enabled,
        secret: describeSecretSlot(entry.key, locked),
      })),
      customHeaders: headersUi,
    };
    return {
      ...p,
      apiKey: '',
      apiKeys: (p.apiKeys ?? []).map((entry) => ({ ...entry, key: '' })),
      customHeadersJson: headersUi.nonSensitiveJson,
    };
  });

  return {
    config: {
      ...source,
      profiles: sanitizedProfiles,
      embedding: source.embedding ? { ...source.embedding, apiKey: '' } : undefined,
      rerank: source.rerank ? { ...source.rerank, apiKey: '' } : undefined,
      imageGen: source.imageGen ? { ...source.imageGen, apiKey: '' } : undefined,
      webSearch: source.webSearch ? { ...source.webSearch, apiKey: '' } : undefined,
    },
    vaultLocked: locked,
    profiles: profilesSummary,
    embeddingApiKey: describeSecretSlot(source.embedding?.apiKey, locked),
    rerankApiKey: describeSecretSlot(source.rerank?.apiKey, locked),
    imageGenApiKey: describeSecretSlot(source.imageGen?.apiKey, locked),
    webSearchApiKey: describeSecretSlot(source.webSearch?.apiKey, locked),
  };
}

function applySecretIntent(prevValue: string, intent?: SecretSlotIntent): string {
  if (!intent || intent.action === 'keep') return prevValue;
  if (intent.action === 'clear') return '';
  return intent.value.trim();
}

function hasSecretMutationInPatches(patches?: AiConfigSecretPatches): boolean {
  if (!patches) return false;
  if (patches.embeddingApiKey && patches.embeddingApiKey.action !== 'keep') return true;
  if (patches.rerankApiKey && patches.rerankApiKey.action !== 'keep') return true;
  if (patches.imageGenApiKey && patches.imageGenApiKey.action !== 'keep') return true;
  if (patches.webSearchApiKey && patches.webSearchApiKey.action !== 'keep') return true;
  for (const pp of Object.values(patches.profiles ?? {})) {
    if (pp.primaryKey && pp.primaryKey.action !== 'keep') return true;
    if (pp.apiKeys && pp.apiKeys.some((e) => e.intent.action !== 'keep')) return true;
    if (
      pp.customHeaders &&
      Object.values(pp.customHeaders.sensitivePatches).some((i) => i.action !== 'keep')
    ) {
      return true;
    }
  }
  return false;
}

function mergeCustomHeadersWithPatches(
  prevRawJson: string,
  nonSensitiveJson: string,
  sensitivePatches: Record<string, SecretSlotIntent>,
): string {
  const prevParsed = parseCustomHeadersJson(prevRawJson);
  const prevObj = prevParsed.ok && prevParsed.value ? prevParsed.value : {};
  const nextObj: Record<string, string> = {};

  const nonSensParsed = parseCustomHeadersJson(nonSensitiveJson);
  if (nonSensParsed.ok && nonSensParsed.value) {
    for (const [k, v] of Object.entries(nonSensParsed.value)) {
      // Non-sensitive JSON box accepts ordinary headers; if user typed a sensitive header here
      // before saving, preserve it unless explicitly overridden by sensitivePatches.
      nextObj[k] = v;
    }
  }

  // Re-attach kept/replaced sensitive headers from prior real state
  for (const [k, v] of Object.entries(prevObj)) {
    if (!isSensitiveHeaderName(k)) continue;
    const intent = sensitivePatches[k];
    const resolved = applySecretIntent(v, intent);
    if (resolved) nextObj[k] = resolved;
  }

  // Apply brand-new sensitive header patches not present in prevObj
  for (const [k, intent] of Object.entries(sensitivePatches)) {
    if (!k.trim() || !isSensitiveHeaderName(k)) continue;
    if (intent.action === 'replace' && intent.value.trim()) {
      nextObj[k.trim()] = intent.value.trim();
    } else if (intent.action === 'clear') {
      delete nextObj[k];
    }
  }

  return Object.keys(nextObj).length > 0 ? JSON.stringify(nextObj, null, 2) : '';
}

let vaultMutationQueue: Promise<unknown> = Promise.resolve();

function enqueueVaultMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = vaultMutationQueue.then(task, task);
  vaultMutationQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

let vaultUnlockFailureCount = 0;
let vaultUnlockCooldownUntil = 0;
const VAULT_BACKOFF_SCHEDULE_SEC = [1, 2, 4, 8, 15] as const;

export function getVaultUnlockBackoffStatus(nowMs = Date.now()): {
  failureCount: number;
  cooldownRemainingMs: number;
} {
  return {
    failureCount: vaultUnlockFailureCount,
    cooldownRemainingMs: Math.max(0, vaultUnlockCooldownUntil - nowMs),
  };
}

export function resetVaultUnlockBackoff(): void {
  vaultUnlockFailureCount = 0;
  vaultUnlockCooldownUntil = 0;
}

function mergeSanitizedDraftWithSecretPatches(
  sanitizedDraft: AiConfigState,
  patches: AiConfigSecretPatches,
  currentReal: AiConfigState,
): AiConfigState {
  const realProfileById = new Map<string, AiProfile>(currentReal.profiles.map((p) => [p.id, p]));

  const mergedProfiles: AiProfile[] = sanitizedDraft.profiles.map((draftP) => {
    const realP = realProfileById.get(draftP.id);
    const pPatch = patches.profiles?.[draftP.id];

    let nextApiKeys: AiApiKeyEntry[] = realP ? [...realP.apiKeys] : [];
    let nextPrimaryKey = realP?.apiKey ?? '';

    if (pPatch?.apiKeys) {
      const realByKeyId = new Map<string, AiApiKeyEntry>(
        (realP?.apiKeys ?? []).map((e) => [e.id, e]),
      );
      const rebuilt: AiApiKeyEntry[] = [];
      for (const entryPatch of pPatch.apiKeys) {
        const prevKey = realByKeyId.get(entryPatch.id)?.key ?? '';
        const resolvedKey = applySecretIntent(prevKey, entryPatch.intent);
        if (!resolvedKey) continue;
        rebuilt.push({
          id: entryPatch.id,
          label: entryPatch.label,
          enabled: entryPatch.enabled,
          key: resolvedKey,
        });
      }
      nextApiKeys = rebuilt;
      nextPrimaryKey = rebuilt.find((e) => e.enabled)?.key ?? '';
    }

    if (pPatch?.primaryKey && pPatch.primaryKey.action !== 'keep') {
      const resolvedPrimary = applySecretIntent(nextPrimaryKey, pPatch.primaryKey);
      nextPrimaryKey = resolvedPrimary;
      if (resolvedPrimary) {
        if (nextApiKeys.length > 0) {
          const firstEnabledIdx = nextApiKeys.findIndex((e) => e.enabled);
          if (firstEnabledIdx >= 0) {
            nextApiKeys[firstEnabledIdx] = {
              ...nextApiKeys[firstEnabledIdx],
              key: resolvedPrimary,
            };
          } else {
            nextApiKeys.unshift({
              id: `key-${Date.now().toString(36)}`,
              label: '默认 Key',
              enabled: true,
              key: resolvedPrimary,
            });
          }
        } else {
          nextApiKeys = [
            {
              id: 'key-primary',
              label: '默认 Key',
              enabled: true,
              key: resolvedPrimary,
            },
          ];
        }
      } else if (nextApiKeys.length <= 1) {
        nextApiKeys = [];
      } else {
        const firstEnabledIdx = nextApiKeys.findIndex((e) => e.enabled);
        if (firstEnabledIdx >= 0) {
          nextApiKeys.splice(firstEnabledIdx, 1);
          nextPrimaryKey = nextApiKeys.find((e) => e.enabled)?.key ?? '';
        }
      }
    }

    const nextCustomHeaders = pPatch?.customHeaders
      ? mergeCustomHeadersWithPatches(
          realP?.customHeadersJson ?? '',
          pPatch.customHeaders.nonSensitiveJson,
          pPatch.customHeaders.sensitivePatches,
        )
      : draftP.customHeadersJson.trim()
        ? mergeCustomHeadersWithPatches(
            realP?.customHeadersJson ?? '',
            draftP.customHeadersJson,
            {},
          )
        : realP && hasSensitiveCustomHeaders(realP.customHeadersJson)
          ? mergeCustomHeadersWithPatches(realP.customHeadersJson, '', {})
          : '';

    return {
      ...draftP,
      apiKey: nextPrimaryKey,
      apiKeys: nextApiKeys,
      customHeadersJson: nextCustomHeaders,
    };
  });

  return {
    ...sanitizedDraft,
    profiles: mergedProfiles,
    embedding: sanitizedDraft.embedding
      ? {
          ...sanitizedDraft.embedding,
          apiKey: applySecretIntent(currentReal.embedding?.apiKey ?? '', patches.embeddingApiKey),
        }
      : currentReal.embedding,
    rerank: sanitizedDraft.rerank
      ? {
          ...sanitizedDraft.rerank,
          apiKey: applySecretIntent(currentReal.rerank?.apiKey ?? '', patches.rerankApiKey),
        }
      : currentReal.rerank,
    imageGen: sanitizedDraft.imageGen
      ? {
          ...sanitizedDraft.imageGen,
          apiKey: applySecretIntent(currentReal.imageGen?.apiKey ?? '', patches.imageGenApiKey),
        }
      : currentReal.imageGen,
    webSearch: sanitizedDraft.webSearch
      ? {
          ...sanitizedDraft.webSearch,
          apiKey: applySecretIntent(currentReal.webSearch?.apiKey ?? '', patches.webSearchApiKey),
        }
      : currentReal.webSearch,
  };
}

/**
 * Atomic Zero-Plaintext-TOCTOU Save & Encrypt:
 * Merges config + secret patches strictly in memory, encrypts with `sk_enc_v2`,
 * and executes ONE single `localStorage.setItem` write (zero millisecond plaintext window).
 * Serialized via FIFO `vaultMutationQueue`.
 */
export async function saveAndEncryptAiConfigWithSecretPatches(
  sanitizedDraft: AiConfigState,
  patches: AiConfigSecretPatches = {},
  options?: {
    passphrase?: string;
    markSetupCompleted?: boolean;
    enforceEncryptionForLocalSecrets?: boolean;
  },
): Promise<
  | { ok: true; config: AiConfigState; secretMutated: boolean }
  | {
      ok: false;
      error:
        | 'vault_locked'
        | 'passphrase_required'
        | 'invalid_passphrase'
        | 'webcrypto_unavailable';
      message: string;
    }
> {
  return enqueueVaultMutation(async () => {
    const locked = isAiVaultLocked();
    const secretMutated = hasSecretMutationInPatches(patches);
    if (locked && secretMutated) {
      return {
        ok: false,
        error: 'vault_locked',
        message: '保护密码已锁定，请先解锁后再修改或删除 API 密钥。',
      };
    }

    if (locked) {
      const saved = await saveAiConfigAsync(sanitizedDraft);
      return { ok: true, config: saved, secretMutated: false };
    }

    const currentReal = loadAiConfig();
    const mergedRaw = mergeSanitizedDraftWithSecretPatches(sanitizedDraft, patches, currentReal);
    const merged: AiConfigState = normalizeAiConfig(
      {
        ...mergedRaw,
        ...(options?.markSetupCompleted ? { setupCompleted: true } : {}),
      },
      mergedRaw.storageMode,
    );

    const hasSecrets = hasAnyConfiguredSecret(merged);
    const webCryptoSupported = isWebCryptoVaultSupported();
    const enforceEnc = options?.enforceEncryptionForLocalSecrets !== false;

    // Session-only ephemeral storage: zero localStorage writes
    if (merged.storageMode === 'session') {
      vaultPersistSeq++;
      vaultPassphraseInMemory = null;
      unlockedConfigCache = null;
      const sessionCfg: AiConfigState = {
        ...merged,
        vaultEncrypted: false,
      };
      delete sessionCfg.vaultSalt;
      delete sessionCfg.vaultVerifier;
      writeRawStoredAiConfig(sessionCfg);
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
        } catch {
          // ignore
        }
      }
      return { ok: true, config: sessionCfg, secretMutated };
    }

    // Local storage WITHOUT secrets (e.g. local Ollama/LM Studio keyless)
    if (!hasSecrets && !options?.passphrase && !vaultPassphraseInMemory) {
      vaultPersistSeq++;
      const cleanLocal: AiConfigState = { ...merged, vaultEncrypted: false };
      delete cleanLocal.vaultSalt;
      delete cleanLocal.vaultVerifier;
      writeRawStoredAiConfig(cleanLocal);
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
        } catch {
          // ignore
        }
      }
      return { ok: true, config: cleanLocal, secretMutated };
    }

    // Local storage WITH secrets (or explicit passphrase provided)
    if (!webCryptoSupported) {
      if (enforceEnc && hasSecrets) {
        return {
          ok: false,
          error: 'webcrypto_unavailable',
          message: '当前离线打开方式不支持浏览器本地加密，请切换为「仅本次有效（关闭页面自动清除）」。',
        };
      }
      const saved = await saveAiConfigAsync(merged);
      return { ok: true, config: saved, secretMutated };
    }

    const activePassphrase = options?.passphrase ?? vaultPassphraseInMemory ?? '';
    if (!activePassphrase) {
      if (enforceEnc && hasSecrets) {
        return {
          ok: false,
          error: 'passphrase_required',
          message: '本地保存 API 密钥前，请先设置至少 4 位本地保护密码。',
        };
      }
      const saved = await saveAiConfigAsync(merged);
      return { ok: true, config: saved, secretMutated };
    }

    const checkedPass = validateVaultPassphrase(activePassphrase);
    if (!checkedPass.ok) {
      return {
        ok: false,
        error: 'invalid_passphrase',
        message: checkedPass.error,
      };
    }

    // Single atomic encrypted write — zero plaintext localStorage window!
    const seq = ++vaultPersistSeq;
    const encrypted = await encryptConfigSecrets(merged, checkedPass.value);
    if (seq !== vaultPersistSeq) {
      return { ok: true, config: unlockedConfigCache ?? loadAiConfig(), secretMutated };
    }
    vaultPassphraseInMemory = checkedPass.value;
    unlockedConfigCache = {
      ...merged,
      vaultEncrypted: true,
      vaultSalt: encrypted.vaultSalt,
      vaultVerifier: encrypted.vaultVerifier,
      vaultOnboardingSkipped: false,
    };
    writeRawStoredAiConfig(encrypted);
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
    }
    return { ok: true, config: unlockedConfigCache, secretMutated };
  });
}

/**
 * Atomically rotates the local vault passphrase:
 * 1. Verifies `currentPassphrase` directly against the encrypted payload on disk (never writes plaintext).
 * 2. Re-encrypts all profiles & 6 secret slots with a fresh 16-byte random salt.
 * 3. Self-verifies decryption in memory before committing ONE atomic storage overwrite.
 */
export async function changeAiVaultPassphrase(
  currentPassphrase: string,
  nextPassphrase: string,
): Promise<
  | { ok: true; config: AiConfigState }
  | {
      ok: false;
      error: 'not_encrypted' | 'wrong_passphrase' | 'invalid_passphrase' | 'webcrypto_unavailable';
      message: string;
    }
> {
  return enqueueVaultMutation(async () => {
    if (!isWebCryptoVaultSupported()) {
      return {
        ok: false,
        error: 'webcrypto_unavailable',
        message: '当前浏览器环境不支持本地加密保护。',
      };
    }
    const checkedNext = validateVaultPassphrase(nextPassphrase);
    if (!checkedNext.ok) {
      return {
        ok: false,
        error: 'invalid_passphrase',
        message: checkedNext.error,
      };
    }
    const raw = readRawStoredAiConfig();
    if (!raw || !hasAnyEncryptedSecrets(raw)) {
      return {
        ok: false,
        error: 'not_encrypted',
        message: '当前尚未开启本地保护密码。',
      };
    }
    const seq = ++vaultPersistSeq;
    let decrypted: AiConfigState;
    try {
      decrypted = await decryptConfigSecrets(raw, currentPassphrase);
    } catch {
      return {
        ok: false,
        error: 'wrong_passphrase',
        message: '当前保护密码不正确，未作任何修改。',
      };
    }

    const reencrypted = await encryptConfigSecrets(decrypted, checkedNext.value);
    // In-memory self-verification before committing to disk
    await decryptConfigSecrets(reencrypted, checkedNext.value);

    // Guard against concurrent resetVaultAndSecrets() or lockAiVaultInMemory() during PBKDF2 awaits
    if (seq !== vaultPersistSeq) {
      return {
        ok: false,
        error: 'not_encrypted',
        message: '操作已被重置或上锁中断，请重试。',
      };
    }
    vaultPassphraseInMemory = checkedNext.value;
    unlockedConfigCache = {
      ...decrypted,
      vaultEncrypted: true,
      vaultSalt: reencrypted.vaultSalt,
      vaultVerifier: reencrypted.vaultVerifier,
      vaultOnboardingSkipped: false,
    };
    writeRawStoredAiConfig(reencrypted);
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
    }
    return { ok: true, config: unlockedConfigCache };
  });
}

/**
 * Merges a sanitized UI draft + explicit `keep / replace / clear` secret patches with the
 * in-memory real secret closure and persists asynchronously (awaiting `sk_enc_v2` encryption).
 * Hard-blocks any secret mutation while the vault is locked.
 */
export async function saveAiConfigWithSecretPatches(
  sanitizedDraft: AiConfigState,
  patches: AiConfigSecretPatches = {},
): Promise<
  | { ok: true; config: AiConfigState; secretMutated: boolean }
  | { ok: false; error: 'vault_locked'; message: string }
> {
  return enqueueVaultMutation(async () => {
    const locked = isAiVaultLocked();
    const secretMutated = hasSecretMutationInPatches(patches);
    if (locked && secretMutated) {
      return {
        ok: false,
        error: 'vault_locked',
        message: '访问密码已锁定，请先输入访问密码解锁后再修改或删除 API 密钥。',
      };
    }

    if (locked) {
      const saved = await saveAiConfigAsync(sanitizedDraft);
      return { ok: true, config: saved, secretMutated: false };
    }

    const currentReal = loadAiConfig();
    const merged = mergeSanitizedDraftWithSecretPatches(sanitizedDraft, patches, currentReal);
    const saved = await saveAiConfigAsync(merged);
    return { ok: true, config: saved, secretMutated };
  });
}

/**
 * Duplicates a profile inside the secret closure without ever exposing plaintext to UI.
 * Hard-blocked while vault is locked; duplicated profile immediately presents as `persisted_locked`.
 */
export async function duplicateProfileSafely(
  sourceProfileId: string,
  newName?: string,
): Promise<
  | { ok: true; config: AiConfigState; profileId: string }
  | { ok: false; error: string }
> {
  if (isAiVaultLocked()) {
    return { ok: false, error: '访问密码已锁定，请先解锁后再复制配置。' };
  }
  const current = loadAiConfig();
  const source = current.profiles.find((p) => p.id === sourceProfileId);
  if (!source) {
    return { ok: false, error: '未找到要复制的配置。' };
  }
  const newId = `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const copy: AiProfile = {
    ...source,
    id: newId,
    name: newName?.trim() || `${source.name} (副本)`,
    apiKeys: (source.apiKeys ?? []).map((entry, idx) => ({
      ...entry,
      id: `key-${Date.now().toString(36)}-${idx}`,
    })),
    models: (source.models ?? []).map((m) => ({ ...m })),
  };
  const next: AiConfigState = {
    ...current,
    activeProfileId: newId,
    profiles: [...current.profiles, copy],
  };
  const saved = await saveAiConfigAsync(next);
  return { ok: true, config: saved, profileId: newId };
}

/**
 * Full-scrub recovery path when resetting vault password & keys:
 * - Resets rotation cursors & unlock backoff
 * - Clears all 6 secret slots, removes salt/verifier, sets `setupCompleted: false`
 * - Preserves profile skeletons, models, and 100% of course notes/flashcards/exams
 * - Dispatches `AI_VAULT_RESET_EVENT` (aborts in-flight AI/vector jobs & clears query LRU)
 */
export function resetVaultAndSecrets(): AiConfigState {
  vaultPersistSeq++;
  vaultPassphraseInMemory = null;
  unlockedConfigCache = null;
  resetVaultUnlockBackoff();
  resetApiKeyRotationCursors();

  const raw = readRawStoredAiConfig() ?? createDefaultAiConfig();
  const cleaned: AiConfigState = {
    ...raw,
    vaultEncrypted: false,
    vaultOnboardingSkipped: false,
    setupCompleted: false,
    profiles: raw.profiles.map((p) => ({
      ...p,
      apiKey: '',
      apiKeys: [],
      customHeadersJson: isEncryptedSecret(p.customHeadersJson)
        ? ''
        : redactCustomHeadersForUi(p.customHeadersJson, false).nonSensitiveJson,
    })),
    embedding: raw.embedding ? { ...raw.embedding, apiKey: '' } : undefined,
    rerank: raw.rerank ? { ...raw.rerank, apiKey: '' } : undefined,
    imageGen: raw.imageGen ? { ...raw.imageGen, apiKey: '' } : undefined,
    webSearch: raw.webSearch ? { ...raw.webSearch, apiKey: '' } : undefined,
  };
  delete cleaned.vaultSalt;
  delete cleaned.vaultVerifier;
  writeRawStoredAiConfig(cleaned);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(AI_VAULT_RESET_EVENT, { detail: { reason: 'reset' } }));
    } catch {
      // ignore
    }
    try {
      window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }
  return cleaned;
}

/**
 * Backward-compatible alias for forgotten-passphrase secret recovery.
 */
export function clearAllVaultSecretsOnly(): AiConfigState {
  return resetVaultAndSecrets();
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
      window.dispatchEvent(new CustomEvent(AI_VAULT_RESET_EVENT, { detail: { reason: 'lock' } }));
    } catch {
      // ignore
    }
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
  return enqueueVaultMutation(async () => {
    const seq = ++vaultPersistSeq;
    const source = configOverride ?? loadAiConfig();
    const base = normalizeAiConfig({ ...source, setupCompleted: true }, source.storageMode);
    const encrypted = await encryptConfigSecrets(base, passphrase);
    if (seq !== vaultPersistSeq) {
      return unlockedConfigCache ?? loadAiConfig();
    }
    vaultPassphraseInMemory = passphrase;
    unlockedConfigCache = {
      ...base,
      vaultEncrypted: true,
      vaultSalt: encrypted.vaultSalt,
      vaultVerifier: encrypted.vaultVerifier,
      vaultOnboardingSkipped: false,
      setupCompleted: true,
    };
    writeRawStoredAiConfig(encrypted);
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent(AI_CONFIG_CHANGE_EVENT));
      } catch {
        // ignore
      }
    }
    return unlockedConfigCache;
  });
}

export async function unlockAiVault(
  passphrase: string,
  options?: { nowMs?: number },
): Promise<
  | { ok: true; config: AiConfigState }
  | { ok: false; error: string; failureCount?: number; retryAfterMs?: number }
> {
  const now = options?.nowMs ?? Date.now();
  if (vaultUnlockCooldownUntil > now) {
    const retryAfterMs = vaultUnlockCooldownUntil - now;
    const waitSec = Math.ceil(retryAfterMs / 1000);
    return {
      ok: false,
      error: `密码连续输错次数过多，请 ${waitSec} 秒后再试。`,
      failureCount: vaultUnlockFailureCount,
      retryAfterMs,
    };
  }

  const raw = readRawStoredAiConfig();
  if (!raw || !hasAnyEncryptedSecrets(raw)) {
    resetVaultUnlockBackoff();
    const fallback = raw ?? createDefaultAiConfig();
    return { ok: true, config: fallback };
  }
  try {
    const decrypted = await decryptConfigSecrets(raw, passphrase);
    resetVaultUnlockBackoff();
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
    vaultUnlockFailureCount++;
    let retryAfterMs = 0;
    if (vaultUnlockFailureCount >= 3) {
      const idx = Math.min(
        VAULT_BACKOFF_SCHEDULE_SEC.length - 1,
        vaultUnlockFailureCount - 3,
      );
      retryAfterMs = VAULT_BACKOFF_SCHEDULE_SEC[idx] * 1000;
      vaultUnlockCooldownUntil = now + retryAfterMs;
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unlock failed',
      failureCount: vaultUnlockFailureCount,
      ...(retryAfterMs > 0 ? { retryAfterMs } : {}),
    };
  }
}

export async function disableAiVaultEncryption(): Promise<AiConfigState> {
  vaultPersistSeq++;
  const current = unlockedConfigCache ?? loadAiConfig();
  const plain: AiConfigState = { ...current, vaultEncrypted: false };
  delete plain.vaultSalt;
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
      unlockedConfigCache = {
        ...normalized,
        vaultEncrypted: true,
        vaultSalt: encrypted.vaultSalt,
        vaultVerifier: encrypted.vaultVerifier,
      };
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
 * Prefer `await saveAiConfigAsync(...)` whenever vault encryption may be active.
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
          unlockedConfigCache = {
            ...unlockedConfigCache,
            vaultSalt: encrypted.vaultSalt,
            vaultVerifier: encrypted.vaultVerifier,
          };
        }
        writeRawStoredAiConfig(encrypted);
      })
      .catch(() => undefined);
  } else {
    const existingRaw = readRawStoredAiConfig();
    if (existingRaw && hasAnyEncryptedSecrets(existingRaw) && !vaultPassphraseInMemory) {
      // Vault is locked: preserve all 6 encrypted secret slots on disk while saving non-secret fields safely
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
    delete plain.vaultSalt;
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
  resetVaultUnlockBackoff();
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
