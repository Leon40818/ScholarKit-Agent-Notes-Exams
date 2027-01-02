import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, Tag, X } from 'lucide-react';
import { getQuestionTagBadgeStyle } from '@/components/exam/QuestionTagPicker';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import {
  matchRegisteredQuestionTags,
  type QuestionTagLike,
} from '@/lib/question-tags';
import { cn } from '@/lib/utils';

export interface RegisteredTagOption extends QuestionTagLike {
  /** Optional item-scoped hit count inside the current view (e.g. wrong items matching this tag). */
  scopedCount?: number;
}

export interface QuestionTagFilterComboboxProps {
  /** Candidate course tags — entries with `usageCount <= 0` are strictly ignored. */
  tags: readonly RegisteredTagOption[];
  /** Currently selected registered tag IDs. */
  selectedTagIds: readonly string[];
  /** Fired whenever the selected tag ID list changes. */
  onChange: (nextTagIds: string[]) => void;
  locale?: UiLocale;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Anti-ghost searchable registered-tag combobox for `ErrorNotebook`.
 *
 * Guarantees:
 * - Populates strictly from registered tags with `usageCount > 0`, sorted descending by `usageCount`.
 * - Powered by `matchRegisteredQuestionTags` (Exact > Prefix > Substring > Ordered Subsequence > Damerau-Levenshtein).
 * - Pressing `Enter` selects the top matched registered tag and NEVER inserts an arbitrary unmatched ghost string.
 * - Integrates with `useStackedAnchoredPopover` so nested `Escape` closes this listbox before collapsing parent filter bars.
 */
export function QuestionTagFilterCombobox({
  tags,
  selectedTagIds,
  onChange,
  locale: localeProp,
  placeholder,
  emptyText,
  disabled = false,
  compact = false,
  ariaLabel,
  className,
  'data-testid': testId = 'question-tag-filter-combobox',
}: QuestionTagFilterComboboxProps) {
  const { locale: contextLocale } = useI18n();
  const locale = localeProp ?? contextLocale;
  const isEn = locale === 'en';

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [ghostBlockedHint, setGhostBlockedHint] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const reactId = useId();
  const listboxId = `question-tag-combobox-list-${reactId}`;
  const layerId = `question-tag-combobox:${testId}:${reactId}`;

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
      setActiveIndex(0);
      setGhostBlockedHint(false);
    }
  }, []);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open: !disabled && open,
    onOpenChange: handleOpenChange,
    layerId,
    anchorRef: triggerRef,
    preferredWidth: 312,
    minWidth: 256,
    maxHeightCap: 340,
    estimatedHeight: 296,
    align: 'start',
    offset: 6,
    margin: 12,
  });

  useEffect(() => {
    if (!open || disabled) return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, disabled]);

  const registeredTags = useMemo(
    () => tags.filter((tag) => Number.isFinite(tag.usageCount) && tag.usageCount > 0),
    [tags],
  );

  const tagById = useMemo(() => {
    const map = new Map<string, RegisteredTagOption>();
    for (const tag of tags) {
      map.set(tag.id, tag);
    }
    return map;
  }, [tags]);

  const matchedTags = useMemo(
    () => matchRegisteredQuestionTags(query, registeredTags),
    [query, registeredTags],
  );

  useEffect(() => {
    setActiveIndex(0);
    setGhostBlockedHint(false);
  }, [query, matchedTags.length]);

  const selectedSet = useMemo(() => new Set(selectedTagIds), [selectedTagIds]);

  const toggleTagId = useCallback(
    (tagId: string) => {
      if (selectedSet.has(tagId)) {
        onChange(selectedTagIds.filter((id) => id !== tagId));
      } else {
        onChange([...selectedTagIds, tagId]);
      }
    },
    [onChange, selectedSet, selectedTagIds],
  );

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (matchedTags.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % matchedTags.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (matchedTags.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + matchedTags.length) % matchedTags.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Anti-ghost contract: ONLY select a matched registered tag; never commit raw unmatched input.
      if (matchedTags.length === 0) {
        if (query.trim().length > 0) {
          setGhostBlockedHint(true);
        }
        return;
      }
      const target = matchedTags[Math.min(activeIndex, matchedTags.length - 1)];
      if (!target) return;
      const wasSelected = selectedSet.has(target.tag.id);
      toggleTagId(target.tag.id);
      if (!wasSelected && query.trim().length > 0) {
        setQuery('');
      }
    }
  };

  const selectedResolvedTags = useMemo(
    () =>
      selectedTagIds
        .map((id) => tagById.get(id))
        .filter((tag): tag is RegisteredTagOption => Boolean(tag)),
    [selectedTagIds, tagById],
  );

  const triggerLabel = useMemo(() => {
    if (selectedTagIds.length === 0) {
      if (registeredTags.length === 0) {
        return isEn ? 'No tags created yet' : '暂无已用标签';
      }
      return (
        placeholder ??
        (isEn ? 'Search registered tags...' : '按已注册标签搜索筛选…')
      );
    }
    if (selectedTagIds.length === 1) {
      const only = tagById.get(selectedTagIds[0]);
      return only ? only.label : isEn ? '1 tag selected' : '已选 1 个标签';
    }
    return isEn
      ? `${selectedTagIds.length} tags selected`
      : `已选 ${selectedTagIds.length} 个标签`;
  }, [isEn, placeholder, registeredTags.length, selectedTagIds, tagById]);

  const listMaxHeight = Math.max(120, Math.min(232, position.maxHeight - 92));
  const isTriggerDisabled = disabled || (registeredTags.length === 0 && selectedTagIds.length === 0);

  return (
    <div
      data-testid={testId}
      className={cn('flex flex-wrap items-center gap-1.5', className)}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={isTriggerDisabled}
        aria-label={
          ariaLabel ?? (isEn ? 'Filter by registered question tags' : '按已注册题目标签筛选')
        }
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-testid={`${testId}-trigger`}
        onClick={() => {
          if (!isTriggerDisabled) {
            handleOpenChange(!open);
          }
        }}
        className={cn(
          'inline-flex items-center justify-between gap-2 rounded-lg border transition-colors',
          compact
            ? 'h-7 min-w-[11.5rem] max-w-[16rem] px-2 text-[11px]'
            : 'h-8 min-w-[13rem] max-w-[18rem] px-2.5 text-xs',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isTriggerDisabled
            ? 'cursor-not-allowed border-border bg-surface-subtle/60 text-muted-foreground opacity-65'
            : selectedTagIds.length > 0
              ? 'cursor-pointer border-primary/55 bg-primary-soft/40 font-medium text-foreground'
              : 'cursor-pointer border-border bg-surface text-foreground hover:bg-surface-subtle',
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Tag
            className={cn(
              'shrink-0 text-muted-foreground',
              compact ? 'h-3 w-3' : 'h-3.5 w-3.5',
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span
            className={cn(
              'truncate',
              selectedTagIds.length === 0 && 'text-muted-foreground',
            )}
          >
            {triggerLabel}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1">
          {registeredTags.length > 0 && selectedTagIds.length === 0 && (
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {registeredTags.length}
            </span>
          )}
          <ChevronDown
            className={cn(
              'shrink-0 text-muted-foreground transition-transform',
              compact ? 'h-3 w-3' : 'h-3.5 w-3.5',
              open && 'rotate-180',
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </span>
      </button>

      {/* Selected Registered Tag Pills with One-Click Clear */}
      {selectedResolvedTags.map((tag) => (
        <span
          key={tag.id}
          data-testid={`${testId}-selected-${tag.id}`}
          style={getQuestionTagBadgeStyle(tag.color)}
          className="inline-flex h-6 max-w-[13rem] items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
        >
          <span
            aria-hidden="true"
            style={{ backgroundColor: `var(--flag-${tag.color})` }}
            className="h-1.5 w-1.5 shrink-0 rounded-full"
          />
          <span className="truncate">{tag.label}</span>
          <button
            type="button"
            aria-label={isEn ? `Remove tag filter ${tag.label}` : `移除标签筛选 ${tag.label}`}
            onClick={() => toggleTagId(tag.id)}
            className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="h-2.5 w-2.5" strokeWidth={2} aria-hidden="true" />
          </button>
        </span>
      ))}

      {selectedTagIds.length > 0 && (
        <button
          type="button"
          data-testid={`${testId}-clear`}
          onClick={() => onChange([])}
          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
          <span>{isEn ? 'Clear tags' : '清空标签'}</span>
        </button>
      )}

      {open &&
        !disabled &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid={`${testId}-popover`}
            data-sk-popover="true"
            data-sk-nested-popover="true"
            data-sk-modal-keys="true"
            style={{
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className="no-print fixed z-[var(--z-nested-popover)] flex flex-col overflow-hidden rounded-xl border border-border-strong/80 bg-surface text-foreground shadow-xl"
          >
            {/* Search Box */}
            <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2.5 py-2">
              <Search
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls={listboxId}
                aria-label={isEn ? 'Search registered tags' : '搜索已注册标签'}
                data-testid={`${testId}-search`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={
                  isEn
                    ? 'Search tags (typo-tolerant, Enter selects)...'
                    : '输入标签搜索（支持容错，Enter 选中首项）…'
                }
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={isEn ? 'Clear search query' : '清空搜索词'}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Meta Bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-surface-subtle/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span className="tabular-nums">
                {query.trim()
                  ? isEn
                    ? `${matchedTags.length} of ${registeredTags.length} registered`
                    : `匹配 ${matchedTags.length} / ${registeredTags.length} 个已用标签`
                  : isEn
                    ? `${registeredTags.length} registered tags (by usage)`
                    : `共 ${registeredTags.length} 个已用标签（按使用次数排序）`}
              </span>
              {selectedTagIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-primary hover:underline cursor-pointer"
                >
                  {isEn ? 'Reset' : '清空已选'}
                </button>
              )}
            </div>

            {/* Registered Options List */}
            <div
              id={listboxId}
              role="listbox"
              aria-multiselectable="true"
              style={{ maxHeight: listMaxHeight }}
              className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane p-1.5 space-y-0.5"
            >
              {matchedTags.length === 0 ? (
                <div
                  data-testid={`${testId}-empty`}
                  className={cn(
                    'rounded-lg px-2.5 py-4 text-center text-xs',
                    ghostBlockedHint ? 'text-sem-warn font-medium' : 'text-muted-foreground',
                  )}
                >
                  {query.trim()
                    ? isEn
                      ? `No registered tag matches "${query.trim()}". Only existing tags can be filtered.`
                      : `未找到匹配「${query.trim()}」的已注册标签，仅支持筛选已有标签。`
                    : emptyText ??
                      (isEn
                        ? 'No tags are attached to questions yet.'
                        : '当前课程暂无已使用的题目标签。')}
                </div>
              ) : (
                matchedTags.map((match, idx) => {
                  const { tag, stage } = match;
                  const checked = selectedSet.has(tag.id);
                  const isActive = idx === activeIndex;
                  const showScopedDiff =
                    typeof tag.scopedCount === 'number' &&
                    tag.scopedCount !== tag.usageCount;

                  return (
                    <button
                      key={tag.id}
                      type="button"
                      role="option"
                      aria-selected={checked}
                      data-testid={`${testId}-option-${tag.id}`}
                      data-active={isActive ? 'true' : undefined}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => toggleTagId(tag.id)}
                      title={
                        showScopedDiff
                          ? isEn
                            ? `${tag.label} · ${tag.scopedCount} in this view / ${tag.usageCount} in course`
                            : `${tag.label} · 本页命中 ${tag.scopedCount} 项 / 全课共 ${tag.usageCount} 题`
                          : `${tag.label} ×${tag.usageCount}`
                      }
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                        checked
                          ? 'bg-primary-soft/55 font-medium text-foreground'
                          : isActive
                            ? 'bg-surface-subtle text-foreground'
                            : 'text-foreground hover:bg-surface-subtle/80',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border',
                            checked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border-strong/80 bg-surface text-transparent',
                          )}
                        >
                          {checked && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                        </span>
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: `var(--flag-${tag.color})` }}
                          className="h-2 w-2 shrink-0 rounded-full"
                        />
                        <span className="truncate">{tag.label}</span>
                        {(stage === 'fuzzy' || stage === 'subsequence') && (
                          <span className="shrink-0 rounded bg-surface-subtle px-1 py-0.2 text-[9.5px] font-normal text-muted-foreground">
                            {isEn ? 'Fuzzy' : '容错'}
                          </span>
                        )}
                      </span>

                      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {showScopedDiff && (
                          <span className="rounded bg-surface-subtle px-1 text-[10px]">
                            {isEn ? `${tag.scopedCount} here` : `本页 ${tag.scopedCount}`}
                          </span>
                        )}
                        <span>×{tag.usageCount}</span>
                      </span>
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
