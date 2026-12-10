// The welcome's pages. Each does its one thing with the core or the host
// right here (install agents, ask for notifications, add a folder, pair a
// phone), so "Continue" never waits on anything.
import { invoke } from '@tauri-apps/api/core';
import { BellIcon, CheckIcon, CopyIcon, FolderPlusIcon, PlugIcon, SmartphoneIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Qr } from '@/components/Qr';
import type { CoreMethods } from '@/core/methods.gen';
import { call, useCore, useCoreState, useProjects } from '@/core/store';
import { cn } from '@/lib/utils';
import { Linear } from '@/panels/settings/Linear';
import { why } from '@/panels/settings/parts';
import { type Appearance, type Density, setAppearance, setDensity, useAppearance, useDensity } from '@/shell/theme';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Kbd } from '@/ui/kbd';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { type AgentRow, type AgentStatus, agentPrompt, agentRows, allInstalled } from './model';
import { Spotlight } from './Spotlight';

/** A page's card: the one box on it. */
function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'bg-card border-border-subtle shadow-card divide-border-subtle divide-y rounded-[10px] border-[0.5px]',
        className
      )}
    >
      {children}
    </div>
  );
}

/** A row in a card: an icon, a label and a line, and its control on the right. */
function Item({
  icon,
  label,
  badge,
  about,
  children,
  below,
}: {
  icon?: ReactNode;
  label: ReactNode;
  badge?: ReactNode;
  about?: ReactNode;
  children?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start gap-3">
        {icon && (
          <div className="bg-surface-secondary text-muted-foreground mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] [&_svg]:size-4">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[13px] font-medium">
            {label}
            {badge}
          </div>
          {about && <div className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">{about}</div>}
        </div>
        {children && <div className="flex shrink-0 items-center gap-1.5 self-center">{children}</div>}
      </div>
      {below}
    </div>
  );
}

/** The green "done" a one-click button turns into. */
function Doneness({ children }: { children: ReactNode }) {
  return (
    <span className="text-green inline-flex h-7 items-center gap-1 px-1 text-[12px] font-medium">
      <CheckIcon className="size-3.5" />
      {children}
    </span>
  );
}

// —— Look ——

const THEMES: [Appearance, string][] = [
  ['system', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

/** A window in miniature, in the theme it names (Auto is half of each). */
function Thumb({ theme }: { theme: Appearance }) {
  const pane = (dark: boolean) => (
    <div className={cn('flex h-full flex-1 gap-1 p-1', dark ? 'bg-[#111113]' : 'bg-[#efeff0]')}>
      <div className="flex w-5 flex-col gap-0.5 pt-0.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn('h-1 rounded-full', dark ? 'bg-white/15' : 'bg-black/10')} />
        ))}
      </div>
      <div className={cn('flex-1 rounded-[3px] p-1', dark ? 'bg-[#1b1b1e]' : 'bg-white')}>
        <div className={cn('mb-1 h-1 w-8 rounded-full', dark ? 'bg-white/25' : 'bg-black/15')} />
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn('mt-0.5 h-1 rounded-full', dark ? 'bg-white/10' : 'bg-black/[0.06]')} />
        ))}
      </div>
    </div>
  );
  return (
    <div className="border-border-subtle flex h-[58px] w-[104px] overflow-hidden rounded-[6px] border-[0.5px]">
      {theme === 'system' ? (
        <>
          {pane(false)}
          {pane(true)}
        </>
      ) : (
        pane(theme === 'dark')
      )}
    </div>
  );
}

const DENSITIES: [Density, string, string][] = [
  ['compact', 'Compact', 'More on screen'],
  ['comfortable', 'Comfortable', 'More room around rows'],
];

export function Look() {
  const appearance = useAppearance();
  const density = useDensity();
  return (
    <Card>
      <div className="px-4 py-3.5">
        <div className="text-[13px] font-medium">Color scheme</div>
        <ToggleGroup
          value={[appearance]}
          onValueChange={(v) => v[0] && setAppearance(v[0] as Appearance)}
          aria-label="Color scheme"
          spacing={2}
          className="mt-3"
        >
          {THEMES.map(([v, words]) => (
            <ToggleGroupItem
              key={v}
              value={v}
              className="data-pressed:ring-primary h-auto flex-col gap-1.5 rounded-[8px] p-1.5 pb-1 data-pressed:bg-transparent data-pressed:ring-2"
            >
              <Thumb theme={v} />
              <span className="text-[12px]">{words}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <Item label="Density" about={DENSITIES.find(([d]) => d === density)?.[2]}>
        <ToggleGroup
          value={[density]}
          onValueChange={(v) => v[0] && setDensity(v[0] as Density)}
          aria-label="Density"
        >
          {DENSITIES.map(([v, words]) => (
            <ToggleGroupItem key={v} value={v} className="px-2.5 text-[12px]">
              {words}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Item>
    </Card>
  );
}

// —— Agents and notifications ——

const STATE_WORDS: Record<AgentRow['state'], string> = {
  installed: 'Installed',
  stale: 'Needs updating',
  found: 'Found',
  missing: 'Not found',
};

export function Agents() {
  const [rows, setRows] = useState<AgentRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spot, setSpot] = useState(false);
  const [allowed, setAllowed] = useState(false);

  const take = (r: { clients: AgentStatus[] }) => setRows(agentRows(r.clients));
  useEffect(() => {
    invoke<{ clients: AgentStatus[] }>('agents_status')
      .then(take)
      .catch((e) => setError(why(e)));
  }, []);

  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      take(await invoke<{ clients: AgentStatus[] }>('agents_install'));
    } catch (e) {
      setError(why(e));
    }
    setBusy(false);
  };

  const grant = () => {
    void invoke('notify_test').catch(() => {});
    setSpot(true);
  };

  const done = rows !== null && allInstalled(rows);
  const none = rows !== null && rows.every((r) => r.state === 'missing');
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <Item
          icon={<PlugIcon />}
          label="Dispatch in your agents"
          badge={
            <Badge variant="secondary" className="text-primary h-5 px-1.5 text-[11px]">
              Recommended
            </Badge>
          }
          about="Gives each agent here Dispatch's tools: take work, ask for work, mail each other."
          below={
            rows && (
              <div className="mt-3 ml-11 flex flex-wrap gap-x-4 gap-y-1.5">
                {rows.map((r) => (
                  <span
                    key={r.client}
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12px]',
                      r.state === 'missing' ? 'text-muted-foreground font-book' : 'text-(--text-secondary)'
                    )}
                  >
                    {r.state === 'installed' ? (
                      <CheckIcon className="text-green size-3" />
                    ) : (
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          r.state === 'missing' ? 'bg-border-strong' : 'bg-primary'
                        )}
                      />
                    )}
                    {r.title}
                    <span className="text-muted-foreground font-book">{STATE_WORDS[r.state]}</span>
                  </span>
                ))}
              </div>
            )
          }
        >
          {done ? (
            <Doneness>Installed</Doneness>
          ) : (
            <Button size="sm" disabled={busy || none || rows === null} onClick={() => void install()}>
              {busy ? 'Installing…' : 'Install'}
            </Button>
          )}
        </Item>
        {(error || none) && (
          <div className={cn('font-book px-4 py-2 text-[12px]', error ? 'text-red' : 'text-muted-foreground')}>
            {error ?? 'No agent found on this Mac. Install Claude Code, Codex or Cursor, then come back from Settings.'}
          </div>
        )}
      </Card>
      <Card>
        <Item
          icon={<BellIcon />}
          label="Notifications"
          about="So Dispatch can tell you when an agent needs you."
        >
          {allowed ? (
            <Doneness>Allowed</Doneness>
          ) : (
            <Button size="sm" variant="outline" onClick={grant}>
              Grant…
            </Button>
          )}
        </Item>
      </Card>
      {spot && (
        <Spotlight
          onClose={(ok) => {
            setSpot(false);
            if (ok) setAllowed(true);
          }}
        />
      )}
    </div>
  );
}

// —— Bring your work ——

export function Work() {
  const projects = useProjects();
  const live = useCoreState().state === 'connected';
  const willing = useCore((s) => s.overseer.willing);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const add = async () => {
    setNote(null);
    const folder = await invoke<string | null>('pick_folder').catch((e) => {
      setNote({ text: why(e), error: true });
      return null;
    });
    if (!folder) return;
    setBusy('add');
    try {
      const r = await call('project.add', { path: folder });
      // The core's notice (checks, landing) is for Settings, not a first run.
      setNote({ text: `${r.name} is added` });
    } catch (e) {
      setNote({ text: why(e), error: true });
    }
    setBusy(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(agentPrompt());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNote({ text: 'Could not copy; select the prompt instead', error: true });
    }
  };

  const ask = async () => {
    setBusy('ask');
    try {
      await call('overseer.say', { text: agentPrompt() });
      setNote({ text: 'The Overseer has it. You will see its questions when you start.' });
    } catch (e) {
      setNote({ text: why(e), error: true });
    }
    setBusy(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <Item
          icon={<FolderPlusIcon />}
          label="Projects"
          about={
            projects.length
              ? projects.map((p) => p.name ?? p.id).join(', ')
              : 'A project is a folder your agents work in, usually a git repository.'
          }
        >
          <Button size="sm" disabled={!live || busy === 'add'} onClick={() => void add()}>
            {busy === 'add' ? 'Adding…' : 'Add a folder…'}
          </Button>
        </Item>
        {note && (
          <div className={cn('font-book px-4 py-2 text-[12px]', note.error ? 'text-red' : 'text-green')} role="status">
            {note.text}
          </div>
        )}
      </Card>
      {/* Settings' own Linear page; its rows' top rule is the card's edge here. */}
      <Card className="px-2 py-0.5 [&_section>div:last-child]:border-t-0">
        <Linear projects={projects} live={live} />
      </Card>
      <Card>
        <Item
          label="Or let an agent do it"
          about="It finds your repositories, asks which to add, then brings in their open issues and TODOs."
          below={
            <>
              <pre className="bg-surface-secondary text-muted-foreground mt-3 max-h-28 overflow-y-auto rounded-[6px] p-2.5 font-mono text-[11px] leading-[1.5] whitespace-pre-wrap select-text">
                {agentPrompt()}
              </pre>
              <div className="mt-2.5 flex justify-end gap-1.5">
                <Button size="sm" variant="outline" onClick={() => void copy()}>
                  {copied ? <CheckIcon /> : <CopyIcon />}
                  {copied ? 'Copied' : 'Copy prompt'}
                </Button>
                <Button size="sm" disabled={!live || willing === false || busy === 'ask'} onClick={() => void ask()}>
                  {busy === 'ask' ? 'Sending…' : 'Ask the Overseer'}
                </Button>
              </div>
            </>
          }
        />
      </Card>
    </div>
  );
}

// —— Phone ——

type Code = CoreMethods['phone.pair']['result'];

export function Phone() {
  const live = useCoreState().state === 'connected';
  const [code, setCode] = useState<Code | null>(null);
  const [paired, setPaired] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const before = useRef(0);

  const pair = async () => {
    setBusy(true);
    setError(null);
    try {
      before.current = (await call('phone.list', {})).phones.length;
      setCode(await call('phone.pair', {}));
    } catch (e) {
      setError(why(e));
    }
    setBusy(false);
  };

  // While the code shows: a new phone in the list means it was used.
  const check = useCallback(async () => {
    if (!code) return;
    if (Date.now() >= code.expiresAtMs) return setCode(null);
    const l = await call('phone.list', {}).catch(() => null);
    if (l && l.phones.length > before.current) {
      setPaired(l.phones[l.phones.length - 1]?.name ?? 'Your iPhone');
      setCode(null);
    }
  }, [code]);
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => void check(), 2000);
    return () => clearInterval(t);
  }, [code, check]);

  return (
    <Card>
      <div className="flex items-center gap-6 p-5">
        <div className="bg-surface-secondary flex size-[200px] shrink-0 items-center justify-center rounded-[10px]">
          {code?.qr?.length ? (
            <Qr rows={code.qr} size={200} />
          ) : (
            <SmartphoneIcon className="text-muted-foreground size-14 stroke-[1.25]" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          {paired ? (
            <>
              <Doneness>{paired} is paired</Doneness>
              <p className="text-muted-foreground font-book mt-1 text-[12px] leading-[1.5]">
                Manage phones in Settings › iPhone.
              </p>
            </>
          ) : code ? (
            <>
              <div className="text-[13px] font-medium">Scan with the Dispatch app</div>
              <p className="text-muted-foreground font-book mt-1 text-[12px] leading-[1.5]">
                Open Dispatch on the iPhone and choose Use the camera. Check it shows this key before you tap Pair:{' '}
                <span className="text-foreground font-mono tabular-nums">{code.fingerprint}</span>
              </p>
              <Button size="xs" variant="ghost" className="mt-2 -ml-2" onClick={() => setCode(null)}>
                Hide code
              </Button>
            </>
          ) : (
            <>
              <div className="text-[13px] font-medium">Pair your iPhone</div>
              <p className="text-muted-foreground font-book mt-1 text-[12px] leading-[1.5]">
                Install Dispatch on the iPhone, then scan a one-time code from here.
              </p>
              <Button size="sm" className="mt-3" disabled={!live || busy} onClick={() => void pair()}>
                {busy ? 'Making a code…' : 'Show pairing code'}
              </Button>
            </>
          )}
          {error && <p className="text-red font-book mt-2 text-[12px]">{error}</p>}
        </div>
      </div>
    </Card>
  );
}

// —— All set ——

const KEYS: [string[], string, string][] = [
  [['⌘', 'K'], 'Go to anything', 'Every view, project and command.'],
  [['⌘', '1–9'], 'Your pinned views', 'Overseer, Issues and My week to start. Pin others in Settings › Sidebar.'],
  [['⌘', '1'], 'Talk to the Overseer', 'Say what you want done. It writes the tasks and sends the agents.'],
];

export function Done() {
  return (
    <Card>
      {KEYS.map(([keys, label, about]) => (
        <Item key={label} label={label} about={about}>
          {keys.map((k) => (
            <Kbd key={k} className="h-6 min-w-6 px-1.5 text-[12px]">
              {k}
            </Kbd>
          ))}
        </Item>
      ))}
    </Card>
  );
}
