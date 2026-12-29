import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Hand,
  MousePointerClick,
  MoveHorizontal,
  PanelTop,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;

export function tryParseSvgDimensions(
  svgHtml?: string,
): { width: number; height: number } | null {
  if (!svgHtml) return null;
  const vbMatch = svgHtml.match(
    /viewBox=["']\s*[-.\d]+[\s,]+[-.\d]+[\s,]+([.\d]+)[\s,]+([.\d]+)\s*["']/i,
  );
  if (vbMatch) {
    const w = parseFloat(vbMatch[1]);
    const h = parseFloat(vbMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h };
    }
  }
  const wMatch = svgHtml.match(/\bwidth=["']([.\d]+)(?:px)?["']/i);
  const hMatch = svgHtml.match(/\bheight=["']([.\d]+)(?:px)?["']/i);
  if (wMatch && hMatch) {
    const w = parseFloat(wMatch[1]);
    const h = parseFloat(hMatch[1]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h };
    }
  }
  return null;
}

export function parseSvgDimensions(svgHtml?: string): { width: number; height: number } {
  return tryParseSvgDimensions(svgHtml) ?? { width: 800, height: 420 };
}

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));
}

export function DiagramViewport({
  svgLight,
  svgDark,
  mode,
  initialZoom,
  onZoomChange,
  onRequestExpand,
  expandLabel,
  isExpanded = false,
  className,
}: {
  svgLight?: string;
  svgDark?: string;
  mode: 'inline' | 'dock' | 'modal';
  initialZoom?: number | null;
  onZoomChange?: (zoom: number) => void;
  onRequestExpand?: () => void;
  expandLabel?: string;
  isExpanded?: boolean;
  className?: string;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const resolvedExpandLabel = expandLabel ?? (isEn ? 'Compare' : '对照放大');
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
  } | null>(null);

  const isPaneMode = mode === 'dock' || mode === 'modal';
  const dims = useMemo(() => parseSvgDimensions(svgLight || svgDark), [svgLight, svgDark]);
  const [zoom, setZoom] = useState<number>(mode === 'modal' ? 1.15 : 1);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>(isPaneMode ? 'zoom' : 'pan');
  const [dragging, setDragging] = useState(false);
  const [initialized, setInitialized] = useState(false);

  const computeFitScale = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return 1;
    const pad = mode === 'modal' ? 56 : mode === 'dock' ? 28 : 32;
    const availW = Math.max(160, el.clientWidth - pad);
    const availH = Math.max(120, el.clientHeight - pad);
    if (mode === 'inline') {
      return clampZoom(Math.min(1, availW / dims.width));
    }
    return clampZoom(Math.min(availW / dims.width, availH / dims.height));
  }, [dims.width, dims.height, mode]);

  // Compute readable initial zoom once viewport dimensions are available
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || initialized) return;
    const frame = window.requestAnimationFrame(() => {
      const pad = mode === 'modal' ? 56 : mode === 'dock' ? 28 : 32;
      const availW = Math.max(160, el.clientWidth - pad);
      const availH = Math.max(120, el.clientHeight - pad);

      let initial = 1;
      if (typeof initialZoom === 'number' && Number.isFinite(initialZoom) && initialZoom > 0) {
        initial = clampZoom(initialZoom);
      } else if (mode === 'modal') {
        const fitBoth = Math.min(availW / dims.width, availH / dims.height);
        // Never crush wide horizontal flowcharts into tiny ant-text: open at >=115% crisp readable scale
        initial = fitBoth < 1 ? clampZoom(Math.max(fitBoth, 1.15)) : clampZoom(Math.min(fitBoth, 1.85));
      } else if (mode === 'dock') {
        const fitBoth = Math.min(availW / dims.width, availH / dims.height);
        // Dock split pane: keep node labels crisp (>=95%) while fitting nicely when smaller
        initial = fitBoth < 0.95 ? clampZoom(Math.max(fitBoth, 0.95)) : clampZoom(Math.min(fitBoth, 1.55));
      } else {
        // Inline: preserve readability (>=85%) so long diagrams scroll smoothly instead of shrinking unreadable
        const fitW = availW / dims.width;
        initial = dims.width <= availW ? 1 : clampZoom(Math.max(0.85, Math.min(1, fitW)));
      }
      zoomRef.current = initial;
      setZoom(initial);
      onZoomChange?.(initial);
      setInitialized(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dims.width, dims.height, mode, initialized, initialZoom, onZoomChange]);

  // Reset initialization, scroll position & wheel default when switching diagrams or modes
  useEffect(() => {
    setInitialized(false);
    setWheelMode(isPaneMode ? 'zoom' : 'pan');
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0;
      viewportRef.current.scrollTop = 0;
    }
  }, [svgLight, svgDark, isPaneMode]);

  const zoomTo = useCallback(
    (nextRaw: number, clientX?: number, clientY?: number) => {
      const el = viewportRef.current;
      const stage = stageRef.current;
      const curZoom = zoomRef.current;
      const next = clampZoom(nextRaw);
      if (!el || !stage || next === curZoom) {
        zoomRef.current = next;
        setZoom(next);
        onZoomChange?.(next);
        return;
      }

      const vpRect = el.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const anchorX = typeof clientX === 'number' ? clientX - vpRect.left : el.clientWidth / 2;
      const anchorY = typeof clientY === 'number' ? clientY - vpRect.top : el.clientHeight / 2;
      const normX =
        stageRect.width > 0 ? (vpRect.left + anchorX - stageRect.left) / stageRect.width : 0.5;
      const normY =
        stageRect.height > 0 ? (vpRect.top + anchorY - stageRect.top) / stageRect.height : 0.5;

      zoomRef.current = next;
      setZoom(next);
      onZoomChange?.(next);
      window.requestAnimationFrame(() => {
        const vp = viewportRef.current;
        const st = stageRef.current;
        if (!vp || !st) return;
        const nextVpRect = vp.getBoundingClientRect();
        const nextStRect = st.getBoundingClientRect();
        const stageOffsetLeft = nextStRect.left - nextVpRect.left + vp.scrollLeft;
        const stageOffsetTop = nextStRect.top - nextVpRect.top + vp.scrollTop;
        vp.scrollLeft = Math.max(0, stageOffsetLeft + normX * nextStRect.width - anchorX);
        vp.scrollTop = Math.max(0, stageOffsetTop + normY * nextStRect.height - anchorY);
      });
    },
    [onZoomChange],
  );

  // Non-passive wheel listener for smooth cursor-anchored zoom (dock/modal) or Ctrl+wheel zoom (inline)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const shouldZoom =
        (isPaneMode && wheelMode === 'zoom') || e.ctrlKey || e.metaKey;
      if (shouldZoom) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        zoomTo(zoomRef.current * factor, e.clientX, e.clientY);
        return;
      }

      // In dock/modal pan mode, translate vertical wheel to horizontal scroll when only X overflows
      if (
        isPaneMode &&
        !e.shiftKey &&
        Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        el.scrollHeight <= el.clientHeight + 2 &&
        el.scrollWidth > el.clientWidth + 2
      ) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isPaneMode, wheelMode, zoomTo]);

  const forceEndDrag = useCallback(() => {
    dragRef.current = null;
    setDragging(false);
  }, []);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('blur', forceEndDrag);
    return () => window.removeEventListener('blur', forceEndDrag);
  }, [dragging, forceEndDrag]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = viewportRef.current;
    if (!el) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: el.scrollLeft,
      startTop: el.scrollTop,
    };
    setDragging(true);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without capture support
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = viewportRef.current;
    if (!drag || !el) return;
    el.scrollLeft = drag.startLeft - (e.clientX - drag.startX);
    el.scrollTop = drag.startTop - (e.clientY - drag.startY);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = viewportRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (el) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
    }
  };

  const handleDoubleClick = () => {
    const fit = computeFitScale();
    if (Math.abs(zoom - 1) < 0.08) {
      zoomTo(isPaneMode ? Math.max(1.5, fit) : fit);
    } else {
      zoomTo(1);
    }
  };

  const scaledW = Math.round(dims.width * zoom);
  const scaledH = Math.round(dims.height * zoom);
  const isWideOverflow = dims.width > 740;

  return (
    <div className={cn('flex flex-col', isPaneMode && 'flex-1 min-h-0', className)}>
      {/* Interactive Zoom & Pan Toolbar */}
      <div
        className={cn(
          'no-print flex flex-wrap items-center justify-between gap-1.5 text-xs',
          mode === 'modal'
            ? 'mb-2.5 rounded-lg border border-border bg-surface-subtle/60 px-3 py-1.5'
            : mode === 'dock'
              ? 'shrink-0 border-b border-border/70 bg-surface-subtle/45 px-2.5 py-1'
              : 'border-b border-border/60 bg-surface-subtle/35 px-3 py-1.5',
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => zoomTo(zoom - 0.25)}
              disabled={zoom <= MIN_ZOOM}
              aria-label={isEn ? 'Zoom out diagram' : '缩小图表'}
              title={isEn ? 'Zoom out (-25%)' : '缩小 (-25%)'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-diagram-zoom-pct={mode}
              onClick={() => zoomTo(1)}
              title={isEn ? 'Click to reset to 100% scale' : '点击重置为 100% 原尺寸'}
              className="min-w-[3.2rem] px-1.5 text-center font-mono text-[11px] font-semibold text-foreground tabular-nums hover:text-primary cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomTo(zoom + 0.25)}
              disabled={zoom >= MAX_ZOOM}
              aria-label={isEn ? 'Zoom in diagram' : '放大图表'}
              title={isEn ? 'Zoom in (+25%)' : '放大 (+25%)'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button size="xs" variant="outline" onClick={() => zoomTo(1)}>
            1:1
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => zoomTo(computeFitScale())}
            title={isEn ? 'Scale to fit current viewport' : '缩放至完整适配当前视口'}
          >
            <Scan className="h-3 w-3" />
            {isEn ? 'Fit' : '适配'}
          </Button>

          {isPaneMode && (
            <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setWheelMode('zoom')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors cursor-pointer',
                  wheelMode === 'zoom'
                    ? 'bg-primary-soft font-medium text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <MousePointerClick className="h-3 w-3" />
                {isEn ? 'Wheel zoom' : '滚轮缩放'}
              </button>
              <button
                type="button"
                onClick={() => setWheelMode('pan')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors cursor-pointer',
                  wheelMode === 'pan'
                    ? 'bg-primary-soft font-medium text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Hand className="h-3 w-3" />
                {isEn ? 'Wheel pan' : '滚轮平移'}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          {isPaneMode ? (
            <>
              <span className="hidden sm:inline font-mono tabular-nums">
                {Math.round(dims.width)} × {Math.round(dims.height)} px
              </span>
              <span className="hidden xl:inline">
                {isEn
                  ? `Drag to pan · ${wheelMode === 'zoom' ? 'Wheel to zoom' : 'Wheel to scroll'} · Double-click to toggle zoom`
                  : `拖动平移 · ${wheelMode === 'zoom' ? '滚轮缩放' : '滚轮滚动'} · 双击切换比例`}
              </span>
            </>
          ) : (
            <>
              {isWideOverflow && (
                <span className="hidden md:inline-flex items-center gap-1">
                  <MoveHorizontal className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  {isEn ? 'Drag or scroll · Ctrl+wheel zoom' : '拖动或滚动浏览 · Ctrl+滚轮缩放'}
                </span>
              )}
              {onRequestExpand && (
                <Button
                  size="xs"
                  variant={isExpanded ? 'secondary' : 'outline'}
                  onClick={onRequestExpand}
                  title={
                    isEn
                      ? 'Open in non-blocking split view alongside notes and questions'
                      : '在非阻塞分屏视图中放大对照，不遮挡题干与作答区'
                  }
                >
                  <PanelTop className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isExpanded ? (isEn ? 'Comparing' : '正在对照') : resolvedExpandLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Scrollable + Pointer-Draggable Vector Stage */}
      <div
        ref={viewportRef}
        data-diagram-viewport={mode}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={forceEndDrag}
        onDoubleClick={handleDoubleClick}
        className={cn(
          'relative overflow-auto select-none',
          mode === 'modal'
            ? 'sk-graph-canvas sk-scroll-pane flex-1 min-h-0 rounded-xl border border-border'
            : mode === 'dock'
              ? 'sk-graph-canvas sk-scroll-pane flex-1 min-h-0'
              : 'max-h-[520px] bg-background/50',
          dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        <div
          className={cn(
            'flex min-h-full min-w-max',
            mode === 'dock' ? 'p-3 sm:p-4' : 'p-5 sm:p-6',
          )}
        >
          <div
            ref={stageRef}
            data-diagram-stage={mode}
            className="sk-diagram-zoom-stage m-auto shrink-0"
            style={{ width: scaledW, height: scaledH }}
          >
            {svgLight && (
              <div
                className="sk-diagram-light h-full w-full"
                dangerouslySetInnerHTML={{ __html: svgLight }}
              />
            )}
            {svgDark && (
              <div
                className="sk-diagram-dark h-full w-full"
                dangerouslySetInnerHTML={{ __html: svgDark }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
