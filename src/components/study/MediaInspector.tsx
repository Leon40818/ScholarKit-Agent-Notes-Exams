import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Maximize2,
  Network,
  PanelLeft,
  PanelTop,
  X,
} from 'lucide-react';
import {
  useStudy,
  type InspectorDockMode,
  type MediaInspectorItem,
} from '@/engine/study-context';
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

function MediaInspectorHeader({
  media,
  dock,
  onChangeDock,
  onClose,
}: {
  media: MediaInspectorItem;
  dock: 'top' | 'left';
  onChangeDock: (mode: InspectorDockMode) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const KindIcon = media.kind === 'image' ? ImageIcon : Network;
  const fallbackTitle =
    media.kind === 'image'
      ? isEn
        ? 'Image Split View'
        : '插图对照放大视图'
      : isEn
        ? 'Diagram Split View'
        : '流程图对照放大视图';

  return (
    <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/80 px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
        <KindIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="truncate">{media.title || fallbackTitle}</span>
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
            <PanelTop className="h-3 w-3 shrink-0" />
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
            <PanelLeft className="h-3 w-3 shrink-0" />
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
            <Maximize2 className="h-3 w-3 shrink-0" />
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
          <X className="h-3.5 w-3.5" />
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
            onChangeDock={setInspectorDock}
            onClose={() => closeMediaInspector({ preserveScroll: true })}
          />
          <div className="flex flex-1 min-h-0 flex-col">
            {inspectedMedia.kind === 'image' ? (
              <ImageViewport
                key={`dock-img:${inspectorSessionId}`}
                src={inspectedMedia.src}
                alt={inspectedMedia.alt || inspectedMedia.title}
                mode="dock"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleDockZoomChange}
              />
            ) : (
              <DiagramViewport
                key={`dock-mermaid:${inspectorSessionId}`}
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

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) closeMediaInspector({ preserveScroll: true });
      }}
    >
      <DialogContent className="flex h-[92dvh] w-[96vw] max-w-[96vw] flex-col p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
          <DialogTitle className="truncate text-sm sm:text-base">
            {inspectedMedia?.title ||
              (inspectedMedia?.kind === 'image'
                ? isEn
                  ? 'Fullscreen Image View'
                  : '插图全屏放大视图'
                : isEn
                  ? 'Fullscreen Diagram View'
                  : '流程图全屏放大视图')}
          </DialogTitle>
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
                <PanelTop className="h-3.5 w-3.5" />
              ) : (
                <PanelLeft className="h-3.5 w-3.5" />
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
                  <PanelLeft className="h-3.5 w-3.5" />
                  {isEn ? 'Left Split' : '左右对照'}
                </>
              ) : (
                <>
                  <PanelTop className="h-3.5 w-3.5" />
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
                key={`modal-img:${inspectorSessionId}`}
                src={inspectedMedia.src}
                alt={inspectedMedia.alt || inspectedMedia.title}
                mode="modal"
                initialZoom={inspectorZoomRef.current}
                onZoomChange={handleModalZoomChange}
              />
            ) : (
              <DiagramViewport
                key={`modal-mermaid:${inspectorSessionId}`}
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
