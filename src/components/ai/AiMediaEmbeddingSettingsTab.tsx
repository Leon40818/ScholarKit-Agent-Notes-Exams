import React, { useEffect, useState } from 'react';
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
  getActiveAiProfile,
  resolveEmbeddingKeyPortal,
  resolveImageKeyPortal,
  resolveWebSearchKeyPortal,
  type AiConfigState,
  type AiEmbeddingConfig,
  type AiImageAspectRatio,
  type AiImageGenConfig,
  type AiImageProtocol,
  type AiWebSearchConfig,
  type AiWebSearchProvider,
  type AiWebSearchRoutingMode,
} from '@/engine/ai-config';
import {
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
import { FormFieldHeader, LinearSwitch } from '@/components/ui/filter-checkbox';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const KROKI_PLANTUML_ENDPOINT = 'https://kroki.io/plantuml/svg';

export function AiMediaEmbeddingSettingsTab({
  draft,
  setDraft,
}: {
  draft: AiConfigState;
  setDraft: React.Dispatch<React.SetStateAction<AiConfigState>>;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { activeCourse, conceptProgress } = useStudy();
  const activeChatProfile = getActiveAiProfile(draft);
  const suggestedEmb = suggestEmbeddingModelForProfile(activeChatProfile);
  const suggestedImg = suggestImageConfigForProfile(activeChatProfile);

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
    includeImages: true,
    includeVideos: true,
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
  const [indexingVec, setIndexingVec] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [embFeedback, setEmbFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testingSearch, setTestingSearch] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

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

  const handleTestWebSearch = async () => {
    setTestingSearch(true);
    setSearchFeedback(null);
    try {
      const res = await testWebSearchConnection({ ...draft, webSearch });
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

  const updatePlantUml = (patch: Partial<typeof plantuml>) => {
    setDraft((prev) => ({
      ...prev,
      plantuml: { ...(prev.plantuml ?? plantuml), ...patch },
    }));
  };

  const handleTestEmbedding = async () => {
    const resolved = resolveEffectiveEmbeddingConfig({
      ...draft,
      embedding: { ...emb, enabled: true },
    });
    if (!resolved) {
      setEmbFeedback({
        ok: false,
        msg: isEn
          ? 'Please configure a valid Embedding Base URL, API key (or local Ollama), and model.'
          : '请先填写有效的 Embedding Base URL、密钥（或本地 Ollama）与模型 ID。',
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
    const resolved = resolveEffectiveEmbeddingConfig({
      ...draft,
      embedding: { ...emb, enabled: true },
    });
    if (!resolved) {
      setEmbFeedback({
        ok: false,
        msg: isEn
          ? 'Configure Embedding API before indexing course chunks.'
          : '请先配置可用的 Embedding API 再构建本课向量索引。',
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
      {/* Section 1: Tier 2 Semantic Embedding RAG (3A + 3B Unified) */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <Database className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">
                {isEn
                  ? 'Tier-2 Semantic Vector RAG (Optional Enhancement)'
                  : 'Tier 2 语义向量 RAG（可选增强，默认 Tier 0 离线混合已启用）'}
              </span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-embedding-enabled"
              checked={emb.enabled}
              onCheckedChange={(checked) => updateEmb({ enabled: checked })}
              aria-label={isEn ? 'Enable Tier-2 semantic embedding RAG' : '开启 Tier 2 语义向量检索'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'Reuse your active chat provider with 1 click (e.g. SiliconFlow BAAI/bge-m3) or mix with an independent Embedding API. Vectors stay isolated in local browser cache and NEVER enter .scholarkit.json.'
              : '支持一键复用当前聊天厂商（如硅基流动 BAAI/bge-m3、OpenAI、Ollama），也支持完全独立的 Embedding API 混搭。向量仅存于独立本地缓存，绝不写入 .scholarkit.json。'}
          </p>
        </div>

        {emb.enabled && (
          <div className="space-y-3 border-t border-border/75 pt-3">
            {/* 1-Click Reuse vs Independent Custom */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                {isEn ? 'Credential Source' : '向量接口来源'}
              </span>
              <div className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
                {(
                  [
                    ['reuse_chat', isEn ? 'Reuse Active Chat Provider' : '一键复用当前聊天 API'],
                    ['custom', isEn ? 'Independent Custom API' : '独立自定义 Embedding API'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`ai-embedding-mode-${mode}`}
                    onClick={() => {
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
                    : `将自动复用「${activeChatProfile.name}」的密钥与端点（${suggestedEmb.baseUrl}）`}
                </div>
                <div className="space-y-1">
                  <FormFieldHeader
                    label={isEn ? 'Embedding Model ID' : '向量模型 ID（已自动预填推荐模型）'}
                    htmlFor="ai-emb-reuse-model"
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
                    onChange={(e) =>
                      updateEmb({
                        provider: e.target.value === 'gemini' ? 'gemini' : 'openai-compatible',
                      })
                    }
                    className={inputCls}
                  >
                    <option value="openai-compatible">OpenAI / SiliconFlow / Ollama (/embeddings)</option>
                    <option value="gemini">Google Gemini (:embedContent)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <FormFieldHeader label={isEn ? 'Embedding Model' : '向量模型 ID'} htmlFor="ai-emb-model" />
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
                  <FormFieldHeader label="Base URL" htmlFor="ai-emb-url" />
                  <input
                    id="ai-emb-url"
                    type="text"
                    value={emb.baseUrl}
                    onChange={(e) => updateEmb({ baseUrl: e.target.value })}
                    placeholder="https://api.siliconflow.com/v1"
                    className={cn(inputCls, 'font-mono')}
                  />
                </div>
                <div className="space-y-1">
                  {(() => {
                    const embPortal = resolveEmbeddingKeyPortal(emb);
                    return (
                      <FormFieldHeader
                        label={isEn ? 'Embedding API Key' : '独立 API Key（本地 Ollama 可留空）'}
                        htmlFor="ai-emb-key"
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
                  <input
                    id="ai-emb-key"
                    type="password"
                    value={emb.apiKey}
                    onChange={(e) => updateEmb({ apiKey: e.target.value })}
                    placeholder="sk-..."
                    className={cn(inputCls, 'font-mono')}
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

      {/* Section 2: Independent Image Generation API (Two-Stage Chat -> Image) */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">
                {isEn
                  ? 'Independent Image Generation API (/draw & Visual Analogies)'
                  : '独立绘图 API（两阶段文本编排 → 高清插图回显）'}
              </span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-imagegen-enabled"
              checked={img.enabled}
              onCheckedChange={(checked) => updateImg({ enabled: checked })}
              aria-label={isEn ? 'Enable independent image generation API' : '启用独立绘图 API'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'Adapts SiliconFlow FLUX (image_size), OpenAI gpt-image-1/dall-e-3 (size), and Gemini Image (responseModalities). Generated WebP blobs stay in isolated local cache (LRU <= 50).'
              : '原生适配硅基流动 FLUX（image_size）、OpenAI（size）与 Gemini Image（responseModalities）。图片自动转存本地 WebP 缓存（LRU ≤ 50 张），绝不撑大导出 JSON。'}
          </p>
        </div>

        {img.enabled && (
          <div className="space-y-3 border-t border-border/75 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                {isEn ? 'Credential Source' : '绘图密钥来源'}
              </span>
              <div className="inline-flex rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
                {(
                  [
                    ['reuse_chat', isEn ? 'Reuse Active Chat Key' : '复用当前聊天密钥'],
                    ['custom', isEn ? 'Independent Image API' : '独立绘图 API 配置'],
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
                    ? `Active chat provider "${activeChatProfile.name}" is text-only and does not expose an image generation endpoint. Switch to "Independent Image API" (e.g. SiliconFlow FLUX / OpenAI Images / Gemini Image).`
                    : `当前聊天厂商「${activeChatProfile.name}」为纯文本接口，不支持复用绘图端点；请切换为「独立绘图 API 配置」（如硅基流动 FLUX / OpenAI Images / Gemini Image）。`}
                </div>
              )}
              <div className="space-y-1">
                <FormFieldHeader label={isEn ? 'Image Protocol' : '绘图接口协议'} htmlFor="ai-img-proto" />
                <select
                  id="ai-img-proto"
                  value={img.protocol}
                  onChange={(e) => updateImg({ protocol: e.target.value as AiImageProtocol })}
                  className={inputCls}
                >
                  <option value="siliconflow-images">SiliconFlow Images (image_size · FLUX/Kolors)</option>
                  <option value="openai-images">OpenAI Images (size · gpt-image-1 / dall-e-3)</option>
                  <option value="gemini-image">Google Gemini Image (responseModalities)</option>
                </select>
              </div>
              <div className="space-y-1">
                <FormFieldHeader label={isEn ? 'Image Model ID' : '绘图模型 ID'} htmlFor="ai-img-model" />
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
                    <FormFieldHeader label="Base URL" htmlFor="ai-img-url" />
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
                          label={isEn ? 'Image API Key' : '独立绘图 API Key'}
                          htmlFor="ai-img-key"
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
                    <input
                      id="ai-img-key"
                      type="password"
                      value={img.apiKey}
                      onChange={(e) => updateImg({ apiKey: e.target.value })}
                      placeholder="sk-..."
                      className={cn(inputCls, 'font-mono')}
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
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  {isEn
                    ? 'When enabled, explicit /draw runs immediately; implicit natural-language visuals use a 2.2s cancellable grace window. You can also mute auto-images per thread from the chat header.'
                    : '全局开启并配置就绪后，/draw 或明确要求生图立即启动，自然语言隐式配图会提供 2.2 秒可取消倒计时；单个会话也可在对话顶栏随时静音。'}
                </p>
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

      {/* Section 2.5: Web Search & Rich Media Retrieval (Tier A Native + Tier B Independent) */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
              <Globe className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span className="truncate">
                {isEn
                  ? 'Web Search & Rich Media Retrieval (/search)'
                  : '联网搜索与富媒体检索（/search · Tier A 原生 + Tier B 独立引擎）'}
              </span>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-websearch-enabled"
              checked={webSearch.enabled}
              onCheckedChange={(checked) => updateWebSearch({ enabled: checked })}
              aria-label={isEn ? 'Enable web search by default' : '默认开启联网搜索'}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {isEn
              ? 'Default off per turn (use /search or composer toggle for one-shot search). API keys stay strictly in Web Storage and never enter exported JSON.'
              : '默认关闭（可随时用 /search 或输入框「+」菜单单轮开启）。搜索密钥仅存浏览器 Web Storage，绝不进导出 JSON。'}
          </p>
        </div>

        <div className="space-y-3 border-t border-border/75 pt-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <FormFieldHeader
                label={isEn ? 'Search Routing Mode' : '搜索路由策略'}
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
                  {isEn ? 'Auto (Tier B provider -> Tier A native)' : '自动仲裁（独立引擎优先 → 模型原生兜底）'}
                </option>
                <option value="provider_only">
                  {isEn ? 'Independent Provider Only (Tier B)' : '仅使用独立搜索引擎（全模型享富媒体画廊）'}
                </option>
                <option value="native_only">
                  {isEn ? 'Provider Native Only (Tier A)' : '仅使用模型官方原生联网（Gemini / OpenAI / Anthropic）'}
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
                      label={isEn ? 'SearXNG Base URL (Direct fetch only)' : '自建 SearXNG 地址（仅浏览器直连，不进公共代理）'}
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
                      htmlFor="ai-ws-apikey"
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
                  id="ai-ws-apikey"
                  data-testid="ai-setting-websearch-apikey"
                  type="password"
                  value={webSearch.apiKey}
                  onChange={(e) => updateWebSearch({ apiKey: e.target.value })}
                  placeholder={webSearch.provider === 'tavily' ? 'tvly-...' : 'API Key...'}
                  className={cn(inputCls, 'font-mono')}
                />
              </div>
            )}

            <div className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-subtle/40 px-2.5 py-1.5">
              <span className="text-[11px] leading-snug text-foreground">
                {isEn ? 'Include verified web images' : '同步检索相关图片画廊'}
              </span>
              <LinearSwitch
                size="sm"
                checked={webSearch.includeImages}
                onCheckedChange={(checked) => updateWebSearch({ includeImages: checked })}
                aria-label={isEn ? 'Include web images' : '检索图片'}
              />
            </div>
            <div className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-subtle/40 px-2.5 py-1.5">
              <span className="text-[11px] leading-snug text-foreground">
                {isEn ? 'Include educational videos' : '同步检索教学视频（YouTube / B站）'}
              </span>
              <LinearSwitch
                size="sm"
                checked={webSearch.includeVideos}
                onCheckedChange={(checked) => updateWebSearch({ includeVideos: checked })}
                aria-label={isEn ? 'Include videos' : '检索视频'}
              />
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
              {isEn ? 'Test Web Search' : '测试联网搜索'}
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
      </section>

      {/* Section 3: PlantUML Opt-In Remote Renderer Privacy Settings */}
      <section className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <ShieldAlert className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
          <span>
            {isEn
              ? 'PlantUML Remote Render Privacy Gate (Mermaid is 100% Local)'
              : 'PlantUML 远程渲染隐私配置（Mermaid 全程 100% 纯本地渲染）'}
          </span>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FormFieldHeader
              label={isEn ? 'PlantUML / Kroki SVG Endpoint' : 'PlantUML / Kroki SVG 渲染端点'}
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
              : '记住允许通过上述端点自动渲染 PlantUML 图表（默认关闭，每次需手动确认）。'}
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
      </section>
    </div>
  );
}
