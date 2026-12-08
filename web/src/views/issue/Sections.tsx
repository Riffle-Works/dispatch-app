// The issue page's middle sections: sub-issues with their progress,
// relations (blocked by, blocks, related, duplicate of), and resources
// (attached files and titled links).
import { FileIcon, FileImageIcon, LinkIcon, PlusIcon, XIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';
import { call, type Task } from '@/core/store';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { PersonAvatar, PriorityPicker, PropertyMenu, PropertyTrigger, StatusPicker } from '@/ui/properties';

import { type IssueActions, type IssueData, list, type Relation } from './data';
import { ProgressRing, Section, useRun } from './parts';

const DONE = new Set(['done', 'landed', 'canceled', 'cancelled', 'duplicate']);
const titleOf = (t: Task) => String(t.fields.title ?? t.id);
const keyOf = (t: Task) => t.key || t.id;

/** One field of another task (a sub-issue), with its revision as `base`. */
const setOn = (t: Task, k: 'status' | 'priority', v: string) =>
  call('task.set', { project: t.project, id: t.id, [k]: v, base: { [k]: t.revs[k] ?? 0 } });

/** One issue as a dense row: status, key, title, then whatever trails it. */
function IssueRow({
  task,
  onOpen,
  leading,
  trailing,
}: {
  task: Task;
  onOpen: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="group hover:bg-surface-hover flex h-8 items-center gap-2 rounded-[6px] pr-1 pl-1.5">
      {leading ?? <StatusGlyph status={String(task.fields.status ?? 'backlog')} />}
      <Button
        variant="ghost"
        size="xs"
        onClick={onOpen}
        className="text-foreground hover:text-foreground h-7 min-w-0 flex-1 justify-start gap-2 px-0 text-[13px] font-normal"
      >
        <span className="text-muted-foreground font-book w-[64px] shrink-0 truncate text-left text-[12px] tabular-nums">
          {keyOf(task)}
        </span>
        <span className="truncate">{titleOf(task)}</span>
      </Button>
      {trailing}
    </div>
  );
}

// ---------------------------------------------------------------- sub-issues

export function SubIssues({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const kids = data.children;
  const done = kids.filter((c) => DONE.has(String(c.fields.status))).length;
  if (kids.length === 0 && !adding) return null;
  const add = async () => {
    const title = draft.trim();
    if (!title) return setAdding(false);
    setDraft('');
    await run('Sub-issue not created', actions.createSubIssue(title));
  };
  return (
    <Section
      title="Sub-issues"
      count={
        kids.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <ProgressRing done={done} total={kids.length} />
            {done}/{kids.length}
          </span>
        )
      }
      actions={
        <Button variant="ghost" size="icon-xs" aria-label="Add sub-issue" onClick={() => setAdding(true)}>
          <PlusIcon />
        </Button>
      }
    >
      <div className="flex flex-col">
        {kids.map((c) => (
          <IssueRow
            key={c.id}
            task={c}
            onOpen={() => actions.open(c.id)}
            leading={
              <StatusPicker
                variant="icon"
                value={String(c.fields.status ?? 'backlog')}
                statuses={data.statuses}
                onChange={(status) => void run('Status not changed', setOn(c, 'status', status))}
              />
            }
            trailing={
              <span className="flex items-center gap-0.5">
                <PriorityPicker
                  variant="icon"
                  value={String(c.fields.priority ?? 'none')}
                  onChange={(priority) => void run('Priority not changed', setOn(c, 'priority', priority))}
                />
                <PersonAvatar address={typeof c.fields.assignee === 'string' ? c.fields.assignee : null} />
              </span>
            }
          />
        ))}
        {adding && (
          <div className="flex h-8 items-center gap-2 pl-1.5">
            <StatusGlyph status="backlog" />
            <Input
              autoFocus
              value={draft}
              placeholder="Sub-issue title"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void add()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add();
                if (e.key === 'Escape') {
                  setDraft('');
                  setAdding(false);
                }
              }}
              className="h-7 flex-1 text-[13px]"
            />
          </div>
        )}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- relations

const RELATIONS: { kind: Relation; title: string; add: string }[] = [
  { kind: 'blockedBy', title: 'Blocked by', add: 'Blocked by…' },
  { kind: 'blocks', title: 'Blocking', add: 'Blocking…' },
  { kind: 'relatedTo', title: 'Related', add: 'Related to…' },
  { kind: 'duplicateOf', title: 'Duplicate of', add: 'Duplicate of…' },
];

/** The tasks a relation names, with ids we cannot find kept as bare rows. */
function related(data: IssueData, kind: Relation): (Task | string)[] {
  if (kind === 'blocks') return data.blocks;
  const f = data.task.fields[kind];
  const ids = kind === 'duplicateOf' ? (typeof f === 'string' && f ? [f] : []) : list(f);
  return ids.map((id) => data.siblings.find((x) => x.id === id || x.key === id) ?? id);
}

export function Relations({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const [kind, setKind] = useState<Relation | null>(null);
  const groups = RELATIONS.map((r) => ({ ...r, items: related(data, r.kind) })).filter((g) => g.items.length > 0);
  const options = useMemo(
    () =>
      data.siblings
        .filter((x) => x.id !== data.task.id)
        .map((x) => ({ value: x.id, label: titleOf(x), keywords: [x.id, x.key ?? ''], detail: keyOf(x) })),
    [data.siblings, data.task.id]
  );
  const statusOf = (id: string) => String(data.siblings.find((x) => x.id === id)?.fields.status ?? 'backlog');
  const adder = (
    <div className="relative flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Add relation" />}>
          <PlusIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {RELATIONS.map((r) => (
            <DropdownMenuItem key={r.kind} onClick={() => setKind(r.kind)}>
              {r.add}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* The task picker opens where the menu was, once a kind is chosen. */}
      <PropertyMenu
        placeholder={RELATIONS.find((r) => r.kind === kind)?.add ?? 'Add relation…'}
        options={options}
        open={kind !== null}
        onOpenChange={(o) => !o && setKind(null)}
        align="end"
        onSelect={(id) => {
          const k = kind;
          setKind(null);
          if (k && id) void run('Relation not added', actions.relate(k, id));
        }}
        icon={(o) => <StatusGlyph status={statusOf(o.value)} />}
        trigger={<PropertyTrigger variant="icon" label="" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 size-6 opacity-0" />}
      />
    </div>
  );
  return (
    <Section title="Relations" actions={adder}>
      {groups.length === 0 ? (
        <p className="text-muted-foreground font-book px-1.5 py-1 text-[12px]">No relations. Mark what blocks this or what it duplicates.</p>
      ) : (
        groups.map((g) => (
          <div key={g.kind} className="flex flex-col">
            <div className="text-muted-foreground font-book flex h-6 items-center px-1.5 text-[11px]">{g.title}</div>
            {g.items.map((it) =>
              typeof it === 'string' ? (
                <div key={it} className="text-muted-foreground font-book flex h-8 items-center px-1.5 text-[12px]">
                  {it} (not found)
                </div>
              ) : (
                <IssueRow
                  key={it.id}
                  task={it}
                  onOpen={() => actions.open(it.id)}
                  trailing={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${g.title.toLowerCase()} ${keyOf(it)}`}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      onClick={() => void run('Relation not removed', actions.relate(g.kind, it.id, true))}
                    >
                      <XIcon />
                    </Button>
                  }
                />
              )
            )}
          </div>
        ))
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- resources

type Attachment = { name: string; mime?: string; bytes?: number; title?: string };
type Link = { url: string; title?: string };

const size = (b?: number) =>
  b === undefined ? '' : b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 ** 2).toFixed(1)} MB`;
/** Only web links open: a `javascript:` or `file:` URL from an import or a teammate stays inert. */
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);
const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

/** "Add link" and "Attach file" as small forms in a popover. */
export function AddResource({ actions, children }: { actions: IssueActions; children: ReactNode }) {
  const run = useRun();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState('');
  const submit = async () => {
    const ok = file.trim()
      ? await run('Not attached', actions.attach(file.trim(), title.trim() || undefined))
      : url.trim()
        ? await run('Link not added', actions.link(url.trim(), title.trim() || undefined))
        : false;
    if (ok) {
      setUrl('');
      setTitle('');
      setFile('');
      setOpen(false);
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Add link or file" />}>{children}</PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-1.5">
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Input autoFocus placeholder="https://… link" value={url} onChange={(e) => setUrl(e.target.value)} className="h-7 text-[13px]" />
          <Input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} className="h-7 text-[13px]" />
          <Input
            placeholder="or a file path to attach — or drop a file on the page"
            value={file}
            onChange={(e) => setFile(e.target.value)}
            className="h-7 font-mono text-[12px]"
          />
          <div className="flex justify-end gap-1.5 pt-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="xs" disabled={!url.trim() && !file.trim()}>
              {file.trim() ? 'Attach' : 'Add link'}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function Resources({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const files = (Array.isArray(data.task.fields.attachments) ? data.task.fields.attachments : []) as Attachment[];
  const links = (Array.isArray(data.task.fields.links) ? data.task.fields.links : []) as Link[];
  if (files.length + links.length === 0) return null;
  const remove = (label: string, onClick: () => void) => (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={`Remove ${label}`}
      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      onClick={onClick}
    >
      <XIcon />
    </Button>
  );
  const row = 'group hover:bg-surface-hover flex h-8 items-center gap-2 rounded-[6px] pr-1 pl-1.5 text-[13px]';
  return (
    <Section
      title="Resources"
      count={files.length + links.length}
      actions={
        <AddResource actions={actions}>
          <PlusIcon />
        </AddResource>
      }
    >
      <div className="flex flex-col">
        {links.map((l) => (
          <div key={l.url} className={row}>
            <LinkIcon className="text-muted-foreground size-3.5 shrink-0" />
            <Button
              variant="link"
              size="xs"
              className="text-foreground h-7 min-w-0 flex-1 justify-start gap-2 px-0 text-[13px] font-normal"
              render={<a href={safeUrl(l.url)} target="_blank" rel="noreferrer" />}
            >
              <span className="truncate">{l.title || l.url}</span>
              <span className="text-muted-foreground font-book truncate text-[12px]">{host(l.url)}</span>
            </Button>
            {remove(l.title || l.url, () => void run('Link not removed', actions.unlink(l.url)))}
          </div>
        ))}
        {files.map((a) => (
          <div key={a.name} className={row}>
            {a.mime?.startsWith('image/') ? (
              <FileImageIcon className="text-muted-foreground size-3.5 shrink-0" />
            ) : (
              <FileIcon className="text-muted-foreground size-3.5 shrink-0" />
            )}
            <span className={cn('min-w-0 flex-1 truncate')} title={`asset:${a.name}`}>
              {a.title || a.name}
            </span>
            <span className="text-muted-foreground font-book text-[12px] tabular-nums">{size(a.bytes)}</span>
            {remove(a.title || a.name, () => void run('File not removed', actions.detach(a.name)))}
          </div>
        ))}
      </div>
    </Section>
  );
}

