import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium leading-none transition-[color,background-color,border-color,opacity,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:opacity-92',
        secondary: 'bg-surface-subtle text-foreground border border-border hover:bg-muted',
        outline: 'border border-border bg-surface text-foreground hover:bg-surface-subtle',
        ghost: 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
        destructive: 'bg-sem-core text-white hover:opacity-92',
        soft: 'bg-primary-soft text-primary hover:opacity-90',
      },
      size: {
        default: 'h-9 px-4 py-0 gap-2',
        sm: 'h-8 px-3.5 py-0 text-xs gap-1.5',
        xs: 'h-7 px-2.5 py-0 text-xs gap-1.5',
        '2xs': 'h-6 px-2 py-0 text-[11px] gap-1',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
