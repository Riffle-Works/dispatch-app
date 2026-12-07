// Settings, as defaults/mods/settings orders them: changing this app, Linear,
// the iPhone, the projects, how the window looks, the Overseer, then keys.
// `show('settings', { section: 'iphone' })` opens it scrolled to a section.
import { useEffect, useRef, useState } from 'react';

import { call, useCore, useCoreState, useProjects } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { panel } from '@/shell/registry';
import { type Appearance, setAppearance, useAppearance } from '@/shell/theme';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Kbd } from '@/ui/kbd';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { Linear } from './Linear';
import { Row, Section, useNote, why } from './parts';
import { Phone } from './Phone';

type Args = { section?: string };

const APPEARANCES: [Appearance, string][] = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

// The window's own keys (the shell binds these).
const KEYS: [string, string][] = [
  ['⌘K', 'Search and run anything'],
  ['⌘1–9', 'The sidebar’s views, in order'],
  ['⌘\\', 'Show or hide the sidebar'],
  ['⌘[  ⌘]', 'Show or hide the side columns'],
];

export default function Settings() {
  const frame = useFrame();
  const args = usePanelArgs<Args>('settings');
  const core = useCoreState();
  const live = core.state === 'connected';
  const projects = useProjects();
  const page = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!args.section) return;
    page.current?.querySelector(`[data-section="${args.section}"]`)?.scrollIntoView({ block: 'start' });
  }, [args]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Settings" />
      <div ref={page} className="min-h-0 flex-1 overflow-y-auto pb-8">
        <div className="mx-auto flex max-w-[680px] flex-col gap-6 px-4 pt-3">
          <Customize />
          <Linear projects={projects} live={live} />
          <Phone live={live} />
          <Projects live={live} />
          <Look />
          <Overseer live={live} />
          <Keys />
        </div>
      </div>
    </div>
  );
}

function Customize() {
  const customize = panel('customize');
  const hub = panel('hub');
  return (
    <Section id="customize" title="Customize this app">
      <Row
        label="It is files"
        about="Any panel can be replaced by a file in your app folder (panels/<name>/panel.tsx), and the look is tokens there too. Ask Claude or Codex to change them; the window reloads on save."
      >
        {customize && (
          <Button size="sm" variant="outline" onClick={() => show('customize')}>
            Open Customize
          </Button>
        )}
      </Row>
      {hub && (
        <Row label="The hub" about="Panels, themes and layouts other people made, reviewed before they are listed.">
          <Button size="sm" variant="outline" onClick={() => show('hub')}>
            Browse the hub
          </Button>
        </Row>
      )}
    </Section>
  );
}

function Projects({ live }: { live: boolean }) {
  const projects = useProjects();
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, say] = useNote();
  const add = async () => {
    const p = path.trim();
    if (!p) return;
    setBusy(true);
    try {
      const r = await call('project.add', { path: p });
      setPath('');
      say(r.notice ?? `${r.name} is added`);
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(false);
  };
  return (
    <Section
      id="projects"
      title="Projects"
      aside={
        note ?? (
          <span className="text-muted-foreground font-book text-[11px] tabular-nums">{projects.length || ''}</span>
        )
      }
    >
      {projects.map((p) => (
        <Row key={p.id} label={p.name ?? p.id} about={typeof p.path === 'string' ? p.path : undefined}>
          <Button size="xs" variant="ghost" onClick={() => show('board', { project: p.id })}>
            Issues
          </Button>
        </Row>
      ))}
      <Row label="Add a project" about="A folder on this Mac; it shows here and in the sidebar at once.">
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="~/Sites/my-app"
            aria-label="Project folder"
            spellCheck={false}
            className="h-7 w-52 font-mono text-[12px]"
          />
          <Button size="sm" type="submit" disabled={!live || busy || !path.trim()}>
            {busy ? 'Adding…' : 'Add'}
          </Button>
        </form>
      </Row>
    </Section>
  );
}

function Look() {
  const appearance = useAppearance();
  return (
    <Section id="appearance" title="Appearance">
      <Row label="Theme" about="Light, dark, or follow the system. Kept in settings.json as appearance.">
        <ToggleGroup
          value={[appearance]}
          onValueChange={(v) => v[0] && setAppearance(v[0] as Appearance)}
          aria-label="Theme"
        >
          {APPEARANCES.map(([v, words]) => (
            <ToggleGroupItem key={v} value={v} className="px-2.5 text-[12px]">
              {words}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
    </Section>
  );
}

function Overseer({ live }: { live: boolean }) {
  const willing = useCore((s) => s.overseer.willing);
  const [note, say] = useNote();
  const set = async (on: boolean) => {
    try {
      await call('overseer.willing', { willing: on });
    } catch (e) {
      say(why(e), 'error');
    }
  };
  return (
    <Section id="overseer" title="The Overseer" aside={note}>
      <Row
        label="On"
        about={
          willing === false
            ? 'It is off: it neither thinks nor wakes for what needs you.'
            : 'It plans, makes tasks, sends agents and flags you. The model is picked in its composer.'
        }
      >
        <Switch
          aria-label="The Overseer is on"
          checked={willing !== false}
          disabled={!live || willing === null}
          onCheckedChange={(on) => void set(on)}
        />
      </Row>
    </Section>
  );
}

function Keys() {
  return (
    <Section id="keys" title="Keys">
      {KEYS.map(([k, what]) => (
        <Row key={k} label={what} className="min-h-8 py-1">
          {k.split(/\s+/).map((x) => (
            <Kbd key={x}>{x}</Kbd>
          ))}
        </Row>
      ))}
    </Section>
  );
}
