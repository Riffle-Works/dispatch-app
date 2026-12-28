// The run page, as defaults/mods/run shows it: one agent's run as a readable
// log instead of its terminal, what it waits on you for (with its answers),
// then its security pass and its changes once it has ended, and a box that talks to its agent
// (`run.message`); an ended run offers a new one instead. Its facts sit in a
// column on the right. A teammate's run (their core runs it) is read-only:
// its log, and a box that writes to their agent (`message.send`).
// Opened with `show('run', { run, terminal? })`.
import { CircleAlertIcon, MessageCircleQuestionIcon, PlaneLandingIcon, ShieldCheckIcon } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import { AskCard } from '@/components/AskCard';
import { isAsk } from '@/components/asks';
import { Refused, Undoable, useAnswer } from '@/components/attention';
import { Empty } from '@/components/Empty';
import { RUN_ENDED, RUN_LIVE, RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import { StopRun } from '@/components/StopRun';
import { TryAgain } from '@/components/usage';
import { call, type Item, type Run, useCoreState, useList, useOverseer, useProjects, useRuns, useTasks } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { useFrame } from '@/shell/frame';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { Button } from '@/ui/button';

import { useComposer } from '@/lib/composer';
import { clientName, plainTodo, taskName } from '@/lib/names';
import { isOutOfUsage, outOfUsageWords } from '@/lib/usage';

import { useDiff, useRunLog } from './data';
import type { Focus } from './Diff';
import { rows as toRows } from './log';
import { LogView } from './LogView';
import { Properties } from './Properties';
import { Security } from './Security';

const Diff = lazy(() => import('./Diff'));

type Args = { run?: string; terminal?: string };
type Teammate = {
  run?: string;
  who?: string;
  address?: string;
  client?: string;
  state?: string;
  task?: string;
  label?: string;
};

const choiceLabel = (c: string) => (c[0]?.toUpperCase() ?? '') + c.slice(1).replace(/[-_]/g, ' ');
const itemLabel = (it: Item) =>
  it.gateType === 'tool-approval'
    ? 'Tool approval'
    : ({ question: 'Question', review: 'Ready to land', failed: 'Run failed' } as Record<string, string>)[it.kind] ??
      'Needs you';

/** The run to show: the one asked for, else the last one shown (⌘K opens it bare). */
function useTarget(): Args {
  const args = usePanelArgs<Args>('run');
  const [last] = useState<Args>(() => {
    try {
      return JSON.parse(localStorage.getItem('run.last') ?? '{}') as Args;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (!args.run) return;
    try {
      localStorage.setItem('run.last', JSON.stringify({ run: args.run, terminal: args.terminal }));
    } catch {}
  }, [args.run, args.terminal]);
  return args.run ? args : last;
}

function Waiting({ it, onReply }: { it: Item; onReply: (it: Item) => void }) {
  const { busy, done, held, refused, go, undo } = useAnswer(it);
  const Icon =
    it.kind === 'question' ? MessageCircleQuestionIcon : it.kind === 'review' ? PlaneLandingIcon : it.kind === 'failed' ? CircleAlertIcon : ShieldCheckIcon;
  return (
    <div className="flex flex-col gap-1.5 py-1.5">
      <div
        className={`flex items-center gap-1.5 text-[11px] font-medium ${it.kind === 'review' ? 'text-state-ready' : it.kind === 'failed' ? 'text-state-failed' : 'text-state-waiting'}`}
      >
        <Icon className="size-3" />
        {itemLabel(it)}
      </div>
      <p className="font-book text-[13px] leading-snug [overflow-wrap:anywhere]">{it.asked?.text ?? plainTodo(it.todo, it.names)}</p>
      {held ? (
        <Undoable onUndo={undo} />
      ) : (
        <div className="flex flex-wrap gap-1">
          {it.choices.map((c, i) => (
            <Button
              key={c}
              size="xs"
              variant={i === 0 ? 'default' : 'ghost'}
              // Answered, it waits for the core to take it off the list.
              disabled={busy !== null || done !== null}
              onClick={() => (c === 'reply' ? onReply(it) : void go(c))}
            >
              {choiceLabel(c)}
            </Button>
          ))}
        </div>
      )}
      {!held && <Refused why={refused} />}
    </div>
  );
}

export default function RunPage() {
  const frame = useFrame();
  const core = useCoreState();
  const at = useTarget();
  const runs = useRuns();
  const tasks = useTasks();
  const projects = useProjects();
  const teammates = useList<Teammate>('teammates');
  const overseer = useOverseer();
  const { draft, setDraft, sending, said, setSaid, send: deliver } = useComposer(at.run);
  // The question a run's words answer, kept with them: an answer half typed
  // for one run is still an answer when you come back to it.
  const [replies, setReplies] = useState<Readonly<Record<string, Item | null>>>({});
  const replyTo = replies[at.run ?? ''] ?? null;
  const setReplyTo = (it: Item | null) => setReplies((r) => ({ ...r, [at.run ?? '']: it }));
  const [focus, setFocus] = useState<Focus | null>(null);

  const r: Run | undefined = runs.find((x) => x.id === at.run);
  const theirs = r ? undefined : teammates.find((s) => s.run === at.run);
  const task = tasks.find((t) => t.id === (r?.task ?? theirs?.task) && (!r || t.project === r.project));
  const title =
    (task && taskName(task.key, typeof task.fields.title === 'string' ? task.fields.title : null)) ||
    theirs?.label ||
    'A task';
  // The run goes by its agent: `Claude Code`, or a teammate's.
  const agent = clientName(r?.agent ?? theirs?.client) ?? 'Run';
  const project = projects.find((p) => p.id === (r?.project ?? task?.project));
  const state = r?.state ?? (theirs ? (theirs.state === 'ended' || theirs.state === 'done' ? 'closed' : 'working') : '');
  const live = RUN_LIVE.has(state);
  const ended = RUN_ENDED.has(state);

  const log = useRunLog(r || theirs ? at.run : undefined);
  const list = useMemo(() => (log ? toRows(log, { state, worktree: r?.worktree }) : []), [log, state, r?.worktree]);
  // Findings link into the changes, so a run with some reads them even while live.
  const findings = (r?.security?.findings.length ?? 0) > 0;
  const showDiff = !!r && (!live || findings);
  const diff = useDiff(r?.id, r?.state, showDiff);
  // A security item's answer is the Security section's Send back to fix.
  const waiting = useMemo(
    () => overseer.items.filter((it) => it.run === at.run && it.kind !== 'security'),
    [overseer.items, at.run]
  );
  // Out of usage with its ask answered Leave stopped: it can still go on where it stopped.
  const leftStopped = !!r && isOutOfUsage(r) && !waiting.some((it) => it.kind === 'usage-limit');
  useEffect(() => setFocus(null), [at.run]);

  const send = () =>
    deliver(
      async (text) => {
        if (!at.run) return null;
        if (replyTo) {
          await call('overseer.answer', { item: replyTo.item, choice: 'reply', body: text });
          setReplyTo(null);
          return null;
        }
        if (theirs?.address) {
          await call('message.send', { to: [theirs.address], body: text });
          return { ok: true, text: `Sent to ${theirs.who ?? 'their'} agent.` };
        }
        await call('run.message', { run: at.run, text });
        return null;
      },
      (e) => `Not sent: ${e}`
    );

  const again = async () => {
    if (!r) return;
    try {
      const started = await call('run.start', { project: r.project, task: r.task, agent: r.agent });
      if (started?.id) show('run', { run: started.id });
    } catch (e) {
      setSaid({ ok: false, text: `No new run: ${e}` });
    }
  };

  const found = r || theirs;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        {found ? (
          <nav aria-label="Where" className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
            {project && (
              <>
                <button
                  type="button"
                  className="hover:text-foreground shrink-0 font-medium"
                  onClick={() => show('board', { project: project.id })}
                >
                  {project.name || 'Unnamed project'}
                </button>
                <span aria-hidden>›</span>
              </>
            )}
            {task ? (
              <button
                type="button"
                className="hover:text-foreground max-w-[320px] truncate"
                onClick={() => openTaskModal(task.project, task.id)}
              >
                {title}
              </button>
            ) : (
              <span className="truncate">{title}</span>
            )}
            <span aria-hidden>›</span>
            <span className="text-foreground font-book shrink-0" title={at.run}>
              {agent}
            </span>
          </nav>
        ) : (
          <div className="truncate pl-1 font-medium">Run</div>
        )}
        <div className="flex-1" />
        {r && live && <StopRun key={r.id} run={r.id} />}
        {found && (
          <span className="font-book flex shrink-0 items-center gap-1.5 pr-1 text-[12px]">
            <RunStateGlyph state={state} />
            {theirs ? `${theirs.who ?? 'A teammate'}'s run` : r && isOutOfUsage(r) ? 'Out of usage' : runStateLabel(state)}
          </span>
        )}
      </PanelHeader>

      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !at.run ? (
        <Empty className="m-auto">No run open.</Empty>
      ) : !found ? (
        <Empty className="m-auto">Run not found.</Empty>
      ) : (
        <div className="shadow-hairline-top flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <LogView
              key={at.run}
              rows={list}
              empty={
                <Empty className="px-0">
                  {log === null
                    ? "Reading the run's log…"
                    : "Nothing in the log yet. The agent's words and steps appear here as it works."}
                </Empty>
              }
              after={
                r && log !== null && (showDiff || r.security) ? (
                  <>
                    <Security run={r} onShow={(f) => setFocus((was) => ({ path: f.file, line: f.line, n: (was?.n ?? 0) + 1 }))} />
                    {showDiff && (
                      <Suspense fallback={null}>
                        <Diff diff={diff} focus={focus} />
                      </Suspense>
                    )}
                  </>
                ) : undefined
              }
            />
            <div className="mx-auto flex w-full max-w-[720px] flex-col gap-1.5 px-4 pt-1 pb-3">
              {waiting.map((it) =>
                isAsk(it) ? <AskCard key={it.item} it={it} pinned /> : <Waiting key={it.item} it={it} onReply={setReplyTo} />
              )}
              {said && (
                <div
                  className={`font-book flex items-start gap-1.5 text-[12px] ${said.ok ? 'text-muted-foreground' : 'text-state-failed'}`}
                >
                  {!said.ok && <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />}
                  {said.text}
                </div>
              )}
              {theirs && (
                <p className="text-muted-foreground font-book text-[12px]">
                  {theirs.who ?? 'A teammate'}'s run: you can read and write, not approve or stop.
                </p>
              )}
              {ended && !replyTo ? (
                <div className="flex h-7 items-center gap-2">
                  <span className="text-muted-foreground font-book flex-1 text-[12px]">
                    {r && leftStopped ? outOfUsageWords(r.failure) : 'Ended.'}
                  </span>
                  {r && leftStopped && <TryAgain target={{ run: r.id }} />}
                  {r && (
                    <Button size="sm" onClick={() => void again()}>
                      Start a new run
                    </Button>
                  )}
                </div>
              ) : (
                (!theirs || theirs.address) && (
                  <PromptBar
                    value={draft}
                    onChange={setDraft}
                    onSubmit={() => void send()}
                    disabled={sending}
                    placeholder={
                      replyTo
                        ? 'Your answer, then Enter'
                        : theirs
                          ? 'Write to their agent'
                          : 'Message the agent'
                    }
                    ariaLabel="Message the run's agent"
                  />
                )
              )}
            </div>
          </main>
          {r && <Properties run={r} title={title} terminal={at.terminal} />}
        </div>
      )}
    </div>
  );
}
