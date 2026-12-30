import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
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
  className?: string;
  testId?: string;
}

/**
 * Compact searchable multi-select popover replacing sprawling pill walls
 * (e.g. 13+ chapter buttons in FlashcardSession, Graph filters, Export filters, Ledger filters).
 */
export function SearchableMultiSelect({
  options,
  selectedIds,
  onChange,
  placeholder,
  allLabel,
  quickPresetLabel,
  quickPresetIds,
  className,
  testId,
}: SearchableMultiSelectProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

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

  return (
    <div ref={rootRef} className={cn('relative inline-block', className)} data-testid={testId}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId ? `${testId}-trigger` : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex h-8 max-w-[16rem] items-center justify-between gap-2 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer',
          selectedIds.length > 0
            ? 'border-primary/60 bg-primary-soft/45 font-medium text-foreground'
            : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
        )}
      >
        <span className="truncate">{triggerText}</span>
        <ChevronDown
          className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 z-50 mt-1.5 w-72 rounded-xl border border-border bg-surface/98 shadow-lg backdrop-blur-xs"
        >
          {/* Search Header */}
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder ?? (isEn ? 'Search units...' : '搜索章节或单元…')}
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border/70 bg-surface-subtle/50 px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChange(options.map((o) => o.id))}
                className="text-primary hover:underline cursor-pointer"
              >
                {isEn ? 'Select all' : '全选'}
              </button>
              {quickPresetIds && quickPresetIds.length > 0 && quickPresetLabel && (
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
              )}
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
          <div className="max-h-60 overflow-y-auto sk-scroll-pane p-1.5 space-y-0.5">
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
                        {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate">{opt.label}</div>
                        {opt.sublabel && (
                          <div className="truncate text-[10.5px] text-muted-foreground">
                            {opt.sublabel}
                          </div>
                        )}
                      </div>
                    </div>
                    {opt.count !== undefined && (
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        {opt.count}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
