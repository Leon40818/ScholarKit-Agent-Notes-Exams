import { useMemo } from 'react';
import type * as React from 'react';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { cn } from '@/lib/utils';

export interface UnderlineTabItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  title?: string;
  'data-testid'?: string;
  panelId?: string;
  tabId?: string;
}

export interface UnderlineTabsProps<T extends string = string> {
  items: readonly UnderlineTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  hideBottomBorder?: boolean;
  className?: string;
  'data-testid'?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-7 px-2 text-[11px] gap-1',
  sm: 'h-8 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3 text-xs sm:text-sm gap-1.5',
};

/**
 * Contract C10 shared underline tab primitive for primary/secondary view & dialog navigation.
 * Transparent background + hairline bottom rule + 2px primary bottom active indicator.
 */
export function UnderlineTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
  hideBottomBorder = false,
  className,
  'data-testid': testId,
}: UnderlineTabsProps<T>) {
  const rovingEntries = useMemo(
    () => items.map((item) => ({ id: item.id, disabled: item.disabled })),
    [items],
  );

  const { registerItemRef, getTabIndex, handleKeyDown } = useRovingTabs({
    items: rovingEntries,
    activeId: value,
    onSelect: onChange,
  });

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      data-testid={testId}
      className={cn(
        'flex items-center bg-transparent',
        !hideBottomBorder && 'border-b border-border',
        fullWidth ? 'w-full' : 'gap-1 overflow-x-auto',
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
            id={item.tabId}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={item.panelId}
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
              'relative inline-flex items-center justify-center rounded-t-md whitespace-nowrap transition-colors select-none',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              SIZE_CLASSES[size],
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0',
              disabled
                ? 'cursor-not-allowed text-muted-foreground/45 opacity-60'
                : selected
                  ? 'text-primary font-semibold cursor-pointer'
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
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-x-0 h-[2px] rounded-full transition-opacity duration-150',
                hideBottomBorder ? 'bottom-0' : '-bottom-px',
                selected ? 'bg-primary opacity-100' : 'opacity-0',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
