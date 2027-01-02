import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { Sparkles } from 'lucide-react';
import type { AiReasoningEffort } from '@/engine/ai-config';
import type { ThinkingDialLevel } from '@/engine/ai-thinking';
import {
  applyMagneticDetentRatio,
  buildAlignedFillTransform,
  computeKnobDeformation,
  generateMeteorParticles,
  getMeteorTierConfig,
  resolveMeteorTier,
  stepSpringScalar,
  type SpringScalarState,
} from '@/lib/effort-slider-physics';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface EffortStopOption<T extends string = string> {
  value: T;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  /** Soft Ink semantic accent progression. */
  accentClass: string;
  glowStyle: string;
}

export const EFFORT_LEVELS: readonly EffortStopOption<AiReasoningEffort>[] = [
  {
    value: '',
    labelZh: '自动',
    labelEn: 'Auto',
    descZh: '跟随模型默认思考深度 · 速度与质量自动平衡',
    descEn: 'Follow model default speed and depth',
    accentClass: 'bg-muted-foreground/70',
    glowStyle: 'none',
  },
  {
    value: 'minimal',
    labelZh: '极简',
    labelEn: 'Min',
    descZh: '几乎跳过思考，极速直出 · 最省额度',
    descEn: 'Fastest direct answer · lowest usage',
    accentClass: 'bg-sem-ok',
    glowStyle: '0 0 8px color-mix(in oklch, var(--sem-ok) 35%, transparent)',
  },
  {
    value: 'low',
    labelZh: '轻量',
    labelEn: 'Low',
    descZh: '简短校验，响应快 · 适合常规查概念',
    descEn: 'Quick sanity check · responsive',
    accentClass: 'bg-sem-l4',
    glowStyle: '0 0 10px color-mix(in oklch, var(--sem-l4) 40%, transparent)',
  },
  {
    value: 'medium',
    labelZh: '均衡',
    labelEn: 'Med',
    descZh: '日常学习与解析推荐 · 速度与准确度兼顾',
    descEn: 'Balanced reasoning (recommended)',
    accentClass: 'bg-primary',
    glowStyle: '0 0 12px color-mix(in oklch, var(--primary) 45%, transparent)',
  },
  {
    value: 'high',
    labelZh: '深度',
    labelEn: 'High',
    descZh: '复杂证明与多步推导 · 思考更久、消耗稍快',
    descEn: 'Deep multi-step reasoning · slower',
    accentClass: 'bg-sem-warn',
    glowStyle: '0 0 14px color-mix(in oklch, var(--sem-warn) 50%, transparent)',
  },
  {
    value: 'max',
    labelZh: '深度极限',
    labelEn: 'Max',
    descZh: '深度思考时间最长 · 消耗额度更快',
    descEn: 'Longest deep thinking · faster quota usage',
    accentClass: 'bg-sem-core',
    glowStyle: '0 0 16px color-mix(in oklch, var(--sem-core) 55%, transparent)',
  },
] as const;

export const DIAL_LEVELS: readonly EffortStopOption<ThinkingDialLevel>[] = [
  {
    value: 'off',
    labelZh: '关闭',
    labelEn: 'Off',
    descZh: '跳过思考链，秒级直答 · 最省额度',
    descEn: 'Skip reasoning for instant reply',
    accentClass: 'bg-muted-foreground/70',
    glowStyle: 'none',
  },
  {
    value: 'minimal',
    labelZh: '极简',
    labelEn: 'Min',
    descZh: '轻触校验，超低延迟 · 消耗极低',
    descEn: 'Minimal check, low latency',
    accentClass: 'bg-sem-ok',
    glowStyle: '0 0 8px color-mix(in oklch, var(--sem-ok) 35%, transparent)',
  },
  {
    value: 'low',
    labelZh: '轻量',
    labelEn: 'Low',
    descZh: '简短步骤推导 · 适合概念对比与查错',
    descEn: 'Brief step-by-step check',
    accentClass: 'bg-sem-l4',
    glowStyle: '0 0 10px color-mix(in oklch, var(--sem-l4) 40%, transparent)',
  },
  {
    value: 'medium',
    labelZh: '均衡',
    labelEn: 'Med',
    descZh: '日常学习与解析推荐 · 速度与深度均衡',
    descEn: 'Balanced depth (recommended)',
    accentClass: 'bg-primary',
    glowStyle: '0 0 12px color-mix(in oklch, var(--primary) 45%, transparent)',
  },
  {
    value: 'high',
    labelZh: '深度',
    labelEn: 'High',
    descZh: '难题深度推演与查错 · 思考稍久',
    descEn: 'Deep analytical reasoning',
    accentClass: 'bg-sem-warn',
    glowStyle: '0 0 14px color-mix(in oklch, var(--sem-warn) 50%, transparent)',
  },
  {
    value: 'max',
    labelZh: '深度极限',
    labelEn: 'Max',
    descZh: '深度思考时间最长 · 消耗额度更快',
    descEn: 'Longest deep thinking · faster quota usage',
    accentClass: 'bg-sem-core',
    glowStyle: '0 0 16px color-mix(in oklch, var(--sem-core) 55%, transparent)',
  },
] as const;

/** Dual-tuned Light/Dark theme-adaptive CSS gradient tokens defined in `tokens.css` */
const STOP_GRADIENT_VARS: readonly string[] = [
  'var(--sk-effort-grad-0)',
  'var(--sk-effort-grad-1)',
  'var(--sk-effort-grad-2)',
  'var(--sk-effort-grad-3)',
  'var(--sk-effort-grad-4)',
  'var(--sk-effort-grad-5)',
];

export interface EffortVisualSliderProps<T extends string = AiReasoningEffort> {
  value: T;
  onChange: (next: T) => void;
  /** Optional custom stop list (defaults to 6-stop `EFFORT_LEVELS`). */
  stops?: readonly EffortStopOption<T>[];
  /** Optional subset of allowed values (e.g. model capability guard). */
  allowedValues?: readonly T[];
  /** Optional per-stop `data-testid` prefix (e.g. `ai-thinking-dial`). */
  stopTestIdPrefix?: string;
  /** Optional model identifier shown in the hero header. */
  modelLabel?: string;
  hideHeader?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Codex-style 100% compositor-only night-sky starry thinking-effort slider.
 * - Zero layout thrashing: `transform: translate3d` + opacity layers + cached `trackRect` on `pointerdown`
 * - Zero inline `data:` URIs: pure CSS night-sky nebula gradients & circular starlight dots strictly inside the track
 * - Zero particles below Medium; star particles strictly originate behind the white knob (never ahead of it)
 * - Flush full-height circular knob (`30px` standard / `25px` compact) whose center aligns 100% with the
 *   filled capsule's right semicircular cap center and every stop tick (zero gap at intermediate or Max stops)
 * - Dual-tuned Light (soft twilight) & Dark (deep cosmic) gradients
 * - Magnetic cubic detent gravity + boundary rubber-band overdrag + 60/120Hz rAF spring tracking
 *   + CSS `linear()` damped spring settle & `>= 44px` coarse-pointer hit area
 */
export function EffortVisualSlider<T extends string = AiReasoningEffort>({
  value,
  onChange,
  stops,
  allowedValues,
  stopTestIdPrefix,
  modelLabel,
  hideHeader = false,
  disabled = false,
  compact = false,
  className,
  testId,
}: EffortVisualSliderProps<T>) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const shellRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const knobRailRef = useRef<HTMLDivElement | null>(null);
  const knobCoreRef = useRef<HTMLSpanElement | null>(null);
  const trackRectRef = useRef<DOMRect | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number | null>(null);
  const springStateRef = useRef<SpringScalarState>({ pos: 0, vel: 0 });
  const targetPctRef = useRef<number>(0);
  const pendingValueRef = useRef<T>(value);
  const snapTimerRef = useRef<number | null>(null);
  const handleDragClientXRef = useRef<(clientX: number, commitImmediately: boolean) => void>(() => {});
  const finishPointerDragRef = useRef<(clientX?: number) => void>(() => {});

  const list = (stops ?? (EFFORT_LEVELS as unknown as readonly EffortStopOption<T>[])) as readonly EffortStopOption<T>[];

  const isStopAllowed = useCallback(
    (v: T) => !disabled && (!allowedValues || allowedValues.includes(v)),
    [disabled, allowedValues],
  );

  const activeIdx = Math.max(
    0,
    list.findIndex((item) => item.value === value),
  );
  const activeMeta = list[activeIdx] ?? list[0];
  const settledPct = list.length > 1 ? (activeIdx / (list.length - 1)) * 100 : 0;

  // Flush full-height concentric geometry: knob diameter === track height (zero top/bottom gap)
  const trackHeightClass = compact ? 'h-[25px]' : 'h-[30px]';
  const thumbSizePx = compact ? 25 : 30;
  const tickSizeClass = compact ? 'h-1 w-1' : 'h-1.5 w-1.5';

  const [isDragging, setIsDragging] = useState(false);
  const [springDriven, setSpringDriven] = useState(false);
  const [keyboardStep, setKeyboardStep] = useState(false);
  const [snapEvent, setSnapEvent] = useState<{ idx: number; seq: number } | null>(null);

  const prefersReducedMotion = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  /** Directly paint compositor transforms on DOM refs (zero React re-renders & zero CSS var inheritance recalc). */
  const applyVisualPosition = useCallback(
    (pct: number, overdragPx = 0, velPctPerSec = 0) => {
      const clampedPct = Math.max(0, Math.min(100, pct));
      const clampedKnobPct = Math.max(-2.2, Math.min(102.2, pct));
      if (fillRef.current) {
        fillRef.current.style.transform = buildAlignedFillTransform(clampedPct, thumbSizePx);
        fillRef.current.style.opacity = clampedPct <= 0.35 ? '0' : '1';
      }
      if (knobRailRef.current) {
        knobRailRef.current.style.transform = `translate3d(${clampedKnobPct.toFixed(3)}%, 0, 0)`;
      }
      if (shellRef.current) {
        shellRef.current.style.transform = `translate3d(${overdragPx.toFixed(2)}px, 0, 0)`;
      }
      if (knobCoreRef.current) {
        const deform = computeKnobDeformation(velPctPerSec, draggingRef.current);
        knobCoreRef.current.style.transform = `translate3d(0, -50%, 0) scale(${deform.scaleX}, ${deform.scaleY})`;
      }
    },
    [thumbSizePx],
  );

  const stopSpringLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastFrameMsRef.current = null;
  }, []);

  const detachWindowDragListeners = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerCancel);
    window.removeEventListener('blur', onWindowBlur);
  }, []);

  function onWindowPointerMove(e: PointerEvent) {
    if (!draggingRef.current) return;
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    handleDragClientXRef.current(e.clientX, false);
  }
  function onWindowPointerUp(e: PointerEvent) {
    if (!draggingRef.current) return;
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    finishPointerDragRef.current(e.clientX);
  }
  function onWindowPointerCancel(e: PointerEvent) {
    if (!draggingRef.current) return;
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    finishPointerDragRef.current();
  }
  function onWindowBlur() {
    if (!draggingRef.current) return;
    finishPointerDragRef.current();
  }

  const triggerDetentFeedback = useCallback((idx: number) => {
    setSnapEvent((prev) => ({ idx, seq: (prev?.seq ?? 0) + 1 }));
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
    }
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      setSnapEvent(null);
    }, 260);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(6);
      }
    } catch {
      // Ignore permission/unsupported errors
    }
  }, []);

  const startSpringLoop = useCallback(
    (onSettled?: () => void) => {
      if (prefersReducedMotion()) {
        springStateRef.current = { pos: targetPctRef.current, vel: 0 };
        applyVisualPosition(targetPctRef.current, 0, 0);
        onSettled?.();
        return;
      }
      if (rafRef.current !== null) return;
      setSpringDriven(true);
      const tick = (now: number) => {
        const dtSec = lastFrameMsRef.current === null ? 0.016 : (now - lastFrameMsRef.current) / 1000;
        lastFrameMsRef.current = now;

        const stiffness = draggingRef.current ? 640 : 460;
        const damping = draggingRef.current ? 40 : 27;
        const { state, settled } = stepSpringScalar(
          springStateRef.current,
          targetPctRef.current,
          dtSec,
          stiffness,
          damping,
        );
        springStateRef.current = state;

        const overdragPx =
          state.pos < 0
            ? Math.max(-3.5, state.pos * 0.7)
            : state.pos > 100
              ? Math.min(3.5, (state.pos - 100) * 0.7)
              : 0;

        applyVisualPosition(state.pos, overdragPx, state.vel);

        if (settled && !draggingRef.current) {
          rafRef.current = null;
          lastFrameMsRef.current = null;
          setSpringDriven(false);
          applyVisualPosition(targetPctRef.current, 0, 0);
          onSettled?.();
          return;
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    },
    [applyVisualPosition, prefersReducedMotion],
  );

  // Sync physical origin when `value` changes externally (let CSS linear() spring handle click/keyboard transitions)
  useEffect(() => {
    pendingValueRef.current = value;
    if (!draggingRef.current && !springDriven) {
      targetPctRef.current = settledPct;
      springStateRef.current = { pos: settledPct, vel: 0 };
      if (shellRef.current) {
        shellRef.current.style.transform = 'translate3d(0px, 0, 0)';
      }
      if (knobCoreRef.current) {
        knobCoreRef.current.style.transform = 'translate3d(0, -50%, 0) scale(1, 1)';
      }
    }
  }, [value, settledPct, springDriven]);

  useEffect(() => {
    return () => {
      detachWindowDragListeners();
      stopSpringLoop();
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
      }
    };
  }, [detachWindowDragListeners, stopSpringLoop]);

  const resolveNearestAllowed = useCallback(
    (ratio: number): { option: EffortStopOption<T>; idx: number } | undefined => {
      const clamped = Math.max(0, Math.min(1, ratio));
      const targetIdx = Math.round(clamped * (list.length - 1));
      let chosenIdx = targetIdx;
      if (!list[chosenIdx] || !isStopAllowed(list[chosenIdx].value)) {
        let bestDist = Infinity;
        chosenIdx = -1;
        for (let i = 0; i < list.length; i++) {
          if (!isStopAllowed(list[i].value)) continue;
          const dist = Math.abs(i - targetIdx);
          if (dist < bestDist) {
            bestDist = dist;
            chosenIdx = i;
          }
        }
      }
      if (chosenIdx < 0 || !list[chosenIdx]) return undefined;
      return { option: list[chosenIdx], idx: chosenIdx };
    },
    [isStopAllowed, list],
  );

  const handleDragClientX = useCallback(
    (clientX: number, commitImmediately: boolean) => {
      if (disabled || list.length <= 1) return;
      const rect = trackRectRef.current ?? trackRef.current?.getBoundingClientRect() ?? null;
      if (!rect || rect.width <= 0) return;

      const travelWidth = Math.max(1, rect.width - thumbSizePx);
      const rawRatio = (clientX - (rect.left + thumbSizePx / 2)) / travelWidth;
      const magnetic = applyMagneticDetentRatio(rawRatio, list.length, 0.58);
      targetPctRef.current = magnetic.visualRatio * 100;

      startSpringLoop();

      const resolved = resolveNearestAllowed(rawRatio);
      if (resolved && resolved.option.value !== pendingValueRef.current) {
        pendingValueRef.current = resolved.option.value;
        onChange(resolved.option.value);
        triggerDetentFeedback(resolved.idx);
      } else if (commitImmediately && resolved && resolved.option.value !== value) {
        pendingValueRef.current = resolved.option.value;
        onChange(resolved.option.value);
        triggerDetentFeedback(resolved.idx);
      }
    },
    [disabled, list.length, onChange, resolveNearestAllowed, startSpringLoop, thumbSizePx, triggerDetentFeedback, value],
  );

  const finishPointerDrag = useCallback(
    (clientX?: number) => {
      detachWindowDragListeners();
      if (!draggingRef.current) return;
      if (typeof clientX === 'number') {
        handleDragClientX(clientX, true);
      }
      draggingRef.current = false;
      activePointerIdRef.current = null;
      trackRectRef.current = null;
      setIsDragging(false);

      const committedIdx = Math.max(
        0,
        list.findIndex((item) => item.value === pendingValueRef.current),
      );
      const nextSettledPct = list.length > 1 ? (committedIdx / (list.length - 1)) * 100 : 0;
      targetPctRef.current = nextSettledPct;
      startSpringLoop();
    },
    [detachWindowDragListeners, handleDragClientX, list, startSpringLoop],
  );

  handleDragClientXRef.current = handleDragClientX;
  finishPointerDragRef.current = finishPointerDrag;

  const stepDirection = (dir: -1 | 1) => {
    for (let i = activeIdx + dir; i >= 0 && i < list.length; i += dir) {
      if (isStopAllowed(list[i].value)) {
        detachWindowDragListeners();
        draggingRef.current = false;
        activePointerIdRef.current = null;
        setIsDragging(false);
        setKeyboardStep(true);
        stopSpringLoop();
        setSpringDriven(false);
        onChange(list[i].value);
        triggerDetentFeedback(i);
        window.setTimeout(() => setKeyboardStep(false), 160);
        return;
      }
    }
  };

  // Tiered inside-track starfield: strictly ZERO below Medium (activeIdx < 3), denser & faster across Medium/High/Max
  const meteorTier = resolveMeteorTier(activeIdx, list.length, disabled);
  const meteorCfg = getMeteorTierConfig(meteorTier);
  const stars = useMemo(
    () => generateMeteorParticles(meteorCfg.starCount, 1, meteorTier),
    [meteorCfg.starCount, meteorTier],
  );

  const starsActive = meteorTier >= 1;
  const isMaxStop = !disabled && list.length > 1 && activeIdx === list.length - 1;
  const gradientBg = STOP_GRADIENT_VARS[Math.min(STOP_GRADIENT_VARS.length - 1, Math.max(0, activeIdx))];

  const knobGlowShadow = disabled
    ? 'none'
    : meteorTier >= 3
      ? '0 0 0 1px rgba(148, 163, 184, 0.34), 0 2px 6px rgba(15, 23, 42, 0.14), 0 0 8px rgba(139, 92, 246, 0.28)'
      : meteorTier === 2
        ? '0 0 0 1px rgba(148, 163, 184, 0.34), 0 2px 5px rgba(15, 23, 42, 0.13), 0 0 6px rgba(99, 102, 241, 0.22)'
        : '0 0 0 1px rgba(148, 163, 184, 0.34), 0 2px 4px rgba(15, 23, 42, 0.12)';

  return (
    <div
      data-testid={testId}
      data-meteor-tier={meteorTier}
      className={cn(
        'select-none space-y-1.5',
        disabled && 'opacity-55',
        className,
      )}
    >
      {/* Centered Hero Badge + Model Label + Plain-Chinese Speed/Quota Hint */}
      {!hideHeader && (
        <div className="flex flex-col items-center text-center space-y-0.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border-strong/75 bg-surface-subtle/80 px-2.5 py-0.5 text-xs shadow-xs">
            <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
            <span className="font-semibold text-foreground">
              {isEn ? activeMeta.labelEn : activeMeta.labelZh}
            </span>
            {modelLabel && (
              <span className="max-w-[140px] truncate font-mono text-[10px] text-muted-foreground">
                · {modelLabel}
              </span>
            )}
          </div>
          {!compact && (
            <span className="text-[11px] text-muted-foreground">
              {isEn ? activeMeta.descEn : activeMeta.descZh}
            </span>
          )}
        </div>
      )}

      {/* Compact inline speed/quota hint when header is hidden in switcher */}
      {hideHeader && (
        <div className="flex items-center justify-between gap-2 text-[10.5px]">
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            <Sparkles className="h-3 w-3 text-primary" strokeWidth={1.75} />
            <span>{isEn ? activeMeta.labelEn : activeMeta.labelZh}</span>
          </span>
          <span className="truncate text-muted-foreground">
            {isEn ? activeMeta.descEn : activeMeta.descZh}
          </span>
        </div>
      )}

      {/* Invisible Expanded Touch Hit-Area (py-2 -my-2 / coarse-pointer min-h-[44px]; visual track stays exact 30px / 25px) */}
      <div
        data-testid={testId ? `${testId}-hit-area` : undefined}
        onPointerDown={(e) => {
          if (disabled || draggingRef.current) return;
          draggingRef.current = true;
          activePointerIdRef.current = e.pointerId;
          setIsDragging(true);
          setKeyboardStep(false);
          trackRectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
          springStateRef.current = { pos: settledPct, vel: 0 };
          try {
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          } catch {
            // Synthetic or non-capturable pointer events fall back cleanly to window listeners
          }
          if (typeof window !== 'undefined') {
            window.addEventListener('pointermove', onWindowPointerMove);
            window.addEventListener('pointerup', onWindowPointerUp);
            window.addEventListener('pointercancel', onWindowPointerCancel);
            window.addEventListener('blur', onWindowBlur);
          }
          handleDragClientX(e.clientX, true);
        }}
        onLostPointerCapture={() => {
          // Keep drag alive via window listeners if pointer merely exited bounds
        }}
        className={cn(
          'relative flex w-full items-center py-2 -my-2 touch-none [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:-my-2.5',
          disabled ? 'cursor-not-allowed' : isDragging ? 'cursor-grabbing' : 'cursor-pointer',
        )}
      >
        {/* Unified Overdrag Shell containing Track + Flush Full-Height Knob */}
        <div
          ref={shellRef}
          data-dragging={isDragging ? 'true' : 'false'}
          className={cn('sk-codex-slider-shell relative w-full', trackHeightClass)}
        >
          {/* Codex Full-Width Night-Sky Capsule Track (zero border inset so fill height === knob diameter === 30px/25px) */}
          <div
            ref={trackRef}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
            aria-valuemin={0}
            aria-valuemax={list.length - 1}
            aria-valuenow={activeIdx}
            aria-valuetext={isEn ? activeMeta.labelEn : activeMeta.labelZh}
            data-dragging={isDragging ? 'true' : 'false'}
            data-meteor-tier={meteorTier}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                stepDirection(1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                stepDirection(-1);
              }
            }}
            className={cn(
              'sk-codex-slider-track relative h-full w-full overflow-hidden rounded-full bg-surface-subtle/90 ring-1 ring-inset ring-border-strong/70 shadow-inner touch-none',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              disabled ? 'cursor-not-allowed' : isDragging ? 'cursor-grabbing' : 'cursor-pointer',
            )}
          >
            {/* Full-Width Translated Night-Sky Fill: right semicircular cap center aligns 100% with knob center & active tick */}
            <div
              ref={fillRef}
              className="sk-codex-slider-fill"
              data-dragging={isDragging ? 'true' : 'false'}
              data-spring-driven={springDriven ? 'true' : 'false'}
              data-keyboard-step={keyboardStep ? 'true' : 'false'}
              style={{
                ...(isDragging || springDriven
                  ? {}
                  : {
                      transform: buildAlignedFillTransform(settledPct, thumbSizePx),
                      opacity: settledPct <= 0.35 ? 0 : 1,
                    }),
                background: gradientBg,
              }}
            >
              {/* Cosmic Nebula Depth Veil (only active at Medium/High/Max) */}
              {meteorTier >= 1 && (
                <div
                  className="sk-codex-nebula-veil"
                  data-active="true"
                  style={{ opacity: meteorCfg.nebulaOpacity }}
                />
              )}

              {/* Static Pure-CSS Radial-Gradient Twinkling Backdrop Stars (strictly behind knob, zero data: URI) */}
              <div
                className="sk-codex-slider-stars pointer-events-none absolute top-0 bottom-0 left-0"
                style={{ right: thumbSizePx }}
                data-active={starsActive ? 'true' : 'false'}
              />

              {/* Inside-Track Circular Starfield Stream (strictly behind the white knob; ZERO below Medium) */}
              {stars.length > 0 && (
                <div
                  aria-hidden="true"
                  data-testid={testId ? `${testId}-stars` : undefined}
                  className="sk-codex-star-layer"
                  style={{ right: thumbSizePx }}
                >
                  {stars.map((p) => {
                    const durSec = Number((meteorCfg.baseDurationSec / p.speedFactor).toFixed(2));
                    const delaySec = Number((-p.delayFrac * durSec).toFixed(2));
                    return (
                      <span
                        key={`s-${meteorTier}-${p.id}`}
                        className="sk-codex-star-dot"
                        data-variant={p.variant}
                        data-hero={p.heroStar ? 'true' : 'false'}
                        style={
                          {
                            top: `${p.yPct}%`,
                            right: `${p.startOffsetPct}%`,
                            width: `${p.sizePx}px`,
                            height: `${p.sizePx}px`,
                            '--sk-p-dur': `${durSec}s`,
                            '--sk-p-delay': `${delaySec}s`,
                            '--sk-p-alpha': String(p.opacity),
                            '--sk-star-travel': `${compact ? 210 : 340}px`,
                          } as React.CSSProperties
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Subtle Stop Ticks + Detent Snap Ping (centered on exact knob centers [R .. W - R]) */}
            <div
              className="pointer-events-none absolute inset-y-0 flex items-center justify-between"
              style={{ left: thumbSizePx / 2, right: thumbSizePx / 2 }}
            >
              {list.map((opt, idx) => {
                const allowed = isStopAllowed(opt.value);
                const behindKnob = idx < activeIdx;
                const atKnob = idx === activeIdx;
                const isSnappedHere = snapEvent?.idx === idx;
                const hideInPureStarfield = isMaxStop && behindKnob;
                return (
                  <span key={opt.value || 'default'} className="relative flex items-center justify-center">
                    <span
                      data-tick-state={hideInPureStarfield ? 'hidden-max' : behindKnob ? 'behind' : atKnob ? 'active' : 'ahead'}
                      className={cn(
                        tickSizeClass,
                        'rounded-full transition-[opacity,transform,background-color] duration-200',
                        hideInPureStarfield
                          ? 'bg-white/30 opacity-0 scale-75'
                          : !allowed
                            ? 'bg-muted-foreground/25 opacity-40'
                            : behindKnob
                              ? 'bg-white/30'
                              : atKnob
                                ? 'bg-white/30 opacity-0'
                                : 'bg-muted-foreground/40',
                      )}
                    />
                    {isSnappedHere && (
                      <span
                        key={`ping-${snapEvent.seq}`}
                        className="sk-codex-detent-ripple"
                      />
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Flush Full-Height Pure White Circular Knob (same exact height & radius as capsule, zero top/bottom/end gap) */}
          <div
            className="pointer-events-none absolute inset-y-0"
            style={{
              left: 0,
              right: thumbSizePx,
            }}
          >
            <div
              ref={knobRailRef}
              className="sk-codex-slider-knob-rail"
              data-dragging={isDragging ? 'true' : 'false'}
              data-spring-driven={springDriven ? 'true' : 'false'}
              data-keyboard-step={keyboardStep ? 'true' : 'false'}
              style={
                isDragging || springDriven
                  ? undefined
                  : { transform: `translate3d(${settledPct}%, 0, 0)` }
              }
            >
              <span
                ref={knobCoreRef}
                data-dragging={isDragging ? 'true' : 'false'}
                data-snapping={snapEvent ? 'true' : 'false'}
                style={{
                  width: thumbSizePx,
                  height: thumbSizePx,
                  boxShadow: knobGlowShadow,
                }}
                className="sk-codex-knob-core absolute top-1/2 left-0 rounded-full bg-white"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Clickable Stop Labels */}
      <div
        role="radiogroup"
        aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
        className="mt-1.5 grid grid-cols-6 gap-0.5 text-center"
      >
        {list.map((opt, idx) => {
          const allowed = isStopAllowed(opt.value);
          const selected = !disabled && idx === activeIdx;
          return (
            <button
              key={opt.value || 'default'}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!allowed}
              data-testid={stopTestIdPrefix ? `${stopTestIdPrefix}-${opt.value}` : undefined}
              onClick={() => {
                if (!allowed || opt.value === value) return;
                detachWindowDragListeners();
                draggingRef.current = false;
                activePointerIdRef.current = null;
                setIsDragging(false);
                setKeyboardStep(false);
                stopSpringLoop();
                setSpringDriven(false);
                onChange(opt.value);
                triggerDetentFeedback(idx);
              }}
              className={cn(
                'h-5 rounded-md border text-[10px] font-medium transition-[background-color,border-color,color,transform] duration-150 truncate px-0.5 active:scale-[0.96]',
                'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'border-primary bg-primary-soft/75 text-foreground font-semibold'
                  : allowed
                    ? 'border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer'
                    : 'border-transparent text-muted-foreground/40 cursor-not-allowed',
              )}
            >
              {isEn ? opt.labelEn : opt.labelZh}
            </button>
          );
        })}
      </div>
    </div>
  );
}
