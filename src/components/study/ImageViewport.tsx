import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Hand,
  ImageOff,
  MousePointerClick,
  PanelTop,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { tryParseSvgDimensions } from './DiagramViewport';
import { cn } from '@/lib/utils';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;
const FALLBACK_DIMS = { width: 860, height: 480 };

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));
}

function parseSvgDataUriDimensions(src: string): { width: number; height: number } | null {
  if (!src.startsWith('data:image/svg+xml')) return null;
  const commaIdx = src.indexOf(',');
  if (commaIdx < 0) return null;
  const header = src.slice(0, commaIdx).toLowerCase();
  const payload = src.slice(commaIdx + 1);
  try {
    const svgText = header.includes(';base64')
      ? window.atob(payload.replace(/\s+/g, ''))
      : decodeURIComponent(payload);
    return tryParseSvgDimensions(svgText);
  } catch {
    return null;
  }
}

function resolveImageDimensions(
  src: string,
  img?: HTMLImageElement | null,
): { width: number; height: number } {
  const svgDims = parseSvgDataUriDimensions(src);
  if (svgDims && svgDims.width > 0 && svgDims.height > 0) return svgDims;
  if (img) {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
    if (img.clientWidth > 0 && img.clientHeight > 0) {
      return { width: img.clientWidth, height: img.clientHeight };
    }
  }
  return FALLBACK_DIMS;
}

export interface ImageViewportProps {
  src: string;
  fallbackSrc?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  alt?: string;
  mode: 'inline' | 'dock' | 'modal';
  initialZoom?: number | null;
  onZoomChange?: (zoom: number) => void;
  onRequestExpand?: (aspectRatio?: number) => void;
  expandLabel?: string;
  isExpanded?: boolean;
  className?: string;
}

export function ImageViewport({
  src,
  fallbackSrc,
  referrerPolicy,
  alt,
  mode,
  initialZoom,
  onZoomChange,
  onRequestExpand,
  expandLabel,
  isExpanded = false,
  className,
}: ImageViewportProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const resolvedAlt = alt ?? (isEn ? 'Course figure' : '课程插图');
  const resolvedExpandLabel = expandLabel ?? (isEn ? 'Compare' : '对照放大');
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
  } | null>(null);

  const isPaneMode = mode === 'dock' || mode === 'modal';
  const [activeSrc, setActiveSrc] = useState<string>(src);
  const [dims, setDims] = useState<{ width: number; height: number } | null>(() =>
    parseSvgDataUriDimensions(src),
  );
  const [loadError, setLoadError] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const [wheelMode, setWheelMode] = useState<'zoom' | 'pan'>(isPaneMode ? 'zoom' : 'pan');
  const [dragging, setDragging] = useState(false);
  const [initialized, setInitialized] = useState(false);

  // Reset state & scroll position on src/mode change; handle SVG data URIs & already-decoded cached images
  useEffect(() => {
    setActiveSrc(src);
    setLoadError(false);
    setInitialized(false);
    setWheelMode(isPaneMode ? 'zoom' : 'pan');
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0;
      viewportRef.current.scrollTop = 0;
    }

    const svgDims = parseSvgDataUriDimensions(src);
    if (svgDims) {
      setDims(svgDims);
      return;
    }

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setDims(resolveImageDimensions(src, img));
    } else {
      setDims(null);
    }
  }, [src, isPaneMode]);

  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const nextDims = resolveImageDimensions(activeSrc, e.currentTarget);
      setLoadError(false);
      setDims((prev) =>
        prev && prev.width === nextDims.width && prev.height === nextDims.height
          ? prev
          : nextDims,
      );
    },
    [activeSrc],
  );

  const handleImageError = useCallback(() => {
    if (fallbackSrc && activeSrc !== fallbackSrc) {
      setActiveSrc(fallbackSrc);
      return;
    }
    setLoadError(true);
  }, [fallbackSrc, activeSrc]);

  const computeFitScale = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !dims || dims.width <= 0 || dims.height <= 0) return 1;
    const pad = mode === 'modal' ? 48 : mode === 'dock' ? 28 : 24;
    const availW = Math.max(160, el.clientWidth - pad);
    const availH = Math.max(120, el.clientHeight - pad);
    if (mode === 'inline') {
      return clampZoom(Math.min(1, availW / dims.width));
    }
    return clampZoom(Math.min(availW / dims.width, availH / dims.height));
  }, [dims, mode]);

  // Compute readable initial zoom once dimensions and viewport size are available
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !dims || dims.width <= 0 || dims.height <= 0 || initialized) return;
    const frame = window.requestAnimationFrame(() => {
      const pad = mode === 'modal' ? 48 : mode === 'dock' ? 28 : 24;
      const availW = Math.max(160, el.clientWidth - pad);
      const availH = Math.max(120, el.clientHeight - pad);

      let initial = 1;
      if (typeof initialZoom === 'number' && Number.isFinite(initialZoom) && initialZoom > 0) {
        initial = clampZoom(initialZoom);
      } else if (mode === 'inline') {
        // Full-width crisp preview immediately without zooming; never upscale tiny images
        const fitW = availW / dims.width;
        initial = dims.width <= availW ? 1 : clampZoom(fitW);
      } else {
        const fitBoth = Math.min(availW / dims.width, availH / dims.height);
        initial = fitBoth >= 1 ? clampZoom(Math.min(fitBoth, 1.4)) : clampZoom(fitBoth);
      }
      zoomRef.current = initial;
      setZoom(initial);
      onZoomChange?.(initial);
      setInitialized(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dims, mode, initialized, initialZoom, onZoomChange]);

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

  // Non-passive wheel listener: direct cursor-anchored zoom in dock/modal; Ctrl/Cmd+wheel in inline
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
    if (e.button !== 0 || loadError) return;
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
    if (loadError) return;
    const fit = computeFitScale();
    if (Math.abs(zoomRef.current - 1) < 0.08) {
      zoomTo(isPaneMode ? Math.max(1.5, fit) : fit);
    } else {
      zoomTo(1);
    }
  };

  const hasValidDims = Boolean(dims && dims.width > 0 && dims.height > 0);
  const scaledW = hasValidDims && dims ? Math.round(dims.width * zoom) : undefined;
  const scaledH = hasValidDims && dims ? Math.round(dims.height * zoom) : undefined;
  const aspectRatio =
    hasValidDims && dims ? dims.width / dims.height : undefined;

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
              onClick={() => zoomTo(zoomRef.current - 0.25)}
              disabled={loadError || zoom <= MIN_ZOOM}
              aria-label={isEn ? 'Zoom out image' : '缩小插图'}
              title={isEn ? 'Zoom out (-25%)' : '缩小 (-25%)'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-image-zoom-pct={mode}
              disabled={loadError}
              onClick={() => zoomTo(1)}
              title={isEn ? 'Click to reset to 100% scale' : '点击重置为 100% 原尺寸'}
              className="min-w-[3.1rem] px-1.5 text-center font-mono text-[11px] font-semibold text-foreground tabular-nums hover:text-primary disabled:opacity-40 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomTo(zoomRef.current + 0.25)}
              disabled={loadError || zoom >= MAX_ZOOM}
              aria-label={isEn ? 'Zoom in image' : '放大插图'}
              title={isEn ? 'Zoom in (+25%)' : '放大 (+25%)'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button size="xs" variant="outline" disabled={loadError} onClick={() => zoomTo(1)}>
            1:1
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={loadError}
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
              {hasValidDims && dims && (
                <span className="hidden sm:inline font-mono tabular-nums">
                  {Math.round(dims.width)} × {Math.round(dims.height)} px
                </span>
              )}
              <span className="hidden xl:inline">
                {isEn
                  ? `Drag to pan · ${wheelMode === 'zoom' ? 'Wheel to zoom' : 'Wheel to scroll'} · Double-click to toggle zoom`
                  : `拖动平移 · ${wheelMode === 'zoom' ? '滚轮缩放' : '滚轮滚动'} · 双击切换比例`}
              </span>
            </>
          ) : (
            <>
              <span className="hidden md:inline">
                {isEn ? 'Drag to pan · Ctrl+wheel zoom' : '拖动平移 · Ctrl+滚轮缩放'}
              </span>
              {onRequestExpand && !loadError && (
                <Button
                  size="xs"
                  variant={isExpanded ? 'default' : 'soft'}
                  onClick={() => onRequestExpand(aspectRatio)}
                  title={
                    isEn
                      ? 'Open in non-blocking split view alongside notes and questions'
                      : '在非阻塞分屏视图中放大对照，不遮挡题干与作答区'
                  }
                >
                  <PanelTop className="h-3.5 w-3.5" />
                  {isExpanded ? (isEn ? 'Comparing' : '正在对照') : resolvedExpandLabel}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Scrollable + Pointer-Draggable Image Stage */}
      <div
        ref={viewportRef}
        data-image-viewport={mode}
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
              : 'max-h-[540px] bg-background/50',
          loadError ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
      >
        {loadError ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <ImageOff className="h-6 w-6 opacity-60" />
            <p className="font-medium text-foreground">
              {isEn ? 'Failed to load image' : '插图加载失败'}
            </p>
            {resolvedAlt && <p className="max-w-md text-[11px]">{resolvedAlt}</p>}
          </div>
        ) : (
          <div
            className={cn(
              'flex min-h-full',
              hasValidDims ? 'min-w-max' : 'w-full justify-center',
              mode === 'dock' ? 'p-3 sm:p-4' : 'p-4 sm:p-5',
            )}
          >
            <div
              ref={stageRef}
              data-image-stage={mode}
              data-sized={scaledW && scaledH ? 'true' : 'false'}
              className="sk-image-zoom-stage m-auto shrink-0"
              style={
                scaledW && scaledH
                  ? { width: scaledW, height: scaledH }
                  : undefined
              }
            >
              <img
                ref={imgRef}
                src={activeSrc}
                alt={resolvedAlt}
                referrerPolicy={referrerPolicy}
                draggable={false}
                onLoad={handleImageLoad}
                onError={handleImageError}
                className={cn(
                  'block rounded',
                  scaledW && scaledH
                    ? 'h-full w-full object-contain'
                    : 'mx-auto max-h-[500px] max-w-full object-contain',
                )}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
