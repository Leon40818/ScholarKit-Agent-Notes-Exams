import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center justify-center gap-1 rounded-full border font-medium leading-none whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface-subtle text-foreground',
        primary: 'border-primary/25 bg-primary-soft text-primary',
        core: 'border-sem-core/25 bg-sem-core-soft text-sem-core',
        l2: 'border-sem-l2/30 bg-sem-l2-soft text-sem-l2',
        warn: 'border-sem-warn/30 bg-sem-warn-soft text-sem-warn',
        l4: 'border-sem-l4/30 bg-sem-l4-soft text-sem-l4',
        ok: 'border-sem-ok/25 bg-sem-ok-soft text-sem-ok',
        neutral: 'border-border bg-sem-neutral-soft text-sem-neutral',
      },
      size: {
        default: 'min-h-6 px-2.5 py-0.5 text-[11px]',
        compact: 'min-h-5 px-2 py-0.5 text-[11px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
