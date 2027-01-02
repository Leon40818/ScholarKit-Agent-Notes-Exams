import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  BookOpen,
  Compass,
  Eye,
  Focus,
  Info,
  Keyboard,
  ListChecks,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  MODAL_SIZE_CLASSES,
  WORKSPACE_MODAL_OVERLAY_CLASS,
} from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Attaches a non-passive `wheel` event listener so `e.preventDefault()` reliably
 * prevents page scroll bleed during zoom/pan in both DAG and Bubble graphs.
 */
export function useNonPassiveWheel(
  ref: React.RefObject<HTMLElement | null>,
  handler: (e: WheelEvent) => void,
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const listener = (e: WheelEvent) => handler(e);
    el.addEventListener('wheel', listener, { passive: false });
    return () => el.removeEventListener('wheel', listener);
  }, [ref, handler]);
}

export interface GraphGuideDetailSection {
  heading: string;
  items: readonly { label?: string; description: string }[];
}

export interface GraphGuideStructuredContent {
  /** Current graph tab / view label shown in the modal badge & trigger tooltip. */
  tabLabel: string;
  /** Stable view key for diagnostics & tests (e.g. 'dag' | 'cluster'). */
  tabKey?: string;
  /** 1. 能做什么 (What this graph view does). */
  what: string;
  /** 2. 达到什么效果 (Concrete learning outcome). */
  outcome: string;
  /** 3. 怎么做 (Actionable numbered workflow steps). */
  how: readonly string[];
  /** Optional scannable metric / legend reference cards. */
  details?: readonly GraphGuideDetailSection[];
  /** Optional keyboard shortcuts or touch interaction tips. */
  tips?: readonly string[];
}

/**
 * Shared 3-part What / Outcome / How structured guide body for GraphViewportShell modals.
 */
export function GraphGuideContent({
  guide,
}: {
  guide: GraphGuideStructuredContent;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  return (
    <div
      data-testid="graph-structured-guide"
      data-active-info-tab={guide.tabKey}
      className="space-y-4"
    >
      {/* 1. What (能做什么) */}
      <section className="space-y-1.5" data-guide-section="what">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
          <Compass className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>{isEn ? 'What it does' : '能做什么'}</span>
        </div>
        <p className="text-foreground/90">{guide.what}</p>
      </section>

      {/* 2. Outcome (达到什么效果) */}
      <section
        className="border-t border-border/75 pt-3.5 space-y-1.5"
        data-guide-section="outcome"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-sem-ok">
          <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>{isEn ? 'What outcome you get' : '达到什么效果'}</span>
        </div>
        <p className="text-foreground/90">{guide.outcome}</p>
      </section>

      {/* 3. How (怎么做) */}
      <section
        className="border-t border-border/75 pt-3.5 space-y-2"
        data-guide-section="how"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
          <ListChecks className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>{isEn ? 'How to use it' : '怎么做'}</span>
        </div>
        <ol className="space-y-1.5 pl-4 list-decimal text-foreground/88">
          {guide.how.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ol>
      </section>

      {/* Optional Legend & Metric Reference */}
      {guide.details && guide.details.length > 0 && (
        <section className="border-t border-border/75 pt-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Legend & Metric Reference' : '图例与指标速查'}</span>
          </div>
          {guide.details.map((sec, sIdx) => (
            <div key={sIdx} className="space-y-1.5">
              <h3 className="font-semibold text-foreground">{sec.heading}</h3>
              <ul className="list-disc pl-4 space-y-1 text-foreground/85">
                {sec.items.map((item, iIdx) => (
                  <li key={iIdx}>
                    {item.label ? (
                      <>
                        <strong>{item.label}</strong>
                        {isEn ? ': ' : '：'}
                      </>
                    ) : null}
                    {item.description}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {/* Optional Shortcuts & Touch Tips */}
      {guide.tips && guide.tips.length > 0 && (
        <section className="border-t border-border/75 pt-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Keyboard className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Controls & Touch Tips' : '全端操作与快捷键提示'}</span>
          </div>
          <ul className="space-y-1 pl-4 list-disc text-muted-foreground">
            {guide.tips.map((tip, idx) => (
              <li key={idx}>{tip}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export interface GraphLockedNodeBarProps {
  title: string;
  badgeText?: string;
  badgeVariant?: BadgeProps['variant'];
  metaText?: string;
  subChips?: readonly string[];
  onOpenCard: () => void;
  onJumpModule: () => void;
  isolateActive?: boolean;
  onToggleIsolate?: () => void;
  isolateLabelZh?: string;
  isolateLabelEn?: string;
  onAskAi: () => void;
  askAiLabelZh?: string;
  askAiLabelEn?: string;
  onClear: () => void;
  /** Whether the bottom-right minimap is currently expanded so width reserves clean non-overlapping margin. */
  minimapVisible?: boolean;
  /** When true (e.g. canvas width < 960px with right ranking sidebar open), anchor bottom-left instead of narrow centered column to prevent vertical multi-line stacking. */
  narrowCanvas?: boolean;
  testId?: string;
}

/**
 * Unified 4-action floating bottom inspector bar shared by DAG & Semantic Bubble graphs (C8).
 * Permanently anchored at the bottom (`data-hud-placement="bottom-stable"`) for 100% spatial memory.
 */
export function GraphLockedNodeBar({
  title,
  badgeText,
  badgeVariant = 'neutral',
  metaText,
  subChips,
  onOpenCard,
  onJumpModule,
  isolateActive = false,
  onToggleIsolate,
  isolateLabelZh,
  isolateLabelEn,
  onAskAi,
  askAiLabelZh,
  askAiLabelEn,
  onClear,
  minimapVisible = true,
  narrowCanvas = false,
  testId,
}: GraphLockedNodeBarProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  return (
    <div
      data-graph-hud="true"
      data-hud-placement="bottom-stable"
      data-testid={testId}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        'absolute bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/35 bg-surface/96 px-3 py-2 sm:px-3.5 shadow-xl backdrop-blur-md text-xs',
        minimapVisible
          ? narrowCanvas
            ? 'left-3 max-w-[calc(100%-13.75rem)] max-sm:left-1/2 max-sm:-translate-x-1/2 max-sm:max-w-[calc(100%-1.5rem)]'
            : 'left-3 max-w-[calc(100%-13.75rem)] max-sm:left-1/2 max-sm:-translate-x-1/2 max-sm:max-w-[calc(100%-1.5rem)] lg:left-1/2 lg:-translate-x-1/2 lg:max-w-[min(46rem,calc(100%-26rem))]'
          : 'left-1/2 -translate-x-1/2 max-w-[min(48rem,calc(100%-1.5rem))]',
      )}
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
        <span className="max-w-full truncate font-semibold text-foreground" title={title}>
          {title}
        </span>
        {badgeText && (
          <Badge variant={badgeVariant} className="shrink-0 tabular-nums">
            {badgeText}
          </Badge>
        )}
        {metaText && (
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{metaText}</span>
        )}
        {subChips && subChips.length > 0 && (
          <div className="hidden md:flex min-w-0 max-w-full flex-wrap items-center gap-1">
            {subChips.map((chip, idx) => (
              <span
                key={`${chip}-${idx}`}
                title={chip}
                className="max-w-[18rem] truncate rounded border border-border bg-surface-subtle px-1.5 py-0.2 text-[10.5px] text-foreground/85"
              >
                {chip}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="xs" variant="outline" onClick={onOpenCard}>
          <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
          {isEn ? 'Preview Card' : '预览知识卡'}
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={onJumpModule}>
          {isEn ? 'Go to Module' : '前往本章'}
          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Button>
        {onToggleIsolate && (
          <Button
            type="button"
            size="xs"
            variant={isolateActive ? 'secondary' : 'outline'}
            className={cn(isolateActive && 'border-foreground/50 font-semibold')}
            onClick={onToggleIsolate}
          >
            <Focus className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isolateActive
              ? isEn
                ? 'Show Full Graph'
                : '恢复全图'
              : isEn
                ? (isolateLabelEn ?? 'Neighborhood Only')
                : (isolateLabelZh ?? '仅看关联邻域')}
          </Button>
        )}
        <Button
          type="button"
          size="xs"
          variant="default"
          data-testid="graph-ask-ai-btn"
          onClick={onAskAi}
        >
          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
          {isEn ? (askAiLabelEn ?? 'Ask AI') : (askAiLabelZh ?? 'AI 关联提问')}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          onClick={onClear}
          aria-label={isEn ? 'Clear selection' : '取消锁定'}
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}

export interface GraphViewportShellProps {
  isFullscreen: boolean;
  /** When true, an outer host (ConceptGraph) owns the `fixed inset-0 z-40` fullscreen shell while this shell fills `flex-1 min-h-0`. */
  externalFullscreen?: boolean;
  onToggleFullscreen: () => void;
  onExitFullscreen: () => void;
  /** When false (e.g. a node is locked or isolated), Escape clears selection first instead of exiting fullscreen. */
  canExitFullscreenOnEscape?: boolean;
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset100: () => void;
  onFitView: () => void;
  onResetLayout?: () => void;
  wheelMode?: 'zoom' | 'pan';
  onToggleWheelMode?: () => void;
  showMinimap: boolean;
  onShowMinimap: () => void;
  infoTitle?: string;
  infoViewKey?: string;
  infoViewLabel?: string;
  infoGuide?: GraphGuideStructuredContent;
  infoContent?: React.ReactNode;
  toolbar?: React.ReactNode;
  sidebar?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}

/**
 * Shared Graph Viewport Shell enforcing 100% parity between Prerequisite DAG and Semantic Bubble Network:
 * - Drawer-aware fullscreen (`sk-drawer-aware-fixed-top`)
 * - Global `Escape` key exits fullscreen cleanly
 * - Consistent top-right zoom/fit/100%/minimap/wheel-mode/info/fullscreen HUD (`top-3 right-3`) clearing the bottom edge
 */
export function GraphViewportShell({
  isFullscreen,
  externalFullscreen = false,
  onToggleFullscreen,
  onExitFullscreen,
  canExitFullscreenOnEscape = true,
  scale,
  onZoomIn,
  onZoomOut,
  onReset100,
  onFitView,
  onResetLayout,
  wheelMode,
  onToggleWheelMode,
  showMinimap,
  onShowMinimap,
  infoTitle,
  infoViewKey,
  infoViewLabel,
  infoGuide,
  infoContent,
  toolbar,
  sidebar,
  children,
  testId,
  className,
}: GraphViewportShellProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [infoOpen, setInfoOpen] = useState(false);
  const hasInfoGuide = Boolean(infoGuide || infoContent);
  const activeInfoTabKey = infoGuide?.tabKey ?? infoViewKey;
  const activeInfoTabLabel = infoGuide?.tabLabel ?? infoViewLabel;

  // Escape closes info modal first before fullscreen exit
  useEffect(() => {
    if (!infoOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        setInfoOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [infoOpen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (
          !canExitFullscreenOnEscape ||
          infoOpen ||
          document.querySelector('[role="dialog"], [role="alertdialog"]')
        ) {
          return;
        }
        e.preventDefault();
        onExitFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, onExitFullscreen, infoOpen, canExitFullscreenOnEscape]);

  return (
    <div
      data-testid={testId}
      className={cn(
        isFullscreen && !externalFullscreen &&
          'fixed inset-y-0 left-0 right-0 z-40 flex flex-col bg-background p-4 sm:p-5 sk-drawer-aware-fixed-top',
        isFullscreen && externalFullscreen && 'flex flex-1 min-h-0 flex-col',
        className,
      )}
    >
      {/* Unified Single-Surface Workspace Container (C12: Canvas + Optional Toolbar + 1px Vertical Hairline Sidebar) */}
      <div
        className={cn(
          'flex flex-col overflow-hidden rounded-xl border border-border bg-surface',
          isFullscreen ? 'flex-1 min-h-0' : '',
        )}
      >
        {toolbar ? (
          <div className="shrink-0 border-b border-border/75 bg-surface">
            {toolbar}
          </div>
        ) : null}

        <div
          className={cn(
            sidebar
              ? 'flex flex-col divide-y divide-border/80 lg:flex-row lg:items-stretch lg:divide-y-0 lg:divide-x'
              : 'relative',
            isFullscreen ? 'flex-1 min-h-0' : '',
            !sidebar && isFullscreen ? 'flex flex-col' : '',
          )}
        >
          <div
            className={cn(
              'relative',
              sidebar ? 'flex-1 min-w-0' : '',
              isFullscreen ? 'flex flex-1 min-h-0 flex-col' : '',
            )}
          >
            {children}

            {/* Unified Top-Right Floating Zoom & View Controls HUD (Fixed-Memory Layout — clears entire bottom edge) */}
            <div
              data-graph-hud="true"
              data-graph-toolbar-anchor="top-right"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-lg border border-border-strong bg-surface/94 p-1 shadow-lg backdrop-blur-sm"
            >
              {hasInfoGuide && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant={infoOpen ? 'secondary' : 'ghost'}
                    data-testid="graph-info-btn"
                    aria-expanded={infoOpen}
                    onClick={() => setInfoOpen((v) => !v)}
                    title={
                      activeInfoTabLabel
                        ? isEn
                          ? `Guide for current view: ${activeInfoTabLabel}`
                          : `当前视图说明：${activeInfoTabLabel}`
                        : isEn
                          ? 'Graph legend, metrics & controls'
                          : '图例、指标口径与操作说明'
                    }
                    className="h-7 px-2 text-[11px]"
                  >
                    <Info className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">{isEn ? 'Guide' : '说明'}</span>
                  </Button>
                  <div className="h-4 w-px bg-border mx-0.5" />
                </>
              )}
              {!showMinimap && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="hidden sm:inline-flex h-7 w-7"
                  onClick={onShowMinimap}
                  title={isEn ? 'Show minimap' : '展开缩略图'}
                  aria-label={isEn ? 'Show minimap' : '展开缩略图'}
                >
                  <MapIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>
              )}
              {wheelMode && onToggleWheelMode && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="hidden md:inline-flex h-7 px-2 text-[11px]"
                    onClick={onToggleWheelMode}
                    title={
                      isEn
                        ? 'Switch mouse wheel mode (Zoom vs Pan)'
                        : '切换鼠标滚轮行为（滚轮缩放 vs 滚轮平移）'
                    }
                  >
                    <Move className="h-3 w-3" strokeWidth={1.75} />
                    {wheelMode === 'zoom'
                      ? isEn
                        ? 'Wheel: Zoom'
                        : '滚轮缩放'
                      : isEn
                        ? 'Wheel: Pan'
                        : '滚轮平移'}
                  </Button>
                  <div className="h-4 w-px bg-border mx-0.5 hidden md:block" />
                </>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={onZoomOut}
                title={isEn ? 'Zoom out (-)' : '缩小 (-)'}
                aria-label={isEn ? 'Zoom out graph' : '缩小图谱'}
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
              <button
                type="button"
                onClick={onReset100}
                title={isEn ? 'Reset to 100% scale' : '重置为 100% 清晰比例'}
                aria-label={isEn ? 'Reset zoom to 100%' : '重置缩放为 100%'}
                className="min-w-[46px] rounded px-1.5 py-1 font-mono text-[11px] font-medium text-foreground hover:bg-surface-subtle cursor-pointer tabular-nums"
              >
                {Math.round(scale * 100)}%
              </button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={onZoomIn}
                title={isEn ? 'Zoom in (+)' : '放大 (+)'}
                aria-label={isEn ? 'Zoom in graph' : '放大图谱'}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 px-2 text-[11px]"
                onClick={onFitView}
                title={isEn ? 'Fit entire graph to view' : '缩放至整图全览'}
              >
                <Eye className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Fit' : '全览'}
              </Button>
              {onResetLayout && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={onResetLayout}
                  title={isEn ? 'Reset node positions & zoom' : '重置节点布局与视角'}
                  aria-label={isEn ? 'Reset layout' : '重置布局'}
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={onToggleFullscreen}
                title={
                  isFullscreen
                    ? isEn
                      ? 'Exit fullscreen (Esc)'
                      : '退出全屏 (Esc)'
                    : isEn
                      ? 'Fullscreen graph'
                      : '全屏浏览图谱'
                }
                aria-label={
                  isFullscreen
                    ? isEn
                      ? 'Exit fullscreen graph'
                      : '退出全屏图谱'
                    : isEn
                      ? 'Toggle fullscreen graph'
                      : '切换全屏图谱'
                }
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </Button>
            </div>
          </div>

          {sidebar}
        </div>
      </div>

      {/* Unified Graph Legend & Controls Info Dialog */}
      {infoOpen &&
        hasInfoGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="graph-info-dialog-backdrop"
            className="fixed inset-0 z-[var(--z-modal)] bg-black/40 backdrop-blur-[1.5px]"
            onClick={() => setInfoOpen(false)}
          >
            <div
              className={
                isFullscreen
                  ? 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4'
                  : WORKSPACE_MODAL_OVERLAY_CLASS
              }
              onClick={(e) => {
                if (e.target === e.currentTarget) setInfoOpen(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={infoTitle ?? (isEn ? 'Graph Legend & Guide' : '图谱图例与指标说明')}
                data-testid="graph-info-dialog"
                data-active-info-tab={activeInfoTabKey}
                data-modal-size="standard"
                data-modal-centering={isFullscreen ? 'viewport' : 'workspace'}
                className={cn(
                  'max-h-[82dvh] flex flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl',
                  MODAL_SIZE_CLASSES.standard,
                )}
                onClick={(e) => e.stopPropagation()}
              >
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                  <Info className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                  <span className="truncate">
                    {infoTitle ?? (isEn ? 'Graph Legend & Guide' : '图谱图例与指标说明')}
                  </span>
                  {activeInfoTabLabel && (
                    <Badge variant="primary" className="shrink-0 text-[10.5px]">
                      {activeInfoTabLabel}
                    </Badge>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="graph-info-close-btn"
                  onClick={() => setInfoOpen(false)}
                  aria-label={isEn ? 'Close guide' : '关闭说明'}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-4 py-3.5 text-xs leading-relaxed text-foreground/90 space-y-3.5">
                {infoGuide ? <GraphGuideContent guide={infoGuide} /> : null}
                {infoContent}
              </div>
              <div className="flex justify-end border-t border-border px-4 py-2.5 bg-surface-subtle/40">
                <Button size="xs" variant="default" onClick={() => setInfoOpen(false)}>
                  {isEn ? 'Got it' : '知道了'}
                </Button>
              </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
