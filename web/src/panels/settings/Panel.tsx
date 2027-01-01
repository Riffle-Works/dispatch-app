// Settings, as Linear lays it out: a list of pages on the left, one page on the
// right. Customize's pages (the agent, your files, live changes) and the hub
// are pages here too, shown inside (`Embedded`), so changing the app sits with
// the rest of its settings. `show('settings', { section: 'iphone' })` opens a page.
import {
  ActivityIcon,
  BellIcon,
  BookOpenIcon,
  BotIcon,
  FolderIcon,
  FolderKanbanIcon,
  GitPullRequestIcon,
  HardDriveIcon,
  HashIcon,
  KeyboardIcon,
  type LucideIcon,
  PackageIcon,
  PaletteIcon,
  PanelLeftIcon,
  PlugIcon,
  ServerIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunriseIcon,
  UsersIcon,
  WaypointsIcon,
  ZapIcon,
} from 'lucide-react';
import { type ReactNode, Suspense, useEffect, useMemo, useState } from 'react';

import { call, useCore, useCoreState, useProjects } from '@/core/store';
import { machineOf } from '@/lib/place';
import { addProject } from '@/shell/add-project';
import { Embedded, PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { useInvite } from '@/shell/invite';
import { panel } from '@/shell/registry';
import { setRunKinds, useRunKinds } from '@/shell/run-alert-choice';
import { openWelcome } from '@/shell/welcome';
import { Switch } from '@/ui/ai/switch';
import { SidebarNav } from '@/ui/ai/sidebar-nav';
import { Button } from '@/ui/button';
import { Kbd } from '@/ui/kbd';

import { panelList, useArea } from '../customize/area';
import { TeamSetup } from '../team/Setup';
import { Connectors } from './Connectors';
import { Github } from './Github';
import { Linear } from './Linear';
import { MorningBrief } from './MorningBrief';
import { Row, Section, useNote, why } from './parts';
import { Phone } from './Phone';
import { Place } from './Place';
import { Pins } from './Pins';
import { Skills } from './Skills';
import { Slack } from './Slack';
import { offered } from './slack-model';
import { Usage } from './Usage';
import { Worktrees } from './Worktrees';

type Args = { section?: string };

type Page = { id: string; title: string; icon: LucideIcon; group: string; embeds?: string };
const PAGES: Page[] = [
  { id: 'appearance', title: 'Appearance', icon: PaletteIcon, group: 'General', embeds: 'customize-look' },
  { id: 'sidebar', title: 'Sidebar', icon: PanelLeftIcon, group: 'General' },
  { id: 'notifications', title: 'Notifications', icon: BellIcon, group: 'General' },
  { id: 'keys', title: 'Keys', icon: KeyboardIcon, group: 'General' },
  { id: 'welcome', title: 'Setup', icon: SunriseIcon, group: 'General' },
  { id: 'overseer', title: 'Overseer', icon: BotIcon, group: 'Work' },
  { id: 'projects', title: 'Projects', icon: FolderKanbanIcon, group: 'Work' },
  { id: 'automations', title: 'Automations', icon: ZapIcon, group: 'Work', embeds: 'automations' },
  { id: 'skills', title: 'Skills', icon: BookOpenIcon, group: 'Work' },
  { id: 'worktrees', title: 'Worktrees', icon: HardDriveIcon, group: 'Work' },
  { id: 'place', title: 'Always on', icon: ServerIcon, group: 'Connections' },
  { id: 'team', title: 'Team', icon: UsersIcon, group: 'Connections' },
  { id: 'github', title: 'GitHub', icon: GitPullRequestIcon, group: 'Connections' },
  { id: 'linear', title: 'Linear', icon: WaypointsIcon, group: 'Connections' },
  { id: 'slack', title: 'Slack', icon: HashIcon, group: 'Connections' },
  { id: 'connectors', title: 'Connectors', icon: PlugIcon, group: 'Connections' },
  { id: 'iphone', title: 'iPhone', icon: SmartphoneIcon, group: 'Connections' },
  {
    id: 'customize',
    title: 'Change with an agent',
    icon: SparklesIcon,
    group: 'Customize',
    embeds: 'customize',
  },
  { id: 'files', title: 'Your files', icon: FolderIcon, group: 'Customize', embeds: 'customize-files' },
  { id: 'live', title: 'Live changes', icon: ActivityIcon, group: 'Customize', embeds: 'customize-live' },
  { id: 'hub', title: 'Hub', icon: PackageIcon, group: 'Customize', embeds: 'hub' },
];
const GROUPS = ['General', 'Work', 'Connections', 'Customize'];

// The window's own keys (the shell binds these).
const KEYS: [string, string][] = [
  ['⌘K', 'Go to anything'],
  ['C', 'New task'],
  ['⌘1–9', 'Pinned panels, in order'],
  ['⌘,', 'Settings'],
  ['⌘\\', 'Sidebar'],
  ['⌘[  ⌘]', 'Back and forward'],
  ['⌥⌘]', 'Follow-ups and runs, beside the Overseer'],
];

export default function Settings() {
  const frame = useFrame();
  const args = usePanelArgs<Args>('settings');
  const core = useCoreState();
  const live = core.state === 'connected';
  const projects = useProjects();
  // The page picked here, until a later `show('settings', { section })` names
  // another (each call passes a new args object).
  const [picked, setPicked] = useState<{ id: string; from: Args } | null>(null);
  const id = picked && (picked.from === args || !args.section) ? picked.id : (args.section ?? 'appearance');
  const slack = useSlackPage(live);
  const pages = PAGES.filter((p) => (!p.embeds || panel(p.embeds)) && (p.id !== 'slack' || slack));
  const page = pages.find((p) => p.id === id) ?? PAGES[0];

  // What needs a look in Customize: files that don't load, changes that failed.
  const files = useArea((a) => a.files);
  const status = useArea((a) => a.status);
  const changes = useArea((a) => a.changes);
  const settingsError = useArea((a) => a.settingsError);
  const broken = useMemo(
    () => panelList({ files, status }).filter((p) => p.state === 'failed').length + (settingsError ? 1 : 0),
    [files, status, settingsError]
  );
  const failing = changes.filter((c) => !c.undone && c.state === 'failed').length;
  const bad: Record<string, number> = { files: broken, live: failing };

  const body: Record<string, ReactNode> = {
    sidebar: <Pins />,
    notifications: <Notifications />,
    keys: <Keys />,
    welcome: <Welcome />,
    overseer: (
      <>
        <Overseer live={live} />
        <MorningBrief live={live} />
        <Usage live={live} />
      </>
    ),
    projects: <Projects live={live} />,
    skills: <Skills projects={projects} live={live} />,
    worktrees: <Worktrees live={live} />,
    github: <Github projects={projects} live={live} />,
    linear: <Linear projects={projects} live={live} />,
    slack: <Slack projects={projects} live={live} />,
    connectors: <Connectors projects={projects} live={live} />,
    place: <Place />,
    iphone: <Phone live={live} />,
    team: <Team />,
  };
  const Embed = page.embeds ? panel(page.embeds)?.Component : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Settings" />
      <div className="flex min-h-0 flex-1">
        <SidebarNav
          className="w-[200px] shrink-0 overflow-y-auto px-2 pt-0 pb-4"
          activeId={page.id}
          onSelect={(next) => setPicked({ id: next, from: args })}
          sections={GROUPS.map((g) => ({
            id: g,
            label: g,
            items: pages.filter((p) => p.group === g).map((p) => ({
              id: p.id,
              label: p.title,
              icon: <p.icon />,
              count: bad[p.id] || undefined,
              state: bad[p.id] ? ('attention' as const) : ('default' as const),
            })),
          }))}
        />
        <div className="border-border-subtle flex min-h-0 min-w-0 flex-1 flex-col border-l-[0.5px]">
          {Embed ? (
            <>
              <h1 className="shrink-0 px-4 pt-4 pb-1 text-[15px] font-semibold">{page.title}</h1>
              <div className="min-h-0 flex-1">
                <Embedded.Provider value={true}>
                  <Suspense fallback={null}>
                    <Embed />
                  </Suspense>
                </Embedded.Provider>
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto pb-8">
              <div className="mx-auto flex max-w-[680px] flex-col gap-3 px-4 pt-4">
                <h1 className="px-2 text-[15px] font-semibold">{page.title}</h1>
                {body[page.id]}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Whether the Slack page shows (`offered` says why it may not). */
function useSlackPage(live: boolean): boolean {
  const settings = useArea((a) => a.settings);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (live)
      void call('slack.status', {}).then(
        (s) => setConnected(s.connected),
        () => undefined
      );
  }, [live]);
  return offered(settings ?? {}, connected);
}

/** The Team page's top, here too: who is on your team, Invite and Leave;
 *  or Create a team and Join with a link. */
function Team() {
  const invite = useInvite();
  return (
    <Section id="team">
      <div className="py-3">
        <TeamSetup invite={invite} />
      </div>
    </Section>
  );
}

function Welcome() {
  return (
    <Section id="welcome">
      <Row
        label="Run setup again"
        about="Agents, permissions, bringing in your projects and the iPhone. Nothing you set up already is undone."
      >
        <Button size="sm" variant="outline" onClick={openWelcome}>
          Run setup
        </Button>
      </Row>
    </Section>
  );
}

/** A workspace member of a repo just added (`project.workspaces`). */
type Member = { path: string; subdir: string; name: string; project?: string };

function Projects({ live }: { live: boolean }) {
  const projects = useProjects();
  const on = useCore((s) => machineOf(s.core));
  const [busy, setBusy] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [note, say] = useNote();
  const add = async () => {
    setBusy(true);
    try {
      const r = await addProject();
      if (r) {
        say(r.fresh ? `${r.name} is added` : `${r.name} is already here`);
        // A monorepo: offer each workspace member as its own project.
        const ws = (await call('project.workspaces', { path: r.path } as never).catch(() => null)) as {
          members: Member[];
        } | null;
        setMembers((ws?.members ?? []).filter((m) => !m.project && m.path !== r.path));
      }
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(false);
  };
  const addMember = async (m: Member) => {
    try {
      const name = projects.some((p) => p.name === m.name) ? m.subdir.replace(/\//g, '-') : m.name;
      const r = await call('project.add', { path: m.path, name });
      say(`${r.name} is added`);
      setMembers((all) => all.filter((x) => x.path !== m.path));
    } catch (e) {
      say(why(e), 'error');
    }
  };
  return (
    <Section id="projects" aside={note}>
      {projects.map((p) => (
        <Row key={p.id} label={p.name || 'Unnamed project'} about={typeof p.path === 'string' ? p.path : undefined}>
          <Button size="xs" variant="ghost" onClick={() => show('issues', { project: p.id })}>
            Tasks
          </Button>
        </Row>
      ))}
      {members.map((m) => (
        <Row key={m.path} label={m.subdir} about="Workspace">
          <Button size="xs" variant="outline" disabled={!live} onClick={() => void addMember(m)}>
            Add
          </Button>
        </Row>
      ))}
      <Row label="Add a project">
        <Button size="sm" disabled={!live || busy} onClick={() => void add()}>
          {on ? 'Add…' : 'Choose a folder…'}
        </Button>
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
    <Section id="overseer" aside={note}>
      <Row label="On">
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

/** What this Mac says while Dispatch is not in front. Asks always do. */
function Notifications() {
  const kinds = useRunKinds();
  return (
    <Section id="notifications">
      <Row label="Ready to merge" about="A run passed its checks, or opened a pull request.">
        <Switch
          aria-label="Notify when a run is ready to merge"
          checked={kinds.ready}
          onCheckedChange={(ready) => setRunKinds({ ready })}
        />
      </Row>
      <Row label="Run failed" about="A run or its checks failed, or Dispatch could not resume it.">
        <Switch
          aria-label="Notify when a run fails"
          checked={kinds.failed}
          onCheckedChange={(failed) => setRunKinds({ failed })}
        />
      </Row>
      <Row label="Morning brief" about="Its first line, when it comes. Its time is under Overseer.">
        <Switch
          aria-label="Notify when the morning brief comes"
          checked={kinds.brief}
          onCheckedChange={(brief) => setRunKinds({ brief })}
        />
      </Row>
    </Section>
  );
}

function Keys() {
  return (
    <Section id="keys">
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
