import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useInterfaceMode } from '@/lib/ux-mode';
import { cn } from '@/lib/utils';

export interface CollapsibleAdvancedSectionProps {
  title: string;
  description?: string;
  badge?: string;
  /** Optional explicit initial override; defaults to collapsed in Standard mode, expanded in Advanced mode. */
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  testId?: string;
}

/**
 * Progressive-disclosure wrapper for developer/advanced parameters (C6).
 * Collapsed by default in Standard mode, expanded by default in Advanced mode,
 * while ALWAYS allowing manual toggle in either mode without altering analytics wording.
 */
export function CollapsibleAdvancedSection({
  title,
  description,
  badge,
  defaultOpen,
  children,
  className,
  testId,
}: CollapsibleAdvancedSectionProps) {
  const { isAdvanced } = useInterfaceMode();
  const [open, setOpen] = useState<boolean>(() =>
    defaultOpen !== undefined ? defaultOpen : isAdvanced,
  );

  // Sync when global interface mode switches, while still allowing manual override afterwards
  useEffect(() => {
    if (defaultOpen === undefined) {
      setOpen(isAdvanced);
    }
  }, [isAdvanced, defaultOpen]);

  return (
    <div
      data-testid={testId}
      data-open={open ? 'true' : 'false'}
      className={cn('rounded-xl border border-border bg-surface-subtle/30', className)}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-subtle/60 cursor-pointer rounded-xl"
      >
        <div className="flex min-w-0 items-center gap-2">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          )}
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-primary/80" strokeWidth={1.75} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground">{title}</span>
              {badge && (
                <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground border border-border/70">
                  {badge}
                </span>
              )}
            </div>
            {description && !open && (
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
      </button>

      {open && (
        <div className="border-t border-border/70 px-3.5 py-3 space-y-3">
          {description && (
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
