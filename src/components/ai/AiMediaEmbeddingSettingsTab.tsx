import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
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
  type AiConfigState,
  type AiEmbeddingConfig,
  type AiImageAspectRatio,
  type AiImageAutoTriggerPolicy,
  type AiImageGenConfig,
  type AiImageProtocol,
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
import { clearMediaCache, getMediaCacheStats } from '@/engine/media-cache';
import { suggestImageConfigForProfile } from '@/engine/ai-image';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { FormFieldHeader, LinearSwitch } from '@/components/ui/filter-checkbox';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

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
    autoTriggerPolicy: 'confirm_card',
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
  } | null>(null);
  const [testingEmb, setTestingEmb] = useState(false);
  const [indexingVec, setIndexingVec] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [embFeedback, setEmbFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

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
      <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Database className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Tier-2 Semantic Vector RAG (Optional Enhancement)'
                  : 'Tier 2 语义向量 RAG（可选增强，默认 Tier 0 离线混合已启用）'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {isEn
                ? 'Reuse your active chat provider with 1 click (e.g. SiliconFlow BAAI/bge-m3) or mix with an independent Embedding API. Vectors stay isolated in local browser cache and NEVER enter .scholarkit.json.'
                : '支持一键复用当前聊天厂商（如硅基流动 BAAI/bge-m3、OpenAI、Ollama），也支持完全独立的 Embedding API 混搭。向量仅存于独立本地缓存，绝不写入 .scholarkit.json。'}
            </p>
          </div>
          <LinearSwitch
            size="sm"
            data-testid="ai-setting-embedding-enabled"
            checked={emb.enabled}
            onCheckedChange={(checked) => updateEmb({ enabled: checked })}
            aria-label={isEn ? 'Enable Tier-2 semantic embedding RAG' : '开启 Tier 2 语义向量检索'}
          />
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
                  <FormFieldHeader
                    label={isEn ? 'Embedding API Key' : '独立 API Key（本地 Ollama 可留空）'}
                    htmlFor="ai-emb-key"
                  />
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
      <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <ImageIcon className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Independent Image Generation API (/draw & Visual Analogies)'
                  : '独立绘图 API（两阶段文本编排 → 高清插图回显）'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {isEn
                ? 'Adapts SiliconFlow FLUX (image_size), OpenAI gpt-image-1/dall-e-3 (size), and Gemini Image (responseModalities). Generated WebP blobs stay in isolated local cache (LRU <= 50).'
                : '原生适配硅基流动 FLUX（image_size）、OpenAI（size）与 Gemini Image（responseModalities）。图片自动转存本地 WebP 缓存（LRU ≤ 50 张），绝不撑大导出 JSON。'}
            </p>
          </div>
          <LinearSwitch
            size="sm"
            data-testid="ai-setting-imagegen-enabled"
            checked={img.enabled}
            onCheckedChange={(checked) => updateImg({ enabled: checked })}
            aria-label={isEn ? 'Enable independent image generation API' : '启用独立绘图 API'}
          />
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
                    <FormFieldHeader label={isEn ? 'Image API Key' : '独立绘图 API Key'} htmlFor="ai-img-key" />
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

              <div className="space-y-1">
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
              <div className="space-y-1">
                <FormFieldHeader label={isEn ? 'Trigger Policy' : '生图触发策略'} htmlFor="ai-img-policy" />
                <select
                  id="ai-img-policy"
                  value={img.autoTriggerPolicy}
                  onChange={(e) =>
                    updateImg({ autoTriggerPolicy: e.target.value as AiImageAutoTriggerPolicy })
                  }
                  className={inputCls}
                >
                  <option value="confirm_card">
                    {isEn ? 'Show prompt card & click to generate' : '生成提示词卡片后点击再生图（推荐）'}
                  </option>
                  <option value="auto_execute">
                    {isEn ? 'Auto-generate on image spec' : '识别绘图工单后自动调用生图'}
                  </option>
                  <option value="slash_draw_only">
                    {isEn ? 'Only when /draw skill is mounted' : '仅显式使用 /draw 技能时启用'}
                  </option>
                </select>
              </div>
            </div>

            {mediaStats && (
              <div className="flex items-center justify-between border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {isEn
                    ? `Local WebP Cache: ${mediaStats.count}/${mediaStats.maxItems} images (${Math.round(mediaStats.totalBytes / 1024)} KB)`
                    : `本地 WebP 缓存：${mediaStats.count}/${mediaStats.maxItems} 张（约 ${Math.round(mediaStats.totalBytes / 1024)} KB）`}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => void clearMediaCache().then(refreshStats)}
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Clear Images' : '清空图片缓存'}
                </Button>
              </div>
            )}
          </div>
        )}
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
        <div className="space-y-1">
          <FormFieldHeader
            label={isEn ? 'PlantUML / Kroki SVG Endpoint' : 'PlantUML / 自建 Kroki SVG 渲染端点'}
            htmlFor="ai-plantuml-endpoint"
          />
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
