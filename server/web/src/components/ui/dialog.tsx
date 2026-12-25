import type { ComponentProps, ReactNode } from 'react';
import { Dialog as D } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Dialog = D.Root;

/** A question or a word over the page: a title, what it says, the buttons. */
export function DialogContent({ title, children, actions, className, ...props }: Omit<ComponentProps<typeof D.Content>, 'title'> & { title: ReactNode; actions?: ReactNode }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/60" />
      <D.Content className={cn('bg-popover text-popover-foreground dash-dialog rounded-md border p-6 outline-none', className)} aria-describedby={undefined} {...props}>
        <D.Title className="pr-8 text-lg font-bold text-white">{title}</D.Title>
        <div className="mt-3 text-sm">{children}</div>
        {actions && <div className="mt-6 flex flex-wrap justify-end gap-2">{actions}</div>}
        <D.Close className="text-muted-foreground hover:text-foreground dash-dialog-x" aria-label="Закрыть">
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}
