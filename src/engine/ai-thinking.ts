import type { AiModelEntry, AiProfile, AiReasoningEffort, AiThinkingMode } from './ai-config';

export type ThinkingCapabilityTier =
  | 'configurable_budget'
  | 'configurable_effort'
  | 'always_on_fixed'
  | 'unsupported';

export type ThinkingDialLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'max';

export const THINKING_DIAL_LEVELS: readonly ThinkingDialLevel[] = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'max',
] as const;

export const THINKING_DIAL_LABELS: Record<
  ThinkingDialLevel,
  { zh: string; shortZh: string; en: string; shortEn: string }
> = {
  off: { zh: '关闭', shortZh: '关', en: 'Off', shortEn: 'Off' },
  minimal: { zh: '极低', shortZh: '极低', en: 'Minimal', shortEn: 'Min' },
  low: { zh: '低', shortZh: '低', en: 'Low', shortEn: 'Low' },
  medium: { zh: '中', shortZh: '中', en: 'Medium', shortEn: 'Med' },
  high: { zh: '高', shortZh: '高', en: 'High', shortEn: 'High' },
  max: { zh: '最高', shortZh: '最高', en: 'Max', shortEn: 'Max' },
};

export const BUDGET_BY_DIAL_LEVEL: Record<Exclude<ThinkingDialLevel, 'off'>, number> = {
  minimal: 1024,
  low: 4096,
  medium: 8192,
  high: 16384,
  max: 32768,
};

export interface ThinkingCapabilityInfo {
  tier: ThinkingCapabilityTier;
  disabled: boolean;
  supportsOff: boolean;
  allowedLevels: readonly ThinkingDialLevel[];
  reasonZh: string;
  reasonEn: string;
}

const STORAGE_KEY = 'scholarkit:ai-thinking-dial:v1';

// Fixed deep-reasoning models that always think and reject toggling/budget overrides
const ALWAYS_ON_FIXED_PATTERN =
  /(?:^|[/:-])deepseek-r1(?:$|[-._:/])|deepseek-r1-distill|qwq-32b-preview/i;

// Hybrid / configurable token-budget reasoning models
const CONFIGURABLE_BUDGET_PATTERN =
  /deepseek-v3\.2|deepseek-v4\.1|1214|qwen3|qwq|claude-3[.-]7|claude-4|claude-(?:sonnet|opus|haiku)-4|gemini-2\.5|gemini-3|thinking/i;

// Configurable reasoning_effort models (OpenAI o-series, GPT-5, Grok-3-mini, Responses reasoning)
const CONFIGURABLE_EFFORT_PATTERN =
  /(?:^|[/:-])o[134](?:$|[-._:])|gpt-5|grok-3-mini|deepseek-reasoner/i;

const PURE_O_SERIES_PATTERN = /(?:^|[/:-])o[134](?:$|[-._:])/i;

const EXPLICIT_NON_REASONING_PATTERN =
  /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-3\.5|claude-3-5|claude-3\.5|claude-3-haiku|claude-3-opus|claude-3-sonnet|llama-3|mistral|mixtral|gemini-1\.5|gemini-2\.0-flash(?!-thinking)/i;

/**
 * Classifies whether the active profile + model supports interactive thinking
 * budget/effort control, is fixed always-on, or is unsupported.
 * Honors an explicit manual `reasoning` capability tag on `modelEntry` for custom gateways.
 */
export function resolveThinkingCapability(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'model'>,
  modelEntry?: Pick<AiModelEntry, 'id' | 'capabilities'> | null,
): ThinkingCapabilityInfo {
  const modelId = (modelEntry?.id || profile.model || '').trim();
  const hasManualReasoningTag = Boolean(modelEntry?.capabilities?.includes('reasoning'));

  if (!modelId) {
    return {
      tier: 'unsupported',
      disabled: true,
      supportsOff: false,
      allowedLevels: [],
      reasonZh: '请先选择有效模型后再调节思考强度。',
      reasonEn: 'Select a valid model before adjusting thinking effort.',
    };
  }

  // 1. Fixed always-on reasoning models (e.g. DeepSeek-R1 / R1-Distill)
  if (ALWAYS_ON_FIXED_PATTERN.test(modelId)) {
    return {
      tier: 'always_on_fixed',
      disabled: true,
      supportsOff: false,
      allowedLevels: [],
      reasonZh: '该模型原生强制开启推理链，供应商不支持手动调节思考强度。',
      reasonEn: 'This model runs fixed native reasoning; provider does not support effort tuning.',
    };
  }

  // 2. Configurable token-budget reasoning models
  if (CONFIGURABLE_BUDGET_PATTERN.test(modelId)) {
    return {
      tier: 'configurable_budget',
      disabled: false,
      supportsOff: true,
      allowedLevels: THINKING_DIAL_LEVELS,
      reasonZh: '支持开关思考链并按档位调节思考 Token 预算。',
      reasonEn: 'Supports toggling thinking on/off and adjusting token budget.',
    };
  }

  // 3. Configurable reasoning_effort models
  if (CONFIGURABLE_EFFORT_PATTERN.test(modelId)) {
    const isPureO = PURE_O_SERIES_PATTERN.test(modelId);
    const allowed: readonly ThinkingDialLevel[] = isPureO
      ? ['low', 'medium', 'high', 'max']
      : ['off', 'minimal', 'low', 'medium', 'high', 'max'];
    return {
      tier: 'configurable_effort',
      disabled: false,
      supportsOff: !isPureO,
      allowedLevels: allowed,
      reasonZh: isPureO
        ? '该推理模型仅支持 Low–Max 强度调节（不支持关闭）。'
        : '支持通过 reasoning_effort 调节推理深度。',
      reasonEn: isPureO
        ? 'This reasoning model supports Low–Max effort tuning (cannot be turned off).'
        : 'Supports reasoning depth control via reasoning_effort.',
    };
  }

  // 4. Manual override: user ticked "reasoning" capability in API Settings for a custom gateway model
  if (hasManualReasoningTag && !EXPLICIT_NON_REASONING_PATTERN.test(modelId)) {
    const useBudget =
      profile.provider === 'anthropic' ||
      profile.provider === 'gemini' ||
      /siliconflow/i.test(profile.baseUrl);
    return {
      tier: useBudget ? 'configurable_budget' : 'configurable_effort',
      disabled: false,
      supportsOff: true,
      allowedLevels: THINKING_DIAL_LEVELS,
      reasonZh: '已依据模型的「推理」能力标签解锁思考强度滑块。',
      reasonEn: 'Unlocked via the model reasoning capability tag.',
    };
  }

  // 5. Unsupported non-reasoning models
  return {
    tier: 'unsupported',
    disabled: true,
    supportsOff: false,
    allowedLevels: [],
    reasonZh:
      '当前模型不支持思考强度设置；若为自定义网关推理模型，可在 API 设置模型列表中勾选「推理」标签手动解锁。',
    reasonEn:
      'Current model does not support thinking effort; for custom gateway reasoning models, enable the "reasoning" capability tag in API Settings.',
  };
}

export function profileToDialLevel(
  profile: Pick<AiProfile, 'thinkingMode' | 'thinkingBudget' | 'reasoningEffort'>,
  cap: ThinkingCapabilityInfo,
): ThinkingDialLevel {
  if (cap.tier === 'always_on_fixed') return 'high';
  if (cap.tier === 'unsupported') return 'off';

  if (cap.tier === 'configurable_effort') {
    if (profile.thinkingMode === 'disabled' && cap.supportsOff) return 'off';
    const eff = profile.reasoningEffort;
    if (eff === 'minimal' || eff === 'low' || eff === 'medium' || eff === 'high' || eff === 'max') {
      return cap.allowedLevels.includes(eff) ? eff : 'medium';
    }
    return 'medium';
  }

  // configurable_budget
  if (profile.thinkingMode === 'disabled') return 'off';
  const budget = profile.thinkingBudget;
  if (typeof budget === 'number' && Number.isFinite(budget) && budget > 0) {
    if (budget <= 1536) return 'minimal';
    if (budget <= 5120) return 'low';
    if (budget <= 12288) return 'medium';
    if (budget <= 24576) return 'high';
    return 'max';
  }
  if (profile.reasoningEffort) {
    const eff = profile.reasoningEffort;
    if (eff === 'minimal' || eff === 'low' || eff === 'medium' || eff === 'high' || eff === 'max') {
      return eff;
    }
  }
  return profile.thinkingMode === 'enabled' ? 'medium' : 'low';
}

export function applyDialLevelToProfile(
  profile: AiProfile,
  level: ThinkingDialLevel,
  cap: ThinkingCapabilityInfo,
): AiProfile {
  if (cap.disabled) return profile;
  const effectiveLevel = cap.allowedLevels.includes(level)
    ? level
    : cap.allowedLevels[0] ?? 'medium';

  if (cap.tier === 'configurable_effort') {
    if (effectiveLevel === 'off') {
      return {
        ...profile,
        thinkingMode: 'disabled' as AiThinkingMode,
        thinkingBudget: null,
        reasoningEffort: '' as AiReasoningEffort,
      };
    }
    return {
      ...profile,
      thinkingMode: 'enabled' as AiThinkingMode,
      thinkingBudget: null,
      reasoningEffort: effectiveLevel as AiReasoningEffort,
    };
  }

  // configurable_budget
  if (effectiveLevel === 'off') {
    return {
      ...profile,
      thinkingMode: 'disabled' as AiThinkingMode,
      thinkingBudget: null,
      reasoningEffort: '' as AiReasoningEffort,
    };
  }

  const budget = BUDGET_BY_DIAL_LEVEL[effectiveLevel];
  return {
    ...profile,
    thinkingMode: 'enabled' as AiThinkingMode,
    thinkingBudget: budget,
    reasoningEffort: (profile.provider === 'openai-compatible' || profile.provider === 'openai-responses'
      ? ''
      : profile.reasoningEffort) as AiReasoningEffort,
  };
}

export function formatThinkingParamPreview(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'model' | 'thinkingMode' | 'thinkingBudget' | 'reasoningEffort'>,
  cap: ThinkingCapabilityInfo,
  isEn: boolean,
): string {
  if (cap.tier === 'always_on_fixed') {
    return isEn ? 'Native reasoning always on (fixed)' : '原生强制思考链（固定）';
  }
  if (cap.tier === 'unsupported') {
    return isEn ? 'Standard non-reasoning request' : '标准对话参数（无思考开关）';
  }

  const level = profileToDialLevel(profile, cap);
  if (level === 'off') {
    if (profile.provider === 'anthropic') return 'thinking: disabled';
    if (profile.provider === 'gemini') return 'thinkingConfig.thinkingBudget: 0';
    if (/siliconflow/i.test(profile.baseUrl)) return 'enable_thinking: false';
    return isEn ? 'thinking: off' : 'thinking: 关闭';
  }

  if (cap.tier === 'configurable_effort') {
    return `reasoning_effort: "${level}"`;
  }

  const budget = profile.thinkingBudget ?? BUDGET_BY_DIAL_LEVEL[level];
  if (profile.provider === 'anthropic') {
    return `thinking.budget_tokens: ${budget}`;
  }
  if (profile.provider === 'gemini') {
    return `thinkingConfig.thinkingBudget: ${budget}`;
  }
  return `enable_thinking: true · budget: ${budget}`;
}

function modelDialKey(profileId: string, modelId: string): string {
  return `${profileId.trim()}::${modelId.trim()}`;
}

export function loadSavedModelThinkingLevel(
  profileId: string,
  modelId: string,
): ThinkingDialLevel | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const val = map?.[modelDialKey(profileId, modelId)];
    if (typeof val === 'string' && (THINKING_DIAL_LEVELS as readonly string[]).includes(val)) {
      return val as ThinkingDialLevel;
    }
  } catch {
    // ignore restricted storage
  }
  return null;
}

export function saveModelThinkingLevel(
  profileId: string,
  modelId: string,
  level: ThinkingDialLevel,
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[modelDialKey(profileId, modelId)] = level;
    const keys = Object.keys(map);
    if (keys.length > 120) {
      delete map[keys[0]];
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore restricted storage
  }
}
