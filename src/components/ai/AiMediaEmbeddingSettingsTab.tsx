import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_CORS_PROXY_URL,
  DEFAULT_PLANTUML_ENDPOINT,
  allowsEmptyApiKey,
  collectSecretsForRedaction,
  getActiveAiProfile,
  loadAiConfig,
  resolveEmbeddingKeyPortal,
  resolveImageKeyPortal,
  resolveRerankKeyPortal,
  resolveWebSearchKeyPortal,
  type AiConfigState,
  type AiEmbeddingConfig,
  type AiImageAspectRatio,
  type AiImageGenConfig,
  type AiImageProtocol,
  type AiModelEntry,
  type AiProfile,
  type AiRagTopologyMode,
  type AiRerankConfig,
  type AiRerankProvider,
  type AiWebSearchConfig,
  type AiWebSearchMediaPolicy,
  type AiWebSearchProvider,
  type AiWebSearchRoutingMode,
  type SecretSlotIntent,
  type SecretSlotSummary,
} from '@/engine/ai-config';
import { fetchProviderModels } from '@/engine/ai-client';
import {
  DEFAULT_RERANK_THRESHOLD,
  DEFAULT_RERANK_TOP_N,
  checkChatProfileSupportsRerankReuse,
  resolveEffectiveRerankConfig,
  suggestRerankModelForProfile,
  testRerankConnection,
} from '@/engine/ai-rerank';
import {
  reslicePrecisionCandidates,
  runPrecisionRetrievalPipeline,
  type PrecisionHitFilterReason,
  type PrecisionRetrievalResult,
} from '@/engine/ai-rag';
import {
  checkChatProfileSupportsEmbeddingReuse,
  clearVectorCache,
  evaluateDecoupledVectorCoverage,
  getVectorCacheStats,
  requestEmbeddings,
  resolveEffectiveEmbeddingConfig,
  suggestEmbeddingModelForProfile,
  syncCourseVectorIndex,
  type DecoupledVectorCoverage,
} from '@/engine/vector-store';
import {
  buildUserNotePassageChunks,
  getCoursePassageIndex,
  type PassageChunk,
} from '@/engine/rag-chunks';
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
import { UnifiedSelect } from '@/components/ui/unified-select';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { WriteOnlySecretInput } from '@/components/ui/write-only-secret-input';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const KROKI_PLANTUML_ENDPOINT = 'https://kroki.io/plantuml/svg';

const CUSTOM_RERANK_DEFAULTS: Readonly<
  Record<AiRerankProvider, { baseUrl: string; model: string }>
> = {
  'openai-compatible': {
    baseUrl: 'https://api.siliconflow.com/v1',
    model: 'BAAI/bge-reranker-v2-m3',
  },
  jina: {
    baseUrl: 'https://api.jina.ai/v1',
    model: 'jina-reranker-v2-base-multilingual',
  },
  cohere: {
    baseUrl: 'https://api.cohere.com',
    model: 'rerank-v3.5',
  },
  dashscope: {
    baseUrl: 'https://dashscope.aliyuncs.com',
    model: 'gte-rerank-v2',
  },
  voyage: {
    baseUrl: 'https://api.voyageai.com/v1',
    model: 'rerank-2',
  },
};

interface CachedSandboxSnapshot {
  semanticQuery: string;
  scoreKind: 'relevance' | 'ranking';
  candidateCount: number;
  lowConfidenceLexical: boolean;
  candidates: ReadonlyArray<{
    chunk: PassageChunk;
    bm25Score: number;
    vectorScore: number;
    rrfScore: number;
    rerankScore?: number;
  }>;
  stageTimingsMs: PrecisionRetrievalResult['stageTimingsMs'];
  queryEmbeddingMeta: PrecisionRetrievalResult['queryEmbeddingMeta'];
  rerankMeta: PrecisionRetrievalResult['rerankMeta'];
}

function describeFilterReason(
  reason: PrecisionHitFilterReason | undefined,
  isEn: boolean,
  threshold: number,
  topN: number,
): string {
  switch (reason) {
    case 'below_rerank_threshold':
      return isEn
        ? `Below threshold (${threshold.toFixed(2)})`
        : `低于严格度阈值 (${threshold.toFixed(2)})`;
    case 'top_n_trimmed':
      return isEn ? `Exceeds Top-${topN} cap` : `超出参考上限 (Top-${topN})`;
    case 'below_relative_cliff':
      return isEn ? 'Relative relevance drop-off' : '相关性断崖淘汰';
    case 'low_lexical_vector_floor':
      return isEn ? 'Below base match floor' : '低于基础匹配底线';
    default:
      return isEn ? 'Low relevance' : '低相关过滤';
  }
}

export interface MediaTabSecretProps {
  vaultLocked?: boolean;
  embeddingSummary: SecretSlotSummary;
  rerankSummary: SecretSlotSummary;
  imageGenSummary: SecretSlotSummary;
  webSearchSummary: SecretSlotSummary;
  embeddingIntent: SecretSlotIntent;
  rerankIntent: SecretSlotIntent;
  imageGenIntent: SecretSlotIntent;
  webSearchIntent: SecretSlotIntent;
  onEmbeddingIntentChange: (next: SecretSlotIntent) => void;
  onRerankIntentChange: (next: SecretSlotIntent) => void;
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
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const { activeCourse, conceptProgress } = useStudy();
  const activeChatProfile = getActiveAiProfile(draft);
  const suggestedEmb = suggestEmbeddingModelForProfile(activeChatProfile);
  const suggestedRerank = suggestRerankModelForProfile(activeChatProfile);
  const suggestedImg = suggestImageConfigForProfile(activeChatProfile);
  const reuseEmbCheck = useMemo(
    () => checkChatProfileSupportsEmbeddingReuse(activeChatProfile),
    [activeChatProfile],
  );
  const reuseRerankCheck = useMemo(
    () => checkChatProfileSupportsRerankReuse(activeChatProfile),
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

  const rerank: AiRerankConfig = draft.rerank ?? {
    enabled: false,
    mode: 'reuse_chat',
    provider: suggestedRerank.provider,
    baseUrl: suggestedRerank.baseUrl,
    apiKey: '',
    model: suggestedRerank.model,
    topN: draft.ragTopN ?? DEFAULT_RERANK_TOP_N,
    threshold: DEFAULT_RERANK_THRESHOLD,
  };

  const effectiveTopN = Math.max(
    2,
    Math.min(12, Math.round(rerank.topN ?? draft.ragTopN ?? DEFAULT_RERANK_TOP_N)),
  );
  const effectiveThreshold = Math.max(
    0,
    Math.min(0.85, Math.round((rerank.threshold ?? DEFAULT_RERANK_THRESHOLD) * 100) / 100),
  );
  const effectiveTopologyMode: AiRagTopologyMode = draft.ragTopologyMode ?? 'intent_auto';
  const enableKbAgentTools = draft.enableKbAgentTools ?? true;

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

  const courseChunks = useMemo(
    () => getCoursePassageIndex(activeCourse).chunks,
    [activeCourse],
  );
  const noteChunks = useMemo(
    () => buildUserNotePassageChunks(activeCourse, conceptProgress),
    [activeCourse, conceptProgress],
  );

  const [advancedRagOpen, setAdvancedRagOpen] = useState(false);
  const [vecStats, setVecStats] = useState<{ totalVectors: number; estimatedBytes: number } | null>(
    null,
  );
  const [coverageState, setCoverageState] = useState<DecoupledVectorCoverage | null>(null);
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

  const [testingRerank, setTestingRerank] = useState(false);
  const [fetchingRerankModels, setFetchingRerankModels] = useState(false);
  const [fetchedRerankModels, setFetchedRerankModels] = useState<AiModelEntry[]>([]);
  const [rerankFeedback, setRerankFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [sandboxQuery, setSandboxQuery] = useState('');
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxSnapshot, setSandboxSnapshot] = useState<CachedSandboxSnapshot | null>(null);
  const sandboxAbortRef = useRef<AbortController | null>(null);

  const [testingSearch, setTestingSearch] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const autoFetchedEmbFpRef = useRef<string | null>(null);
  const lastTargetEmbFpRef = useRef<string | null>(null);

  const buildRuntimeConfigForProbe = (): AiConfigState => {
    if (secrets.resolveTransientRuntimeConfig) {
      return secrets.resolveTransientRuntimeConfig();
    }
    return loadAiConfig();
  };

  const refreshCoverage = () => {
    const runtimeCfg = buildRuntimeConfigForProbe();
    const resolvedEmb = resolveEffectiveEmbeddingConfig({
      ...runtimeCfg,
      embedding: { ...(runtimeCfg.embedding ?? emb), enabled: true },
    });
    if (!emb.enabled || !resolvedEmb) {
      setCoverageState(null);
      return;
    }
    void evaluateDecoupledVectorCoverage(
      activeCourse.meta.id,
      courseChunks,
      noteChunks,
      resolvedEmb.fingerprint,
    )
      .then(setCoverageState)
      .catch(() => undefined);
  };

  const refreshStats = () => {
    void getVectorCacheStats(activeCourse.meta.id).then(setVecStats).catch(() => undefined);
    void getMediaCacheStats().then(setMediaStats).catch(() => undefined);
    refreshCoverage();
  };

  useEffect(() => {
    refreshStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse.meta.id, emb.enabled, emb.mode, emb.model, emb.baseUrl, noteChunks.length]);

  // Abort any in-flight retrieval sandbox request on unmount
  useEffect(() => {
    return () => {
      sandboxAbortRef.current?.abort();
      sandboxAbortRef.current = null;
    };
  }, []);

  const updateEmb = (patch: Partial<AiEmbeddingConfig>) => {
    setDraft((prev) => ({
      ...prev,
      embedding: { ...(prev.embedding ?? emb), ...patch },
    }));
  };

  const updateRerank = (patch: Partial<AiRerankConfig>) => {
    setDraft((prev) => {
      const nextRerank: AiRerankConfig = { ...(prev.rerank ?? rerank), ...patch };
      return {
        ...prev,
        rerank: nextRerank,
        ...(patch.topN !== undefined ? { ragTopN: patch.topN } : {}),
      };
    });
  };

  const updateTopN = (nextVal: number) => {
    const clamped = Math.max(2, Math.min(12, Math.round(nextVal)));
    setDraft((prev) => ({
      ...prev,
      ragTopN: clamped,
      rerank: { ...(prev.rerank ?? rerank), topN: clamped },
    }));
  };

  const updateTopologyMode = (nextMode: AiRagTopologyMode) => {
    setDraft((prev) => ({
      ...prev,
      ragTopologyMode: nextMode,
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

  const handleToggleRerankEnabled = (checked: boolean) => {
    setRerankFeedback(null);
    if (checked && rerank.mode === 'reuse_chat' && reuseRerankCheck.supported) {
      updateRerank({
        enabled: true,
        provider: suggestedRerank.provider,
        baseUrl: suggestedRerank.baseUrl,
        model: rerank.model.trim() || suggestedRerank.model,
      });
      return;
    }
    updateRerank({ enabled: checked });
  };

  const handleFetchRerankModels = async () => {
    if (rerank.mode === 'reuse_chat' && !reuseRerankCheck.supported) {
      setRerankFeedback({
        ok: false,
        msg: isEn
          ? reuseRerankCheck.reasonEn ?? 'Active chat provider does not expose a rerank endpoint.'
          : reuseRerankCheck.reasonZh ?? '当前主服务商暂不支持重排接口。',
      });
      return;
    }

    const runtimeCfg = buildRuntimeConfigForProbe();
    const runtimeChat = getActiveAiProfile(runtimeCfg);
    const probeProfile: AiProfile =
      rerank.mode === 'reuse_chat'
        ? {
            ...runtimeChat,
            provider: 'openai-compatible',
            baseUrl: suggestedRerank.baseUrl,
          }
        : {
            ...runtimeChat,
            id: 'rerank-probe',
            name: 'Rerank API',
            provider: 'openai-compatible',
            baseUrl: rerank.baseUrl,
            apiKey: runtimeCfg.rerank?.apiKey ?? '',
            apiKeys: runtimeCfg.rerank?.apiKey
              ? [{ id: 'rr-key', key: runtimeCfg.rerank.apiKey, label: 'Rerank', enabled: true }]
              : [],
            model: rerank.model || 'BAAI/bge-reranker-v2-m3',
          };

    setFetchingRerankModels(true);
    setRerankFeedback(null);
    try {
      const res = await fetchProviderModels({
        profile: probeProfile,
        kind: 'rerank',
        useCorsProxy: draft.useCorsProxy,
        corsProxyUrl: draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
      });
      if (!res.ok) {
        setRerankFeedback({
          ok: false,
          msg: isEn
            ? `Could not fetch rerank models (${res.message}). You can still enter the model ID manually.`
            : `自动拉取重排模型失败（${res.message}），仍可直接在下方手动填写模型 ID。`,
        });
        return;
      }
      const filtered = res.models.filter((m) => m.modelKind === 'rerank' || !m.modelKind);
      setFetchedRerankModels(filtered);
      if (filtered.length > 0 && !rerank.model.trim()) {
        updateRerank({ model: filtered[0].id });
      }
      setRerankFeedback({
        ok: true,
        msg:
          filtered.length > 0
            ? isEn
              ? `Fetched ${filtered.length} rerank models`
              : `已拉取 ${filtered.length} 个可用重排模型，点击即可选用`
            : isEn
              ? 'Connected, no rerank models advertised in list. Enter model ID manually.'
              : '接口已连通，列表未标注专用重排模型，请直接填写模型 ID。',
      });
    } catch (err) {
      setRerankFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setFetchingRerankModels(false);
    }
  };

  const handleTestRerank = async () => {
    const runtimeCfg = buildRuntimeConfigForProbe();
    const resolved = resolveEffectiveRerankConfig({
      ...runtimeCfg,
      rerank: { ...(runtimeCfg.rerank ?? rerank), enabled: true },
    });
    if (!resolved) {
      setRerankFeedback({
        ok: false,
        msg:
          rerank.mode === 'reuse_chat' && !reuseRerankCheck.supported
            ? (isEn ? reuseRerankCheck.reasonEn : reuseRerankCheck.reasonZh) ??
              (isEn
                ? 'Active provider does not support rerank reuse.'
                : '当前服务商不支持重排复用，请切换为独立自定义重排 API。')
            : isEn
              ? 'Please provide a valid Rerank Base URL, API key (or local endpoint), and model ID.'
              : '请先填写完整的重排接口地址、密钥（本地服务可留空）与模型 ID。',
      });
      return;
    }

    setTestingRerank(true);
    setRerankFeedback(null);
    try {
      const probeRes = await testRerankConnection(resolved, {
        useCorsProxy: draft.useCorsProxy,
        corsProxyUrl: draft.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
        aiConfig: runtimeCfg,
      });
      setRerankFeedback({
        ok: probeRes.ok,
        msg: probeRes.ok
          ? isEn
            ? `Connected (${resolved.model} · ${probeRes.latencyMs}ms · top=${(probeRes.topScore ?? 0).toFixed(3)})`
            : `重排连通成功（${resolved.model} · ${probeRes.latencyMs}ms · 匹配度 ${(probeRes.topScore ?? 0).toFixed(3)}）`
          : probeRes.message,
      });
    } catch (err) {
      setRerankFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingRerank(false);
    }
  };

  const handleRunRetrievalSandbox = async () => {
    const q = sandboxQuery.trim();
    if (!q) return;

    const runtimeCfg = buildRuntimeConfigForProbe();
    const configuredSecrets = collectSecretsForRedaction(runtimeCfg);
    if (configuredSecrets.some((s) => s.length >= 8 && q.includes(s))) {
      setSandboxError(
        isEn
          ? 'Blocked: test query appears to contain a configured API secret.'
          : '安全拦截：测试问句疑似包含已配置的接口密钥，已阻止发送。',
      );
      return;
    }

    sandboxAbortRef.current?.abort();
    const controller = new AbortController();
    sandboxAbortRef.current = controller;

    setSandboxRunning(true);
    setSandboxError(null);
    try {
      const res = await runPrecisionRetrievalPipeline({
        course: activeCourse,
        userQuery: q,
        aiConfig: runtimeCfg,
        noteChunks,
        topNOverride: effectiveTopN,
        thresholdOverride: effectiveThreshold,
        topologyModeOverride: effectiveTopologyMode,
        signal: controller.signal,
        secrets: configuredSecrets,
      });
      if (controller.signal.aborted) return;

      const inferredLowConfLex = res.allCandidates.some(
        (c) => c.filterReason === 'low_lexical_vector_floor' && c.bm25Score > 0,
      );
      setSandboxSnapshot({
        semanticQuery: res.semanticQuery,
        scoreKind: res.scoreKind,
        candidateCount: res.candidateCount,
        lowConfidenceLexical: inferredLowConfLex,
        candidates: res.allCandidates.map((h) => ({
          chunk: h.chunk,
          bm25Score: h.bm25Score,
          vectorScore: h.vectorScore,
          rrfScore: res.scoreKind === 'ranking' ? h.score : h.bm25Score + h.vectorScore,
          ...(h.rerankScore !== undefined ? { rerankScore: h.rerankScore } : {}),
        })),
        stageTimingsMs: res.stageTimingsMs,
        queryEmbeddingMeta: res.queryEmbeddingMeta,
        rerankMeta: res.rerankMeta,
      });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setSandboxError(err instanceof Error ? err.message : String(err));
    } finally {
      if (sandboxAbortRef.current === controller) {
        sandboxAbortRef.current = null;
        setSandboxRunning(false);
      }
    }
  };

  // 0ms local re-slice on Top-N / Threshold slider drag — ZERO extra network requests!
  const sandboxSliced = useMemo(() => {
    if (!sandboxSnapshot) return null;
    return reslicePrecisionCandidates({
      candidates: sandboxSnapshot.candidates,
      scoreKind: sandboxSnapshot.scoreKind,
      topN: effectiveTopN,
      threshold: effectiveThreshold,
      lowConfidenceLexical: sandboxSnapshot.lowConfidenceLexical,
    });
  }, [sandboxSnapshot, effectiveTopN, effectiveThreshold]);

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

  const vaultLocked = Boolean(secrets.vaultLocked);
  const inputCls =
    'sk-field-input h-10 w-full rounded-lg border border-border bg-surface px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed';

  const readyCourseCount = emb.enabled
    ? (coverageState?.courseCached ?? 0)
    : courseChunks.length;
  const totalCourseCount = courseChunks.length;
  const coursePct =
    totalCourseCount > 0 ? Math.min(100, Math.round((readyCourseCount / totalCourseCount) * 100)) : 100;
  const readyNoteCount = emb.enabled ? (coverageState?.noteCached ?? 0) : noteChunks.length;
  const totalNoteCount = noteChunks.length;
  const notePct =
    totalNoteCount > 0 ? Math.min(100, Math.round((readyNoteCount / totalNoteCount) * 100)) : 100;
  const showBasicProgressBars =
    indexingVec ||
    (emb.enabled &&
      ((totalCourseCount > 0 && readyCourseCount < totalCourseCount) ||
        (totalNoteCount > 0 && readyNoteCount < totalNoteCount)));

  const activeThresholdPreset =
    Math.abs(effectiveThreshold - 0.25) < 0.005
      ? '0.25'
      : Math.abs(effectiveThreshold - 0.35) < 0.005
        ? '0.35'
        : Math.abs(effectiveThreshold - 0.5) < 0.005
          ? '0.50'
          : null;

  const renderDecoupledProgressBars = () => (
    <div
      data-testid="ai-rag-decoupled-progress"
      className="grid grid-cols-1 gap-2 rounded-lg border border-border/75 bg-surface-subtle/40 p-2.5 text-[10.5px] sm:grid-cols-2"
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 tabular-nums">
          <span className="font-medium text-foreground">
            {isEn ? 'Course Body Notes' : '课程主体笔记'}
          </span>
          <span className="font-mono text-muted-foreground">
            {readyCourseCount} / {totalCourseCount} ({coursePct}%)
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
          <div
            style={{ width: `${coursePct}%` }}
            className={cn(
              'h-full transition-all',
              coursePct >= 95 ? 'bg-sem-ok' : 'bg-primary',
            )}
          />
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 tabular-nums">
          <span className="font-medium text-foreground">
            {isEn ? 'Personal Notes & Annotations' : '个人新增笔记与批注'}
          </span>
          <span className="font-mono text-muted-foreground">
            {totalNoteCount > 0
              ? `${readyNoteCount} / ${totalNoteCount} (${notePct}%)`
              : isEn
                ? 'Auto-syncs when added'
                : '新增后自动增量学习'}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
          <div
            style={{ width: `${totalNoteCount > 0 ? notePct : 100}%` }}
            className="h-full bg-primary/80 transition-all"
          />
        </div>
      </div>
    </div>
  );

  return (
    <div data-testid="ai-settings-media-embedding-tab" className="space-y-4">
      {/* Section 1: Student-Friendly 2-Tier Course Note Retrieval Workbench */}
      <section
        data-testid="ai-rag-basic-tier"
        className="rounded-xl border border-border bg-surface p-4 space-y-3.5"
      >
        {/* Basic Control 1: Course Note Readiness Badge */}
        <div className="rounded-lg border border-border/80 bg-surface-subtle/35 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
              <CheckCircle2
                className={cn(
                  'h-4 w-4 shrink-0',
                  !emb.enabled || coursePct >= 95 ? 'text-sem-ok' : 'text-primary',
                )}
                strokeWidth={1.75}
              />
              <span data-testid="ai-rag-readiness-badge" className="truncate">
                {t('ai.rag.statusReady', {
                  ready: readyCourseCount,
                  total: totalCourseCount,
                })}
              </span>
            </div>
            {emb.enabled && readyCourseCount < totalCourseCount && (
              <Button
                type="button"
                size="2xs"
                variant="outline"
                data-testid="ai-rag-basic-sync-btn"
                disabled={indexingVec || testingEmb}
                onClick={() => void handleBuildCourseVectors()}
              >
                {indexingVec ? (
                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                ) : (
                  <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                )}
                {indexingVec && syncProgress
                  ? `${syncProgress.done}/${syncProgress.total}`
                  : isEn
                    ? 'Learn Notes Now'
                    : '立即学习本课笔记'}
              </Button>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t('ai.rag.statusSyncNote')}
          </p>
          {showBasicProgressBars && renderDecoupledProgressBars()}
        </div>

        {/* Basic Control 2: 1-Click Precision Note Filtering (`rerank.enabled`) */}
        <div className="space-y-2 border-t border-border/70 pt-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                <span>{t('ai.rag.rerankToggleTitle')}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t('ai.rag.rerankToggleDesc')}
              </p>
            </div>
            <LinearSwitch
              size="sm"
              data-testid="ai-setting-rerank-enabled"
              checked={rerank.enabled}
              onCheckedChange={handleToggleRerankEnabled}
              aria-label={t('ai.rag.rerankToggleTitle')}
            />
          </div>

          {rerank.enabled && (
            <div className="rounded-lg border border-border/75 bg-surface-subtle/45 px-3 py-2 space-y-1.5 text-[11px]">
              {rerank.mode === 'reuse_chat' && !reuseRerankCheck.supported ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-foreground">
                  <span className="min-w-0 flex-1 text-sem-warn">
                    {isEn ? reuseRerankCheck.reasonEn : reuseRerankCheck.reasonZh}
                  </span>
                  <Button
                    type="button"
                    size="2xs"
                    variant="outline"
                    disabled={vaultLocked}
                    data-testid="ai-rerank-switch-custom-btn"
                    onClick={() => {
                      if (vaultLocked) return;
                      updateRerank({
                        mode: 'custom',
                        provider: 'openai-compatible',
                        baseUrl:
                          rerank.baseUrl.trim() ||
                          CUSTOM_RERANK_DEFAULTS['openai-compatible'].baseUrl,
                        model:
                          rerank.model.trim() ||
                          CUSTOM_RERANK_DEFAULTS['openai-compatible'].model,
                      });
                      setAdvancedRagOpen(true);
                    }}
                  >
                    {isEn ? 'Configure Custom API' : '配置独立重排接口'}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-muted-foreground">
                    {isEn ? 'Active filter model: ' : '当前筛选模型：'}
                    <code className="font-mono font-medium text-foreground">
                      {rerank.model.trim() || suggestedRerank.model}
                    </code>
                  </span>
                  <Button
                    type="button"
                    size="2xs"
                    variant="outline"
                    data-testid="ai-rerank-quick-test-btn"
                    disabled={testingRerank}
                    onClick={() => void handleTestRerank()}
                  >
                    {testingRerank ? (
                      <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                    )}
                    {isEn ? 'Test Connection' : '测试连通'}
                  </Button>
                </div>
              )}

              {rerankFeedback && (
                <div
                  data-testid="ai-rerank-feedback"
                  className={cn(
                    'rounded border px-2 py-1 text-[10.5px]',
                    rerankFeedback.ok
                      ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                      : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                  )}
                >
                  {rerankFeedback.msg}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Basic Control 3: Allow AI Autonomous Course Note Lookups (`enableKbAgentTools`) */}
        <div className="flex items-start justify-between gap-3 border-t border-border/70 pt-3">
          <div className="min-w-0 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <span>{t('ai.rag.kbToolsToggleTitle')}</span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t('ai.rag.kbToolsToggleDesc')}
            </p>
          </div>
          <LinearSwitch
            size="sm"
            data-testid="ai-setting-kb-tools-enabled"
            checked={enableKbAgentTools}
            onCheckedChange={(checked) =>
              setDraft((prev) => ({ ...prev, enableKbAgentTools: checked }))
            }
            aria-label={t('ai.rag.kbToolsToggleTitle')}
          />
        </div>

        {/* Tier 2: Default-Collapsed Advanced Retrieval Tuning & Hit Sandbox */}
        <div
          data-testid="ai-rag-advanced-section"
          data-open={advancedRagOpen ? 'true' : 'false'}
          className="rounded-xl border border-border bg-surface-subtle/30"
        >
          <button
            type="button"
            data-testid="ai-rag-advanced-toggle"
            aria-expanded={advancedRagOpen}
            onClick={() => setAdvancedRagOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-surface-subtle/60 cursor-pointer"
          >
            <div className="flex min-w-0 items-center gap-2">
              {advancedRagOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              )}
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-primary/80" strokeWidth={1.75} />
              <span className="truncate text-xs font-semibold text-foreground">
                {t('ai.rag.advancedSectionTitle')}
              </span>
            </div>
            <span className="shrink-0 rounded border border-border/70 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
              Top-{effectiveTopN} · {effectiveThreshold.toFixed(2)}
            </span>
          </button>

          {advancedRagOpen && (
            <div className="space-y-4 border-t border-border/70 px-3.5 py-3.5">
              {/* 1. Decoupled Course vs Personal Note Progress Overview */}
              {renderDecoupledProgressBars()}

              {/* 2. Rerank Provider Source & Custom Endpoint Settings */}
              <div className="rounded-lg border border-border/80 bg-surface p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-foreground">
                    {isEn ? 'Precision Rerank Service' : '精准筛选重排服务来源'}
                  </span>
                  <SegmentedControl
                    size="xs"
                    data-testid="ai-rerank-mode-segmented"
                    ariaLabel={isEn ? 'Rerank credential mode' : '重排服务来源'}
                    value={rerank.mode}
                    onChange={(nextMode) => {
                      if (vaultLocked) return;
                      setFetchedRerankModels([]);
                      setRerankFeedback(null);
                      if (nextMode === 'reuse_chat') {
                        updateRerank({
                          mode: 'reuse_chat',
                          provider: suggestedRerank.provider,
                          baseUrl: suggestedRerank.baseUrl,
                          model: suggestedRerank.model,
                        });
                      } else {
                        const def = CUSTOM_RERANK_DEFAULTS[rerank.provider ?? 'openai-compatible'];
                        updateRerank({
                          mode: 'custom',
                          baseUrl: rerank.baseUrl.trim() || def.baseUrl,
                          model: rerank.model.trim() || def.model,
                        });
                      }
                    }}
                    items={[
                      {
                        id: 'reuse_chat',
                        label: t('ai.rag.rerankModeReuse'),
                        disabled: vaultLocked,
                        'data-testid': 'ai-rerank-mode-reuse_chat',
                      },
                      {
                        id: 'custom',
                        label: t('ai.rag.rerankModeCustom'),
                        disabled: vaultLocked,
                        'data-testid': 'ai-rerank-mode-custom',
                      },
                    ]}
                  />
                </div>

                {rerank.mode === 'reuse_chat' ? (
                  <div className="space-y-2">
                    <div className="text-[11px] text-muted-foreground">
                      {isEn
                        ? `Reusing "${activeChatProfile.name}" (${suggestedRerank.baseUrl})`
                        : `复用「${activeChatProfile.name}」的密钥与地址（${suggestedRerank.baseUrl}）`}
                    </div>
                    {!reuseRerankCheck.supported && (
                      <div
                        data-testid="ai-rerank-reuse-unsupported-warning"
                        className="rounded-lg border border-sem-warn/45 bg-sem-warn-soft/35 px-2.5 py-1.5 text-[11px] text-foreground"
                      >
                        {isEn ? reuseRerankCheck.reasonEn : reuseRerankCheck.reasonZh}
                      </div>
                    )}
                    <div className="space-y-1">
                      <FormFieldHeader
                        label={isEn ? 'Rerank Model ID' : '重排模型 ID'}
                        htmlFor="ai-rerank-reuse-model"
                        action={
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-testid="ai-rerank-fetch-models-btn"
                              disabled={fetchingRerankModels || !reuseRerankCheck.supported}
                              onClick={() => void handleFetchRerankModels()}
                            >
                              {fetchingRerankModels ? (
                                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                              ) : (
                                <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                              )}
                              {isEn ? 'Fetch Models' : '拉取模型'}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-testid="ai-rerank-test-btn"
                              disabled={testingRerank || !reuseRerankCheck.supported}
                              onClick={() => void handleTestRerank()}
                            >
                              {testingRerank ? (
                                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                              )}
                              {t('ai.rag.testRerank')}
                            </Button>
                          </div>
                        }
                      />
                      <input
                        id="ai-rerank-reuse-model"
                        data-testid="ai-rerank-model-input"
                        type="text"
                        value={rerank.model}
                        onChange={(e) => updateRerank({ model: e.target.value })}
                        placeholder={suggestedRerank.model}
                        className={cn(inputCls, 'font-mono')}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <FormFieldHeader
                        label={isEn ? 'Rerank Provider' : '重排协议厂商'}
                        htmlFor="ai-rerank-provider"
                      />
                      <UnifiedSelect<AiRerankProvider>
                        id="ai-rerank-provider"
                        data-testid="ai-rerank-provider-select"
                        size="md"
                        disabled={vaultLocked}
                        ariaLabel={isEn ? 'Rerank Provider' : '重排协议厂商'}
                        value={rerank.provider}
                        onChange={(nextProv) => {
                          if (vaultLocked) return;
                          const prevDef = CUSTOM_RERANK_DEFAULTS[rerank.provider];
                          const nextDef = CUSTOM_RERANK_DEFAULTS[nextProv];
                          setFetchedRerankModels([]);
                          updateRerank({
                            provider: nextProv,
                            baseUrl:
                              !rerank.baseUrl.trim() || rerank.baseUrl === prevDef?.baseUrl
                                ? nextDef.baseUrl
                                : rerank.baseUrl,
                            model:
                              !rerank.model.trim() || rerank.model === prevDef?.model
                                ? nextDef.model
                                : rerank.model,
                          });
                        }}
                        className="w-full"
                        wrapOptionLabels
                        options={[
                          {
                            value: 'openai-compatible',
                            label: 'OpenAI Compatible / SiliconFlow / vLLM (/rerank)',
                          },
                          { value: 'jina', label: 'Jina Reranker (/v1/rerank)' },
                          { value: 'cohere', label: 'Cohere Rerank (/v2/rerank)' },
                          { value: 'dashscope', label: 'DashScope (gte-rerank)' },
                          { value: 'voyage', label: 'Voyage AI Rerank (/v1/rerank)' },
                        ]}
                      />
                    </div>

                    <div className="space-y-1">
                      <FormFieldHeader
                        label={isEn ? 'Rerank Model ID' : '重排模型 ID'}
                        htmlFor="ai-rerank-custom-model"
                        action={
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            data-testid="ai-rerank-fetch-models-btn"
                            disabled={fetchingRerankModels}
                            onClick={() => void handleFetchRerankModels()}
                          >
                            {fetchingRerankModels ? (
                              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                            ) : (
                              <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                            )}
                            {isEn ? 'Fetch Models' : '拉取模型'}
                          </Button>
                        }
                      />
                      <input
                        id="ai-rerank-custom-model"
                        data-testid="ai-rerank-model-input"
                        type="text"
                        value={rerank.model}
                        onChange={(e) => updateRerank({ model: e.target.value })}
                        placeholder={CUSTOM_RERANK_DEFAULTS[rerank.provider]?.model ?? 'BAAI/bge-reranker-v2-m3'}
                        className={cn(inputCls, 'font-mono')}
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <FormFieldHeader
                        label={isEn ? 'Server Address (Base URL)' : '重排接口地址 (Base URL)'}
                        htmlFor="ai-rerank-url"
                      />
                      <input
                        id="ai-rerank-url"
                        data-testid="ai-rerank-baseurl-input"
                        type="text"
                        disabled={vaultLocked}
                        value={rerank.baseUrl}
                        onChange={(e) => {
                          if (vaultLocked) return;
                          updateRerank({ baseUrl: e.target.value });
                        }}
                        placeholder={CUSTOM_RERANK_DEFAULTS[rerank.provider]?.baseUrl ?? 'https://api.siliconflow.com/v1'}
                        className={cn(inputCls, 'font-mono')}
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      {(() => {
                        const rrPortal = resolveRerankKeyPortal(rerank);
                        return (
                          <FormFieldHeader
                            label={
                              isEn
                                ? 'Rerank API Key (leave empty for local server)'
                                : '独立重排 API Key（本地自建服务可留空）'
                            }
                            action={
                              <a
                                href={rrPortal.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="ai-rerank-key-portal"
                                className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors"
                              >
                                <span>{isEn ? rrPortal.labelEn : rrPortal.labelZh}</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                              </a>
                            }
                          />
                        );
                      })()}
                      <WriteOnlySecretInput
                        testId="ai-setting-rerank-apikey"
                        summary={secrets.rerankSummary}
                        intent={secrets.rerankIntent}
                        onIntentChange={secrets.onRerankIntentChange}
                        onRequestUnlock={secrets.onRequestUnlock}
                        placeholder="sk-..."
                      />
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="ai-rerank-test-btn"
                        disabled={testingRerank}
                        onClick={() => void handleTestRerank()}
                      >
                        {testingRerank ? (
                          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        {t('ai.rag.testRerank')}
                      </Button>
                    </div>
                  </div>
                )}

                {fetchedRerankModels.length > 0 && (
                  <div
                    data-testid="ai-rerank-fetched-models"
                    className="rounded-lg border border-border/80 bg-surface-subtle/40 p-2 space-y-1.5"
                  >
                    <div className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn
                        ? `Available rerank models (${fetchedRerankModels.length}):`
                        : `已识别的重排模型（${fetchedRerankModels.length} 个，点击选用）：`}
                    </div>
                    <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto sk-scroll-pane">
                      {fetchedRerankModels.map((m) => {
                        const active = rerank.model.trim() === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateRerank({ model: m.id })}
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

                {rerankFeedback && !rerank.enabled && (
                  <div
                    data-testid="ai-rerank-advanced-feedback"
                    className={cn(
                      'rounded-lg border px-2.5 py-1.5 text-[11px]',
                      rerankFeedback.ok
                        ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-foreground'
                        : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core',
                    )}
                  >
                    {rerankFeedback.msg}
                  </div>
                )}
              </div>

              {/* 3. Precision Tuning Controls (Top-N, 3-Tier Threshold Presets + Slider, Topology Mode) */}
              <div className="rounded-lg border border-border/80 bg-surface p-3 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Top-N Slider (2..12) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label htmlFor="ai-rag-topn-range" className="font-medium text-foreground">
                        {t('ai.rag.topNLabel')}
                      </label>
                      <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-foreground tabular-nums">
                        {isEn ? `${effectiveTopN} passages` : `${effectiveTopN} 段`}
                      </span>
                    </div>
                    <input
                      id="ai-rag-topn-range"
                      data-testid="ai-rag-topn-slider"
                      type="range"
                      min={2}
                      max={12}
                      step={1}
                      value={effectiveTopN}
                      onChange={(e) => updateTopN(Number(e.target.value))}
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>

                  {/* Relevance Threshold 3-Tier Presets + Fine Slider (0.00..0.85) */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <label
                        htmlFor="ai-rag-threshold-range"
                        className="font-medium text-foreground"
                      >
                        {t('ai.rag.thresholdLabel')}
                      </label>
                      <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] font-semibold text-foreground tabular-nums">
                        {effectiveThreshold.toFixed(2)}
                      </span>
                    </div>
                    <div
                      data-testid="ai-rag-threshold-presets"
                      className="flex flex-wrap items-center gap-1"
                    >
                      {(
                        [
                          ['0.25', 0.25, t('ai.rag.thresholdLoose')],
                          ['0.35', 0.35, t('ai.rag.thresholdBalanced')],
                          ['0.50', 0.5, t('ai.rag.thresholdStrict')],
                        ] as const
                      ).map(([presetKey, numVal, label]) => {
                        const active = activeThresholdPreset === presetKey;
                        return (
                          <button
                            key={presetKey}
                            type="button"
                            data-testid={`ai-rag-threshold-preset-${presetKey}`}
                            onClick={() => updateRerank({ threshold: numVal })}
                            className={cn(
                              'rounded-md border px-2 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                              active
                                ? 'border-primary bg-primary-soft/55 font-semibold text-foreground'
                                : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      id="ai-rag-threshold-range"
                      data-testid="ai-rag-threshold-slider"
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.01}
                      value={effectiveThreshold}
                      onChange={(e) =>
                        updateRerank({
                          threshold: Math.round(Number(e.target.value) * 100) / 100,
                        })
                      }
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>
                </div>

                {/* Topology Expansion Mode */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/65 pt-2.5">
                  <span className="text-[11px] font-medium text-foreground">
                    {t('ai.rag.topologyLabel')}
                  </span>
                  <SegmentedControl
                    size="xs"
                    data-testid="ai-rag-topology-segmented"
                    ariaLabel={t('ai.rag.topologyLabel')}
                    value={effectiveTopologyMode}
                    onChange={updateTopologyMode}
                    items={[
                      {
                        id: 'intent_auto',
                        label: t('ai.rag.topologyIntentAuto'),
                        'data-testid': 'ai-rag-topology-intent_auto',
                      },
                      {
                        id: 'focus_only',
                        label: t('ai.rag.topologyFocusOnly'),
                        'data-testid': 'ai-rag-topology-focus_only',
                      },
                      {
                        id: 'always_neighbors',
                        label: t('ai.rag.topologyAlwaysNeighbors'),
                        'data-testid': 'ai-rag-topology-always_neighbors',
                      },
                    ]}
                  />
                </div>
              </div>

              {/* 4. Built-in Retrieval Hit Sandbox (`检索效果测试台` — 0ms local slider re-slicing!) */}
              <div
                data-testid="ai-rag-sandbox"
                className="rounded-lg border border-border/80 bg-surface p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                    <Search className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    <span>{t('ai.rag.sandboxTitle')}</span>
                  </span>
                  {sandboxSnapshot && (
                    <span className="text-[10px] text-muted-foreground">
                      {isEn
                        ? 'Drag Top-N or Threshold above to preview instant 0-cost re-filtering'
                        : '拖动上方段数或严格度滑块可 0 延迟即时预览裁剪效果，不重复请求接口'}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    data-testid="ai-rag-sandbox-input"
                    value={sandboxQuery}
                    onChange={(e) => setSandboxQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleRunRetrievalSandbox();
                      }
                    }}
                    placeholder={t('ai.rag.sandboxPlaceholder')}
                    className={cn(inputCls, 'flex-1')}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="ai-rag-sandbox-run-btn"
                    disabled={sandboxRunning || !sandboxQuery.trim()}
                    onClick={() => void handleRunRetrievalSandbox()}
                    className="h-10 shrink-0 px-3.5"
                  >
                    {sandboxRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                    {t('ai.rag.sandboxRun')}
                  </Button>
                </div>

                {sandboxError && (
                  <div
                    data-testid="ai-rag-sandbox-error"
                    className="rounded-lg border border-sem-core/40 bg-sem-core-soft/35 px-2.5 py-1.5 text-[11px] text-sem-core"
                  >
                    {sandboxError}
                  </div>
                )}

                {sandboxSnapshot && sandboxSliced && (
                  <div data-testid="ai-rag-sandbox-results" className="space-y-2.5 pt-1">
                    {/* Stage Latency Bar */}
                    <div
                      data-testid="ai-rag-sandbox-latency-bar"
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border/70 bg-surface-subtle/50 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground tabular-nums"
                    >
                      <span className="font-semibold text-foreground">
                        {isEn
                          ? `Total ${sandboxSnapshot.stageTimingsMs.totalMs}ms`
                          : `总耗时 ${sandboxSnapshot.stageTimingsMs.totalMs}ms`}
                      </span>
                      <span>
                        {isEn ? 'Query Vec: ' : '提问向量: '}
                        {sandboxSnapshot.queryEmbeddingMeta.used
                          ? `${sandboxSnapshot.stageTimingsMs.embedMs}ms${sandboxSnapshot.queryEmbeddingMeta.cacheHit ? (isEn ? ' (cached)' : ' (缓存)') : ''}`
                          : isEn
                            ? 'off'
                            : '未启用'}
                      </span>
                      <span>
                        {isEn ? 'Recall: ' : '粗召回: '}
                        {sandboxSnapshot.stageTimingsMs.recallMs}ms ({sandboxSnapshot.candidateCount})
                      </span>
                      <span>
                        {isEn ? 'Rerank: ' : '重排: '}
                        {sandboxSnapshot.rerankMeta.used
                          ? `${sandboxSnapshot.stageTimingsMs.rerankMs}ms${sandboxSnapshot.rerankMeta.cacheHit ? (isEn ? ' (cached)' : ' (缓存)') : ''}`
                          : sandboxSnapshot.rerankMeta.degraded
                            ? isEn
                              ? 'fallback'
                              : '已回退初排'
                            : isEn
                              ? 'off'
                              : '未开启'}
                      </span>
                    </div>

                    {sandboxSnapshot.rerankMeta.persistentError && (
                      <div
                        data-testid="ai-rag-sandbox-rerank-alert"
                        className="flex items-center gap-1.5 rounded-lg border border-sem-core/40 bg-sem-core-soft/35 px-2.5 py-1.5 text-[11px] font-medium text-sem-core"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>
                          {t('ai.rag.rerankConfigAlert', {
                            status: sandboxSnapshot.rerankMeta.httpStatus ?? 404,
                          })}
                        </span>
                      </div>
                    )}

                    {/* Kept Passages List */}
                    <div data-testid="ai-rag-sandbox-kept-list" className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-foreground">
                        {isEn
                          ? `Kept High-Relevance Passages (${sandboxSliced.keptHits.length})`
                          : `保留的高相关段落（${sandboxSliced.keptHits.length} 段）`}
                      </div>
                      {sandboxSliced.keptHits.length === 0 ? (
                        <div className="rounded-md border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground">
                          {isEn
                            ? '0 passages met the current threshold — strict empty abstention avoids injecting off-topic noise.'
                            : '当前严格度下 0 段笔记达标（执行宁缺毋滥策略，绝不强塞无关背景内容）。'}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {sandboxSliced.keptHits.map((hit, idx) => {
                            const barPct =
                              hit.scoreKind === 'relevance'
                                ? Math.max(4, Math.min(100, Math.round(hit.score * 100)))
                                : Math.max(
                                    10,
                                    Math.min(
                                      100,
                                      Math.round(
                                        (hit.score /
                                          Math.max(0.0001, sandboxSliced.keptHits[0]?.score ?? 1)) *
                                          100,
                                      ),
                                    ),
                                  );
                            const isUserNote = hit.chunk.blockType === 'user_note';
                            return (
                              <div
                                key={hit.chunk.chunkId}
                                data-testid="ai-rag-sandbox-kept-item"
                                className="rounded-md border border-sem-ok/35 bg-sem-ok-soft/20 p-2 space-y-1 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                                    <span className="rounded bg-sem-ok/15 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-sem-ok">
                                      #{idx + 1}
                                    </span>
                                    <span className="truncate">
                                      {isEn ? hit.chunk.titleEn || hit.chunk.title : hit.chunk.title}
                                    </span>
                                    {isUserNote && (
                                      <span className="rounded border border-primary/30 bg-primary-soft/45 px-1.5 py-0.2 text-[9.5px] text-primary">
                                        {isEn ? 'My Note' : '个人笔记'}
                                      </span>
                                    )}
                                  </span>
                                  <span className="font-mono text-[10.5px] font-semibold text-sem-ok tabular-nums">
                                    {hit.scoreKind === 'relevance'
                                      ? hit.score.toFixed(3)
                                      : `RRF ${hit.score.toFixed(3)}`}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                                  <div
                                    style={{ width: `${barPct}%` }}
                                    className="h-full bg-sem-ok transition-all"
                                  />
                                </div>
                                <p className="line-clamp-2 text-[10.5px] leading-snug text-muted-foreground break-words">
                                  {(
                                    (isEn
                                      ? hit.chunk.textEn || hit.chunk.textZh
                                      : hit.chunk.textZh || hit.chunk.textEn) ||
                                    hit.chunk.combinedText
                                  ).slice(0, 180)}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Collapsible Filtered Noise List */}
                    {sandboxSliced.filteredHits.length > 0 && (
                      <details
                        data-testid="ai-rag-sandbox-filtered-details"
                        className="rounded-md border border-border/75 bg-surface-subtle/35 px-2.5 py-1.5 text-[11px]"
                      >
                        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                          {isEn
                            ? `Filtered Noise (${sandboxSliced.filteredHits.length} passages excluded)`
                            : `已自动过滤的无关/超限内容（${sandboxSliced.filteredHits.length} 段，点击展开）`}
                        </summary>
                        <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
                          {sandboxSliced.filteredHits.map((hit) => (
                            <div
                              key={hit.chunk.chunkId}
                              data-testid="ai-rag-sandbox-filtered-item"
                              className="rounded border border-border/65 bg-surface px-2 py-1.5 space-y-0.5 text-[10.5px]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                                <span className="min-w-0 flex-1 truncate font-medium text-foreground/85">
                                  {isEn ? hit.chunk.titleEn || hit.chunk.title : hit.chunk.title}
                                </span>
                                <span className="shrink-0 font-mono text-muted-foreground">
                                  {hit.scoreKind === 'relevance'
                                    ? hit.score.toFixed(3)
                                    : `RRF ${hit.score.toFixed(3)}`}{' '}
                                  ·{' '}
                                  {describeFilterReason(
                                    hit.filterReason,
                                    isEn,
                                    effectiveThreshold,
                                    effectiveTopN,
                                  )}
                                </span>
                              </div>
                              <p className="line-clamp-1 text-[10px] text-muted-foreground break-words">
                                {(
                                  (isEn
                                    ? hit.chunk.textEn || hit.chunk.textZh
                                    : hit.chunk.textZh || hit.chunk.textEn) ||
                                  hit.chunk.combinedText
                                ).slice(0, 140)}
                              </p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </div>

              {/* 5. Semantic Vector Search Enhancement (Embedding Engine Configuration) */}
              <div className="rounded-lg border border-border/80 bg-surface p-3 space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold leading-snug text-foreground">
                      <Database className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                      <span className="truncate">
                        {isEn
                          ? 'Deep Semantic Vector Search (Optional Enhancement)'
                          : '深度语义向量搜索（跨表述近义召回增强）'}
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
                  <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                    {isEn
                      ? 'Reuse your active chat provider or connect a dedicated embedding API so AI finds conceptually similar notes even with different wording.'
                      : '开启后可按语义理解查找不同表述的相关笔记。向量缓存仅保存在本机浏览器，不写入进度备份文件。'}
                  </p>
                </div>

                {emb.enabled && (
                  <div className="space-y-3 border-t border-border/75 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-foreground">
                        {isEn ? 'Credential Source' : '向量接口来源'}
                      </span>
                      <SegmentedControl
                        size="xs"
                        ariaLabel={isEn ? 'Embedding credential mode' : '向量接口来源'}
                        value={emb.mode}
                        onChange={(mode) => {
                          if (vaultLocked) return;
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
                        items={[
                          {
                            id: 'reuse_chat',
                            label: isEn ? 'Reuse Active Chat Provider' : '一键复用当前聊天 API',
                            disabled: vaultLocked,
                            'data-testid': 'ai-embedding-mode-reuse_chat',
                          },
                          {
                            id: 'custom',
                            label: isEn ? 'Independent Custom API' : '独立向量接口',
                            disabled: vaultLocked,
                            'data-testid': 'ai-embedding-mode-custom',
                          },
                        ]}
                      />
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
                          <UnifiedSelect<'openai-compatible' | 'gemini'>
                            id="ai-emb-proto"
                            size="md"
                            disabled={vaultLocked}
                            ariaLabel={isEn ? 'Protocol' : '接口协议'}
                            value={emb.provider}
                            onChange={(nextVal) => {
                              if (vaultLocked) return;
                              setFetchedEmbModels([]);
                              updateEmb({
                                provider: nextVal === 'gemini' ? 'gemini' : 'openai-compatible',
                              });
                            }}
                            className="w-full"
                            wrapOptionLabels
                            options={[
                              {
                                value: 'openai-compatible',
                                label: 'OpenAI / SiliconFlow / Ollama (/embeddings)',
                              },
                              { value: 'gemini', label: 'Google Gemini (:embedContent)' },
                            ]}
                          />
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
                          <FormFieldHeader
                            label={isEn ? 'Server Address' : '接口地址 (Base URL)'}
                            htmlFor="ai-emb-url"
                          />
                          <input
                            id="ai-emb-url"
                            type="text"
                            disabled={vaultLocked}
                            value={emb.baseUrl}
                            onChange={(e) => {
                              if (vaultLocked) return;
                              updateEmb({ baseUrl: e.target.value });
                            }}
                            placeholder="https://api.siliconflow.com/v1"
                            className={cn(inputCls, 'font-mono')}
                          />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          {(() => {
                            const embPortal = resolveEmbeddingKeyPortal(emb);
                            return (
                              <FormFieldHeader
                                label={
                                  isEn
                                    ? 'Embedding API Key'
                                    : '独立向量 API Key（本地 Ollama 可留空）'
                                }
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
                                msg: isEn
                                  ? 'Cleared course vector cache'
                                  : '已清空本课本地向量缓存',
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
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 2: AI Image Generation */}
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
              <SegmentedControl
                size="xs"
                ariaLabel={isEn ? 'Image generation credential mode' : '生图密钥来源'}
                value={img.mode}
                onChange={(mode) => {
                  if (vaultLocked) return;
                  updateImg(
                    mode === 'reuse_chat'
                      ? {
                          mode: 'reuse_chat',
                          protocol: suggestedImg.protocol,
                          baseUrl: suggestedImg.baseUrl,
                          model: suggestedImg.model,
                        }
                      : { mode: 'custom' },
                  );
                }}
                items={[
                  {
                    id: 'reuse_chat',
                    label: isEn ? 'Reuse Active Chat Key' : '复用当前聊天密钥',
                    disabled: vaultLocked,
                  },
                  {
                    id: 'custom',
                    label: isEn ? 'Independent Image API' : '独立生图接口',
                    disabled: vaultLocked,
                  },
                ]}
              />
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
                <UnifiedSelect<AiImageProtocol>
                  id="ai-img-proto"
                  size="md"
                  disabled={vaultLocked}
                  ariaLabel={isEn ? 'Image Protocol' : '接口协议'}
                  value={img.protocol}
                  onChange={(next) => {
                    if (vaultLocked) return;
                    updateImg({ protocol: next });
                  }}
                  className="w-full"
                  wrapOptionLabels
                  options={[
                    { value: 'siliconflow-images', label: 'SiliconFlow Images (FLUX / Kolors)' },
                    { value: 'openai-images', label: 'OpenAI Images (gpt-image-1 / dall-e-3)' },
                    { value: 'gemini-image', label: 'Google Gemini Image' },
                  ]}
                />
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
                    <FormFieldHeader
                      label={isEn ? 'Server Address' : '接口地址 (Base URL)'}
                      htmlFor="ai-img-url"
                    />
                    <input
                      id="ai-img-url"
                      type="text"
                      disabled={vaultLocked}
                      value={img.baseUrl}
                      onChange={(e) => {
                        if (vaultLocked) return;
                        updateImg({ baseUrl: e.target.value });
                      }}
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
                      placeholder="sk-..."
                    />
                  </div>
                </>
              )}

              <div className="space-y-1 sm:col-span-2">
                <FormFieldHeader label={isEn ? 'Default Aspect Ratio' : '默认画幅'} htmlFor="ai-img-ar" />
                <UnifiedSelect<AiImageAspectRatio>
                  id="ai-img-ar"
                  size="md"
                  ariaLabel={isEn ? 'Default Aspect Ratio' : '默认画幅'}
                  value={img.defaultAspectRatio}
                  onChange={(next) => updateImg({ defaultAspectRatio: next })}
                  className="w-full"
                  options={[
                    { value: '16:9', label: '16:9 (Widescreen)' },
                    { value: '1:1', label: '1:1 (Square)' },
                    { value: '4:3', label: '4:3 (Slide / Diagram)' },
                    { value: '3:4', label: '3:4 (Portrait)' },
                  ]}
                />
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

      {/* Section 3: On-Demand Web Search */}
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
                <UnifiedSelect<AiWebSearchRoutingMode>
                  id="ai-ws-routing"
                  data-testid="ai-setting-websearch-routing"
                  size="md"
                  ariaLabel={isEn ? 'Search Routing Mode' : '搜索方式'}
                  value={webSearch.routingMode}
                  onChange={(next) => updateWebSearch({ routingMode: next })}
                  className="w-full"
                  wrapOptionLabels
                  options={[
                    {
                      value: 'auto',
                      label: isEn
                        ? 'Auto (Independent provider -> Native search)'
                        : '自动选择（优先独立搜索引擎 → 模型原生兜底）',
                    },
                    {
                      value: 'provider_only',
                      label: isEn ? 'Independent Provider Only' : '仅用独立搜索引擎',
                    },
                    {
                      value: 'native_only',
                      label: isEn ? 'Model Native Search Only' : '仅用模型官方原生联网',
                    },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Independent Search Provider' : '独立搜索引擎'}
                  htmlFor="ai-ws-provider"
                />
                <UnifiedSelect<AiWebSearchProvider>
                  id="ai-ws-provider"
                  data-testid="ai-setting-websearch-provider"
                  size="md"
                  disabled={vaultLocked}
                  ariaLabel={isEn ? 'Independent Search Provider' : '独立搜索引擎'}
                  value={webSearch.provider}
                  onChange={(next) => {
                    if (vaultLocked) return;
                    updateWebSearch({ provider: next });
                  }}
                  className="w-full"
                  wrapOptionLabels
                  options={[
                    { value: 'tavily', label: 'Tavily (Web + Images)' },
                    { value: 'serper', label: 'Serper Google (Web + Images + Videos)' },
                    { value: 'brave', label: 'Brave Search (Web + Images + Videos)' },
                    { value: 'exa', label: 'Exa Neural Search' },
                    { value: 'searxng', label: 'SearXNG (Self-Hosted Direct Only)' },
                  ]}
                />
              </div>

              {webSearch.provider === 'searxng' ? (
                <div className="space-y-1 sm:col-span-2">
                  {(() => {
                    const wsPortal = resolveWebSearchKeyPortal('searxng');
                    return (
                      <FormFieldHeader
                        label={
                          isEn
                            ? 'SearXNG Base URL (Direct fetch only)'
                            : '自建 SearXNG 地址（仅浏览器直连）'
                        }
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
                <UnifiedSelect<AiWebSearchMediaPolicy>
                  id="ai-ws-img-policy"
                  data-testid="ai-setting-websearch-images-policy"
                  size="md"
                  ariaLabel={isEn ? 'Web Image Retrieval' : '图片检索策略'}
                  value={webSearch.includeImages}
                  onChange={(next) => updateWebSearch({ includeImages: next })}
                  className="w-full"
                  wrapOptionLabels
                  options={[
                    {
                      value: 'auto',
                      label: isEn
                        ? 'On-demand (Recommended · saves credits)'
                        : '按需自动（仅明确要求找图时触发，推荐）',
                    },
                    { value: 'off', label: isEn ? 'Always Off (Text only)' : '始终关闭（纯文字检索）' },
                    {
                      value: 'always',
                      label: isEn ? 'Always Include (+1 request/turn)' : '始终附带（每次多 1 次搜图请求）',
                    },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <FormFieldHeader
                  label={isEn ? 'Video Retrieval' : '视频检索策略'}
                  htmlFor="ai-ws-vid-policy"
                />
                <UnifiedSelect<AiWebSearchMediaPolicy>
                  id="ai-ws-vid-policy"
                  data-testid="ai-setting-websearch-videos-policy"
                  size="md"
                  ariaLabel={isEn ? 'Video Retrieval' : '视频检索策略'}
                  value={webSearch.includeVideos}
                  onChange={(next) => updateWebSearch({ includeVideos: next })}
                  className="w-full"
                  wrapOptionLabels
                  options={[
                    {
                      value: 'auto',
                      label: isEn
                        ? 'On-demand (Recommended · saves credits)'
                        : '按需自动（仅明确要求找视频时触发，推荐）',
                    },
                    { value: 'off', label: isEn ? 'Always Off (Text only)' : '始终关闭' },
                    {
                      value: 'always',
                      label: isEn
                        ? 'Always Include (+1 request/turn)'
                        : '始终附带（每次多 1 次搜视频请求）',
                    },
                  ]}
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

      {/* Section 4: PlantUML Remote Endpoint */}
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
              aria-label={
                isEn ? 'Remember PlantUML remote render permission' : '记住允许远程渲染 PlantUML'
              }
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
