// The one empty state: a short line, muted, where the content would be. No
// illustration, no box: an empty list should take no more room than it needs.
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export function Empty({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('text-muted-foreground font-book px-2 py-1.5 text-[12px]', className)}>{children}</p>
  );
}
