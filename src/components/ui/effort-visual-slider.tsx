import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AiReasoningEffort } from '@/engine/ai-config';
import type { ThinkingDialLevel } from '@/engine/ai-thinking';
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

/** Progressive capsule gradients: Off -> Minimal Mint -> Low Sky -> Med Indigo -> High Blue-Violet -> Max Neon Blue-Violet */
const STOP_GRADIENTS: readonly string[] = [
  'linear-gradient(90deg, #94A3B8 0%, #64748B 100%)',
  'linear-gradient(90deg, #34D399 0%, #10B981 100%)',
  'linear-gradient(90deg, #38BDF8 0%, #0EA5E9 100%)',
  'linear-gradient(90deg, #3B82F6 0%, #6366F1 100%)',
  'linear-gradient(90deg, #4F46E5 0%, #7C3AED 100%)',
  'linear-gradient(90deg, #3B82F6 0%, #6366F1 45%, #8B5CF6 100%)',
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
 * Codex-style 100% compositor-only starry capsule thinking-effort slider (v4.8 V48-7).
 * - Zero layout thrashing: `transform: translate3d` + opacity layers + cached `trackRect` on `pointerdown`
 * - Zero inline `data:` URIs: static CSS radial-gradient stardust pseudo-elements in `tokens.css`
 * - +25% tactile track geometry (`30px` normal / `25px` compact) with invisible expanded touch hit-area (`>= 44px` on coarse pointers)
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
  const trackRef = useRef<HTMLDivElement | null>(null);
  const trackRectRef = useRef<DOMRect | null>(null);
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingValueRef = useRef<T>(value);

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

  const [dragPct, setDragPct] = useState<number | null>(null);
  const visualPct = dragPct !== null ? dragPct : settledPct;

  useEffect(() => {
    pendingValueRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const resolveNearestAllowed = useCallback(
    (ratio: number): EffortStopOption<T> | undefined => {
      const targetIdx = Math.round(ratio * (list.length - 1));
      let chosen: EffortStopOption<T> | undefined = list[targetIdx];
      if (!chosen || !isStopAllowed(chosen.value)) {
        let bestDist = Infinity;
        chosen = undefined;
        for (let i = 0; i < list.length; i++) {
          if (!isStopAllowed(list[i].value)) continue;
          const dist = Math.abs(i - targetIdx);
          if (dist < bestDist) {
            bestDist = dist;
            chosen = list[i];
          }
        }
      }
      return chosen;
    },
    [isStopAllowed, list],
  );

  const handleDragClientX = useCallback(
    (clientX: number, commitImmediately: boolean) => {
      if (disabled || list.length <= 1) return;
      const rect = trackRectRef.current ?? trackRef.current?.getBoundingClientRect() ?? null;
      if (!rect || rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const nextPct = ratio * 100;
      const chosen = resolveNearestAllowed(ratio);

      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (draggingRef.current) {
          setDragPct(nextPct);
        }
      });

      if (chosen && chosen.value !== pendingValueRef.current) {
        pendingValueRef.current = chosen.value;
        onChange(chosen.value);
      } else if (commitImmediately && chosen && chosen.value !== value) {
        pendingValueRef.current = chosen.value;
        onChange(chosen.value);
      }
    },
    [disabled, list.length, onChange, resolveNearestAllowed, value],
  );

  const stepDirection = (dir: -1 | 1) => {
    for (let i = activeIdx + dir; i >= 0 && i < list.length; i += dir) {
      if (isStopAllowed(list[i].value)) {
        onChange(list[i].value);
        return;
      }
    }
  };

  // Starfield activates at medium/high/max (index >= 3) when enabled
  const starsActive = !disabled && activeIdx >= 3;
  const highEnergyOpacity = disabled ? 0 : Math.max(0, Math.min(1, (activeIdx - 2) / 3));
  const gradientBg = STOP_GRADIENTS[Math.min(STOP_GRADIENTS.length - 1, Math.max(0, activeIdx))];

  const trackHeightClass = compact ? 'h-[25px]' : 'h-[30px]';
  const thumbSizePx = compact ? 19 : 22;
  const thumbPadPx = compact ? 3 : 4;
  const tickSizeClass = compact ? 'h-1 w-1' : 'h-1.5 w-1.5';

  return (
    <div
      data-testid={testId}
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
          if (disabled) return;
          draggingRef.current = true;
          trackRectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          handleDragClientX(e.clientX, true);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          handleDragClientX(e.clientX, false);
        }}
        onPointerUp={(e) => {
          if (draggingRef.current) {
            handleDragClientX(e.clientX, true);
          }
          draggingRef.current = false;
          trackRectRef.current = null;
          setDragPct(null);
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          trackRectRef.current = null;
          setDragPct(null);
        }}
        className={cn(
          'relative flex w-full items-center py-2 -my-2 touch-none [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:-my-2.5',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        {/* Codex Full-Width Starry Capsule Track (30px normal / 25px compact) */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
          aria-valuemin={0}
          aria-valuemax={list.length - 1}
          aria-valuenow={activeIdx}
          aria-valuetext={isEn ? activeMeta.labelEn : activeMeta.labelZh}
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
            'relative w-full overflow-hidden rounded-full border border-border-strong/75 bg-surface-subtle/90 shadow-inner touch-none',
            'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            trackHeightClass,
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          {/* Compositor-Only Translated Energy Fill Layer (translate3d, zero width animation) */}
          <div
            className="sk-codex-slider-fill"
            data-dragging={dragPct !== null ? 'true' : 'false'}
            style={{
              ['--sk-slider-pct' as string]: `${Math.max(12, visualPct)}%`,
              background: gradientBg,
            }}
          >
            {/* Secondary High-Energy Opacity Layer */}
            <div
              className="pointer-events-none absolute inset-0 transition-opacity duration-200"
              style={{
                opacity: highEnergyOpacity,
                background:
                  'linear-gradient(90deg, rgba(59,130,246,0.92) 0%, rgba(99,102,241,0.96) 50%, rgba(139,92,246,1) 100%)',
              }}
            />
            {/* Static Pure-CSS Radial-Gradient Stardust Layer (zero data: URI) */}
            <div
              className="sk-codex-slider-stars pointer-events-none absolute inset-0"
              data-active={starsActive ? 'true' : 'false'}
            />
          </div>

          {/* Subtle Stop Ticks */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-3">
            {list.map((opt, idx) => {
              const allowed = isStopAllowed(opt.value);
              const passed = idx <= activeIdx;
              return (
                <span
                  key={opt.value || 'default'}
                  className={cn(
                    tickSizeClass,
                    'rounded-full transition-opacity duration-150',
                    !allowed
                      ? 'bg-muted-foreground/25 opacity-40'
                      : passed
                        ? 'bg-white/75'
                        : 'bg-muted-foreground/35',
                  )}
                />
              );
            })}
          </div>

          {/* Pure White Tactile Knob (Positioned via compositor transform inside padded track) */}
          <div
            className="pointer-events-none absolute inset-y-0"
            style={{
              left: thumbPadPx,
              right: thumbPadPx + thumbSizePx,
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                transform: `translate3d(${visualPct}%, 0, 0)`,
                transition: dragPct !== null ? 'none' : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <span
                style={{
                  width: thumbSizePx,
                  height: thumbSizePx,
                  boxShadow: disabled
                    ? 'none'
                    : '0 2px 5px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(15, 23, 42, 0.08)',
                }}
                className="absolute top-1/2 left-0 -translate-y-1/2 rounded-full bg-white"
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
              onClick={() => allowed && onChange(opt.value)}
              className={cn(
                'h-5 rounded-md border text-[10px] font-medium transition-colors truncate px-0.5',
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
