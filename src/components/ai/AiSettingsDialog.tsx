import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  Infinity as InfinityIcon,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Wrench,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AI_PRESET_TEMPLATES,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  allowsEmptyApiKey,
  createModelEntry,
  createProfileFromPreset,
  deriveModelGroupName,
  deriveProxyHealthUrl,
  disableAiVaultEncryption,
  enableAiVaultEncryption,
  getEnabledApiKeys,
  isAiVaultLocked,
  isAiVaultUnlocked,
  isHttpOrigin,
  isProfileReady,
  loadAiConfig,
  lockAiVaultInMemory,
  maskApiKey,
  parseCustomHeadersJson,
  parseExtraBodyJson,
  parseMultiApiKeysInput,
  previewProviderEndpointUrl,
  probeSameOriginProxy,
  resolveChatKeyPortal,
  saveAiConfigAsync,
  unlockAiVault,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiApiKeyEntry,
  type AiConfigState,
  type AiContextDepth,
  type AiModelCapability,
  type AiModelEntry,
  type AiPresetCategory,
  type AiPresetTemplate,
  type AiProfile,
  type AiProvider,
  type AiReasoningEffort,
  type AiStorageMode,
  type AiThinkingMode,
} from '@/engine/ai-config';
import {
  checkProfileKeysHealth,
  fetchProviderModels,
  type ProfileHealthCheckSummary,
} from '@/engine/ai-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormFieldHeader, LinearSwitch } from '@/components/ui/filter-checkbox';
import { AiMediaEmbeddingSettingsTab } from './AiMediaEmbeddingSettingsTab';
import { formatCompactTokens, inferModelContextLimit } from '@/lib/context-metrics';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type SettingsTabId = 'connection' | 'models' | 'thinking' | 'media_rag' | 'transport';
type PresetCategoryFilter = 'all' | AiPresetCategory;

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTabId; labelZh: string; labelEn: string }> = [
  { id: 'connection', labelZh: '连接与密钥', labelEn: 'Connection & Keys' },
  { id: 'models', labelZh: '模型与参数', labelEn: 'Models & Params' },
  { id: 'thinking', labelZh: '思考与扩展', labelEn: 'Thinking & Extras' },
  { id: 'media_rag', labelZh: '向量与绘图', labelEn: 'Embedding & Image' },
  { id: 'transport', labelZh: '传输与隐私', labelEn: 'Transport & Privacy' },
];

const PRESET_CATEGORIES: ReadonlyArray<{
  id: PresetCategoryFilter;
  labelZh: string;
  labelEn: string;
}> = [
  { id: 'all', labelZh: '全部', labelEn: 'All' },
  { id: 'official', labelZh: '官方', labelEn: 'Official' },
  { id: 'cloud', labelZh: '云聚合', labelEn: 'Cloud' },
  { id: 'local', labelZh: '本地', labelEn: 'Local' },
];

const CAPABILITY_META: ReadonlyArray<{
  key: AiModelCapability;
  labelZh: string;
  labelEn: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { key: 'reasoning', labelZh: '深度推理', labelEn: 'Reasoning', Icon: Brain },
  { key: 'vision', labelZh: '视觉理解', labelEn: 'Vision', Icon: Eye },
  { key: 'function-call', labelZh: '工具调用', labelEn: 'Tool Calling', Icon: Wrench },
  { key: 'free', labelZh: '免费额度', labelEn: 'Free Tier', Icon: Sparkles },
];

const REASONING_EFFORT_OPTIONS: ReadonlyArray<{
  value: AiReasoningEffort;
  labelZh: string;
  labelEn: string;
}> = [
  { value: '', labelZh: '默认（不传）', labelEn: 'Default (omit)' },
  { value: 'minimal', labelZh: 'minimal', labelEn: 'minimal' },
  { value: 'low', labelZh: 'low', labelEn: 'low' },
  { value: 'medium', labelZh: 'medium', labelEn: 'medium' },
  { value: 'high', labelZh: 'high', labelEn: 'high' },
  { value: 'max', labelZh: 'max', labelEn: 'max' },
];

const DEFAULT_BASE_URL_BY_PROVIDER: Record<AiProvider, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  anthropic: 'https://api.anthropic.com',
};

function syncPrimaryKeyToPool(
  existingPool: readonly AiApiKeyEntry[],
  nextRawKey: string,
): { apiKey: string; apiKeys: AiApiKeyEntry[] } {
  const trimmed = nextRawKey.trim();
  const cloned = existingPool.map((item) => ({ ...item }));

  if (!trimmed) {
    if (cloned.length <= 1) {
      return { apiKey: '', apiKeys: [] };
    }
    const firstEnabledIdx = cloned.findIndex((entry) => entry.enabled);
    if (firstEnabledIdx >= 0) {
      cloned.splice(firstEnabledIdx, 1);
    }
    const nextEnabled = cloned.find((entry) => entry.enabled);
    return { apiKey: nextEnabled?.key ?? '', apiKeys: cloned };
  }

  const dupIdx = cloned.findIndex((entry) => entry.key === trimmed);
  if (dupIdx >= 0) {
    cloned[dupIdx] = { ...cloned[dupIdx], enabled: true };
    const nextEnabled = cloned.find((entry) => entry.enabled);
    return { apiKey: nextEnabled?.key ?? trimmed, apiKeys: cloned };
  }

  const firstEnabledIdx = cloned.findIndex((entry) => entry.enabled);
  if (firstEnabledIdx >= 0) {
    cloned[firstEnabledIdx] = { ...cloned[firstEnabledIdx], key: trimmed };
  } else if (cloned.length > 0) {
    cloned[0] = { ...cloned[0], key: trimmed, enabled: true };
  } else {
    cloned.push({
      id: `key-${Date.now().toString(36)}`,
      key: trimmed,
      label: '默认 Key',
      enabled: true,
    });
  }

  const firstEnabled = cloned.find((entry) => entry.enabled);
  return {
    apiKey: firstEnabled ? firstEnabled.key : '',
    apiKeys: cloned,
  };
}

function deriveActiveApiKeyFromPool(pool: readonly AiApiKeyEntry[]): string {
  const firstEnabled = pool.find((entry) => entry.enabled && entry.key.trim().length > 0);
  return firstEnabled ? firstEnabled.key.trim() : '';
}

function getInputClassName(hasError?: boolean): string {
  return cn(
    'h-9 w-full rounded-md border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground transition-colors focus:outline-none',
    hasError
      ? 'border-sem-core focus:border-sem-core'
      : 'border-border focus:border-primary',
  );
}

export function AiSettingsDialog({
  open,
  onOpenChange,
  config,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: AiConfigState;
  onSave: (next: AiConfigState) => void;
}) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [draft, setDraft] = useState<AiConfigState>(config);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('connection');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [presetCategory, setPresetCategory] = useState<PresetCategoryFilter>('all');
  const [presetCreateMode, setPresetCreateMode] = useState(false);

  const [showKey, setShowKey] = useState(false);
  const [multiKeyPoolOpen, setMultiKeyPoolOpen] = useState(false);
  const [multiKeyInput, setMultiKeyInput] = useState('');

  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [proxyHealth, setProxyHealth] = useState<'idle' | 'probing' | 'available' | 'unavailable'>(
    'idle',
  );

  // Model catalog states
  const [modelSearch, setModelSearch] = useState('');
  const [newModelIdInput, setNewModelIdInput] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchModelsFeedback, setFetchModelsFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Health check states
  const [testing, setTesting] = useState(false);
  const [healthSummary, setHealthSummary] = useState<ProfileHealthCheckSummary | null>(null);
  const [testErrorBanner, setTestErrorBanner] = useState<string | null>(null);

  // Local WebCrypto passphrase vault UI state (passphrase never persisted)
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultPassphraseConfirm, setVaultPassphraseConfirm] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultFeedback, setVaultFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [vaultTick, setVaultTick] = useState(0);
  const vaultLocked = useMemo(() => {
    void vaultTick;
    return isAiVaultLocked();
  }, [open, draft.vaultEncrypted, vaultTick]);
  const vaultUnlocked = useMemo(() => {
    void vaultTick;
    return isAiVaultUnlocked();
  }, [open, draft.vaultEncrypted, vaultTick]);

  const testAbortRef = useRef<AbortController | null>(null);
  const fetchModelsAbortRef = useRef<AbortController | null>(null);
  const lastPositiveMaxTokensRef = useRef<number>(2048);
  const wasOpenRef = useRef<boolean>(false);
  const httpOrigin = isHttpOrigin();

  // Sync draft & reset active tab ONLY on closed -> open transition (never kick user off Transport tab on vault events)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      fetchModelsAbortRef.current?.abort();
      fetchModelsAbortRef.current = null;
      setTesting(false);
      setFetchingModels(false);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const nextActive =
      config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];
    setDraft(config);
    setActiveTab('connection');
    setSidebarSearch('');
    setPresetCategory('all');
    setPresetCreateMode(false);
    setShowKey(false);
    setMultiKeyPoolOpen((nextActive?.apiKeys?.length ?? 0) > 1);
    setMultiKeyInput('');
    setModelSearch('');
    setNewModelIdInput('');
    setCollapsedGroups({});
    setFetchModelsFeedback(null);
    setHealthSummary(null);
    setTestErrorBanner(null);
  }, [open, config]);

  const activeProfile =
    draft.profiles.find((p) => p.id === draft.activeProfileId) ?? draft.profiles[0];

  const [maxTokensInput, setMaxTokensInput] = useState<string>(String(activeProfile.maxTokens));
  const [contextWindowInput, setContextWindowInput] = useState<string>(
    activeProfile.contextWindowOverride != null ? String(activeProfile.contextWindowOverride) : '',
  );
  const [thinkingBudgetInput, setThinkingBudgetInput] = useState<string>(
    activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
  );
  const [timeoutSecInput, setTimeoutSecInput] = useState<string>(String(activeProfile.timeoutSec));

  useEffect(() => {
    setMaxTokensInput(String(activeProfile.maxTokens));
    if (activeProfile.maxTokens > 0) {
      lastPositiveMaxTokensRef.current = activeProfile.maxTokens;
    }
  }, [activeProfile.id, activeProfile.maxTokens]);

  useEffect(() => {
    setContextWindowInput(
      activeProfile.contextWindowOverride != null
        ? String(activeProfile.contextWindowOverride)
        : '',
    );
  }, [activeProfile.id, activeProfile.contextWindowOverride]);

  useEffect(() => {
    setThinkingBudgetInput(
      activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
    );
  }, [activeProfile.id, activeProfile.thinkingBudget]);

  useEffect(() => {
    setTimeoutSecInput(String(activeProfile.timeoutSec));
  }, [activeProfile.id, activeProfile.timeoutSec]);

  useEffect(() => {
    setMultiKeyPoolOpen((activeProfile.apiKeys?.length ?? 0) > 1);
    setFetchModelsFeedback(null);
  }, [activeProfile.id]);

  // Validations
  const baseUrlValidation = validateAiBaseUrl(activeProfile.baseUrl);
  const proxyUrlValidation = validateCorsProxyUrl(draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL);
  const extraBodyValidation = parseExtraBodyJson(activeProfile.extraBodyJson ?? '');
  const customHeadersValidation = parseCustomHeadersJson(activeProfile.customHeadersJson ?? '');
  const endpointPreview = useMemo(
    () => previewProviderEndpointUrl(activeProfile),
    [activeProfile.provider, activeProfile.baseUrl, activeProfile.model, activeProfile.streamEnabled],
  );

  const canSave =
    baseUrlValidation.ok &&
    extraBodyValidation.ok &&
    customHeadersValidation.ok &&
    (!httpOrigin || !draft.useCorsProxy || proxyUrlValidation.ok);

  // Silently probe same-origin proxy ONLY on http(s): origins
  useEffect(() => {
    if (!open) return;
    if (!httpOrigin || !proxyUrlValidation.ok) {
      setProxyHealth('unavailable');
      return;
    }
    let cancelled = false;
    setProxyHealth('probing');
    const healthUrl = deriveProxyHealthUrl(proxyUrlValidation.url);
    const debounce = window.setTimeout(() => {
      void probeSameOriginProxy(healthUrl).then((ok) => {
        if (!cancelled) {
          setProxyHealth(ok ? 'available' : 'unavailable');
        }
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(debounce);
    };
  }, [open, httpOrigin, proxyUrlValidation.ok, proxyUrlValidation.ok ? proxyUrlValidation.url : '']);

  const clearTestFeedback = () => {
    setHealthSummary(null);
    setTestErrorBanner(null);
  };

  const updateActiveProfile = (patch: Partial<AiProfile>) => {
    clearTestFeedback();
    setDraft((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === activeProfile.id ? { ...p, ...patch } : p)),
    }));
  };

  const handleCopyText = async (key: string, value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      window.setTimeout(() => setCopiedTarget((prev) => (prev === key ? null : prev)), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  // Cross-model search filtering in left sidebar
  const filteredProfiles = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) {
      return draft.profiles.map((profile) => ({ profile, matchedModelId: null as string | null }));
    }
    const list: Array<{ profile: AiProfile; matchedModelId: string | null }> = [];
    for (const profile of draft.profiles) {
      const providerLabel = PROVIDER_LABEL[profile.provider].toLowerCase();
      const baseMatch =
        profile.name.toLowerCase().includes(q) ||
        providerLabel.includes(q) ||
        profile.model.toLowerCase().includes(q) ||
        profile.baseUrl.toLowerCase().includes(q);
      const matchedModel = (profile.models ?? []).find(
        (m) =>
          m.id.toLowerCase().includes(q) ||
          (m.name && m.name.toLowerCase().includes(q)),
      );
      if (baseMatch || matchedModel) {
        list.push({
          profile,
          matchedModelId: !baseMatch && matchedModel ? matchedModel.id : null,
        });
      }
    }
    return list;
  }, [draft.profiles, sidebarSearch]);

  const filteredPresets = useMemo(() => {
    if (presetCategory === 'all') return AI_PRESET_TEMPLATES;
    return AI_PRESET_TEMPLATES.filter((t) => t.category === presetCategory);
  }, [presetCategory]);

  const handleSelectPreset = (preset: AiPresetTemplate) => {
    if (presetCreateMode) {
      const newProfile = createProfileFromPreset(preset);
      clearTestFeedback();
      setDraft((prev) => ({
        ...prev,
        activeProfileId: newProfile.id,
        profiles: [...prev.profiles, newProfile],
      }));
      setPresetCreateMode(false);
      return;
    }

    const knownPresetNames = new Set([
      'OpenAI',
      'SiliconFlow (硅基流动)',
      ...AI_PRESET_TEMPLATES.map((t) => t.label),
    ]);
    const shouldRename =
      !activeProfile.name.trim() || knownPresetNames.has(activeProfile.name.trim());
    const existingModels = activeProfile.models ?? [];
    const hasDefaultModel = existingModels.some((m) => m.id === preset.defaultModel);
    const nextModels = hasDefaultModel
      ? existingModels
      : [createModelEntry(preset.defaultModel), ...existingModels];

    const patch: Partial<AiProfile> = {
      name: shouldRename ? preset.label : activeProfile.name,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
      models: nextModels,
    };
    if (preset.defaultMaxTokens !== undefined) {
      patch.maxTokens = preset.defaultMaxTokens;
    }
    if (preset.defaultThinkingMode !== undefined) {
      patch.thinkingMode = preset.defaultThinkingMode;
    }
    if (preset.defaultThinkingBudget !== undefined) {
      patch.thinkingBudget = preset.defaultThinkingBudget;
    }
    if (preset.defaultReasoningEffort !== undefined) {
      patch.reasoningEffort = preset.defaultReasoningEffort;
    }
    updateActiveProfile(patch);
  };

  const handleDuplicateProfile = (source: AiProfile) => {
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const copy: AiProfile = {
      ...source,
      id: `${source.id.slice(0, 20)}-copy-${suffix}`,
      name: isEn ? `${source.name} Copy` : `${source.name} 副本`,
      apiKeys: (source.apiKeys ?? []).map((entry, idx) => ({
        ...entry,
        id: `key-${suffix}-${idx + 1}`,
      })),
      models: (source.models ?? []).map((m) => ({
        ...m,
        capabilities: m.capabilities ? [...m.capabilities] : undefined,
      })),
      fallbackProfileId: source.fallbackProfileId === source.id ? null : source.fallbackProfileId,
    };
    clearTestFeedback();
    setDraft((prev) => ({
      ...prev,
      activeProfileId: copy.id,
      profiles: [...prev.profiles, copy],
    }));
  };

  const handleDeleteProfile = (profileId: string) => {
    if (draft.profiles.length <= 1) return;
    clearTestFeedback();
    setDraft((prev) => {
      const remaining = prev.profiles
        .filter((p) => p.id !== profileId)
        .map((p) => (p.fallbackProfileId === profileId ? { ...p, fallbackProfileId: null } : p));
      return {
        ...prev,
        profiles: remaining,
        activeProfileId: prev.activeProfileId === profileId ? remaining[0].id : prev.activeProfileId,
      };
    });
  };

  // Multi-key pool handlers
  const handlePrimaryApiKeyChange = (raw: string) => {
    const { apiKey, apiKeys } = syncPrimaryKeyToPool(activeProfile.apiKeys ?? [], raw);
    updateActiveProfile({ apiKey, apiKeys });
  };

  const handleImportMultiKeys = () => {
    const parsed = parseMultiApiKeysInput(multiKeyInput);
    if (parsed.length === 0) return;
    const existing = activeProfile.apiKeys ?? [];
    const seen = new Set(existing.map((e) => e.key));
    const additions: AiApiKeyEntry[] = [];
    let count = existing.length;
    for (const rawKey of parsed) {
      if (seen.has(rawKey)) continue;
      seen.add(rawKey);
      count++;
      additions.push({
        id: `key-${Date.now().toString(36)}-${count}-${Math.random().toString(36).slice(2, 5)}`,
        key: rawKey,
        label: count === 1 ? '默认 Key' : `Key ${count}`,
        enabled: true,
      });
    }
    if (additions.length === 0) {
      setMultiKeyInput('');
      return;
    }
    const nextPool = [...existing, ...additions];
    updateActiveProfile({
      apiKeys: nextPool,
      apiKey: deriveActiveApiKeyFromPool(nextPool),
    });
    setMultiKeyInput('');
    setMultiKeyPoolOpen(true);
  };

  const handleToggleKeyEntry = (keyId: string, enabled: boolean) => {
    const nextPool = (activeProfile.apiKeys ?? []).map((entry) =>
      entry.id === keyId ? { ...entry, enabled } : entry,
    );
    setDraft((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id
          ? {
              ...p,
              apiKeys: nextPool,
              apiKey: deriveActiveApiKeyFromPool(nextPool),
            }
          : p,
      ),
    }));
  };

  const handleRenameKeyEntry = (keyId: string, label: string) => {
    const nextPool = (activeProfile.apiKeys ?? []).map((entry) =>
      entry.id === keyId ? { ...entry, label: label.slice(0, 48) } : entry,
    );
    updateActiveProfile({ apiKeys: nextPool });
  };

  const handleDeleteKeyEntry = (keyId: string) => {
    const nextPool = (activeProfile.apiKeys ?? []).filter((entry) => entry.id !== keyId);
    updateActiveProfile({
      apiKeys: nextPool,
      apiKey: deriveActiveApiKeyFromPool(nextPool),
    });
  };

  // Max tokens & Thinking budget handlers
  const handleToggleUnlimitedMaxTokens = () => {
    if (activeProfile.maxTokens === -1) {
      const restored = Math.min(65536, Math.max(128, lastPositiveMaxTokensRef.current || 2048));
      updateActiveProfile({ maxTokens: restored });
    } else {
      lastPositiveMaxTokensRef.current = activeProfile.maxTokens;
      updateActiveProfile({ maxTokens: -1 });
    }
  };

  const handleMaxTokensChange = (raw: string) => {
    setMaxTokensInput(raw);
    const trimmed = raw.trim();
    if (trimmed === '-1') {
      updateActiveProfile({ maxTokens: -1 });
      return;
    }
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed) && parsed >= 128) {
      const clamped = Math.round(Math.min(65536, parsed));
      lastPositiveMaxTokensRef.current = clamped;
      updateActiveProfile({ maxTokens: clamped });
    }
  };

  const handleMaxTokensBlur = () => {
    const trimmed = maxTokensInput.trim();
    if (trimmed === '-1') {
      updateActiveProfile({ maxTokens: -1 });
      setMaxTokensInput('-1');
      return;
    }
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
      const fallback = Math.min(65536, Math.max(128, lastPositiveMaxTokensRef.current || 2048));
      updateActiveProfile({ maxTokens: fallback });
      setMaxTokensInput(String(fallback));
      return;
    }
    const clamped = Math.round(Math.min(65536, Math.max(128, parsed)));
    lastPositiveMaxTokensRef.current = clamped;
    updateActiveProfile({ maxTokens: clamped });
    setMaxTokensInput(String(clamped));
  };

  const handleContextWindowChange = (raw: string) => {
    setContextWindowInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      updateActiveProfile({ contextWindowOverride: null });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 1024) {
      updateActiveProfile({
        contextWindowOverride: Math.round(Math.min(4_000_000, parsed)),
      });
    }
  };

  const handleContextWindowBlur = () => {
    const trimmed = contextWindowInput.trim();
    if (!trimmed) {
      updateActiveProfile({ contextWindowOverride: null });
      setContextWindowInput('');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      updateActiveProfile({ contextWindowOverride: null });
      setContextWindowInput('');
      return;
    }
    const clamped = Math.round(Math.min(4_000_000, Math.max(1024, parsed)));
    updateActiveProfile({ contextWindowOverride: clamped });
    setContextWindowInput(String(clamped));
  };

  const handleThinkingBudgetChange = (raw: string) => {
    setThinkingBudgetInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      updateActiveProfile({ thinkingBudget: null });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 128) {
      updateActiveProfile({ thinkingBudget: Math.round(Math.min(65536, parsed)) });
    }
  };

  const handleThinkingBudgetBlur = () => {
    const trimmed = thinkingBudgetInput.trim();
    if (!trimmed) {
      updateActiveProfile({ thinkingBudget: null });
      setThinkingBudgetInput('');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      updateActiveProfile({ thinkingBudget: null });
      setThinkingBudgetInput('');
      return;
    }
    const clamped = Math.round(Math.min(65536, Math.max(128, parsed)));
    updateActiveProfile({ thinkingBudget: clamped });
    setThinkingBudgetInput(String(clamped));
  };

  const handleTimeoutSecChange = (raw: string) => {
    setTimeoutSecInput(raw);
    const parsed = Number(raw.trim());
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 10 && parsed <= 180) {
      updateActiveProfile({ timeoutSec: Math.round(parsed) });
    }
  };

  const handleTimeoutSecBlur = () => {
    const parsed = Number(timeoutSecInput.trim());
    const clamped = Number.isFinite(parsed) ? Math.round(Math.min(180, Math.max(10, parsed))) : 45;
    updateActiveProfile({ timeoutSec: clamped });
    setTimeoutSecInput(String(clamped));
  };

  // Model catalog handlers
  const handleAddModelToCatalog = (rawId: string) => {
    const cleaned = rawId.trim();
    if (!cleaned) return;
    const existing = activeProfile.models ?? [];
    if (existing.some((m) => m.id === cleaned)) {
      updateActiveProfile({ model: cleaned });
      setNewModelIdInput('');
      return;
    }
    const entry = createModelEntry(cleaned);
    updateActiveProfile({
      model: cleaned,
      models: [entry, ...existing],
    });
    setNewModelIdInput('');
  };

  const handleFetchModels = async () => {
    if (fetchingModels) {
      fetchModelsAbortRef.current?.abort();
      return;
    }
    if (!baseUrlValidation.ok) {
      setFetchModelsFeedback({ ok: false, message: baseUrlValidation.error });
      return;
    }
    if (!customHeadersValidation.ok) {
      setFetchModelsFeedback({ ok: false, message: customHeadersValidation.error });
      return;
    }
    const controller = new AbortController();
    fetchModelsAbortRef.current = controller;
    setFetchingModels(true);
    setFetchModelsFeedback(null);
    try {
      const res = await fetchProviderModels({
        profile: activeProfile,
        useCorsProxy: httpOrigin && draft.useCorsProxy,
        corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
        signal: controller.signal,
      });
      setFetchModelsFeedback({ ok: res.ok, message: res.message });
      if (res.ok && res.models.length > 0) {
        const existingById = new Map((activeProfile.models ?? []).map((m) => [m.id, m]));
        const merged: AiModelEntry[] = [];
        const seen = new Set<string>();
        for (const fetched of res.models) {
          seen.add(fetched.id);
          const prev = existingById.get(fetched.id);
          merged.push(prev ? { ...fetched, capabilities: prev.capabilities ?? fetched.capabilities } : fetched);
        }
        for (const prev of activeProfile.models ?? []) {
          if (!seen.has(prev.id)) {
            merged.push(prev);
          }
        }
        updateActiveProfile({ models: merged });
      }
    } finally {
      setFetchingModels(false);
      fetchModelsAbortRef.current = null;
    }
  };

  const handleToggleModelCapability = (modelId: string, cap: AiModelCapability) => {
    const nextModels = (activeProfile.models ?? []).map((m) => {
      if (m.id !== modelId) return m;
      const cur = m.capabilities ?? [];
      const nextCaps = cur.includes(cap) ? cur.filter((c) => c !== cap) : [...cur, cap];
      return { ...m, capabilities: nextCaps };
    });
    updateActiveProfile({ models: nextModels });
  };

  const handleRemoveModelFromCatalog = (modelId: string) => {
    const remaining = (activeProfile.models ?? []).filter((m) => m.id !== modelId);
    updateActiveProfile({ models: remaining });
  };

  const groupedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const list = (activeProfile.models ?? []).filter((m) => {
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        (m.name && m.name.toLowerCase().includes(q)) ||
        (m.group && m.group.toLowerCase().includes(q))
      );
    });
    const map = new Map<string, AiModelEntry[]>();
    for (const m of list) {
      const groupName = m.group?.trim() || deriveModelGroupName(m.id);
      const arr = map.get(groupName) ?? [];
      arr.push(m);
      map.set(groupName, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeProfile.models, modelSearch]);

  // Health check handler
  const handleTestConnection = async () => {
    if (testing) {
      testAbortRef.current?.abort();
      return;
    }
    if (!baseUrlValidation.ok) {
      setTestErrorBanner(baseUrlValidation.error);
      setHealthSummary(null);
      return;
    }
    if (!extraBodyValidation.ok) {
      setTestErrorBanner(extraBodyValidation.error);
      setHealthSummary(null);
      return;
    }
    if (!customHeadersValidation.ok) {
      setTestErrorBanner(customHeadersValidation.error);
      setHealthSummary(null);
      return;
    }
    if (httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok) {
      setTestErrorBanner(proxyUrlValidation.error);
      setHealthSummary(null);
      return;
    }

    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setHealthSummary(null);
    setTestErrorBanner(null);
    try {
      const summary = await checkProfileKeysHealth({
        profile: activeProfile,
        useCorsProxy: httpOrigin && draft.useCorsProxy,
        corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
        signal: controller.signal,
      });
      if (summary.totalCount === 0) {
        setTestErrorBanner(
          isEn
            ? 'No active API key is configured, and this endpoint does not allow keyless access.'
            : '当前配置未填写可用的 API Key，且该端点不允许免 Key 访问',
        );
      } else {
        setHealthSummary(summary);
      }
    } finally {
      setTesting(false);
      testAbortRef.current = null;
    }
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseUrlValidation.ok) {
      setActiveTab('connection');
      setTestErrorBanner(baseUrlValidation.error);
      return;
    }
    if (!customHeadersValidation.ok || !extraBodyValidation.ok) {
      setActiveTab('thinking');
      setTestErrorBanner(
        !customHeadersValidation.ok
          ? customHeadersValidation.error
          : !extraBodyValidation.ok
            ? extraBodyValidation.error
            : null,
      );
      return;
    }
    if (httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok) {
      setActiveTab('transport');
      setTestErrorBanner(proxyUrlValidation.error);
      return;
    }
    if (draft.vaultEncrypted && isAiVaultUnlocked()) {
      setVaultBusy(true);
      try {
        await saveAiConfigAsync(draft);
      } finally {
        setVaultBusy(false);
      }
      onOpenChange(false);
      return;
    }
    onSave(draft);
    onOpenChange(false);
  };

  const localEmptyKeyAllowed = allowsEmptyApiKey(activeProfile);
  const enabledKeys = getEnabledApiKeys(activeProfile);
  const totalKeysCount = activeProfile.apiKeys?.length ?? 0;
  const isUnlimitedMaxTokens = activeProfile.maxTokens === -1;
  const supportsReasoningEffort =
    activeProfile.provider === 'openai-compatible' ||
    activeProfile.provider === 'openai-responses';
  const otherProfiles = draft.profiles.filter((p) => p.id !== activeProfile.id);

  const tabHasError: Record<SettingsTabId, boolean> = {
    connection: !baseUrlValidation.ok && activeProfile.baseUrl.trim().length > 0,
    models: false,
    thinking: !extraBodyValidation.ok || !customHeadersValidation.ok,
    media_rag: false,
    transport: httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ai-settings-dialog"
        className="w-[min(96vw,58rem)] max-h-[90dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Top Modal Header */}
        <div className="shrink-0 border-b border-border bg-surface px-5 py-3.5 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-sm font-semibold leading-snug text-foreground">
              {isEn ? 'AI Tutor API Settings' : 'AI 助教 API 配置'}
            </DialogTitle>
            <span className="inline-flex h-5 items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 text-[10.5px] font-medium leading-none text-muted-foreground">
              <ShieldCheck className="h-3 w-3 shrink-0 text-sem-ok" strokeWidth={1.75} />
              <span>{isEn ? 'BYOK · Local Browser Only' : 'BYOK 仅存本机浏览器'}</span>
            </span>
          </div>
          <DialogDescription className="mt-1 text-xs leading-snug text-muted-foreground">
            {isEn
              ? 'Supports OpenAI Chat, OpenAI Responses, Anthropic Claude, and Google Gemini with multi-key rotation and automatic failover.'
              : '支持 OpenAI Chat、OpenAI Responses、Anthropic Claude 与 Google Gemini 协议，多 Key 自动轮询与故障降级。'}
          </DialogDescription>
        </div>

        <form
          onSubmit={handleSaveSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Master-Detail Workspace */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
            {/* Left Sidebar: Saved Profiles + Cross-Model Search */}
            <aside className="flex shrink-0 flex-col border-b border-border bg-surface-subtle/35 md:w-56 md:border-b-0 md:border-r min-h-0">
              <div className="shrink-0 p-2.5 pb-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    data-testid="ai-profile-search"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    placeholder={
                      isEn ? 'Search profiles, protocols, or models...' : '搜索配置、协议或模型…'
                    }
                    className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  {sidebarSearch && (
                    <button
                      type="button"
                      onClick={() => setSidebarSearch('')}
                      aria-label={isEn ? 'Clear profile search' : '清空配置搜索'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>

              <div
                data-testid="ai-profile-list"
                className="flex-1 min-h-0 max-h-36 md:max-h-none overflow-y-auto sk-scroll-pane px-2 pb-2 space-y-0.5"
              >
                {filteredProfiles.length === 0 ? (
                  <div className="px-2 py-4 text-center text-[11px] text-muted-foreground">
                    {isEn ? 'No matching profiles or models' : '未匹配到配置或模型'}
                  </div>
                ) : (
                  filteredProfiles.map(({ profile, matchedModelId }) => {
                    const selected = profile.id === activeProfile.id;
                    const ready = isProfileReady(profile);
                    return (
                      <div
                        key={profile.id}
                        data-testid={`ai-profile-row-${profile.id}`}
                        className={cn(
                          'group relative flex items-center gap-1 rounded-md border-l-2 px-2 py-1.5 transition-colors',
                          selected
                            ? 'border-l-primary bg-surface text-foreground shadow-xs'
                            : 'border-l-transparent text-muted-foreground hover:bg-surface/65 hover:text-foreground',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            clearTestFeedback();
                            setPresetCreateMode(false);
                            setDraft((prev) => ({ ...prev, activeProfileId: profile.id }));
                          }}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            title={
                              ready
                                ? isEn
                                  ? 'Profile ready'
                                  : '配置就绪'
                                : isEn
                                  ? 'Missing key or required field'
                                  : '缺少密钥或必填项'
                            }
                            className={cn(
                              'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                              ready ? 'bg-sem-ok' : 'bg-border-strong',
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                'block truncate text-xs leading-tight',
                                selected ? 'font-semibold text-foreground' : 'font-medium',
                              )}
                            >
                              {profile.name}
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground">
                              {PROVIDER_LABEL[profile.provider]}
                            </span>
                            {matchedModelId && (
                              <span className="mt-0.5 block truncate font-mono text-[10px] text-primary">
                                {isEn ? `Match: ${matchedModelId}` : `命中: ${matchedModelId}`}
                              </span>
                            )}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => handleDuplicateProfile(profile)}
                            title={isEn ? 'Duplicate profile' : '复制此配置'}
                            aria-label={
                              isEn ? `Duplicate profile ${profile.name}` : `复制配置 ${profile.name}`
                            }
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            <Copy className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          {draft.profiles.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteProfile(profile.id)}
                              title={isEn ? 'Delete profile' : '删除此配置'}
                              aria-label={
                                isEn ? `Delete profile ${profile.name}` : `删除配置 ${profile.name}`
                              }
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 border-t border-border/80 p-2.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-add-profile-btn"
                  onClick={() => {
                    setPresetCreateMode((prev) => !prev);
                    setActiveTab('connection');
                  }}
                  className="h-8 w-full justify-center text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Add Profile' : '新增配置'}
                </Button>
              </div>
            </aside>

            {/* Right Configuration Workspace */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
              {/* Calm Neutral 4-Tab Bar */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/25 px-5 py-2">
                <div
                  role="tablist"
                  aria-label={isEn ? 'AI settings sections' : 'AI 配置分区'}
                  className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5"
                >
                  {SETTINGS_TABS.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        data-testid={`ai-settings-tab-${tab.id}`}
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                          'relative inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 py-0 text-xs leading-none transition-colors cursor-pointer whitespace-nowrap',
                          selected
                            ? 'bg-surface text-foreground font-semibold shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <span>{isEn ? tab.labelEn : tab.labelZh}</span>
                        {tabHasError[tab.id] && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-sem-core"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="hidden sm:flex h-7 items-center gap-1.5 text-[11px] leading-none text-muted-foreground">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      isProfileReady(activeProfile) ? 'bg-sem-ok' : 'bg-border-strong',
                    )}
                    aria-hidden="true"
                  />
                  <span className="max-w-[14rem] truncate font-mono">
                    {activeProfile.model || (isEn ? 'No model set' : '未填模型')}
                  </span>
                </div>
              </div>

              {/* Scrollable Tab Body */}
              <div className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-5 py-4 space-y-4">
                {/* ================= TAB 1: 连接与密钥 ================= */}
                {activeTab === 'connection' && (
                  <>
                    {/* Categorized Preset Picker */}
                    <section
                      className={cn(
                        'rounded-xl border p-3.5 space-y-2.5',
                        presetCreateMode
                          ? 'border-primary/45 bg-surface-subtle/50'
                          : 'border-border bg-surface-subtle/25',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {presetCreateMode
                              ? isEn
                                ? 'Choose a Provider Template to Create Profile'
                                : '选择服务商模板以新建配置档'
                              : isEn
                                ? 'Quick Provider Templates'
                                : '快速套用服务商模板'}
                          </span>
                          {presetCreateMode && (
                            <button
                              type="button"
                              onClick={() => setPresetCreateMode(false)}
                              className="inline-flex items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              <X className="h-3 w-3" strokeWidth={1.75} />
                              {isEn ? 'Cancel New' : '取消新建'}
                            </button>
                          )}
                        </div>

                        <div
                          role="tablist"
                          aria-label={isEn ? 'Provider preset categories' : '预设服务商分类'}
                          className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
                        >
                          {PRESET_CATEGORIES.map((cat) => {
                            const selected = presetCategory === cat.id;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                data-testid={`ai-preset-cat-${cat.id}`}
                                onClick={() => setPresetCategory(cat.id)}
                                className={cn(
                                  'rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
                                  selected
                                    ? 'bg-surface font-semibold text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {isEn ? cat.labelEn : cat.labelZh}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                        {filteredPresets.map((preset) => {
                          const isSelected =
                            !presetCreateMode &&
                            activeProfile.provider === preset.provider &&
                            activeProfile.baseUrl.replace(/\/+$/, '') ===
                              preset.baseUrl.replace(/\/+$/, '');
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              data-testid={`ai-preset-${preset.key}`}
                              onClick={() => handleSelectPreset(preset)}
                              title={preset.description}
                              className={cn(
                                'group flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer',
                                isSelected
                                  ? 'border-foreground/35 bg-surface text-foreground shadow-xs ring-1 ring-primary/25'
                                  : 'border-border bg-surface/70 text-foreground hover:border-border-strong hover:bg-surface',
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="truncate text-xs font-semibold leading-tight">
                                  {preset.label}
                                </span>
                                {isSelected && (
                                  <Check
                                    className="h-3 w-3 shrink-0 text-primary"
                                    strokeWidth={2}
                                  />
                                )}
                              </div>
                              <span className="mt-0.5 truncate text-[10px] text-muted-foreground">
                                {preset.badge}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Core Connection Fields — Strict 2-Col Alignment */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      {/* Row A: Profile Name | Provider Protocol */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Profile Name' : '配置名称'}
                            htmlFor="ai-profile-name"
                          />
                          <input
                            id="ai-profile-name"
                            type="text"
                            value={activeProfile.name}
                            onChange={(e) => updateActiveProfile({ name: e.target.value })}
                            placeholder={isEn ? 'e.g. DeepSeek Main' : '例如：DeepSeek 常用'}
                            className={getInputClassName()}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'API Protocol' : '接口协议'}
                            htmlFor="ai-profile-provider"
                          />
                          <select
                            id="ai-profile-provider"
                            data-testid="ai-setting-provider"
                            value={activeProfile.provider}
                            onChange={(e) =>
                              updateActiveProfile({ provider: e.target.value as AiProvider })
                            }
                            className={getInputClassName()}
                          >
                            <option value="openai-compatible">
                              OpenAI Chat (/chat/completions)
                            </option>
                            <option value="openai-responses">
                              OpenAI Responses (/responses)
                            </option>
                            <option value="anthropic">Anthropic Claude (/v1/messages)</option>
                            <option value="gemini">Google Gemini (streamGenerateContent)</option>
                          </select>
                        </div>
                      </div>

                      {/* Base URL + Live Endpoint Preview */}
                      <div className="space-y-1.5">
                        <FormFieldHeader
                          label="Base URL"
                          htmlFor="ai-profile-baseurl"
                          action={
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyText('baseurl', activeProfile.baseUrl)}
                                title={isEn ? 'Copy Base URL' : '复制 Base URL'}
                                className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                              >
                                {copiedTarget === 'baseurl' ? (
                                  <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                                ) : (
                                  <Copy className="h-3 w-3" strokeWidth={1.75} />
                                )}
                                {t('common.copy')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveProfile({
                                    baseUrl: DEFAULT_BASE_URL_BY_PROVIDER[activeProfile.provider],
                                  })
                                }
                                title={
                                  isEn
                                    ? 'Reset to default official endpoint for this protocol'
                                    : '重置为该协议默认官方地址'
                                }
                                className="inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                                {t('common.reset')}
                              </button>
                            </>
                          }
                        />
                        <input
                          id="ai-profile-baseurl"
                          data-testid="ai-setting-baseurl"
                          type="text"
                          inputMode="url"
                          spellCheck={false}
                          value={activeProfile.baseUrl}
                          onChange={(e) => updateActiveProfile({ baseUrl: e.target.value })}
                          placeholder="https://api.openai.com/v1"
                          className={cn(
                            getInputClassName(
                              !baseUrlValidation.ok && activeProfile.baseUrl.trim().length > 0,
                            ),
                            'font-mono',
                          )}
                        />
                        {!baseUrlValidation.ok && activeProfile.baseUrl.trim() ? (
                          <p className="text-[11px] text-sem-core">{baseUrlValidation.error}</p>
                        ) : (
                          <div className="rounded-md border border-border/80 bg-surface-subtle/40 px-2.5 py-1.5 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-[10.5px] font-medium text-muted-foreground">
                                  {isEn ? 'Resolved Request URL:' : '最终请求地址：'}
                                </span>
                                <code
                                  data-testid="ai-setting-endpoint-preview"
                                  className="block break-all font-mono text-[11px] text-foreground"
                                >
                                  {endpointPreview ??
                                    (isEn
                                      ? 'Enter a valid Base URL and model ID'
                                      : '请填写有效的 Base URL 与模型名')}
                                </code>
                              </div>
                              {endpointPreview && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText('endpoint', endpointPreview)}
                                  title={isEn ? 'Copy resolved request URL' : '复制最终请求地址'}
                                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  {copiedTarget === 'endpoint' ? (
                                    <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                                  ) : (
                                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                                  )}
                                  {t('common.copy')}
                                </button>
                              )}
                            </div>
                            <p className="text-[10.5px] text-muted-foreground">
                              {isEn ? (
                                <>
                                  Append <code className="font-mono text-foreground">#</code> to
                                  disable automatic path completion and send verbatim.
                                </>
                              ) : (
                                <>
                                  末尾加 <code className="font-mono text-foreground">#</code>{' '}
                                  可禁用自动路径补全，按原样直出。
                                </>
                              )}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Primary API Key + Official Key Portal Direct Link + Multi-Key Pool */}
                      <div className="space-y-1.5">
                        {(() => {
                          const chatPortal = resolveChatKeyPortal(activeProfile);
                          return (
                            <FormFieldHeader
                              label="API Key"
                              htmlFor="ai-profile-apikey"
                              action={
                                <div className="flex flex-wrap items-center gap-2">
                                  {localEmptyKeyAllowed ? (
                                    <span className="text-[11px] font-medium text-sem-ok">
                                      {isEn ? 'Optional for local server' : '本地服务可留空'}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      {totalKeysCount > 1
                                        ? isEn
                                          ? `Key Pool: ${enabledKeys.length}/${totalKeysCount}`
                                          : `Key 池：${enabledKeys.length}/${totalKeysCount}`
                                        : enabledKeys.length === 1
                                          ? isEn
                                            ? 'Set'
                                            : '已填写'
                                          : isEn
                                            ? 'Not set'
                                            : '未填写'}
                                    </span>
                                  )}
                                  {chatPortal && (
                                    <a
                                      href={chatPortal.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      data-testid="ai-chat-key-portal"
                                      className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/75 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                                    >
                                      <span>{isEn ? chatPortal.labelEn : chatPortal.labelZh}</span>
                                      <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                                    </a>
                                  )}
                                </div>
                              }
                            />
                          );
                        })()}
                        <div className="relative flex items-center">
                          <input
                            id="ai-profile-apikey"
                            data-testid="ai-setting-apikey"
                            type={showKey ? 'text' : 'password'}
                            autoComplete="off"
                            spellCheck={false}
                            value={activeProfile.apiKey}
                            onChange={(e) => handlePrimaryApiKeyChange(e.target.value)}
                            placeholder={
                              localEmptyKeyAllowed
                                ? isEn
                                  ? 'Optional (no key needed for local model)'
                                  : '可留空（本地模型无需密钥）'
                                : 'sk-...'
                            }
                            className={cn(getInputClassName(), 'pr-9 font-mono')}
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            aria-label={
                              showKey
                                ? isEn
                                  ? 'Hide API Key'
                                  : '隐藏 API Key'
                                : isEn
                                  ? 'Show API Key'
                                  : '显示 API Key'
                            }
                            className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            {showKey ? (
                              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                            ) : (
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                            )}
                          </button>
                        </div>
                        {!localEmptyKeyAllowed && (
                          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Tip: Create a dedicated sub-key with a monthly spend cap for browser study use.'
                              : '安全建议：新建带月度消费上限的子 Key 专供网页学习使用；密钥仅存于本机浏览器。'}
                          </p>
                        )}

                        {/* Collapsible Multi-Key Rotation Pool */}
                        <div
                          data-testid="ai-multikey-pool"
                          className="rounded-lg border border-border bg-surface-subtle/30"
                        >
                          <button
                            type="button"
                            onClick={() => setMultiKeyPoolOpen((v) => !v)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-surface-subtle/60 transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {multiKeyPoolOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              )}
                              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              <span>{isEn ? 'Multi-Key Rotation Pool' : '多 Key 轮询池'}</span>
                            </span>
                            <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                              {isEn
                                ? `${enabledKeys.length}/${totalKeysCount} enabled · auto-rotates on 401/429`
                                : `已启用 ${enabledKeys.length} / ${totalKeysCount}，401/429 自动轮换`}
                            </span>
                          </button>

                          {multiKeyPoolOpen && (
                            <div className="border-t border-border/80 px-3 py-2.5 space-y-2.5">
                              {/* Batch paste & import */}
                              <div className="space-y-1.5">
                                <textarea
                                  rows={2}
                                  spellCheck={false}
                                  data-testid="ai-multikey-batch-input"
                                  value={multiKeyInput}
                                  onChange={(e) => setMultiKeyInput(e.target.value)}
                                  placeholder={
                                    isEn
                                      ? 'Paste multiple API keys (comma or newline separated, auto-deduplicated)...'
                                      : '批量粘贴多个 API Key（支持逗号或换行分隔，自动去重）…'
                                  }
                                  className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                />
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10.5px] text-muted-foreground">
                                    {isEn
                                      ? 'Requests round-robin through enabled keys and fail over on 401/429.'
                                      : '每次请求按轮询顺序分配已启用 Key，遇 401/429 自动切换下一把。'}
                                  </span>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    data-testid="ai-multikey-import-btn"
                                    disabled={!multiKeyInput.trim()}
                                    onClick={handleImportMultiKeys}
                                    className="h-7 shrink-0 px-2.5 text-[11px]"
                                  >
                                    <Plus className="h-3 w-3" strokeWidth={1.75} />
                                    {isEn ? 'Import to Pool' : '导入至 Key 池'}
                                  </Button>
                                </div>
                              </div>

                              {/* Key Pool Entries */}
                              {(activeProfile.apiKeys ?? []).length > 0 && (
                                <div className="space-y-1.5">
                                  {activeProfile.apiKeys.map((entry) => (
                                    <div
                                      key={entry.id}
                                      data-testid={`ai-key-entry-${entry.id}`}
                                      className={cn(
                                        'flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs',
                                        entry.enabled
                                          ? 'border-border bg-surface'
                                          : 'border-border/60 bg-surface-subtle/40 opacity-65',
                                      )}
                                    >
                                      <LinearSwitch
                                        size="xs"
                                        checked={entry.enabled}
                                        onCheckedChange={(checked) =>
                                          handleToggleKeyEntry(entry.id, checked)
                                        }
                                        aria-label={
                                          isEn
                                            ? `Enable or disable ${entry.label}`
                                            : `启用或停用 ${entry.label}`
                                        }
                                      />
                                      <input
                                        type="text"
                                        value={entry.label}
                                        onChange={(e) =>
                                          handleRenameKeyEntry(entry.id, e.target.value)
                                        }
                                        aria-label={isEn ? 'Key label' : 'Key 标签'}
                                        className="h-7 w-28 rounded border border-border/80 bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                                      />
                                      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                                        {maskApiKey(entry.key)}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteKeyEntry(entry.id)}
                                        aria-label={
                                          isEn ? `Remove ${entry.label}` : `删除 ${entry.label}`
                                        }
                                        title={isEn ? 'Remove key' : '移除此 Key'}
                                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                                      >
                                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </section>
                  </>
                )}

                {/* ================= TAB 2: 模型与参数 ================= */}
                {activeTab === 'models' && (
                  <>
                    {/* Row B1: Default Model | Max Tokens (Pixel-Perfect Aligned) */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Default Model' : '默认模型 (Model)'}
                            htmlFor="ai-profile-model"
                            action={
                              <button
                                type="button"
                                onClick={() => handleAddModelToCatalog(activeProfile.model)}
                                disabled={
                                  !activeProfile.model.trim() ||
                                  (activeProfile.models ?? []).some(
                                    (m) => m.id === activeProfile.model.trim(),
                                  )
                                }
                                className="inline-flex h-5 items-center gap-0.5 rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" strokeWidth={1.75} />
                                {isEn ? 'Add to List' : '加入列表'}
                              </button>
                            }
                          />
                          <input
                            id="ai-profile-model"
                            data-testid="ai-setting-model"
                            type="text"
                            value={activeProfile.model}
                            onChange={(e) => updateActiveProfile({ model: e.target.value })}
                            placeholder="gpt-4o-mini / deepseek-chat"
                            className={cn(getInputClassName(), 'font-mono')}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Max Output Tokens' : '最大回复 Token'}
                            htmlFor="ai-profile-maxtokens"
                            action={
                              <button
                                type="button"
                                data-testid="ai-setting-maxtokens-unlimited"
                                aria-pressed={isUnlimitedMaxTokens}
                                onClick={handleToggleUnlimitedMaxTokens}
                                className={cn(
                                  'inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                                  isUnlimitedMaxTokens
                                    ? 'border-foreground/35 bg-surface-subtle text-foreground font-semibold'
                                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                                )}
                              >
                                <InfinityIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                {isEn ? 'Unlimited (-1)' : '不限 (-1)'}
                              </button>
                            }
                          />
                          <input
                            id="ai-profile-maxtokens"
                            data-testid="ai-setting-maxtokens"
                            type="number"
                            min={-1}
                            max={65536}
                            step={1}
                            value={maxTokensInput}
                            onChange={(e) => handleMaxTokensChange(e.target.value)}
                            onBlur={handleMaxTokensBlur}
                            className={cn(
                              getInputClassName(),
                              'font-mono tabular-nums',
                              isUnlimitedMaxTokens && 'bg-surface-subtle/50',
                            )}
                          />
                        </div>
                      </div>

                      {isUnlimitedMaxTokens && (
                        <div
                          data-testid="ai-setting-maxtokens-unlimited-hint"
                          className="flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle/45 px-2.5 py-1.5 text-[11px] text-muted-foreground"
                        >
                          <InfinityIcon className="h-3.5 w-3.5 shrink-0 text-foreground" strokeWidth={1.75} />
                          <span>
                            {isEn
                              ? 'Unlimited: omits max_tokens so the model uses its native output ceiling (Anthropic defaults to 8192+).'
                              : '不限制（请求时省略 max_tokens，由模型按自身上限输出；Anthropic 自动兜底 8192+）'}
                          </span>
                        </div>
                      )}

                      {/* Row B2: Context Window Override | Effective Window */}
                      {(() => {
                        const effectiveLimit = inferModelContextLimit(
                          activeProfile.model,
                          activeProfile.contextWindowOverride,
                        );
                        return (
                          <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                            <div className="space-y-1.5">
                              <FormFieldHeader
                                label={
                                  isEn
                                    ? 'Context Window Override (Tokens)'
                                    : '上下文窗口上限覆盖 (Token)'
                                }
                                htmlFor="ai-profile-context-window"
                                action={
                                  activeProfile.contextWindowOverride != null ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateActiveProfile({ contextWindowOverride: null });
                                        setContextWindowInput('');
                                      }}
                                      className="inline-flex h-5 items-center rounded px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                                    >
                                      {isEn ? 'Auto-detect' : '恢复自动推断'}
                                    </button>
                                  ) : null
                                }
                              />
                              <input
                                id="ai-profile-context-window"
                                data-testid="ai-setting-context-window-override"
                                type="number"
                                min={1024}
                                max={4000000}
                                step={1024}
                                value={contextWindowInput}
                                onChange={(e) => handleContextWindowChange(e.target.value)}
                                onBlur={handleContextWindowBlur}
                                placeholder={
                                  isEn
                                    ? 'Leave blank to auto-detect, e.g. 128000'
                                    : '留空则按模型自动推断，如 128000'
                                }
                                className={cn(getInputClassName(), 'font-mono tabular-nums')}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <FormFieldHeader
                                label={isEn ? 'Effective Window Limit' : '当前生效窗口上限'}
                              />
                              <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-border/75 bg-surface-subtle/35 px-3 text-xs">
                                <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                                  <Gauge className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                                  <span className="truncate font-medium text-foreground">
                                    {effectiveLimit.label}
                                  </span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {formatCompactTokens(effectiveLimit.limitTokens)} (
                                  {effectiveLimit.inferred
                                    ? isEn
                                      ? 'auto'
                                      : '自动推断'
                                    : isEn
                                      ? 'override'
                                      : '手动覆盖'}
                                  )
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Online Model Fetch + Grouped Collapsible Catalog */}
                      <div className="border-t border-border/80 pt-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {isEn
                              ? `Model Catalog (${(activeProfile.models ?? []).length})`
                              : `模型目录（${(activeProfile.models ?? []).length}）`}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="relative">
                              <Search
                                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                                strokeWidth={1.75}
                              />
                              <input
                                type="text"
                                value={modelSearch}
                                onChange={(e) => setModelSearch(e.target.value)}
                                placeholder={isEn ? 'Filter models...' : '筛选模型…'}
                                className="h-7 w-36 rounded-md border border-border bg-surface pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />
                            </div>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-testid="ai-fetch-models-btn"
                              onClick={() => void handleFetchModels()}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              {fetchingModels ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                                  {isEn ? 'Fetching...' : '拉取中…'}
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                                  {isEn ? 'Fetch Models' : '拉取在线模型'}
                                </>
                              )}
                            </Button>
                          </div>
                        </div>

                        {fetchModelsFeedback && (
                          <div
                            className={cn(
                              'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px]',
                              fetchModelsFeedback.ok
                                ? 'border-sem-ok/30 bg-sem-ok-soft/45 text-sem-ok'
                                : 'border-sem-core/30 bg-sem-core-soft/45 text-sem-core',
                            )}
                          >
                            {fetchModelsFeedback.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                            )}
                            <span className="min-w-0 flex-1 break-words">
                              {fetchModelsFeedback.message}
                            </span>
                          </div>
                        )}

                        {/* Quick add custom model ID */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newModelIdInput}
                            onChange={(e) => setNewModelIdInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddModelToCatalog(newModelIdInput);
                              }
                            }}
                            placeholder={
                              isEn
                                ? 'Add a custom model ID (e.g. deepseek-ai/DeepSeek-V3.2)'
                                : '手动输入模型 ID 加入目录（如 deepseek-ai/DeepSeek-V3.2）'
                            }
                            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={!newModelIdInput.trim()}
                            onClick={() => handleAddModelToCatalog(newModelIdInput)}
                            className="h-8 shrink-0 px-2.5 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Add' : '添加'}
                          </Button>
                        </div>

                        {/* Grouped Collapsible List */}
                        <div className="max-h-52 overflow-y-auto sk-scroll-pane rounded-lg border border-border bg-surface-subtle/20 divide-y divide-border/70">
                          {groupedModels.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                              {modelSearch
                                ? isEn
                                  ? 'No matching models'
                                  : '未筛选到匹配模型'
                                : isEn
                                  ? 'Catalog is empty. Click "Fetch Models" or add a model ID above.'
                                  : '目录为空，可点击「拉取在线模型」或手动添加'}
                            </div>
                          ) : (
                            groupedModels.map(([groupName, entries]) => {
                              const collapsed = Boolean(collapsedGroups[groupName]);
                              return (
                                <div key={groupName}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedGroups((prev) => ({
                                        ...prev,
                                        [groupName]: !prev[groupName],
                                      }))
                                    }
                                    className="flex w-full items-center justify-between gap-2 bg-surface-subtle/50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-foreground hover:bg-surface-subtle cursor-pointer"
                                  >
                                    <span className="inline-flex items-center gap-1">
                                      {collapsed ? (
                                        <ChevronRight className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                                      ) : (
                                        <ChevronDown className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                                      )}
                                      <span className="font-mono">{groupName}</span>
                                    </span>
                                    <span className="font-mono text-[10px] font-normal text-muted-foreground tabular-nums">
                                      {entries.length}
                                    </span>
                                  </button>

                                  {!collapsed && (
                                    <div className="divide-y divide-border/50">
                                      {entries.map((entry) => {
                                        const isCurrent = activeProfile.model.trim() === entry.id;
                                        const caps = entry.capabilities ?? [];
                                        return (
                                          <div
                                            key={entry.id}
                                            className={cn(
                                              'flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs transition-colors',
                                              isCurrent ? 'bg-surface' : 'hover:bg-surface/65',
                                            )}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => updateActiveProfile({ model: entry.id })}
                                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                            >
                                              <span
                                                className={cn(
                                                  'h-1.5 w-1.5 shrink-0 rounded-full',
                                                  isCurrent ? 'bg-primary' : 'bg-transparent',
                                                )}
                                              />
                                              <span
                                                className={cn(
                                                  'truncate font-mono text-[11.5px]',
                                                  isCurrent
                                                    ? 'font-semibold text-foreground'
                                                    : 'text-foreground/85',
                                                )}
                                                title={entry.id}
                                              >
                                                {entry.id}
                                              </span>
                                            </button>

                                            <div className="flex shrink-0 items-center gap-1">
                                              {CAPABILITY_META.map(
                                                ({ key, labelZh, labelEn, Icon }) => {
                                                  const active = caps.includes(key);
                                                  const capLabel = isEn ? labelEn : labelZh;
                                                  return (
                                                    <button
                                                      key={key}
                                                      type="button"
                                                      onClick={() =>
                                                        handleToggleModelCapability(entry.id, key)
                                                      }
                                                      title={
                                                        isEn
                                                          ? `${capLabel} (click to toggle)`
                                                          : `${capLabel}（点击切换标记）`
                                                      }
                                                      aria-pressed={active}
                                                      className={cn(
                                                        'inline-flex h-5 w-5 items-center justify-center rounded border transition-colors cursor-pointer',
                                                        active
                                                          ? 'border-foreground/30 bg-surface-subtle text-foreground'
                                                          : 'border-transparent text-muted-foreground/35 hover:border-border hover:text-muted-foreground',
                                                      )}
                                                    >
                                                      <Icon className="h-3 w-3" strokeWidth={1.75} />
                                                    </button>
                                                  );
                                                },
                                              )}
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleRemoveModelFromCatalog(entry.id)
                                                }
                                                title={isEn ? 'Remove from catalog' : '从目录移除'}
                                                aria-label={
                                                  isEn
                                                    ? `Remove model ${entry.id}`
                                                    : `移除模型 ${entry.id}`
                                                }
                                                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                                              >
                                                <X className="h-3 w-3" strokeWidth={1.75} />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Opt-in Sampling Parameters — Strict 2-Col h-9 Alignment */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {isEn
                            ? 'Sampling Parameters (opt-in)'
                            : '采样参数（默认不传，按需显式开启）'}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {isEn
                            ? 'Disabled fields are omitted to avoid reasoning-model errors'
                            : '关闭时请求省略对应字段，避免推理模型报错'}
                        </span>
                      </div>

                      {/* Row B2: Temperature | Top-P */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Temperature' : '温度 (Temperature)'}
                            htmlFor="ai-profile-temp"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.temperatureEnabled
                                    ? activeProfile.temperature.toFixed(2)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  data-testid="ai-setting-temp-toggle"
                                  checked={activeProfile.temperatureEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ temperatureEnabled: checked })
                                  }
                                  aria-label={
                                    isEn ? 'Enable custom temperature' : '启用自定义温度'
                                  }
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.temperatureEnabled ? (
                              <input
                                id="ai-profile-temp"
                                type="range"
                                min={0}
                                max={2}
                                step={0.05}
                                value={activeProfile.temperature}
                                onChange={(e) =>
                                  updateActiveProfile({ temperature: Number(e.target.value) })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default temperature (omitted)'
                                  : '使用模型默认温度（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label="Top-P"
                            htmlFor="ai-profile-topp"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.topPEnabled
                                    ? activeProfile.topP.toFixed(2)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  data-testid="ai-setting-topp-toggle"
                                  checked={activeProfile.topPEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ topPEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable custom Top-P' : '启用自定义 Top-P'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.topPEnabled ? (
                              <input
                                id="ai-profile-topp"
                                type="range"
                                min={0}
                                max={1}
                                step={0.05}
                                value={activeProfile.topP}
                                onChange={(e) =>
                                  updateActiveProfile({ topP: Number(e.target.value) })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default Top-P (omitted)'
                                  : '使用模型默认 Top-P（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Row B3: Frequency Penalty | Presence Penalty */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Frequency Penalty' : '频率惩罚 (Frequency Penalty)'}
                            htmlFor="ai-profile-freq"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.frequencyPenaltyEnabled
                                    ? activeProfile.frequencyPenalty.toFixed(1)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  checked={activeProfile.frequencyPenaltyEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ frequencyPenaltyEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable frequency penalty' : '启用频率惩罚'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.frequencyPenaltyEnabled ? (
                              <input
                                id="ai-profile-freq"
                                type="range"
                                min={-2}
                                max={2}
                                step={0.1}
                                value={activeProfile.frequencyPenalty}
                                onChange={(e) =>
                                  updateActiveProfile({
                                    frequencyPenalty: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default frequency penalty (omitted)'
                                  : '使用模型默认频率惩罚（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Presence Penalty' : '存在惩罚 (Presence Penalty)'}
                            htmlFor="ai-profile-pres"
                            action={
                              <>
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {activeProfile.presencePenaltyEnabled
                                    ? activeProfile.presencePenalty.toFixed(1)
                                    : isEn
                                      ? 'Model default'
                                      : '模型默认'}
                                </span>
                                <LinearSwitch
                                  size="xs"
                                  checked={activeProfile.presencePenaltyEnabled}
                                  onCheckedChange={(checked) =>
                                    updateActiveProfile({ presencePenaltyEnabled: checked })
                                  }
                                  aria-label={isEn ? 'Enable presence penalty' : '启用存在惩罚'}
                                />
                              </>
                            }
                          />
                          <div className="flex h-9 items-center rounded-md border border-border bg-surface-subtle/35 px-3">
                            {activeProfile.presencePenaltyEnabled ? (
                              <input
                                id="ai-profile-pres"
                                type="range"
                                min={-2}
                                max={2}
                                step={0.1}
                                value={activeProfile.presencePenalty}
                                onChange={(e) =>
                                  updateActiveProfile({
                                    presencePenalty: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-primary cursor-pointer"
                              />
                            ) : (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {isEn
                                  ? 'Use model default presence penalty (omitted)'
                                  : '使用模型默认存在惩罚（请求不传）'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* System Prompt Addon */}
                      <div className="space-y-1.5 pt-1">
                        <FormFieldHeader
                          label={isEn ? 'System Prompt Addon (optional)' : '补充系统提示词（可选）'}
                          htmlFor="ai-profile-addon"
                        />
                        <textarea
                          id="ai-profile-addon"
                          rows={2}
                          value={activeProfile.systemAddon}
                          onChange={(e) => updateActiveProfile({ systemAddon: e.target.value })}
                          placeholder={
                            isEn
                              ? 'e.g. Prefer everyday analogies for abstract formulas; keep replies concise...'
                              : '例如：优先用生活类比解释抽象公式；回答尽量控制在 300 字以内…'
                          }
                          className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                        />
                      </div>
                    </section>
                  </>
                )}

                {/* ================= TAB 3: 思考与扩展 ================= */}
                {activeTab === 'thinking' && (
                  <>
                    {/* Thinking Mode & Aligned 2-Col Thinking Budget / Reasoning Effort */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Brain className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                          {isEn ? 'Thinking Mode & Reasoning Effort' : '思考模式与推理强度'}
                        </span>
                        <div
                          role="radiogroup"
                          aria-label={isEn ? 'Thinking mode' : '思考模式'}
                          data-testid="ai-setting-thinking-mode"
                          className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                        >
                          {(
                            [
                              ['default', isEn ? 'Default' : '默认'],
                              ['enabled', isEn ? 'Enabled' : '开启思考'],
                              ['disabled', isEn ? 'Disabled' : '关闭思考'],
                            ] as Array<[AiThinkingMode, string]>
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={activeProfile.thinkingMode === mode}
                              data-testid={`ai-setting-thinking-mode-${mode}`}
                              onClick={() => updateActiveProfile({ thinkingMode: mode })}
                              className={cn(
                                'rounded-md px-2.5 py-1 text-xs transition-colors cursor-pointer whitespace-nowrap',
                                activeProfile.thinkingMode === mode
                                  ? 'bg-surface font-semibold text-foreground shadow-xs'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeProfile.thinkingMode !== 'disabled' && (
                        <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                          {/* Left Col: thinking_budget */}
                          <div
                            className={cn(
                              'space-y-1.5',
                              !supportsReasoningEffort && 'sm:col-span-2',
                            )}
                          >
                            <FormFieldHeader
                              htmlFor="ai-profile-thinking-budget"
                              label={
                                <>
                                  {isEn ? 'Thinking Budget' : '思考预算'} (
                                  <code className="font-mono text-[11px]">thinking_budget</code>)
                                </>
                              }
                            />
                            <input
                              id="ai-profile-thinking-budget"
                              data-testid="ai-setting-thinking-budget"
                              type="number"
                              min={128}
                              max={65536}
                              step={128}
                              value={thinkingBudgetInput}
                              onChange={(e) => handleThinkingBudgetChange(e.target.value)}
                              onBlur={handleThinkingBudgetBlur}
                              placeholder={
                                isEn
                                  ? 'Blank for model default (128-65536)'
                                  : '留空由模型决定（128–65536）'
                              }
                              className={cn(getInputClassName(), 'font-mono tabular-nums')}
                            />
                            <div className="flex min-h-7 flex-wrap items-center gap-1">
                              {(
                                [
                                  [null, isEn ? 'Default' : '默认'],
                                  [1024, isEn ? 'Low 1024' : '低 1024'],
                                  [4096, isEn ? 'Med 4096' : '中 4096'],
                                  [16384, isEn ? 'High 16384' : '高 16384'],
                                ] as Array<[number | null, string]>
                              ).map(([budgetVal, label]) => {
                                const selected = activeProfile.thinkingBudget === budgetVal;
                                return (
                                  <button
                                    key={label}
                                    type="button"
                                    data-testid={
                                      budgetVal == null
                                        ? 'ai-setting-thinking-budget-default'
                                        : `ai-setting-thinking-budget-${budgetVal}`
                                    }
                                    onClick={() => updateActiveProfile({ thinkingBudget: budgetVal })}
                                    className={cn(
                                      'h-6 rounded-md border px-2 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                                      selected
                                        ? 'border-foreground/35 bg-surface-subtle font-semibold text-foreground'
                                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[11px] leading-4 text-muted-foreground">
                              {isEn
                                ? 'Supported by SiliconFlow DeepSeek, Gemini, and Anthropic Claude.'
                                : '适配硅基流动 DeepSeek 1214 / V3.2、Gemini 与 Anthropic Claude。'}
                            </p>
                          </div>

                          {/* Right Col: reasoning_effort */}
                          {supportsReasoningEffort && (
                            <div className="space-y-1.5">
                              <FormFieldHeader
                                htmlFor="ai-profile-reasoning-effort"
                                label={
                                  <>
                                    {isEn ? 'Reasoning Effort' : '推理强度'} (
                                    <code className="font-mono text-[11px]">reasoning_effort</code>)
                                  </>
                                }
                              />
                              <select
                                id="ai-profile-reasoning-effort"
                                data-testid="ai-setting-reasoning-effort"
                                value={activeProfile.reasoningEffort}
                                onChange={(e) =>
                                  updateActiveProfile({
                                    reasoningEffort: e.target.value as AiReasoningEffort,
                                  })
                                }
                                className={cn(getInputClassName(), 'font-mono')}
                              >
                                {REASONING_EFFORT_OPTIONS.map((opt) => (
                                  <option key={opt.value || 'default'} value={opt.value}>
                                    {isEn ? opt.labelEn : opt.labelZh}
                                  </option>
                                ))}
                              </select>
                              <div className="flex h-7 items-center rounded-md border border-border/75 bg-surface-subtle/35 px-2.5 text-[11px] text-muted-foreground">
                                {activeProfile.reasoningEffort ? (
                                  <span>
                                    {isEn ? 'Active tier: ' : '当前挡位：'}
                                    <code className="font-mono font-semibold text-foreground">
                                      {activeProfile.reasoningEffort}
                                    </code>
                                    {isEn ? ' (sent with request)' : '（随请求发送）'}
                                  </span>
                                ) : (
                                  <span>
                                    {isEn
                                      ? 'Active tier: default (omits reasoning_effort)'
                                      : '当前挡位：默认（请求不传 reasoning_effort）'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] leading-4 text-muted-foreground">
                                {isEn
                                  ? 'For OpenAI o-series / GPT-5 and compatible gateways supporting reasoning_effort.'
                                  : '适配 OpenAI o 系列 / GPT-5 与支持 reasoning_effort 的兼容网关。'}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {/* Prompt Caching & Usage Telemetry */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Zap className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                        <span>
                          {isEn ? 'Prompt Prefix Caching & Usage Telemetry' : '提示词前缀缓存与用量实采'}
                        </span>
                      </div>

                      {activeProfile.provider === 'anthropic' ? (
                        <div className="flex items-start justify-between gap-3 pt-0.5">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <label
                              htmlFor="ai-setting-anthropic-cache"
                              className="block text-xs font-medium text-foreground cursor-pointer"
                            >
                              {isEn
                                ? 'Enable Anthropic Explicit Prompt Caching (cache_control: ephemeral)'
                                : '启用 Anthropic 显式提示词缓存 (cache_control: ephemeral)'}
                            </label>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              {isEn ? (
                                <>
                                  Attaches{' '}
                                  <code className="font-mono">cache_control: ephemeral</code> to
                                  static system prompts and stable history prefixes, and reads{' '}
                                  <code className="font-mono">cache_read_input_tokens</code>.
                                </>
                              ) : (
                                <>
                                  开启后将在静态系统提示与稳定历史前缀附加{' '}
                                  <code className="font-mono">cache_control: ephemeral</code>，并解析{' '}
                                  <code className="font-mono">cache_read_input_tokens</code>。
                                </>
                              )}
                            </p>
                          </div>
                          <LinearSwitch
                            id="ai-setting-anthropic-cache"
                            size="sm"
                            data-testid="ai-setting-anthropic-prompt-cache"
                            checked={Boolean(activeProfile.enableAnthropicPromptCache)}
                            onCheckedChange={(checked) =>
                              updateActiveProfile({ enableAnthropicPromptCache: checked })
                            }
                            aria-label={
                              isEn
                                ? 'Enable Anthropic explicit prompt caching'
                                : '启用 Anthropic 显式提示词缓存'
                            }
                          />
                        </div>
                      ) : activeProfile.provider === 'gemini' ? (
                        <p
                          data-testid="ai-setting-cache-helper-note"
                          className="rounded-md border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
                        >
                          {isEn ? (
                            <>
                              Google Gemini streams automatically report{' '}
                              <code className="font-mono">
                                usageMetadata.cachedContentTokenCount
                              </code>{' '}
                              into the context monitor with no extra configuration.
                            </>
                          ) : (
                            <>
                              Google Gemini 流式响应将自动解析{' '}
                              <code className="font-mono">
                                usageMetadata.cachedContentTokenCount
                              </code>{' '}
                              并计入上下文监控面板，无需额外手动参数。
                            </>
                          )}
                        </p>
                      ) : (
                        <p
                          data-testid="ai-setting-cache-helper-note"
                          className="rounded-md border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
                        >
                          {isEn ? (
                            <>
                              OpenAI-compatible endpoints automatically enable{' '}
                              <code className="font-mono">stream_options.include_usage</code> for
                              real token and cache-hit telemetry (auto-strips on HTTP 400 for legacy
                              gateways).
                            </>
                          ) : (
                            <>
                              OpenAI / DeepSeek / SiliconFlow 兼容接口已默认启用{' '}
                              <code className="font-mono">stream_options.include_usage</code>{' '}
                              实采真实 Token 与缓存命中率（若旧网关返回 HTTP 400 将自动剥离自愈）；SiliconFlow DeepSeek 前缀缓存默认自动生效，无需额外参数。
                            </>
                          )}
                        </p>
                      )}
                    </section>

                    {/* Custom Headers JSON */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2">
                      <FormFieldHeader
                        label={
                          <span className="inline-flex items-center gap-1.5">
                            <Code2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span>
                              {isEn ? 'Custom HTTP Headers' : '自定义 HTTP 请求头'} (
                              <code className="font-mono text-[11px]">customHeaders</code> JSON)
                            </span>
                          </span>
                        }
                        htmlFor="ai-profile-custom-headers"
                        action={
                          activeProfile.customHeadersJson.trim() ? (
                            <Badge variant={customHeadersValidation.ok ? 'default' : 'core'}>
                              {customHeadersValidation.ok
                                ? isEn
                                  ? 'Configured'
                                  : '已配置'
                                : isEn
                                  ? 'Invalid JSON'
                                  : 'JSON 语法错误'}
                            </Badge>
                          ) : null
                        }
                      />
                      <textarea
                        id="ai-profile-custom-headers"
                        data-testid="ai-setting-custom-headers"
                        rows={3}
                        spellCheck={false}
                        value={activeProfile.customHeadersJson}
                        onChange={(e) =>
                          updateActiveProfile({ customHeadersJson: e.target.value })
                        }
                        placeholder='{"X-Title": "ScholarKit"}'
                        className={cn(
                          'w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none',
                          !customHeadersValidation.ok
                            ? 'border-sem-core focus:border-sem-core'
                            : 'border-border focus:border-primary',
                        )}
                      />
                      {!customHeadersValidation.ok && (
                        <p
                          data-testid="ai-setting-custom-headers-error"
                          className="text-[11px] text-sem-core"
                        >
                          {customHeadersValidation.error}
                        </p>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        {isEn ? (
                          <>
                            Useful for OpenRouter (<code className="font-mono">X-Title</code>) or
                            gateway auth headers; restricted headers like{' '}
                            <code className="font-mono">Host</code> /{' '}
                            <code className="font-mono">Cookie</code> are blocked automatically.
                          </>
                        ) : (
                          <>
                            适用于 OpenRouter (<code className="font-mono">X-Title</code>) 或企业网关鉴权头；出于安全限制自动禁止覆盖{' '}
                            <code className="font-mono">Host</code> /{' '}
                            <code className="font-mono">Cookie</code> 等敏感头。
                          </>
                        )}
                      </p>
                    </section>

                    {/* Extra Body JSON */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2">
                      <FormFieldHeader
                        label={
                          <span className="inline-flex items-center gap-1.5">
                            <Code2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span>
                              {isEn ? 'Extra Request Body' : '自定义请求体参数'} (
                              <code className="font-mono text-[11px]">extra_body</code> JSON)
                            </span>
                          </span>
                        }
                        htmlFor="ai-profile-extrabody"
                        action={
                          activeProfile.extraBodyJson.trim() ? (
                            <Badge variant={extraBodyValidation.ok ? 'default' : 'core'}>
                              {extraBodyValidation.ok
                                ? isEn
                                  ? 'Configured'
                                  : '已配置'
                                : isEn
                                  ? 'Invalid JSON'
                                  : 'JSON 语法错误'}
                            </Badge>
                          ) : null
                        }
                      />
                      <textarea
                        id="ai-profile-extrabody"
                        data-testid="ai-setting-extrabody"
                        rows={3}
                        spellCheck={false}
                        value={activeProfile.extraBodyJson}
                        onChange={(e) => updateActiveProfile({ extraBodyJson: e.target.value })}
                        placeholder='{"seed": 42}'
                        className={cn(
                          'w-full resize-y rounded-md border bg-surface px-2.5 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none',
                          !extraBodyValidation.ok
                            ? 'border-sem-core focus:border-sem-core'
                            : 'border-border focus:border-primary',
                        )}
                      />
                      {!extraBodyValidation.ok && (
                        <p
                          data-testid="ai-setting-extrabody-error"
                          className="text-[11px] text-sem-core"
                        >
                          {extraBodyValidation.error}
                        </p>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        {isEn ? (
                          <>
                            Shallow-merged into the JSON request body while protecting{' '}
                            <code className="font-mono">messages</code> /{' '}
                            <code className="font-mono">contents</code> /{' '}
                            <code className="font-mono">input</code> /{' '}
                            <code className="font-mono">stream</code>.
                          </>
                        ) : (
                          <>
                            合法 JSON 对象将浅合并进请求体（自动保护{' '}
                            <code className="font-mono">messages</code> /{' '}
                            <code className="font-mono">contents</code> /{' '}
                            <code className="font-mono">input</code> /{' '}
                            <code className="font-mono">stream</code> 不被覆盖）。
                          </>
                        )}
                      </p>
                    </section>
                  </>
                )}

                {/* ================= TAB 4: 传输与隐私 ================= */}
                {activeTab === 'transport' && (
                  <>
                    {/* Transport Reliability & Fallback Strategy */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3.5">
                      <span className="block text-xs font-semibold text-foreground">
                        {isEn ? 'Transport Reliability & Failover' : '传输可靠性与故障降级'}
                      </span>

                      {/* Row T1: Stream Enabled | Timeout Sec */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Streaming Output (SSE)' : '流式输出 (SSE Stream)'}
                          />
                          <div className="flex h-9 items-center justify-between rounded-md border border-border bg-surface-subtle/35 px-3">
                            <span className="text-xs text-foreground">
                              {activeProfile.streamEnabled
                                ? isEn
                                  ? 'Token-by-token stream (recommended)'
                                  : '逐字流式返回（推荐）'
                                : isEn
                                  ? 'Wait for full JSON response'
                                  : '等待完整 JSON 返回'}
                            </span>
                            <LinearSwitch
                              size="sm"
                              data-testid="ai-setting-stream-enabled"
                              checked={activeProfile.streamEnabled}
                              onCheckedChange={(checked) =>
                                updateActiveProfile({ streamEnabled: checked })
                              }
                              aria-label={isEn ? 'Enable streaming output' : '开启流式输出'}
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Request Timeout (sec, 10-180)' : '请求超时 (秒，10–180)'
                            }
                            htmlFor="ai-profile-timeout"
                          />
                          <input
                            id="ai-profile-timeout"
                            data-testid="ai-setting-timeout"
                            type="number"
                            min={10}
                            max={180}
                            step={5}
                            value={timeoutSecInput}
                            onChange={(e) => handleTimeoutSecChange(e.target.value)}
                            onBlur={handleTimeoutSecBlur}
                            className={cn(getInputClassName(), 'font-mono tabular-nums')}
                          />
                        </div>
                      </div>

                      {/* Row T2: Retry Count | Fallback Hint */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Pre-First-Token Auto Retries' : '首字前自动重试次数'
                            }
                            htmlFor="ai-profile-retry"
                          />
                          <select
                            id="ai-profile-retry"
                            data-testid="ai-setting-retry"
                            value={String(activeProfile.retryCount)}
                            onChange={(e) =>
                              updateActiveProfile({ retryCount: Number(e.target.value) })
                            }
                            className={getInputClassName()}
                          >
                            <option value="0">{isEn ? '0 (no retry)' : '0 次（不重试）'}</option>
                            <option value="1">{isEn ? '1 retry' : '1 次'}</option>
                            <option value="2">
                              {isEn ? '2 retries (recommended)' : '2 次（推荐）'}
                            </option>
                            <option value="3">{isEn ? '3 retries' : '3 次'}</option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Failover Safety Guard' : '容错保护机制'}
                          />
                          <div className="flex h-9 items-center rounded-md border border-border/75 bg-surface-subtle/35 px-3 text-[11px] text-muted-foreground">
                            {isEn
                              ? 'Retries and rotations only happen before the first token arrives.'
                              : '仅在尚未输出首字时重试/轮换，已输出内容绝不重复覆写。'}
                          </div>
                        </div>
                      </div>

                      {/* Row T3: Fallback Profile | Fallback Model */}
                      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Fallback Profile' : '故障降级备用渠道'}
                            htmlFor="ai-profile-fallback-profile"
                          />
                          <select
                            id="ai-profile-fallback-profile"
                            data-testid="ai-setting-fallback-profile"
                            value={activeProfile.fallbackProfileId ?? ''}
                            onChange={(e) =>
                              updateActiveProfile({
                                fallbackProfileId: e.target.value || null,
                              })
                            }
                            className={getInputClassName()}
                          >
                            <option value="">
                              {isEn ? 'Disabled (no cross-profile failover)' : '不启用跨渠道降级'}
                            </option>
                            {otherProfiles.map((p) => (
                              <option key={p.id} value={p.id}>
                                {isEn ? `${p.name} (${p.model})` : `${p.name}（${p.model}）`}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={
                              isEn ? 'Same-Profile Fallback Model (optional)' : '同渠道备用模型（可选）'
                            }
                            htmlFor="ai-profile-fallback-model"
                          />
                          <input
                            id="ai-profile-fallback-model"
                            data-testid="ai-setting-fallback-model"
                            type="text"
                            value={activeProfile.fallbackModel ?? ''}
                            onChange={(e) =>
                              updateActiveProfile({
                                fallbackModel: e.target.value.trim() ? e.target.value : null,
                              })
                            }
                            placeholder={
                              isEn
                                ? 'e.g. gpt-4o-mini (used if primary model fails)'
                                : '例如：gpt-4o-mini（主渠道失败时降级）'
                            }
                            className={cn(getInputClassName(), 'font-mono')}
                          />
                        </div>
                      </div>
                    </section>

                    {/* Context Depth & Personal Memory */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Layers className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                          {isEn ? 'Context Depth' : '上下文深度'}
                        </span>
                        <div
                          role="radiogroup"
                          aria-label={isEn ? 'Context depth' : '上下文深度'}
                          data-testid="ai-setting-context-depth"
                          className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                        >
                          {(
                            [
                              ['compact', isEn ? 'Compact 5k' : '精简 5k'],
                              ['standard', isEn ? 'Standard 9.5k' : '标准 9.5k'],
                              ['deep', isEn ? 'Deep 15.5k' : '深度 15.5k'],
                            ] as Array<[AiContextDepth, string]>
                          ).map(([depth, label]) => (
                            <button
                              key={depth}
                              type="button"
                              role="radio"
                              aria-checked={draft.contextDepth === depth}
                              data-testid={`ai-setting-context-depth-${depth}`}
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, contextDepth: depth }))
                              }
                              className={cn(
                                'rounded-md px-2.5 py-1 text-xs transition-colors cursor-pointer whitespace-nowrap',
                                draft.contextDepth === depth
                                  ? 'bg-surface font-semibold text-foreground shadow-xs'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'Controls per-turn course RAG budget and multi-turn history window; already-delivered concepts are automatically deduplicated.'
                          : '控制每轮注入的课程笔记 RAG 预算与多轮历史窗口长度；已发送知识点会自动启用窗口增量去重。'}
                      </p>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Bookmark className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn ? 'Auto-Inject Personal Memory Bank' : '自动注入个人记忆库'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Includes concept annotations and enabled personal memory cards, and auto-cools misconceptions once mastered at Lv4+ with no unresolved errors.'
                              : '结合知识点批注与已启用的个人记忆卡，并在关联知识点达 Lv4+ 且无未攻克错题时自动冷却易错记忆。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-personal-memory"
                          checked={draft.enablePersonalMemory}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, enablePersonalMemory: checked }))
                          }
                          aria-label={
                            isEn ? 'Auto-inject personal memory bank' : '自动注入个人记忆库'
                          }
                        />
                      </div>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Minimize2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn
                              ? 'Auto-Compact Context at 85% Usage'
                              : '上下文达 85% 自动结构化压缩'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Automatically creates a reversible structured anchor at 85% budget (falling back to 0-token local compaction on timeout). Off by default with a gentle 75% banner.'
                              : '开启后，当发送前上下文占用达到 85% 时自动生成可撤销的结构化锚点（超时或异常自动降级 0 Token 本地压缩），默认关闭并在 75% 温和提醒。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-auto-compact"
                          checked={Boolean(draft.autoCompactEnabled)}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, autoCompactEnabled: checked }))
                          }
                          aria-label={
                            isEn
                              ? 'Auto-compact context at 85% usage'
                              : '上下文达 85% 自动结构化压缩'
                          }
                        />
                      </div>

                      <div className="flex items-start justify-between gap-3 border-t border-border/75 pt-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            {isEn
                              ? 'Auto-Log Weaknesses & Boost FSRS on Repeated Questions'
                              : 'AI 发现误区/高频追问时自动加入薄弱本并提权 FSRS'}
                          </div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {isEn
                              ? 'Off by default (shows a confirmation strip instead). When enabled, automatically adds repeated-ask concepts to Weaknesses and boosts FSRS priority with one-click undo.'
                              : '默认关闭（仅在卡壳或提炼误区时弹出可勾选确认条）；开启后将自动写入薄弱知识点本并提升 FSRS 复习优先级，且仍支持一键撤销且不降低熟练度。'}
                          </p>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-setting-auto-weakness"
                          checked={Boolean(draft.autoAddWeaknessFromAi)}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({ ...prev, autoAddWeaknessFromAi: checked }))
                          }
                          aria-label={
                            isEn
                              ? 'Auto-log weaknesses and boost FSRS on repeated questions'
                              : 'AI 发现误区或高频追问时自动加入薄弱本并提权 FSRS'
                          }
                        />
                      </div>

                      {/* Track B Auto-Memory Distillation + Staging vs Auto-Safe Exit Mode */}
                      <div className="space-y-2.5 border-t border-border/75 pt-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <Sparkles className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                              {isEn
                                ? 'Session-Boundary Auto Memory Distillation (Track B)'
                                : '会话边界自动提炼长期学习记忆（Track B）'}
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              {isEn
                                ? 'Runs secret/PII firewall, user-quote verification, Jaccard deduplication, and slot-conflict checks when switching away from a >=4-message chat.'
                                : '切换或新建会话时自动对达标对话执行「密钥/PII 防火墙 → 原话引文验真 → 去重 → 偏好槽位覆盖」硬管道提炼。'}
                            </p>
                          </div>
                          <LinearSwitch
                            size="sm"
                            data-testid="ai-setting-auto-distill-enabled"
                            checked={draft.autoDistillEnabled !== false}
                            onCheckedChange={(checked) =>
                              setDraft((prev) => ({ ...prev, autoDistillEnabled: checked }))
                            }
                            aria-label={
                              isEn
                                ? 'Enable session-boundary auto memory distillation'
                                : '启用会话边界自动记忆提炼'
                            }
                          />
                        </div>

                        {draft.autoDistillEnabled !== false && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/50 px-3 py-2">
                            <span className="text-[11px] font-medium text-foreground">
                              {isEn ? 'Auto-Distill Save Policy' : '自动提炼落库方式'}
                            </span>
                            <div
                              role="radiogroup"
                              aria-label={isEn ? 'Auto-distill save policy' : '自动提炼落库方式'}
                              className="inline-flex rounded-md border border-border bg-surface p-0.5 text-[11px]"
                            >
                              {(
                                [
                                  [
                                    'staging',
                                    isEn ? 'Staging Inbox (1-Click Confirm)' : '候选收件箱确认（默认）',
                                  ],
                                  [
                                    'auto_safe',
                                    isEn ? 'Auto-Safe Save (Unpinned)' : '免审批安全自动入库',
                                  ],
                                ] as const
                              ).map(([mode, label]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  role="radio"
                                  aria-checked={(draft.autoDistillMemoryMode ?? 'staging') === mode}
                                  data-testid={`ai-distill-mode-${mode}`}
                                  onClick={() =>
                                    setDraft((prev) => ({ ...prev, autoDistillMemoryMode: mode }))
                                  }
                                  className={cn(
                                    'rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
                                    (draft.autoDistillMemoryMode ?? 'staging') === mode
                                      ? 'bg-primary font-semibold text-primary-foreground'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Storage Mode & Privacy Guarantee */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <ShieldCheck className="h-4 w-4 text-sem-ok" strokeWidth={1.75} />
                          {isEn ? 'Key Storage & Privacy Isolation' : '密钥保存位置与隐私隔离'}
                        </span>
                        <div
                          role="radiogroup"
                          aria-label={isEn ? 'API key storage mode' : 'API Key 存储方式'}
                          className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                        >
                          {(
                            [
                              ['local', isEn ? 'Persistent (localStorage)' : '持久保存 (localStorage)'],
                              [
                                'session',
                                isEn ? 'This Tab Only (sessionStorage)' : '仅当前标签页 (sessionStorage)',
                              ],
                            ] as Array<[AiStorageMode, string]>
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={draft.storageMode === mode}
                              data-testid={`ai-storage-${mode}`}
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, storageMode: mode }))
                              }
                              className={cn(
                                'rounded-md px-2.5 py-1 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                                draft.storageMode === mode
                                  ? 'bg-surface font-semibold text-foreground shadow-xs'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'API keys stay strictly in browser storage and are stripped from JSON progress backups. Switching storage modes immediately clears the other store.'
                          : 'API Key 仅存本机浏览器，导出进度备份时自动剔除；切换保存位置时会立即清除另一存储区中的旧副本。'}
                      </p>

                      {/* 1-Click Public Computer Mode toggle */}
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface-subtle/45 px-3 py-2">
                        <div>
                          <div className="text-xs font-medium text-foreground">
                            {isEn ? 'Public Computer Mode' : '公用电脑模式（关闭网页自动清空 Key）'}
                          </div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {isEn
                              ? 'Stores keys strictly in sessionStorage so closing the tab wipes all credentials.'
                              : '一键切换为仅当前标签页内存会话存储，离开关闭网页即刻清除密钥。'}
                          </div>
                        </div>
                        <LinearSwitch
                          size="sm"
                          data-testid="ai-public-computer-mode-switch"
                          checked={draft.storageMode === 'session'}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({
                              ...prev,
                              storageMode: checked ? 'session' : 'local',
                            }))
                          }
                          aria-label={isEn ? 'Public computer mode' : '公用电脑模式'}
                        />
                      </div>
                    </section>

                    {/* Optional Local WebCrypto AES-GCM Passphrase Vault */}
                    <section
                      data-testid="ai-vault-section"
                      className="rounded-xl border border-border bg-surface p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          {vaultLocked ? (
                            <Lock className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                          )}
                          <span>
                            {isEn
                              ? 'Local Passphrase Vault (WebCrypto AES-256-GCM)'
                              : '本地口令加密保险箱（WebCrypto PBKDF2 + AES-GCM）'}
                          </span>
                        </div>
                        <Badge variant={vaultLocked ? 'warn' : draft.vaultEncrypted ? 'ok' : 'neutral'}>
                          {vaultLocked
                            ? isEn
                              ? 'Locked'
                              : '已上锁（待解锁）'
                            : draft.vaultEncrypted
                              ? isEn
                                ? 'Encrypted & Unlocked'
                                : '已加密保护'
                              : isEn
                                ? 'Off (Standard)'
                                : '未开启（默认开箱即用）'}
                        </Badge>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'Optional defense-in-depth: encrypts all stored API keys with PBKDF2 (150k iters) + AES-256-GCM before writing to Web Storage. Your passphrase stays strictly in tab memory and is never persisted.'
                          : '可选纵深防护：使用浏览器原生 PBKDF2（15 万次迭代）+ AES-256-GCM 将全部密钥加密成密文再落盘，口令永不存储，关闭标签页即销毁明文内存。'}
                      </p>

                      {vaultLocked ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="password"
                            data-testid="ai-vault-unlock-input"
                            value={vaultPassphrase}
                            onChange={(e) => setVaultPassphrase(e.target.value)}
                            placeholder={isEn ? 'Enter vault passphrase...' : '输入保险箱口令解锁…'}
                            className={cn(getInputClassName(), 'max-w-[240px]')}
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            data-testid="ai-vault-unlock-btn"
                            disabled={vaultBusy || vaultPassphrase.length < 4}
                            onClick={async () => {
                              setVaultBusy(true);
                              setVaultFeedback(null);
                              const res = await unlockAiVault(vaultPassphrase);
                              setVaultBusy(false);
                              if (res.ok) {
                                setDraft(res.config);
                                setVaultPassphrase('');
                                setVaultTick((n) => n + 1);
                                setVaultFeedback({
                                  ok: true,
                                  msg: isEn ? 'Vault unlocked in memory.' : '保险箱已解锁，密钥仅驻留当前页面内存。',
                                });
                              } else {
                                setVaultFeedback({
                                  ok: false,
                                  msg: isEn ? 'Incorrect passphrase.' : '口令不正确，无法解密。',
                                });
                              }
                            }}
                          >
                            <Unlock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Unlock Vault' : '解锁保险箱'}
                          </Button>
                        </div>
                      ) : draft.vaultEncrypted && vaultUnlocked ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            data-testid="ai-vault-lock-btn"
                            onClick={() => {
                              lockAiVaultInMemory();
                              setDraft(loadAiConfig());
                              setShowKey(false);
                              setVaultTick((n) => n + 1);
                              setVaultFeedback({
                                ok: true,
                                msg: isEn ? 'Locked in memory.' : '已立即清空内存明文并上锁。',
                              });
                            }}
                          >
                            <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Lock Now' : '立即上锁'}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={vaultBusy}
                            onClick={async () => {
                              setVaultBusy(true);
                              const plain = await disableAiVaultEncryption();
                              setDraft(plain);
                              setVaultBusy(false);
                              setVaultTick((n) => n + 1);
                              setVaultFeedback({
                                ok: true,
                                msg: isEn ? 'Vault encryption disabled.' : '已关闭本地口令加密。',
                              });
                            }}
                          >
                            {isEn ? 'Disable Vault Encryption' : '关闭加密保护'}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="password"
                            data-testid="ai-vault-new-passphrase"
                            value={vaultPassphrase}
                            onChange={(e) => setVaultPassphrase(e.target.value)}
                            placeholder={isEn ? 'Set passphrase (min 4 chars)' : '设置主口令（至少 4 位）'}
                            className={cn(getInputClassName(), 'max-w-[190px]')}
                          />
                          <input
                            type="password"
                            data-testid="ai-vault-confirm-passphrase"
                            value={vaultPassphraseConfirm}
                            onChange={(e) => setVaultPassphraseConfirm(e.target.value)}
                            placeholder={isEn ? 'Confirm passphrase' : '确认主口令'}
                            className={cn(getInputClassName(), 'max-w-[170px]')}
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            data-testid="ai-vault-enable-btn"
                            disabled={
                              vaultBusy ||
                              vaultPassphrase.length < 4 ||
                              vaultPassphrase !== vaultPassphraseConfirm
                            }
                            onClick={async () => {
                              setVaultBusy(true);
                              setVaultFeedback(null);
                              try {
                                const enc = await enableAiVaultEncryption(vaultPassphrase, draft);
                                setDraft(enc);
                                setVaultPassphrase('');
                                setVaultPassphraseConfirm('');
                                setVaultTick((n) => n + 1);
                                setVaultFeedback({
                                  ok: true,
                                  msg: isEn
                                    ? 'All API keys are now encrypted with AES-256-GCM in Web Storage.'
                                    : '已启用 AES-256-GCM 加密，硬盘 Web Storage 中不再保存明文 Key。',
                                });
                              } catch (err) {
                                setVaultFeedback({
                                  ok: false,
                                  msg: err instanceof Error ? err.message : String(err),
                                });
                              } finally {
                                setVaultBusy(false);
                              }
                            }}
                          >
                            <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {isEn ? 'Encrypt & Protect Keys' : '加密保存 API Key'}
                          </Button>
                        </div>
                      )}

                      {vaultFeedback && (
                        <div
                          className={cn(
                            'rounded-lg border px-2.5 py-1.5 text-[11px]',
                            vaultFeedback.ok
                              ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                              : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                          )}
                        >
                          {vaultFeedback.msg}
                        </div>
                      )}
                    </section>

                    {/* Optional Same-Origin CORS Proxy */}
                    <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Server className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                          <span className="text-xs font-semibold text-foreground">
                            {isEn ? 'Optional Same-Origin CORS Proxy' : '可选同源 CORS 代理'}
                          </span>
                          {!httpOrigin ? (
                            <Badge variant="neutral">
                              {isEn ? 'Disabled in file:// offline mode' : 'file:// 离线模式已禁用'}
                            </Badge>
                          ) : proxyHealth === 'probing' ? (
                            <Badge variant="neutral">
                              {isEn ? 'Probing...' : '探测中…'}
                            </Badge>
                          ) : proxyHealth === 'available' ? (
                            <Badge variant="ok" data-testid="ai-proxy-available">
                              <Radio className="h-2.5 w-2.5" strokeWidth={1.75} />
                              {isEn ? 'Site proxy available' : '当前站点代理可用'}
                            </Badge>
                          ) : (
                            <Badge variant="neutral">
                              {isEn ? 'No same-origin proxy detected' : '未检测到同源代理'}
                            </Badge>
                          )}
                        </div>

                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            {isEn ? 'Route via proxy' : '通过同源代理转发'}
                          </span>
                          <LinearSwitch
                            size="sm"
                            disabled={!httpOrigin}
                            checked={httpOrigin && draft.useCorsProxy}
                            onCheckedChange={(checked) =>
                              setDraft((prev) => ({ ...prev, useCorsProxy: checked }))
                            }
                            aria-label={isEn ? 'Route via same-origin proxy' : '通过同源代理转发'}
                          />
                        </div>
                      </div>

                      {httpOrigin && draft.useCorsProxy && (
                        <div className="space-y-1.5">
                          <FormFieldHeader
                            label={isEn ? 'Proxy Endpoint Path' : '代理端点路径'}
                            htmlFor="ai-cors-proxy-url"
                          />
                          <input
                            id="ai-cors-proxy-url"
                            type="text"
                            value={draft.corsProxyUrl}
                            onChange={(e) => {
                              clearTestFeedback();
                              setDraft((prev) => ({ ...prev, corsProxyUrl: e.target.value }));
                            }}
                            placeholder={DEFAULT_CORS_PROXY_URL}
                            className={cn(
                              getInputClassName(!proxyUrlValidation.ok),
                              'font-mono',
                            )}
                          />
                          {!proxyUrlValidation.ok && (
                            <p className="text-[11px] text-sem-core">
                              {proxyUrlValidation.error}
                            </p>
                          )}
                        </div>
                      )}

                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {isEn
                          ? 'Enable on hosted sites with a same-origin proxy when a provider blocks browser CORS; offline single-file bundles connect directly to CORS-enabled or local endpoints.'
                          : '若目标服务商未开放浏览器 CORS 跨域头，可在已部署同源代理的站点启用此项；离线单文件模式仅支持允许直连的接口或本地服务。'}
                      </p>
                    </section>
                  </>
                )}

                {activeTab === 'media_rag' && (
                  <AiMediaEmbeddingSettingsTab draft={draft} setDraft={setDraft} />
                )}

                {/* Multi-Key Connectivity Health Check Result Box */}
                {(healthSummary || testErrorBanner) && (
                  <section
                    data-testid="ai-test-result"
                    className={cn(
                      'rounded-xl border p-3.5 text-xs space-y-2',
                      testErrorBanner || healthSummary?.status === 'failed'
                        ? 'border-sem-core/40 bg-sem-core-soft/45 text-foreground'
                        : healthSummary?.status === 'partial'
                          ? 'border-sem-warn/40 bg-sem-warn-soft/45 text-foreground'
                          : 'border-sem-ok/40 bg-sem-ok-soft/45 text-foreground',
                    )}
                  >
                    {testErrorBanner ? (
                      <div className="flex items-start gap-2 text-sem-core">
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                        <span className="leading-relaxed">{testErrorBanner}</span>
                      </div>
                    ) : healthSummary ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5 font-semibold">
                            {healthSummary.status === 'ok' ? (
                              <CheckCircle2 className="h-4 w-4 text-sem-ok" strokeWidth={1.75} />
                            ) : healthSummary.status === 'partial' ? (
                              <AlertTriangle className="h-4 w-4 text-sem-warn" strokeWidth={1.75} />
                            ) : (
                              <XCircle className="h-4 w-4 text-sem-core" strokeWidth={1.75} />
                            )}
                            <span>
                              {healthSummary.status === 'ok'
                                ? isEn
                                  ? 'Connection Verified'
                                  : '连通性检测通过'
                                : healthSummary.status === 'partial'
                                  ? isEn
                                    ? 'Some Keys Available'
                                    : '部分 Key 可用'
                                  : isEn
                                    ? 'Connection Check Failed'
                                    : '连通性检测失败'}
                              {isEn
                                ? ` (${healthSummary.passedCount}/${healthSummary.totalCount})`
                                : `（${healthSummary.passedCount}/${healthSummary.totalCount}）`}
                            </span>
                          </div>
                          {healthSummary.minLatencyMs !== null && (
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                              {isEn
                                ? `Fastest ${healthSummary.minLatencyMs} ms`
                                : `最快 ${healthSummary.minLatencyMs} ms`}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          {healthSummary.results.map((item) => {
                            const poolEntry = (activeProfile.apiKeys ?? []).find(
                              (e) => e.id === item.keyId,
                            );
                            return (
                              <div
                                key={item.keyId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-surface/90 px-2.5 py-1.5"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={cn(
                                        'h-1.5 w-1.5 shrink-0 rounded-full',
                                        item.ok ? 'bg-sem-ok' : 'bg-sem-core',
                                      )}
                                    />
                                    <span className="font-medium text-foreground">
                                      {item.label}
                                    </span>
                                    <code className="font-mono text-[10.5px] text-muted-foreground">
                                      {item.masked}
                                    </code>
                                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                      {item.latencyMs} ms
                                    </span>
                                    {!item.ok && item.category && (
                                      <Badge variant="core">{item.category}</Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground break-words">
                                    {item.message}
                                  </p>
                                </div>

                                {poolEntry && (
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span className="text-[10.5px] text-muted-foreground">
                                      {poolEntry.enabled
                                        ? isEn
                                          ? 'Enabled'
                                          : '启用'
                                        : isEn
                                          ? 'Disabled'
                                          : '已停用'}
                                    </span>
                                    <LinearSwitch
                                      size="xs"
                                      checked={poolEntry.enabled}
                                      onCheckedChange={(checked) =>
                                        handleToggleKeyEntry(poolEntry.id, checked)
                                      }
                                      aria-label={
                                        isEn
                                          ? `Toggle ${item.label} status`
                                          : `切换 ${item.label} 启用状态`
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : null}
                  </section>
                )}
              </div>
            </div>
          </div>

          {/* Strict Single Primary CTA Footer */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-subtle/25 px-5 py-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="ai-test-connection-btn"
                onClick={() => void handleTestConnection()}
              >
                {testing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    {isEn ? 'Stop Test' : '停止测试'}
                  </>
                ) : isEn ? (
                  'Test Connection'
                ) : (
                  '测试连通性'
                )}
              </Button>
              {(() => {
                const matchedPreset = AI_PRESET_TEMPLATES.find(
                  (t) =>
                    t.provider === activeProfile.provider &&
                    t.baseUrl.replace(/\/+$/, '') ===
                      activeProfile.baseUrl.replace(/\/+$/, '') &&
                    t.docsUrl,
                );
                if (!matchedPreset?.docsUrl) return null;
                return (
                  <a
                    href={matchedPreset.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hidden sm:inline-flex h-8 items-center gap-1 text-[11px] leading-none text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span>{isEn ? 'API Key Docs' : '获取密钥文档'}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  </a>
                );
              })()}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="default"
                data-testid="ai-save-settings-btn"
                disabled={!canSave}
              >
                {isEn ? 'Save Settings' : '保存配置'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
