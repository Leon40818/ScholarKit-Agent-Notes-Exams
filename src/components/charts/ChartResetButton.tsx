import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface ChartResetButtonProps {
  /** Whether the chart currently has any active filter, brush, hidden reference line, or pinned selection. */
  active?: boolean;
  onReset: () => void;
  ariaLabel?: string;
  title?: string;
  testId?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * Shared circular linear icon reset button mounted beside interactive chart titles.
 * Remains calm & unobtrusive in default state, highlights in primary accent when any
 * custom chart filter/overlay/selection is active, and plays a brief reduced-motion-safe
 * counter-clockwise spin cue on click.
 */
export function ChartResetButton({
  active = false,
  onReset,
  ariaLabel,
  title,
  testId,
  size = 'sm',
  className,
}: ChartResetButtonProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [spinning, setSpinning] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const defaultLabel = active
    ? isEn
      ? 'Reset chart filters and restore default view'
      : '重置本图筛选与默认视图'
    : isEn
      ? 'Restore default chart view'
      : '恢复本图默认视图';

  const resolvedAriaLabel = ariaLabel ?? defaultLabel;
  const resolvedTitle = title ?? resolvedAriaLabel;

  const handleClick = () => {
    setSpinning(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setSpinning(false);
      timerRef.current = null;
    }, 320);
    onReset();
  };

  return (
    <button
      type="button"
      data-testid={testId}
      data-reset-active={active ? 'true' : 'false'}
      aria-label={resolvedAriaLabel}
      title={resolvedTitle}
      onClick={handleClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border cursor-pointer select-none',
        'transition-[color,background-color,border-color,transform,box-shadow] duration-150 ease-out',
        'active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
        'motion-reduce:transform-none motion-reduce:transition-none',
        size === 'xs' ? 'h-6 w-6' : 'h-7 w-7',
        active
          ? 'border-primary/45 bg-primary-soft/65 text-primary hover:bg-primary-soft hover:border-primary/65 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
          : 'border-border/65 bg-transparent text-muted-foreground/65 hover:text-foreground hover:border-border-strong hover:bg-surface-subtle/60',
        className,
      )}
    >
      <RotateCcw
        className={cn(
          size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5',
          'transition-transform duration-300 ease-out motion-reduce:transition-none motion-reduce:transform-none',
          spinning && '-rotate-180',
        )}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}
