import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import {
  Calculator,
  Check,
  ChevronUp,
  Copy,
  Delete,
  GripHorizontal,
  History,
  Keyboard,
  Minus,
  NotebookPen,
  Trash2,
  X,
} from 'lucide-react';
import {
  evaluateScientificExpression,
  type CalcAngleMode,
  type CalcResult,
} from '@/lib/scientific-calc-engine';
import {
  deleteLastCalcToken,
  mapKeyboardEventToCalcAction,
  shouldRouteKeyToCalculator,
  type CalcKeyAction,
} from '@/lib/exam-keyboard-router';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface CalcHistoryEntry {
  id: string;
  expression: string;
  result: string;
  value: number;
  angleMode: CalcAngleMode;
}

export interface FloatingCalculatorWindowProps {
  open: boolean;
  onClose: () => void;
  /**
   * Set true while an external canvas/text editor is actively editing text
   * (e.g. Fabric.js IText editing inside ScratchpadDrawer) so keyboard routing yields 100%.
   */
  isTextInputActive?: boolean;
  /**
   * Optional quick-send handler that inserts the formatted calculation result
   * into the active ScratchpadDrawer as a movable textbox.
   */
  onInsertToScratchpad?: (text: string) => void;
  /** Whether the scratchpad drawer is currently open (enhances button tooltip). */
  scratchpadOpen?: boolean;
  /** Optional controlled passive keyboard-link mode (defaults to uncontrolled `true`). */
  keyboardLink?: boolean;
  onKeyboardLinkChange?: (enabled: boolean) => void;
  /** Optional initial floating coordinates for custom hosts or Storybook previews. */
  initialPosition?: { x: number; y: number };
  /** Render inline inside a parent container (for Storybook governance showcase). */
  embedded?: boolean;
  className?: string;
}

const CALC_WIDTH = 304;
const CALC_MINIMIZED_WIDTH = 248;
const CALC_ESTIMATED_HEIGHT = 448;
const CALC_MINIMIZED_HEIGHT = 44;
const VIEWPORT_MARGIN = 12;
const TOPBAR_CLEARANCE = 56;
const MAX_HISTORY_ENTRIES = 10;

const CONTINUATION_OPERATORS = new Set(['+', '-', '*', '/', '%', '^', '!']);

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x: Math.max(VIEWPORT_MARGIN, x), y: Math.max(TOPBAR_CLEARANCE, y) };
  }
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(TOPBAR_CLEARANCE, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
    y: Math.min(Math.max(TOPBAR_CLEARANCE, y), maxY),
  };
}

function computeDefaultSpawnPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x: 24, y: 80 };
  }
  return clampPosition(
    window.innerWidth - 328,
    window.innerHeight - 460,
    CALC_WIDTH,
    CALC_ESTIMATED_HEIGHT,
  );
}

function toggleLeadingSign(expression: string): string {
  if (!expression) return '-';
  if (expression === '-') return '';
  if (expression.startsWith('-(') && expression.endsWith(')')) {
    return expression.slice(2, -1);
  }
  if (/^-?[0-9.]+(?:e[+-]?\d+)?$/i.test(expression)) {
    return expression.startsWith('-') ? expression.slice(1) : `-${expression}`;
  }
  return `-(${expression})`;
}

/**
 * Independent draggable floating scientific calculator with capture-phase cross-component
 * keyboard routing, DEG/RAD trigonometry, last-10 history popover, copy, and optional
 * scratchpad quick-insert.
 */
export function FloatingCalculatorWindow({
  open,
  onClose,
  isTextInputActive = false,
  onInsertToScratchpad,
  scratchpadOpen = false,
  keyboardLink: controlledKeyboardLink,
  onKeyboardLinkChange,
  initialPosition,
  embedded = false,
  className,
}: FloatingCalculatorWindowProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [internalKeyboardLink, setInternalKeyboardLink] = useState(true);
  const activeKeyboardLink =
    controlledKeyboardLink !== undefined ? controlledKeyboardLink : internalKeyboardLink;

  const setKeyboardLink = useCallback(
    (next: boolean) => {
      if (controlledKeyboardLink === undefined) {
        setInternalKeyboardLink(next);
      }
      onKeyboardLinkChange?.(next);
    },
    [controlledKeyboardLink, onKeyboardLinkChange],
  );

  const [minimized, setMinimized] = useState(false);
  const [angleMode, setAngleMode] = useState<CalcAngleMode>('DEG');
  const [secondFn, setSecondFn] = useState(false);
  const [expression, setExpression] = useState('');
  const [lastExpression, setLastExpression] = useState('');
  const [displayValue, setDisplayValue] = useState('0');
  const [errorResult, setErrorResult] = useState<CalcResult | null>(null);
  const [ansValue, setAnsValue] = useState<number>(0);
  const [hasAns, setHasAns] = useState(false);
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [history, setHistory] = useState<CalcHistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [insertedFeedback, setInsertedFeedback] = useState(false);

  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  const [position, setPosition] = useState<{ x: number; y: number }>(() =>
    initialPosition
      ? clampPosition(initialPosition.x, initialPosition.y, CALC_WIDTH, CALC_ESTIMATED_HEIGHT)
      : computeDefaultSpawnPosition(),
  );
  const [dragging, setDragging] = useState(false);

  const windowRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const hasSpawnedRef = useRef(false);

  // Sync mobile media query for responsive bottom sheet (< 640px)
  useEffect(() => {
    if (embedded || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (ev: MediaQueryListEvent) => setIsMobile(ev.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [embedded]);

  // Reset to clean bottom-right spawn on first open, and keep clamped on viewport resize
  useEffect(() => {
    if (!open || embedded) return;
    if (!hasSpawnedRef.current) {
      hasSpawnedRef.current = true;
      setPosition(
        initialPosition
          ? clampPosition(initialPosition.x, initialPosition.y, CALC_WIDTH, CALC_ESTIMATED_HEIGHT)
          : computeDefaultSpawnPosition(),
      );
    }
    const onResize = () => {
      const rect = windowRef.current?.getBoundingClientRect();
      const w = rect?.width || (minimized ? CALC_MINIMIZED_WIDTH : CALC_WIDTH);
      const h = rect?.height || (minimized ? CALC_MINIMIZED_HEIGHT : CALC_ESTIMATED_HEIGHT);
      setPosition((prev) => clampPosition(prev.x, prev.y, w, h));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, embedded, initialPosition, minimized]);

  // Live preview of valid partial expression (quietly skipped on incomplete syntax)
  const livePreview = useMemo(() => {
    if (!expression.trim() || justEvaluated) return null;
    const res = evaluateScientificExpression(expression, { angleMode, ans: ansValue });
    return res.ok ? res.formatted : null;
  }, [expression, justEvaluated, angleMode, ansValue]);

  const handleClear = useCallback(() => {
    setExpression('');
    setLastExpression('');
    setDisplayValue('0');
    setErrorResult(null);
    setJustEvaluated(false);
  }, []);

  const handleBackspace = useCallback(() => {
    setErrorResult(null);
    if (justEvaluated) {
      setJustEvaluated(false);
      setExpression((prev) => deleteLastCalcToken(prev || lastExpression));
      return;
    }
    setExpression((prev) => {
      const next = deleteLastCalcToken(prev);
      if (!next) {
        setDisplayValue('0');
      }
      return next;
    });
  }, [justEvaluated, lastExpression]);

  const handleAppend = useCallback(
    (token: string) => {
      setErrorResult(null);
      setHistoryOpen(false);
      if (justEvaluated) {
        setJustEvaluated(false);
        if (CONTINUATION_OPERATORS.has(token)) {
          setExpression(hasAns ? `Ans${token}` : `${displayValue}${token}`);
          return;
        }
        setLastExpression('');
        setExpression(token);
        return;
      }
      setExpression((prev) => prev + token);
    },
    [justEvaluated, hasAns, displayValue],
  );

  const handleToggleSign = useCallback(() => {
    setErrorResult(null);
    if (justEvaluated) {
      setJustEvaluated(false);
      setExpression(toggleLeadingSign(displayValue));
      return;
    }
    setExpression((prev) => toggleLeadingSign(prev));
  }, [justEvaluated, displayValue]);

  const handleEvaluate = useCallback(() => {
    const exprToEval = expression.trim() || (justEvaluated ? lastExpression.trim() : '');
    if (!exprToEval) return;

    const result = evaluateScientificExpression(exprToEval, {
      angleMode,
      ans: ansValue,
    });

    if (!result.ok) {
      setErrorResult(result);
      setJustEvaluated(false);
      return;
    }

    setErrorResult(null);
    setLastExpression(exprToEval);
    setExpression(result.formatted);
    setDisplayValue(result.formatted);
    setAnsValue(result.value);
    setHasAns(true);
    setJustEvaluated(true);
    setHistory((prev) => {
      const entry: CalcHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        expression: exprToEval,
        result: result.formatted,
        value: result.value,
        angleMode,
      };
      return [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES);
    });
  }, [expression, justEvaluated, lastExpression, angleMode, ansValue]);

  const dispatchAction = useCallback(
    (action: CalcKeyAction) => {
      switch (action.type) {
        case 'append':
          handleAppend(action.value);
          break;
        case 'evaluate':
          handleEvaluate();
          break;
        case 'backspace':
          handleBackspace();
          break;
        case 'clear':
          handleClear();
          break;
      }
    },
    [handleAppend, handleEvaluate, handleBackspace, handleClear],
  );

  // Capture-phase cross-component keyboard router
  useEffect(() => {
    if (!open || embedded) return;

    const onWindowKeyDown = (event: KeyboardEvent) => {
      const shouldRoute = shouldRouteKeyToCalculator({
        calcOpen: open,
        calcMinimized: minimized,
        calcKeyboardLink: activeKeyboardLink,
        isTextInputActive,
        event,
      });
      if (!shouldRoute) return;

      const action = mapKeyboardEventToCalcAction(event);
      if (!action) return;

      event.preventDefault();
      event.stopPropagation();
      dispatchAction(action);
    };

    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown, true);
    };
  }, [open, embedded, minimized, activeKeyboardLink, isTextInputActive, dispatchAction]);

  const activeCopyValue = useMemo(() => {
    if (errorResult && !errorResult.ok) return '';
    if (justEvaluated) return displayValue;
    if (livePreview) return livePreview;
    if (expression.trim()) return expression.trim();
    return displayValue;
  }, [errorResult, justEvaluated, displayValue, livePreview, expression]);

  const handleCopyResult = useCallback(async () => {
    if (!activeCopyValue) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeCopyValue);
      }
      setCopiedFeedback(true);
      window.setTimeout(() => setCopiedFeedback(false), 1400);
    } catch {
      // Ignore clipboard permission failures in restricted sandboxes
    }
  }, [activeCopyValue]);

  const handleInsertToScratchpad = useCallback(() => {
    if (!onInsertToScratchpad || !activeCopyValue) return;
    const payload =
      justEvaluated && lastExpression && lastExpression !== displayValue
        ? `${lastExpression} = ${displayValue}`
        : activeCopyValue;
    onInsertToScratchpad(payload);
    setInsertedFeedback(true);
    window.setTimeout(() => setInsertedFeedback(false), 1400);
  }, [onInsertToScratchpad, activeCopyValue, justEvaluated, lastExpression, displayValue]);

  // Prevent button mouse-down focus theft so pressing Enter after clicking AC/sin
  // evaluates cleanly and NEVER re-triggers the clicked button.
  const preventFocusMouseDown = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  }, []);

  // Pointer-event title-bar drag handlers (desktop floating mode only)
  const handleTitlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (embedded || isMobile) return;
      if (e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button')) return;

      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: position.x,
        originY: position.y,
      };
      setDragging(true);
    },
    [embedded, isMobile, position.x, position.y],
  );

  const handleTitlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      const rect = windowRef.current?.getBoundingClientRect();
      const w = rect?.width || (minimized ? CALC_MINIMIZED_WIDTH : CALC_WIDTH);
      const h = rect?.height || (minimized ? CALC_MINIMIZED_HEIGHT : CALC_ESTIMATED_HEIGHT);
      setPosition(clampPosition(drag.originX + dx, drag.originY + dy, w, h));
    },
    [minimized],
  );

  const handleTitlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setDragging(false);
  }, []);

  if (!open) return null;

  const isBottomSheet = !embedded && isMobile;

  const containerStyle: React.CSSProperties | undefined =
    embedded || isBottomSheet
      ? undefined
      : {
          left: `${position.x}px`,
          top: `${position.y}px`,
        };

  const sciRow1 = secondFn
    ? [
        { label: 'asin', token: 'asin(', testId: 'calc-key-asin' },
        { label: 'acos', token: 'acos(', testId: 'calc-key-acos' },
        { label: 'atan', token: 'atan(', testId: 'calc-key-atan' },
        { label: 'eˣ', token: 'exp(', testId: 'calc-key-exp' },
        { label: '|x|', token: 'abs(', testId: 'calc-key-abs' },
      ]
    : [
        { label: 'sin', token: 'sin(', testId: 'calc-key-sin' },
        { label: 'cos', token: 'cos(', testId: 'calc-key-cos' },
        { label: 'tan', token: 'tan(', testId: 'calc-key-tan' },
        { label: 'ln', token: 'ln(', testId: 'calc-key-ln' },
        { label: 'log', token: 'log(', testId: 'calc-key-log' },
      ];

  const sciRow2 = [
    secondFn
      ? { label: '∛', token: 'cbrt(', testId: 'calc-key-cbrt' }
      : { label: '√', token: 'sqrt(', testId: 'calc-key-sqrt' },
    { label: 'xʸ', token: '^', testId: 'calc-key-pow' },
    { label: 'n!', token: '!', testId: 'calc-key-fact' },
    { label: 'π', token: 'π', testId: 'calc-key-pi' },
    { label: 'e', token: 'e', testId: 'calc-key-e' },
  ];

  const errorMessage =
    errorResult && !errorResult.ok
      ? isEn
        ? errorResult.messageEn
        : errorResult.messageZh
      : null;

  const primaryScreenText = justEvaluated
    ? displayValue
    : livePreview ?? (expression ? expression : displayValue);

  const secondaryExpressionText = justEvaluated
    ? `${lastExpression} =`
    : expression || (hasAns ? `Ans = ${displayValue}` : '');

  return (
    <div
      ref={windowRef}
      role="region"
      aria-label={isEn ? 'Scientific Calculator' : '科学计算器'}
      data-testid="floating-calculator-window"
      data-minimized={minimized ? 'true' : 'false'}
      data-keyboard-link={activeKeyboardLink ? 'true' : 'false'}
      style={containerStyle}
      className={cn(
        'flex flex-col overflow-visible border border-border bg-surface text-foreground',
        embedded
          ? 'relative w-[304px] rounded-2xl shadow-lg'
          : isBottomSheet
            ? 'fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-md rounded-t-2xl border-b-0 shadow-2xl sk-safe-bottom'
            : cn(
                'fixed z-40 rounded-2xl shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22),0_4px_12px_-4px_rgba(15,23,42,0.1)] dark:shadow-[0_16px_42px_-10px_rgba(0,0,0,0.55)]',
                minimized ? 'w-[248px]' : 'w-[304px]',
              ),
        dragging && 'select-none ring-1 ring-primary/40',
        className,
      )}
    >
      {/* Draggable Title Bar */}
      <div
        data-testid="calc-title-bar"
        onPointerDown={handleTitlePointerDown}
        onPointerMove={handleTitlePointerMove}
        onPointerUp={handleTitlePointerUp}
        onPointerCancel={handleTitlePointerUp}
        className={cn(
          'flex items-center justify-between gap-1.5 px-3 py-2 select-none',
          !minimized && 'border-b border-border',
          !embedded && !isBottomSheet && 'touch-none cursor-grab active:cursor-grabbing',
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Calculator className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
          <span className="truncate text-xs font-semibold tracking-tight text-foreground">
            {minimized
              ? primaryScreenText
              : isEn
                ? 'Calculator'
                : '科学计算器'}
          </span>
          {!embedded && !isBottomSheet && !minimized && (
            <GripHorizontal
              className="h-3 w-3 shrink-0 text-muted-foreground/50"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!minimized && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="calc-keyboard-link-toggle"
              aria-pressed={activeKeyboardLink}
              title={
                activeKeyboardLink
                  ? isEn
                    ? 'Keyboard link active (yields automatically in text inputs)'
                    : '已开启键盘联动（聚焦输入框或草稿文字时自动让位）'
                  : isEn
                    ? 'Click-only mode (keyboard routing paused)'
                    : '仅点击模式（暂停键盘自动输入）'
              }
              onMouseDown={preventFocusMouseDown}
              onClick={() => setKeyboardLink(!activeKeyboardLink)}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors cursor-pointer',
                activeKeyboardLink
                  ? 'border-primary/30 bg-primary-soft text-primary'
                  : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
              )}
            >
              <Keyboard className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>
                {activeKeyboardLink
                  ? isEn
                    ? 'Key Link'
                    : '键盘联动'
                  : isEn
                    ? 'Click Only'
                    : '仅点击'}
              </span>
            </button>
          )}

          {!isBottomSheet && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="calc-minimize-btn"
              aria-label={
                minimized
                  ? isEn
                    ? 'Expand calculator'
                    : '展开计算器'
                  : isEn
                    ? 'Collapse calculator'
                    : '折叠计算器'
              }
              title={
                minimized
                  ? isEn
                    ? 'Expand'
                    : '展开'
                  : isEn
                    ? 'Collapse to mini bar'
                    : '折叠为迷你条'
              }
              onMouseDown={preventFocusMouseDown}
              onClick={() => {
                setHistoryOpen(false);
                setMinimized((v) => !v);
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              {minimized ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="calc-close-btn"
            aria-label={isEn ? 'Close calculator' : '关闭计算器'}
            title={isEn ? 'Close' : '关闭'}
            onMouseDown={preventFocusMouseDown}
            onClick={onClose}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Main Calculator Body */}
      {!minimized && (
        <>
          {/* Clean Display Panel (Strictly ZERO routing debug banner) */}
          <div className="relative border-b border-border bg-surface-subtle/60 px-3 pt-2 pb-2.5">
            {/* Compact Display Action Row: DEG/RAD + History + Copy + Insert to Scratchpad */}
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="calc-angle-mode-btn"
                  title={
                    angleMode === 'DEG'
                      ? isEn
                        ? 'Degrees mode — click to switch to Radians'
                        : '当前为角度制 (DEG)，点击切换为弧度制 (RAD)'
                      : isEn
                        ? 'Radians mode — click to switch to Degrees'
                        : '当前为弧度制 (RAD)，点击切换为角度制 (DEG)'
                  }
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => setAngleMode((m) => (m === 'DEG' ? 'RAD' : 'DEG'))}
                  className="inline-flex h-6 items-center rounded-md border border-border bg-surface px-2 font-mono text-[11px] font-semibold tracking-wide text-foreground transition-colors hover:border-primary/40 hover:text-primary cursor-pointer"
                >
                  {angleMode}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="calc-second-fn-btn"
                  aria-pressed={secondFn}
                  title={isEn ? 'Toggle inverse / secondary functions' : '切换反三角与扩展函数'}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => setSecondFn((v) => !v)}
                  className={cn(
                    'inline-flex h-6 items-center rounded-md border px-1.5 font-mono text-[11px] font-medium transition-colors cursor-pointer',
                    secondFn
                      ? 'border-primary/40 bg-primary-soft text-primary'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                  )}
                >
                  2nd
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="calc-history-btn"
                  aria-expanded={historyOpen}
                  title={isEn ? 'Recent calculations (last 10)' : '计算历史（最近 10 条）'}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => setHistoryOpen((v) => !v)}
                  className={cn(
                    'inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] transition-colors cursor-pointer',
                    historyOpen
                      ? 'border-primary/40 bg-primary-soft text-primary'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                  )}
                >
                  <History className="h-3 w-3" strokeWidth={1.75} />
                  {history.length > 0 && (
                    <span className="font-mono text-[10px] tabular-nums">{history.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="calc-copy-btn"
                  title={isEn ? 'Copy result' : '复制结果'}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => void handleCopyResult()}
                  disabled={!activeCopyValue}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer"
                >
                  {copiedFeedback ? (
                    <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  <span>{copiedFeedback ? (isEn ? 'Copied' : '已复制') : isEn ? 'Copy' : '复制'}</span>
                </button>

                {onInsertToScratchpad && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="calc-insert-scratchpad-btn"
                    title={
                      scratchpadOpen
                        ? isEn
                          ? 'Insert result as a textbox on the scratchpad'
                          : '将结果作为可移动文本框贴入草稿本'
                        : isEn
                          ? 'Send result to scratchpad'
                          : '贴入草稿本'
                    }
                    onMouseDown={preventFocusMouseDown}
                    onClick={handleInsertToScratchpad}
                    disabled={!activeCopyValue}
                    className="inline-flex h-6 items-center gap-1 rounded-md border border-primary/30 bg-primary-soft px-1.5 text-[11px] font-medium text-primary transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {insertedFeedback ? (
                      <Check className="h-3 w-3" strokeWidth={1.75} />
                    ) : (
                      <NotebookPen className="h-3 w-3" strokeWidth={1.75} />
                    )}
                    <span>{isEn ? 'To Pad' : '贴入草稿'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Compact Last-10 History Popover */}
            {historyOpen && (
              <div
                data-testid="calc-history-popover"
                className="absolute right-3 left-3 top-9 z-20 max-h-52 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg sk-scroll-pane"
              >
                <div className="mb-1 flex items-center justify-between px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  <span>{isEn ? 'Recent History' : '最近计算记录'}</span>
                  {history.length > 0 && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={preventFocusMouseDown}
                      onClick={() => setHistory([])}
                      className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-sem-core cursor-pointer"
                    >
                      <Trash2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                      <span>{isEn ? 'Clear' : '清空'}</span>
                    </button>
                  )}
                </div>

                {history.length === 0 ? (
                  <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                    {isEn ? 'No calculations yet' : '暂无计算记录'}
                  </div>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        tabIndex={-1}
                        onMouseDown={preventFocusMouseDown}
                        onClick={() => {
                          setExpression(item.result);
                          setLastExpression(item.expression);
                          setDisplayValue(item.result);
                          setAnsValue(item.value);
                          setHasAns(true);
                          setErrorResult(null);
                          setJustEvaluated(true);
                          setHistoryOpen(false);
                        }}
                        className="flex flex-col items-end rounded-lg px-2 py-1 text-right transition-colors hover:bg-surface-subtle cursor-pointer"
                      >
                        <span className="w-full truncate font-mono text-[10px] text-muted-foreground">
                          {item.expression} =
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                          {item.result}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Expression & Tabular Result Readout */}
            <div
              data-testid="calc-expression-display"
              className="min-h-[18px] overflow-x-auto whitespace-nowrap text-right font-mono text-xs tabular-nums text-muted-foreground sk-no-scrollbar"
            >
              {secondaryExpressionText || '\u00A0'}
            </div>
            <div
              data-testid="calc-result-display"
              className={cn(
                'mt-0.5 truncate text-right font-mono tabular-nums',
                errorMessage
                  ? 'text-sm font-medium text-sem-core'
                  : 'text-2xl font-semibold tracking-tight text-foreground',
              )}
              title={errorMessage ?? primaryScreenText}
            >
              {errorMessage ?? primaryScreenText}
            </div>
          </div>

          {/* Keypad */}
          <div className="flex flex-col gap-2 p-2.5">
            {/* Scientific Functions Compact Grid (5 columns) */}
            <div className="grid grid-cols-5 gap-1">
              {sciRow1.map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  tabIndex={-1}
                  data-testid={btn.testId}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleAppend(btn.token)}
                  className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.97] cursor-pointer select-none"
                >
                  {btn.label}
                </button>
              ))}
              {sciRow2.map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  tabIndex={-1}
                  data-testid={btn.testId}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleAppend(btn.token)}
                  className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.97] cursor-pointer select-none"
                >
                  {btn.label}
                </button>
              ))}
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-lparen"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('(')}
                className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-xs font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.97] cursor-pointer select-none"
              >
                (
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-rparen"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend(')')}
                className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-xs font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.97] cursor-pointer select-none"
              >
                )
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-log2"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('log2(')}
                className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.97] cursor-pointer select-none"
              >
                log₂
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-ans"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('Ans')}
                className="flex h-7 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-[11px] font-medium text-primary transition-colors hover:bg-primary-soft active:scale-[0.97] cursor-pointer select-none"
              >
                Ans
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-ac"
                onMouseDown={preventFocusMouseDown}
                onClick={handleClear}
                className="flex h-7 items-center justify-center rounded-lg border border-sem-core/30 bg-sem-core-soft font-mono text-[11px] font-semibold text-sem-core transition-opacity hover:opacity-90 active:scale-[0.97] cursor-pointer select-none"
              >
                AC
              </button>
            </div>

            {/* Numeric & Basic Operator Grid (4 columns) */}
            <div className="grid grid-cols-4 gap-1.5">
              {['7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  tabIndex={-1}
                  data-testid={`calc-key-${digit}`}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleAppend(digit)}
                  className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface font-mono text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-surface-subtle active:scale-[0.97] cursor-pointer select-none"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-div"
                aria-label={isEn ? 'Divide' : '除'}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('/')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-base font-medium text-primary transition-colors hover:bg-primary-soft active:scale-[0.97] cursor-pointer select-none"
              >
                ÷
              </button>

              {['4', '5', '6'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  tabIndex={-1}
                  data-testid={`calc-key-${digit}`}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleAppend(digit)}
                  className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface font-mono text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-surface-subtle active:scale-[0.97] cursor-pointer select-none"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-mul"
                aria-label={isEn ? 'Multiply' : '乘'}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('*')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-base font-medium text-primary transition-colors hover:bg-primary-soft active:scale-[0.97] cursor-pointer select-none"
              >
                ×
              </button>

              {['1', '2', '3'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  tabIndex={-1}
                  data-testid={`calc-key-${digit}`}
                  onMouseDown={preventFocusMouseDown}
                  onClick={() => handleAppend(digit)}
                  className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface font-mono text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-surface-subtle active:scale-[0.97] cursor-pointer select-none"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-sub"
                aria-label={isEn ? 'Subtract' : '减'}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('-')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-base font-medium text-primary transition-colors hover:bg-primary-soft active:scale-[0.97] cursor-pointer select-none"
              >
                −
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-0"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('0')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface font-mono text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-surface-subtle active:scale-[0.97] cursor-pointer select-none"
              >
                0
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-dot"
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('.')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface font-mono text-base font-semibold text-foreground transition-colors hover:bg-surface-subtle active:scale-[0.97] cursor-pointer select-none"
              >
                .
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-backspace"
                aria-label={isEn ? 'Backspace' : '退格'}
                onMouseDown={preventFocusMouseDown}
                onClick={handleBackspace}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-[0.97] cursor-pointer select-none"
              >
                <Delete className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-add"
                aria-label={isEn ? 'Add' : '加'}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('+')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-base font-medium text-primary transition-colors hover:bg-primary-soft active:scale-[0.97] cursor-pointer select-none"
              >
                +
              </button>

              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-mod"
                aria-label={isEn ? 'Modulo' : '取模'}
                onMouseDown={preventFocusMouseDown}
                onClick={() => handleAppend('%')}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-[0.97] cursor-pointer select-none"
              >
                %
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-sign"
                aria-label={isEn ? 'Toggle sign' : '正负号'}
                onMouseDown={preventFocusMouseDown}
                onClick={handleToggleSign}
                className="flex h-9 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-[0.97] cursor-pointer select-none"
              >
                ±
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="calc-key-equals"
                aria-label={isEn ? 'Evaluate' : '等于'}
                onMouseDown={preventFocusMouseDown}
                onClick={handleEvaluate}
                className="col-span-2 flex h-9 items-center justify-center rounded-lg bg-primary font-mono text-base font-semibold text-primary-foreground transition-opacity hover:opacity-92 active:scale-[0.98] cursor-pointer select-none"
              >
                =
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
