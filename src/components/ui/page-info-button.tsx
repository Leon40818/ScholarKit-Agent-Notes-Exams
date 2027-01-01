import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Compass, Info, Keyboard, ListChecks, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  MODAL_SIZE_CLASSES,
  WORKSPACE_MODAL_OVERLAY_CLASS,
} from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface PageInfoButtonProps {
  /** Dialog heading / page name. */
  title: string;
  /** One-sentence plain-language overview of what this page or panel is for. */
  summary: string;
  /** 3-4 concise step-by-step workflow bullets. */
  steps: readonly string[];
  /** Optional keyboard shortcuts or cross-view linkage tips. */
  tips?: readonly string[];
  /** Optional short label rendered next to the Info icon (omitted = icon-only minimal chrome). */
  triggerLabel?: string;
  /** Accessible button label / hover tooltip. */
  ariaLabel?: string;
  className?: string;
  'data-testid'?: string;
}

/**
 * Shared low-noise `<PageInfoButton>` primitive (Contract C6 & C9).
 * Placed immediately next to a page `<h1>` or modal title — never inside action clusters —
 * so users always have a consistent, plain-language guide on demand.
 */
export function PageInfoButton({
  title,
  summary,
  steps,
  tips,
  triggerLabel,
  ariaLabel,
  className,
  'data-testid': testId = 'page-info-button',
}: PageInfoButtonProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const resolvedAriaLabel =
    ariaLabel ?? (isEn ? `About ${title}` : `查看「${title}」使用说明`);

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={resolvedAriaLabel}
        title={resolvedAriaLabel}
        className={cn(
          'no-print inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-transparent text-muted-foreground transition-colors cursor-pointer',
          'hover:border-border hover:bg-surface-subtle hover:text-foreground',
          'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          triggerLabel ? 'h-6 px-2 text-[11.5px] font-medium' : 'h-6 w-6',
          className,
        )}
      >
        <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {triggerLabel && <span>{triggerLabel}</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid={`${testId}-backdrop`}
            data-sk-popover="true"
            data-sk-modal-keys="true"
            className="no-print fixed inset-0 z-[var(--z-modal)] bg-black/45 backdrop-blur-[1.5px]"
            onClick={() => setOpen(false)}
          >
            <div
              className={WORKSPACE_MODAL_OVERLAY_CLASS}
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={resolvedAriaLabel}
                data-testid={`${testId}-dialog`}
                data-modal-size="standard"
                data-modal-centering="workspace"
                className={cn(
                  'flex max-h-[82dvh] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl',
                  MODAL_SIZE_CLASSES.standard,
                )}
                onClick={(e) => e.stopPropagation()}
              >
              <div className="sk-modal-header !pr-6 flex shrink-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                  <Info className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                  <span className="truncate">{title}</span>
                </div>
                <button
                  type="button"
                  data-testid={`${testId}-close`}
                  onClick={() => setOpen(false)}
                  aria-label={isEn ? 'Close guide' : '关闭说明'}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              <div className="sk-modal-body flex-1 min-h-0 overflow-y-auto sk-scroll-pane space-y-4 text-xs leading-relaxed text-foreground">
                {/* 1. Purpose */}
                <section className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                    <Compass className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{isEn ? 'What this view does' : '本页定位'}</span>
                  </div>
                  <p className="text-foreground/90">{summary}</p>
                </section>

                {/* 2. Recommended Workflow */}
                <section className="border-t border-border/75 pt-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                    <ListChecks className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{isEn ? 'Recommended workflow' : '高效使用路径'}</span>
                  </div>
                  <ul className="space-y-1.5 pl-4 list-disc text-foreground/85">
                    {steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                </section>

                {/* 3. Shortcuts & Linkage */}
                {tips && tips.length > 0 && (
                  <section className="border-t border-border/75 pt-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <Keyboard className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span>{isEn ? 'Shortcuts & Tips' : '快捷键与联动提示'}</span>
                    </div>
                    <ul className="space-y-1 pl-4 list-disc text-muted-foreground">
                      {tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              <div className="sk-modal-footer flex shrink-0 items-center justify-end bg-surface-subtle/35">
                <Button type="button" size="xs" variant="default" onClick={() => setOpen(false)}>
                  {isEn ? 'Got it' : '知道了'}
                </Button>
              </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
