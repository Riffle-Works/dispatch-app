// Setup's pages, and the card and row they are built from. Each does its one
// thing with the core or the host right here (install agents, pair a phone,
// hand the Overseer a first prompt), so "Continue" never waits on anything.
// The import and permission pages are `Import.tsx` and `Permissions.tsx`.
import { invoke } from '@tauri-apps/api/core';
import { BotIcon, CheckIcon, PlugIcon, SmartphoneIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Qr } from '@/components/Qr';
import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreState } from '@/core/store';
import { cn } from '@/lib/utils';
import { why } from '@/panels/settings/parts';
import {
  type Appearance,
  type Density,
  setAppearance,
  setDensity,
  useAppearance,
  useDensity,
} from '@/shell/theme';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { storeChoice, storedChoice } from '@/shell/overseer-choice';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { setMade, useMade } from './made';
import { type AgentRow, type AgentStatus, agentRows, allInstalled, type Scan } from './model';

/** A page's card: a box of rows. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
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
export function Item({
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
          {about && (
            <div className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">{about}</div>
          )}
        </div>
        {children && <div className="flex shrink-0 items-center gap-1.5 self-center">{children}</div>}
      </div>
      {below}
    </div>
  );
}

/** The green "done" a one-click button turns into. */
export function Doneness({ children }: { children: ReactNode }) {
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

// —— Agents ——

const STATE_WORDS: Record<AgentRow['state'], string> = {
  installed: 'Installed',
  stale: 'Needs updating',
  found: 'Ready to install',
  missing: 'Not on this Mac',
};

const ABOUT: Record<string, string> = {
  'claude-code': 'Anthropic’s coding agent in your terminal.',
  codex: 'OpenAI’s coding agent.',
  cursor: 'The editor’s agent.',
  'claude-desktop': 'The Claude app’s chats.',
};

export function Agents() {
  const [rows, setRows] = useState<AgentRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = (r: { clients: AgentStatus[] }) => {
    const next = agentRows(r.clients);
    setRows(next);
    setMade({ agents: allInstalled(next) });
  };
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

  const done = rows !== null && allInstalled(rows);
  const none = rows !== null && rows.every((r) => r.state === 'missing');
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <Item
          icon={<PlugIcon />}
          label="Dispatch in every agent"
          badge={
            <Badge variant="secondary" className="text-primary h-5 px-1.5 text-[11px]">
              Recommended
            </Badge>
          }
          about="One click adds Dispatch’s tools to each agent below: take work, ask you questions, hand off to each other."
        >
          {done ? (
            <Doneness>All installed</Doneness>
          ) : (
            <Button disabled={busy || none || rows === null} onClick={() => void install()}>
              {busy ? 'Installing…' : 'Install everywhere'}
            </Button>
          )}
        </Item>
        {(rows ?? []).map((r) => (
          <Item
            key={r.client}
            label={<span className={cn(r.state === 'missing' && 'text-muted-foreground')}>{r.title}</span>}
            about={ABOUT[r.client]}
          >
            <span
              className={cn(
                'inline-flex items-center gap-1.5 text-[12px]',
                r.state === 'installed'
                  ? 'text-green'
                  : r.state === 'missing'
                    ? 'text-muted-foreground font-book'
                    : 'text-(--text-secondary)'
              )}
            >
              {r.state === 'installed' ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    r.state === 'missing' ? 'bg-border-strong' : 'bg-primary'
                  )}
                />
              )}
              {STATE_WORDS[r.state]}
            </span>
          </Item>
        ))}
        {(error || none) && (
          <div
            className={cn('font-book px-4 py-2 text-[12px]', error ? 'text-red' : 'text-muted-foreground')}
          >
            {error ??
              'No agent found on this Mac. Install Claude Code, Codex or Cursor, then run setup again from Settings.'}
          </div>
        )}
      </Card>
      <Runs rows={rows} />
      <p className="text-muted-foreground font-book px-1 text-[11.5px] leading-[1.5]">
        Each agent’s own config gets one entry named dispatch. Remove it any time with{' '}
        <span className="font-mono">dispatch-core mcp remove</span>.
      </p>
    </div>
  );
}

/** Which agent the Overseer runs on: Claude Code or Codex, each on the
 *  model its own config names. Only agents found here are offered; with
 *  one, it is chosen. */
function Runs({ rows }: { rows: AgentRow[] | null }) {
  const made = useMade();
  const [choice, setChoice] = useState(() => storedChoice().agent);
  useEffect(() => {
    if (!made.scan)
      void invoke<Scan>('setup_scan')
        .then((scan) => setMade({ scan }))
        .catch(() => {});
  }, [made.scan]);
  const here = (client: string) => rows?.some((r) => r.client === client && r.state !== 'missing') ?? false;
  const options = (
    [
      ['claude', 'Claude Code', here('claude-code'), made.scan?.claude.model],
      ['codex', 'Codex', here('codex'), made.scan?.codex.model],
    ] as const
  ).filter(([, , found]) => found);
  const pick = (agent: 'claude' | 'codex') => {
    setChoice(agent);
    storeChoice(`${agent}:default`);
  };
  // One agent here: that is the choice, asked or not.
  useEffect(() => {
    if (options.length === 1 && options[0][0] !== choice) pick(options[0][0]);
  });
  if (!options.length) return null;
  return (
    <Card>
      <Item
        icon={<BotIcon />}
        label="Your Overseer runs on"
        about="It plans, writes tasks and sends agents. It uses your own default model; switch any time from its message box."
        below={
          <ToggleGroup
            value={[choice]}
            onValueChange={(v) => v[0] && pick(v[0] as 'claude' | 'codex')}
            aria-label="The Overseer's agent"
            spacing={2}
            className="mt-3 ml-11"
          >
            {options.map(([agent, title, , model]) => (
              <ToggleGroupItem
                key={agent}
                value={agent}
                className="data-pressed:ring-primary h-auto min-w-[168px] flex-col items-start gap-0.5 rounded-[8px] px-3 py-2 data-pressed:bg-transparent data-pressed:ring-2"
              >
                <span className="text-[12.5px] font-medium">{title}</span>
                <span className="text-muted-foreground font-book text-[11px]">
                  {model ? `Your default: ${model}` : 'Its default model'}
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        }
      />
    </Card>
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
                Open Dispatch on the iPhone and choose Use the camera. Check it shows this key before you tap
                Pair: <span className="text-foreground font-mono tabular-nums">{code.fingerprint}</span>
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
