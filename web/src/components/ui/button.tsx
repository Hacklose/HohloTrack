import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: Parameters<typeof clsx>) => twMerge(clsx(...inputs));

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  asChild?: boolean;
  variant?: 'default' | 'outline' | 'ghost' | 'danger';
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, asChild = false, variant = 'outline', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(
          'btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--success)] disabled:opacity-50',
          variant === 'default' ? 'primary' : variant === 'outline' ? '' : variant,
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
