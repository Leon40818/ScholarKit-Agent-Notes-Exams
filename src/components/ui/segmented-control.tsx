import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

interface ThumbRect {
  left: number;
  width: number;
}

/**
 * Contract C10 compact 2-4 item segmented mode switcher with physical spring thumb.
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonMapRef = useRef<Map<T, HTMLButtonElement | null>>(new Map());
  const [thumb, setThumb] = useState<ThumbRect | null>(null);
  const [animateThumb, setAnimateThumb] = useState(false);
  const [pressing, setPressing] = useState(false);

  const measureActiveThumb = useCallback(() => {
    const activeBtn = buttonMapRef.current.get(value);
    if (!activeBtn) {
      setThumb(null);
      return;
    }
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width <= 0) {
      setThumb(null);
      return;
    }
    setThumb((prev) =>
      prev && prev.left === left && prev.width === width ? prev : { left, width },
    );
  }, [value]);

  // Measure synchronously before paint to eliminate initial-mount jump and subpixel top/bottom drift
  useLayoutEffect(() => {
    measureActiveThumb();
  }, [measureActiveThumb, items, size]);

  // Enable spring transition strictly after the first measured frame
  useEffect(() => {
    if (!thumb || animateThumb) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setAnimateThumb(true);
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      setAnimateThumb(true);
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [thumb, animateThumb]);

  // Keep thumb synced when container/button labels resize (fonts, i18n, badges, sidebar resize)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      measureActiveThumb();
    });
    observer.observe(container);
    for (const btn of buttonMapRef.current.values()) {
      if (btn) observer.observe(btn);
    }
    return () => {
      observer.disconnect();
    };
  }, [measureActiveThumb, items, size]);

  const isTablist = role === 'tablist';
  const hasMeasuredThumb = Boolean(thumb && thumb.width > 0);

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      aria-orientation={isTablist ? 'horizontal' : undefined}
      data-testid={testId}
      className={cn(
        'relative inline-flex shrink-0 items-stretch rounded-lg border border-border bg-surface-subtle p-[3px]',
        size === 'xs' ? 'h-7' : 'h-8',
        className,
      )}
    >
      {/* Physical spring sliding thumb — symmetric top/bottom 3px inset eliminates vertical gap drift */}
      {hasMeasuredThumb && thumb ? (
        <span
          aria-hidden="true"
          data-sk-segmented-thumb="true"
          style={{
            transform: `translate3d(${thumb.left}px, 0, 0)`,
            width: `${thumb.width}px`,
          }}
          className={cn(
            'pointer-events-none absolute top-[3px] bottom-[3px] left-0 z-0 will-change-[transform,width]',
            animateThumb &&
              'transition-[transform,width] duration-[280ms] ease-[cubic-bezier(0.22,1.15,0.36,1)] motion-reduce:transition-none',
          )}
        >
          <span
            className={cn(
              'block h-full w-full rounded-[6px] bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_0.5px_rgba(15,23,42,0.06)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.36),0_0_0_0.5px_rgba(255,255,255,0.08)]',
              'transition-transform duration-150 ease-out motion-reduce:transition-none',
              pressing ? 'scale-[0.985] motion-reduce:scale-100' : 'scale-100',
            )}
          />
        </span>
      ) : null}

      {items.map((item) => {
        const selected = item.id === value;
        const disabled = Boolean(item.disabled);
        const setRovingRef = registerItemRef(item.id);
        return (
          <button
            key={item.id}
            ref={(el) => {
              setRovingRef(el);
              if (el) buttonMapRef.current.set(item.id, el);
              else buttonMapRef.current.delete(item.id);
            }}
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
            onPointerDown={() => {
              if (!disabled) setPressing(true);
            }}
            onPointerUp={() => setPressing(false)}
            onPointerCancel={() => setPressing(false)}
            onPointerLeave={() => setPressing(false)}
            onClick={() => {
              setPressing(false);
              if (!disabled && item.id !== value) {
                onChange(item.id);
              }
            }}
            className={cn(
              'relative z-10 inline-flex items-center justify-center gap-1 rounded-[6px] bg-transparent whitespace-nowrap transition-colors duration-150 select-none',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              size === 'xs' ? 'px-2 text-[11px]' : 'px-2.5 text-xs',
              disabled
                ? 'cursor-not-allowed text-muted-foreground/45 opacity-60'
                : selected
                  ? cn(
                      'font-semibold text-foreground cursor-pointer',
                      !hasMeasuredThumb &&
                        'bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_0.5px_rgba(15,23,42,0.06)]',
                    )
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
