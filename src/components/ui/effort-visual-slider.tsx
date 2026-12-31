import { useCallback, useRef } from 'react';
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
    descZh: '跟随模型默认思考深度',
    descEn: 'Follow model default',
    accentClass: 'bg-muted-foreground/70',
    glowStyle: 'none',
  },
  {
    value: 'minimal',
    labelZh: '极简',
    labelEn: 'Min',
    descZh: '几乎跳过思考，极速直出',
    descEn: 'Fastest direct answer',
    accentClass: 'bg-sem-ok',
    glowStyle: '0 0 8px color-mix(in oklch, var(--sem-ok) 35%, transparent)',
  },
  {
    value: 'low',
    labelZh: '轻量',
    labelEn: 'Low',
    descZh: '简短校验，兼顾速度',
    descEn: 'Quick sanity check',
    accentClass: 'bg-sem-l4',
    glowStyle: '0 0 10px color-mix(in oklch, var(--sem-l4) 40%, transparent)',
  },
  {
    value: 'medium',
    labelZh: '均衡',
    labelEn: 'Med',
    descZh: '常规解题与知识推理推荐',
    descEn: 'Balanced reasoning (recommended)',
    accentClass: 'bg-primary',
    glowStyle: '0 0 12px color-mix(in oklch, var(--primary) 45%, transparent)',
  },
  {
    value: 'high',
    labelZh: '深度',
    labelEn: 'High',
    descZh: '复杂证明、调度分析与多步推导',
    descEn: 'Deep multi-step reasoning',
    accentClass: 'bg-sem-warn',
    glowStyle: '0 0 14px color-mix(in oklch, var(--sem-warn) 50%, transparent)',
  },
  {
    value: 'max',
    labelZh: '极限',
    labelEn: 'Max',
    descZh: '最高推理预算，适合难题攻坚',
    descEn: 'Maximum reasoning budget',
    accentClass: 'bg-sem-core',
    glowStyle: '0 0 16px color-mix(in oklch, var(--sem-core) 55%, transparent)',
  },
] as const;

export const DIAL_LEVELS: readonly EffortStopOption<ThinkingDialLevel>[] = [
  {
    value: 'off',
    labelZh: '关闭',
    labelEn: 'Off',
    descZh: '跳过思考链，快速直答',
    descEn: 'Skip reasoning for instant reply',
    accentClass: 'bg-muted-foreground/70',
    glowStyle: 'none',
  },
  {
    value: 'minimal',
    labelZh: '极简',
    labelEn: 'Min',
    descZh: '轻触校验，超低延迟',
    descEn: 'Minimal check, low latency',
    accentClass: 'bg-sem-ok',
    glowStyle: '0 0 8px color-mix(in oklch, var(--sem-ok) 35%, transparent)',
  },
  {
    value: 'low',
    labelZh: '轻量',
    labelEn: 'Low',
    descZh: '简短步骤推导',
    descEn: 'Brief step-by-step check',
    accentClass: 'bg-sem-l4',
    glowStyle: '0 0 10px color-mix(in oklch, var(--sem-l4) 40%, transparent)',
  },
  {
    value: 'medium',
    labelZh: '均衡',
    labelEn: 'Med',
    descZh: '日常学习与解析推荐',
    descEn: 'Balanced depth (recommended)',
    accentClass: 'bg-primary',
    glowStyle: '0 0 12px color-mix(in oklch, var(--primary) 45%, transparent)',
  },
  {
    value: 'high',
    labelZh: '深度',
    labelEn: 'High',
    descZh: '难题深度推演与查错',
    descEn: 'Deep analytical reasoning',
    accentClass: 'bg-sem-warn',
    glowStyle: '0 0 14px color-mix(in oklch, var(--sem-warn) 50%, transparent)',
  },
  {
    value: 'max',
    labelZh: '极限',
    labelEn: 'Max',
    descZh: '最大思考预算攻坚',
    descEn: 'Maximum reasoning budget',
    accentClass: 'bg-sem-core',
    glowStyle: '0 0 16px color-mix(in oklch, var(--sem-core) 55%, transparent)',
  },
] as const;

export interface EffortVisualSliderProps<T extends string = AiReasoningEffort> {
  value: T;
  onChange: (next: T) => void;
  /** Optional custom stop list (defaults to 6-stop `EFFORT_LEVELS`). */
  stops?: readonly EffortStopOption<T>[];
  /** Optional subset of allowed values (e.g. model capability guard). */
  allowedValues?: readonly T[];
  /** Optional per-stop `data-testid` prefix (e.g. `ai-thinking-dial`). */
  stopTestIdPrefix?: string;
  hideHeader?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Codex / ACV tactile capsule thinking-effort slider (6 stops).
 * Supports direct stop clicking, smooth pointer dragging, keyboard arrows,
 * progressive Soft Ink energy glow, capability guards, and `prefers-reduced-motion` safety.
 */
export function EffortVisualSlider<T extends string = AiReasoningEffort>({
  value,
  onChange,
  stops,
  allowedValues,
  stopTestIdPrefix,
  hideHeader = false,
  disabled = false,
  compact = false,
  className,
  testId,
}: EffortVisualSliderProps<T>) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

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
  const pct = list.length > 1 ? (activeIdx / (list.length - 1)) * 100 : 0;

  const pickByClientX = useCallback(
    (clientX: number) => {
      if (disabled || !trackRef.current || list.length <= 1) return;
      const rect = trackRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetIdx = Math.round(ratio * (list.length - 1));
      // Snap to nearest allowed stop when capability guard restricts certain levels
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
      if (chosen && chosen.value !== value) {
        onChange(chosen.value);
      }
    },
    [disabled, isStopAllowed, list, onChange, value],
  );

  const stepDirection = (dir: -1 | 1) => {
    for (let i = activeIdx + dir; i >= 0 && i < list.length; i += dir) {
      if (isStopAllowed(list[i].value)) {
        onChange(list[i].value);
        return;
      }
    }
  };

  return (
    <div
      data-testid={testId}
      className={cn(
        'select-none space-y-1.5',
        disabled && 'opacity-55',
        className,
      )}
    >
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-foreground">
            {isEn ? 'Thinking Effort' : '思考强度'}
            <span className="ml-1.5 font-semibold text-primary">
              {isEn ? activeMeta.labelEn : activeMeta.labelZh}
            </span>
          </span>
          {!compact && (
            <span className="truncate text-[11px] text-muted-foreground">
              {isEn ? activeMeta.descEn : activeMeta.descZh}
            </span>
          )}
        </div>
      )}

      {/* Capsule Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
        aria-valuemin={0}
        aria-valuemax={list.length - 1}
        aria-valuenow={activeIdx}
        aria-valuetext={isEn ? activeMeta.labelEn : activeMeta.labelZh}
        onPointerDown={(e) => {
          if (disabled) return;
          draggingRef.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          pickByClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          pickByClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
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
          'relative flex items-center rounded-full border border-border bg-surface-subtle/85 px-2.5 touch-none',
          compact ? 'h-6' : 'h-7',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        <div className="relative h-1.5 w-full rounded-full bg-border/80">
          <div
            className={cn(
              'absolute left-0 top-0 h-full rounded-full motion-safe:transition-all motion-safe:duration-150',
              activeMeta.accentClass,
            )}
            style={{ width: `${pct}%` }}
          />
          {list.map((opt, idx) => {
            const stopPct = list.length > 1 ? (idx / (list.length - 1)) * 100 : 0;
            const passed = idx <= activeIdx;
            const allowed = isStopAllowed(opt.value);
            return (
              <span
                key={opt.value || 'default'}
                style={{ left: `${stopPct}%` }}
                className={cn(
                  'absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-surface',
                  !allowed
                    ? 'bg-border/60 opacity-45'
                    : passed
                      ? activeMeta.accentClass
                      : 'bg-border-strong/80',
                )}
              />
            );
          })}
          <span
            style={{
              left: `${pct}%`,
              boxShadow: disabled ? 'none' : activeMeta.glowStyle,
            }}
            className={cn(
              'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface motion-safe:transition-all motion-safe:duration-150',
              compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
              activeMeta.accentClass,
            )}
          />
        </div>
      </div>

      {/* Clickable Stop Labels */}
      <div
        role="radiogroup"
        aria-label={isEn ? 'Thinking effort level' : '思考强度档位'}
        className="grid grid-cols-6 gap-0.5 text-center"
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
                'h-6 rounded-md border text-[10.5px] font-medium transition-colors',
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
