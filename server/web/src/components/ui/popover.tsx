import type { ComponentProps } from 'react';
import { Popover as P } from 'radix-ui';
import { cn } from '@/lib/utils';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverAnchor = P.Anchor;

export function PopoverContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content sideOffset={sideOffset} collisionPadding={8} className={cn('bg-popover text-popover-foreground z-50 rounded-md border p-3 shadow-md outline-none', className)} {...props} />
    </P.Portal>
  );
}
