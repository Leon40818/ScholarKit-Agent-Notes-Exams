import { Fragment, useMemo } from 'react';
import type * as React from 'react';
import { Check, Lock } from 'lucide-react';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { cn } from '@/lib/utils';

export interface WorkflowStepItem<T extends string = string> {
  id: T;
  stepNum: number;
  label: React.ReactNode;
  completed?: boolean;
  locked?: boolean;
  hasError?: boolean;
  optional?: boolean;
  title?: string;
  'data-testid'?: string;
}

export interface WorkflowStepperProps<T extends string = string> {
  steps: readonly WorkflowStepItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Contract C10 shared linear workflow stepper (e.g. 5-step AI setup wizard).
 * Zero gray pill wrapper: 18px circular step nodes connected by horizontal hairline
 * connectors with a 2px primary bottom indicator on the active step.
 */
export function WorkflowStepper<T extends string = string>({
  steps,
  activeId,
  onSelect,
  ariaLabel,
  className,
  'data-testid': testId = 'ai-workflow-stepper',
}: WorkflowStepperProps<T>) {
  const rovingEntries = useMemo(
    () => steps.map((step) => ({ id: step.id, disabled: Boolean(step.locked) })),
    [steps],
  );

  const { registerItemRef, getTabIndex, handleKeyDown } = useRovingTabs({
    items: rovingEntries,
    activeId,
    onSelect,
  });

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      data-testid={testId}
      className={cn(
        'flex w-full items-center overflow-x-auto overflow-y-hidden sk-no-scrollbar border-b border-border bg-transparent',
        className,
      )}
    >
      {steps.map((step, idx) => {
        const selected = step.id === activeId;
        const locked = Boolean(step.locked);
        const completed = Boolean(step.completed) && !locked;
        const isLast = idx === steps.length - 1;

        return (
          <Fragment key={step.id}>
            <button
              ref={registerItemRef(step.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-disabled={locked || undefined}
              disabled={locked}
              tabIndex={getTabIndex(step.id, locked)}
              data-testid={step['data-testid']}
              data-state={
                locked ? 'locked' : selected ? 'active' : completed ? 'completed' : 'idle'
              }
              title={step.title}
              onKeyDown={(e) => handleKeyDown(e, step.id)}
              onClick={() => {
                if (!locked) {
                  onSelect(step.id);
                }
              }}
              className={cn(
                'relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-t-md px-2 text-xs leading-none whitespace-nowrap transition-colors select-none',
                'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                locked
                  ? 'cursor-not-allowed text-muted-foreground/50'
                  : selected
                    ? 'text-primary font-semibold cursor-pointer'
                    : 'text-muted-foreground hover:text-foreground cursor-pointer',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold tabular-nums transition-colors',
                  locked
                    ? 'border border-border bg-muted text-muted-foreground/60'
                    : selected
                      ? 'bg-primary text-primary-foreground'
                      : completed
                        ? 'border border-sem-ok/35 bg-sem-ok-soft text-sem-ok'
                        : 'border border-border-strong/75 bg-surface text-muted-foreground',
                )}
              >
                {locked ? (
                  <Lock className="h-2.5 w-2.5" strokeWidth={2} />
                ) : completed && !selected ? (
                  <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                ) : (
                  step.stepNum
                )}
              </span>

              <span>{step.label}</span>

              {step.hasError && !locked ? (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-sem-core"
                  aria-hidden="true"
                />
              ) : null}

              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-x-1 bottom-0 h-[2px] rounded-full transition-opacity duration-150',
                  selected ? 'bg-primary opacity-100' : 'opacity-0',
                )}
              />
            </button>

            {!isLast ? (
              <span
                aria-hidden="true"
                className={cn(
                  'mx-1 h-px min-w-3 flex-1 transition-colors',
                  completed ? 'bg-primary/60' : 'bg-border',
                )}
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
