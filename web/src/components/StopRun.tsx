// Stop a run in one click (`run.stop`), then it says Stopped. On the run's row
// in the Overseer chat, Going out, Needs you, the task page and the run page.
import { SquareIcon } from 'lucide-react';
import { useState } from 'react';

import { call } from '@/core/store';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';

export function StopButton({
  stop,
  label = 'Stop',
  className,
}: {
  /** What stopping does; rejects with the core's words. */
  stop: () => Promise<unknown>;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'stopping' | 'stopped'>('idle');
  const [error, setError] = useState<string | null>(null);
  if (state === 'stopped') return <span className={cn('text-muted-foreground font-book text-[11px]', className)}>Stopped</span>;
  return (
    <>
      {error && (
        <span role="alert" className="text-state-failed font-book max-w-48 truncate text-[11px]" title={error}>
          {error}
        </span>
      )}
      <Button
        size="xs"
        variant="secondary"
        className={className}
        disabled={state === 'stopping'}
        onClick={(e) => {
          // A row that opens on click stays put.
          e.stopPropagation();
          setState('stopping');
          setError(null);
          stop()
            .then(() => setState('stopped'))
            .catch((err) => {
              setError(`Not stopped: ${String((err as { message?: string })?.message ?? err)}`);
              setState('idle');
            });
        }}
      >
        <SquareIcon className="fill-current" />
        {state === 'stopping' ? 'Stopping…' : label}
      </Button>
    </>
  );
}

/** Stop a run by id. */
export function StopRun({ run, className }: { run: string; className?: string }) {
  return <StopButton className={className} stop={() => call('run.stop', { run })} />;
}
