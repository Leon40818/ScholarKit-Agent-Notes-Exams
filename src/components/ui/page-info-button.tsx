import { useEffect, useId, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Compass, Info, Keyboard, ListChecks, Target, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  MODAL_SIZE_CLASSES,
  WORKSPACE_MODAL_OVERLAY_CLASS,
} from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';
import { usePopoverEscapeStack } from '@/lib/popover-stack';
import { cn } from '@/lib/utils';

export interface TabScopedInfoGuide {
  /** Tab display name shown in modal badge & button hover tooltip. */
  tabLabel: string;
  /** Optional override title (defaults to `<pageTitle> · <tabLabel>`). */
  title?: string;
  /** 1. 能做什么 (What this tab manages). */
  what: string;
  /** 2. 达到什么效果 (Concrete learning / UX outcome). */
  outcome: string;
  /** 3. 怎么做 (2-4 actionable step-by-step instructions). */
  how: string[];
  /** Optional extra tips / shortcuts. */
  tips?: string[];
}

export interface LegacyInfoSection {
  title?: string;
  heading?: string;
  body?: string;
  items?: readonly string[];
}

export interface PageInfoButtonProps {
  /** Dialog heading / page or modal name. */
  title: string;
  /** One-sentence plain-language overview of what this page or panel is for (optional when `tabGuides` is provided). */
  summary?: string;
  /** 3-4 concise step-by-step workflow bullets (optional when `tabGuides` is provided). */
  steps?: readonly string[];
  /** Optional legacy custom sections fallback. */
  sections?: readonly LegacyInfoSection[];
  /** Optional keyboard shortcuts or cross-view linkage tips. */
  tips?: readonly string[];
  /** Optional map of tab keys to tab-scoped 3-part teaching guides (`What / Outcome / How`). */
  tabGuides?: Record<string, TabScopedInfoGuide>;
  /** Currently active tab key matching an entry in `tabGuides`. */
  activeTabKey?: string;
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
 * Supports both legacy static (`summary` + `steps`) and tab-scoped (`tabGuides` + `activeTabKey`) modes.
 */
export function PageInfoButton({
  title,
  summary,
  steps,
  sections,
  tips,
  tabGuides,
  activeTabKey,
  triggerLabel,
  ariaLabel,
  className,
  'data-testid': testId = 'page-info-button',
}: PageInfoButtonProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [open, setOpen] = useState(false);
  const reactId = useId();
  const dialogContentRef = useRef<HTMLDivElement | null>(null);

  const tabEntries = tabGuides ? Object.entries(tabGuides) : [];
  const hasTabGuides = tabEntries.length > 0;
  const resolvedActiveKey = hasTabGuides
    ? activeTabKey && tabGuides?.[activeTabKey]
      ? activeTabKey
      : tabEntries[0][0]
    : undefined;
  const activeGuide =
    resolvedActiveKey && tabGuides ? tabGuides[resolvedActiveKey] : undefined;

  const [viewedTabKey, setViewedTabKey] = useState<string | undefined>(resolvedActiveKey);

  // Always reset viewed tab to activeTabKey whenever activeTabKey changes or modal re-opens
  useEffect(() => {
    setViewedTabKey(resolvedActiveKey);
  }, [resolvedActiveKey, open]);

  // Register on the shared LIFO popover-stack while open so parent custom modals
  // (e.g. DeckSettingsDialog checking getTopPopoverLayerId()) and Radix parents
  // yield Escape cleanly to this info dialog first.
  usePopoverEscapeStack(
    open,
    `page-info-${testId}-${reactId}`,
    () => setOpen(false),
    { getAnchorEl: () => dialogContentRef.current },
  );

  const currentTabKey =
    hasTabGuides && viewedTabKey && tabGuides?.[viewedTabKey]
      ? viewedTabKey
      : resolvedActiveKey;
  const currentGuide =
    currentTabKey && tabGuides ? tabGuides[currentTabKey] : undefined;

  const dynamicTabTooltip = activeGuide
    ? isEn
      ? `Guide for current tab: ${activeGuide.tabLabel}`
      : `当前页签说明：${activeGuide.tabLabel}`
    : undefined;

  const resolvedAriaLabel =
    ariaLabel ??
    dynamicTabTooltip ??
    (isEn ? `About ${title}` : `查看「${title}」使用说明`);

  const resolvedTooltip = dynamicTabTooltip ?? resolvedAriaLabel;

  const dialogHeading = currentGuide
    ? currentGuide.title ?? `${title} · ${currentGuide.tabLabel}`
    : title;

  const resolvedTips = currentGuide
    ? currentGuide.tips && currentGuide.tips.length > 0
      ? currentGuide.tips
      : tips
    : tips;

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        data-active-tab-key={resolvedActiveKey}
        onClick={(e) => {
          e.stopPropagation();
          setViewedTabKey(resolvedActiveKey);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={resolvedAriaLabel}
        title={resolvedTooltip}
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

      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay
            data-testid={`${testId}-backdrop`}
            data-sk-popover="true"
            data-sk-modal-keys="true"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
            className="no-print fixed inset-0 z-[calc(var(--z-modal)+10)] bg-black/45 backdrop-blur-[1.5px]"
          />
          <div
            className={cn(
              WORKSPACE_MODAL_OVERLAY_CLASS,
              'no-print z-[calc(var(--z-modal)+10)] pointer-events-none',
            )}
          >
            <DialogPrimitive.Content
              ref={dialogContentRef}
              aria-label={resolvedAriaLabel}
              aria-describedby={undefined}
              data-testid={`${testId}-dialog`}
              data-page-info-dialog="true"
              data-modal-size="standard"
              data-modal-centering="workspace"
              data-active-info-tab={currentTabKey}
              data-sk-popover="true"
              data-sk-modal-keys="true"
              className={cn(
                'pointer-events-auto flex max-h-[82dvh] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface text-foreground shadow-2xl focus:outline-none',
                MODAL_SIZE_CLASSES.standard,
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sk-modal-header !pr-6 flex shrink-0 items-center justify-between gap-2">
                <DialogPrimitive.Title className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                  <Info className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                  <span className="truncate">{dialogHeading}</span>
                </DialogPrimitive.Title>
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

              {/* Lightweight sibling tab switcher when multiple tab guides exist */}
              {hasTabGuides && tabEntries.length > 1 && (
                <div
                  role="group"
                  aria-label={isEn ? 'Switch tab guide' : '切换查看其他页签说明'}
                  data-testid={`${testId}-tab-switcher`}
                  className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/75 bg-surface-subtle/35 px-6 py-2.5"
                >
                  {tabEntries.map(([key, guide]) => {
                    const isViewed = key === currentTabKey;
                    const isCurrentPageTab = key === resolvedActiveKey;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={isViewed}
                        data-testid={`${testId}-tab-${key}`}
                        data-info-tab-pill={key}
                        onClick={() => setViewedTabKey(key)}
                        title={
                          isCurrentPageTab
                            ? isEn
                              ? `${guide.tabLabel} (Current tab)`
                              : `${guide.tabLabel}（当前所在页签）`
                            : guide.tabLabel
                        }
                        className={cn(
                          'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] transition-colors cursor-pointer',
                          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isViewed
                            ? 'border-primary/40 bg-primary-soft/75 font-semibold text-primary'
                            : 'border-border/80 bg-surface font-medium text-muted-foreground hover:border-border-strong hover:text-foreground',
                        )}
                      >
                        {isCurrentPageTab && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                          />
                        )}
                        <span>{guide.tabLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="sk-modal-body flex-1 min-h-0 overflow-y-auto sk-scroll-pane space-y-4 text-xs leading-relaxed text-foreground">
                {currentGuide ? (
                  <>
                    {/* 1. What */}
                    <section className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                        <Compass className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>{isEn ? 'What you can do here' : '能做什么'}</span>
                      </div>
                      <p className="text-foreground/90">{currentGuide.what}</p>
                    </section>

                    {/* 2. Outcome */}
                    <section className="border-t border-border/75 pt-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                        <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>{isEn ? 'What outcome you get' : '达到什么效果'}</span>
                      </div>
                      <p className="text-foreground/90">{currentGuide.outcome}</p>
                    </section>

                    {/* 3. How */}
                    {currentGuide.how.length > 0 && (
                      <section className="border-t border-border/75 pt-3.5 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                          <ListChecks className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span>{isEn ? 'How to do it' : '怎么做'}</span>
                        </div>
                        <ol className="space-y-1.5 pl-4 list-decimal text-foreground/85">
                          {currentGuide.how.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </section>
                    )}
                  </>
                ) : (
                  <>
                    {/* Legacy 1. Purpose */}
                    {summary && (
                      <section className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                          <Compass className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span>{isEn ? 'What this view does' : '本页定位'}</span>
                        </div>
                        <p className="text-foreground/90">{summary}</p>
                      </section>
                    )}

                    {/* Legacy 2. Recommended Workflow */}
                    {steps && steps.length > 0 && (
                      <section
                        className={cn(
                          summary && 'border-t border-border/75 pt-3.5',
                          'space-y-2',
                        )}
                      >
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
                    )}

                    {/* Legacy custom sections fallback */}
                    {sections &&
                      sections.length > 0 &&
                      sections.map((sec, idx) => (
                        <section
                          key={idx}
                          className={cn(
                            (idx > 0 || summary || (steps && steps.length > 0)) &&
                              'border-t border-border/75 pt-3.5',
                            'space-y-1.5',
                          )}
                        >
                          {(sec.heading || sec.title) && (
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                              {sec.heading ?? sec.title}
                            </div>
                          )}
                          {sec.body && <p className="text-foreground/90">{sec.body}</p>}
                          {sec.items && sec.items.length > 0 && (
                            <ul className="space-y-1.5 pl-4 list-disc text-foreground/85">
                              {sec.items.map((item, itemIdx) => (
                                <li key={itemIdx}>{item}</li>
                              ))}
                            </ul>
                          )}
                        </section>
                      ))}
                  </>
                )}

                {/* Tips & Shortcuts */}
                {resolvedTips && resolvedTips.length > 0 && (
                  <section className="border-t border-border/75 pt-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <Keyboard className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span>{isEn ? 'Shortcuts & Tips' : '快捷键与联动提示'}</span>
                    </div>
                    <ul className="space-y-1 pl-4 list-disc text-muted-foreground">
                      {resolvedTips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              <div className="sk-modal-footer flex shrink-0 items-center justify-between gap-2 bg-surface-subtle/35">
                <div className="min-w-0 text-[11px] text-muted-foreground">
                  {hasTabGuides &&
                    activeGuide &&
                    currentTabKey !== resolvedActiveKey && (
                      <button
                        type="button"
                        onClick={() => setViewedTabKey(resolvedActiveKey)}
                        className="truncate text-primary hover:underline cursor-pointer"
                      >
                        {isEn
                          ? `Back to current tab: ${activeGuide.tabLabel}`
                          : `回到当前页签：${activeGuide.tabLabel}`}
                      </button>
                    )}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => setOpen(false)}
                >
                  {isEn ? 'Got it' : '知道了'}
                </Button>
              </div>
            </DialogPrimitive.Content>
          </div>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
