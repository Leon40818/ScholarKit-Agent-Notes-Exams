import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import { cn } from '@/lib/utils';

export interface MultiSelectOption {
  id: string;
  label: string;
  sublabel?: string;
  count?: number;
  recommended?: boolean;
}

export interface SearchableMultiSelectProps {
  options: readonly MultiSelectOption[];
  selectedIds: readonly string[];
  onChange: (nextIds: string[]) => void;
  placeholder?: string;
  allLabel?: string;
  quickPresetLabel?: string;
  quickPresetIds?: readonly string[];
  align?: 'start' | 'end';
  /** Compact `h-7 text-[11px]` trigger sizing for single-row inline collapsed filter bars. */
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  triggerClassName?: string;
  className?: string;
  testId?: string;
}

/**
 * Compact searchable multi-select rendered via `document.body` Portal at `--z-nested-popover` (48).
 * Automatically registers with parent `PopoverOwnerContext` and the global LIFO Escape stack so
 * interacting with options inside `<UnifiedFilterPopover>` never triggers parent outside-click close.
 */
export function SearchableMultiSelect({
  options,
  selectedIds,
  onChange,
  placeholder,
  allLabel,
  quickPresetLabel,
  quickPresetIds,
  align = 'start',
  compact = false,
  disabled = false,
  ariaLabel,
  triggerClassName,
  className,
  testId,
}: SearchableMultiSelectProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const reactId = useId();
  const layerId = testId ? `multiselect:${testId}:${reactId}` : `multiselect:${reactId}`;

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
    }
  }, []);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open,
    onOpenChange: handleOpenChange,
    layerId,
    anchorRef: triggerRef,
    preferredWidth: 288,
    minWidth: 240,
    maxHeightCap: 340,
    estimatedHeight: 300,
    align,
    offset: 6,
    margin: 12,
  });

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const toggleOption = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const triggerText = useMemo(() => {
    if (selectedIds.length === 0) {
      return allLabel ?? (isEn ? 'All units' : '全部章节');
    }
    if (selectedIds.length === 1) {
      const hit = options.find((o) => o.id === selectedIds[0]);
      return hit?.label ?? selectedIds[0];
    }
    return isEn
      ? `${selectedIds.length} units selected`
      : `已选 ${selectedIds.length} 个章节`;
  }, [selectedIds, options, allLabel, isEn]);

  const listMaxHeight = Math.max(120, Math.min(240, position.maxHeight - 86));

  return (
    <div className={cn('relative inline-block', className)} data-testid={testId}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-compact={compact ? 'true' : undefined}
        data-testid={testId ? `${testId}-trigger` : undefined}
        onClick={() => {
          if (!disabled) {
            handleOpenChange(!open);
          }
        }}
        className={cn(
          'inline-flex items-center justify-between rounded-lg border transition-colors',
          compact
            ? 'h-7 max-w-[12.5rem] gap-1.5 px-2 text-[11px]'
            : 'h-8 max-w-[16rem] gap-2 px-2.5 text-xs',
          'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          disabled
            ? 'cursor-not-allowed opacity-55 border-border bg-surface-subtle text-muted-foreground'
            : selectedIds.length > 0
              ? 'cursor-pointer border-primary/60 bg-primary-soft/45 font-medium text-foreground'
              : 'cursor-pointer border-border bg-surface text-foreground hover:bg-surface-subtle',
          triggerClassName,
        )}
      >
        <span className="truncate">{triggerText}</span>
        <ChevronDown
          className={cn(
            'shrink-0 text-muted-foreground transition-transform',
            compact ? 'h-3 w-3' : 'h-3.5 w-3.5',
            open && 'rotate-180',
          )}
          strokeWidth={1.75}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-multiselectable="true"
            data-testid={testId ? `${testId}-popover` : undefined}
            data-sk-popover="true"
            data-sk-nested-popover="true"
            style={{
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className="no-print fixed z-[var(--z-nested-popover)] flex flex-col overflow-hidden rounded-xl border border-border-strong/80 bg-surface/98 text-foreground shadow-xl backdrop-blur-xs"
          >
            {/* Search Header */}
            <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder ?? (isEn ? 'Search units...' : '搜索章节或单元…')}
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={isEn ? 'Clear search' : '清空搜索'}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              ) : null}
            </div>

            {/* Quick Actions */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-border/70 bg-surface-subtle/50 px-2.5 py-1.5 text-[11px]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onChange(options.map((o) => o.id))}
                  className="text-primary hover:underline cursor-pointer"
                >
                  {isEn ? 'Select all' : '全选'}
                </button>
                {quickPresetIds && quickPresetIds.length > 0 && quickPresetLabel ? (
                  <>
                    <span className="text-border">·</span>
                    <button
                      type="button"
                      onClick={() => onChange([...quickPresetIds])}
                      className="text-sem-warn hover:underline cursor-pointer"
                    >
                      {quickPresetLabel}
                    </button>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => onChange([])}
                disabled={selectedIds.length === 0}
                className="text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
              >
                {isEn ? 'Reset (All)' : '恢复全部'}
              </button>
            </div>

            {/* Scrollable Option List */}
            <div
              style={{ maxHeight: listMaxHeight }}
              className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane p-1.5 space-y-0.5"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                  {isEn ? 'No matching units' : '没有匹配的章节'}
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const checked = selectedSet.has(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={checked}
                      onClick={() => toggleOption(opt.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                        checked
                          ? 'bg-primary-soft/55 text-foreground font-medium'
                          : 'text-foreground hover:bg-surface-subtle',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                            checked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border-strong bg-surface',
                          )}
                        >
                          {checked ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          {opt.sublabel ? (
                            <div className="truncate text-[10.5px] text-muted-foreground">
                              {opt.sublabel}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      {opt.count !== undefined ? (
                        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                          {opt.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
