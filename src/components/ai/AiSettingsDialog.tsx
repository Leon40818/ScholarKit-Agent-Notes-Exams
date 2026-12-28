import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Brain,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  Plus,
  Radio,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AI_PRESET_TEMPLATES,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  createProfileFromPreset,
  deriveProxyHealthUrl,
  isHttpOrigin,
  isLocalOllamaProfile,
  parseExtraBodyJson,
  probeSameOriginProxy,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiConfigState,
  type AiContextDepth,
  type AiPresetTemplate,
  type AiProfile,
  type AiProvider,
  type AiReasoningEffort,
  type AiStorageMode,
  type AiThinkingMode,
} from '@/engine/ai-config';
import { testAiConnection, type TestAiConnectionResult } from '@/engine/ai-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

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
  const [draft, setDraft] = useState<AiConfigState>(config);
  const [showKey, setShowKey] = useState(false);
  const [proxyHealth, setProxyHealth] = useState<'idle' | 'probing' | 'available' | 'unavailable'>(
    'idle',
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestAiConnectionResult | null>(null);
  const testAbortRef = useRef<AbortController | null>(null);
  const lastPositiveMaxTokensRef = useRef<number>(2048);
  const httpOrigin = isHttpOrigin();

  // Sync draft when dialog opens
  useEffect(() => {
    if (!open) {
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      setTesting(false);
      return;
    }
    const nextActive =
      config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];
    setDraft(config);
    setShowKey(false);
    setTestResult(null);
    setExtraBodyOpen(Boolean(nextActive?.extraBodyJson?.trim()));
  }, [open, config]);

  const activeProfile =
    draft.profiles.find((p) => p.id === draft.activeProfileId) ?? draft.profiles[0];

  const [maxTokensInput, setMaxTokensInput] = useState<string>(String(activeProfile.maxTokens));
  const [thinkingBudgetInput, setThinkingBudgetInput] = useState<string>(
    activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
  );
  const [extraBodyOpen, setExtraBodyOpen] = useState<boolean>(
    Boolean(activeProfile.extraBodyJson?.trim()),
  );

  useEffect(() => {
    setMaxTokensInput(String(activeProfile.maxTokens));
    if (activeProfile.maxTokens > 0) {
      lastPositiveMaxTokensRef.current = activeProfile.maxTokens;
    }
  }, [activeProfile.id, activeProfile.maxTokens]);

  useEffect(() => {
    setThinkingBudgetInput(
      activeProfile.thinkingBudget != null ? String(activeProfile.thinkingBudget) : '',
    );
  }, [activeProfile.id, activeProfile.thinkingBudget]);

  useEffect(() => {
    if (open) {
      setExtraBodyOpen(Boolean(activeProfile.extraBodyJson?.trim()));
    }
  }, [open, activeProfile.id]);

  const baseUrlValidation = validateAiBaseUrl(activeProfile.baseUrl);
  const proxyUrlValidation = validateCorsProxyUrl(
    draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
  );
  const extraBodyValidation = parseExtraBodyJson(activeProfile.extraBodyJson ?? '');

  useEffect(() => {
    if (!extraBodyValidation.ok) {
      setExtraBodyOpen(true);
    }
  }, [extraBodyValidation.ok]);

  // Silently probe same-origin proxy ONLY on http(s): origins when dialog is open & proxy URL is valid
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

  const updateActiveProfile = (patch: Partial<AiProfile>) => {
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id ? { ...p, ...patch } : p,
      ),
    }));
  };

  const applyPreset = (preset: AiPresetTemplate) => {
    const knownPresetNames = new Set([
      'OpenAI',
      'SiliconFlow (硅基流动)',
      ...AI_PRESET_TEMPLATES.map((t) => t.label),
    ]);
    const shouldRename =
      !activeProfile.name.trim() || knownPresetNames.has(activeProfile.name.trim());
    const patch: Partial<AiProfile> = {
      name: shouldRename ? preset.label : activeProfile.name,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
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

  const handleAddProfile = () => {
    const newProfile = createProfileFromPreset(AI_PRESET_TEMPLATES[0], {
      name: `配置 ${draft.profiles.length + 1}`,
    });
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      activeProfileId: newProfile.id,
      profiles: [...prev.profiles, newProfile],
    }));
  };

  const handleDeleteActiveProfile = () => {
    if (draft.profiles.length <= 1) return;
    setTestResult(null);
    setDraft((prev) => {
      const remaining = prev.profiles.filter((p) => p.id !== activeProfile.id);
      return {
        ...prev,
        profiles: remaining,
        activeProfileId: remaining[0].id,
      };
    });
  };

  const handleTestConnection = async () => {
    if (testing) {
      testAbortRef.current?.abort();
      return;
    }
    if (!baseUrlValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: baseUrlValidation.error });
      return;
    }
    if (!extraBodyValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: extraBodyValidation.error });
      return;
    }
    if (httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: proxyUrlValidation.error });
      return;
    }
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testAiConnection({
        profile: activeProfile,
        useCorsProxy: httpOrigin && draft.useCorsProxy,
        corsProxyUrl: proxyUrlValidation.ok ? proxyUrlValidation.url : DEFAULT_CORS_PROXY_URL,
        signal: controller.signal,
      });
      setTestResult(res);
    } finally {
      setTesting(false);
      testAbortRef.current = null;
    }
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseUrlValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: baseUrlValidation.error });
      return;
    }
    if (!extraBodyValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: extraBodyValidation.error });
      return;
    }
    if (httpOrigin && draft.useCorsProxy && !proxyUrlValidation.ok) {
      setTestResult({ ok: false, latencyMs: 0, message: proxyUrlValidation.error });
      return;
    }
    onSave(draft);
    onOpenChange(false);
  };

  const isOllama = isLocalOllamaProfile(activeProfile);
  const isUnlimitedMaxTokens = activeProfile.maxTokens === -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="ai-settings-dialog"
        className="max-h-[88vh] w-[min(94vw,42rem)] overflow-y-auto sk-scroll-pane p-5"
      >
        <div className="pr-8">
          <div className="flex items-center gap-2 text-xs font-medium text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            BYOK 自带 API Key · 零后端直连配置
          </div>
          <DialogTitle className="mt-1">AI 助教 API 配置</DialogTitle>
          <DialogDescription className="mt-0.5 text-xs">
            支持 OpenAI 兼容接口（含 DeepSeek / OpenRouter / 硅基流动 / 本地 Ollama）、Google Gemini 与 Anthropic Claude。
          </DialogDescription>
        </div>

        <form onSubmit={handleSaveSubmit} className="mt-4 space-y-4">
          {/* Saved Profiles Switcher */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">已保存配置档</span>
              <div className="flex items-center gap-1.5">
                {draft.profiles.length > 1 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={handleDeleteActiveProfile}
                    className="h-6 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
                  >
                    <Trash2 className="h-3 w-3" />
                    删除当前档
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="soft"
                  onClick={handleAddProfile}
                  className="h-6 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  新增配置
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {draft.profiles.map((p) => {
                const active = p.id === activeProfile.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setTestResult(null);
                      setDraft((prev) => ({ ...prev, activeProfileId: p.id }));
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer',
                      active
                        ? 'border-primary bg-primary-soft font-medium text-primary'
                        : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{p.name}</span>
                    <span className="font-mono text-[10px] opacity-75">
                      {PROVIDER_LABEL[p.provider]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1-Click Provider Preset Templates */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground">一键套用服务商模板</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {AI_PRESET_TEMPLATES.map((preset) => {
                const isSelected =
                  activeProfile.provider === preset.provider &&
                  activeProfile.baseUrl.replace(/\/+$/, '') ===
                    preset.baseUrl.replace(/\/+$/, '');
                return (
                  <button
                    key={preset.key}
                    type="button"
                    data-testid={`ai-preset-${preset.key}`}
                    onClick={() => applyPreset(preset)}
                    title={preset.description}
                    className={cn(
                      'flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'border-primary bg-primary-soft/75 text-primary'
                        : 'border-border bg-surface-subtle/60 text-foreground hover:border-primary/40 hover:bg-surface-subtle',
                    )}
                  >
                    <span className="text-xs font-semibold leading-tight">{preset.label}</span>
                    <span className="mt-0.5 text-[10px] text-muted-foreground">
                      {preset.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Endpoint Fields */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-subtle/40 p-3.5 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="ai-profile-name" className="block text-xs font-medium text-foreground">
                配置名称
              </label>
              <input
                id="ai-profile-name"
                type="text"
                value={activeProfile.name}
                onChange={(e) => updateActiveProfile({ name: e.target.value })}
                placeholder="例如：DeepSeek 常用"
                className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="ai-profile-provider"
                className="block text-xs font-medium text-foreground"
              >
                接口协议
              </label>
              <select
                id="ai-profile-provider"
                data-testid="ai-setting-provider"
                value={activeProfile.provider}
                onChange={(e) =>
                  updateActiveProfile({ provider: e.target.value as AiProvider })
                }
                className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                <option value="openai-compatible">OpenAI 兼容 (/chat/completions)</option>
                <option value="gemini">Google Gemini (streamGenerateContent)</option>
                <option value="anthropic">Anthropic Claude (/v1/messages)</option>
              </select>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label
                htmlFor="ai-profile-baseurl"
                className="block text-xs font-medium text-foreground"
              >
                Base URL
              </label>
              <input
                id="ai-profile-baseurl"
                data-testid="ai-setting-baseurl"
                type="url"
                value={activeProfile.baseUrl}
                onChange={(e) => updateActiveProfile({ baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                className={cn(
                  'h-8 w-full rounded-md border bg-surface px-2.5 font-mono text-xs text-foreground focus:outline-none',
                  !baseUrlValidation.ok && activeProfile.baseUrl.trim()
                    ? 'border-sem-core focus:border-sem-core'
                    : 'border-border focus:border-primary',
                )}
              />
              {!baseUrlValidation.ok && activeProfile.baseUrl.trim() && (
                <p className="text-[11px] text-sem-core">{baseUrlValidation.error}</p>
              )}
            </div>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ai-profile-apikey"
                  className="block text-xs font-medium text-foreground"
                >
                  API Key
                </label>
                {isOllama && (
                  <span className="text-[11px] text-sem-ok">本地 Ollama 可留空</span>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  id="ai-profile-apikey"
                  data-testid="ai-setting-apikey"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={activeProfile.apiKey}
                  onChange={(e) => updateActiveProfile({ apiKey: e.target.value })}
                  placeholder={isOllama ? '可留空（本地模型无需密钥）' : 'sk-...'}
                  className="h-8 w-full rounded-md border border-border bg-surface pl-2.5 pr-9 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                  className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="ai-profile-model"
                className="block text-xs font-medium text-foreground"
              >
                模型名称 (Model)
              </label>
              <input
                id="ai-profile-model"
                data-testid="ai-setting-model"
                type="text"
                value={activeProfile.model}
                onChange={(e) => updateActiveProfile({ model: e.target.value })}
                placeholder="gpt-4o-mini / deepseek-chat"
                className="h-8 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="ai-profile-temp"
                  className="flex items-center justify-between text-xs font-medium text-foreground"
                >
                  <span>温度</span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {activeProfile.temperature.toFixed(1)}
                  </span>
                </label>
                <input
                  id="ai-profile-temp"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={activeProfile.temperature}
                  onChange={(e) =>
                    updateActiveProfile({ temperature: Number(e.target.value) })
                  }
                  className="h-8 w-full accent-primary cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="ai-profile-maxtokens"
                    className="block text-xs font-medium text-foreground"
                  >
                    最大回复 Token
                  </label>
                  <button
                    type="button"
                    data-testid="ai-setting-maxtokens-unlimited"
                    aria-pressed={isUnlimitedMaxTokens}
                    onClick={handleToggleUnlimitedMaxTokens}
                    className={cn(
                      'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                      isUnlimitedMaxTokens
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground',
                    )}
                  >
                    <InfinityIcon className="h-2.5 w-2.5 shrink-0" />
                    不限制 (-1)
                  </button>
                </div>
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
                    'h-8 w-full rounded-md border bg-surface px-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none tabular-nums',
                    isUnlimitedMaxTokens ? 'border-primary/50 bg-primary-soft/20' : 'border-border',
                  )}
                />
              </div>
            </div>

            {isUnlimitedMaxTokens && (
              <div
                data-testid="ai-setting-maxtokens-unlimited-hint"
                className="sm:col-span-2 flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary-soft/35 px-2.5 py-1.5 text-[11px] text-primary"
              >
                <InfinityIcon className="h-3.5 w-3.5 shrink-0" />
                <span>
                  不限制（请求时省略 max_tokens，由模型按自身上限输出；Anthropic 自动兜底 8192+）
                </span>
              </div>
            )}

            <div className="space-y-1 sm:col-span-2">
              <label
                htmlFor="ai-profile-addon"
                className="block text-xs font-medium text-foreground"
              >
                补充系统提示词（可选）
              </label>
              <textarea
                id="ai-profile-addon"
                rows={2}
                value={activeProfile.systemAddon}
                onChange={(e) => updateActiveProfile({ systemAddon: e.target.value })}
                placeholder="例如：优先用生活类比解释抽象公式；回答尽量控制在 300 字以内..."
                className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Thinking Mode & Reasoning Strength Controls */}
          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Brain className="h-4 w-4 text-primary" />
                思考模式与推理强度
              </span>
              <div
                role="radiogroup"
                aria-label="思考模式"
                data-testid="ai-setting-thinking-mode"
                className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]"
              >
                {(
                  [
                    ['default', '默认'],
                    ['enabled', '开启思考'],
                    ['disabled', '关闭思考'],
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
                      'rounded-md px-2.5 py-1 transition-colors cursor-pointer',
                      activeProfile.thinkingMode === mode
                        ? 'bg-surface font-medium text-primary shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {activeProfile.thinkingMode !== 'disabled' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className={cn(
                    'space-y-1.5',
                    activeProfile.provider !== 'openai-compatible' && 'sm:col-span-2',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <label
                      htmlFor="ai-profile-thinking-budget"
                      className="text-xs font-medium text-foreground"
                    >
                      思考预算 (<code className="font-mono text-[11px]">thinking_budget</code>)
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          [null, '默认'],
                          [1024, '低 1024'],
                          [4096, '中 4096'],
                          [16384, '高 16384'],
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
                              'rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                              selected
                                ? 'border-primary bg-primary-soft font-medium text-primary'
                                : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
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
                    placeholder="留空由模型决定（128–65536）"
                    className="h-8 w-full rounded-md border border-border bg-surface-subtle/40 px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none tabular-nums"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    适配硅基流动 DeepSeek 1214 / V3.2、Gemini、Claude
                  </p>
                </div>

                {activeProfile.provider === 'openai-compatible' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ai-profile-reasoning-effort"
                      className="block text-xs font-medium text-foreground"
                    >
                      推理强度 (<code className="font-mono text-[11px]">reasoning_effort</code>)
                    </label>
                    <select
                      id="ai-profile-reasoning-effort"
                      data-testid="ai-setting-reasoning-effort"
                      value={activeProfile.reasoningEffort}
                      onChange={(e) =>
                        updateActiveProfile({
                          reasoningEffort: e.target.value as AiReasoningEffort,
                        })
                      }
                      className="h-8 w-full rounded-md border border-border bg-surface-subtle/40 px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="">默认（不传）</option>
                      <option value="minimal">minimal</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                      <option value="max">max</option>
                    </select>
                    <p className="text-[11px] text-muted-foreground">
                      适配 OpenAI o 系列 / GPT-5 与支持 reasoning_effort 的兼容网关
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Advanced extra_body JSON */}
            <details
              open={extraBodyOpen}
              onToggle={(e) => setExtraBodyOpen((e.currentTarget as HTMLDetailsElement).open)}
              className="rounded-lg border border-border/80 bg-surface-subtle/35 px-3 py-2"
            >
              <summary
                data-testid="ai-setting-extrabody-summary"
                className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-muted-foreground hover:text-foreground select-none"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Code2 className="h-3.5 w-3.5 text-primary" />
                  高级自定义请求参数 (<code className="font-mono text-[11px]">extra_body</code> JSON)
                </span>
                {activeProfile.extraBodyJson.trim() && (
                  <Badge variant={extraBodyValidation.ok ? 'primary' : 'core'}>
                    {extraBodyValidation.ok ? '已配置' : 'JSON 语法错误'}
                  </Badge>
                )}
              </summary>
              <div className="mt-2 space-y-1.5">
                <textarea
                  id="ai-profile-extrabody"
                  data-testid="ai-setting-extrabody"
                  rows={3}
                  spellCheck={false}
                  value={activeProfile.extraBodyJson}
                  onChange={(e) => updateActiveProfile({ extraBodyJson: e.target.value })}
                  placeholder='{"top_p": 0.9}'
                  className={cn(
                    'w-full resize-y rounded-md border bg-surface px-2.5 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none',
                    !extraBodyValidation.ok
                      ? 'border-sem-core focus:border-sem-core'
                      : 'border-border focus:border-primary',
                  )}
                />
                {!extraBodyValidation.ok && (
                  <p data-testid="ai-setting-extrabody-error" className="text-[11px] text-sem-core">
                    {extraBodyValidation.error}
                  </p>
                )}
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  填写合法 JSON 对象后将浅合并进请求体（自动保护{' '}
                  <code className="font-mono">messages</code> /{' '}
                  <code className="font-mono">contents</code> /{' '}
                  <code className="font-mono">stream</code> 字段不被意外覆盖）。
                </p>
              </div>
            </details>
          </div>

          {/* Context Depth & Personal Memory Injection */}
          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Layers className="h-4 w-4 text-primary" />
                上下文深度
              </span>
              <div
                role="radiogroup"
                aria-label="上下文深度"
                data-testid="ai-setting-context-depth"
                className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]"
              >
                {(
                  [
                    ['compact', '精简 5k'],
                    ['standard', '标准 9.5k'],
                    ['deep', '深度 15.5k'],
                  ] as Array<[AiContextDepth, string]>
                ).map(([depth, label]) => (
                  <button
                    key={depth}
                    type="button"
                    role="radio"
                    aria-checked={draft.contextDepth === depth}
                    data-testid={`ai-setting-context-depth-${depth}`}
                    onClick={() => setDraft((prev) => ({ ...prev, contextDepth: depth }))}
                    className={cn(
                      'rounded-md px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap',
                      draft.contextDepth === depth
                        ? 'bg-surface font-medium text-primary shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              控制每轮注入的课程笔记 RAG 预算与多轮历史窗口长度；已发送知识点会自动启用窗口增量去重。
            </p>

            <div className="border-t border-border/70 pt-2.5 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Bookmark className="h-3.5 w-3.5 text-primary" />
                  自动注入个人记忆库
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  自动结合知识点个人批注与已启用的个人记忆卡（<code className="font-mono text-[10.5px]">aiMemories</code>），并在关联知识点掌握度达 Lv4+ 且无未攻克错题时自动静默冷却易错记忆。
                </p>
              </div>
              <label className="inline-flex shrink-0 items-center gap-1.5 pt-0.5 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="ai-setting-personal-memory"
                  checked={draft.enablePersonalMemory}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      enablePersonalMemory: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 accent-primary cursor-pointer"
                />
                <span>{draft.enablePersonalMemory ? '已开启' : '已关闭'}</span>
              </label>
            </div>
          </div>

          {/* Storage Mode & Privacy Guarantee */}
          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-sem-ok" />
                密钥保存位置与隐私隔离
              </span>
              <div
                role="radiogroup"
                aria-label="API Key 存储方式"
                className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]"
              >
                {(
                  [
                    ['local', '持久保存 (localStorage)'],
                    ['session', '仅当前标签页 (sessionStorage)'],
                  ] as Array<[AiStorageMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={draft.storageMode === mode}
                    data-testid={`ai-storage-${mode}`}
                    onClick={() => setDraft((prev) => ({ ...prev, storageMode: mode }))}
                    className={cn(
                      'rounded-md px-2 py-1 transition-colors cursor-pointer',
                      draft.storageMode === mode
                        ? 'bg-surface font-medium text-primary shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              API Key 仅存本机浏览器，导出进度备份时自动剔除；切换保存位置时会立即清除另一存储区中的旧副本。
            </p>
          </div>

          {/* Optional Same-Origin CORS Proxy */}
          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-xs font-semibold text-foreground">
                  可选同源 CORS 代理
                </span>
                {!httpOrigin ? (
                  <Badge variant="neutral">file:// 离线模式已禁用</Badge>
                ) : proxyHealth === 'probing' ? (
                  <Badge variant="neutral">探测中…</Badge>
                ) : proxyHealth === 'available' ? (
                  <Badge variant="ok" data-testid="ai-proxy-available">
                    <Radio className="h-2.5 w-2.5" />
                    当前站点代理可用
                  </Badge>
                ) : (
                  <Badge variant="neutral">未检测到同源代理</Badge>
                )}
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!httpOrigin}
                  checked={httpOrigin && draft.useCorsProxy}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, useCorsProxy: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-primary cursor-pointer disabled:cursor-not-allowed"
                />
                <span>通过同源代理转发</span>
              </label>
            </div>

            {httpOrigin && draft.useCorsProxy && (
              <div className="space-y-1">
                <label
                  htmlFor="ai-cors-proxy-url"
                  className="block text-[11px] font-medium text-muted-foreground"
                >
                  代理端点路径
                </label>
                <input
                  id="ai-cors-proxy-url"
                  type="text"
                  value={draft.corsProxyUrl}
                  onChange={(e) => {
                    setTestResult(null);
                    setDraft((prev) => ({ ...prev, corsProxyUrl: e.target.value }));
                  }}
                  placeholder={DEFAULT_CORS_PROXY_URL}
                  className={cn(
                    'h-8 w-full rounded-md border bg-surface-subtle px-2.5 font-mono text-xs text-foreground focus:outline-none',
                    !proxyUrlValidation.ok
                      ? 'border-sem-core focus:border-sem-core'
                      : 'border-border focus:border-primary',
                  )}
                />
                {!proxyUrlValidation.ok && (
                  <p className="text-[11px] text-sem-core">{proxyUrlValidation.error}</p>
                )}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              若目标服务商未开放浏览器 CORS 跨域头，可在已部署同源代理的网站上勾选此项；离线单文件模式仅支持允许直连的接口或本地 Ollama。
            </p>
          </div>

          {/* Live Connectivity Test Feedback */}
          {testResult && (
            <div
              data-testid="ai-test-result"
              className={cn(
                'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs',
                testResult.ok
                  ? 'border-sem-ok/40 bg-sem-ok-soft/65 text-sem-ok'
                  : 'border-sem-core/40 bg-sem-core-soft/65 text-sem-core',
              )}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="leading-relaxed">{testResult.message}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="ai-test-connection-btn"
              onClick={() => void handleTestConnection()}
            >
              {testing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  停止测试
                </>
              ) : (
                '测试连通性'
              )}
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                data-testid="ai-save-settings-btn"
                disabled={!extraBodyValidation.ok}
              >
                保存配置
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
