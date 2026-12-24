// Past Claude Code chats found by the Sessions filter: what was said in them,
// whichever app they were in (`chat.search`). A click continues one in a
// terminal, in the folder it worked in.
import { HistoryIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ago } from '@/components/followups';
import { call } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { show } from '@/shell/nav';
import { ListRow } from '@/ui/ai/list-row';
import { Spinner } from '@/ui/spinner';

import { resumeCommand, resumeName } from '../session/sidechat';

type Found = CoreMethods['chat.search']['result'];
type Chat = Found['chats'][number];

async function resume(c: Chat) {
  try {
    const t = await call('terminal.run', { command: resumeCommand(c.id), cwd: c.folder ?? null, name: resumeName(c.title) });
    show('terminal', { terminal: t.id });
  } catch (e) {
    toast.error(`Couldn't continue it: ${e}`);
  }
}

export function Chats({ query }: { query: string }) {
  const [found, setFound] = useState<{ query: string; got: Found | string } | null>(null);
  useEffect(() => {
    let live = true;
    // Once typing stops: a search reads files, not a list in memory.
    const t = setTimeout(() => {
      call('chat.search', { query, limit: 30 })
        .then((got) => live && setFound({ query, got }))
        .catch((e) => live && setFound({ query, got: String(e) }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);
  const got = found?.query === query ? found.got : null;
  return (
    <section aria-label="Past chats" className="shadow-hairline-top flex max-h-[50%] min-h-0 shrink-0 flex-col px-1.5 pb-2" data-chats>
      <h2 className="text-muted-foreground font-book flex h-8 shrink-0 items-center gap-2 px-2 text-[12px]">
        Past chats
        {got === null && <Spinner className="size-3" />}
        {got !== null && typeof got !== 'string' && (
          <span className="tabular-nums">
            {got.chats.length === 0 ? 'None' : got.chats.length}
            {got.partial && ', not all searched'}
          </span>
        )}
      </h2>
      {typeof got === 'string' && <p className="text-state-failed font-book px-2 text-[12px]">{got}</p>}
      <div className="min-h-0 overflow-y-auto" role="list">
        {got !== null &&
          typeof got !== 'string' &&
          got.chats.map((c) => (
            <ListRow
              key={c.id}
              role="listitem"
              data-chat={c.id}
              className="h-8 px-2"
              leading={<HistoryIcon />}
              title={
                <span className="flex min-w-0 items-baseline gap-2" title={c.folder ?? undefined}>
                  <span className="max-w-[45%] shrink-0 truncate">{c.title}</span>
                  {c.snippet && (
                    <span className="text-muted-foreground font-book min-w-0 truncate text-[12px]">{c.snippet}</span>
                  )}
                </span>
              }
              date={ago(c.updatedAtMs)}
              onClick={() => void resume(c)}
            />
          ))}
      </div>
    </section>
  );
}
