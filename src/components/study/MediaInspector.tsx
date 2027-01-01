import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Maximize2,
  Network,
  PanelLeft,
  PanelTop,
  Video,
  X,
} from 'lucide-react';
import { isHttpOrigin } from '@/engine/ai-config';
import { buildSafeVideoEmbedUrl } from '@/engine/ai-search';
import { aiImageTaskManager } from '@/engine/ai-image-task-manager';
import {
  useStudy,
  type InspectorDockMode,
  type MediaInspectorItem,
} from '@/engine/study-context';
import { releaseActiveInlineVideo } from '@/components/ai/AiMediaGallery';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { DiagramViewport } from './DiagramViewport';
import { ImageViewport } from './ImageViewport';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const TOP_MIN = 32;
const TOP_MAX = 72;
const TOP_DEFAULT = 44;

const LEFT_MIN = 32;
const LEFT_MAX = 68;
const LEFT_DEFAULT = 46;

function clampRatio(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(val * 10) / 10));
}

function isInteractiveGalleryKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.getAttribute('role') === 'separator') return true;
  if (target.closest('[role="separator"]')) return true;
  return false;
}

/**
 * Hardened video viewport for Split Cinema & Fullscreen Inspector (P0-9):
 * - Enforces pure-ID whitelisted embed URLs (YouTube / Bilibili) with strict referrerPolicy
 * - Native `<video>` for direct HTTPS `.mp4` — guarantees `pause()` + `src` cleanup on unmount
 * - Offline `file://` automatically degrades to an honest external watch card (0 silent requests / no Error 153)
 */
function VideoViewport({
  media,
}: {
  media: Extract<MediaInspectorItem, { kind: 'video' }>;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const httpOrigin = isHttpOrigin();
  const embedUrl = buildSafeVideoEmbedUrl(media.videoSourceType, media.videoId);
  const canEmbed = httpOrigin && (media.videoSourceType === 'mp4' || Boolean(embedUrl));

  useEffect(() => {
    return () => {
      const el = videoRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    };
  }, [media.mediaUrl, media.videoId]);

  if (!canEmbed) {
    return (
      <div
        data-testid="media-inspector-video-offline"
        className="flex flex-1 flex-col items-center justify-center gap-3 bg-surface-subtle p-6 text-center"
      >
        <Video className="h-10 w-10 text-muted-foreground" strokeWidth={1.75} />
        <p className="max-w-md text-xs text-muted-foreground">
          {isEn
            ? 'Embedded video players are disabled on offline file:// origins for security and compatibility. Open the video directly in your browser.'
            : '离线 file:// 环境下不加载第三方嵌入式播放器，请点击下方按钮在浏览器中打开原视频。'}
        </p>
        <a
          href={media.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{isEn ? 'Open Video Source' : '在浏览器打开视频'}</span>
        </a>
      </div>
    );
  }

  return (
    <div
      data-testid="media-inspector-video-viewport"
      className="flex flex-1 min-h-0 flex-col items-center justify-center bg-black/90 p-2"
    >
      {media.videoSourceType === 'mp4' ? (
        <video
          ref={videoRef}
          src={media.mediaUrl}
          controls
          playsInline
          className="h-full max-h-full w-full max-w-full object-contain"
        />
      ) : (
        <iframe
          src={embedUrl!}
          title={media.title || 'Video'}
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="h-full w-full rounded border-0"
        />
      )}
    </div>
  );
}

function MediaInspectorHeader({
  media,
  dock,
  galleryLength,
  galleryIndex,
  onPrev,
  onNext,
  onChangeDock,
  onClose,
}: {
  media: MediaInspectorItem;
  dock: 'top' | 'left';
  galleryLength: number;
  galleryIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onChangeDock: (mode: InspectorDockMode) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const KindIcon =
    media.kind === 'image' ? ImageIcon : media.kind === 'video' ? Video : Network;
  const fallbackTitle =
    media.kind === 'image'
      ? isEn
        ? 'Image Split View'
        : '插图对照放大视图'
      : media.kind === 'video'
        ? isEn
          ? 'Video Split Cinema'
          : '视频分屏对照视图'
        : isEn
          ? 'Diagram Split View'
          : '流程图对照放大视图';

  return (
    <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/80 px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
        <KindIcon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
        <span className="truncate">{media.title || fallbackTitle}</span>
        {galleryLength > 1 && (
          <div className="ml-1 inline-flex items-center gap-0.5 rounded-md border border-border bg-surface px-1 py-0.5 text-[10.5px] font-normal text-muted-foreground">
            <button
              type="button"
              data-testid="media-inspector-prev-btn"
              onClick={onPrev}
              aria-label={isEn ? 'Previous item' : '上一项'}
              className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <ChevronLeft className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <span className="px-1 font-mono tabular-nums">
              {galleryIndex + 1} / {galleryLength}
            </span>
            <button
              type="button"
              data-testid="media-inspector-next-btn"
              onClick={onNext}
              aria-label={isEn ? 'Next item' : '下一项'}
              className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {/* 1-click Top / Left / Fullscreen switcher */}
        <div
          role="group"
          aria-label={isEn ? 'Split view layout' : '对照视图布局切换'}
          className="inline-flex items-center rounded-md border border-border bg-surface p-0.5 text-[11px]"
        >
          <button
            type="button"
            onClick={() => onChangeDock('top')}
            aria-pressed={dock === 'top'}
            title={
              isEn
                ? 'Top split: pinned zoomable canvas above scrollable notes/questions'
                : '上下对照：上方固定缩放画布，下方自由滚动读题/笔记'
            }
            className={cn(
              'inline-flex items-center gap-1 rounded px-2 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
              dock === 'top'
                ? 'bg-primary-soft font-medium text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <PanelTop className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Top Split' : '上下对照'}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDock('left')}
            aria-pressed={dock === 'left'}
            title={
              isEn
                ? 'Left split: pinned zoomable canvas left of scrollable notes/questions'
                : '左右对照：左侧固定缩放画布，右侧自由滚动读题/笔记'
            }
            className={cn(
              'inline-flex items-center gap-1 rounded px-2 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
              dock === 'left'
                ? 'bg-primary-soft font-medium text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <PanelLeft className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Left Split' : '左右对照'}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDock('fullscreen')}
            aria-pressed={false}
            title={
              isEn
                ? 'Open fullscreen view (return to split mode anytime)'
                : '切换全屏沉浸看图（随时可一键返回对照模式）'
            }
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 whitespace-nowrap text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <Maximize2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Fullscreen' : '全屏'}</span>
          </button>
        </div>

        <Button
          size="xs"
          variant="outline"
          onClick={onClose}
          title={isEn ? 'Close split view (Esc)' : '收起对照视图 (Esc)'}
          aria-label={isEn ? 'Close split view' : '收起对照视图'}
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span className="hidden sm:inline">{isEn ? 'Close' : '收起'}</span>
          <kbd className="hidden md:inline rounded border border-border bg-surface-subtle px-1 font-mono text-[10px] text-muted-foreground">
            Esc
          </kbd>
        </Button>
      </div>
    </div>
  );
}

export function MediaSplitLayout({
  active,
  className,
  contentClassName,
  children,
}: {
  active: boolean;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}) {
  const {
    inspectedMedia,
    inspectedGallery,
    inspectedGalleryIndex,
    setInspectedGalleryIndex,
    inspectorDock,
    inspectorSessionId,
    inspectorZoomRef,
    setInspectorDock,
    closeMediaInspector,
    preSplitScrollYRef,
    preserveScrollOnCloseRef,
  } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const handleDockZoomChange = useCallback(
    (z: number) => {
      inspectorZoomRef.current = z;
    },
    [inspectorZoomRef],
  );

  const isSplit = Boolean(active && inspectedMedia && inspectorDock !== 'fullscreen');
  const dock: 'top' | 'left' = inspectorDock === 'left' ? 'left' : 'top';

  const containerRef = useRef<HTMLDivElement>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const prevSplitRef = useRef(false);
  const lastPaneScrollTopRef = useRef(0);

  const [topRatio, setTopRatio] = useState(TOP_DEFAULT);
  const [leftRatio, setLeftRatio] = useState(LEFT_DEFAULT);
  const [dragging, setDragging] = useState(false);

  const ratio = dock === 'top' ? topRatio : leftRatio;
  const minPct = dock === 'top' ? TOP_MIN : LEFT_MIN;
  const maxPct = dock === 'top' ? TOP_MAX : LEFT_MAX;
  const defaultPct = dock === 'top' ? TOP_DEFAULT : LEFT_DEFAULT;

  // Auto-collapse inline chat videos & pin inspected Blob URLs while Inspector is open
  useEffect(() => {
    if (!inspectedMedia) return;
    releaseActiveInlineVideo();
    const pinnedSrc = inspectedMedia.kind === 'image' ? inspectedMedia.src : null;
    if (pinnedSrc) aiImageTaskManager.pinObjectUrl(pinnedSrc);
    return () => {
      if (pinnedSrc) aiImageTaskManager.unpinObjectUrl(pinnedSrc);
    };
  }, [inspectedMedia]);

  // Gallery keyboard navigation (ArrowLeft / ArrowRight) — strictly yields to INPUT/TEXTAREA/separator
  useEffect(() => {
    if (!isSplit || inspectedGallery.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isInteractiveGalleryKeyTarget(e.target)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setInspectedGalleryIndex(inspectedGalleryIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setInspectedGalleryIndex(inspectedGalleryIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSplit, inspectedGallery.length, inspectedGalleryIndex, setInspectedGalleryIndex]);

  const updateRatio = useCallback(
    (next: number) => {
      if (dock === 'top') {
        setTopRatio(clampRatio(next, TOP_MIN, TOP_MAX));
      } else {
        setLeftRatio(clampRatio(next, LEFT_MIN, LEFT_MAX));
      }
    },
    [dock],
  );

  // Preserve reading/question scroll offset seamlessly when entering or exiting split mode
  useLayoutEffect(() => {
    const wasSplit = prevSplitRef.current;
    prevSplitRef.current = isSplit;

    if (!wasSplit && isSplit) {
      const targetY = Math.max(0, preSplitScrollYRef.current);
      lastPaneScrollTopRef.current = targetY;
      if (contentScrollRef.current) {
        contentScrollRef.current.scrollTop = targetY;
      }
    } else if (wasSplit && !isSplit) {
      if (preserveScrollOnCloseRef.current && typeof window !== 'undefined') {
        const restoreY = Math.max(0, lastPaneScrollTopRef.current);
        window.scrollTo({ top: restoreY, behavior: 'instant' as ScrollBehavior });
      }
      preserveScrollOnCloseRef.current = true;
    }
  }, [isSplit, preSplitScrollYRef, preserveScrollOnCloseRef]);

  const forceEndSplitterDrag = useCallback(() => {
    setDragging(false);
  }, []);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('blur', forceEndSplitterDrag);
    return () => window.removeEventListener('blur', forceEndSplitterDrag);
  }, [dragging, forceEndSplitterDrag]);

  const handleSplitterPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  };

  const handleSplitterPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (dock === 'top') {
      if (rect.height <= 0) return;
      const pct = ((e.clientY - rect.top) / rect.height) * 100;
      updateRatio(pct);
    } else {
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      updateRatio(pct);
    }
  };

  const endSplitterDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  const handleSplitterKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 8 : 3;
    if (dock === 'top') {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        updateRatio(topRatio - step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        updateRatio(topRatio + step);
      }
    } else {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        updateRatio(leftRatio - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        updateRatio(leftRatio + step);
      }
    }
    if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      updateRatio(minPct);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      updateRatio(maxPct);
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      updateRatio(defaultPct);
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid={isSplit ? 'media-split-layout' : undefined}
      data-inspector-dock={isSplit ? dock : undefined}
      className={
        isSplit
          ? cn(
              'flex min-h-0 min-w-0 flex-1 overflow-hidden',
              dock === 'top' ? 'flex-col' : 'flex-row',
              dragging && 'select-none',
              className,
            )
          : 'contents'
      }
    >
      {isSplit && inspectedMedia && (
        <section
          key="media-inspector-pane"
          aria-label={inspectedMedia.title || (isEn ? 'Split Inspector View' : '对照放大视图')}
          data-testid="media-inspector-pane"
          className="flex shrink-0 flex-col min-h-0 min-w-0 bg-surface"
          style={
            dock === 'top'
              ? { height: `${topRatio}%`, width: '100%' }
              : { width: `${leftRatio}%`, height: '100%' }
          }
        >
          <MediaInspectorHeader
            media={inspectedMedia}
            dock={dock}
            galleryLength={inspectedGallery.length}
            galleryIndex={inspectedGalleryIndex}
            onPrev={() => setInspectedGalleryIndex(inspectedGalleryIndex - 1)}
            onNext={() => setInspectedGalleryIndex(inspectedGalleryIndex + 1)}
            onChangeDock={setInspectorDock}
            onClose={() => closeMediaInspector({ preserveScroll: true })}
          />
          <div className="flex flex-1 min-h-0 flex-col">
            {inspectedMedia.kind === 'image' ? (
              <ImageViewport
                key={`dock-img:${inspectorSessionId}:${inspectedGalleryIndex}`}
                src={inspectedMedia.src}
                fallbackSrc={inspectedMedia.fallbackSrc}
                referrerPolicy={
                  /^https?:\/\//i.test(inspectedMedia.src) ? 'no-referrer' : undefined
                }
                alt={inspectedMedia.alt || inspectedMedia.title}
                mode="dock"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleDockZoomChange}
              />
            ) : inspectedMedia.kind === 'video' ? (
              <VideoViewport
                key={`dock-video:${inspectorSessionId}:${inspectedGalleryIndex}`}
                media={inspectedMedia}
              />
            ) : (
              <DiagramViewport
                key={`dock-mermaid:${inspectorSessionId}:${inspectedGalleryIndex}`}
                svgLight={inspectedMedia.svgLight}
                svgDark={inspectedMedia.svgDark}
                mode="dock"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleDockZoomChange}
              />
            )}
          </div>
        </section>
      )}

      {isSplit && inspectedMedia && (
        <div
          key="media-split-handle"
          role="separator"
          tabIndex={0}
          aria-orientation={dock === 'top' ? 'horizontal' : 'vertical'}
          aria-label={
            dock === 'top'
              ? isEn
                ? 'Drag or press up/down arrow keys to resize pane height, double-click to reset'
                : '拖拽或按上下方向键调整对照图高度，双击复位'
              : isEn
                ? 'Drag or press left/right arrow keys to resize pane width, double-click to reset'
                : '拖拽或按左右方向键调整对照图宽度，双击复位'
          }
          aria-valuemin={minPct}
          aria-valuemax={maxPct}
          aria-valuenow={Math.round(ratio)}
          aria-valuetext={`${Math.round(ratio)}%`}
          data-orientation={dock === 'top' ? 'horizontal' : 'vertical'}
          data-dragging={dragging ? 'true' : 'false'}
          title={
            dock === 'top'
              ? isEn
                ? 'Drag vertically to resize height (double-click to reset)'
                : '上下拖拽调整画布高度（双击恢复默认）'
              : isEn
                ? 'Drag horizontally to resize width (double-click to reset)'
                : '左右拖拽调整画布宽度（双击恢复默认）'
          }
          onPointerDown={handleSplitterPointerDown}
          onPointerMove={handleSplitterPointerMove}
          onPointerUp={endSplitterDrag}
          onPointerCancel={endSplitterDrag}
          onLostPointerCapture={forceEndSplitterDrag}
          onDoubleClick={() => updateRatio(defaultPct)}
          onKeyDown={handleSplitterKeyDown}
          className="no-print sk-split-handle"
        >
          <span className="sk-split-grip" aria-hidden="true" />
        </div>
      )}

      {/* Live Interactive Question / Lecture Notes Scroll Pane (stable key preserves child state) */}
      <div
        key="media-split-content-pane"
        ref={contentScrollRef}
        data-testid={isSplit ? 'media-split-content-pane' : undefined}
        onScroll={
          isSplit
            ? (e) => {
                lastPaneScrollTopRef.current = e.currentTarget.scrollTop;
              }
            : undefined
        }
        className={
          isSplit
            ? cn(
                'flex-1 min-w-0 min-h-0 overflow-y-auto sk-scroll-pane bg-background',
                contentClassName,
              )
            : 'contents'
        }
      >
        {children}
      </div>
    </div>
  );
}

export function MediaInspectorFullscreenDialog() {
  const {
    inspectedMedia,
    inspectedGallery,
    inspectedGalleryIndex,
    setInspectedGalleryIndex,
    inspectorDock,
    lastDockedMode,
    inspectorSessionId,
    inspectorZoomRef,
    setInspectorDock,
    returnToDockedInspector,
    closeMediaInspector,
  } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const handleModalZoomChange = useCallback(
    (z: number) => {
      inspectorZoomRef.current = z;
    },
    [inspectorZoomRef],
  );

  const open = Boolean(inspectedMedia && inspectorDock === 'fullscreen');

  useEffect(() => {
    if (!open || !inspectedMedia) return;
    releaseActiveInlineVideo();
    const pinnedSrc = inspectedMedia.kind === 'image' ? inspectedMedia.src : null;
    if (pinnedSrc) aiImageTaskManager.pinObjectUrl(pinnedSrc);
    return () => {
      if (pinnedSrc) aiImageTaskManager.unpinObjectUrl(pinnedSrc);
    };
  }, [open, inspectedMedia]);

  useEffect(() => {
    if (!open || inspectedGallery.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isInteractiveGalleryKeyTarget(e.target)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setInspectedGalleryIndex(inspectedGalleryIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setInspectedGalleryIndex(inspectedGalleryIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, inspectedGallery.length, inspectedGalleryIndex, setInspectedGalleryIndex]);

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) closeMediaInspector({ preserveScroll: true });
      }}
    >
      <DialogContent className="flex h-[92dvh] w-[96vw] max-w-[96vw] flex-col px-4 pt-4 sm:px-5 sm:pt-5 sk-safe-bottom [--sk-pb:1.25rem]">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-10">
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="truncate text-sm sm:text-base">
              {inspectedMedia?.title ||
                (inspectedMedia?.kind === 'image'
                  ? isEn
                    ? 'Fullscreen Image View'
                    : '插图全屏放大视图'
                  : inspectedMedia?.kind === 'video'
                    ? isEn
                      ? 'Fullscreen Video View'
                      : '视频全屏播放视图'
                    : isEn
                      ? 'Fullscreen Diagram View'
                      : '流程图全屏放大视图')}
            </DialogTitle>
            {inspectedGallery.length > 1 && (
              <div className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-1.5 py-0.5 text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={() => setInspectedGalleryIndex(inspectedGalleryIndex - 1)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <span className="font-mono tabular-nums">
                  {inspectedGalleryIndex + 1} / {inspectedGallery.length}
                </span>
                <button
                  type="button"
                  onClick={() => setInspectedGalleryIndex(inspectedGalleryIndex + 1)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="soft"
              onClick={returnToDockedInspector}
              title={
                isEn
                  ? `Return to ${lastDockedMode === 'top' ? 'top' : 'left'} split view`
                  : `返回${lastDockedMode === 'top' ? '上下对照' : '左右对照'}分屏，边看图边答题/阅读`
              }
            >
              {lastDockedMode === 'top' ? (
                <PanelTop className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <PanelLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {isEn ? 'Back to Split' : '返回对照'}
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                setInspectorDock(lastDockedMode === 'top' ? 'left' : 'top')
              }
            >
              {lastDockedMode === 'top' ? (
                <>
                  <PanelLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Left Split' : '左右对照'}
                </>
              ) : (
                <>
                  <PanelTop className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Top Split' : '上下对照'}
                </>
              )}
            </Button>
          </div>
        </div>
        <DialogDescription className="sr-only">
          {isEn
            ? 'Zoomable and pannable fullscreen viewer. Click Back to Split to return to side-by-side mode, or press Esc to close.'
            : '可自由缩放与拖拽平移的高清全屏视图；点击“返回对照”可切回不遮挡正文的上下或左右分屏模式，按 Esc 关闭。'}
        </DialogDescription>

        {inspectedMedia && (
          <div className="mt-3 flex flex-1 min-h-0 flex-col">
            {inspectedMedia.kind === 'image' ? (
              <ImageViewport
                key={`modal-img:${inspectorSessionId}:${inspectedGalleryIndex}`}
                src={inspectedMedia.src}
                fallbackSrc={inspectedMedia.fallbackSrc}
                referrerPolicy={
                  /^https?:\/\//i.test(inspectedMedia.src) ? 'no-referrer' : undefined
                }
                alt={inspectedMedia.alt || inspectedMedia.title}
                mode="modal"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleModalZoomChange}
              />
            ) : inspectedMedia.kind === 'video' ? (
              <VideoViewport
                key={`modal-video:${inspectorSessionId}:${inspectedGalleryIndex}`}
                media={inspectedMedia}
              />
            ) : (
              <DiagramViewport
                key={`modal-mermaid:${inspectorSessionId}:${inspectedGalleryIndex}`}
                svgLight={inspectedMedia.svgLight}
                svgDark={inspectedMedia.svgDark}
                mode="modal"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleModalZoomChange}
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
