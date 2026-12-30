import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Ban,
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
  X,
} from 'lucide-react';
import {
  AI_CONFIG_CHANGE_EVENT,
  DEFAULT_PLANTUML_ENDPOINT,
  isHttpOrigin,
  loadAiConfig,
  saveAiConfig,
  type AiImageAspectRatio,
} from '@/engine/ai-config';
import {
  resolveEffectiveImageGenConfig,
  type ImageGenDirective,
} from '@/engine/ai-image';
import {
  aiImageTaskManager,
  type AiImageTaskSnapshot,
} from '@/engine/ai-image-task-manager';
import {
  buildPlantUmlImageUrl,
  encodePlantUmlForEndpoint,
  isKrokiEndpoint,
} from '@/lib/plantuml-encode';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// 0. Lightweight SVG Sanitizer & CSS-Variable Resolver for Safe Download
// ─────────────────────────────────────────────────────────────────────────────

export function sanitizeRenderedSvg(rawSvg: string): string {
  if (!rawSvg) return '';
  return rawSvg
    .replace(/@import\s+url\([^)]*https?:\/\/[^)]*\);?/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*["']\s*javascript:[^"']*["']/gi, '');
}

function resolveSvgCssVariablesForDownload(svg: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return svg;
  const styles = window.getComputedStyle(document.documentElement);
  const bg = styles.getPropertyValue('--background').trim() || '#ffffff';
  const fg = styles.getPropertyValue('--foreground').trim() || '#0f172a';
  const primary = styles.getPropertyValue('--primary').trim() || '#235789';
  const muted = styles.getPropertyValue('--muted-foreground').trim() || '#64748b';
  const border = styles.getPropertyValue('--border').trim() || '#cbd5e1';
  return svg
    .replace(/var\(--background\)/g, bg)
    .replace(/var\(--foreground\)/g, fg)
    .replace(/var\(--primary\)/g, primary)
    .replace(/var\(--muted-foreground\)/g, muted)
    .replace(/var\(--border\)/g, border);
}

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
          const rendered = sanitizeRenderedSvg(
            mod.renderMermaidSVG(trimmed, {
              bg: 'var(--background)',
              fg: 'var(--foreground)',
              accent: 'var(--primary)',
              transparent: true,
            }),
          );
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
    const resolvedSvg = resolveSvgCssVariablesForDownload(svg);
    const blob = new Blob([resolvedSvg], { type: 'image/svg+xml;charset=utf-8' });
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
// 2. Opt-In Privacy-Gated PlantUML / Kroki Renderer (P0-6, P0-7, 4A)
// ─────────────────────────────────────────────────────────────────────────────

const PLANTUML_LONG_SOURCE_WARN_CHARS = 4000;

export function AiPlantUmlBlock({
  code,
  streaming,
  onAskConvertToMermaid,
}: {
  code: string;
  streaming?: boolean;
  onAskConvertToMermaid?: (code: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [rememberChoice, setRememberChoice] = useState<boolean>(() =>
    Boolean(loadAiConfig().plantuml?.rememberAllowRemote),
  );
  const [configuredEndpoint, setConfiguredEndpoint] = useState<string>(
    () => loadAiConfig().plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT,
  );
  const httpOrigin = isHttpOrigin();
  const isTooLong = code.trim().length > PLANTUML_LONG_SOURCE_WARN_CHARS;

  useEffect(() => {
    const syncPlantUmlCfg = () => {
      const cfg = loadAiConfig();
      setConfiguredEndpoint(cfg.plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT);
      setRememberChoice(Boolean(cfg.plantuml?.rememberAllowRemote));
    };
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncPlantUmlCfg);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncPlantUmlCfg);
  }, []);

  const renderRemote = useCallback(
    async (persistRemember?: boolean) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      setEncoding(true);
      setErrorMsg(null);
      try {
        const cfg = loadAiConfig();
        const endpoint = cfg.plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT;
        if (persistRemember) {
          saveAiConfig({
            ...cfg,
            plantuml: {
              endpoint,
              rememberAllowRemote: true,
            },
          });
          setRememberChoice(true);
        }
        const encoded = await encodePlantUmlForEndpoint(trimmed, endpoint);
        setImageUrl(buildPlantUmlImageUrl(endpoint, encoded));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setEncoding(false);
      }
    },
    [code],
  );

  // P0-7 FIX: Strictly gate auto-render on `!streaming && isHttpOrigin() && rememberAllowRemote`
  // with 300ms debounce and cancelled cleanup so partial tokens never lock a broken URL and
  // `file://` portable builds maintain strict zero silent outbound requests.
  useEffect(() => {
    if (streaming || !httpOrigin) return;
    const cfg = loadAiConfig();
    if (!cfg.plantuml?.rememberAllowRemote) return;
    const trimmed = code.trim();
    if (!trimmed) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setEncoding(true);
      setErrorMsg(null);
      const endpoint = cfg.plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT;
      void encodePlantUmlForEndpoint(trimmed, endpoint)
        .then((encoded) => {
          if (cancelled) return;
          setImageUrl(buildPlantUmlImageUrl(endpoint, encoded));
        })
        .catch((err) => {
          if (cancelled) return;
          setErrorMsg(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (!cancelled) setEncoding(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, streaming, httpOrigin]);

  const currentEndpoint = configuredEndpoint || DEFAULT_PLANTUML_ENDPOINT;
  const endpointBadge = isKrokiEndpoint(currentEndpoint) ? 'Kroki' : 'PlantUML';

  return (
    <div
      data-testid="ai-plantuml-block"
      className="my-2.5 overflow-hidden rounded-xl border border-border bg-surface-subtle/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/80 bg-surface px-2.5 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-mono font-medium text-muted-foreground">
          <ShieldAlert className="h-3 w-3 text-sem-warn" strokeWidth={1.75} />
          <span>PLANTUML</span>
          <span className="rounded bg-surface-subtle px-1 py-0.5 text-[9.5px] font-normal text-muted-foreground">
            {endpointBadge}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {!imageUrl && (
            <button
              type="button"
              data-testid="ai-plantuml-render-remote-btn"
              disabled={encoding || Boolean(streaming)}
              onClick={() => void renderRemote(rememberChoice)}
              className="inline-flex h-6 items-center gap-1 rounded border border-border-strong bg-surface px-2 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
            >
              {encoding ? (
                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
              ) : (
                <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
              )}
              <span>
                {isEn ? `Render via ${endpointBadge}` : `渲染图（${endpointBadge}）`}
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
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-sem-warn-soft/25 px-3 py-1.5 text-[10.5px] text-muted-foreground"
        >
          <span>
            {isEn
              ? 'Privacy guard: PlantUML source is NEVER sent externally until you click Render (or convert to 100% local Mermaid).'
              : '隐私保护：默认绝不静默外发 PlantUML 源码；点击渲染后才经 PlantUML/Kroki 服务生成，或一键转为本地 Mermaid。'}
          </span>
          {httpOrigin && (
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="ai-plantuml-remember-checkbox"
                checked={rememberChoice}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRememberChoice(next);
                  const cfg = loadAiConfig();
                  saveAiConfig({
                    ...cfg,
                    plantuml: {
                      endpoint: cfg.plantuml?.endpoint || DEFAULT_PLANTUML_ENDPOINT,
                      rememberAllowRemote: next,
                    },
                  });
                }}
                className="h-3 w-3 rounded border-border accent-primary"
              />
              <span>{isEn ? 'Remember' : '记住此选择'}</span>
            </label>
          )}
        </div>
      )}

      {isTooLong && (
        <div className="flex items-center gap-1.5 border-b border-sem-warn/30 bg-sem-warn-soft/20 px-3 py-1 text-[10.5px] text-sem-warn">
          <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
          <span>
            {isEn
              ? `Source length (${code.trim().length} chars) exceeds 4,000 chars — GET URL may truncate; consider splitting or using Mermaid.`
              : `源码长度（${code.trim().length} 字符）超过 4000 字符上限，GET 请求可能截断，建议精简或改用本地 Mermaid。`}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sem-core/25 bg-sem-core-soft/20 px-3 py-1.5 text-[11px] text-sem-core">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void renderRemote(false)}
            className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-[10.5px] text-foreground hover:bg-surface-subtle cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
            <span>{isEn ? 'Retry' : '重试'}</span>
          </button>
        </div>
      )}

      {imageUrl && !showSource ? (
        <div className="flex justify-center overflow-x-auto bg-surface p-3">
          <img
            src={imageUrl}
            alt="PlantUML diagram"
            className="max-h-[420px] max-w-full rounded"
            loading="lazy"
            onError={() => {
              setImageUrl(null);
              setErrorMsg(
                isEn
                  ? 'Remote PlantUML/Kroki rendering failed (syntax error or network unreachable). Showing source code.'
                  : '远程 PlantUML/Kroki 渲染失败（可能存在语法错误或网络不可达），已回退展示源码。',
              );
            }}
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
// 3. React-Decoupled Image Generation Card (`useSyncExternalStore` + ARMING)
// ─────────────────────────────────────────────────────────────────────────────

const ASPECT_OPTIONS: readonly AiImageAspectRatio[] = ['16:9', '1:1', '4:3', '3:4'];

export function AiImageGenBlock({
  directive,
  streaming,
  slotSuffix,
  threadId,
  messageId,
  slotIndex = 0,
  onAskConvertToMermaid,
  onMuteThreadImageGen,
}: {
  directive: ImageGenDirective;
  streaming?: boolean;
  /** Disambiguates repeated identical directives within the same message while keeping single-card keys unchanged. */
  slotSuffix?: string;
  threadId?: string;
  messageId?: string;
  slotIndex?: number;
  onAskConvertToMermaid?: (prompt: string) => void;
  onMuteThreadImageGen?: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();

  const directiveKey = useMemo(
    () => aiImageTaskManager.computeDirectiveKey(directive, slotSuffix),
    [directive, slotSuffix],
  );

  // Register task lazily on mount/change without ever triggering paid API calls from React effects
  useEffect(() => {
    if (streaming) return;
    aiImageTaskManager.ensureHydratedTask({
      directive,
      slotSuffix,
      threadId,
      messageId,
      slotIndex,
    });
  }, [directive, slotSuffix, threadId, messageId, slotIndex, streaming]);

  const subscribe = useCallback(
    (listener: () => void) => aiImageTaskManager.subscribe(directiveKey, listener),
    [directiveKey],
  );
  const getSnapshot = useCallback(
    () => aiImageTaskManager.getSnapshot(directiveKey),
    [directiveKey],
  );

  const task: AiImageTaskSnapshot | undefined = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot,
  );

  const [promptDraft, setPromptDraft] = useState(
    () => task?.effectivePrompt ?? directive.prompt,
  );
  const [aspectRatio, setAspectRatio] = useState<AiImageAspectRatio>(
    () => task?.effectiveAspectRatio ?? directive.aspectRatio,
  );
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [armingRemainingMs, setArmingRemainingMs] = useState<number>(0);

  // Sync draft when cached/hydrated prompt arrives (only when user is not actively editing)
  useEffect(() => {
    if (editingPrompt || !task) return;
    setPromptDraft(task.effectivePrompt);
    setAspectRatio(task.effectiveAspectRatio);
  }, [task?.effectivePrompt, task?.effectiveAspectRatio, editingPrompt]);

  // Smooth countdown ticks while in Stage 0.5 ARMING (2.2s grace window)
  useEffect(() => {
    if (task?.status !== 'arming' || !task.armingDeadlineMs) {
      setArmingRemainingMs(0);
      return;
    }
    const deadline = task.armingDeadlineMs;
    const tick = () => {
      setArmingRemainingMs(Math.max(0, deadline - Date.now()));
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [task?.status, task?.armingDeadlineMs]);

  const status = task?.status ?? (streaming ? 'streaming_spec' : 'queued_manual');
  const result = task?.result;
  const errorMsg = task?.errorMsg;
  const cacheHydrated = Boolean(task?.cacheHydrated);
  const isBusy = status === 'running';
  const isArming = status === 'arming';

  const handleGenerate = () => {
    aiImageTaskManager.ensureHydratedTask({
      directive,
      slotSuffix,
      threadId,
      messageId,
      slotIndex,
    });
    setEditingPrompt(false);
    void aiImageTaskManager.triggerNow(directiveKey, {
      prompt: promptDraft,
      aspectRatio,
    });
  };

  const handleInspect = () => {
    if (!result) return;
    aiImageTaskManager.pinObjectUrl(result.displayUrl);
    openMediaInspector({
      kind: 'image',
      src: result.displayUrl,
      title: directive.caption || 'AI Illustration',
    });
  };

  const handleDownloadImage = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.displayUrl;
    a.download = `scholarkit-illustration-${Date.now().toString(36)}.webp`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const hasImageConfig = Boolean(resolveEffectiveImageGenConfig(loadAiConfig()));
  const armingPct =
    isArming && task?.armingGraceMs
      ? Math.max(0, Math.min(100, (armingRemainingMs / task.armingGraceMs) * 100))
      : 0;

  return (
    <div
      data-testid="ai-image-gen-card"
      data-task-status={status}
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
                onClick={handleInspect}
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
        {/* Stage 0.5: ARMING (2.2s non-blocking cancellation grace window for implicit visual intent) */}
        {isArming && (
          <div
            data-testid="ai-image-gen-arming-bar"
            className="space-y-2 rounded-lg border border-primary/35 bg-primary-soft/20 p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Starting AI illustration in ${(armingRemainingMs / 1000).toFixed(1)}s...`
                    : `即将在 ${(armingRemainingMs / 1000).toFixed(1)}s 后自动生成插画…`}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  data-testid="ai-image-gen-cancel-arming-btn"
                  onClick={() => aiImageTaskManager.cancelTask(directiveKey)}
                  className="inline-flex h-6 items-center gap-1 rounded border border-sem-core/40 bg-surface px-2 text-[10.5px] font-medium text-sem-core hover:bg-sem-core-soft/30 cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                  <span>{isEn ? 'Cancel ($0)' : '取消（0元中止）'}</span>
                </button>
                {onAskConvertToMermaid && (
                  <button
                    type="button"
                    onClick={() => {
                      aiImageTaskManager.cancelTask(directiveKey);
                      onAskConvertToMermaid(promptDraft);
                    }}
                    className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface px-2 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <span>{isEn ? 'Use Mermaid' : '改用 Mermaid'}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="ai-image-gen-now-btn"
                  onClick={handleGenerate}
                  className="inline-flex h-6 items-center gap-1 rounded border border-primary bg-primary px-2 text-[10.5px] font-medium text-primary-foreground cursor-pointer"
                >
                  <span>{isEn ? 'Draw Now' : '立即画'}</span>
                </button>
              </div>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-border/60">
              <div
                className="h-full bg-primary transition-[width] duration-100 ease-linear"
                style={{ width: `${armingPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Cancelled notice with optional 1-click mute for this thread */}
        {status === 'cancelled' && !result && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span>
              {isEn ? 'Image generation cancelled (no request billed).' : '已取消本次生图。'}
            </span>
            {onMuteThreadImageGen && (
              <button
                type="button"
                data-testid="ai-image-gen-mute-thread-btn"
                onClick={onMuteThreadImageGen}
                className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle px-2 py-0.5 text-[10.5px] text-foreground hover:border-primary/50 cursor-pointer"
              >
                <Ban className="h-3 w-3" strokeWidth={1.75} />
                <span>{isEn ? 'Mute images in this thread' : '本会话静音生图'}</span>
              </button>
            )}
          </div>
        )}

        {/* Manual-only rationale badge when auto-gen was gated by security/quota/mute */}
        {status === 'queued_manual' && task?.manualReason && !result && (
          <div className="rounded-md border border-border/80 bg-surface px-2.5 py-1.5 text-[10.5px] text-muted-foreground">
            {task.manualReason === 'turn_quota_exceeded'
              ? isEn
                ? 'Per-turn auto-generation limit (2 images) reached — click Generate if you still need this illustration.'
                : '本轮自动生图上限（2 张）已达，如需此图可点击下方按钮手动生成。'
              : task.manualReason === 'thread_disabled'
                ? isEn
                  ? 'Automatic image generation is muted for this thread — click Generate to run manually.'
                  : '当前会话已静音自动生图，可点击下方按钮手动生成。'
                : task.manualReason === 'config_not_ready' || !hasImageConfig
                  ? isEn
                    ? 'Image API is not enabled or configured yet — open AI Settings → Media & Search to configure.'
                    : '尚未开启或配置生图 API，请先在「AI 设置 → 联网与媒体」中启用配置。'
                  : isEn
                    ? 'Auto-generation paused on this turn for safety — click Generate below to execute manually.'
                    : '本轮未自动扣费，确认提示词无误后可点击下方按钮手动生成。'}
          </div>
        )}

        {/* Running Blur-Up Skeleton */}
        {isBusy && !result && (
          <div
            data-testid="ai-image-gen-running-skeleton"
            className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border bg-surface py-10 text-[11.5px] text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" strokeWidth={1.75} />
            <span>{isEn ? 'Generating illustration in background...' : '正在后台生成教学插图…'}</span>
            <button
              type="button"
              onClick={() => aiImageTaskManager.cancelTask(directiveKey)}
              className="rounded border border-border bg-surface-subtle px-2 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {isEn ? 'Cancel' : '中止生成'}
            </button>
          </div>
        )}

        {/* Prompt editor / preview + trigger button */}
        {(editingPrompt || (!result && !isArming && !isBusy)) && (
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
                disabled={isBusy || Boolean(streaming)}
                onClick={handleGenerate}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
              >
                {isBusy ? (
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
              onLoad={() => setImgLoaded(true)}
              onClick={handleInspect}
              className={cn(
                'w-full max-h-[380px] rounded-lg border border-border object-contain bg-surface cursor-zoom-in transition-all duration-300',
                imgLoaded ? 'blur-0 opacity-100' : 'blur-xs opacity-70',
              )}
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

/**
 * Retryable malformed image-generation task card (P0-4):
 * Rendered when a drifting model omits closing delimiters or produces unrecoverable JSON,
 * allowing the user to fix the prompt text and generate cleanly without losing the turn.
 */
export function AiMalformedImageGenBlock({
  rawPayload,
  errorReason,
  threadId,
  messageId,
  slotIndex = 0,
  onAskConvertToMermaid,
}: {
  rawPayload: string;
  errorReason: string;
  threadId?: string;
  messageId?: string;
  slotIndex?: number;
  onAskConvertToMermaid?: (prompt: string) => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [recoveredDirective, setRecoveredDirective] = useState<ImageGenDirective | null>(null);
  const [promptDraft, setPromptDraft] = useState<string>(() =>
    rawPayload
      .replace(/^[\s{"]+|[\s}"]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600),
  );
  const [aspectRatio, setAspectRatio] = useState<AiImageAspectRatio>('16:9');

  if (recoveredDirective) {
    return (
      <AiImageGenBlock
        directive={recoveredDirective}
        threadId={threadId}
        messageId={messageId}
        slotIndex={slotIndex}
        onAskConvertToMermaid={onAskConvertToMermaid}
      />
    );
  }

  return (
    <div
      data-testid="ai-image-gen-malformed-card"
      data-task-status="malformed"
      className="my-2.5 overflow-hidden rounded-xl border border-sem-warn/45 bg-sem-warn-soft/20 p-3 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
          <span>
            {isEn
              ? 'Malformed AI Illustration Spec (No Charge)'
              : '绘图工单格式不完整（未自动扣费，可修正后重试）'}
          </span>
        </span>
        <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[16rem]">
          {errorReason}
        </span>
      </div>
      <textarea
        rows={2}
        data-testid="ai-malformed-prompt-input"
        value={promptDraft}
        onChange={(e) => setPromptDraft(e.target.value)}
        placeholder={
          isEn
            ? 'Edit English visual prompt to retry...'
            : '修正英文生图提示词后即可重新生成…'
        }
        className="w-full rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1">
          {ASPECT_OPTIONS.map((ar) => (
            <button
              key={ar}
              type="button"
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
        <div className="flex items-center gap-1.5">
          {onAskConvertToMermaid && promptDraft.trim() && (
            <button
              type="button"
              onClick={() => onAskConvertToMermaid(promptDraft.trim())}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span>{isEn ? 'Use Mermaid' : '改用 Mermaid'}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="ai-malformed-retry-btn"
            disabled={!promptDraft.trim()}
            onClick={() => {
              const nextDirective: ImageGenDirective = {
                prompt: promptDraft.trim(),
                aspectRatio,
                caption: isEn ? 'Recovered Illustration' : '修正后的教学插图',
              };
              const key = aiImageTaskManager.computeDirectiveKey(nextDirective);
              aiImageTaskManager.ensureHydratedTask({
                directive: nextDirective,
                threadId,
                messageId,
                slotIndex,
              });
              setRecoveredDirective(nextDirective);
              void aiImageTaskManager.triggerNow(key, {
                prompt: nextDirective.prompt,
                aspectRatio: nextDirective.aspectRatio,
              });
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3 text-primary" strokeWidth={1.75} />
            <span>{isEn ? 'Retry Generation' : '修复并生成插图'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
