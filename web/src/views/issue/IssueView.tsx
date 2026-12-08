// The issue page (app lane U3), laid out like Linear's: the title and
// description edited in place, the issue's reactions and a resource button,
// sub-issues, relations, resources, then the activity feed with the
// composer; the properties rail on the right. `IssueCopyActions` (copy ID,
// link and branch name) goes in the host's header.
//
// The view takes its data and writes as props (`useIssue`,
// `useIssueActions`), so the dev gallery renders it from fixtures.
import { CircleAlertIcon, GitBranchIcon, HashIcon, LinkIcon, PaperclipIcon, XIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { inTauri } from '@/core/store';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { ActivityFeed, ReactionBar } from './Feed';
import type { IssueActions, IssueData } from './data';
import { BodyField, TitleField } from './Editable';
import { FailContext, useRun } from './parts';
import { Rail } from './Rail';
import { AddResource, Relations, Resources, SubIssues } from './Sections';

/** `dispatch://task/<project>/<KEY>`: what "copy link" puts on the clipboard. */
export const issueLink = (d: Pick<IssueData, 'task' | 'key'>) =>
  `dispatch://task/${encodeURIComponent(d.task.project)}/${encodeURIComponent(d.key)}`;

/** The branch name, from `task.branch`, else Linear's shape from the key and title. */
export const branchName = (d: Pick<IssueData, 'branch' | 'key' | 'task'>) =>
  d.branch ??
  `${d.key.toLowerCase()}-${String(d.task.fields.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)}`.replace(/-$/, '');

type CopyKind = 'id' | 'link' | 'branch';
const COPY: { kind: CopyKind; label: string; keys: string; icon: ReactNode }[] = [
  { kind: 'link', label: 'Copy link', keys: '⌘⇧,', icon: <LinkIcon /> },
  { kind: 'id', label: 'Copy ID', keys: '⌘.', icon: <HashIcon /> },
  { kind: 'branch', label: 'Copy git branch name', keys: '⌘⇧.', icon: <GitBranchIcon /> },
];

function copyText(d: IssueData, kind: CopyKind) {
  return kind === 'id' ? d.key : kind === 'link' ? issueLink(d) : branchName(d);
}

/** Copy ID, link and branch: three icon buttons, and Linear's shortcuts while the page is open. */
export function IssueCopyActions({ data, className }: { data: IssueData; className?: string }) {
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const copy = useCallback(
    (kind: CopyKind) => {
      void navigator.clipboard?.writeText(copyText(data, kind)).then(() => {
        setCopied(kind);
        setTimeout(() => setCopied((k) => (k === kind ? null : k)), 1400);
      });
    },
    [data]
  );
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const kind = e.key === '.' && !e.shiftKey ? 'id' : (e.key === '<' || e.key === ',') && e.shiftKey ? 'link' : (e.key === '>' || e.key === '.') && e.shiftKey ? 'branch' : null;
      if (!kind) return;
      e.preventDefault();
      copy(kind);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [copy]);
  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      {COPY.map((c) => (
        <Tooltip key={c.kind}>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-xs" aria-label={c.label} onClick={() => copy(c.kind)} className={cn(copied === c.kind && 'text-primary')} />
            }
          >
            {c.icon}
          </TooltipTrigger>
          <TooltipContent>
            {copied === c.kind ? 'Copied' : c.label}
            <span className="text-muted-foreground ml-1.5">{c.keys}</span>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** Files dropped on the window attach to the issue (Tauri gives their paths). */
function useFileDrop(onFiles: (paths: string[]) => void) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!inTauri) return;
    let stop: (() => void) | undefined;
    let live = true;
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((e) => {
          const p = e.payload;
          if (p.type === 'enter' || p.type === 'over') setOver(true);
          else if (p.type === 'leave') setOver(false);
          else if (p.type === 'drop') {
            setOver(false);
            if (p.paths.length) onFiles(p.paths);
          }
        })
        .then((un) => (live ? (stop = un) : un()))
    );
    return () => {
      live = false;
      stop?.();
    };
  }, [onFiles]);
  return over;
}

function Page({ data, actions, children }: { data: IssueData; actions: IssueActions; children?: ReactNode }) {
  const run = useRun();
  const t = data.task;
  const save = (k: 'title' | 'body') => (v: string) => run(`${k === 'title' ? 'Title' : 'Description'} not saved`, actions.set({ [k]: v }));
  const over = useFileDrop(
    useCallback(
      (paths: string[]) => {
        for (const p of paths) void run(`${p.split('/').pop()} not attached`, actions.attach(p));
      },
      [actions, run]
    )
  );
  return (
    <div className="relative flex min-h-0 flex-1">
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-bench-scroll>
        <div className="mx-auto flex w-full max-w-[760px] flex-col px-6 pt-6 pb-10">
          <TitleField value={String(t.fields.title ?? '')} onSave={save('title')} />
          <div className="mt-2">
            <BodyField value={typeof t.fields.body === 'string' ? t.fields.body : ''} onSave={save('body')} />
          </div>
          <div className="mt-3 flex items-center gap-1">
            <ReactionBar
              target={`task:${t.id}`}
              reactions={data.reactions[`task:${t.id}`]}
              me={data.me}
              onToggle={(target, emoji) => void run('Reaction not saved', actions.react(target, emoji))}
            />
            <AddResource actions={actions}>
              <PaperclipIcon />
            </AddResource>
          </div>
          <SubIssues data={data} actions={actions} />
          <Relations data={data} actions={actions} />
          <Resources data={data} actions={actions} />
          {children}
          <ActivityFeed data={data} actions={actions} />
        </div>
      </main>
      <Rail data={data} actions={actions} />
      {over && (
        <div className="border-primary bg-primary/5 text-primary pointer-events-none absolute inset-2 flex items-center justify-center rounded-[10px] border-2 border-dashed text-[13px] font-medium">
          Drop to attach to {data.key}
        </div>
      )}
    </div>
  );
}

/**
 * The whole page below the host's header. `children` are extra sections
 * shown above the activity (the task panel's runs and mail).
 */
export function IssueView({ data, actions, children }: { data: IssueData; actions: IssueActions; children?: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [data.task.id]);
  return (
    <FailContext.Provider value={setError}>
      <div className="shadow-hairline-top flex min-h-0 flex-1 flex-col">
        {error && (
          <div role="alert" className="text-state-failed bg-state-failed/5 font-book flex items-center gap-1.5 px-4 py-1.5 text-[12px]">
            <CircleAlertIcon className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate" title={error}>
              {error}
            </span>
            <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => setError(null)}>
              <XIcon />
            </Button>
          </div>
        )}
        <Page data={data} actions={actions}>
          {children}
        </Page>
      </div>
    </FailContext.Provider>
  );
}
