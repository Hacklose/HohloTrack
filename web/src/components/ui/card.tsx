import * as React from 'react';
import { cn } from './button';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('card rounded-lg border', className)} {...props} />
  ),
);
Card.displayName = 'Card';
