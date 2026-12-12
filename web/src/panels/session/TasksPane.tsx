// The session's background work in the dock, like Claude Code's tasks pane:
// the shell commands it runs in the background and the subagents it starts
// (the core reads them from its transcript, `session.tasks`), each with its
// state and age. A row opens its output (`session.taskOutput`, followed while
// it runs); Stop signals a running command (`session.taskStop`).
import { SquareIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { StateDot } from '@/components/session-state';
import { call } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { IconButton } from '@/ui/ai/icon-button';
import { Spinner } from '@/ui/spinner';
import { ListRow } from '@/ui/ai/list-row';

import type { Session } from '../sessions/model';
import { age, dotState } from './tasks';
import { Tip } from './tip';

type List = CoreMethods['session.tasks']['result'];
type Task = List['tasks'][number];

/** Calls `f` now and every `ms` while `on`, one call in flight at a time. */
function usePoll(on: boolean, ms: number, f: () => Promise<void>, deps: unknown[]) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!on) return;
    let stop = false;
    void (async () => {
      while (!stop) {
        if (!document.hidden) await ref.current().catch(() => {});
        await new Promise((r) => setTimeout(r, ms));
      }
    })();
    return () => {
      stop = true;
    };
  }, [on, ms, ...deps]);
}

function Output({ session, task }: { session: string; task: Task }) {
  const [text, setText] = useState<string | null>(null);
  const pre = useRef<HTMLPreElement>(null);
  usePoll(true, task.state === 'running' ? 1500 : 60_000, async () => {
    const o = await call('session.taskOutput', { session, task: task.id });
    setText((o.skipped > 0 ? '…\n' : '') + o.text);
  }, [session, task.id, task.state]);
  useEffect(() => {
    const el = pre.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  if (task.kind === 'agent')
    return null;
  return (
    <pre
      ref={pre}
      data-task-output={task.id}
      className="bg-surface-control text-foreground mx-2 mb-2 max-h-72 overflow-auto rounded-[6px] p-2 font-mono text-[11px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]"
    >
      {text === null ? '…' : text.trim() === '' ? 'No output.' : text}
    </pre>
  );
}

export function TasksPane({ session: s, visible }: { session: Session; visible: boolean }) {
  const [list, setList] = useState<List | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  usePoll(visible, 2000, async () => {
    try {
      setList(await call('session.tasks', { session: s.id }));
      setErr(null);
    } catch (e) {
      setErr(String(e));
    }
  }, [s.id]);

  const stop = async (t: Task) => {
    try {
      await call('session.taskStop', { session: s.id, task: t.id });
      setList(await call('session.tasks', { session: s.id }));
    } catch (e) {
      setErr(String(e));
    }
  };

  const tasks = [...(list?.tasks ?? [])].reverse();
  return (
    <div className="flex h-full min-h-0 flex-col">
      {err && <p className="text-state-failed font-book px-3 pb-1 text-[12px]">{err}</p>}
      {!list ? (
        <Empty className="m-auto">
          <Spinner />
        </Empty>
      ) : !list.known ? (
        <Empty className="m-auto">No transcript.</Empty>
      ) : tasks.length === 0 ? (
        <Empty className="m-auto">No tasks.</Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="list">
          {tasks.map((t) => (
            <div key={t.id} data-task={t.id}>
              <ListRow
                role="listitem"
                className="h-8 px-2"
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <span title={t.exitCode != null ? `${t.state} (exit ${t.exitCode})` : t.state} aria-label={t.state} className="flex shrink-0">
                      <StateDot state={dotState(t.state)} className="size-1.5" />
                    </span>
                    <span className="truncate">{t.title}</span>
                  </span>
                }
                trailing={
                  <span className="font-book flex shrink-0 items-center gap-2 text-[12px]">
                    <span className="text-muted-foreground w-8 text-right tabular-nums">{age(t)}</span>
                    {t.state === 'running' && t.kind === 'shell' && (
                      <Tip label="Stop">
                        <IconButton
                          label="Stop"
                          className="size-6"
                          onClick={(e) => {
                            e.stopPropagation();
                            void stop(t);
                          }}
                        >
                          <SquareIcon />
                        </IconButton>
                      </Tip>
                    )}
                  </span>
                }
                onClick={() => setOpen((o) => (o === t.id ? null : t.id))}
              />
              {open === t.id && (
                <>
                  {t.command && (
                    <p className="text-muted-foreground px-3 pb-1 font-mono text-[11px] [overflow-wrap:anywhere]">
                      $ {t.command}
                    </p>
                  )}
                  <Output session={s.id} task={t} />
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
