import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface-subtle text-foreground',
        primary: 'border-primary/25 bg-primary-soft text-primary',
        core: 'border-sem-core/25 bg-sem-core-soft text-sem-core',
        warn: 'border-sem-warn/30 bg-sem-warn-soft text-sem-warn',
        ok: 'border-sem-ok/25 bg-sem-ok-soft text-sem-ok',
        neutral: 'border-border bg-sem-neutral-soft text-sem-neutral',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
