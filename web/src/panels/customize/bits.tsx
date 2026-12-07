// Small pieces the customize panels share: the section heading, the state
// dot, and the line that names the app folder (the "every panel is a file"
// line, with a way to copy the path and to ask the agent).
import { CopyIcon, SparklesIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { IconButton } from '@/ui/ai/icon-button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { ask, type FileState, tilde } from './area';

export function Heading({
  children,
  count,
  about,
}: {
  children: ReactNode;
  count?: number;
  about?: ReactNode;
}) {
  return (
    <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium">
      {children}
      {!!count && <span className="font-book tabular-nums">{count}</span>}
      {about && <span className="font-book min-w-0 truncate text-[11px] opacity-80">· {about}</span>}
    </div>
  );
}

const DOT: Record<FileState | 'saved' | 'undone' | 'yours' | 'shipped', string> = {
  loaded: 'bg-[var(--green)]',
  failed: 'bg-state-failed',
  gone: 'bg-state-blocked',
  saved: 'bg-state-blocked',
  undone: 'bg-state-blocked',
  yours: 'bg-[var(--accent)]',
  shipped: 'bg-border-strong',
};

export function Dot({ state, className }: { state: keyof typeof DOT; className?: string }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[state], className)} />;
}

function Hint({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A path in mono, muted, with copy and (optionally) "ask the agent about it". */
export function PathLine({
  path,
  draft,
  className,
}: {
  path: string | null;
  draft?: string;
  className?: string;
}) {
  return (
    <div className={cn('text-muted-foreground flex h-7 min-w-0 items-center gap-1 text-[11px]', className)}>
      <span className="min-w-0 truncate font-mono">{tilde(path) || '…'}</span>
      {path && (
        <Hint label="Copy the path">
          <IconButton
            label="Copy the path"
            className="size-6"
            onClick={() => void navigator.clipboard?.writeText(path)}
          >
            <CopyIcon />
          </IconButton>
        </Hint>
      )}
      {draft !== undefined && (
        <Hint label="Ask the agent to change it">
          <IconButton label="Ask the agent to change it" className="size-6" onClick={() => ask(draft)}>
            <SparklesIcon />
          </IconButton>
        </Hint>
      )}
    </div>
  );
}

/** "3m ago", "just now". */
export function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
