import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import { cn } from '@/lib/utils';
import { HoverMarqueeText } from './hover-marquee-text';

export interface UnifiedSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  group?: string;
  title?: string;
}

export type UnifiedSelectSize = '2xs' | 'xs' | 'sm' | 'md';

export interface UnifiedSelectProps<T extends string = string> {
  value: T;
  onChange: (next: T) => void;
  options: readonly UnifiedSelectOption<T>[];
  size?: UnifiedSelectSize;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  title?: string;
  disabled?: boolean;
  /** Optional leading linear icon rendered inside the trigger button on the left. */
  leadingIcon?: React.ReactNode;
  /** Enable smooth horizontal hover marquee when the selected label overflows the trigger. */
  hoverMarquee?: boolean;
  /** Allow option labels inside the dropdown menu to wrap across lines instead of truncating. */
  wrapOptionLabels?: boolean;
  align?: 'start' | 'end';
  minPopoverWidth?: number;
  preferredPopoverWidth?: number;
  maxPopoverHeight?: number;
  renderTriggerValue?: (
    selected: UnifiedSelectOption<T> | undefined,
    hovered: boolean,
  ) => React.ReactNode;
  renderOption?: (option: UnifiedSelectOption<T>, selected: boolean) => React.ReactNode;
  className?: string;
  triggerClassName?: string;
  popoverClassName?: string;
  'data-testid'?: string;
}

const TRIGGER_SIZE_CLASSES: Record<UnifiedSelectSize, string> = {
  '2xs': 'h-6 gap-1 px-2 text-[10.5px] rounded-md',
  xs: 'h-7 gap-1.5 px-2 text-[11.5px] rounded-md',
  sm: 'h-8 gap-1.5 px-2.5 text-xs rounded-lg',
  md: 'h-9 gap-2 px-3 text-xs sm:text-sm rounded-lg',
};

const CHEVRON_SIZE_CLASSES: Record<UnifiedSelectSize, string> = {
  '2xs': 'h-3 w-3',
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

/**
 * Contract C10 shared single-select dropdown primitive.
 * Renders a consistent, Paper-and-Ink branded listbox in a `document.body` Portal at
 * `--z-nested-popover` (48), integrating with `PopoverOwnerContext` and LIFO `Escape` so
 * nested selects inside filters/modals never clip or dismiss parent overlays.
 */
export function UnifiedSelect<T extends string = string>({
  value,
  onChange,
  options,
  size = 'sm',
  placeholder,
  ariaLabel,
  id,
  title,
  disabled = false,
  leadingIcon,
  hoverMarquee = false,
  wrapOptionLabels = false,
  align = 'start',
  minPopoverWidth = 148,
  preferredPopoverWidth,
  maxPopoverHeight = 320,
  renderTriggerValue,
  renderOption,
  className,
  triggerClassName,
  popoverClassName,
  'data-testid': testId,
}: UnifiedSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [triggerWidth, setTriggerWidth] = useState<number>(minPopoverWidth);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const reactId = useId();
  const listboxId = `${reactId}-listbox`;
  const layerId = testId ? `select:${testId}:${reactId}` : `select:${reactId}`;

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const findNextEnabledIndex = useCallback(
    (start: number, delta: 1 | -1): number => {
      if (options.length === 0) return -1;
      for (let step = 0; step < options.length; step += 1) {
        const idx = (start + delta * step + options.length) % options.length;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    if (triggerRef.current) {
      setTriggerWidth(Math.ceil(triggerRef.current.getBoundingClientRect().width));
    }
    const initIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : findNextEnabledIndex(0, 1);
    setActiveIndex(initIdx);
    setOpen(true);
  }, [disabled, findNextEnabledIndex, options, selectedIndex]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setActiveIndex(-1);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const computedPreferredWidth = preferredPopoverWidth ?? Math.max(minPopoverWidth, triggerWidth);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open,
    onOpenChange: (next) => {
      if (!next) closeMenu(false);
    },
    layerId,
    anchorRef: triggerRef,
    preferredWidth: computedPreferredWidth,
    minWidth: Math.min(minPopoverWidth, computedPreferredWidth),
    maxHeightCap: maxPopoverHeight,
    estimatedHeight: Math.min(maxPopoverHeight, Math.max(88, options.length * 36 + 16)),
    align,
    offset: 5,
    margin: 10,
  });

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const commitIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    if (opt.value !== value) {
      onChange(opt.value);
    }
    closeMenu(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((cur) => findNextEnabledIndex(cur < 0 ? 0 : cur + 1, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((cur) =>
        findNextEnabledIndex(cur < 0 ? options.length - 1 : cur - 1, -1),
      );
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(findNextEnabledIndex(0, 1));
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(findNextEnabledIndex(options.length - 1, -1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIndex >= 0) commitIndex(activeIndex);
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  // Group options lazily while preserving canonical flat index for keyboard navigation
  const groupedSections = useMemo(() => {
    const hasGroups = options.some((o) => Boolean(o.group));
    if (!hasGroups) {
      return [{ group: undefined as string | undefined, items: options.map((opt, idx) => ({ opt, idx })) }];
    }
    const order: string[] = [];
    const map = new Map<string, Array<{ opt: UnifiedSelectOption<T>; idx: number }>>();
    options.forEach((opt, idx) => {
      const key = opt.group ?? '';
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key)!.push({ opt, idx });
    });
    return order.map((key) => ({
      group: key || undefined,
      items: map.get(key)!,
    }));
  }, [options]);

  const resolvedTitle = title ?? selectedOption?.title ?? selectedOption?.label;

  return (
    <div className={cn('relative inline-flex max-w-full min-w-0', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        title={hoverMarquee ? undefined : resolvedTitle}
        data-testid={testId}
        data-state={open ? 'open' : 'closed'}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={() => {
          if (open) closeMenu(false);
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'inline-flex w-full min-w-0 items-center justify-between border border-border bg-surface text-left font-normal text-foreground transition-colors',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          disabled
            ? 'cursor-not-allowed bg-surface-subtle text-muted-foreground opacity-55'
            : open
              ? 'cursor-pointer border-primary/70 bg-surface ring-2 ring-primary/15'
              : 'cursor-pointer hover:border-border-strong hover:bg-surface-subtle/60',
          TRIGGER_SIZE_CLASSES[size],
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {leadingIcon ? (
            <span
              className="inline-flex shrink-0 items-center text-muted-foreground"
              aria-hidden="true"
            >
              {leadingIcon}
            </span>
          ) : null}
          {renderTriggerValue ? (
            renderTriggerValue(selectedOption, hovered || open)
          ) : (
            <>
              {selectedOption?.icon ? (
                <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                  {selectedOption.icon}
                </span>
              ) : null}
              {hoverMarquee && selectedOption ? (
                <HoverMarqueeText
                  text={selectedOption.label}
                  active={hovered && !open}
                />
              ) : (
                <span
                  className={cn(
                    'truncate',
                    !selectedOption && 'text-muted-foreground',
                  )}
                >
                  {selectedOption?.label ?? placeholder ?? ''}
                </span>
              )}
            </>
          )}
        </span>
        <ChevronDown
          className={cn(
            'shrink-0 text-muted-foreground transition-transform duration-150',
            CHEVRON_SIZE_CLASSES[size],
            open && 'rotate-180 text-primary',
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            data-testid={testId ? `${testId}-listbox` : undefined}
            data-sk-popover="true"
            data-sk-nested-popover="true"
            onKeyDown={handleKeyDown}
            style={{
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className={cn(
              'no-print fixed z-[var(--z-nested-popover)] flex flex-col overflow-hidden rounded-xl border border-border-strong/85 bg-surface/98 p-1 text-foreground shadow-xl backdrop-blur-xs',
              popoverClassName,
            )}
          >
            <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane space-y-0.5">
              {groupedSections.map((sec, secIdx) => (
                <div key={sec.group ?? `sec-${secIdx}`} className="space-y-0.5">
                  {sec.group ? (
                    <div
                      className={cn(
                        'px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground',
                        secIdx > 0 && 'mt-1 border-t border-border/75 pt-2',
                      )}
                    >
                      {sec.group}
                    </div>
                  ) : null}
                  {sec.items.map(({ opt, idx }) => {
                    const isSelected = opt.value === value;
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${listboxId}-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={opt.disabled || undefined}
                        disabled={opt.disabled}
                        title={opt.title}
                        onMouseEnter={() => {
                          if (!opt.disabled) setActiveIndex(idx);
                        }}
                        onClick={() => commitIndex(idx)}
                        className={cn(
                          'flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                          opt.disabled
                            ? 'cursor-not-allowed text-muted-foreground/45 opacity-60'
                            : isSelected
                              ? 'cursor-pointer bg-primary-soft/65 font-medium text-primary'
                              : isActive
                                ? 'cursor-pointer bg-surface-subtle text-foreground'
                                : 'cursor-pointer text-foreground/90 hover:bg-surface-subtle',
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          {renderOption ? (
                            renderOption(opt, isSelected)
                          ) : (
                            <span className="flex items-start gap-2 min-w-0">
                              {opt.icon ? (
                                <span
                                  className="mt-0.5 inline-flex shrink-0 items-center"
                                  aria-hidden="true"
                                >
                                  {opt.icon}
                                </span>
                              ) : null}
                              <span className="min-w-0 flex-1">
                                <span
                                  className={cn(
                                    'block leading-snug',
                                    wrapOptionLabels ? 'whitespace-normal break-words' : 'truncate',
                                  )}
                                >
                                  {opt.label}
                                </span>
                                {opt.description ? (
                                  <span className="mt-0.5 block text-[10.5px] font-normal leading-snug text-muted-foreground">
                                    {opt.description}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5">
                          {opt.badge ? (
                            <span className="rounded bg-surface-subtle px-1.5 py-0.2 font-mono text-[10px] font-normal text-muted-foreground tabular-nums">
                              {opt.badge}
                            </span>
                          ) : null}
                          <Check
                            className={cn(
                              'h-3.5 w-3.5 shrink-0 text-primary transition-opacity',
                              isSelected ? 'opacity-100' : 'opacity-0',
                            )}
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
