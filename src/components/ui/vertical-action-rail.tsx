import React from 'react';
import { cn } from '@/lib/utils';

export interface VerticalActionRailItem {
  id: string;
  icon: React.ReactNode;
  label: string;
  title?: string;
  active?: boolean;
  activeClassName?: string;
  badgeCount?: number;
  disabled?: boolean;
  ariaExpanded?: boolean;
  ariaPressed?: boolean;
  testId?: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

export interface VerticalActionRailProps {
  items: readonly VerticalActionRailItem[];
  orientation?: 'vertical' | 'horizontal';
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * Shared minimalist linear action rail reused by Concept Cards (T6) and Flashcards (T8.1).
 * Automatically adapts between vertical right-edge rail and compact horizontal bottom strip.
 */
export function VerticalActionRail({
  items,
  orientation = 'vertical',
  ariaLabel,
  testId,
  className,
}: VerticalActionRailProps) {
  const isVertical = orientation === 'vertical';

  return (
    <div
      role="toolbar"
      aria-orientation={orientation}
      aria-label={ariaLabel}
      data-testid={testId}
      data-orientation={orientation}
      className={cn(
        'no-print flex items-center select-none max-w-full',
        isVertical
          ? 'flex-col gap-1 rounded-xl border border-border/75 bg-surface-subtle/45 p-1'
          : 'flex-row flex-wrap justify-around gap-1 rounded-xl border border-border/75 bg-surface-subtle/45 px-1.5 py-1',
        className,
      )}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-testid={item.testId}
          disabled={item.disabled}
          aria-label={item.title ?? item.label}
          aria-expanded={item.ariaExpanded}
          aria-pressed={item.ariaPressed ?? item.active}
          title={item.title ?? item.label}
          onClick={item.onClick}
          className={cn(
            'relative group inline-flex items-center justify-center rounded-lg transition-colors min-w-0',
            isVertical
              ? 'flex-col gap-0.5 w-11 py-1.5 px-1 text-[10px]'
              : 'flex-row gap-1 h-8 flex-1 min-w-[44px] px-1.5 text-[11px] whitespace-nowrap',
            item.disabled
              ? 'opacity-40 cursor-not-allowed'
              : 'cursor-pointer',
            item.active
              ? item.activeClassName ??
                'bg-primary-soft/80 text-primary font-semibold'
              : 'text-muted-foreground hover:bg-surface hover:text-foreground',
          )}
        >
          <span className="relative inline-flex items-center justify-center shrink-0">
            {item.icon}
            {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground font-mono text-[9px] font-semibold leading-none tabular-nums',
                  isVertical
                    ? 'absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1'
                    : 'ml-1 min-w-[16px] h-[16px] px-1',
                )}
              >
                {item.badgeCount > 99 ? '99+' : item.badgeCount}
              </span>
            )}
          </span>
          <span className="leading-none truncate max-w-full font-medium">
            {item.label}
          </span>
        </button>
      ))}
    </div>
  );
}
