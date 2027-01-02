import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import {
  ActiveSelection,
  Canvas,
  Circle,
  IText,
  Line,
  Path,
  PencilBrush,
  Point,
  Rect,
  config as fabricConfig,
  util as fabricUtil,
  type FabricObject,
  type TPointerEventInfo,
} from 'fabric';
import {
  AlertTriangle,
  Check,
  Circle as CircleIcon,
  Copy,
  Eraser,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  NotebookPen,
  PenTool,
  Plus,
  Redo2,
  Scissors,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  listExamScratchpadPages,
  loadExamScratchpadPage,
  purgeExpiredExamScratchpads,
  saveExamScratchpadPage,
} from '@/engine/db';
import { useI18n } from '@/lib/i18n';
import {
  MAX_STROKES_PER_PAGE,
  createEmptyScratchpadPayload,
  decodeScratchpadPayload,
  decodeStrokeFromCompact,
  dequantizeHalfPx,
  encodeScratchpadPayload,
  encodeStrokeToCompact,
  quantizeHalfPx,
  type CompactScratchpadPayload,
  type CompactScratchpadShape,
  type CompactScratchpadText,
  type CompactStrokeTuple,
  type ScratchpadPoint,
} from '@/lib/scratchpad-codec';
import { cn } from '@/lib/utils';

export type ScratchpadTool =
  | 'pen'
  | 'eraser'
  | 'select'
  | 'line'
  | 'rect'
  | 'circle'
  | 'text';

export interface ScratchpadPendingInsert {
  id: number;
  text: string;
}

export interface ScratchpadDrawerProps {
  open: boolean;
  onClose: () => void;
  courseId: string;
  examId: string;
  questionId: string;
  /** Human-readable question badge label (e.g. `Q1`). */
  questionLabel?: string;
  /** Optional controlled desktop drawer width in px (clamped to `320px..68vw`, default `460`). */
  widthPx?: number;
  onWidthChange?: (widthPx: number) => void;
  /** Fires when a Fabric IText enters or exits editing so calculator keyboard routing yields 100%. */
  onTextEditingChange?: (editing: boolean) => void;
  /** Triggered by FloatingCalculatorWindow's "贴入草稿" button to drop a movable IText node on canvas. */
  pendingInsertText?: ScratchpadPendingInsert | null;
  /** Increment from host on exam submit/restart to immediately clear the active live canvas. */
  clearRevision?: number;
  className?: string;
}

interface InkPreset {
  idx: number;
  cssVar: string;
  fallbackLight: string;
  fallbackDark: string;
  labelZh: string;
  labelEn: string;
}

const INK_PRESETS: readonly InkPreset[] = [
  {
    idx: 0,
    cssVar: '--foreground',
    fallbackLight: '#1e293b',
    fallbackDark: '#f1f5f9',
    labelZh: '墨色',
    labelEn: 'Ink',
  },
  {
    idx: 1,
    cssVar: '--flag-red',
    fallbackLight: '#dc2626',
    fallbackDark: '#f87171',
    labelZh: '红笔',
    labelEn: 'Red',
  },
  {
    idx: 2,
    cssVar: '--flag-blue',
    fallbackLight: '#2563eb',
    fallbackDark: '#60a5fa',
    labelZh: '蓝笔',
    labelEn: 'Blue',
  },
  {
    idx: 3,
    cssVar: '--flag-green',
    fallbackLight: '#16a34a',
    fallbackDark: '#4ade80',
    labelZh: '绿笔',
    labelEn: 'Green',
  },
  {
    idx: 4,
    cssVar: '--flag-purple',
    fallbackLight: '#9333ea',
    fallbackDark: '#c084fc',
    labelZh: '紫笔',
    labelEn: 'Purple',
  },
] as const;

const PEN_WIDTH_OPTIONS = [
  { width: 1.5, labelZh: '细', labelEn: 'Fine' },
  { width: 2.5, labelZh: '中', labelEn: 'Medium' },
  { width: 4.5, labelZh: '粗', labelEn: 'Bold' },
] as const;

const DEFAULT_WIDTH_PX = 460;
const MIN_WIDTH_PX = 320;
const MAX_WIDTH_VW_RATIO = 0.68;
const MAX_UNDO_STEPS = 40;
const SAVE_DEBOUNCE_MS = 1500;
const WIDTH_PREF_STORAGE_KEY = 'scholarkit:scratchpad-width-px:v1';

type ScratchpadFabricObject = FabricObject & {
  __skColorIdx?: number;
};

let hasPurgedExpiredThisSession = false;

function clampDrawerWidth(raw: number): number {
  const vwMax =
    typeof window !== 'undefined' && window.innerWidth > 0
      ? Math.max(MIN_WIDTH_PX, Math.round(window.innerWidth * MAX_WIDTH_VW_RATIO))
      : 920;
  return Math.min(vwMax, Math.max(MIN_WIDTH_PX, Math.round(raw)));
}

function readPersistedWidthPref(): number {
  if (typeof window === 'undefined') return DEFAULT_WIDTH_PX;
  try {
    const raw = window.localStorage.getItem(WIDTH_PREF_STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTH_PX;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_WIDTH_PX;
    return clampDrawerWidth(parsed);
  } catch {
    return DEFAULT_WIDTH_PX;
  }
}

function persistWidthPref(width: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WIDTH_PREF_STORAGE_KEY, String(Math.round(width)));
  } catch {
    // ignore storage errors
  }
}

function isDarkThemeActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function resolveInkColor(colorIdx: number, hostEl?: HTMLElement | null): string {
  const preset = INK_PRESETS[colorIdx] ?? INK_PRESETS[0];
  const fallback = isDarkThemeActive() ? preset.fallbackDark : preset.fallbackLight;
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return fallback;
  }
  const el = hostEl ?? document.documentElement;
  const computed = getComputedStyle(el).getPropertyValue(preset.cssVar).trim();
  return computed || fallback;
}

function getObjectColorIdx(obj: FabricObject): number {
  const tagged = (obj as ScratchpadFabricObject).__skColorIdx;
  if (typeof tagged === 'number' && Number.isInteger(tagged) && tagged >= 0 && tagged < INK_PRESETS.length) {
    return tagged;
  }
  return 0;
}

function tagObjectColorIdx(obj: FabricObject, colorIdx: number): void {
  (obj as ScratchpadFabricObject).__skColorIdx =
    colorIdx >= 0 && colorIdx < INK_PRESETS.length ? colorIdx : 0;
}

function extractPointsFromFabricPath(pathObj: Path): ScratchpadPoint[] {
  const commands = pathObj.path;
  if (!Array.isArray(commands) || commands.length === 0) return [];
  const offsetX = pathObj.pathOffset?.x ?? 0;
  const offsetY = pathObj.pathOffset?.y ?? 0;
  const matrix = pathObj.calcTransformMatrix();
  const points: ScratchpadPoint[] = [];

  const pushLocal = (lx: number, ly: number) => {
    const world = fabricUtil.transformPoint(new Point(lx - offsetX, ly - offsetY), matrix);
    points.push({ x: world.x, y: world.y });
  };

  for (const cmd of commands) {
    if (!Array.isArray(cmd) || cmd.length < 3) continue;
    const type = String(cmd[0]).toUpperCase();
    if (type === 'M' || type === 'L') {
      pushLocal(Number(cmd[1]), Number(cmd[2]));
    } else if (type === 'Q' && cmd.length >= 5) {
      pushLocal(Number(cmd[1]), Number(cmd[2]));
      pushLocal(Number(cmd[3]), Number(cmd[4]));
    } else if (type === 'C' && cmd.length >= 7) {
      pushLocal(Number(cmd[1]), Number(cmd[2]));
      pushLocal(Number(cmd[3]), Number(cmd[4]));
      pushLocal(Number(cmd[5]), Number(cmd[6]));
    }
  }
  return points;
}

function buildSmoothSvgPathFromPoints(points: readonly ScratchpadPoint[]): string {
  if (points.length === 0) return 'M 0 0';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.1} ${p.y + 0.1}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }
  const parts: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const cur = points[i];
    const next = points[i + 1];
    const midX = (cur.x + next.x) / 2;
    const midY = (cur.y + next.y) / 2;
    parts.push(`Q ${cur.x} ${cur.y} ${midX} ${midY}`);
  }
  const last = points[points.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(' ');
}

function extractCanvasPayload(canvas: Canvas): CompactScratchpadPayload {
  const strokes: CompactStrokeTuple[] = [];
  const shapes: CompactScratchpadShape[] = [];
  const texts: CompactScratchpadText[] = [];

  for (const obj of canvas.getObjects()) {
    const colorIdx = getObjectColorIdx(obj);
    if (obj instanceof Path) {
      if (strokes.length >= MAX_STROKES_PER_PAGE) continue;
      const pts = extractPointsFromFabricPath(obj);
      if (pts.length === 0) continue;
      const avgScale = ((obj.scaleX ?? 1) + (obj.scaleY ?? 1)) / 2;
      const widthPx = Math.max(0.5, (obj.strokeWidth ?? 2) * avgScale);
      strokes.push(encodeStrokeToCompact({ colorIdx, widthPx, points: pts }));
    } else if (obj instanceof Line) {
      const lp = obj.calcLinePoints();
      const matrix = obj.calcTransformMatrix();
      const p1 = fabricUtil.transformPoint(new Point(lp.x1, lp.y1), matrix);
      const p2 = fabricUtil.transformPoint(new Point(lp.x2, lp.y2), matrix);
      const avgScale = ((obj.scaleX ?? 1) + (obj.scaleY ?? 1)) / 2;
      shapes.push({
        t: 'line',
        c: colorIdx,
        sw: Math.max(1, quantizeHalfPx((obj.strokeWidth ?? 2) * avgScale)),
        x1: quantizeHalfPx(p1.x),
        y1: quantizeHalfPx(p1.y),
        x2: quantizeHalfPx(p2.x),
        y2: quantizeHalfPx(p2.y),
      });
    } else if (obj instanceof Rect) {
      const w = (obj.width ?? 0) * (obj.scaleX ?? 1);
      const h = (obj.height ?? 0) * (obj.scaleY ?? 1);
      const angle = Math.round(obj.angle ?? 0);
      shapes.push({
        t: 'rect',
        c: colorIdx,
        sw: Math.max(1, quantizeHalfPx(obj.strokeWidth ?? 2)),
        x: quantizeHalfPx(obj.left ?? 0),
        y: quantizeHalfPx(obj.top ?? 0),
        w: quantizeHalfPx(w),
        h: quantizeHalfPx(h),
        ...(angle !== 0 ? { a: angle } : {}),
      });
    } else if (obj instanceof Circle) {
      const avgScale = ((obj.scaleX ?? 1) + (obj.scaleY ?? 1)) / 2;
      const radius = Math.max(1, (obj.radius ?? 1) * avgScale);
      const center = obj.getCenterPoint();
      shapes.push({
        t: 'circle',
        c: colorIdx,
        sw: Math.max(1, quantizeHalfPx(obj.strokeWidth ?? 2)),
        cx: quantizeHalfPx(center.x),
        cy: quantizeHalfPx(center.y),
        r: quantizeHalfPx(radius),
      });
    } else if (obj instanceof IText) {
      const content = obj.text ?? '';
      if (!content.trim()) continue;
      const avgScale = ((obj.scaleX ?? 1) + (obj.scaleY ?? 1)) / 2;
      const fontSize = Math.max(10, Math.min(72, Math.round((obj.fontSize ?? 16) * avgScale)));
      const angle = Math.round(obj.angle ?? 0);
      texts.push({
        x: Math.round((obj.left ?? 0) * 2) / 2,
        y: Math.round((obj.top ?? 0) * 2) / 2,
        text: content,
        colorIdx,
        fontSize,
        ...(angle !== 0 ? { angle } : {}),
      });
    }
  }

  return {
    v: 1,
    s: strokes,
    shapes,
    texts,
  };
}

function hydrateCanvasFromPayload(
  canvas: Canvas,
  payload: CompactScratchpadPayload,
  selectable: boolean,
  hostEl: HTMLElement | null,
): void {
  canvas.discardActiveObject();
  canvas.clear();

  for (const tuple of payload.s) {
    const stroke = decodeStrokeFromCompact(tuple);
    if (stroke.points.length === 0) continue;
    const svgPath = buildSmoothSvgPathFromPoints(stroke.points);
    const pathObj = new Path(svgPath, {
      stroke: resolveInkColor(stroke.colorIdx, hostEl),
      strokeWidth: stroke.widthPx,
      strokeLineCap: 'round',
      strokeLineJoin: 'round',
      fill: '',
      selectable,
      evented: selectable,
      objectCaching: true,
    });
    tagObjectColorIdx(pathObj, stroke.colorIdx);
    canvas.add(pathObj);
  }

  for (const shape of payload.shapes) {
    const strokeColor = resolveInkColor(shape.c, hostEl);
    const strokeWidth = Math.max(1, dequantizeHalfPx(shape.sw));
    if (shape.t === 'line') {
      const line = new Line(
        [
          dequantizeHalfPx(shape.x1),
          dequantizeHalfPx(shape.y1),
          dequantizeHalfPx(shape.x2),
          dequantizeHalfPx(shape.y2),
        ],
        {
          stroke: strokeColor,
          strokeWidth,
          strokeLineCap: 'round',
          selectable,
          evented: selectable,
        },
      );
      tagObjectColorIdx(line, shape.c);
      canvas.add(line);
    } else if (shape.t === 'rect') {
      const rect = new Rect({
        left: dequantizeHalfPx(shape.x),
        top: dequantizeHalfPx(shape.y),
        width: Math.max(1, dequantizeHalfPx(shape.w)),
        height: Math.max(1, dequantizeHalfPx(shape.h)),
        angle: shape.a ?? 0,
        fill: 'transparent',
        stroke: strokeColor,
        strokeWidth,
        strokeUniform: true,
        selectable,
        evented: selectable,
      });
      tagObjectColorIdx(rect, shape.c);
      canvas.add(rect);
    } else if (shape.t === 'circle') {
      const r = Math.max(1, dequantizeHalfPx(shape.r));
      const circle = new Circle({
        left: dequantizeHalfPx(shape.cx) - r,
        top: dequantizeHalfPx(shape.cy) - r,
        radius: r,
        fill: 'transparent',
        stroke: strokeColor,
        strokeWidth,
        strokeUniform: true,
        selectable,
        evented: selectable,
      });
      tagObjectColorIdx(circle, shape.c);
      canvas.add(circle);
    }
  }

  for (const item of payload.texts) {
    const textObj = new IText(item.text, {
      left: item.x,
      top: item.y,
      fontSize: item.fontSize,
      angle: item.angle ?? 0,
      fill: resolveInkColor(item.colorIdx, hostEl),
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
      selectable,
      evented: selectable,
    });
    tagObjectColorIdx(textObj, item.colorIdx);
    canvas.add(textObj);
  }

  canvas.requestRenderAll();
}

function payloadsRoughlyEqual(
  a: CompactScratchpadPayload,
  b: CompactScratchpadPayload,
): boolean {
  return (
    a.s.length === b.s.length &&
    a.shapes.length === b.shapes.length &&
    a.texts.length === b.texts.length &&
    JSON.stringify(a) === JSON.stringify(b)
  );
}

/**
 * Fabric.js v6 touch/stylus-native resizable Exam Scratchpad Drawer.
 * Features left-edge drag resize (`320px..68vw`), fullscreen toggle, compact single-row
 * 12-button linear toolbar, IText + native Ctrl+V text paste, calculator quick-insert,
 * bounded 40-step Undo/Redo, DPR <= 2 anti-jank cap, and 1.5s debounced RDP+Delta+Gzip
 * per-question IndexedDB caching (never written to localStorage).
 */
export function ScratchpadDrawer({
  open,
  onClose,
  courseId,
  examId,
  questionId,
  questionLabel,
  widthPx: controlledWidthPx,
  onWidthChange,
  onTextEditingChange,
  pendingInsertText,
  clearRevision = 0,
  className,
}: ScratchpadDrawerProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [internalWidth, setInternalWidth] = useState<number>(() =>
    controlledWidthPx !== undefined
      ? clampDrawerWidth(controlledWidthPx)
      : readPersistedWidthPref(),
  );
  const activeWidth =
    controlledWidthPx !== undefined ? clampDrawerWidth(controlledWidthPx) : internalWidth;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 1023px)').matches;
  });
  const [resizing, setResizing] = useState(false);

  const [tool, setTool] = useState<ScratchpadTool>('pen');
  const [inkColorIdx, setInkColorIdx] = useState<number>(0);
  const [penWidth, setPenWidth] = useState<number>(2.5);
  const [inkPopoverOpen, setInkPopoverOpen] = useState(false);

  const questionKey = `${courseId}:${examId}:${questionId}`;
  const [pageState, setPageState] = useState<{ questionKey: string; pageIndex: number }>({
    questionKey,
    pageIndex: 0,
  });
  const pageIndex = pageState.questionKey === questionKey ? pageState.pageIndex : 0;
  const setPageIndexForCurrentQuestion = useCallback(
    (nextPage: number) => {
      setPageState({ questionKey, pageIndex: Math.max(0, Math.floor(nextPage)) });
    },
    [questionKey],
  );

  const [availablePages, setAvailablePages] = useState<number[]>([0]);
  const [strokeCount, setStrokeCount] = useState<number>(0);
  const [hasSelection, setHasSelection] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [pasteToast, setPasteToast] = useState<string | null>(null);

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricCanvasRef = useRef<Canvas | null>(null);
  const inkPopoverRef = useRef<HTMLDivElement | null>(null);

  // Refs keeping latest reactive values accessible inside Fabric event callbacks
  const toolRef = useRef<ScratchpadTool>(tool);
  const inkColorIdxRef = useRef<number>(inkColorIdx);
  const penWidthRef = useRef<number>(penWidth);
  const isRestoringRef = useRef(false);
  const isEditingTextRef = useRef(false);
  const onTextEditingChangeRef = useRef(onTextEditingChange);
  onTextEditingChangeRef.current = onTextEditingChange;

  // Bounded Undo/Redo stacks (<= 40 lightweight payload snapshots)
  const undoStackRef = useRef<CompactScratchpadPayload[]>([createEmptyScratchpadPayload()]);
  const redoStackRef = useRef<CompactScratchpadPayload[]>([]);

  // Internal clipboard for Cut/Copy/Paste of Fabric objects
  const internalClipboardRef = useRef<FabricObject[]>([]);
  const insertOffsetStepRef = useRef(0);

  // Serialized debounced persistence & race-free clearRevision/load-token tracking
  const saveTimerRef = useRef<number | null>(null);
  const inFlightFlushRef = useRef<Promise<void>>(Promise.resolve());
  const loadTokenRef = useRef<number>(0);
  const dirtyPayloadRef = useRef<{
    courseId: string;
    examId: string;
    questionId: string;
    pageIndex: number;
    clearRevision: number;
    payload: CompactScratchpadPayload;
  } | null>(null);
  // Updated ONLY when the live canvas transitions to a scope (never prematurely during render)
  const activeScopeRef = useRef({ courseId, examId, questionId, pageIndex });

  // Shape drawing / drag-eraser transient state
  const activeShapeRef = useRef<{
    kind: 'line' | 'rect' | 'circle';
    originX: number;
    originY: number;
    object: Line | Rect | Circle;
  } | null>(null);
  const erasingPointerDownRef = useRef(false);
  const erasedAnyDuringDragRef = useRef(false);

  // Left-edge drag resize state
  const resizeDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startWidth: number;
  } | null>(null);

  // Track last handled external calculator insert and clearRevision
  const lastInsertIdRef = useRef<number | null>(null);
  const latestClearRevisionRef = useRef<number>(clearRevision);
  const lastAppliedClearRevRef = useRef<number>(clearRevision);

  // Synchronously invalidate any queued debounced save BEFORE any effect cleanup runs
  // (prevents submit/restart `open: true -> false` + `clearRevision++` ghost resurrection).
  if (clearRevision !== latestClearRevisionRef.current) {
    latestClearRevisionRef.current = clearRevision;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyPayloadRef.current = null;
    loadTokenRef.current += 1;
  }

  toolRef.current = tool;
  inkColorIdxRef.current = inkColorIdx;
  penWidthRef.current = penWidth;

  const updateDrawerWidth = useCallback(
    (nextWidth: number) => {
      const clamped = clampDrawerWidth(nextWidth);
      if (controlledWidthPx === undefined) {
        setInternalWidth(clamped);
      }
      persistWidthPref(clamped);
      onWidthChange?.(clamped);
    },
    [controlledWidthPx, onWidthChange],
  );

  // Track compact tablet/mobile viewport (< 1024px)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const handle = (ev: MediaQueryListEvent) => setIsCompactViewport(ev.matches);
    setIsCompactViewport(mq.matches);
    mq.addEventListener('change', handle);
    return () => mq.removeEventListener('change', handle);
  }, []);

  // Purge expired >24h scratchpads once per session on mount
  useEffect(() => {
    if (hasPurgedExpiredThisSession) return;
    hasPurgedExpiredThisSession = true;
    void purgeExpiredExamScratchpads().catch(() => {
      // ignore GC errors
    });
  }, []);

  // Close ink popover on outside click
  useEffect(() => {
    if (!inkPopoverOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (inkPopoverRef.current && !inkPopoverRef.current.contains(ev.target as Node)) {
        setInkPopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [inkPopoverOpen]);

  const syncUndoRedoButtons = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 1);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const persistPayloadNow = useCallback(
    (scope: {
      courseId: string;
      examId: string;
      questionId: string;
      pageIndex: number;
      clearRevision: number;
      payload: CompactScratchpadPayload;
    }): Promise<void> => {
      if (!scope.courseId || !scope.examId || !scope.questionId) {
        return inFlightFlushRef.current;
      }
      const isSameActiveScope = () => {
        const cur = activeScopeRef.current;
        return (
          latestClearRevisionRef.current === scope.clearRevision &&
          cur.courseId === scope.courseId &&
          cur.examId === scope.examId &&
          cur.questionId === scope.questionId &&
          cur.pageIndex === scope.pageIndex
        );
      };

      const chained = inFlightFlushRef.current
        .catch(() => {})
        .then(async () => {
          // Abort if an exam submit/restart wipe happened before this write ran
          if (latestClearRevisionRef.current !== scope.clearRevision) return;
          try {
            if (isSameActiveScope()) {
              setSaveState('saving');
            }
            const bytes = await encodeScratchpadPayload(scope.payload);
            // Re-check after async gzip compression to prevent post-clear ghost writes
            if (latestClearRevisionRef.current !== scope.clearRevision) return;
            await saveExamScratchpadPage({
              courseId: scope.courseId,
              examId: scope.examId,
              questionId: scope.questionId,
              pageIndex: scope.pageIndex,
              payloadBytes: bytes,
              strokeCount: scope.payload.s.length,
            });
            if (isSameActiveScope() && !dirtyPayloadRef.current) {
              setSaveState('saved');
            }
          } catch {
            if (isSameActiveScope()) {
              setSaveState('idle');
            }
          }
        });
      inFlightFlushRef.current = chained;
      return chained;
    },
    [],
  );

  const flushPendingSave = useCallback((): Promise<void> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = dirtyPayloadRef.current;
    dirtyPayloadRef.current = null;
    if (!pending) {
      return inFlightFlushRef.current;
    }
    if (pending.clearRevision !== latestClearRevisionRef.current) {
      return inFlightFlushRef.current;
    }
    return persistPayloadNow(pending);
  }, [persistPayloadNow]);

  const scheduleDebouncedSave = useCallback(
    (payload: CompactScratchpadPayload) => {
      if (isRestoringRef.current) return;
      const { courseId: cId, examId: eId, questionId: qId, pageIndex: pIdx } =
        activeScopeRef.current;
      if (!cId || !eId || !qId) return;
      dirtyPayloadRef.current = {
        courseId: cId,
        examId: eId,
        questionId: qId,
        pageIndex: pIdx,
        clearRevision: latestClearRevisionRef.current,
        payload,
      };
      setSaveState('saving');
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        const next = dirtyPayloadRef.current;
        dirtyPayloadRef.current = null;
        if (next && next.clearRevision === latestClearRevisionRef.current) {
          void persistPayloadNow(next);
        }
      }, SAVE_DEBOUNCE_MS);
    },
    [persistPayloadNow],
  );

  const commitCanvasSnapshot = useCallback(
    (canvas: Canvas) => {
      if (isRestoringRef.current) return;
      const snapshot = extractCanvasPayload(canvas);
      setStrokeCount(snapshot.s.length);
      const stack = undoStackRef.current;
      const top = stack[stack.length - 1];
      if (!top || !payloadsRoughlyEqual(top, snapshot)) {
        stack.push(snapshot);
        if (stack.length > MAX_UNDO_STEPS) {
          stack.splice(0, stack.length - MAX_UNDO_STEPS);
        }
        redoStackRef.current = [];
        syncUndoRedoButtons();
      }
      scheduleDebouncedSave(snapshot);
    },
    [scheduleDebouncedSave, syncUndoRedoButtons],
  );

  const applyToolModeToCanvas = useCallback(
    (canvas: Canvas, activeTool: ScratchpadTool, currentStrokeCount: number) => {
      const allowDrawing = activeTool === 'pen' && currentStrokeCount < MAX_STROKES_PER_PAGE;
      canvas.isDrawingMode = allowDrawing;
      const isSelect = activeTool === 'select';
      canvas.selection = isSelect;

      if (activeTool === 'pen') {
        const brush =
          canvas.freeDrawingBrush instanceof PencilBrush
            ? canvas.freeDrawingBrush
            : new PencilBrush(canvas);
        brush.color = resolveInkColor(inkColorIdxRef.current, drawerRef.current);
        brush.width = penWidthRef.current;
        brush.decimate = 1.2;
        canvas.freeDrawingBrush = brush;
        canvas.defaultCursor = allowDrawing ? 'crosshair' : 'not-allowed';
      } else if (activeTool === 'eraser') {
        canvas.defaultCursor = 'cell';
      } else if (activeTool === 'select') {
        canvas.defaultCursor = 'default';
      } else if (activeTool === 'text') {
        canvas.defaultCursor = 'text';
      } else {
        canvas.defaultCursor = 'crosshair';
      }

      const objectsInteractive = isSelect || activeTool === 'text';
      for (const obj of canvas.getObjects()) {
        if (activeTool === 'text') {
          const isTextNode = obj instanceof IText;
          obj.selectable = isTextNode;
          obj.evented = isTextNode;
        } else {
          obj.selectable = objectsInteractive;
          obj.evented = objectsInteractive || activeTool === 'eraser';
        }
      }

      if (!isSelect && activeTool !== 'text') {
        canvas.discardActiveObject();
      }
      canvas.requestRenderAll();
    },
    [],
  );

  const showBriefToast = useCallback((msg: string) => {
    setPasteToast(msg);
    window.setTimeout(() => {
      setPasteToast((prev) => (prev === msg ? null : prev));
    }, 1600);
  }, []);

  const insertMovableTextOnCanvas = useCallback(
    (rawText: string, options?: { x?: number; y?: number; enterEdit?: boolean }) => {
      const canvas = fabricCanvasRef.current;
      if (!canvas) return;
      const cleaned = rawText.replace(/\r\n/g, '\n').trim();
      if (!cleaned && !options?.enterEdit) return;

      const step = insertOffsetStepRef.current % 6;
      insertOffsetStepRef.current += 1;
      const canvasW = canvas.getWidth() || 400;
      const canvasH = canvas.getHeight() || 400;
      const left = options?.x ?? Math.max(20, Math.min(canvasW - 140, 36 + step * 18));
      const top = options?.y ?? Math.max(20, Math.min(canvasH - 60, 48 + step * 24));

      const node = new IText(cleaned, {
        left,
        top,
        fontSize: 16,
        fill: resolveInkColor(inkColorIdxRef.current, drawerRef.current),
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
        selectable: true,
        evented: true,
      });
      tagObjectColorIdx(node, inkColorIdxRef.current);
      canvas.add(node);
      canvas.setActiveObject(node);
      if (options?.enterEdit) {
        node.enterEditing();
        node.selectAll();
      } else {
        commitCanvasSnapshot(canvas);
      }
      canvas.requestRenderAll();
    },
    [commitCanvasSnapshot],
  );

  // Initialize Fabric.js v6 Canvas when drawer opens; dispose cleanly when closed/unmounted
  useEffect(() => {
    if (!open) {
      flushPendingSave();
      if (isEditingTextRef.current) {
        isEditingTextRef.current = false;
        onTextEditingChangeRef.current?.(false);
      }
      return;
    }

    const canvasEl = canvasElRef.current;
    const hostEl = canvasHostRef.current;
    if (!canvasEl || !hostEl) return;

    // Cap DPR <= 2 so low-spec Retina/HiDPI displays remain locked at 60fps
    if (typeof window !== 'undefined') {
      fabricConfig.configure({
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      });
    }

    const initW = Math.max(240, hostEl.clientWidth || activeWidth);
    const initH = Math.max(260, hostEl.clientHeight || 480);

    const canvas = new Canvas(canvasEl, {
      width: initW,
      height: initH,
      isDrawingMode: true,
      selection: false,
      preserveObjectStacking: true,
      enableRetinaScaling: true,
      backgroundColor: 'transparent',
    });
    fabricCanvasRef.current = canvas;

    // Ensure touch-action: none on both lower & upper canvas elements for stylus/touch devices
    canvas.lowerCanvasEl.style.touchAction = 'none';
    if (canvas.upperCanvasEl) {
      canvas.upperCanvasEl.style.touchAction = 'none';
    }

    const brush = new PencilBrush(canvas);
    brush.color = resolveInkColor(inkColorIdxRef.current, drawerRef.current);
    brush.width = penWidthRef.current;
    brush.decimate = 1.2;
    canvas.freeDrawingBrush = brush;

    const handlePathCreated = (opt: { path: FabricObject }) => {
      if (isRestoringRef.current) return;
      const created = opt.path;
      tagObjectColorIdx(created, inkColorIdxRef.current);
      const currentPaths = canvas.getObjects().filter((o) => o instanceof Path).length;
      if (currentPaths > MAX_STROKES_PER_PAGE) {
        canvas.remove(created);
        canvas.isDrawingMode = false;
        canvas.requestRenderAll();
        return;
      }
      created.selectable = toolRef.current === 'select';
      created.evented = toolRef.current === 'select' || toolRef.current === 'eraser';
      commitCanvasSnapshot(canvas);
    };

    const handleObjectModified = () => {
      if (isRestoringRef.current) return;
      commitCanvasSnapshot(canvas);
    };

    const handleTextEditingEntered = () => {
      isEditingTextRef.current = true;
      onTextEditingChangeRef.current?.(true);
    };

    const handleTextEditingExited = (opt: { target?: FabricObject }) => {
      isEditingTextRef.current = false;
      onTextEditingChangeRef.current?.(false);
      if (isRestoringRef.current) return;
      if (opt.target instanceof IText && !opt.target.text?.trim()) {
        canvas.remove(opt.target);
        canvas.requestRenderAll();
      }
      commitCanvasSnapshot(canvas);
    };

    const handleTextChanged = () => {
      if (isRestoringRef.current) return;
      // Debounce-only while actively typing inside IText; full Undo snapshot pushed on exit
      const snapshot = extractCanvasPayload(canvas);
      scheduleDebouncedSave(snapshot);
    };

    const syncSelectionState = () => {
      setHasSelection(Boolean(canvas.getActiveObject()));
    };

    const eraseTargetAtPointer = (opt: TPointerEventInfo) => {
      const target = opt.target ?? canvas.findTarget(opt.e);
      if (target) {
        canvas.remove(target);
        erasedAnyDuringDragRef.current = true;
        canvas.requestRenderAll();
      }
    };

    const handleMouseDown = (opt: TPointerEventInfo) => {
      // Focus drawer wrapper on non-text pointer down so Ctrl+V works natively,
      // while remaining non-input so calculator keyboard routing still works when drawing.
      if (toolRef.current !== 'text' && !isEditingTextRef.current) {
        drawerRef.current?.focus({ preventScroll: true });
      }
      setInkPopoverOpen(false);

      const currentTool = toolRef.current;
      if (currentTool === 'eraser') {
        erasingPointerDownRef.current = true;
        erasedAnyDuringDragRef.current = false;
        eraseTargetAtPointer(opt);
        return;
      }

      if (currentTool === 'text') {
        if (opt.target instanceof IText) {
          canvas.setActiveObject(opt.target);
          opt.target.enterEditing();
          return;
        }
        const pt = opt.scenePoint;
        insertMovableTextOnCanvas('', { x: pt.x, y: pt.y, enterEdit: true });
        return;
      }

      if (currentTool === 'line' || currentTool === 'rect' || currentTool === 'circle') {
        const pt = opt.scenePoint;
        const color = resolveInkColor(inkColorIdxRef.current, drawerRef.current);
        const sw = penWidthRef.current;
        let shapeObj: Line | Rect | Circle;
        if (currentTool === 'line') {
          shapeObj = new Line([pt.x, pt.y, pt.x, pt.y], {
            stroke: color,
            strokeWidth: sw,
            strokeLineCap: 'round',
            selectable: false,
            evented: false,
          });
        } else if (currentTool === 'rect') {
          shapeObj = new Rect({
            left: pt.x,
            top: pt.y,
            width: 1,
            height: 1,
            fill: 'transparent',
            stroke: color,
            strokeWidth: sw,
            strokeUniform: true,
            selectable: false,
            evented: false,
          });
        } else {
          shapeObj = new Circle({
            left: pt.x,
            top: pt.y,
            radius: 1,
            fill: 'transparent',
            stroke: color,
            strokeWidth: sw,
            strokeUniform: true,
            selectable: false,
            evented: false,
          });
        }
        tagObjectColorIdx(shapeObj, inkColorIdxRef.current);
        canvas.add(shapeObj);
        activeShapeRef.current = {
          kind: currentTool,
          originX: pt.x,
          originY: pt.y,
          object: shapeObj,
        };
      }
    };

    const handleMouseMove = (opt: TPointerEventInfo) => {
      if (toolRef.current === 'eraser' && erasingPointerDownRef.current) {
        eraseTargetAtPointer(opt);
        return;
      }
      const drawing = activeShapeRef.current;
      if (!drawing) return;
      const pt = opt.scenePoint;
      if (drawing.kind === 'line' && drawing.object instanceof Line) {
        drawing.object.set({ x2: pt.x, y2: pt.y });
      } else if (drawing.kind === 'rect' && drawing.object instanceof Rect) {
        const left = Math.min(drawing.originX, pt.x);
        const top = Math.min(drawing.originY, pt.y);
        drawing.object.set({
          left,
          top,
          width: Math.max(1, Math.abs(pt.x - drawing.originX)),
          height: Math.max(1, Math.abs(pt.y - drawing.originY)),
        });
      } else if (drawing.kind === 'circle' && drawing.object instanceof Circle) {
        const r = Math.max(1, Math.hypot(pt.x - drawing.originX, pt.y - drawing.originY) / 2);
        const cx = (drawing.originX + pt.x) / 2;
        const cy = (drawing.originY + pt.y) / 2;
        drawing.object.set({
          left: cx - r,
          top: cy - r,
          radius: r,
        });
      }
      canvas.requestRenderAll();
    };

    const handleMouseUp = () => {
      if (toolRef.current === 'eraser' && erasingPointerDownRef.current) {
        erasingPointerDownRef.current = false;
        if (erasedAnyDuringDragRef.current) {
          erasedAnyDuringDragRef.current = false;
          commitCanvasSnapshot(canvas);
        }
        return;
      }
      const drawing = activeShapeRef.current;
      if (!drawing) return;
      activeShapeRef.current = null;
      const obj = drawing.object;
      let tooSmall = false;
      if (obj instanceof Line) {
        const lp = obj.calcLinePoints();
        tooSmall = Math.hypot(lp.x2 - lp.x1, lp.y2 - lp.y1) < 3;
      } else if (obj instanceof Rect) {
        tooSmall = (obj.width ?? 0) < 3 && (obj.height ?? 0) < 3;
      } else if (obj instanceof Circle) {
        tooSmall = (obj.radius ?? 0) < 2;
      }
      if (tooSmall) {
        canvas.remove(obj);
        canvas.requestRenderAll();
        return;
      }
      obj.setCoords();
      commitCanvasSnapshot(canvas);
    };

    canvas.on('path:created', handlePathCreated);
    canvas.on('object:modified', handleObjectModified);
    canvas.on('text:editing:entered', handleTextEditingEntered);
    canvas.on('text:editing:exited', handleTextEditingExited);
    canvas.on('text:changed', handleTextChanged);
    canvas.on('selection:created', syncSelectionState);
    canvas.on('selection:updated', syncSelectionState);
    canvas.on('selection:cleared', syncSelectionState);
    canvas.on('mouse:down', handleMouseDown);
    canvas.on('mouse:move', handleMouseMove);
    canvas.on('mouse:up', handleMouseUp);

    // Responsive ResizeObserver syncs canvas dimensions smoothly during left-edge drag resize
    let rafId: number | null = null;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            const nextW = Math.max(200, Math.floor(entry.contentRect.width));
            const nextH = Math.max(200, Math.floor(entry.contentRect.height));
            if (rafId !== null) window.cancelAnimationFrame(rafId);
            rafId = window.requestAnimationFrame(() => {
              rafId = null;
              if (fabricCanvasRef.current !== canvas) return;
              if (canvas.getWidth() !== nextW || canvas.getHeight() !== nextH) {
                canvas.setDimensions({ width: nextW, height: nextH });
                canvas.requestRenderAll();
              }
            });
          })
        : null;
    ro?.observe(hostEl);

    // Keep ink colors crisp when user toggles light/dark theme live
    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            if (fabricCanvasRef.current !== canvas) return;
            for (const obj of canvas.getObjects()) {
              const idx = getObjectColorIdx(obj);
              const color = resolveInkColor(idx, drawerRef.current);
              if (obj instanceof IText) {
                obj.set('fill', color);
              } else {
                obj.set('stroke', color);
              }
            }
            if (canvas.freeDrawingBrush instanceof PencilBrush) {
              canvas.freeDrawingBrush.color = resolveInkColor(
                inkColorIdxRef.current,
                drawerRef.current,
              );
            }
            canvas.requestRenderAll();
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    applyToolModeToCanvas(canvas, toolRef.current, 0);

    return () => {
      flushPendingSave();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      themeObserver?.disconnect();
      if (isEditingTextRef.current) {
        isEditingTextRef.current = false;
        onTextEditingChangeRef.current?.(false);
      }
      fabricCanvasRef.current = null;
      void canvas.dispose();
    };
  }, [
    open,
    applyToolModeToCanvas,
    commitCanvasSnapshot,
    flushPendingSave,
    insertMovableTextOnCanvas,
    scheduleDebouncedSave,
  ]);

  // Sync Fabric brush & interactivity whenever tool, ink color, width, or stroke count changes
  useEffect(() => {
    const canvas = fabricCanvasRef.current;
    if (!open || !canvas || isRestoringRef.current) return;
    applyToolModeToCanvas(canvas, tool, strokeCount);
  }, [open, tool, inkColorIdx, penWidth, strokeCount, applyToolModeToCanvas]);

  // Synchronize live canvas across question/page transitions and exam submit/restart wipes
  // without cross-question stroke pollution, stale async overwrites, or ghost resurrection.
  useEffect(() => {
    const isClearWipe = clearRevision !== lastAppliedClearRevRef.current;
    if (isClearWipe) {
      lastAppliedClearRevRef.current = clearRevision;
      setPageState({ questionKey, pageIndex: 0 });
      setAvailablePages([0]);
      undoStackRef.current = [createEmptyScratchpadPayload()];
      redoStackRef.current = [];
      syncUndoRedoButtons();
      setStrokeCount(0);
      setHasSelection(false);
      setSaveState('idle');
    }

    if (!open) return;
    const canvas = fabricCanvasRef.current;
    if (!canvas || !courseId || !examId || !questionId) return;

    const loadToken = ++loadTokenRef.current;
    const clearRevAtStart = clearRevision;

    // 1. Flush any dirty payload belonging to the PREVIOUS scope before mutating activeScopeRef
    const pendingFlushPromise = isClearWipe ? Promise.resolve() : flushPendingSave();

    // 2. Immediately lock restoration, exit active IText edit, and clear stale canvas objects
    //    so previous question's strokes can NEVER leak into or be drawn alongside the new scope.
    isRestoringRef.current = true;
    activeShapeRef.current = null;
    erasingPointerDownRef.current = false;
    erasedAnyDuringDragRef.current = false;
    canvas.isDrawingMode = false;

    const activeObj = canvas.getActiveObject();
    if (activeObj instanceof IText && activeObj.isEditing) {
      activeObj.exitEditing();
    }
    if (isEditingTextRef.current) {
      isEditingTextRef.current = false;
      onTextEditingChangeRef.current?.(false);
    }

    canvas.discardActiveObject();
    canvas.clear();
    canvas.requestRenderAll();

    // 3. Switch active scope atomically now that old canvas is cleared and old dirty save flushed
    const targetPageIndex = isClearWipe ? 0 : pageIndex;
    activeScopeRef.current = {
      courseId,
      examId,
      questionId,
      pageIndex: targetPageIndex,
    };

    // 4. Right after a clearRevision wipe (submit/restart), stay clean & skip stale IDB reload
    if (isClearWipe) {
      isRestoringRef.current = false;
      applyToolModeToCanvas(canvas, toolRef.current, 0);
      return;
    }

    let cancelled = false;
    undoStackRef.current = [createEmptyScratchpadPayload()];
    redoStackRef.current = [];
    syncUndoRedoButtons();
    setStrokeCount(0);
    setHasSelection(false);
    setSaveState('idle');

    void (async () => {
      try {
        // Strictly wait for any in-flight write (e.g. rapid Q1 -> Q2 -> Q1) before reading IDB
        await pendingFlushPromise;
        if (
          cancelled ||
          loadTokenRef.current !== loadToken ||
          latestClearRevisionRef.current !== clearRevAtStart ||
          fabricCanvasRef.current !== canvas
        ) {
          return;
        }

        const [pages, record] = await Promise.all([
          listExamScratchpadPages(courseId, examId, questionId),
          loadExamScratchpadPage(courseId, examId, questionId, targetPageIndex),
        ]);
        if (
          cancelled ||
          loadTokenRef.current !== loadToken ||
          latestClearRevisionRef.current !== clearRevAtStart ||
          fabricCanvasRef.current !== canvas
        ) {
          return;
        }

        const pageSet = new Set<number>([0, targetPageIndex]);
        for (const p of pages) {
          pageSet.add(p.pageIndex);
        }
        setAvailablePages(Array.from(pageSet).sort((a, b) => a - b));

        const payload = record
          ? await decodeScratchpadPayload(record.payloadBytes)
          : createEmptyScratchpadPayload();
        if (
          cancelled ||
          loadTokenRef.current !== loadToken ||
          latestClearRevisionRef.current !== clearRevAtStart ||
          fabricCanvasRef.current !== canvas
        ) {
          return;
        }

        hydrateCanvasFromPayload(
          canvas,
          payload,
          toolRef.current === 'select',
          drawerRef.current,
        );
        isRestoringRef.current = false;

        undoStackRef.current = [payload];
        redoStackRef.current = [];
        syncUndoRedoButtons();
        setStrokeCount(payload.s.length);
        setHasSelection(false);
        setSaveState(record ? 'saved' : 'idle');
        applyToolModeToCanvas(canvas, toolRef.current, payload.s.length);
      } catch {
        if (
          cancelled ||
          loadTokenRef.current !== loadToken ||
          latestClearRevisionRef.current !== clearRevAtStart ||
          fabricCanvasRef.current !== canvas
        ) {
          return;
        }
        canvas.clear();
        canvas.requestRenderAll();
        isRestoringRef.current = false;
        undoStackRef.current = [createEmptyScratchpadPayload()];
        redoStackRef.current = [];
        syncUndoRedoButtons();
        setStrokeCount(0);
        applyToolModeToCanvas(canvas, toolRef.current, 0);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    open,
    courseId,
    examId,
    questionId,
    questionKey,
    pageIndex,
    clearRevision,
    applyToolModeToCanvas,
    flushPendingSave,
    syncUndoRedoButtons,
  ]);

  // Handle calculator quick-insert ("贴入草稿") trigger
  useEffect(() => {
    if (!open || !pendingInsertText) return;
    if (lastInsertIdRef.current === pendingInsertText.id) return;
    lastInsertIdRef.current = pendingInsertText.id;
    insertMovableTextOnCanvas(pendingInsertText.text);
    showBriefToast(isEn ? 'Inserted from calculator' : '已贴入计算结果');
  }, [open, pendingInsertText, insertMovableTextOnCanvas, showBriefToast, isEn]);

  // Undo / Redo actions
  const handleUndo = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas || undoStackRef.current.length <= 1) return;
    const current = undoStackRef.current.pop()!;
    redoStackRef.current.push(current);
    const previous = undoStackRef.current[undoStackRef.current.length - 1];
    isRestoringRef.current = true;
    hydrateCanvasFromPayload(canvas, previous, toolRef.current === 'select', drawerRef.current);
    isRestoringRef.current = false;
    setStrokeCount(previous.s.length);
    setHasSelection(false);
    syncUndoRedoButtons();
    applyToolModeToCanvas(canvas, toolRef.current, previous.s.length);
    scheduleDebouncedSave(previous);
  }, [applyToolModeToCanvas, scheduleDebouncedSave, syncUndoRedoButtons]);

  const handleRedo = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas || redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(next);
    isRestoringRef.current = true;
    hydrateCanvasFromPayload(canvas, next, toolRef.current === 'select', drawerRef.current);
    isRestoringRef.current = false;
    setStrokeCount(next.s.length);
    setHasSelection(false);
    syncUndoRedoButtons();
    applyToolModeToCanvas(canvas, toolRef.current, next.s.length);
    scheduleDebouncedSave(next);
  }, [applyToolModeToCanvas, scheduleDebouncedSave, syncUndoRedoButtons]);

  const getSelectedObjects = useCallback((canvas: Canvas): FabricObject[] => {
    const active = canvas.getActiveObject();
    if (!active) return [];
    if (active instanceof ActiveSelection) {
      return active.getObjects();
    }
    return [active];
  }, []);

  const handleCopySelection = useCallback(async () => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;
    const selected = getSelectedObjects(canvas);
    if (selected.length === 0) return;
    try {
      const cloned = await Promise.all(
        selected.map(async (obj) => {
          const clone = await obj.clone();
          tagObjectColorIdx(clone, getObjectColorIdx(obj));
          return clone;
        }),
      );
      internalClipboardRef.current = cloned;
      if (selected.length === 1 && selected[0] instanceof IText) {
        const txt = selected[0].text ?? '';
        if (txt && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(txt).catch(() => {});
        }
      }
      showBriefToast(isEn ? 'Copied' : '已复制');
    } catch {
      // ignore clone errors
    }
  }, [getSelectedObjects, showBriefToast, isEn]);

  const handleCutSelection = useCallback(async () => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;
    const selected = getSelectedObjects(canvas);
    if (selected.length === 0) return;
    await handleCopySelection();
    canvas.discardActiveObject();
    for (const obj of selected) {
      canvas.remove(obj);
    }
    setHasSelection(false);
    canvas.requestRenderAll();
    commitCanvasSnapshot(canvas);
  }, [getSelectedObjects, handleCopySelection, commitCanvasSnapshot]);

  const pasteInternalObjects = useCallback(async (): Promise<boolean> => {
    const canvas = fabricCanvasRef.current;
    if (!canvas || internalClipboardRef.current.length === 0) return false;
    try {
      canvas.discardActiveObject();
      const pasted: FabricObject[] = [];
      for (const proto of internalClipboardRef.current) {
        const clone = await proto.clone();
        tagObjectColorIdx(clone, getObjectColorIdx(proto));
        clone.set({
          left: (clone.left ?? 0) + 18,
          top: (clone.top ?? 0) + 18,
          selectable: toolRef.current === 'select',
          evented: toolRef.current === 'select' || toolRef.current === 'eraser',
        });
        canvas.add(clone);
        pasted.push(clone);
      }
      if (pasted.length === 1 && toolRef.current === 'select') {
        canvas.setActiveObject(pasted[0]);
      } else if (pasted.length > 1 && toolRef.current === 'select') {
        canvas.setActiveObject(new ActiveSelection(pasted, { canvas }));
      }
      canvas.requestRenderAll();
      commitCanvasSnapshot(canvas);
      return true;
    } catch {
      return false;
    }
  }, [commitCanvasSnapshot]);

  const handleClearPage = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;
    if (canvas.getObjects().length === 0) return;
    canvas.discardActiveObject();
    canvas.clear();
    canvas.requestRenderAll();
    setHasSelection(false);
    commitCanvasSnapshot(canvas);
  }, [commitCanvasSnapshot]);

  const handleAddPage = useCallback(() => {
    void flushPendingSave();
    const nextPage = availablePages.length > 0 ? Math.max(...availablePages) + 1 : 1;
    setAvailablePages((prev) => (prev.includes(nextPage) ? prev : [...prev, nextPage]));
    setPageIndexForCurrentQuestion(nextPage);
  }, [availablePages, flushPendingSave, setPageIndexForCurrentQuestion]);

  const handleSwitchPage = useCallback(
    (targetPage: number) => {
      if (targetPage === pageIndex) return;
      void flushPendingSave();
      setPageIndexForCurrentQuestion(targetPage);
    },
    [pageIndex, flushPendingSave, setPageIndexForCurrentQuestion],
  );

  // Native Ctrl+V text paste from exam stem (and internal object paste) + Undo/Redo/Delete shortcuts
  const handleDrawerPaste = useCallback(
    (ev: React.ClipboardEvent<HTMLDivElement>) => {
      // Yield 100% when user is actively typing inside an IText node
      if (isEditingTextRef.current) return;
      const plainText = ev.clipboardData?.getData('text/plain') ?? '';
      if (plainText.trim().length > 0) {
        ev.preventDefault();
        insertMovableTextOnCanvas(plainText);
        showBriefToast(isEn ? 'Pasted as text block' : '已粘贴为可移动文本');
        return;
      }
      if (internalClipboardRef.current.length > 0) {
        ev.preventDefault();
        void pasteInternalObjects();
      }
    },
    [insertMovableTextOnCanvas, pasteInternalObjects, showBriefToast, isEn],
  );

  const handleDrawerKeyDown = useCallback(
    (ev: React.KeyboardEvent<HTMLDivElement>) => {
      if (isEditingTextRef.current) return;
      const mod = ev.ctrlKey || ev.metaKey;
      const lower = ev.key.toLowerCase();

      if (mod && lower === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        ev.stopPropagation();
        handleUndo();
        return;
      }
      if ((mod && lower === 'y') || (mod && ev.shiftKey && lower === 'z')) {
        ev.preventDefault();
        ev.stopPropagation();
        handleRedo();
        return;
      }
      if (mod && lower === 'c' && hasSelection) {
        ev.preventDefault();
        ev.stopPropagation();
        void handleCopySelection();
        return;
      }
      if (mod && lower === 'x' && hasSelection) {
        ev.preventDefault();
        ev.stopPropagation();
        void handleCutSelection();
        return;
      }
      if (ev.key === 'Delete' && hasSelection) {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        const selected = getSelectedObjects(canvas);
        if (selected.length === 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        canvas.discardActiveObject();
        for (const obj of selected) {
          canvas.remove(obj);
        }
        setHasSelection(false);
        canvas.requestRenderAll();
        commitCanvasSnapshot(canvas);
      }
    },
    [
      hasSelection,
      handleUndo,
      handleRedo,
      handleCopySelection,
      handleCutSelection,
      getSelectedObjects,
      commitCanvasSnapshot,
    ],
  );

  // Left-edge drag separator handlers
  const handleResizePointerDown = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      if (isFullscreen || isCompactViewport || ev.button !== 0) return;
      ev.preventDefault();
      ev.currentTarget.setPointerCapture(ev.pointerId);
      resizeDragRef.current = {
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startWidth: activeWidth,
      };
      setResizing(true);
    },
    [isFullscreen, isCompactViewport, activeWidth],
  );

  const handleResizePointerMove = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      const drag = resizeDragRef.current;
      if (!drag || drag.pointerId !== ev.pointerId) return;
      const deltaX = drag.startClientX - ev.clientX;
      updateDrawerWidth(drag.startWidth + deltaX);
    },
    [updateDrawerWidth],
  );

  const handleResizePointerUp = useCallback((ev: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== ev.pointerId) return;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
    resizeDragRef.current = null;
    setResizing(false);
  }, []);

  const preventFocusMouseDown = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  }, []);

  const activeInkPreset = useMemo(
    () => INK_PRESETS[inkColorIdx] ?? INK_PRESETS[0],
    [inkColorIdx],
  );

  const isStrokeCapReached = strokeCount >= MAX_STROKES_PER_PAGE;

  if (!open) return null;

  const desktopWidthStyle: React.CSSProperties | undefined =
    isFullscreen || isCompactViewport ? undefined : { width: `${activeWidth}px` };

  const toolbarBtnClass = (active: boolean) =>
    cn(
      'inline-flex h-9 w-9 lg:h-7 lg:w-7 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed',
      active
        ? 'border-primary/40 bg-primary-soft text-primary'
        : 'border-transparent bg-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
    );

  return (
    <aside
      ref={drawerRef}
      tabIndex={0}
      role="region"
      aria-label={isEn ? 'Exam Scratchpad' : '草稿纸'}
      data-testid="exam-scratchpad-drawer"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-tool={tool}
      onPaste={handleDrawerPaste}
      onKeyDown={handleDrawerKeyDown}
      style={desktopWidthStyle}
      className={cn(
        'flex flex-col border-l border-border bg-surface text-foreground outline-none shadow-xl',
        isFullscreen
          ? 'fixed inset-0 z-30 w-full border-l-0'
          : isCompactViewport
            ? 'fixed inset-x-0 top-14 bottom-0 z-30 w-full border-l-0 border-t'
            : 'fixed top-14 right-0 bottom-0 z-30',
        resizing && 'select-none',
        className,
      )}
    >
      {/* Left-Edge Draggable Resize Handle (Desktop non-fullscreen) */}
      {!isFullscreen && !isCompactViewport && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={isEn ? 'Resize scratchpad drawer' : '拖拽调整草稿纸宽度'}
          data-testid="scratchpad-resize-handle"
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={handleResizePointerUp}
          onPointerCancel={handleResizePointerUp}
          className={cn(
            'group absolute inset-y-0 -left-1.5 z-20 flex w-3 cursor-col-resize items-center justify-center touch-none',
          )}
        >
          <span
            className={cn(
              'h-12 w-1 rounded-full transition-colors',
              resizing ? 'bg-primary' : 'bg-border-strong/60 group-hover:bg-primary/70',
            )}
          />
        </div>
      )}

      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <NotebookPen className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
          <span className="truncate text-xs font-semibold tracking-tight text-foreground">
            {isEn ? 'Scratchpad' : '草稿本'}
          </span>
          {questionLabel && (
            <span className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
              {questionLabel}
            </span>
          )}
          <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
            {pasteToast ??
              (saveState === 'saving'
                ? isEn
                  ? 'Saving...'
                  : '保存中...'
                : saveState === 'saved'
                  ? isEn
                    ? 'Saved'
                    : '已暂存'
                  : isEn
                    ? 'Ctrl+V pastes text'
                    : 'Ctrl+V 贴入文字')}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            tabIndex={-1}
            data-testid="scratchpad-fullscreen-toggle"
            aria-label={
              isFullscreen
                ? isEn
                  ? 'Exit scratchpad fullscreen'
                  : '退出草稿全屏'
                : isEn
                  ? 'Expand scratchpad fullscreen'
                  : '全屏草稿本'
            }
            title={
              isFullscreen
                ? isEn
                  ? 'Restore drawer'
                  : '还原抽屉'
                : isEn
                  ? 'Fullscreen'
                  : '全屏草稿'
            }
            onMouseDown={preventFocusMouseDown}
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="scratchpad-close-btn"
            aria-label={isEn ? 'Close scratchpad' : '关闭草稿本'}
            title={isEn ? 'Close' : '关闭'}
            onMouseDown={preventFocusMouseDown}
            onClick={() => {
              flushPendingSave();
              onClose();
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Single-Row Compact 12-Button Linear Toolbar (Zero wrapping >= 380px) */}
      <div
        ref={inkPopoverRef}
        className="relative border-b border-border bg-surface-subtle/40"
      >
        <div
          data-testid="scratchpad-toolbar"
          className="flex flex-nowrap items-center gap-0.5 overflow-x-auto px-2 py-1.5"
        >
          {/* 1. Pen (+ 5-color & 3-width popover) */}
          <button
            type="button"
            tabIndex={-1}
            data-testid="scratchpad-tool-pen"
            aria-pressed={tool === 'pen'}
            aria-expanded={inkPopoverOpen}
            title={
              isEn
                ? 'Pen (click again for ink color & stroke width)'
                : '画笔（再次点击切换 5 色与粗细）'
            }
            onMouseDown={preventFocusMouseDown}
            onClick={() => {
              if (tool === 'pen') {
                setInkPopoverOpen((v) => !v);
              } else {
                setTool('pen');
              }
            }}
            className={cn(toolbarBtnClass(tool === 'pen'), 'relative')}
          >
            <PenTool className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span
              aria-hidden="true"
              className="absolute right-0.5 bottom-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-surface"
              style={{
                backgroundColor: `var(${activeInkPreset.cssVar}, ${activeInkPreset.fallbackLight})`,
              }}
            />
          </button>

        {/* 2. Eraser */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-eraser"
          aria-pressed={tool === 'eraser'}
          title={isEn ? 'Eraser (click or drag over strokes)' : '橡皮擦（点击或划过对象擦除）'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('eraser')}
          className={toolbarBtnClass(tool === 'eraser')}
        >
          <Eraser className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 3. Select / Move / Resize / Rotate */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-select"
          aria-pressed={tool === 'select'}
          title={isEn ? 'Select / Move / Resize' : '选择 / 移动 / 缩放'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('select')}
          className={toolbarBtnClass(tool === 'select')}
        >
          <MousePointer2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 4. Line */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-line"
          aria-pressed={tool === 'line'}
          title={isEn ? 'Line' : '直线'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('line')}
          className={toolbarBtnClass(tool === 'line')}
        >
          <Minus className="h-3.5 w-3.5 -rotate-45" strokeWidth={1.75} />
        </button>

        {/* 5. Rect */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-rect"
          aria-pressed={tool === 'rect'}
          title={isEn ? 'Rectangle' : '矩形'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('rect')}
          className={toolbarBtnClass(tool === 'rect')}
        >
          <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 6. Circle */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-circle"
          aria-pressed={tool === 'circle'}
          title={isEn ? 'Circle' : '圆形'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('circle')}
          className={toolbarBtnClass(tool === 'circle')}
        >
          <CircleIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 7. Textbox (IText) */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-tool-text"
          aria-pressed={tool === 'text'}
          title={isEn ? 'Text box (click canvas to type)' : '文本框（点击画布输入文字）'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => setTool('text')}
          className={toolbarBtnClass(tool === 'text')}
        >
          <Type className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border-strong/75" />

        {/* 8. Cut */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-action-cut"
          disabled={!hasSelection}
          title={isEn ? 'Cut selected (Ctrl+X)' : '剪切选中对象 (Ctrl+X)'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => void handleCutSelection()}
          className={toolbarBtnClass(false)}
        >
          <Scissors className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 9. Copy */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-action-copy"
          disabled={!hasSelection}
          title={isEn ? 'Copy selected (Ctrl+C)' : '复制选中对象 (Ctrl+C)'}
          onMouseDown={preventFocusMouseDown}
          onClick={() => void handleCopySelection()}
          className={toolbarBtnClass(false)}
        >
          <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 10. Undo */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-action-undo"
          disabled={!canUndo}
          title={isEn ? 'Undo (Ctrl+Z)' : '撤销 (Ctrl+Z)'}
          onMouseDown={preventFocusMouseDown}
          onClick={handleUndo}
          className={toolbarBtnClass(false)}
        >
          <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 11. Redo */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-action-redo"
          disabled={!canRedo}
          title={isEn ? 'Redo (Ctrl+Y)' : '重做 (Ctrl+Y)'}
          onMouseDown={preventFocusMouseDown}
          onClick={handleRedo}
          className={toolbarBtnClass(false)}
        >
          <Redo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {/* 12. Clear Page */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="scratchpad-action-clear"
          title={isEn ? 'Clear current page' : '清空当前页'}
          onMouseDown={preventFocusMouseDown}
          onClick={handleClearPage}
          className={cn(toolbarBtnClass(false), 'hover:text-sem-core')}
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        </div>

        {/* Unclipped 5-color & 3-width popover mounted outside overflow-x-auto */}
        {inkPopoverOpen && (
          <div
            data-testid="scratchpad-ink-popover"
            className="absolute top-full left-2 z-30 mt-1 flex w-44 flex-col gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-1">
              {INK_PRESETS.map((preset) => {
                const selected = inkColorIdx === preset.idx;
                return (
                  <button
                    key={preset.idx}
                    type="button"
                    tabIndex={-1}
                    data-testid={`scratchpad-ink-${preset.idx}`}
                    aria-label={isEn ? preset.labelEn : preset.labelZh}
                    title={isEn ? preset.labelEn : preset.labelZh}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => setInkColorIdx(preset.idx)}
                    className={cn(
                      'inline-flex h-6 w-6 items-center justify-center rounded-full border transition-transform cursor-pointer',
                      selected
                        ? 'scale-110 border-primary ring-2 ring-primary/30'
                        : 'border-border hover:scale-105',
                    )}
                    style={{
                      backgroundColor: `var(${preset.cssVar}, ${preset.fallbackLight})`,
                    }}
                  >
                    {selected && (
                      <Check
                        className="h-3 w-3 text-white mix-blend-difference"
                        strokeWidth={2.25}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-1 border-t border-border pt-2">
              {PEN_WIDTH_OPTIONS.map((opt) => {
                const selected = penWidth === opt.width;
                return (
                  <button
                    key={opt.width}
                    type="button"
                    tabIndex={-1}
                    data-testid={`scratchpad-width-${opt.width}`}
                    onMouseDown={preventFocusMouseDown}
                    onClick={() => {
                      setPenWidth(opt.width);
                      setInkPopoverOpen(false);
                    }}
                    className={cn(
                      'inline-flex flex-1 items-center justify-center gap-1 rounded-md border py-1 text-[11px] font-medium transition-colors cursor-pointer',
                      selected
                        ? 'border-primary/40 bg-primary-soft text-primary'
                        : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="rounded-full bg-current"
                      style={{
                        width: `${Math.max(4, opt.width * 2)}px`,
                        height: `${Math.max(4, opt.width * 2)}px`,
                      }}
                    />
                    <span>{isEn ? opt.labelEn : opt.labelZh}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Gentle Soft Cap Banner when MAX_STROKES_PER_PAGE = 2000 is reached */}
      {isStrokeCapReached && (
        <div
          data-testid="scratchpad-stroke-limit-banner"
          className="flex items-center justify-between gap-2 border-b border-sem-warn/30 bg-sem-warn/10 px-3 py-1.5 text-[11px] text-foreground"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
            <span className="truncate">
              {isEn
                ? `Page reached ${MAX_STROKES_PER_PAGE} strokes. Add a new page or clear to keep 60fps.`
                : `本页已达 ${MAX_STROKES_PER_PAGE} 笔上限，建议新建下一页或清空以保持流畅。`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={preventFocusMouseDown}
              onClick={handleAddPage}
              className="rounded border border-primary/30 bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary cursor-pointer"
            >
              {isEn ? 'New Page' : '新建页'}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={preventFocusMouseDown}
              onClick={handleClearPage}
              className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {isEn ? 'Clear' : '清空'}
            </button>
          </div>
        </div>
      )}

      {/* Fabric.js Canvas Host with Subtle Dot Grid & touch-action: none */}
      <div
        ref={canvasHostRef}
        data-testid="scratchpad-canvas-host"
        className="relative min-h-0 flex-1 overflow-hidden touch-none bg-surface"
        style={{
          backgroundImage:
            'radial-gradient(circle, color-mix(in srgb, var(--border-strong) 45%, transparent) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <canvas ref={canvasElRef} className="block h-full w-full touch-none" />
      </div>

      {/* Compact Per-Question Pagination Footer */}
      <div
        data-testid="scratchpad-pagination"
        className="flex items-center justify-between gap-2 border-t border-border bg-surface-subtle/50 px-2.5 py-1.5 text-[11px]"
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {availablePages.map((pIdx) => {
            const active = pIdx === pageIndex;
            return (
              <button
                key={pIdx}
                type="button"
                tabIndex={-1}
                data-testid={`scratchpad-page-${pIdx}`}
                aria-current={active ? 'page' : undefined}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleSwitchPage(pIdx)}
                className={cn(
                  'inline-flex h-6 shrink-0 items-center rounded-md border px-2 font-mono text-[11px] transition-colors cursor-pointer',
                  active
                    ? 'border-primary/40 bg-primary-soft font-semibold text-primary'
                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                )}
              >
                {isEn ? `P${pIdx + 1}` : `第 ${pIdx + 1} 页`}
              </button>
            );
          })}

          <button
            type="button"
            tabIndex={-1}
            data-testid="scratchpad-add-page-btn"
            onMouseDown={preventFocusMouseDown}
            onClick={handleAddPage}
            className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-md border border-dashed border-border bg-surface px-1.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary cursor-pointer"
          >
            <Plus className="h-3 w-3" strokeWidth={1.75} />
            <span>{isEn ? 'Page' : '新建页'}</span>
          </button>
        </div>

        <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
          {strokeCount > 0
            ? isEn
              ? `${strokeCount}/${MAX_STROKES_PER_PAGE}`
              : `${strokeCount}/${MAX_STROKES_PER_PAGE} 笔`
            : isEn
              ? '24h local cache'
              : '仅本机暂存 24h'}
        </span>
      </div>
    </aside>
  );
}
