import type * as React from 'react';
import { ChevronDown, ChevronUp, Filter } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type UnifiedFilterTriggerVariant = 'popover' | 'inline-expand';

export interface UnifiedFilterTriggerProps {
  /** Open state (`expanded` is supported as an alias for inline disclosure callers). */
  open?: boolean;
  /** Optional alias of `open` for `variant="inline-expand"`. */
  expanded?: boolean;
  onToggle: () => void;
  activeCount: number;
  /**
   * Presentation & ARIA disclosure mode:
   * - `'popover'` (default): floating dialog/popover trigger (`aria-haspopup="dialog"`).
   * - `'inline-expand'`: in-flow collapsible section trigger (omits `aria-haspopup`, toggles expand/collapse label & chevron).
   */
  variant?: UnifiedFilterTriggerVariant;
  enabled?: boolean;
  onToggleEnabled?: () => void;
  showPauseToggle?: boolean;
  label?: React.ReactNode;
  /** Optional collapsed label override when `variant="inline-expand"`. */
  collapsedLabel?: React.ReactNode;
  /** Optional expanded label override when `open` / `expanded` is `true`. */
  expandedLabel?: React.ReactNode;
  /** Optional controlled panel DOM id for `aria-controls`. */
  ariaControls?: string;
  /** Responsive class applied to the label span (e.g. `"hidden @[560px]:inline"`). */
  compactLabelBreakpoint?: string;
  shortcutHint?: string;
  title?: string;
  ariaLabel?: string;
  size?: 'xs' | 'sm';
  /** Written to `data-sk-filter-group` so matching popovers ignore trigger clicks to prevent double-toggle. */
  filterGroupId?: string;
  triggerRef?: React.Ref<HTMLButtonElement>;
  className?: string;
  'data-testid'?: string;
  pauseTestId?: string;
}

/**
 * Contract C10 single-layer lightweight filter trigger button.
 * - Zero outer `bg-surface-subtle p-0.5` wrapper / zero double border
 * - Calm default state; soft primary tint when open or filtering is active
 * - Clean `focus-visible` ring only (zero lingering blue outline on mouse click)
 * - Always stamps `data-sk-filter-trigger="true"` for double-toggle immunity
 */
export function UnifiedFilterTrigger({
  open,
  expanded,
  onToggle,
  activeCount,
  variant = 'popover',
  enabled = true,
  onToggleEnabled,
  showPauseToggle = false,
  label,
  collapsedLabel,
  expandedLabel,
  ariaControls,
  compactLabelBreakpoint,
  shortcutHint,
  title,
  ariaLabel,
  size = 'sm',
  filterGroupId,
  triggerRef,
  className,
  'data-testid': testId,
  pauseTestId,
}: UnifiedFilterTriggerProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const isOpen = expanded ?? open ?? false;
  const isInlineExpand = variant === 'inline-expand';

  const defaultCollapsedText = isInlineExpand
    ? isEn
      ? 'More filters'
      : '更多筛选'
    : isEn
      ? 'Filter'
      : '筛选';
  const defaultExpandedText = isInlineExpand
    ? isEn
      ? 'Hide filters'
      : '收起筛选'
    : defaultCollapsedText;

  const resolvedCollapsedLabel = collapsedLabel ?? label ?? defaultCollapsedText;
  const resolvedExpandedLabel =
    expandedLabel ?? (isInlineExpand && label === undefined ? defaultExpandedText : resolvedCollapsedLabel);
  const resolvedLabel = isOpen ? resolvedExpandedLabel : resolvedCollapsedLabel;
  const fallbackA11yText = isOpen ? defaultExpandedText : defaultCollapsedText;
  const labelTextForA11y = typeof resolvedLabel === 'string' ? resolvedLabel : fallbackA11yText;
  const resolvedAriaLabel = ariaLabel ?? labelTextForA11y;
  const resolvedTitle =
    title ?? (shortcutHint ? `${labelTextForA11y} (${shortcutHint})` : undefined);

  const hasActiveFilters = activeCount > 0;
  const isHighlighted = isOpen || (hasActiveFilters && enabled);
  const isPausedWithRules = hasActiveFilters && !enabled;

  const mainButton = (
    <button
      ref={triggerRef}
      type="button"
      data-testid={testId}
      data-sk-filter-trigger="true"
      data-sk-filter-group={filterGroupId}
      data-variant={variant}
      data-state={isOpen ? 'open' : 'closed'}
      aria-haspopup={isInlineExpand ? undefined : 'dialog'}
      aria-expanded={isOpen}
      aria-controls={ariaControls}
      aria-label={resolvedAriaLabel}
      title={resolvedTitle}
      onClick={onToggle}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg border whitespace-nowrap transition-colors select-none cursor-pointer',
        'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        size === 'xs' ? 'h-7 gap-1 px-2 text-[11px]' : 'h-8 gap-1.5 px-2.5 text-xs',
        isHighlighted
          ? 'border-primary/45 bg-primary-soft/30 text-primary font-medium'
          : isPausedWithRules
            ? 'border-border-strong/75 bg-surface-subtle/70 text-muted-foreground hover:bg-surface-subtle hover:text-foreground'
            : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
        className,
      )}
    >
      <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className={cn(compactLabelBreakpoint)}>{resolvedLabel}</span>
      {hasActiveFilters ? (
        <span
          className={cn(
            'inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold leading-none tabular-nums',
            enabled
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {activeCount}
        </span>
      ) : null}
      {isOpen ? (
        <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} aria-hidden="true" />
      )}
    </button>
  );

  if (!showPauseToggle || !hasActiveFilters || !onToggleEnabled) {
    return mainButton;
  }

  return (
    <div className="inline-flex shrink-0 items-stretch gap-1">
      {mainButton}
      <button
        type="button"
        data-testid={pauseTestId}
        data-sk-filter-trigger="true"
        data-sk-filter-group={filterGroupId}
        aria-pressed={enabled}
        aria-label={
          enabled
            ? isEn
              ? 'Pause filters (keep active rules)'
              : '暂停筛选（保留已选条件）'
            : isEn
              ? 'Resume filters'
              : '启用筛选'
        }
        title={
          enabled
            ? isEn
              ? 'Filters active — click to pause while keeping rules'
              : '当前筛选已启用，点击暂停（保留已选条件）'
            : isEn
              ? 'Filters paused — click to resume'
              : '当前筛选已暂停，点击重新启用'
        }
        onClick={onToggleEnabled}
        className={cn(
          'inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border whitespace-nowrap transition-colors select-none cursor-pointer',
          'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          size === 'xs' ? 'min-h-7 px-1.5 text-[11px]' : 'min-h-8 px-2 text-[11px]',
          enabled
            ? 'border-border bg-surface text-foreground hover:bg-surface-subtle font-medium'
            : 'border-border bg-surface-subtle/60 text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full',
            enabled ? 'bg-sem-ok' : 'bg-muted-foreground/50',
          )}
        />
        <span className="hidden @[700px]:inline">
          {enabled ? (isEn ? 'On' : '已启') : isEn ? 'Paused' : '暂停'}
        </span>
      </button>
    </div>
  );
}
