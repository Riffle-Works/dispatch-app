// Docs: a project's docs (plans, specs, notes the agents and people write),
// newest first, on the left; the one picked, read-only, on the right. The box
// searches them (`doc.search`): titles count most, then headings, then text.
// Same data as defaults/mods/docs; `show('docs', {project, doc, query})`
// opens it with any of them set. The header says where the team docs live
// (the core, or a folder of a repo: Source.tsx); a folder's docs are read with
// `doc.list`, which reads the folder again and asks git what is not committed.
import { CircleAlertIcon, GitCommitHorizontalIcon, PencilLineIcon, SearchIcon } from 'lucide-react';
import { Fragment, memo, type ReactNode, useDeferredValue, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { ago, useCoreRead } from '@/components/mail';
import { Markdown } from '@/components/Markdown';
import { VirtualList } from '@/components/VirtualList';
import { SubjectLink } from '@/components/attention';
import { call, useList, useProjects, useRuns, useTasks } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { nameOfTask } from '@/lib/names';
import { PanelHeader } from '@/shell/layout';
import { usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { why } from '../settings/parts';
import { SourceButton, SourceDialog } from './Source';
import { docAuthor, docFlags, folderName, movable, type Source } from './source-model';

type Doc = CoreMethods['doc.list']['result']['docs'][number] & { updatedAtMs?: number };
type Hit = CoreMethods['doc.search']['result']['hits'][number];
type Args = { project?: string; doc?: string; query?: string };

const updated = (d: Doc) => d.updatedMs ?? d.updatedAtMs ?? 0;

function savedProject() {
  try {
    return localStorage.getItem('docs.project') ?? localStorage.getItem('sidebar.project') ?? '';
  } catch {
    return '';
  }
}

export default function Docs() {
  const frame = useFrame();
  const args = usePanelArgs<Args>('docs');
  const projects = useProjects();
  const all = useList<Doc>('docs');
  const [projectId, setProjectId] = useState(() => args.project ?? savedProject());
  const [open, setOpen] = useState<string | null>(args.doc ?? null);
  const [words, setWords] = useState(args.query ?? '');
  useEffect(() => {
    if (args.project) setProjectId(args.project);
    if (args.doc) setOpen(args.doc);
    if (args.query !== undefined) setWords(args.query);
  }, [args]);
  const pick = (id: string) => {
    setProjectId(id);
    setOpen(null);
    try {
      localStorage.setItem('docs.project', id);
    } catch {}
  };

  const project = projects.find((p) => p.id === projectId || p.name === projectId) ?? projects[0];
  const [picking, setPicking] = useState(false);

  // Where the team docs live. A folder's docs come from `doc.list`, which reads
  // the folder again and asks git; the snapshot does neither. Coming back to
  // the window reads again, for files changed in an editor meanwhile.
  const sourceRead = useCoreRead<Source | null>(
    () => (project ? call('doc.source.get', { project: project.id }) : Promise.resolve(null)),
    ['doc.'],
    project?.id ?? ''
  );
  const source = sourceRead.data?.project === project?.id ? sourceRead.data : null;
  const inFolder = source?.kind === 'folder';
  const folderRead = useCoreRead<Doc[] | null>(
    () =>
      project && inFolder
        ? call('doc.list', { project: project.id, includeArchived: false }).then((r) => r.docs)
        : Promise.resolve(null),
    ['doc.'],
    `${project?.id}:${inFolder ? source.from : ''}:${inFolder ? source.folder : ''}`
  );
  const refreshSource = sourceRead.refresh;
  const refreshFolder = folderRead.refresh;
  useEffect(() => {
    if (!inFolder) return;
    const again = () => {
      refreshSource();
      refreshFolder();
    };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [inFolder, refreshSource, refreshFolder]);

  const listed = (inFolder && folderRead.data) || all;
  const docs = useMemo(
    () =>
      listed
        .filter((d) => d.project === project?.id && d.status !== 'archived')
        .sort((a, b) => updated(b) - updated(a)),
    [listed, project?.id]
  );
  // What "Move into the folder" would copy: counted while the core keeps them.
  const toMove = useMemo(
    () => (project && !inFolder ? movable(all, project.id) : 0),
    [all, project, inFolder]
  );

  // Search as you type, a beat behind; an empty box shows the whole list.
  const query = useDeferredValue(words.trim());
  const search = useCoreRead<Hit[] | null>(
    () =>
      query && project
        ? call('doc.search', { project: project.id, query, includeArchived: false }).then((r) => r.hits)
        : Promise.resolve(null),
    ['doc.'],
    `${project?.id}:${query}`
  );
  const hits = query ? search.data : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={projects.length === 0 ? 'Docs' : undefined}>
        {projects.length > 0 && (
          <>
            <Select value={project?.id ?? ''} onValueChange={(v) => v && pick(v)}>
              <SelectTrigger size="sm" aria-label="Project" className="font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name || 'Unnamed project'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {docs.length > 0 && (
              <span className="text-muted-foreground font-book text-[12px] tabular-nums">{docs.length}</span>
            )}
            {project && (
              <SourceButton
                source={source}
                project={project.id}
                projects={projects}
                onOpen={() => setPicking(true)}
              />
            )}
            <div data-tauri-drag-region className="h-full flex-1" />
            <InputGroup className="h-7 w-56">
              <InputGroupAddon>
                <SearchIcon aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                data-bench="docs-search"
                value={words}
                onChange={(e) => setWords(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setWords('')}
                placeholder="Search docs"
                aria-label="Search docs"
              />
            </InputGroup>
          </>
        )}
      </PanelHeader>
      {projects.length === 0 ? (
        <Empty className="m-auto">No projects.</Empty>
      ) : (
        <div className="border-border-subtle flex min-h-0 flex-1 border-t-[0.5px]">
          <div className="border-border-subtle flex w-[300px] shrink-0 flex-col border-r-[0.5px] pt-1">
            {hits ? (
              hits.length === 0 ? (
                <Empty>No matches.</Empty>
              ) : (
                <VirtualList
                  label="Search results"
                  className="px-1.5 pb-2"
                  items={hits}
                  size={() => 32}
                  itemKey={(h) => `${h.doc}#${h.anchor}`}
                  render={(h) => <HitRow hit={h} selected={h.doc === open} onOpen={setOpen} />}
                />
              )
            ) : docs.length === 0 ? (
              <Empty>
                {inFolder
                  ? `No .md files in ${folderName(source.folder)} yet.`
                  : `${project?.name ?? 'This project'} has no docs yet. Agents save plans and specs here as they work; dispatch-core doc create adds one.`}
              </Empty>
            ) : (
              <VirtualList
                label="Docs"
                className="px-1.5 pb-2"
                items={docs}
                size={() => 32}
                itemKey={(d) => d.id}
                render={(d) => <DocRow doc={d} selected={d.id === open} onOpen={setOpen} />}
              />
            )}
            {search.error && query && <Failure text={`Search failed: ${search.error}`} />}
            {inFolder && folderRead.error && (
              <Failure text={`Could not read the folder: ${folderRead.error}`} />
            )}
          </div>
          <div className="min-w-0 flex-1 overflow-y-auto">
            {open && project ? (
              <DocView
                key={`${project.id}:${open}`}
                project={project.id}
                doc={open}
                folder={inFolder ? folderName(source.folder) : ''}
              />
            ) : (
              <Empty className="mt-24 text-center">No doc open.</Empty>
            )}
          </div>
        </div>
      )}
      {project && (
        <SourceDialog
          open={picking}
          project={project}
          projects={projects}
          source={source}
          movable={toMove}
          onClose={() => setPicking(false)}
          onChanged={() => {
            setOpen(null);
            refreshSource();
            refreshFolder();
          }}
        />
      )}
    </div>
  );
}

const DocRow = memo(function DocRow({
  doc,
  selected,
  onOpen,
}: {
  doc: Doc;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  // One word of state, the most pressing, so the title keeps its room; the
  // page says the rest.
  const flags = docFlags(doc);
  const note = flags.outside
    ? 'Changed outside'
    : flags.uncommitted
      ? 'Not committed'
      : doc.status !== 'draft'
        ? doc.status
        : null;
  return (
    <ListRow
      role="listitem"
      data-doc={doc.id}
      className="h-8 px-2"
      selected={selected}
      onClick={() => onOpen(doc.id)}
      title={doc.title}
      trailing={
        note ? (
          <span
            className={`font-book text-[11px] whitespace-nowrap ${flags.outside ? 'text-state-waiting' : 'text-muted-foreground'}`}
          >
            {note}
          </span>
        ) : undefined
      }
      date={ago(updated(doc))}
    />
  );
});

const HitRow = memo(function HitRow({
  hit,
  selected,
  onOpen,
}: {
  hit: Hit;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const sub = hit.heading ? `${hit.heading} · ${hit.snippet}` : hit.snippet;
  return (
    <ListRow
      role="listitem"
      className="h-8 px-2"
      selected={selected}
      onClick={() => onOpen(hit.doc)}
      title={
        <>
          {hit.title}
          {sub && <span className="font-book text-muted-foreground ml-1.5">{sub}</span>}
        </>
      }
    />
  );
});

function Failure({ text }: { text: string }) {
  return (
    <div className="text-state-failed font-book flex items-start gap-1.5 px-2 py-1.5 text-[12px]">
      <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
      {text}
    </div>
  );
}

/** One doc, read-only, at reading width; read again when it changes. */
function DocView({ project, doc, folder }: { project: string; doc: string; folder: string }) {
  const read = useCoreRead(() => call('doc.get', { project, doc }), ['doc.'], `${project}:${doc}`);
  const d = read.data;
  const [reviewing, setReviewing] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const runs = useRuns();
  const tasks = useTasks();
  const author = useMemo(
    () =>
      docAuthor(d?.doc.updatedBy, (id) => {
        const run = runs.find((r) => r.id === id);
        const task = run && tasks.find((t) => t.project === run.project && t.id === run.task);
        return task ? nameOfTask(task) : null;
      }),
    [d?.doc.updatedBy, runs, tasks]
  );
  // The body usually repeats the title as its first heading.
  const body = useMemo(() => {
    if (!d) return '';
    const first = /^#\s+(.*)\n?/.exec(d.text);
    return first && first[1].trim() === d.title.trim() ? d.text.slice(first[0].length) : d.text;
  }, [d]);
  if (read.error && !d) return <Failure text={`Could not read ${doc}: ${read.error}`} />;
  if (!d) return null;
  const flags = docFlags(d.doc);
  const review = async () => {
    setReviewing(true);
    setRefused(null);
    try {
      await call('doc.review', { project, doc: d.doc.id });
      read.refresh();
    } catch (e) {
      setRefused(why(e));
    }
    setReviewing(false);
  };
  const meta: ReactNode[] = [
    d.doc.file ? `${folder}${d.doc.file.path}` : d.doc.handle,
    d.doc.status,
    d.rev ? `revision ${d.rev}` : 'proposed',
    author?.run ? (
      <SubjectLink
        className="font-book"
        subject={{
          name: author.name,
          short: author.name,
          where: null,
          project: null,
          target: { view: 'run', args: { run: author.run } },
          ids: `run ${author.run}`,
        }}
      />
    ) : (
      author?.name
    ),
    ago(d.doc.updatedMs),
  ].filter(Boolean);
  return (
    <article className="mx-auto flex max-w-[720px] flex-col gap-1 px-4 py-6">
      <h1 className="text-[16px] font-semibold">{d.title}</h1>
      <p className="text-muted-foreground font-book text-[12px]">
        {meta.map((m, i) => (
          <Fragment key={i}>
            {i > 0 && ' · '}
            {m}
          </Fragment>
        ))}
      </p>
      {(flags.outside || flags.unreviewed || flags.uncommitted) && (
        <div className="mt-2 flex flex-col gap-1.5">
          {(flags.outside || flags.unreviewed) && (
            <div className="flex items-center gap-2">
              <PencilLineIcon aria-hidden className="text-state-waiting size-3.5 shrink-0" />
              <span className="text-state-waiting font-book text-[12px]">
                {flags.outside ? 'Changed outside Dispatch' : 'Agent text, not reviewed'}
              </span>
              <Button size="xs" variant="outline" disabled={reviewing} onClick={() => void review()}>
                Mark reviewed
              </Button>
              {refused && <span className="text-red font-book truncate text-[12px]">{refused}</span>}
            </div>
          )}
          {flags.uncommitted && (
            <div className="flex items-center gap-2">
              <GitCommitHorizontalIcon aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
              <span className="text-muted-foreground font-book text-[12px]">Not committed</span>
            </div>
          )}
        </div>
      )}
      {d.doc.openProposals > 0 && (
        <p className="text-state-waiting font-book text-[12px]">
          {d.doc.openProposals} open {d.doc.openProposals === 1 ? 'proposal' : 'proposals'}
        </p>
      )}
      <Markdown content={body} className="mt-3" />
    </article>
  );
}
