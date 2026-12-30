import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  Download,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_PLANTUML_ENDPOINT,
  loadAiConfig,
  type AiImageAspectRatio,
} from '@/engine/ai-config';
import {
  generateAiImage,
  normalizeAspectRatio,
  resolveEffectiveImageGenConfig,
  type GeneratedImageResult,
  type ImageGenDirective,
} from '@/engine/ai-image';
import {
  computeImagePromptKey,
  getLatestCachedImageByPromptKey,
} from '@/engine/media-cache';
import { buildPlantUmlImageUrl, encodePlantUmlSource } from '@/lib/plantuml-encode';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Lazy-Loaded Local Mermaid Diagram Renderer (zero main-chunk bloat)
// ─────────────────────────────────────────────────────────────────────────────

export function AiMermaidBlock({
  code,
  streaming,
  onAskAiFix,
}: {
  code: string;
  streaming?: boolean;
  onAskAiFix?: (code: string, errorMsg: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'source'>('diagram');
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (streaming) return;
    const trimmed = code.trim();
    if (!trimmed) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRendering(true);
      void import('beautiful-mermaid')
        .then((mod) => {
          if (cancelled) return;
          const rendered = mod
            .renderMermaidSVG(trimmed, {
              bg: 'var(--background)',
              fg: 'var(--foreground)',
              transparent: true,
            })
            .replace(/@import\s+url\([^)]*https?:\/\/[^)]*\);?/gi, '');
          setSvg(rendered);
          setErrorMsg(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setSvg(null);
          setErrorMsg(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (!cancelled) setRendering(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, streaming]);

  const handleDownloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scholarkit-diagram-${Date.now().toString(36)}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      data-testid="ai-mermaid-block"
      className="my-2.5 overflow-hidden rounded-xl border border-border bg-surface-subtle/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/80 bg-surface px-2.5 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-mono font-medium text-muted-foreground">
          <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
          <span>MERMAID</span>
          {rendering && (
            <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" strokeWidth={1.75} />
          )}
        </span>
        <div className="flex items-center gap-1">
          {svg && (
            <>
              <button
                type="button"
                onClick={() => setViewMode((v) => (v === 'diagram' ? 'source' : 'diagram'))}
                className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {viewMode === 'diagram' ? (
                  <>
                    <Code2 className="h-3 w-3" strokeWidth={1.75} />
                    <span>{isEn ? 'Source' : '源码'}</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" strokeWidth={1.75} />
                    <span>{isEn ? 'Diagram' : '图示'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  openMediaInspector({
                    kind: 'mermaid',
                    svgLight: svg,
                    svgDark: svg,
                    title: isEn ? 'AI Mermaid Diagram' : 'AI Mermaid 图解',
                  })
                }
                title={isEn ? 'Zoom in Media Inspector' : '分屏放大查看'}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface-subtle text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                title={isEn ? 'Download SVG' : '下载 SVG'}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface-subtle text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Download className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>

      {streaming || viewMode === 'source' || (!svg && !errorMsg) ? (
        <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-foreground">
          <code>{code}</code>
        </pre>
      ) : errorMsg ? (
        <div className="p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/35 px-2.5 py-1.5 text-[11px] text-foreground">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
              <span>
                {isEn
                  ? `Mermaid syntax error: ${errorMsg.slice(0, 90)}`
                  : `Mermaid 语法渲染失败：${errorMsg.slice(0, 90)}`}
              </span>
            </span>
            {onAskAiFix && (
              <button
                type="button"
                data-testid="ai-mermaid-fix-btn"
                onClick={() => onAskAiFix(code, errorMsg)}
                className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer"
              >
                <Wand2 className="h-3 w-3" strokeWidth={1.75} />
                <span>{isEn ? 'Ask AI to Fix' : '让 AI 修复语法'}</span>
              </button>
            )}
          </div>
          <pre className="overflow-x-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-[11.5px] leading-relaxed text-foreground">
            <code>{code}</code>
          </pre>
        </div>
      ) : (
        <div
          data-testid="ai-mermaid-svg-wrap"
          className="overflow-x-auto bg-surface p-3 [&_svg]:mx-auto [&_svg]:max-h-[420px] [&_svg]:w-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg! }}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Opt-In Privacy-Gated PlantUML Renderer (0 Silent Outbound Requests!)
// ─────────────────────────────────────────────────────────────────────────────

export function AiPlantUmlBlock({
  code,
  onAskConvertToMermaid,
}: {
  code: string;
  onAskConvertToMermaid?: (code: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  const handleRenderRemote = useCallback(async () => {
    setEncoding(true);
    setErrorMsg(null);
    try {
      const cfg = loadAiConfig();
      const endpoint = cfg.plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT;
      const encoded = await encodePlantUmlSource(code);
      setImageUrl(buildPlantUmlImageUrl(endpoint, encoded));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setEncoding(false);
    }
  }, [code]);

  // Only auto-render if user explicitly enabled rememberAllowRemote in Settings
  useEffect(() => {
    const cfg = loadAiConfig();
    if (cfg.plantuml?.rememberAllowRemote && !imageUrl) {
      void handleRenderRemote();
    }
  }, [handleRenderRemote, imageUrl]);

  return (
    <div
      data-testid="ai-plantuml-block"
      className="my-2.5 overflow-hidden rounded-xl border border-border bg-surface-subtle/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/80 bg-surface px-2.5 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-mono font-medium text-muted-foreground">
          <ShieldAlert className="h-3 w-3 text-sem-warn" strokeWidth={1.75} />
          <span>PLANTUML</span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {!imageUrl && (
            <button
              type="button"
              data-testid="ai-plantuml-render-remote-btn"
              disabled={encoding}
              onClick={() => void handleRenderRemote()}
              className="inline-flex h-6 items-center gap-1 rounded border border-border-strong bg-surface px-2 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
            >
              {encoding ? (
                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
              ) : (
                <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
              )}
              <span>
                {isEn ? 'Render via Remote PlantUML/Kroki' : '渲染 PlantUML 图（远程服务）'}
              </span>
            </button>
          )}
          {onAskConvertToMermaid && (
            <button
              type="button"
              data-testid="ai-plantuml-to-mermaid-btn"
              onClick={() => onAskConvertToMermaid(code)}
              className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface-subtle px-2 text-[10.5px] font-medium text-foreground hover:bg-surface cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
              <span>{isEn ? 'Convert to Local Mermaid' : '转为本地 Mermaid 图'}</span>
            </button>
          )}
          {imageUrl && (
            <>
              <button
                type="button"
                onClick={() => setShowSource((v) => !v)}
                className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Code2 className="h-3 w-3" strokeWidth={1.75} />
                <span>{showSource ? (isEn ? 'Diagram' : '图示') : isEn ? 'Source' : '源码'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openMediaInspector({
                    kind: 'image',
                    src: imageUrl,
                    title: 'PlantUML Diagram',
                  })
                }
                title={isEn ? 'Zoom' : '放大查看'}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface-subtle text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>

      {!imageUrl && (
        <div
          data-testid="ai-plantuml-privacy-notice"
          className="border-b border-border/60 bg-sem-warn-soft/25 px-3 py-1.5 text-[10.5px] text-muted-foreground"
        >
          {isEn
            ? 'Privacy guard: PlantUML source is NEVER sent externally until you click Render (endpoint configurable in AI Settings), or convert to 100% local Mermaid.'
            : '隐私保护：默认绝不静默外发 PlantUML 源码；点击上方按钮后才经已配置的 PlantUML/Kroki 服务渲染，或一键转为纯本地 Mermaid。'}
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-1.5 text-[11px] text-sem-core">{errorMsg}</div>
      )}

      {imageUrl && !showSource ? (
        <div className="flex justify-center overflow-x-auto bg-surface p-3">
          <img
            src={imageUrl}
            alt="PlantUML diagram"
            className="max-h-[420px] max-w-full rounded"
            loading="lazy"
          />
        </div>
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-foreground">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Two-Stage Image Generation Card (`<!--sk-image-gen:{...}-->`)
// ─────────────────────────────────────────────────────────────────────────────

const ASPECT_OPTIONS: readonly AiImageAspectRatio[] = ['16:9', '1:1', '4:3', '3:4'];

export function AiImageGenBlock({
  directive,
  streaming,
  slotSuffix,
}: {
  directive: ImageGenDirective;
  streaming?: boolean;
  /** Disambiguates repeated identical directives within the same message while keeping single-card keys unchanged. */
  slotSuffix?: string;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();

  const directiveKey = useMemo(() => {
    const baseKey = computeImagePromptKey(directive.prompt, directive.aspectRatio);
    return slotSuffix ? `${baseKey}:${slotSuffix}` : baseKey;
  }, [directive.prompt, directive.aspectRatio, slotSuffix]);

  const [promptDraft, setPromptDraft] = useState(directive.prompt);
  const [aspectRatio, setAspectRatio] = useState<AiImageAspectRatio>(directive.aspectRatio);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GeneratedImageResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);
  const autoEvaluatedKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);

  const cacheHydrated = !streaming && hydratedKey === directiveKey;

  const assignResultSafe = useCallback((next: GeneratedImageResult | null) => {
    const prevUrl = objectUrlRef.current;
    if (prevUrl && prevUrl !== next?.displayUrl && prevUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrl);
    }
    objectUrlRef.current = next?.displayUrl?.startsWith('blob:') ? next.displayUrl : null;
    setResult(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      if (objectUrlRef.current && objectUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Hydrate previously cached WebP illustration + edited prompt/aspectRatio by stable original directive slot key.
  // Gates `auto_execute` strictly behind `cacheHydrated` to eliminate duplicate paid API calls on remount.
  useEffect(() => {
    requestSeqRef.current += 1;
    setPromptDraft(directive.prompt);
    setAspectRatio(directive.aspectRatio);
    setEditingPrompt(false);
    setErrorMsg(null);
    assignResultSafe(null);
    autoTriggeredRef.current = false;
    autoEvaluatedKeyRef.current = null;
    setHydratedKey(null);
    if (streaming) return;

    let cancelled = false;
    void getLatestCachedImageByPromptKey(directiveKey)
      .catch(() => null)
      .then((cached) => {
        if (cancelled) return;
        if (cached && cached.blob) {
          if (cached.prompt) {
            setPromptDraft(cached.prompt);
          }
          if (cached.aspectRatio) {
            setAspectRatio(normalizeAspectRatio(cached.aspectRatio, directive.aspectRatio));
          }
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            const url = URL.createObjectURL(cached.blob);
            assignResultSafe({
              blobId: cached.id,
              displayUrl: url,
              isTemporaryUrl: false,
              mimeType: cached.mimeType,
            });
          }
          autoTriggeredRef.current = true;
          autoEvaluatedKeyRef.current = directiveKey;
        }
        setHydratedKey(directiveKey);
      });
    return () => {
      cancelled = true;
    };
  }, [directiveKey, directive.prompt, directive.aspectRatio, streaming, assignResultSafe]);

  const runGenerate = useCallback(
    async (targetPrompt: string, targetAspectRatio: AiImageAspectRatio) => {
      const effectivePrompt = targetPrompt.trim() || directive.prompt;
      const seq = ++requestSeqRef.current;
      autoTriggeredRef.current = true;
      autoEvaluatedKeyRef.current = directiveKey;
      setGenerating(true);
      setErrorMsg(null);
      try {
        const cfg = loadAiConfig();
        const generated = await generateAiImage(
          cfg,
          {
            prompt: effectivePrompt,
            aspectRatio: targetAspectRatio,
            caption: directive.caption,
          },
          { promptKey: directiveKey },
        );
        if (!mountedRef.current || requestSeqRef.current !== seq) {
          if (generated.displayUrl.startsWith('blob:')) {
            URL.revokeObjectURL(generated.displayUrl);
          }
          return;
        }
        setPromptDraft(effectivePrompt);
        assignResultSafe(generated);
        setEditingPrompt(false);
      } catch (err) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          setGenerating(false);
        }
      }
    },
    [directive.prompt, directive.caption, directiveKey, assignResultSafe],
  );

  const handleGenerate = useCallback(
    () => runGenerate(promptDraft, aspectRatio),
    [runGenerate, promptDraft, aspectRatio],
  );

  // Evaluate `auto_execute` AT MOST ONCE per hydrated directiveKey, never while the user is editing a draft.
  useEffect(() => {
    if (
      streaming ||
      !cacheHydrated ||
      editingPrompt ||
      autoTriggeredRef.current ||
      autoEvaluatedKeyRef.current === directiveKey ||
      result ||
      generating
    ) {
      return;
    }
    autoEvaluatedKeyRef.current = directiveKey;
    const cfg = loadAiConfig();
    const resolved = resolveEffectiveImageGenConfig(cfg);
    if (resolved && resolved.autoTriggerPolicy === 'auto_execute') {
      autoTriggeredRef.current = true;
      void runGenerate(directive.prompt, directive.aspectRatio);
    }
  }, [
    streaming,
    cacheHydrated,
    directiveKey,
    directive.prompt,
    directive.aspectRatio,
    editingPrompt,
    result,
    generating,
    runGenerate,
  ]);

  const handleDownloadImage = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.displayUrl;
    a.download = `scholarkit-illustration-${Date.now().toString(36)}.webp`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  return (
    <div
      data-testid="ai-image-gen-card"
      data-cache-hydrated={cacheHydrated ? 'true' : 'false'}
      className="my-2.5 overflow-hidden rounded-xl border border-border bg-surface-subtle/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/80 bg-surface px-2.5 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <ImageIcon className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
          <span>{directive.caption || (isEn ? 'AI Illustration Spec' : 'AI 教学插图工单')}</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="ai-image-gen-edit-btn"
            onClick={() => setEditingPrompt((v) => !v)}
            className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {editingPrompt ? (isEn ? 'Hide Prompt' : '收起词') : isEn ? 'Edit Prompt' : '改词'}
          </button>
          {result && (
            <>
              <button
                type="button"
                onClick={() =>
                  openMediaInspector({
                    kind: 'image',
                    src: result.displayUrl,
                    title: directive.caption || 'AI Illustration',
                  })
                }
                title={isEn ? 'Zoom' : '分屏放大'}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface-subtle text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={handleDownloadImage}
                title={isEn ? 'Download image' : '下载图片'}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface-subtle text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Download className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="p-2.5 space-y-2">
        {(editingPrompt || !result) && (
          <div className="space-y-1.5">
            {editingPrompt ? (
              <textarea
                rows={3}
                data-testid="ai-image-gen-prompt-input"
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                className="w-full rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              />
            ) : (
              <p
                data-testid="ai-image-gen-prompt-preview"
                className="rounded-md border border-border/70 bg-surface px-2 py-1.5 font-mono text-[11px] leading-relaxed text-muted-foreground line-clamp-3"
              >
                {promptDraft}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1">
                {ASPECT_OPTIONS.map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    data-testid={`ai-image-gen-aspect-${ar}`}
                    data-active={aspectRatio === ar ? 'true' : 'false'}
                    onClick={() => setAspectRatio(ar)}
                    className={cn(
                      'rounded border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer',
                      aspectRatio === ar
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {ar}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="ai-image-gen-trigger-btn"
                disabled={generating || streaming}
                onClick={() => void handleGenerate()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                    <span>{isEn ? 'Generating...' : '绘图中…'}</span>
                  </>
                ) : result ? (
                  <>
                    <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                    <span>{isEn ? 'Regenerate' : '重新绘制'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
                    <span>{isEn ? 'Generate Illustration' : '生成插图'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-md border border-sem-core/35 bg-sem-core-soft/35 px-2.5 py-1.5 text-[11px] text-sem-core">
            {errorMsg}
          </div>
        )}

        {result && (
          <div className="space-y-1.5">
            <img
              data-testid="ai-image-gen-img"
              src={result.displayUrl}
              alt={directive.caption || promptDraft}
              onClick={() =>
                openMediaInspector({
                  kind: 'image',
                  src: result.displayUrl,
                  title: directive.caption || 'AI Illustration',
                })
              }
              className="w-full max-h-[380px] rounded-lg border border-border object-contain bg-surface cursor-zoom-in"
            />
            {result.isTemporaryUrl && (
              <p className="text-[10.5px] text-sem-warn">
                {isEn
                  ? 'Temporary provider URL (~1h expiry) — click Download to keep permanently.'
                  : '临时签名链接有效约 1 小时（目标图床未开放跨域转存）· 建议点击右上角下载保存。'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
