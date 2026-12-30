import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FilterCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number;
  disabled?: boolean;
  tone?: 'neutral' | 'primary';
  size?: 'xs' | 'sm';
  title?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Accessible linear filter checkbox with a calm neutral-first rest state,
 * 14x14px crisp checkbox slot aligned via `h-[1lh]`, and optional tabular count.
 */
export function FilterCheckbox({
  checked,
  onChange,
  label,
  icon,
  count,
  disabled = false,
  tone = 'neutral',
  size = 'sm',
  title,
  className,
  'data-testid': testId,
}: FilterCheckboxProps) {
  const boxCheckedClasses =
    tone === 'primary'
      ? 'border-primary bg-primary-soft/50 text-primary'
      : 'border-foreground/75 bg-foreground text-background';

  return (
    <label
      title={title}
      data-testid={testId}
      data-checked={checked ? 'true' : 'false'}
      className={cn(
        'group inline-flex items-start gap-1.5 rounded-md border border-transparent select-none transition-[color,background-color,border-color] duration-150 ease-out',
        size === 'xs' ? 'px-1.5 py-0.5 text-[11px] leading-4' : 'px-2 py-1 text-xs leading-5',
        disabled
          ? 'cursor-not-allowed opacity-45'
          : 'cursor-pointer hover:bg-surface-subtle/80',
        checked ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="inline-flex h-[1lh] shrink-0 items-center peer-focus-visible:[&>span]:ring-2 peer-focus-visible:[&>span]:ring-ring peer-focus-visible:[&>span]:ring-offset-1 peer-focus-visible:[&>span]:ring-offset-background">
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border transition-[color,background-color,border-color,box-shadow] duration-150 ease-out',
            checked
              ? boxCheckedClasses
              : 'border-border-strong/80 bg-surface text-transparent group-hover:border-foreground/45',
          )}
        >
          {checked && <Check className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />}
        </span>
      </span>
      {icon ? (
        <span className="inline-flex h-[1lh] shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0">{label}</span>
      {count !== undefined ? (
        <span className="ml-auto pl-1 tabular-nums text-[11px] font-normal text-muted-foreground">
          {count}
        </span>
      ) : null}
    </label>
  );
}

export interface LinearSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'xs' | 'sm';
  id?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  title?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Accessible compact switch (`role="switch"`) with smooth 150ms motion
 * and reduced-motion compliance.
 */
export function LinearSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  size = 'sm',
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  title,
  className,
  'data-testid': testId,
}: LinearSwitchProps) {
  const isXs = size === 'xs';
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      title={title}
      disabled={disabled}
      data-testid={testId}
      data-state={checked ? 'checked' : 'unchecked'}
      onClick={() => {
        if (!disabled) onCheckedChange(!checked);
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border-0 ring-1 ring-inset transition-colors duration-150 ease-out motion-reduce:transition-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
        isXs ? 'h-4 w-7' : 'h-5 w-9',
        checked
          ? 'ring-primary bg-primary'
          : 'ring-border-strong/85 bg-surface-subtle hover:ring-foreground/35',
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1/2 left-[3px] block -translate-y-1/2 rounded-full shadow-xs transition-transform duration-150 ease-out motion-reduce:transition-none',
          isXs ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5',
          checked
            ? cn('bg-primary-foreground', isXs ? 'translate-x-3' : 'translate-x-4')
            : 'translate-x-0 bg-foreground/65',
        )}
      />
    </button>
  );
}

export interface FormFieldHeaderProps {
  label: React.ReactNode;
  htmlFor?: string;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Standardized 24px (`h-6`) form field label row keeping sibling columns vertically aligned.
 */
export function FormFieldHeader({
  label,
  htmlFor,
  action,
  className,
}: FormFieldHeaderProps) {
  return (
    <div
      className={cn(
        'flex h-6 items-center justify-between gap-2 whitespace-nowrap',
        className,
      )}
    >
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className="min-w-0 truncate text-xs font-medium text-foreground"
        >
          {label}
        </label>
      ) : (
        <span className="min-w-0 truncate text-xs font-medium text-foreground">{label}</span>
      )}
      {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
    </div>
  );
}
