import { useMemo } from 'react';
import type * as React from 'react';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { cn } from '@/lib/utils';

export interface SegmentedControlItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  title?: string;
  disabled?: boolean;
  'data-testid'?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  /** Strictly 2-4 mutually exclusive compact view/mode options. */
  items: readonly SegmentedControlItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  /** Defaults to `'radiogroup'`; pass `'tablist'` when controlling a `tabpanel` (e.g. ConceptGraph). */
  role?: 'radiogroup' | 'tablist';
  size?: 'xs' | 'sm';
  className?: string;
  'data-testid'?: string;
}

/**
 * Contract C10 compact 2-4 item segmented mode switcher.
 * Strictly reserved for mutually exclusive view/mode switches — never for dialog tabs or multi-facet filters.
 */
export function SegmentedControl<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  role = 'radiogroup',
  size = 'sm',
  className,
  'data-testid': testId,
}: SegmentedControlProps<T>) {
  const rovingEntries = useMemo(
    () => items.map((item) => ({ id: item.id, disabled: item.disabled })),
    [items],
  );

  const { registerItemRef, getTabIndex, handleKeyDown } = useRovingTabs({
    items: rovingEntries,
    activeId: value,
    onSelect: onChange,
  });

  const isTablist = role === 'tablist';

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      aria-orientation={isTablist ? 'horizontal' : undefined}
      data-testid={testId}
      className={cn(
        'inline-flex shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5',
        size === 'xs' ? 'h-7' : 'h-8',
        className,
      )}
    >
      {items.map((item) => {
        const selected = item.id === value;
        const disabled = Boolean(item.disabled);
        return (
          <button
            key={item.id}
            ref={registerItemRef(item.id)}
            type="button"
            role={isTablist ? 'tab' : 'radio'}
            aria-selected={isTablist ? selected : undefined}
            aria-checked={isTablist ? undefined : selected}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            tabIndex={getTabIndex(item.id, disabled)}
            title={item.title}
            data-testid={item['data-testid']}
            data-state={selected ? 'active' : 'inactive'}
            onKeyDown={(e) => handleKeyDown(e, item.id)}
            onClick={() => {
              if (!disabled && item.id !== value) {
                onChange(item.id);
              }
            }}
            className={cn(
              'inline-flex h-full items-center justify-center gap-1 rounded-md whitespace-nowrap transition-colors select-none',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              size === 'xs' ? 'px-2 text-[11px]' : 'px-2.5 text-xs',
              disabled
                ? 'cursor-not-allowed text-muted-foreground/45 opacity-60'
                : selected
                  ? 'bg-surface font-semibold text-foreground shadow-xs cursor-pointer'
                  : 'text-muted-foreground hover:text-foreground cursor-pointer',
            )}
          >
            {item.icon ? (
              <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                {item.icon}
              </span>
            ) : null}
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && item.badge !== null ? (
              <span className="inline-flex shrink-0 items-center">{item.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
