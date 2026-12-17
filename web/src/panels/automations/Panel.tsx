// Automations (Autopilot): the Overseer turns a schedule or an event starts,
// per project. Make one from a built-in template or from nothing, dry-run it,
// turn it on, and read what each firing did. Also Settings › Automations.
import { PlusIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { call, useCoreEvent, useCoreState, useProjects } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { Empty } from '@/components/Empty';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';
import { Sheet, SheetContent } from '@/ui/sheet';

import { why } from '../settings/parts';
import { type Automation, Detail } from './Detail';
import { AutomationForm, BLANK, type Draft } from './Form';
import { core } from './core';
import { actOnShown, canSwitch, type Trigger, triggerWords } from './model';

type Template = CoreMethods['automation.templates']['result']['templates'][number];

const PROJECT_KEY = 'automations.project';

function useProject(): [string, (id: string) => void] {
  const projects = useProjects();
  const [picked, setPicked] = useState<string | null>(() => {
    try {
      return localStorage.getItem(PROJECT_KEY);
    } catch {
      return null;
    }
  });
  const pick = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(PROJECT_KEY, id);
    } catch {}
  };
  const id = projects.some((p) => p.id === picked) ? picked! : (projects[0]?.id ?? '');
  return [id, pick];
}

export default function Automations() {
  const frame = useFrame();
  const live = useCoreState().state === 'connected';
  const projects = useProjects();
  const [project, setProject] = useProject();
  const [list, setList] = useState<{ for: string; all: Automation[] } | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The automation whose version changed under an action: its sheet says so.
  const [changed, setChanged] = useState<string | null>(null);

  const read = useCallback(() => {
    if (!live || !project) return;
    call('automation.list', { project }).then(
      (r) => setList({ for: project, all: r.automations }),
      (e) => setError(why(e))
    );
  }, [live, project]);
  useEffect(read, [read]);
  useCoreEvent(['collection.', 'overseer.flagged'], read);
  useEffect(() => {
    if (!live) return;
    call('automation.templates', {}).then(
      (r) => setTemplates(r.templates),
      () => {}
    );
  }, [live]);

  const shown = list?.for === project ? list.all : null;
  const opened = shown?.find((a) => a.id === open) ?? null;

  /** A version other than the one shown: put it on screen to approve. */
  const showNew = (latest: Automation) => {
    setList((l) => l && { ...l, all: l.all.map((x) => (x.id === latest.id ? latest : x)) });
    setDraft(null);
    setChanged(latest.id);
    setOpen(latest.id);
  };

  const enable = async (a: Automation, on: boolean) => {
    // Writing it unread would approve it: approving goes through its sheet.
    if (!canSwitch(a)) return;
    setError(null);
    try {
      const r = await actOnShown<Automation>(core, project, a, 'automation.set', { id: a.id, enabled: on });
      if (!r.done) showNew(r.latest);
    } catch (e) {
      setError(why(e));
    }
    read();
  };

  const fromTemplate = (t: Template) =>
    setDraft({
      template: t.key,
      name: t.name,
      trigger: t.trigger as Trigger,
      instructions: t.instructions,
      grants: t.grants,
    });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Automations">
        <div className="flex-1" />
        {projects.length > 1 && (
          <NativeSelect
            size="sm"
            aria-label="Project"
            className="w-auto"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            {projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name ?? 'A project'}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="xs" disabled={!live || !project}>
                <PlusIcon />
                New
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-72">
            {templates.map((t) => (
              <DropdownMenuItem
                key={t.key}
                onClick={() => fromTemplate(t)}
                className="flex-col items-start gap-0.5"
              >
                <span>{t.name.replace(/^Autopilot:\s*/, '')}</span>
                <span className="text-muted-foreground font-book text-[12px]">{t.description}</span>
              </DropdownMenuItem>
            ))}
            {templates.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => setDraft(BLANK)}>From scratch</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {error && <p className="text-red font-book px-2 py-1.5 text-[12px]">{error}</p>}
        {!project && <Empty>Add a project first.</Empty>}
        {shown?.length === 0 && <Empty>No automations yet.</Empty>}
        {shown?.map((a) => (
          <div
            key={a.id}
            data-slot="automation-row"
            className="hover:bg-surface-hover flex h-11 items-center gap-3 rounded-md px-2"
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 flex-col items-start text-left outline-none focus-visible:underline"
              onClick={() => setOpen(a.id)}
            >
              <span className="w-full truncate text-[13px] font-medium">{a.name}</span>
              <span className="text-muted-foreground font-book w-full truncate text-[12px]">
                {triggerWords(a.trigger)}
              </span>
            </button>
            {!a.approved && (
              <Button size="xs" variant="outline" onClick={() => setOpen(a.id)}>
                Needs approval
              </Button>
            )}
            <Switch
              aria-label={`${a.name} is on`}
              checked={a.enabled}
              disabled={!live || !canSwitch(a)}
              onCheckedChange={(on) => void enable(a, on)}
            />
          </div>
        ))}
      </div>

      <Sheet
        open={opened !== null}
        onOpenChange={(o) => {
          if (o) return;
          setOpen(null);
          setChanged(null);
        }}
      >
        <SheetContent className="w-[520px] gap-0 p-0 sm:max-w-[520px]">
          {opened && (
            <Detail
              key={opened.id}
              project={project}
              automation={opened}
              onEdit={() =>
                setDraft({
                  id: opened.id,
                  name: opened.name,
                  trigger: opened.trigger as Trigger,
                  instructions: opened.instructions,
                  grants: opened.grants,
                  fingerprint: opened.fingerprint,
                })
              }
              onRemoved={() => {
                setOpen(null);
                read();
              }}
              onEnable={(on) => void enable(opened, on)}
              onLeave={() => setOpen(null)}
              onApproved={() => {
                setChanged(null);
                read();
              }}
              onChanged={showNew}
              changed={changed === opened.id}
            />
          )}
        </SheetContent>
      </Sheet>

      <AutomationForm
        project={project}
        draft={draft}
        onClose={() => setDraft(null)}
        onChanged={showNew}
        onSaved={(id) => {
          setDraft(null);
          read();
          setOpen(id);
        }}
      />
    </div>
  );
}
