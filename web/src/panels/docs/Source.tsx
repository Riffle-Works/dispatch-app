// "Where docs live": the core, a folder of this project's repo, or a folder of
// another project's repo (`doc.source.set`). Leaving the core for a folder
// offers to copy the core's team docs into it (`doc.source.import`).
import { DatabaseIcon, FolderIcon } from 'lucide-react';
import { useState } from 'react';

import { call } from '@/core/store';
import { Button } from '@/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import { Field, FieldLabel } from '@/ui/field';
import { Input } from '@/ui/input';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { why } from '../settings/parts';
import {
  type Choice,
  choiceOf,
  folderName,
  folderProblem,
  type Place,
  placeOf,
  type Source,
  sourceLabel,
} from './source-model';

type Project = Place;

/** The header's button: where docs live now; opens the picker. */
export function SourceButton({
  source,
  project,
  projects,
  onOpen,
}: {
  source: Source | null;
  project: string;
  projects: Project[];
  onOpen: () => void;
}) {
  const inFolder = source?.kind === 'folder';
  const Icon = inFolder ? FolderIcon : DatabaseIcon;
  return (
    <Button size="sm" variant="ghost" onClick={onOpen} aria-label="Where docs live" data-bench="docs-source">
      <Icon aria-hidden />
      {source ? sourceLabel(source, project, projects) : 'Where docs live'}
    </Button>
  );
}

export function SourceDialog({
  open,
  project,
  projects,
  source,
  movable,
  onClose,
  onChanged,
}: {
  open: boolean;
  project: Project;
  projects: Project[];
  source: Source | null;
  /** Team docs the core holds for this project, before any switch. */
  movable: number;
  onClose: () => void;
  onChanged: (next: Source) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <Body
            project={project}
            projects={projects}
            source={source}
            movable={movable}
            onClose={onClose}
            onChanged={onChanged}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Step = { at: 'pick' } | { at: 'move'; folder: string; count: number } | { at: 'moved'; notice: string };

function Body({
  project,
  projects,
  source,
  movable,
  onClose,
  onChanged,
}: {
  project: Project;
  projects: Project[];
  source: Source | null;
  movable: number;
  onClose: () => void;
  onChanged: (next: Source) => void;
}) {
  const others = projects.filter((p) => p.id !== project.id);
  const [choice, setChoice] = useState<Choice>(() => choiceOf(source, project.id, projects));
  const [folder, setFolder] = useState(() => source?.folder?.replace(/\/+$/, '') || 'docs');
  const [from, setFrom] = useState(
    () =>
      (choiceOf(source, project.id, projects) === 'other' && placeOf(source?.from, projects)?.id) ||
      others[0]?.id ||
      ''
  );
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = choice === 'core' ? null : folderProblem(folder);
  const ready = !problem && (choice !== 'other' || from !== '');

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await call('doc.source.set', {
        project: project.id,
        folder: choice === 'core' ? null : folder.trim(),
        from: choice === 'other' ? from : null,
      });
      onChanged(next);
      // Leaving the core with docs in it: offer to bring them along.
      if (next.kind === 'folder' && source?.kind !== 'folder' && movable > 0) {
        setStep({ at: 'move', folder: folderName(next.folder), count: movable });
        setBusy(false);
      } else onClose();
    } catch (e) {
      setError(why(e));
      setBusy(false);
    }
  };

  const move = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call('doc.source.import', { project: project.id });
      setStep({ at: 'moved', notice: r.notice });
    } catch (e) {
      setError(why(e));
    }
    setBusy(false);
  };

  const failed = error && <span className="text-red font-book truncate text-[12px]">{error}</span>;

  if (step.at === 'move') {
    const docs = step.count === 1 ? '1 doc' : `${step.count} docs`;
    return (
      <>
        <DialogHeader>
          <DialogTitle>
            Move {docs} into {step.folder}?
          </DialogTitle>
          <DialogDescription>Each becomes a file. Files already there stay as they are.</DialogDescription>
        </DialogHeader>
        <DialogFooter leading={failed}>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Not now
          </Button>
          <Button size="sm" onClick={() => void move()} disabled={busy} autoFocus>
            Move {docs}
          </Button>
        </DialogFooter>
      </>
    );
  }
  if (step.at === 'moved') {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Moved</DialogTitle>
          <DialogDescription>{step.notice}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" onClick={onClose} autoFocus>
            Done
          </Button>
        </DialogFooter>
      </>
    );
  }

  const skipped = source?.kind === 'folder' ? source.skipped : [];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>Where docs live</DialogTitle>
        <DialogDescription>
          Team docs for {project.name || 'this project'}. Personal docs stay in Dispatch.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <RadioGroup value={choice} onValueChange={(v) => setChoice(v as Choice)} aria-label="Where docs live">
          <ChoiceCard value="here" title="A folder in this repo" note="Files you commit with the code." />
          <ChoiceCard
            value="other"
            title="A folder in another project's repo"
            note={others.length === 0 ? 'No other projects.' : 'One docs repo for several projects.'}
            disabled={others.length === 0}
          />
          <ChoiceCard value="core" title="Dispatch" note="Kept by Dispatch, not in any repo." />
        </RadioGroup>
        {choice !== 'core' && (
          <div className="flex gap-3">
            {choice === 'other' && (
              <Field className="flex-1">
                <FieldLabel>Project</FieldLabel>
                <Select value={from} onValueChange={(v) => v && setFrom(v)}>
                  <SelectTrigger aria-label="Project">
                    <SelectValue>{(v: string) => others.find((p) => p.id === v)?.name ?? v}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name || 'Unnamed project'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field className="flex-1">
              <FieldLabel htmlFor="docs-folder">Folder</FieldLabel>
              <Input
                id="docs-folder"
                value={folder}
                placeholder="docs"
                spellCheck={false}
                aria-invalid={problem !== null}
                className="font-mono text-[12px]"
                onChange={(e) => setFolder(e.target.value)}
              />
              {problem && <p className="text-red font-book text-[12px]">{problem}</p>}
            </Field>
          </div>
        )}
        {choice !== 'core' && (
          <p className="text-muted-foreground font-book text-[12px]">
            Edits in Dispatch change the files. Nothing is committed.
          </p>
        )}
        {skipped.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-muted-foreground text-[11px] font-medium">Not read as docs</p>
            {skipped.map((s) => (
              <p key={s.path} className="font-book truncate text-[12px]">
                <span className="font-mono">{s.path}</span>
                <span className="text-muted-foreground"> · {s.why}</span>
              </p>
            ))}
          </div>
        )}
      </DialogBody>
      <DialogFooter leading={failed}>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready || busy}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

function ChoiceCard({
  value,
  title,
  note,
  disabled,
}: {
  value: Choice;
  title: string;
  note: string;
  disabled?: boolean;
}) {
  return (
    <label className="font-book has-data-checked:border-primary rounded-control flex cursor-pointer items-start gap-2.5 border-[0.5px] px-3 py-2.5 has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <RadioGroupItem value={value} disabled={disabled} className="mt-0.5" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-medium">{title}</span>
        <span className="text-muted-foreground text-[12px]">{note}</span>
      </span>
    </label>
  );
}
