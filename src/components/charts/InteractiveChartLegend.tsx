import type React from 'react';
import { cn } from '@/lib/utils';

export type LegendIndicatorStyle =
  | 'square'
  | 'dot'
  | 'dashed-line'
  | 'solid-line'
  | 'diamond';

/**
 * Shared Tailwind utility class for smooth SVG/DOM hover micro-scale emphasis.
 * Strictly honors `prefers-reduced-motion: reduce`.
 */
export const SVG_MICRO_SCALE_CLASS =
  'transition-[transform,opacity,fill-opacity,stroke-width] duration-150 ease-out motion-reduce:!transform-none motion-reduce:transition-none';

/**
 * Pure multi-select toggle helper:
 * Empty selection means "show all"; clicking activates/deactivates a key additively.
 */
export function toggleMultiSelectKey<T>(selected: readonly T[], key: T): T[] {
  return selected.includes(key)
    ? selected.filter((item) => item !== key)
    : [...selected, key];
}

/**
 * Inline style helper for SVG bar/petal/node micro-scale emphasis.
 * Uses `transformBox: 'fill-box'` so scaling stays anchored on the graphic itself.
 */
export function getSvgMicroScaleStyle(
  emphasized: boolean,
  origin: 'center' | 'center bottom' | 'left center' = 'center bottom',
  scale = 1.04,
): React.CSSProperties {
  return {
    transformBox: 'fill-box',
    transformOrigin: origin,
    transform: emphasized ? `scale(${scale})` : 'scale(1)',
  };
}

export interface InteractiveChartLegendItemProps {
  label: string;
  count?: number | string;
  /**
   * - `series`: Multi-select category filter (empty selection = show all; active = highlighted).
   * - `reference`: Independent visibility toggle for reference lines/overlays (`active` = visible).
   */
  mode?: 'series' | 'reference';
  active?: boolean;
  /** Softens unselected series pills when at least one sibling series is actively filtered. */
  dimmed?: boolean;
  /** Bidirectional hover state triggered either by this chip or its corresponding chart graphic. */
  hovered?: boolean;
  indicator?: LegendIndicatorStyle;
  color: string;
  onToggle: () => void;
  onHoverChange?: (hovered: boolean) => void;
  size?: 'xs' | 'sm';
  testId?: string;
  title?: string;
  className?: string;
}

/**
 * System-wide interactive chart legend chip primitive.
 * Supports multi-select series filtering, independent reference-line visibility toggling,
 * and bidirectional hover micro-scale emphasis (`scale-[1.04]`, reduced-motion safe).
 */
export function InteractiveChartLegendItem({
  label,
  count,
  mode = 'series',
  active = false,
  dimmed = false,
  hovered = false,
  indicator = 'square',
  color,
  onToggle,
  onHoverChange,
  size = 'xs',
  testId,
  title,
  className,
}: InteractiveChartLegendItemProps) {
  const isRefHidden = mode === 'reference' && !active;
  const isSeriesSelected = mode === 'series' && active;

  const indicatorNode = (() => {
    switch (indicator) {
      case 'dot':
        return (
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full shrink-0 transition-transform duration-150"
            style={{ backgroundColor: color }}
          />
        );
      case 'dashed-line':
        return (
          <span
            aria-hidden="true"
            className="inline-block w-3.5 border-t-[1.75px] border-dashed shrink-0"
            style={{ borderColor: color }}
          />
        );
      case 'solid-line':
        return (
          <span
            aria-hidden="true"
            className="inline-block w-3.5 border-t-2 rounded-full shrink-0"
            style={{ borderColor: color }}
          />
        );
      case 'diamond':
        return (
          <span
            aria-hidden="true"
            className="h-2 w-2 rotate-45 border-[1.5px] bg-surface inline-block shrink-0"
            style={{ borderColor: color }}
          />
        );
      case 'square':
      default:
        return (
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-[2px] shrink-0 transition-transform duration-150"
            style={{ backgroundColor: color }}
          />
        );
    }
  })();

  return (
    <button
      type="button"
      data-testid={testId}
      data-legend-mode={mode}
      data-legend-active={active ? 'true' : 'false'}
      aria-pressed={active}
      title={title}
      onClick={onToggle}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      onFocus={() => onHoverChange?.(true)}
      onBlur={() => onHoverChange?.(false)}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium select-none cursor-pointer',
        'transition-[transform,opacity,background-color,border-color,color] duration-150 ease-out',
        'hover:scale-[1.04] active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
        size === 'xs' ? 'px-2 py-0.5 text-[10.5px] leading-tight' : 'px-2.5 py-1 text-[11px] leading-tight',
        hovered && 'scale-[1.04]',
        isSeriesSelected
          ? 'text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
          : isRefHidden
            ? 'border-border/60 bg-transparent text-muted-foreground/60 line-through opacity-60 hover:opacity-90'
            : dimmed
              ? 'border-border/60 bg-surface-subtle/30 text-muted-foreground/75 opacity-55 hover:opacity-100 hover:border-border-strong'
              : 'border-border/80 bg-surface-subtle/45 text-muted-foreground hover:text-foreground hover:border-border-strong',
        className,
      )}
      style={
        isSeriesSelected
          ? {
              borderColor: `color-mix(in srgb, ${color} 68%, var(--border))`,
              backgroundColor: `color-mix(in srgb, ${color} 13%, var(--surface))`,
            }
          : hovered && !isRefHidden
            ? {
                borderColor: `color-mix(in srgb, ${color} 55%, var(--border))`,
              }
            : undefined
      }
    >
      {indicatorNode}
      <span className="whitespace-nowrap">{label}</span>
      {count !== undefined && (
        <span
          className={cn(
            'font-mono text-[10px] tabular-nums',
            isSeriesSelected ? 'text-foreground/85 font-semibold' : 'text-muted-foreground/85',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export interface InteractiveChartLegendGroupProps {
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}

export function InteractiveChartLegendGroup({
  ariaLabel,
  className,
  children,
}: InteractiveChartLegendGroupProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('flex flex-wrap items-center gap-1.5', className)}
    >
      {children}
    </div>
  );
}
