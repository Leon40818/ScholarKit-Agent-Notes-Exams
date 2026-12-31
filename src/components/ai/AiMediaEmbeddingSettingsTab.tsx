import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_CORS_PROXY_URL,
  DEFAULT_PLANTUML_ENDPOINT,
  allowsEmptyApiKey,
  getActiveAiProfile,
  loadAiConfig,
  resolveEmbeddingKeyPortal,
  resolveImageKeyPortal,
  resolveWebSearchKeyPortal,
  type AiConfigState,
  type AiEmbeddingConfig,
  type AiImageAspectRatio,
  type AiImageGenConfig,
  type AiImageProtocol,
  type AiModelEntry,
  type AiProfile,
  type AiWebSearchConfig,
  type AiWebSearchMediaPolicy,
  type AiWebSearchProvider,
  type AiWebSearchRoutingMode,
  type SecretSlotIntent,
  type SecretSlotSummary,
} from '@/engine/ai-config';
import { fetchProviderModels } from '@/engine/ai-client';
import {
  checkChatProfileSupportsEmbeddingReuse,
  clearVectorCache,
  getVectorCacheStats,
  requestEmbeddings,
  resolveEffectiveEmbeddingConfig,
  suggestEmbeddingModelForProfile,
  syncCourseVectorIndex,
} from '@/engine/vector-store';
import { buildUserNotePassageChunks, getCoursePassageIndex } from '@/engine/rag-chunks';
import {
  clearAttachmentCache,
  clearMediaCache,
  getMediaCacheStats,
} from '@/engine/media-cache';
import { suggestImageConfigForProfile } from '@/engine/ai-image';
import { supportsImageGenReuseFromChat } from '@/engine/ai-capabilities';
import { testWebSearchConnection } from '@/engine/ai-search';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { CollapsibleAdvancedSection } from '@/components/ui/collapsible-advanced-section';
import { FormFieldHeader, LinearSwitch } from '@/components/ui/filter-checkbox';
import { WriteOnlySecretInput } from '@/components/ui/write-only-secret-input';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const KROKI_PLANTUML_ENDPOINT = 'https://kroki.io/plantuml/svg';

export interface MediaTabSecretProps {
  embeddingSummary: SecretSlotSummary;
  imageGenSummary: SecretSlotSummary;
  webSearchSummary: SecretSlotSummary;
  embeddingIntent: SecretSlotIntent;
  imageGenIntent: SecretSlotIntent;
  webSearchIntent: SecretSlotIntent;
  onEmbeddingIntentChange: (next: SecretSlotIntent) => void;
  onImageGenIntentChange: (next: SecretSlotIntent) => void;
  onWebSearchIntentChange: (next: SecretSlotIntent) => void;
  onRequestUnlock?: () => void;
  /** Builds a transient runtime config (using live closure + unsaved intents) strictly for Test/Fetch calls. */
  resolveTransientRuntimeConfig?: () => AiConfigState;
}

export function AiMediaEmbeddingSettingsTab({
  draft,
  setDraft,
  secrets,
}: {
  draft: AiConfigState;
  setDraft: React.Dispatch<React.SetStateAction<AiConfigState>>;
  secrets: MediaTabSecretProps;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { activeCourse, conceptProgress } = useStudy();
  const activeChatProfile = getActiveAiProfile(draft);
  const suggestedEmb = suggestEmbeddingModelForProfile(activeChatProfile);
  const suggestedImg = suggestImageConfigForProfile(activeChatProfile);
  const reuseEmbCheck = useMemo(
    () => checkChatProfileSupportsEmbeddingReuse(activeChatProfile),
    [activeChatProfile],
  );

  const emb: AiEmbeddingConfig = draft.embedding ?? {
    enabled: false,
    mode: 'reuse_chat',
    provider: 'openai-compatible',
    baseUrl: suggestedEmb.baseUrl,
    apiKey: '',
    model: suggestedEmb.model,
    dimensions: null,
  };

  const img: AiImageGenConfig = draft.imageGen ?? {
    enabled: false,
    mode: 'reuse_chat',
    protocol: suggestedImg.protocol,
    baseUrl: suggestedImg.baseUrl,
    apiKey: '',
    model: suggestedImg.model,
    defaultAspectRatio: '16:9',
  };

  const webSearch: AiWebSearchConfig = draft.webSearch ?? {
    enabled: false,
    routingMode: 'auto',
    provider: 'tavily',
    apiKey: '',
    searxngBaseUrl: '',
    includeImages: 'auto',
    includeVideos: 'auto',
    maxWebResults: 6,
    maxMediaResults: 6,
  };

  const plantuml = draft.plantuml ?? {
    endpoint: DEFAULT_PLANTUML_ENDPOINT,
    rememberAllowRemote: false,
  };

  const [vecStats, setVecStats] = useState<{ totalVectors: number; estimatedBytes: number } | null>(
    null,
  );
  const [mediaStats, setMediaStats] = useState<{
    count: number;
    totalBytes: number;
    maxItems: number;
    attachmentCount: number;
    attachmentBytes: number;
    maxAttachments: number;
  } | null>(null);
  const [testingEmb, setTestingEmb] = useState(false);
  const [fetchingEmbModels, setFetchingEmbModels] = useState(false);
  const [fetchedEmbModels, setFetchedEmbModels] = useState<AiModelEntry[]>([]);
  const [indexingVec, setIndexingVec] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [embFeedback, setEmbFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testingSearch, setTestingSearch] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const autoFetchedEmbFpRef = useRef<string | null>(null);
  const lastTargetEmbFpRef = useRef<string | null>(null);

  const refreshStats = () => {
    void getVectorCacheStats(activeCourse.meta.id).then(setVecStats).catch(() => undefined);
    void getMediaCacheStats().then(setMediaStats).catch(() => undefined);
  };

  useEffect(() => {
    refreshStats();
  }, [activeCourse.meta.id]);

  const updateEmb = (patch: Partial<AiEmbeddingConfig>) => {
    setDraft((prev) => ({
      ...prev,
      embedding: { ...(prev.embedding ?? emb), ...patch },
    }));
  };

  const updateImg = (patch: Partial<AiImageGenConfig>) => {
    setDraft((prev) => ({
      ...prev,
      imageGen: { ...(prev.imageGen ?? img), ...patch },
    }));
  };

  const updateWebSearch = (patch: Partial<AiWebSearchConfig>) => {
    setDraft((prev) => ({
      ...prev,
      webSearch: { ...(prev.webSearch ?? webSearch), ...patch },
    }));
  };

  const updatePlantUml = (patch: Partial<typeof plantuml>) => {
    setDraft((prev) => ({
      ...prev,
      plantuml: { ...(prev.plantuml ?? plantuml), ...patch },
    }));
  };

  const buildRuntimeConfigForProbe = (): AiConfigState => {
    if (secrets.resolveTransientRuntimeConfig) {
      return secrets.resolveTransientRuntimeConfig();
    }
    return loadAiConfig();
  };

  const handleFetchEmbeddingModels = async () => {
    if (emb.mode === 'reuse_chat' && !reuseEmbCheck.supported) {
      setEmbFeedback({
        ok: false,
        msg: isEn
          ? reuseEmbCheck.reasonEn ?? 'Active chat provider does not support embeddings.'
          : reuseEmbCheck.reasonZh ?? '当前聊天服务商暂不支持向量接口。',
      });
      return;
    }

    const runtimeCfg = buildRuntimeConfigForProbe();
    const runtimeChat = getActiveAiProfile(runtimeCfg);
    const probeProfile: AiProfile =
      emb.mode === 'reuse_chat'
        ? {
            ...runtimeChat,
            provider: suggestedEmb.provider,
            baseUrl: suggestedEmb.baseUrl,
          }
        : {
            ...runtimeChat,
            id: 'embedding-probe',
            name: 'Embedding API',
            provider: emb.provider,
            baseUrl: emb.baseUrl,
            apiKey: runtimeCfg.embedding?.apiKey ?? '',
            apiKeys: runtimeCfg.embedding?.apiKey
              ? [{ id: 'emb-key', key: runtimeCfg.embedding.apiKey, label: 'Embed', enabled: true }]
              : [],
            model: emb.model || 'BAAI/bge-m3',
          };

    setFetchingEmbModels(true);
    setEmbFeedback(null);
    try {
      const res = await fetchProviderModels({
        profile: probeProfile,
        kind: 'embedding',
        useCorsProxy: draft.useCorsProxy,
        corsProxyUrl: draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
      });
      if (!res.ok) {
        setEmbFeedback({
          ok: false,
          msg: isEn
            ? `Could not fetch embedding models (${res.message}). You can still type the model ID manually.`
            : `自动拉取向量模型失败（${res.message}），仍可直接在下方手动填写模型 ID。`,
        });
        return;
      }
      setFetchedEmbModels(res.models);
      if (res.models.length > 0 && !emb.model.trim()) {
        updateEmb({ model: res.models[0].id });
      }
      setEmbFeedback({
        ok: true,
        msg:
          res.models.length > 0
            ? isEn
              ? `Fetched ${res.models.length} embedding models`
              : `已自动拉取 ${res.models.length} 个可用向量模型，点击即可选用`
            : isEn
              ? 'Connected, but no embedding models were advertised. Please enter the model ID manually.'
              : '接口已连通，但未返回带向量标识的模型，请手动输入模型 ID。',
      });
    } catch (err) {
      setEmbFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setFetchingEmbModels(false);
    }
  };

  // Clear stale fetched embedding models when user switches chat profile, baseUrl, or mode
  const targetEmbEndpointFp = `${emb.mode}::${activeChatProfile.id}::${activeChatProfile.baseUrl}::${suggestedEmb.baseUrl}`;
  useEffect(() => {
    if (lastTargetEmbFpRef.current === null) {
      lastTargetEmbFpRef.current = targetEmbEndpointFp;
      return;
    }
    if (lastTargetEmbFpRef.current !== targetEmbEndpointFp) {
      lastTargetEmbFpRef.current = targetEmbEndpointFp;
      autoFetchedEmbFpRef.current = null;
      setFetchedEmbModels([]);
      setEmbFeedback(null);
    }
  }, [targetEmbEndpointFp]);

  // Determine live credential readiness (including unsaved transient key edits) for auto-fetch dependency
  const runtimeCfgForEmbReady = buildRuntimeConfigForProbe();
  const runtimeChatForEmbReady = getActiveAiProfile(runtimeCfgForEmbReady);
  const hasReuseChatCredential = Boolean(
    suggestedEmb.baseUrl.trim() &&
      (runtimeChatForEmbReady.apiKey?.trim() ||
        runtimeChatForEmbReady.apiKeys?.some((k) => k.enabled && k.key.trim()) ||
        allowsEmptyApiKey({
          ...runtimeChatForEmbReady,
          provider: suggestedEmb.provider,
          baseUrl: suggestedEmb.baseUrl,
        })),
  );

  // Auto-fetch available embedding models ONCE per (profileId, baseUrl) when reuse_chat is enabled & ready
  useEffect(() => {
    if (!emb.enabled || emb.mode !== 'reuse_chat' || !reuseEmbCheck.supported) return;
    if (!hasReuseChatCredential) return;
    if (fetchedEmbModels.length > 0 || fetchingEmbModels) return;
    const fp = `${activeChatProfile.id}::${activeChatProfile.baseUrl}::${suggestedEmb.baseUrl}`;
    if (autoFetchedEmbFpRef.current === fp) return;

    autoFetchedEmbFpRef.current = fp;
    void handleFetchEmbeddingModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    emb.enabled,
    emb.mode,
    reuseEmbCheck.supported,
    hasReuseChatCredential,
    activeChatProfile.id,
    activeChatProfile.baseUrl,
    suggestedEmb.baseUrl,
    fetchedEmbModels.length,
    fetchingEmbModels,
  ]);

  const handleTestWebSearch = async () => {
    setTestingSearch(true);
    setSearchFeedback(null);
    try {
      const runtimeCfg = buildRuntimeConfigForProbe();
      const res = await testWebSearchConnection(runtimeCfg);
      setSearchFeedback({ ok: res.ok, msg: res.message });
    } catch (err) {
      setSearchFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingSearch(false);
    }
  };

  const handleTestEmbedding = async () => {
    const runtimeCfg = buildRuntimeConfigForProbe();
    const resolved = resolveEffectiveEmbeddingConfig({
      ...runtimeCfg,
      embedding: { ...(runtimeCfg.embedding ?? emb), enabled: true },
    });
    if (!resolved) {
      setEmbFeedback({
        ok: false,
        msg: isEn
          ? 'Please configure a valid Embedding Base URL, API key (or local Ollama), and model.'
          : '请先填写有效的向量接口地址、密钥（或本地 Ollama）与模型 ID。',
      });
      return;
    }
    setTestingEmb(true);
    setEmbFeedback(null);
    try {
      const vecs = await requestEmbeddings(resolved, ['ScholarKit semantic test'], {
        useCorsProxy: draft.useCorsProxy,
        corsProxyUrl: draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
      });
      const dim = vecs[0]?.length ?? 0;
      setEmbFeedback({
        ok: true,
        msg: isEn
          ? `Connected (${resolved.model} · ${dim}d vector)`
          : `连通成功（${resolved.model} · 维度 ${dim}d）`,
      });
    } catch (err) {
      setEmbFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingEmb(false);
    }
  };

  const handleBuildCourseVectors = async () => {
    const runtimeCfg = buildRuntimeConfigForProbe();
    const resolved = resolveEffectiveEmbeddingConfig({
      ...runtimeCfg,
      embedding: { ...(runtimeCfg.embedding ?? emb), enabled: true },
    });
    if (!resolved) {
      setEmbFeedback({
        ok: false,
        msg: isEn
          ? 'Configure Embedding API before indexing course chunks.'
          : '请先配置可用的向量接口再同步本课语义索引。',
      });
      return;
    }
    setIndexingVec(true);
    setSyncProgress(null);
    setEmbFeedback(null);
    try {
      const courseChunks = getCoursePassageIndex(activeCourse).chunks;
      const noteChunks = buildUserNotePassageChunks(activeCourse, conceptProgress);
      const chunks = [...courseChunks, ...noteChunks];
      setSyncProgress({ done: 0, total: chunks.length });
      const res = await syncCourseVectorIndex(activeCourse.meta.id, chunks, resolved, {
        useCorsProxy: draft.useCorsProxy,
        corsProxyUrl: draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
        onProgress: (done, total) => {
          setSyncProgress({ done: Math.max(0, done), total });
        },
      });
      refreshStats();
      setEmbFeedback({
        ok: true,
        msg: isEn
          ? `Indexed ${res.cachedCount}/${chunks.length} chunks (${noteChunks.length} personal notes · ${Math.round(res.coverageRatio * 100)}% coverage · +${res.newlyEmbedded} new)`
          : `已同步 ${res.cachedCount}/${chunks.length} 个语义块（含 ${noteChunks.length} 条手写笔记/批注 · 覆盖率 ${Math.round(res.coverageRatio * 100)}% · 新增 ${res.newlyEmbedded} 块）`,
      });
    } catch (err) {
      setEmbFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIndexingVec(false);
      setSyncProgress(null);
    }
  };

  const inputCls =
    'h-8 w-full rounded-md border border-border bg-surface-subtle/55 px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none';

  return (
    <div data-testid="ai-settings-media-embedding-tab" className="space-y-4">
      {/* Section 1: Semantic Vector Search Enhancement */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <Database className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">
                {isEn
                  ? 'Deep Semantic Search (Optional Vector Enhancement)'
                  : '深度语义搜索（可选向量增强，默认离线检索已开启）'}
              </span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-embedding-enabled"
              checked={emb.enabled}
              onCheckedChange={(checked) => updateEmb({ enabled: checked })}
              aria-label={isEn ? 'Enable semantic vector search' : '开启深度语义向量搜索'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'Reuse your active chat provider or connect a dedicated embedding API so AI finds conceptually similar notes even with different wording.'
              : '开启后可按语义理解查找跨章节相关笔记。向量缓存仅保存在本机浏览器，不写入进度导出文件。'}
          </p>
        </div>

        {emb.enabled && (
          <div className="space-y-3 border-t border-border/75 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                {isEn ? 'Credential Source' : '向量接口来源'}
              </span>
              <div className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
                {(
                  [
                    ['reuse_chat', isEn ? 'Reuse Active Chat Provider' : '一键复用当前聊天 API'],
                    ['custom', isEn ? 'Independent Custom API' : '独立向量接口'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`ai-embedding-mode-${mode}`}
                    onClick={() => {
                      setFetchedEmbModels([]);
                      if (mode === 'reuse_chat') {
                        updateEmb({
                          mode: 'reuse_chat',
                          model: suggestedEmb.model,
                          baseUrl: suggestedEmb.baseUrl,
                          provider: suggestedEmb.provider,
                        });
                      } else {
                        updateEmb({ mode: 'custom' });
                      }
                    }}
                    className={cn(
                      'rounded px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap',
                      emb.mode === mode
                        ? 'bg-surface font-semibold text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {emb.mode === 'reuse_chat' ? (
              <div className="rounded-lg border border-border/80 bg-surface-subtle/50 p-2.5 space-y-2">
                <div className="text-[11px] text-muted-foreground">
                  {isEn
                    ? `Reusing "${activeChatProfile.name}" (${suggestedEmb.baseUrl})`
                    : `将自动复用「${activeChatProfile.name}」的密钥与地址（${suggestedEmb.baseUrl}）`}
                </div>
                {!reuseEmbCheck.supported && (
                  <div
                    data-testid="ai-embedding-reuse-unsupported-warning"
                    className="rounded-lg border border-sem-warn/45 bg-sem-warn-soft/35 px-2.5 py-1.5 text-[11px] text-foreground"
                  >
                    {isEn ? reuseEmbCheck.reasonEn : reuseEmbCheck.reasonZh}
                  </div>
                )}
                <div className="space-y-1.5">
                  <FormFieldHeader
                    label={isEn ? 'Embedding Model ID' : '向量模型 ID'}
                    htmlFor="ai-emb-reuse-model"
                    action={
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="ai-embedding-fetch-models-btn"
                        disabled={fetchingEmbModels || !reuseEmbCheck.supported}
                        onClick={() => void handleFetchEmbeddingModels()}
                      >
                        {fetchingEmbModels ? (
                          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        {isEn ? 'Fetch Models' : '拉取向量模型'}
                      </Button>
                    }
                  />
                  <input
                    id="ai-emb-reuse-model"
                    type="text"
                    value={emb.model}
                    onChange={(e) => updateEmb({ model: e.target.value })}
                    placeholder={suggestedEmb.model}
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <FormFieldHeader label={isEn ? 'Protocol' : '接口协议'} htmlFor="ai-emb-proto" />
                  <select
                    id="ai-emb-proto"
                    value={emb.provider}
                    onChange={(e) => {
                      setFetchedEmbModels([]);
                      updateEmb({
                        provider: e.target.value === 'gemini' ? 'gemini' : 'openai-compatible',
                      });
                    }}
                    className={inputCls}
                  >
                    <option value="openai-compatible">OpenAI / SiliconFlow / Ollama (/embeddings)</option>
                    <option value="gemini">Google Gemini (:embedContent)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <FormFieldHeader
                    label={isEn ? 'Embedding Model' : '向量模型 ID'}
                    htmlFor="ai-emb-model"
                    action={
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="ai-embedding-fetch-models-btn"
                        disabled={fetchingEmbModels}
                        onClick={() => void handleFetchEmbeddingModels()}
                      >
                        {fetchingEmbModels ? (
                          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        {isEn ? 'Fetch Models' : '拉取模型'}
                      </Button>
                    }
                  />
                  <input
                    id="ai-emb-model"
                    type="text"
                    value={emb.model}
                    onChange={(e) => updateEmb({ model: e.target.value })}
                    placeholder="BAAI/bge-m3"
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <FormFieldHeader label={isEn ? 'Server Address' : '接口地址 (Base URL)'} htmlFor="ai-emb-url" />
                  <input
                    id="ai-emb-url"
                    type="text"
                    value={emb.baseUrl}
                    onChange={(e) => updateEmb({ baseUrl: e.target.value })}
                    placeholder="https://api.siliconflow.com/v1"
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  {(() => {
                    const embPortal = resolveEmbeddingKeyPortal(emb);
                    return (
                      <FormFieldHeader
                        label={isEn ? 'Embedding API Key' : '独立向量 API Key（本地 Ollama 可留空）'}
                        action={
                          <a
                            href={embPortal.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="ai-embedding-key-portal"
                            className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                          >
                            <span>{isEn ? embPortal.labelEn : embPortal.labelZh}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          </a>
                        }
                      />
                    );
                  })()}
                  <WriteOnlySecretInput
                    testId="ai-setting-embedding-apikey"
                    summary={secrets.embeddingSummary}
                    intent={secrets.embeddingIntent}
                    onIntentChange={secrets.onEmbeddingIntentChange}
                    onRequestUnlock={secrets.onRequestUnlock}
                    compact
                    placeholder="sk-..."
                  />
                </div>
                <div className="space-y-1">
                  <FormFieldHeader
                    label={isEn ? 'Dimensions (optional)' : '向量维度（可选留空）'}
                    htmlFor="ai-emb-dim"
                  />
                  <input
                    id="ai-emb-dim"
                    type="number"
                    min={64}
                    max={4096}
                    value={emb.dimensions ?? ''}
                    onChange={(e) =>
                      updateEmb({
                        dimensions: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="1024"
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
              </div>
            )}

            {fetchedEmbModels.length > 0 && (
              <div
                data-testid="ai-embedding-fetched-models"
                className="rounded-lg border border-border/80 bg-surface-subtle/40 p-2 space-y-1.5"
              >
                <div className="text-[10.5px] font-medium text-muted-foreground">
                  {isEn
                    ? `Available embedding models (${fetchedEmbModels.length}):`
                    : `已拉取的可用向量模型（${fetchedEmbModels.length} 个，点击选用）：`}
                </div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto sk-scroll-pane">
                  {fetchedEmbModels.map((m) => {
                    const active = emb.model.trim() === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateEmb({ model: m.id })}
                        className={cn(
                          'rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/65 font-semibold text-foreground'
                            : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {m.id}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-embedding-test-btn"
                  disabled={testingEmb || indexingVec}
                  onClick={() => void handleTestEmbedding()}
                >
                  {testingEmb ? (
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  {isEn ? 'Test Embedding' : '测试连通性'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-embedding-sync-btn"
                  disabled={testingEmb || indexingVec}
                  onClick={() => void handleBuildCourseVectors()}
                >
                  {indexingVec ? (
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  {indexingVec
                    ? syncProgress
                      ? isEn
                        ? `Syncing ${syncProgress.done}/${syncProgress.total}...`
                        : `同步中 ${syncProgress.done}/${syncProgress.total}…`
                      : isEn
                        ? 'Syncing...'
                        : '同步中…'
                    : isEn
                      ? 'Sync Course Vectors'
                      : '同步本课向量索引'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    void clearVectorCache(activeCourse.meta.id).then(() => {
                      refreshStats();
                      setEmbFeedback({
                        ok: true,
                        msg: isEn ? 'Cleared course vector cache' : '已清空本课本地向量缓存',
                      });
                    });
                  }}
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Clear Cache' : '清空缓存'}
                </Button>
              </div>
              {vecStats && (
                <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {isEn
                    ? `${vecStats.totalVectors} cached (${Math.round(vecStats.estimatedBytes / 1024)} KB)`
                    : `已缓存 ${vecStats.totalVectors} 块（约 ${Math.round(vecStats.estimatedBytes / 1024)} KB）`}
                </span>
              )}
            </div>

            {embFeedback && (
              <div
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px]',
                  embFeedback.ok
                    ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                    : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                )}
              >
                {embFeedback.msg}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: AI Image Generation (Minimal-Disclosure / Law of Demeter) */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">{isEn ? 'AI Image Generation' : 'AI 生图'}</span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-imagegen-enabled"
              checked={img.enabled}
              onCheckedChange={(checked) => updateImg({ enabled: checked })}
              aria-label={isEn ? 'Enable AI Image Generation' : '开启 AI 生图'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'When enabled, AI can call an image model to generate concept illustrations and visual aids for you.'
              : '开启后，AI 可调用生图模型为您生成概念插画与配图。'}
          </p>
        </div>

        {img.enabled && (
          <div className="space-y-3 border-t border-border/75 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                {isEn ? 'Credential Source' : '生图密钥来源'}
              </span>
              <div className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
                {(
                  [
                    ['reuse_chat', isEn ? 'Reuse Active Chat Key' : '复用当前聊天密钥'],
                    ['custom', isEn ? 'Independent Image API' : '独立生图接口'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      updateImg(
                        mode === 'reuse_chat'
                          ? {
                              mode: 'reuse_chat',
                              protocol: suggestedImg.protocol,
                              baseUrl: suggestedImg.baseUrl,
                              model: suggestedImg.model,
                            }
                          : { mode: 'custom' },
                      )
                    }
                    className={cn(
                      'rounded px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap',
                      img.mode === mode
                        ? 'bg-surface font-semibold text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {img.mode === 'reuse_chat' && !supportsImageGenReuseFromChat(activeChatProfile) && (
                <div
                  data-testid="ai-imagegen-reuse-unsupported-warning"
                  className="sm:col-span-2 rounded-lg border border-sem-warn/45 bg-sem-warn-soft/35 px-2.5 py-1.5 text-[11px] text-foreground"
                >
                  {isEn
                    ? `Active chat provider "${activeChatProfile.name}" is text-only. Switch to "Independent Image API" (e.g. SiliconFlow FLUX / OpenAI Images / Gemini Image).`
                    : `当前聊天服务商「${activeChatProfile.name}」为纯文本接口，不支持生图；请切换为「独立生图接口」。`}
                </div>
              )}
              <div className="space-y-1">
                <FormFieldHeader label={isEn ? 'Image Protocol' : '接口协议'} htmlFor="ai-img-proto" />
                <select
                  id="ai-img-proto"
                  value={img.protocol}
                  onChange={(e) => updateImg({ protocol: e.target.value as AiImageProtocol })}
                  className={inputCls}
                >
                  <option value="siliconflow-images">SiliconFlow Images (FLUX / Kolors)</option>
                  <option value="openai-images">OpenAI Images (gpt-image-1 / dall-e-3)</option>
                  <option value="gemini-image">Google Gemini Image</option>
                </select>
              </div>
              <div className="space-y-1">
                <FormFieldHeader label={isEn ? 'Image Model ID' : '生图模型 ID'} htmlFor="ai-img-model" />
                <input
                  id="ai-img-model"
                  type="text"
                  value={img.model}
                  onChange={(e) => updateImg({ model: e.target.value })}
                  placeholder="black-forest-labs/FLUX.1-schnell"
                  className={cn(inputCls, 'font-mono')}
                />
              </div>

              {img.mode === 'custom' && (
                <>
                  <div className="space-y-1 sm:col-span-2">
                    <FormFieldHeader label={isEn ? 'Server Address' : '接口地址 (Base URL)'} htmlFor="ai-img-url" />
                    <input
                      id="ai-img-url"
                      type="text"
                      value={img.baseUrl}
                      onChange={(e) => updateImg({ baseUrl: e.target.value })}
                      placeholder="https://api.siliconflow.com/v1"
                      className={cn(inputCls, 'font-mono')}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    {(() => {
                      const imgPortal = resolveImageKeyPortal(img);
                      return (
                        <FormFieldHeader
                          label={isEn ? 'Image API Key' : '独立生图 API Key'}
                          action={
                            <a
                              href={imgPortal.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="ai-image-key-portal"
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                            >
                              <span>{isEn ? imgPortal.labelEn : imgPortal.labelZh}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                            </a>
                          }
                        />
                      );
                    })()}
                    <WriteOnlySecretInput
                      testId="ai-setting-imagegen-apikey"
                      summary={secrets.imageGenSummary}
                      intent={secrets.imageGenIntent}
                      onIntentChange={secrets.onImageGenIntentChange}
                      onRequestUnlock={secrets.onRequestUnlock}
                      compact
                      placeholder="sk-..."
                    />
                  </div>
                </>
              )}

              <div className="space-y-1 sm:col-span-2">
                <FormFieldHeader label={isEn ? 'Default Aspect Ratio' : '默认画幅'} htmlFor="ai-img-ar" />
                <select
                  id="ai-img-ar"
                  value={img.defaultAspectRatio}
                  onChange={(e) =>
                    updateImg({ defaultAspectRatio: e.target.value as AiImageAspectRatio })
                  }
                  className={inputCls}
                >
                  <option value="16:9">16:9 (Widescreen)</option>
                  <option value="1:1">1:1 (Square)</option>
                  <option value="4:3">4:3 (Slide / Diagram)</option>
                  <option value="3:4">3:4 (Portrait)</option>
                </select>
              </div>
            </div>

            {mediaStats && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {isEn
                    ? `Illustrations: ${mediaStats.count}/${mediaStats.maxItems} (${Math.round(mediaStats.totalBytes / 1024)} KB) · Attachments: ${mediaStats.attachmentCount}/${mediaStats.maxAttachments} (${Math.round(mediaStats.attachmentBytes / 1024)} KB)`
                    : `插图缓存：${mediaStats.count}/${mediaStats.maxItems}（${Math.round(mediaStats.totalBytes / 1024)} KB）· 附件缓存：${mediaStats.attachmentCount}/${mediaStats.maxAttachments}（${Math.round(mediaStats.attachmentBytes / 1024)} KB）`}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void clearMediaCache().then(refreshStats)}
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Clear Images' : '清空插图'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void clearAttachmentCache().then(refreshStats)}
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Clear Attachments' : '清空附件'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 3: On-Demand Web Search (Auto-collapses when disabled) */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <Globe className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">
                {isEn ? 'Web Search (/search)' : '联网搜索（/search）'}
              </span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-websearch-enabled"
              checked={webSearch.enabled}
              onCheckedChange={(checked) => updateWebSearch({ enabled: checked })}
              aria-label={isEn ? 'Enable web search' : '开启联网搜索'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'Default off. Image & video endpoints are called strictly on demand so normal text queries spend only 1 search credit.'
              : '默认关闭（随时可用 /search 单轮触发）。纯文字提问仅发 1 次网页请求，绝不额外扣图片/视频额度。'}
          </p>
        </div>

        {webSearch.enabled && (
          <div className="space-y-3 border-t border-border/75 pt-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Search Routing Mode' : '搜索方式'}
                  htmlFor="ai-ws-routing"
                />
                <select
                  id="ai-ws-routing"
                  data-testid="ai-setting-websearch-routing"
                  value={webSearch.routingMode}
                  onChange={(e) =>
                    updateWebSearch({ routingMode: e.target.value as AiWebSearchRoutingMode })
                  }
                  className={inputCls}
                >
                  <option value="auto">
                    {isEn ? 'Auto (Independent provider -> Native search)' : '自动选择（优先独立搜索引擎 → 模型原生兜底）'}
                  </option>
                  <option value="provider_only">
                    {isEn ? 'Independent Provider Only' : '仅用独立搜索引擎'}
                  </option>
                  <option value="native_only">
                    {isEn ? 'Model Native Search Only' : '仅用模型官方原生联网'}
                  </option>
                </select>
              </div>
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Independent Search Provider' : '独立搜索引擎'}
                  htmlFor="ai-ws-provider"
                />
                <select
                  id="ai-ws-provider"
                  data-testid="ai-setting-websearch-provider"
                  value={webSearch.provider}
                  onChange={(e) =>
                    updateWebSearch({ provider: e.target.value as AiWebSearchProvider })
                  }
                  className={inputCls}
                >
                  <option value="tavily">Tavily (Web + Images)</option>
                  <option value="serper">Serper Google (Web + Images + Videos)</option>
                  <option value="brave">Brave Search (Web + Images + Videos)</option>
                  <option value="exa">Exa Neural Search</option>
                  <option value="searxng">SearXNG (Self-Hosted Direct Only)</option>
                </select>
              </div>

              {webSearch.provider === 'searxng' ? (
                <div className="space-y-1 sm:col-span-2">
                  {(() => {
                    const wsPortal = resolveWebSearchKeyPortal('searxng');
                    return (
                      <FormFieldHeader
                        label={isEn ? 'SearXNG Base URL (Direct fetch only)' : '自建 SearXNG 地址（仅浏览器直连）'}
                        htmlFor="ai-ws-searxng"
                        action={
                          <a
                            href={wsPortal.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="ai-websearch-key-portal"
                            className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                          >
                            <span>{isEn ? wsPortal.labelEn : wsPortal.labelZh}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          </a>
                        }
                      />
                    );
                  })()}
                  <input
                    id="ai-ws-searxng"
                    type="text"
                    value={webSearch.searxngBaseUrl}
                    onChange={(e) => updateWebSearch({ searxngBaseUrl: e.target.value })}
                    placeholder="https://search.example.com"
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
              ) : (
                <div className="space-y-1 sm:col-span-2">
                  {(() => {
                    const wsPortal = resolveWebSearchKeyPortal(webSearch.provider);
                    return (
                      <FormFieldHeader
                        label={isEn ? 'Search Provider API Key' : '搜索引擎 API Key'}
                        action={
                          <a
                            href={wsPortal.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="ai-websearch-key-portal"
                            className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                          >
                            <span>{isEn ? wsPortal.labelEn : wsPortal.labelZh}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          </a>
                        }
                      />
                    );
                  })()}
                  <WriteOnlySecretInput
                    testId="ai-setting-websearch-apikey"
                    summary={secrets.webSearchSummary}
                    intent={secrets.webSearchIntent}
                    onIntentChange={secrets.onWebSearchIntentChange}
                    onRequestUnlock={secrets.onRequestUnlock}
                    compact
                    placeholder={webSearch.provider === 'tavily' ? 'tvly-...' : 'API Key...'}
                  />
                </div>
              )}

              {/* 3-State On-Demand Image & Video Policies */}
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Web Image Retrieval' : '图片检索策略'}
                  htmlFor="ai-ws-img-policy"
                />
                <select
                  id="ai-ws-img-policy"
                  data-testid="ai-setting-websearch-images-policy"
                  value={webSearch.includeImages}
                  onChange={(e) =>
                    updateWebSearch({ includeImages: e.target.value as AiWebSearchMediaPolicy })
                  }
                  className={inputCls}
                >
                  <option value="auto">
                    {isEn ? 'On-demand (Recommended · saves credits)' : '按需自动（仅明确要求找图时触发，推荐）'}
                  </option>
                  <option value="off">
                    {isEn ? 'Always Off (Text only)' : '始终关闭（纯文字检索）'}
                  </option>
                  <option value="always">
                    {isEn ? 'Always Include (+1 request/turn)' : '始终附带（每次多 1 次搜图请求）'}
                  </option>
                </select>
              </div>
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Video Retrieval' : '视频检索策略'}
                  htmlFor="ai-ws-vid-policy"
                />
                <select
                  id="ai-ws-vid-policy"
                  data-testid="ai-setting-websearch-videos-policy"
                  value={webSearch.includeVideos}
                  onChange={(e) =>
                    updateWebSearch({ includeVideos: e.target.value as AiWebSearchMediaPolicy })
                  }
                  className={inputCls}
                >
                  <option value="auto">
                    {isEn ? 'On-demand (Recommended · saves credits)' : '按需自动（仅明确要求找视频时触发，推荐）'}
                  </option>
                  <option value="off">
                    {isEn ? 'Always Off (Text only)' : '始终关闭'}
                  </option>
                  <option value="always">
                    {isEn ? 'Always Include (+1 request/turn)' : '始终附带（每次多 1 次搜视频请求）'}
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-setting-websearch-test-btn"
                disabled={testingSearch}
                onClick={() => void handleTestWebSearch()}
              >
                {testingSearch ? (
                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                ) : (
                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                )}
                {isEn ? 'Test Web Search (1x text)' : '测试联网搜索（仅 1 次网页请求）'}
              </Button>
              <span className="text-[10.5px] text-muted-foreground">
                {isEn
                  ? `Limits: up to ${webSearch.maxWebResults} web results · ${webSearch.maxMediaResults} media items`
                  : `单轮上限：${webSearch.maxWebResults} 条网页 · ${webSearch.maxMediaResults} 项媒体`}
              </span>
            </div>

            {searchFeedback && (
              <div
                data-testid="ai-setting-websearch-feedback"
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-[11px]',
                  searchFeedback.ok
                    ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                    : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                )}
              >
                {searchFeedback.msg}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 4: PlantUML Remote Endpoint (Wrapped in CollapsibleAdvancedSection) */}
      <CollapsibleAdvancedSection
        testId="ai-setting-plantuml-advanced"
        title={isEn ? 'PlantUML Remote Diagram Endpoint' : 'PlantUML 远程渲染配置'}
        description={
          isEn
            ? 'Optional remote PlantUML / Kroki endpoint (Mermaid always renders 100% locally).'
            : 'Mermaid 全程 100% 纯本地渲染；仅需渲染 PlantUML 代码块时展开调整端点。'
        }
      >
        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
            <ShieldAlert className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
            <span>
              {isEn ? 'Remote SVG Endpoint (Opt-In)' : '远程 SVG 渲染地址（默认不自动外发）'}
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FormFieldHeader
                label={isEn ? 'PlantUML / Kroki SVG Endpoint' : 'PlantUML / Kroki 渲染地址'}
                htmlFor="ai-plantuml-endpoint"
              />
              <div className="inline-flex items-center gap-1 text-[10.5px]">
                <button
                  type="button"
                  data-testid="ai-plantuml-preset-official"
                  onClick={() => updatePlantUml({ endpoint: DEFAULT_PLANTUML_ENDPOINT })}
                  className={cn(
                    'rounded border px-1.5 py-0.5 cursor-pointer',
                    plantuml.endpoint === DEFAULT_PLANTUML_ENDPOINT
                      ? 'border-primary bg-primary-soft/50 font-medium text-foreground'
                      : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                  )}
                >
                  plantuml.com
                </button>
                <button
                  type="button"
                  data-testid="ai-plantuml-preset-kroki"
                  onClick={() => updatePlantUml({ endpoint: KROKI_PLANTUML_ENDPOINT })}
                  className={cn(
                    'rounded border px-1.5 py-0.5 cursor-pointer',
                    plantuml.endpoint === KROKI_PLANTUML_ENDPOINT
                      ? 'border-primary bg-primary-soft/50 font-medium text-foreground'
                      : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                  )}
                >
                  kroki.io (zlib)
                </button>
              </div>
            </div>
            <input
              id="ai-plantuml-endpoint"
              type="text"
              value={plantuml.endpoint}
              onChange={(e) => updatePlantUml({ endpoint: e.target.value })}
              placeholder={DEFAULT_PLANTUML_ENDPOINT}
              className={cn(inputCls, 'font-mono')}
            />
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-muted-foreground">
              {isEn
                ? 'Remember permission to render PlantUML blocks automatically via this endpoint (off by default).'
                : '记住允许通过上述地址自动渲染 PlantUML 图表（默认关闭，每次需手动确认）。'}
            </span>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-plantuml-allow"
              checked={Boolean(plantuml.rememberAllowRemote)}
              onCheckedChange={(checked) => updatePlantUml({ rememberAllowRemote: checked })}
              aria-label={isEn ? 'Remember PlantUML remote render permission' : '记住允许远程渲染 PlantUML'}
            />
          </div>
          <div className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
            <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
            <span>
              {isEn
                ? 'Tip: Every PlantUML block also offers a 1-click "Convert to Local Mermaid" button with zero outbound traffic.'
                : '提示：每个 PlantUML 代码块旁均内置「一键让 AI 转为本地 Mermaid 图」按钮，无需任何外连。'}
            </span>
          </div>
        </div>
      </CollapsibleAdvancedSection>
    </div>
  );
}
