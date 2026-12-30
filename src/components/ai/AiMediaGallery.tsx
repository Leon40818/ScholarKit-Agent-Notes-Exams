/**
 * ScholarKit v4.1 Five-Mode Responsive Mixed-Media Gallery (ACV Port + P0-9 Hardening).
 *
 * Layout modes ported faithfully from `antigravity-context-viewer/src/renderer/media-lightbox.js`:
 * - `single` (1 item)
 * - `pair` (2 static items; stacks if aspect >= 2.2 or narrow container)
 * - `bento` (3 static items: hero full-width + 2 half-width)
 * - `masonry` (4+ static items, width >= 420px, >=75% portrait `aspect < 0.85`)
 * - `grid` (panoramic `>=2.2` full row, dynamic video `<=2` cols, portrait/landscape orientation clustering)
 *
 * Hardening invariants:
 * - Zero-proxy 3-step image self-healing: `no-referrer` original -> `thumbnailUrl` CDN fallback
 *   (or `origin` retry over HTTPS) -> graceful source link card (zero broken image frames).
 * - Strict `file://` zero-silent-outbound gate: outside `http(s)` origins, images require
 *   explicit click-to-load and videos render honest external link cards (avoids YouTube Error 153).
 * - Global single active video lease (`MAX_ACTIVE_IFRAMES = 1`) + automatic collapse when
 *   entering `MediaInspector`.
 * - rAF-throttled ResizeObserver with `>= 8px` width threshold prevents scroll jitter.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Maximize2,
  Play,
  Video,
} from 'lucide-react';
import { isHttpOrigin } from '@/engine/ai-config';
import { buildSafeVideoEmbedUrl } from '@/engine/ai-search';
import type { AiWebMediaItem } from '@/engine/db';
import { useStudy, type MediaInspectorItem } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Global Single Active Inline Video Lease (`MAX_ACTIVE_IFRAMES = 1`)
// ─────────────────────────────────────────────────────────────────────────────

let activeInlineVideoId: string | null = null;
const videoLeaseListeners = new Set<() => void>();

function notifyVideoLeaseListeners(): void {
  for (const fn of videoLeaseListeners) fn();
}

export function claimActiveInlineVideo(videoKey: string): void {
  if (activeInlineVideoId === videoKey) return;
  activeInlineVideoId = videoKey;
  notifyVideoLeaseListeners();
}

export function releaseActiveInlineVideo(videoKey?: string): void {
  if (videoKey && activeInlineVideoId !== videoKey) return;
  if (activeInlineVideoId === null) return;
  activeInlineVideoId = null;
  notifyVideoLeaseListeners();
}

export function getActiveInlineVideoId(): string | null {
  return activeInlineVideoId;
}

function subscribeVideoLease(listener: () => void): () => void {
  videoLeaseListeners.add(listener);
  return () => {
    videoLeaseListeners.delete(listener);
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. ACV Five-Mode Layout Planner (Pure Functions — Unit-Tested in v19)
// ─────────────────────────────────────────────────────────────────────────────

export type GalleryPlanMode = 'single' | 'pair' | 'bento' | 'masonry' | 'grid';

export interface GalleryCellPlan {
  index: number;
  span: number; // 12-col grid span
  rowCols: number;
  isDynamic?: boolean;
  orientation?: 'auto' | 'wide' | 'landscape' | 'portrait';
}

export interface GalleryLayoutPlan {
  mode: GalleryPlanMode;
  masonryCols: number;
  stacked?: boolean;
  rows: GalleryCellPlan[][];
}

const GIF_RE = /\.gif(?:$|[?#])/i;

export function isDynamicMediaItem(
  item: Pick<AiWebMediaItem, 'kind' | 'mediaUrl'> | null | undefined,
): boolean {
  return Boolean(item && (item.kind === 'video' || GIF_RE.test(item.mediaUrl || '')));
}

export function partitionBalanced(n: number, maxCols: number): number[] {
  if (!Number.isInteger(n) || n <= 0) return [];
  const cap = Math.max(1, Math.floor(Number(maxCols) || 1));
  if (cap === 1) return Array(n).fill(1);
  if (n <= 2) return [Math.min(n, cap)];
  if (n === 4 && cap >= 2) return [2, 2];
  if (n === 6 && cap >= 3) return [3, 3];
  if (n === 9 && cap >= 3) return [3, 3, 3];
  if (n <= cap) return [n];
  const rows = Math.ceil(n / cap);
  const base = Math.floor(n / rows);
  const rem = n % rows;
  const out: number[] = [];
  for (let r = 0; r < rows; r++) out.push(r < rem ? base + 1 : base);
  return out;
}

export function assignMasonryColumns(
  count: number,
  aspects: readonly (number | null | undefined)[],
  cols: number,
  colW: number,
): { columns: number[][]; boxHeights: number[] } {
  const safeCols = Math.max(1, Math.min(count, Math.round(Number(cols) || 2)));
  const safeColW = Math.max(120, Number(colW) || 220);
  const colHeights = new Array<number>(safeCols).fill(0);
  const columns: number[][] = Array.from({ length: safeCols }, () => []);
  const boxHeights = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const rawA = Number(aspects[i]);
    const a = Number.isFinite(rawA) && rawA > 0 ? rawA : 0.66;
    const boxH = Math.max(150, Math.min(420, Math.round(safeColW / a)));
    boxHeights[i] = boxH;
    let bestCol = 0;
    for (let c = 1; c < safeCols; c++) {
      if (colHeights[c] < colHeights[bestCol]) bestCol = c;
    }
    columns[bestCol].push(i);
    colHeights[bestCol] += boxH + 44;
  }
  return { columns, boxHeights };
}

export function planGalleryLayout(
  items: readonly Pick<AiWebMediaItem, 'kind' | 'mediaUrl'>[],
  containerWidth: number,
  aspects: readonly (number | null | undefined)[] = [],
): GalleryLayoutPlan {
  const count = items.length;
  const w = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 640;

  const maxStaticCols = w >= 680 ? 4 : w >= 480 ? 3 : w >= 320 ? 2 : 1;
  const maxDynamicCols = w >= 380 ? 2 : 1;
  if (count === 0) return { mode: 'grid', masonryCols: 0, rows: [] };

  const getAspect = (i: number): number | null => {
    const a = Number(aspects[i]);
    return Number.isFinite(a) && a > 0 ? a : null;
  };
  const hasAnyDynamic = items.some(isDynamicMediaItem);
  const allStatic = !hasAnyDynamic;

  // Mode 4: Masonry for 4+ portrait-dominated static galleries (width >= 420px, >=75% aspect < 0.85)
  if (allStatic && count >= 4 && w >= 420) {
    const known: number[] = [];
    for (let i = 0; i < count; i++) {
      const a = getAspect(i);
      if (a !== null) known.push(a);
    }
    if (known.length >= 4 && known.filter((a) => a < 0.85).length / known.length >= 0.75) {
      const masonryCols =
        count === 4
          ? 2
          : Math.min(count, w >= 880 && count >= 8 ? 4 : w >= 540 ? 3 : 2);
      return {
        mode: 'masonry',
        masonryCols,
        rows: [items.map((_, i) => ({ index: i, span: Math.round(12 / masonryCols), rowCols: masonryCols }))],
      };
    }
  }

  // Mode 1: Single
  if (count === 1) {
    return { mode: 'single', masonryCols: 0, rows: [[{ index: 0, span: 12, rowCols: 1 }]] };
  }

  // Mode 2: Pair
  if (count === 2 && allStatic) {
    const a0 = getAspect(0);
    const a1 = getAspect(1);
    const hasWide = (a0 !== null && a0 >= 2.2) || (a1 !== null && a1 >= 2.2);
    if (hasWide || maxStaticCols === 1) {
      return {
        mode: 'pair',
        masonryCols: 0,
        stacked: true,
        rows: [[{ index: 0, span: 12, rowCols: 1 }], [{ index: 1, span: 12, rowCols: 1 }]],
      };
    }
    return {
      mode: 'pair',
      masonryCols: 0,
      rows: [[{ index: 0, span: 6, rowCols: 2 }, { index: 1, span: 6, rowCols: 2 }]],
    };
  }

  // Mode 3: Bento (3 static items)
  if (count === 3 && allStatic) {
    const a1 = getAspect(1);
    const a2 = getAspect(2);
    const subWide = (a1 !== null && a1 >= 2.2) || (a2 !== null && a2 >= 2.2);
    if (maxStaticCols === 1 || subWide) {
      return {
        mode: 'bento',
        masonryCols: 0,
        rows: [
          [{ index: 0, span: 12, rowCols: 1 }],
          [{ index: 1, span: 12, rowCols: 1 }],
          [{ index: 2, span: 12, rowCols: 1 }],
        ],
      };
    }
    return {
      mode: 'bento',
      masonryCols: 0,
      rows: [
        [{ index: 0, span: 12, rowCols: 1 }],
        [{ index: 1, span: 6, rowCols: 2 }, { index: 2, span: 6, rowCols: 2 }],
      ],
    };
  }

  // Mode 5: Mixed-tier balanced grid (panoramic full row, dynamic <= 2 cols, portrait/landscape clustering)
  const runs: Array<{ kind: 'wide' | 'dynamic' | 'static'; indices: number[] }> = [];
  for (let i = 0; i < count; i++) {
    const dyn = isDynamicMediaItem(items[i]);
    const a = getAspect(i);
    const wide = !dyn && a !== null && a >= 2.2;
    const runKind: 'wide' | 'dynamic' | 'static' = wide ? 'wide' : dyn ? 'dynamic' : 'static';
    const last = runs[runs.length - 1];
    if (last && last.kind === runKind && runKind !== 'wide') {
      last.indices.push(i);
    } else {
      runs.push({ kind: runKind, indices: [i] });
    }
  }

  const mixedTiers = runs.length > 1;
  const rows: GalleryCellPlan[][] = [];

  const emitBalancedRun = (
    indices: number[],
    cap: number,
    opts?: { isDynamic?: boolean; keepFour?: boolean; orientation?: GalleryCellPlan['orientation'] },
  ) => {
    const { isDynamic = false, keepFour = false, orientation = 'auto' } = opts ?? {};
    const rowCounts =
      keepFour && indices.length === 4 && cap >= 4 ? [4] : partitionBalanced(indices.length, cap);
    let cursor = 0;
    for (const rc of rowCounts) {
      const span = Math.max(1, Math.round(12 / rc));
      const row: GalleryCellPlan[] = [];
      for (let k = 0; k < rc && cursor < indices.length; k++, cursor++) {
        row.push({ index: indices[cursor], span, rowCols: rc, isDynamic, orientation });
      }
      if (row.length > 0) rows.push(row);
    }
  };

  for (const run of runs) {
    if (run.kind === 'wide') {
      rows.push([{ index: run.indices[0], span: 12, rowCols: 1, orientation: 'wide' }]);
      continue;
    }
    const cap = run.kind === 'dynamic' ? maxDynamicCols : maxStaticCols;
    if (run.kind === 'static' && run.indices.length >= 4) {
      const landscape: number[] = [];
      const portrait: number[] = [];
      let unknown = 0;
      for (const idx of run.indices) {
        const a = getAspect(idx);
        if (a === null) unknown++;
        else if (a < 0.85) portrait.push(idx);
        else landscape.push(idx);
      }
      if (unknown === 0 && landscape.length >= 2 && portrait.length >= 2) {
        emitBalancedRun(landscape, cap, { keepFour: mixedTiers, orientation: 'landscape' });
        emitBalancedRun(portrait, cap, { keepFour: false, orientation: 'portrait' });
        continue;
      }
    }
    emitBalancedRun(run.indices, cap, {
      isDynamic: run.kind === 'dynamic',
      keepFour: run.kind === 'static' && mixedTiers,
    });
  }

  return { mode: 'grid', masonryCols: 0, rows };
}

function formatDuration(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function mediaItemToInspectorItem(item: AiWebMediaItem): MediaInspectorItem {
  const aspect =
    item.width && item.height && item.height > 0 ? item.width / item.height : undefined;
  if (item.kind === 'video') {
    return {
      id: item.id,
      kind: 'video',
      videoSourceType: item.videoSourceType ?? 'mp4',
      videoId: item.videoId,
      mediaUrl: item.mediaUrl,
      sourceUrl: item.sourceUrl,
      thumbnailUrl: item.thumbnailUrl,
      title: item.title,
      domain: item.domain,
      durationSec: item.durationSec,
      aspectRatio: aspect ?? 16 / 9,
    };
  }
  return {
    id: item.id,
    kind: 'image',
    src: item.mediaUrl,
    fallbackSrc: item.thumbnailUrl,
    sourceUrl: item.sourceUrl,
    alt: item.title,
    title: item.title,
    aspectRatio: aspect,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Individual Media Cards (Zero-Proxy 3-Step Healing + Click-to-Load Video)
// ─────────────────────────────────────────────────────────────────────────────

function ImageMediaCard({
  item,
  boxHeight,
  span,
  isOfflineFile,
  onAspectMeasured,
  onPermanentFail,
  onInspect,
}: {
  item: AiWebMediaItem;
  boxHeight: number;
  span?: number;
  isOfflineFile: boolean;
  onAspectMeasured: (aspect: number) => void;
  onPermanentFail: () => void;
  onInspect: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  // 0 = primary mediaUrl (no-referrer), 1 = thumbnailUrl CDN fallback (or HTTPS origin retry), 2 = failed
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const [userAllowedOffline, setUserAllowedOffline] = useState(false);

  const canFetchImage = !isOfflineFile || userAllowedOffline;
  const currentSrc =
    stage === 0 ? item.mediaUrl : item.thumbnailUrl && item.thumbnailUrl !== item.mediaUrl ? item.thumbnailUrl : item.mediaUrl;
  const currentReferrerPolicy: React.HTMLAttributeReferrerPolicy =
    stage === 1 && (!item.thumbnailUrl || item.thumbnailUrl === item.mediaUrl)
      ? 'origin'
      : 'no-referrer';

  const handleImgError = () => {
    if (stage === 0) {
      if (item.thumbnailUrl && item.thumbnailUrl !== item.mediaUrl) {
        setStage(1);
        return;
      }
      if (isHttpOrigin() && item.mediaUrl.startsWith('https://')) {
        setStage(1);
        return;
      }
    }
    setStage(2);
    onPermanentFail();
  };

  if (stage === 2) return null;

  return (
    <div
      data-testid="ai-media-image-card"
      data-media-id={item.id}
      style={span ? { gridColumn: `span ${span} / span ${span}` } : undefined}
      className="group relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface transition-colors hover:border-primary/50"
    >
      <div
        className="relative flex w-full items-center justify-center overflow-hidden bg-surface-subtle"
        style={{ height: `${boxHeight}px` }}
      >
        {!canFetchImage ? (
          <button
            type="button"
            data-testid="ai-media-offline-load-btn"
            onClick={() => setUserAllowedOffline(true)}
            className="flex flex-col items-center gap-1.5 px-3 py-2 text-center text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <ImageIcon className="h-5 w-5 text-primary/70" strokeWidth={1.75} />
            <span>{isEn ? 'Click to load external image' : '离线隐私保护 · 点击加载外网图片'}</span>
          </button>
        ) : (
          <img
            src={currentSrc}
            alt={item.title}
            loading="lazy"
            referrerPolicy={currentReferrerPolicy}
            onClick={onInspect}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                onAspectMeasured(el.naturalWidth / el.naturalHeight);
              }
            }}
            onError={handleImgError}
            className="max-h-full max-w-full cursor-zoom-in object-contain"
          />
        )}
        <button
          type="button"
          onClick={onInspect}
          title={isEn ? 'Inspect in split view' : '分屏放大查看'}
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md border border-border/80 bg-surface/85 text-muted-foreground opacity-0 backdrop-blur-xs transition-opacity group-hover:opacity-100 hover:text-foreground cursor-pointer"
        >
          <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface-subtle/60 px-2.5 py-1.5 text-[11px]">
        <span className="truncate font-medium text-foreground" title={item.title}>
          {item.title}
        </span>
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground hover:text-primary"
          title={item.domain || item.sourceUrl}
        >
          <span className="max-w-[76px] truncate">{item.domain || item.id}</span>
          <ExternalLink className="h-2.5 w-2.5" strokeWidth={1.75} />
        </a>
      </div>
    </div>
  );
}

function VideoMediaCard({
  item,
  leaseKey,
  boxHeight,
  span,
  isOfflineFile,
  onInspect,
}: {
  item: AiWebMediaItem;
  leaseKey: string;
  boxHeight: number;
  span?: number;
  isOfflineFile: boolean;
  onInspect: () => void;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const activeKey = useSyncExternalStore(
    subscribeVideoLease,
    getActiveInlineVideoId,
    getActiveInlineVideoId,
  );
  const isPlayingInline = activeKey === leaseKey;
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  // Stop & release native <video> element cleanly whenever collapsed or unmounted
  useEffect(() => {
    if (isPlayingInline) return;
    const v = videoElRef.current;
    if (v) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
  }, [isPlayingInline]);

  useEffect(() => {
    return () => {
      releaseActiveInlineVideo(leaseKey);
    };
  }, [leaseKey]);

  const embedUrl = useMemo(
    () => buildSafeVideoEmbedUrl(item.videoSourceType, item.videoId),
    [item.videoSourceType, item.videoId],
  );
  const durationText = formatDuration(item.durationSec);
  const canEmbedInline =
    !isOfflineFile &&
    (item.videoSourceType === 'mp4' || Boolean(embedUrl));

  return (
    <div
      data-testid="ai-media-video-card"
      data-media-id={item.id}
      data-playing={isPlayingInline ? 'true' : 'false'}
      style={span ? { gridColumn: `span ${span} / span ${span}` } : undefined}
      className="group relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface transition-colors hover:border-primary/50"
    >
      <div
        className="relative flex w-full items-center justify-center overflow-hidden bg-surface-subtle"
        style={{ height: `${Math.max(168, boxHeight)}px` }}
      >
        {isPlayingInline && canEmbedInline ? (
          item.videoSourceType === 'mp4' ? (
            <video
              ref={videoElRef}
              src={item.mediaUrl}
              controls
              playsInline
              className="h-full w-full bg-black object-contain"
            />
          ) : (
            <iframe
              src={embedUrl!}
              title={item.title}
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
          )
        ) : (
          <>
            {!isOfflineFile && item.thumbnailUrl && !thumbFailed ? (
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setThumbFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                <Video className="h-7 w-7 opacity-65" strokeWidth={1.75} />
                <span className="text-[11px] uppercase tracking-wider">
                  {item.videoSourceType || 'video'}
                </span>
              </div>
            )}
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/45 via-black/10 to-transparent">
              {canEmbedInline ? (
                <button
                  type="button"
                  data-testid="ai-media-video-play-btn"
                  onClick={() => claimActiveInlineVideo(leaseKey)}
                  aria-label={isEn ? `Play ${item.title}` : `播放 ${item.title}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-slate-900/70 text-white shadow-md backdrop-blur-xs transition-transform hover:scale-105 cursor-pointer"
                >
                  <Play className="h-4.5 w-4.5 translate-x-0.5 fill-current" strokeWidth={1.75} />
                </button>
              ) : (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="ai-media-video-external-link"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/35 bg-slate-900/80 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-slate-900"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{isEn ? 'Watch in Browser' : '在浏览器打开视频'}</span>
                </a>
              )}
            </div>
            {durationText && (
              <span className="absolute bottom-2 right-2 rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                {durationText}
              </span>
            )}
          </>
        )}
        <button
          type="button"
          onClick={() => {
            releaseActiveInlineVideo();
            onInspect();
          }}
          title={isEn ? 'Open in Split Cinema' : '在分屏影院打开'}
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md border border-border/80 bg-surface/85 text-muted-foreground opacity-90 hover:text-foreground cursor-pointer"
        >
          <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface-subtle/60 px-2.5 py-1.5 text-[11px]">
        <span className="truncate font-medium text-foreground" title={item.title}>
          {item.title}
        </span>
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground hover:text-primary"
        >
          <span className="max-w-[76px] truncate">{item.domain || item.videoSourceType}</span>
          <ExternalLink className="h-2.5 w-2.5" strokeWidth={1.75} />
        </a>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Main `<AiMediaGallery />` Component
// ─────────────────────────────────────────────────────────────────────────────

const GALLERY_INITIAL_VISIBLE = 6;

export function AiMediaGallery({
  items,
  scopeId = 'gallery',
  defaultOpen = true,
}: {
  items: readonly AiWebMediaItem[];
  scopeId?: string;
  defaultOpen?: boolean;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const { openMediaInspector } = useStudy();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [expandedAll, setExpandedAll] = useState(false);
  const [containerWidth, setContainerWidth] = useState(520);
  const [measuredAspects, setMeasuredAspects] = useState<Record<string, number>>({});
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const isOfflineFile = !isHttpOrigin();

  // rAF-throttled ResizeObserver with >= 8px change threshold to prevent scroll jitter
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    let lastW = Math.round(el.getBoundingClientRect().width) || 520;
    setContainerWidth(lastW);

    const observer = new ResizeObserver((entries) => {
      const nextW = Math.round(entries[0]?.contentRect?.width ?? 0);
      if (nextW <= 0 || Math.abs(nextW - lastW) < 8) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        lastW = nextW;
        setContainerWidth(nextW);
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const activeItems = useMemo(
    () => items.filter((item) => !failedIds.has(item.id)),
    [items, failedIds],
  );
  const failedItems = useMemo(
    () => items.filter((item) => failedIds.has(item.id)),
    [items, failedIds],
  );

  const visibleItems = useMemo(
    () => (expandedAll ? activeItems : activeItems.slice(0, GALLERY_INITIAL_VISIBLE)),
    [activeItems, expandedAll],
  );

  const aspects = useMemo(
    () =>
      visibleItems.map((item) => {
        const measured = measuredAspects[item.id];
        if (measured && measured > 0) return measured;
        if (item.width && item.height && item.height > 0) return item.width / item.height;
        if (item.kind === 'video') return 16 / 9;
        return null;
      }),
    [visibleItems, measuredAspects],
  );

  const plan = useMemo(
    () => planGalleryLayout(visibleItems, containerWidth, aspects),
    [visibleItems, containerWidth, aspects],
  );

  const inspectorGallery = useMemo(
    () => activeItems.map(mediaItemToInspectorItem),
    [activeItems],
  );

  const handleOpenInspector = useCallback(
    (itemId: string) => {
      releaseActiveInlineVideo();
      const idx = activeItems.findIndex((i) => i.id === itemId);
      if (idx < 0) return;
      openMediaInspector(inspectorGallery[idx], {
        gallery: inspectorGallery,
        initialIndex: idx,
      });
    },
    [activeItems, inspectorGallery, openMediaInspector],
  );

  const markAspect = useCallback((id: string, aspect: number) => {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    setMeasuredAspects((prev) => {
      const existing = prev[id];
      if (existing && Math.abs(existing - aspect) < 0.04) return prev;
      return { ...prev, [id]: aspect };
    });
  }, []);

  const markFailed = useCallback((id: string) => {
    setFailedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  if (items.length === 0) return null;

  const gap = 10;
  const masonryLayout =
    plan.mode === 'masonry' && plan.masonryCols >= 2
      ? assignMasonryColumns(
          visibleItems.length,
          aspects,
          plan.masonryCols,
          Math.max(120, (containerWidth - gap * (plan.masonryCols - 1)) / plan.masonryCols),
        )
      : null;

  return (
    <div
      ref={containerRef}
      data-testid="ai-media-gallery"
      data-plan-mode={plan.mode}
      className="my-2.5 min-w-0 space-y-2"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-[11.5px] font-medium text-foreground hover:border-primary/50 hover:bg-primary-soft/20 cursor-pointer"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
        )}
        <span>
          {isEn ? `Web Media · ${items.length}` : `检索媒体画廊 · ${items.length}`}
        </span>
      </button>

      {open && activeItems.length > 0 && (
        <>
          {plan.mode === 'masonry' && masonryLayout ? (
            <div className="flex items-start gap-2.5" data-masonry="true">
              {masonryLayout.columns.map((colIndices, colIdx) => (
                <div key={`mcol-${colIdx}`} className="flex min-w-0 flex-1 flex-col gap-2.5">
                  {colIndices.map((idx) => {
                    const item = visibleItems[idx];
                    return (
                      <ImageMediaCard
                        key={item.id}
                        item={item}
                        boxHeight={masonryLayout.boxHeights[idx] ?? 220}
                        isOfflineFile={isOfflineFile}
                        onAspectMeasured={(a) => markAspect(item.id, a)}
                        onPermanentFail={() => markFailed(item.id)}
                        onInspect={() => handleOpenInspector(item.id)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-2.5">
              {plan.rows.map((row, rIdx) => {
                const rowCols = row[0]?.rowCols || 1;
                const isPortraitRow = row[0]?.orientation === 'portrait';
                const colW = Math.max(96, (containerWidth - gap * Math.max(0, rowCols - 1)) / rowCols);
                const minH = rowCols === 1 ? 150 : rowCols === 2 ? 140 : isPortraitRow ? 150 : 120;
                const maxH =
                  rowCols === 1
                    ? Math.min(360, Math.max(220, Math.round(containerWidth * 0.56)))
                    : rowCols === 2
                      ? 230
                      : 185;
                const heights: number[] = [];
                for (const cell of row) {
                  const a = aspects[cell.index];
                  if (a && a > 0) {
                    heights.push(Math.max(minH, Math.min(maxH, Math.round(colW / a))));
                  }
                }
                const rowH =
                  heights.length > 0
                    ? heights.sort((x, y) => x - y)[Math.floor(heights.length / 2)]
                    : rowCols === 1
                      ? 210
                      : rowCols === 2
                        ? 176
                        : 150;

                return row.map((cell) => {
                  const item = visibleItems[cell.index];
                  if (!item) return null;
                  if (item.kind === 'video') {
                    return (
                      <VideoMediaCard
                        key={`${rIdx}-${item.id}`}
                        item={item}
                        leaseKey={`${scopeId}:${item.id}`}
                        boxHeight={rowH}
                        span={cell.span}
                        isOfflineFile={isOfflineFile}
                        onInspect={() => handleOpenInspector(item.id)}
                      />
                    );
                  }
                  return (
                    <ImageMediaCard
                      key={`${rIdx}-${item.id}`}
                      item={item}
                      boxHeight={rowH}
                      span={cell.span}
                      isOfflineFile={isOfflineFile}
                      onAspectMeasured={(a) => markAspect(item.id, a)}
                      onPermanentFail={() => markFailed(item.id)}
                      onInspect={() => handleOpenInspector(item.id)}
                    />
                  );
                });
              })}
            </div>
          )}

          {!expandedAll && activeItems.length > GALLERY_INITIAL_VISIBLE && (
            <button
              type="button"
              onClick={() => setExpandedAll(true)}
              className="flex w-full items-center justify-center rounded-lg border border-dashed border-border bg-surface-subtle/60 py-1.5 text-[11.5px] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground cursor-pointer"
            >
              {isEn
                ? `Show ${activeItems.length - GALLERY_INITIAL_VISIBLE} more media items`
                : `展开其余 ${activeItems.length - GALLERY_INITIAL_VISIBLE} 项媒体`}
            </button>
          )}
        </>
      )}

      {/* Step 3 Zero-Proxy Image Healing Fallback: graceful link chips for failed remote hosts */}
      {open && failedItems.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {failedItems.map((item) => (
            <a
              key={`fallback-${item.id}`}
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="ai-media-fallback-link"
              className={cn(
                'inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground',
              )}
            >
              <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{item.title}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
