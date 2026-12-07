// A session's or terminal's state as a dot and a word: one colour per state,
// shared by the Sessions list and the Terminal's tabs so both read the same.
// A teammate's session is a ring, not a dot: it waits on its person, not you.
import { cn } from '@/lib/utils';

export type SessionState = 'working' | 'blocked' | 'done' | 'idle' | 'error' | 'stalled' | 'ended';

const TONE: Record<SessionState, { dot: string; ink: string }> = {
  working: { dot: 'bg-state-landing', ink: 'text-state-landing' },
  blocked: { dot: 'bg-state-waiting', ink: 'text-state-waiting' },
  error: { dot: 'bg-state-failed', ink: 'text-state-failed' },
  stalled: { dot: 'bg-state-failed', ink: 'text-state-failed' },
  done: { dot: 'bg-state-review', ink: 'text-state-review' },
  idle: { dot: 'bg-state-blocked', ink: 'text-muted-foreground' },
  ended: { dot: 'bg-state-blocked', ink: 'text-muted-foreground' },
};

export function stateTone(state: string | null | undefined) {
  return TONE[(state ?? 'idle') as SessionState] ?? TONE.idle;
}

export function StateDot({
  state,
  ring = false,
  className,
}: {
  state: string | null | undefined;
  ring?: boolean;
  className?: string;
}) {
  const t = stateTone(state);
  return (
    <span
      aria-hidden
      className={cn(
        'size-2 shrink-0 rounded-full',
        ring ? cn('border-[1.5px] bg-transparent', t.ink, 'border-current') : t.dot,
        className
      )}
    />
  );
}
