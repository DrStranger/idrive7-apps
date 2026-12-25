import { useId, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// (16 px on a phone: Safari zooms into anything smaller)
const box = 'scroll-my-28 border-input focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-warn aria-invalid:ring-warn/30 h-11 w-full min-w-0 rounded-sm border bg-transparent px-3 text-base text-white outline-none transition-colors focus-visible:ring-[3px] disabled:opacity-50 sm:text-sm';

/** What is wrong with it stands under it and is read out with it. */
function Field({ label, id, error, hint, className, children }: { label: ReactNode; id: string; error?: string | null; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="text-muted-foreground mb-1.5 block text-xs">
        {label}
      </label>
      {children}
      <div id={id + '-say'} className={cn('mt-1.5 text-xs empty:hidden', error ? 'text-warn' : 'text-muted-foreground')}>
        {error || hint}
      </div>
    </div>
  );
}

export function TextField({ label, error, hint, unit, className, ...props }: Omit<ComponentProps<'input'>, 'id'> & { label: ReactNode; error?: string | null; hint?: ReactNode; unit?: string }) {
  const id = useId();
  return (
    <Field label={label} id={id} error={error} hint={hint} className={className}>
      <div className="relative">
        <input id={id} autoComplete="off" autoCorrect="off" spellCheck={false} aria-invalid={!!error} aria-describedby={id + '-say'} className={cn(box, 'placeholder:text-muted-foreground', unit && 'pr-12')} {...props} />
        {unit && (
          <span className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm" aria-hidden>
            {unit}
          </span>
        )}
      </div>
    </Field>
  );
}

/** The browser's own list: a phone turns it into its wheel. */
export function SelectField({ label, error, hint, dim, className, children, ...props }: Omit<ComponentProps<'select'>, 'id'> & { label: ReactNode; error?: string | null; hint?: ReactNode; /** as a placeholder looks: the choice is not his */ dim?: boolean }) {
  const id = useId();
  return (
    <Field label={label} id={id} error={error} hint={hint} className={className}>
      <div className="relative">
        <select id={id} aria-invalid={!!error} aria-describedby={id + '-say'} className={cn(box, 'bg-background cursor-pointer appearance-none truncate pr-9', dim && 'text-muted-foreground')} {...props}>
          {children}
        </select>
        <ChevronDown className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" aria-hidden />
      </div>
    </Field>
  );
}
