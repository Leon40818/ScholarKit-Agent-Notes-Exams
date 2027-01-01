import * as React from 'react';
import { cn } from '@/lib/utils';

export type PageSheetMaxWidthVariant =
  | 'page'
  | 'reading'
  | 'reading-split'
  | 'flashcard';

export type PageSheetPadding = 'standard' | 'compact' | 'none';

export interface PageSheetProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Selects which global `--sk-*-max-width` appearance variable constrains this sheet. */
  maxWidthVariant?: PageSheetMaxWidthVariant;
  /** Internal breathing rhythm: `standard` uses Gestalt 4x spacing (`space-y-8`). */
  padding?: PageSheetPadding;
}

const MAX_WIDTH_VARIANT_CLASSES: Record<PageSheetMaxWidthVariant, string> = {
  page: 'max-w-[var(--sk-page-max-width,1380px)]',
  reading: 'max-w-[var(--sk-reading-max-width,960px)]',
  'reading-split': 'max-w-[var(--sk-reading-split-max-width,1280px)]',
  flashcard: 'max-w-[var(--sk-flashcard-stage-max-width,1080px)]',
};

const PADDING_CLASSES: Record<PageSheetPadding, string> = {
  standard: 'px-5 py-6 sm:px-8 sm:py-8 space-y-8',
  compact: 'p-4 sm:p-5 space-y-6',
  none: 'p-0',
};

/**
 * Unified L1 surface canvas ("Page Sheet") sitting over the L0 `bg-background` backdrop.
 * Enforces the Gestalt 4x rhythm (8px intra-group `gap-2`/`space-y-2`, 32px inter-group `space-y-8`)
 * and reacts smoothly to the 4-tier global ContentWidth CSS variables.
 */
export const PageSheet = React.forwardRef<HTMLDivElement, PageSheetProps>(
  function PageSheet(
    {
      maxWidthVariant = 'page',
      padding = 'standard',
      className,
      children,
      ...rest
    },
    ref,
  ) {
    return (
      <div
        ref={ref}
        data-page-sheet={maxWidthVariant}
        className={cn(
          'mx-auto w-full rounded-2xl border border-border/80 bg-surface shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition-[max-width] duration-200',
          MAX_WIDTH_VARIANT_CLASSES[maxWidthVariant],
          PADDING_CLASSES[padding],
          className,
        )}
        {...rest}
      >
        {children}
      </div>
    );
  },
);

export interface PageSectionProps extends React.HTMLAttributes<HTMLElement> {
  /** Optional header slot rendered above content with consistent 12px spacing. */
  header?: React.ReactNode;
}

/**
 * Lightweight semantic sub-section inside `<PageSheet>` providing a clean 12px
 * header-to-body gap without adding redundant stacked hairline borders.
 */
export const PageSection = React.forwardRef<HTMLElement, PageSectionProps>(
  function PageSection({ header, className, children, ...rest }, ref) {
    return (
      <section ref={ref} className={cn('space-y-3', className)} {...rest}>
        {header}
        {children}
      </section>
    );
  },
);
