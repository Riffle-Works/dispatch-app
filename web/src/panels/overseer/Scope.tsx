// The Overseer header's two menus. Scope: which project the conversation is
// about (each with its colour dot), or every project. History: past
// conversations by title and age, newest first, the shown one checked.
import { CheckIcon, ChevronDownIcon, HistoryIcon } from 'lucide-react';
import { useState } from 'react';

import { labelColor } from '@/components/colors';
import { call, type Conversation, useProjects } from '@/core/store';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';

import type { Pick } from './shown';

type Scoped = Conversation & { project?: string | null; title?: string | null };

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

function Dot({ name }: { name: string | null }) {
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 rounded-full"
      style={{ background: name ? labelColor(name) : 'var(--text-ghost)' }}
    />
  );
}

/** Every conversation, newest first. */
async function conversations(): Promise<Scoped[]> {
  const r = (await call('overseer.conversations', {} as never)) as { conversations: Scoped[] };
  return [...r.conversations].reverse();
}

/** Shows the latest open conversation about `project`, or a fresh one. */
export async function openScope(project: string | null, choose: (p: Pick) => void) {
  const all = await conversations().catch(() => []);
  const open = all.find((c) => c.state !== 'ended' && (c.project ?? null) === project);
  choose(open ? { id: open.id } : { new: true, project });
}

export function ScopeMenu({ scope, choose }: { scope: string | null; choose: (p: Pick) => void }) {
  const projects = useProjects();
  const name = (id: string | null) => (id ? (projects.find((p) => p.id === id)?.name ?? id) : null);
  const shown = name(scope);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="xs"
            variant="ghost"
            className="text-muted-foreground -ml-1 gap-1.5 px-1.5 text-[12px]"
          />
        }
      >
        <Dot name={shown} />
        {shown ?? 'Main'}
        <ChevronDownIcon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <DropdownMenuItem onClick={() => void openScope(null, choose)}>
          <Dot name={null} /> Main
          {scope === null && <CheckIcon className="ml-auto" />}
        </DropdownMenuItem>
        {projects.length > 0 && <DropdownMenuSeparator />}
        {projects.map((p) => (
          <DropdownMenuItem key={p.id} onClick={() => void openScope(p.id, choose)}>
            <Dot name={p.name || 'Unnamed project'} /> {p.name || 'Unnamed project'}
            {scope === p.id && <CheckIcon className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function HistoryMenu({ shownId, choose }: { shownId: string | null; choose: (p: Pick) => void }) {
  const projects = useProjects();
  const [list, setList] = useState<Scoped[]>([]);
  const [q, setQ] = useState('');
  const name = (id?: string | null) => (id ? (projects.find((p) => p.id === id)?.name ?? id) : null);
  const shown = list.filter((c) => q === '' || (c.title ?? '').toLowerCase().includes(q.toLowerCase()));
  return (
    <DropdownMenu
      onOpenChange={(open) =>
        open &&
        void conversations()
          .then(setList)
          .catch(() => {})
      }
    >
      <DropdownMenuTrigger render={<IconButton label="History" />}>
        <HistoryIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-72">
        {list.length > 8 && (
          <div className="p-1">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Search"
              aria-label="Search conversations"
              className="h-7 text-[12px]"
            />
          </div>
        )}
        {shown.length === 0 && (
          <div className="text-muted-foreground font-book px-2 py-1.5 text-[12px]">None.</div>
        )}
        {shown.map((c) => (
          <DropdownMenuItem key={c.id} onClick={() => choose({ id: c.id })} className="gap-2">
            <Dot name={name(c.project)} />
            <span className="min-w-0 flex-1 truncate">{c.title ?? 'Untitled'}</span>
            {c.id === shownId ? (
              <CheckIcon />
            ) : (
              <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
                {ago(c.updatedAtMs)}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
