import type * as React from 'react';
import { cn } from '@/lib/utils';

export interface DoubtTriangleFlagIconProps
  extends Omit<React.SVGProps<SVGSVGElement>, 'children'> {
  /** Whether the question is currently marked as Doubt (`标记存疑`). */
  active?: boolean;
  /** Stroke width matching ScholarKit's 1.75px linear icon system. */
  strokeWidth?: number;
}

/**
 * Shared active-state button surface style derived from ACV `--flag-red`
 * (translucent light-red tint + crisp border + foreground red).
 */
export const DOUBT_FLAG_ACTIVE_SURFACE_STYLE: React.CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--flag-red, var(--sem-core)) 11%, transparent)',
  borderColor: 'color-mix(in srgb, var(--flag-red, var(--sem-core)) 45%, transparent)',
  color: 'var(--flag-red, var(--sem-core))',
};

/**
 * ACV-adapted crisp 1.75px linear right-triangle Doubt Flag pennant icon.
 *
 * - Inactive: hollow outline using `currentColor` at 100% stroke opacity.
 * - Active: translucent light-red pennant fill (`--flag-red` with `--sk-doubt-flag-fill-alpha`:
 *   0.22 light / 0.28 dark) paired with a 100% opaque outline and pole for razor-sharp legibility
 *   across all light, dark, and tinted presets.
 */
export function DoubtTriangleFlagIcon({
  className,
  active = false,
  strokeWidth = 1.75,
  ...props
}: DoubtTriangleFlagIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-testid="doubt-triangle-flag-icon"
      data-active={active ? 'true' : 'false'}
      className={cn('h-4 w-4 shrink-0', className)}
      {...props}
    >
      <path
        d="M7 2.5L18.5 7.5L7 12.5Z"
        fill={active ? 'var(--flag-red, var(--sem-core))' : 'none'}
        style={
          active
            ? { fillOpacity: 'var(--sk-doubt-flag-fill-alpha, 0.24)' }
            : undefined
        }
        stroke="none"
      />
      <path
        d="M7 21.5V2.5L18.5 7.5L7 12.5"
        fill="none"
        stroke={active ? 'var(--flag-red, var(--sem-core))' : 'currentColor'}
        strokeOpacity={1}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
