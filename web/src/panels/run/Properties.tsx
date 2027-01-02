// The run's facts in a column on the right, like a deployment's details:
// how it stands, who runs it, where, how long it took, and its pull request and
// checks when it has them. The GPUI mod showed these in its header line.
import { CircleCheckIcon, CircleXIcon, GitPullRequestIcon, SquareTerminalIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { OwnFollowups } from '@/components/followups';
import { RUN_LIVE, RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import type { Run } from '@/core/store';
import { leftOf, notDoneLabel } from '@/lib/completion';
import { clientName } from '@/lib/names';
import { openTerminal } from '@/panels/terminal/open';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { Button } from '@/ui/button';

import { ago, compact, duration } from './log';

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="text-muted-foreground font-book w-[76px] shrink-0 pl-1.5 text-[12px]">{label}</div>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 text-[13px]">{children}</div>
    </div>
  );
}

const mono = (s: string) => (
  <span className="font-book min-w-0 truncate font-mono text-[12px]" title={s}>
    {s}
  </span>
);
const num = (s: string) => <span className="font-book tabular-nums">{s}</span>;

export function Properties({ run: r, title, terminal }: { run: Run; title: string; terminal?: string }) {
  const live = RUN_LIVE.has(r.state);
  const left = leftOf(r);
  return (
    <aside
      aria-label="Properties"
      className="border-border-subtle flex w-64 shrink-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto border-l-[0.5px] px-2 py-3"
    >
      <Prop label="State">
        <RunStateGlyph state={r.state} />
        {notDoneLabel(r) ?? runStateLabel(r.state)}
      </Prop>
      <Prop label="Task">
        <button
          type="button"
          className="hover:bg-surface-hover rounded-control -mx-1.5 min-w-0 truncate px-1.5 text-left"
          onClick={() => openTaskModal(r.project, r.task)}
        >
          {title}
        </button>
      </Prop>
      <Prop label="Agent">{clientName(r.agent) ?? r.agent}</Prop>
      {r.model && <Prop label="Model">{mono(r.model)}</Prop>}
      <Prop label="Mode">{r.mode === 'manual' ? 'Asks first' : r.mode === 'acceptEdits' ? 'Edits freely' : 'Bypasses asks'}</Prop>
      <Prop label="Branch">{mono(r.worktree.branch)}</Prop>
      <div className="border-border-subtle my-2 border-t-[0.5px]" />
      <Prop label="Started">{num(ago(r.createdAtMs))}</Prop>
      <Prop label={live ? 'Running' : 'Took'}>{num(duration((live ? Date.now() : r.updatedAtMs) - r.createdAtMs))}</Prop>
      <Prop label="Tokens">{num(compact(r.tokens))}</Prop>
      <Prop label="Turns">{num(String(r.turns))}</Prop>
      {r.round > 0 && <Prop label="Review">{num(`round ${r.round}${r.verdict ? ` · ${r.verdict}` : ''}`)}</Prop>}
      {r.pr && (
        <>
          <div className="border-border-subtle my-2 border-t-[0.5px]" />
          <Prop label="Pull request">
            <GitPullRequestIcon className="text-state-ready size-3.5 shrink-0" />
            <a href={r.pr.url} target="_blank" rel="noreferrer" className="truncate hover:underline">
              #{r.pr.number}
            </a>
            <span className="text-muted-foreground font-book truncate text-[12px]">
              {r.pr.state}
              {r.pr.ci ? ` · ${r.pr.ci}` : ''}
            </span>
          </Prop>
        </>
      )}
      {(r.checks?.length ?? 0) > 0 && (
        <>
          <div className="text-muted-foreground mt-2 flex h-7 items-center px-1.5 text-[11px] font-medium">Checks</div>
          {r.checks!.map((c) => (
            <div key={c.name} title={c.command} className="flex h-7 items-center gap-2 px-1.5 text-[13px]">
              {c.ok ? (
                <CircleCheckIcon className="text-state-landing size-3.5 shrink-0" />
              ) : (
                <CircleXIcon className="text-state-failed size-3.5 shrink-0" />
              )}
              <span className="min-w-0 truncate">{c.name}</span>
            </div>
          ))}
        </>
      )}
      {/* Why it stopped; a landing note is already in the log. */}
      {r.reason && (['failed', 'stopped', 'checks-failed'].includes(r.state) || notDoneLabel(r)) && (
        <p className="text-muted-foreground font-book mt-3 px-1.5 text-[12px] leading-snug [overflow-wrap:anywhere]">
          {r.reason}
        </p>
      )}
      {left && (
        <div className="mt-3 px-1.5 text-[12px] leading-snug">
          <div className="text-muted-foreground text-[11px] font-medium">Left to do, its agent says</div>
          <p className="font-book mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{left}</p>
        </div>
      )}
      {terminal && (
        <Button size="xs" variant="ghost" className="mt-2 self-start" onClick={() => openTerminal(terminal)}>
          <SquareTerminalIcon /> Show the raw terminal
        </Button>
      )}
      <OwnFollowups run={r.id} className="-mx-0.5 mt-3" />
    </aside>
  );
}
