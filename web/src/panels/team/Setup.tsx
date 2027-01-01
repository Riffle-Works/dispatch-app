// Getting on a team, and the team you are on: the Team page's top, Settings'
// Team page, and setup's Your team step. Not on a team: Create a team, which
// asks where it lives (Dispatch's server, a machine of yours set up with
// `cloud.add`, or one the Overseer sets up), founds it there (`team.found`)
// and shows the recovery phrase once; or Join with a link (`team.join`); or
// Recover, for someone who lost every device: the server and the phrase
// (`team.hosted`, then `team.recover`). On one: who is on it,
// Invite (a one-time link, `team.invite`) and Leave (`team.leave`).
import { CheckIcon, CircleAlertIcon, CopyIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { callAny, refusal, useCoreRead } from '@/components/mail';
import { call } from '@/core/store';
import { cn } from '@/lib/utils';
import { clearInvite } from '@/shell/invite';
import { openOutside } from '@/shell/outside';
import { show } from '@/shell/nav';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import { Badge } from '@/ui/badge';
import { RowCell } from '@/ui/ai/columns';
import { Button } from '@/ui/button';
import { Field, FieldLabel } from '@/ui/field';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Spinner } from '@/ui/spinner';
import { Textarea } from '@/ui/textarea';

import { TeamConnections } from './Connections';
import { REREAD_MS, TeamProjects } from './Projects';
import {
  AGENT_PROMPT,
  type Check,
  deviceName,
  devicesInOrder,
  findInvite,
  freeName,
  HOSTED,
  hostOf,
  lacksLeave,
  type Machine,
  machineFrom,
  machineName,
  needsSignIn,
  outOfReach,
  type Place,
  places,
  presenceWord,
  railwayNote,
  readyMachine,
  recoveryPhrase,
  joinNext,
  type TeamList,
  teamTitle,
  wasRemoved,
  withPresence,
  worksFor,
} from './model';

/** The teams this device is on, read again whenever a team changes.
 *  `team.members` answers from the list this core last verified, which only
 *  a shared project's sync or `team.devices` brings up to date, so each
 *  team's list is checked with its host too; out of reach, the kept one.
 *  Presence is only in `team.members`, so it is carried onto the fresh list. */
async function readTeams(): Promise<TeamList[]> {
  const { teams } = await call('team.members', {});
  return Promise.all(
    teams.map((t) =>
      call('team.devices', { team: t.team }).then(
        (fresh) => ({ team: t.team, devices: withPresence(fresh.devices, (t as TeamList).devices) }),
        () => outOfReach(t as TeamList)
      )
    )
  );
}

export function useTeams() {
  const { data, error, refresh } = useCoreRead(readTeams, ['team.', 'presence.', 'machine.status']);
  // A server that goes away sends nothing, so an open page asks.
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), REREAD_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  return { teams: data, error, refresh };
}

type Said = { ok: boolean; text: string } | null;

// Thrown when the person cancels a sign-in: it ends the step and says nothing.
const STOPPED = 'Stopped.';

// A new team's recovery phrase, kept here until the person says they wrote
// it down: the team list re-reads as soon as the team exists, and that must
// not take the phrase off the screen.
let phrase: string | null = null;
const phraseSubs = new Set<() => void>();
const setPhrase = (next: string | null) => {
  phrase = next;
  phraseSubs.forEach((f) => f());
};
export const usePhrase = () =>
  useSyncExternalStore(
    (f) => (phraseSubs.add(f), () => void phraseSubs.delete(f)),
    () => phrase
  );

function SaidLine({ said }: { said: Said }) {
  if (!said) return null;
  return (
    <p
      role="status"
      className={cn(
        'font-book flex items-start gap-1.5 text-[12px] leading-[1.45]',
        said.ok ? 'text-state-review' : 'text-state-failed'
      )}
    >
      {said.ok ? <CheckIcon className="mt-0.5 size-3 shrink-0" /> : <CircleAlertIcon className="mt-0.5 size-3 shrink-0" />}
      {said.text}
    </p>
  );
}

function Labeled({ id, label, about, children }: { id: string; label: string; about?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[12px] font-medium">
        {label}
      </Label>
      {children}
      {about && <p className="text-muted-foreground font-book text-[12px] leading-[1.45]">{about}</p>}
    </div>
  );
}

/** Copies `text`, saying so on the button for a moment. */
function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}
    >
      {done ? <CheckIcon /> : <CopyIcon />}
      {done ? 'Copied' : label}
    </Button>
  );
}

// —— Not on a team ——

type Mode = 'create' | 'join' | 'recover' | null;

/** Create a team, Join with a link, or Recover; `invite` opens Join with it filled in.
 *  `onCreated` (else `onDone`) runs once a team is founded, its phrase kept. */
export function Start({
  invite,
  onDone,
  onCreated = onDone,
}: {
  invite?: string | null;
  onDone: () => void;
  onCreated?: () => void;
}) {
  const agent = useAgentSetup();
  const [mode, setMode] = useState<Mode>(invite ? 'join' : agent ? 'create' : null);
  useEffect(() => {
    if (invite) setMode('join');
  }, [invite]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={mode === 'create' ? 'default' : 'outline'}
          aria-pressed={mode === 'create'}
          onClick={() => setMode(mode === 'create' ? null : 'create')}
        >
          Create a team
        </Button>
        <Button
          variant={mode === 'join' ? 'default' : 'outline'}
          aria-pressed={mode === 'join'}
          onClick={() => setMode(mode === 'join' ? null : 'join')}
        >
          Join with a link
        </Button>
        <Button
          variant={mode === 'recover' ? 'default' : 'ghost'}
          aria-pressed={mode === 'recover'}
          onClick={() => setMode(mode === 'recover' ? null : 'recover')}
        >
          Recover
        </Button>
      </div>
      {mode === 'create' && <CreateForm onDone={onCreated} />}
      {mode === 'join' && <JoinForm initial={invite ?? ''} onJoined={onDone} />}
      {mode === 'recover' && <RecoverForm onDone={onDone} />}
    </div>
  );
}

// An agent setting up a server for the team, kept across launches until the
// team is created or the person cancels: which machines there were when it
// started, so the one it adds is told apart.
type AgentSetup = { before: string[]; atMs: number };
const AGENT_KEY = 'team.agentSetup';
const agentSubs = new Set<() => void>();
let agentCache: { raw: string | null; value: AgentSetup | null } = { raw: null, value: null };
function readAgent(): AgentSetup | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(AGENT_KEY);
  } catch {}
  if (raw === agentCache.raw) return agentCache.value;
  let value: AgentSetup | null = null;
  try {
    const v = raw ? (JSON.parse(raw) as Partial<AgentSetup>) : null;
    if (v && Array.isArray(v.before)) value = { before: v.before.map(String), atMs: Number(v.atMs) || 0 };
  } catch {}
  agentCache = { raw, value };
  return value;
}
function writeAgent(value: AgentSetup | null) {
  try {
    if (value) localStorage.setItem(AGENT_KEY, JSON.stringify(value));
    else localStorage.removeItem(AGENT_KEY);
  } catch {}
  agentSubs.forEach((f) => f());
}
const useAgentSetup = () =>
  useSyncExternalStore((f) => (agentSubs.add(f), () => void agentSubs.delete(f)), readAgent);

type Where = 'hosted' | 'own' | 'agent';
const WHERE: { value: Where; title: string; about: string; tag?: string }[] = [
  { value: 'hosted', title: 'Dispatch hosts it', about: 'Sign in once in your browser and it’s ready.', tag: 'Free' },
  { value: 'own', title: 'Your own server', about: 'A machine of yours over SSH, or your Railway account.' },
  {
    value: 'agent',
    title: 'Let an agent set it up',
    about: 'The Overseer helps you pick where it lives and walks you through setting it up.',
  },
];

/** Where does it live? Three answers, then what that answer needs. */
function CreateForm({ onDone }: { onDone: () => void }) {
  const agent = useAgentSetup();
  const [where, setWhere] = useState<Where>(agent ? 'agent' : 'hosted');
  return (
    <div className="flex max-w-[520px] flex-col gap-3" data-create>
      <div>
        <p id="team-where" className="text-[13px] font-medium">
          Where does it live?
        </p>
        <p className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">
          Wherever it lives, the host can’t read your team’s work.
        </p>
      </div>
      <RadioGroup
        aria-labelledby="team-where"
        value={where}
        onValueChange={(v) => setWhere(v as Where)}
        className="gap-2"
      >
        {WHERE.map((w) => (
          <FieldLabel key={w.value} htmlFor={`team-where-${w.value}`}>
            <Field orientation="horizontal" data-where={w.value}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 text-[13px] font-medium">
                  {w.title}
                  {w.tag && <Badge variant="secondary">{w.tag}</Badge>}
                </span>
                <span className="text-muted-foreground font-book text-[12px] leading-[1.45]">{w.about}</span>
              </div>
              <RadioGroupItem id={`team-where-${w.value}`} value={w.value} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {where === 'hosted' && <Hosted onDone={onDone} />}
      {where === 'own' && <OwnServer onDone={onDone} onAgent={() => setWhere('agent')} />}
      {where === 'agent' && <ByAgent onDone={onDone} />}
    </div>
  );
}

const machinesNow = async () => (await call('machine.list', {})).machines as Machine[];

/** Waits until a machine just added has answered or given up: its link
 *  connects in the background. At most `ms`; then it is as it is. With
 *  `untilUp` it waits for `up` itself: right after signing in, the link
 *  still shows its old refusal until it reconnects. */
async function settled(name: string, ms = 15_000, untilUp = false): Promise<Machine | null> {
  const until = Date.now() + ms;
  for (;;) {
    const m = (await machinesNow()).find((x) => x.name === name) ?? null;
    const done = untilUp ? m?.status.state === 'up' : m?.status.state !== 'connecting';
    if (!m || done || Date.now() > until) return m;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Founds the team on `machine` and keeps its phrase to show. */
async function found(machine: string, onDone: () => void) {
  const r = await call('team.found', { machine });
  setPhrase(r.recoveryPhrase);
  writeAgent(null);
  onDone();
}

/** Busy words on the button, a line under it when something went wrong. */
function useStep() {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const run = async (first: string, work: (step: (words: string) => void) => Promise<void>) => {
    setBusy(first);
    setSaid(null);
    try {
      await work(setBusy);
    } catch (e) {
      if (!(e instanceof Error && e.message === STOPPED)) setSaid({ ok: false, text: refusal(e) });
    }
    setBusy(null);
  };
  return { busy, said, setSaid, run };
}

/** A sign-in code the person approves on the server's website. */
type Code = { userCode: string; url: string; deviceCode: string; interval: number };

/** Signs this core in to `server` the way `server login` does in a
 *  terminal: the core asks for a code, the browser opens on it, and the
 *  core polls until the person approves (it keeps the token; the page never
 *  sees it). Null when this core is too old to do it from the app. */
async function signIn(
  server: string,
  shown: (c: Code | null) => void,
  invite?: string,
  stopped: () => boolean = () => false
): Promise<'ok' | null> {
  let code: Code;
  try {
    code = (await callAny('server.login.start', invite ? { server, invite } : { server })) as Code;
  } catch (e) {
    if (/method not found|unknown method|no method/i.test(refusal(e))) return null;
    throw e;
  }
  shown(code);
  await openOutside(code.url).catch(() => {});
  try {
    for (;;) {
      await new Promise((r) => setTimeout(r, code.interval * 1000));
      if (stopped()) throw new Error(STOPPED);
      const r = (await callAny('server.login.poll', { server, deviceCode: code.deviceCode })) as { status: string };
      if (r.status === 'ok') return 'ok';
    }
  } finally {
    shown(null);
  }
}

/** The code to approve while signing in, with Open the page again and
 *  Cancel (which ends the wait; nothing else changes). */
function CodeLine({ code, verb, onCancel }: { code: Code; verb: string; onCancel: () => void }) {
  return (
    <p className="text-muted-foreground font-book text-[12px] leading-[1.45]" data-signin-code>
      Approve code <span className="text-foreground font-mono">{code.userCode}</span> in your browser to {verb}.{' '}
      <button type="button" className="text-foreground underline" onClick={() => void openOutside(code.url)}>
        Open the page again
      </button>{' '}
      ·{' '}
      <button type="button" className="text-foreground underline" onClick={onCancel}>
        Cancel
      </button>
    </p>
  );
}

/** A sign-in that can be cancelled: the code on screen, and whether the
 *  person pressed Cancel. */
function useSignIn() {
  const [code, setCode] = useState<Code | null>(null);
  const [stop, setStop] = useState({ now: false });
  return {
    code,
    begin: () => {
      const flag = { now: false };
      setStop(flag);
      return { shown: setCode, stopped: () => flag.now };
    },
    cancel: () => {
      stop.now = true;
      setCode(null);
    },
  };
}

type Sign = ReturnType<ReturnType<typeof useSignIn>['begin']>;

/** A server this core is linked to and signed in on: its machine name, and
 *  `giveUp` to take back the link if it was made here. */
type Linked = { name: string; giveUp: () => Promise<void> };

/** Links this core to the Dispatch server at `server` (reusing a link
 *  already made) and signs in there when it asks. The reason as a string
 *  when it can't; a link made here is then taken back. */
async function linkAndSignIn(
  server: string,
  base: string,
  step: (words: string) => void,
  sign: Sign,
  again: string
): Promise<Linked | string> {
  const all = await machinesNow();
  const linked = all.find((m) => bareUrl(m.server) === bareUrl(server)) ?? null;
  const name = linked?.name ?? freeName(base, all);
  if (!linked) await callAny('machine.add', { name, server });
  const giveUp = async () => {
    if (!linked) await callAny('machine.remove', { name }).catch(() => {});
  };
  let m = await settled(name);
  if (m?.status.state !== 'up' && needsSignIn(m?.status.error)) {
    step('Waiting for you to approve in your browser…');
    let signed: 'ok' | null;
    try {
      signed = await signIn(server, sign.shown, undefined, sign.stopped);
    } catch (e) {
      await giveUp();
      throw e;
    }
    if (signed === null) {
      await giveUp();
      return `This Dispatch core can't sign in from the app. Run \`dispatch-core server login ${server}\` in a terminal, then ${again} again.`;
    }
    step('Connecting…');
    m = await settled(name, 15_000, true);
  }
  if (m?.status.state !== 'up') {
    await giveUp();
    return needsSignIn(m?.status.error)
      ? 'The server still didn’t take this device after signing in. Try again in a minute.'
      : `${server === HOSTED ? 'Dispatch’s server' : server.replace(/^https?:\/\//, '')} didn’t answer. Try again in a minute.`;
  }
  return { name, giveUp };
}

/** Links to `server`, signing in when it asks, then founds the team on it. */
async function foundOnServer(
  server: string,
  base: string,
  step: (words: string) => void,
  sign: Sign,
  onDone: () => void
): Promise<string | null> {
  const linked = await linkAndSignIn(server, base, step, sign, 'Create team');
  if (typeof linked === 'string') return linked;
  step('Creating your team…');
  await found(linked.name, onDone);
  return null;
}

const bareUrl = (url?: string | null) => (url ?? '').trim().replace(/\/+$/, '').toLowerCase();

/** Dispatch hosts it: link to Dispatch's server, sign in there when it
 *  asks (a code approved in the browser), found the team there. */
function Hosted({ onDone }: { onDone: () => void }) {
  const { busy, said, setSaid, run } = useStep();
  const sign = useSignIn();
  const create = () =>
    run('Connecting to Dispatch…', async (step) => {
      const why = await foundOnServer(HOSTED, 'dispatch', step, sign.begin(), onDone);
      if (why) setSaid({ ok: false, text: why });
    });
  return (
    <div className="flex flex-col gap-2">
      {sign.code && <CodeLine code={sign.code} verb="sign in" onCancel={sign.cancel} />}
      <SaidLine said={said} />
      <div>
        <Button disabled={busy !== null} onClick={() => void create()}>
          {busy ?? 'Create team'}
        </Button>
      </div>
    </div>
  );
}

/** Your own server: pick a machine, then Create. One not yet set up is
 *  set up first (`cloud.add`, copying no sign-ins), then the team founded. */
function OwnServer({ onDone, onAgent }: { onDone: () => void; onAgent: () => void }) {
  const check = useCoreRead(() => call('cloud.check', {}), ['machine.']);
  const machines = useCoreRead(() => call('machine.list', {}), ['machine.']);
  const choices = useMemo(
    () => places(check.data as Check | null, (machines.data?.machines ?? []) as Machine[]),
    [check.data, machines.data]
  );
  const [key, setKey] = useState('');
  const [address, setAddress] = useState('');
  const picked = choices.find((p) => p.key === key) ?? choices[0] ?? null;
  const { busy, said, setSaid, run } = useStep();
  const sign = useSignIn();
  const note = railwayNote(check.data as Check | null);
  const server = serverAddress(address);

  const create = (place: Place) =>
    run(`Setting up ${place.label}… This takes a minute or two.`, async (step) => {
      if ('address' in place.how) {
        if (!server) return setSaid({ ok: false, text: 'Type the server’s address, starting with https://' });
        step('Connecting…');
        const why = await foundOnServer(server, machineName(server), step, sign.begin(), onDone);
        if (why) setSaid({ ok: false, text: why });
        return;
      }
      let name: string;
      if ('machine' in place.how) name = place.how.machine;
      else {
        const all = await machinesNow();
        const r = await call(
          'cloud.add',
          'ssh' in place.how
            ? { target: 'ssh', host: place.how.ssh, name: freeName(machineName(place.how.ssh), all) }
            : { target: 'railway', name: freeName('team', all) }
        );
        if (!r.machine || r.core?.ok === false) throw new Error(r.core?.said || `${place.label} didn’t answer.`);
        name = r.machine.name;
      }
      step('Creating your team…');
      await found(name, onDone);
    });

  if (check.data === null && !check.error)
    return <p className="text-muted-foreground font-book text-[12px]">Looking for your machines…</p>;
  if (!picked) return null;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void create(picked);
      }}
    >
      <Labeled id="team-machine" label="Machine" about={note ?? undefined}>
        <NativeSelect
          id="team-machine"
          className="w-full"
          value={picked.key}
          disabled={busy !== null}
          onChange={(e) => setKey(e.target.value)}
        >
          {choices.map((p) => (
            <NativeSelectOption key={p.key} value={p.key}>
              {p.label} · {p.about}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Labeled>
      {'address' in picked.how && (
        <Labeled id="team-server" label="Address">
          <Input
            id="team-server"
            autoFocus
            value={address}
            disabled={busy !== null}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="https://"
            spellCheck={false}
            aria-invalid={Boolean(address.trim()) && !server}
            className="font-mono text-[12px]"
          />
        </Labeled>
      )}
      {choices.length === 1 && (
        <p className="text-muted-foreground font-book text-[12px] leading-[1.45]" data-own-empty>
          No SSH hosts or Railway sign-in on this Mac.{' '}
          <button type="button" className="text-foreground underline" onClick={() => (check.refresh(), machines.refresh())}>
            Look again
          </button>{' '}
          or{' '}
          <button type="button" className="text-foreground underline" onClick={onAgent}>
            let an agent do it
          </button>
          .
        </p>
      )}
      {sign.code && <CodeLine code={sign.code} verb="sign in" onCancel={sign.cancel} />}
      <SaidLine said={said} />
      <div>
        <Button type="submit" disabled={busy !== null || ('address' in picked.how && !server)}>
          {busy ?? 'Create team'}
        </Button>
      </div>
    </form>
  );
}

/** A Dispatch server's address as typed, cleaned, or null: `https://` (or
 *  `http://` for one on this Mac). */
function serverAddress(text: string): string | null {
  const t = text.trim().replace(/\/+$/, '');
  const m = machineFrom(t);
  return m && 'server' in m ? m.server : null;
}

/** Let an agent set it up: the Overseer sets up the machine in its chat;
 *  this waits for it to answer, then the person creates the team here. */
function ByAgent({ onDone }: { onDone: () => void }) {
  const agent = useAgentSetup();
  const machines = useCoreRead(() => call('machine.list', {}), ['machine.']);
  const ready = agent ? readyMachine(agent.before, (machines.data?.machines ?? []) as Machine[]) : null;
  const { busy, said, run } = useStep();

  const start = () =>
    run('Starting…', async () => {
      writeAgent({ before: (await machinesNow()).map((m) => m.name), atMs: Date.now() });
      show('overseer', { say: AGENT_PROMPT });
    });

  if (!agent)
    return (
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground font-book text-[12px] leading-[1.45]">
          It works in the Overseer’s chat: it looks at what you have, asks what matters to you, and sets up the place you pick with you. Come back here to create the team once it’s ready.
        </p>
        <SaidLine said={said} />
        <div>
          <Button disabled={busy !== null} onClick={() => void start()}>
            {busy ?? 'Start'}
          </Button>
        </div>
      </div>
    );
  return (
    <div className="flex flex-col gap-2" data-agent-setup={ready ? 'ready' : 'working'}>
      <p className="font-book flex items-center gap-1.5 text-[12px] leading-[1.45]" role="status">
        {ready ? (
          <>
            <CheckIcon className="text-state-review size-3 shrink-0" />
            <span>
              <span className="font-medium">{ready}</span> is ready to host your team.
            </span>
          </>
        ) : (
          <>
            <Spinner className="size-3 shrink-0" />
            The Overseer is setting up a server for your team.
          </>
        )}
      </p>
      <SaidLine said={said} />
      <div className="flex gap-2">
        {ready ? (
          <Button
            disabled={busy !== null}
            onClick={() => void run('Creating your team…', () => found(ready, onDone))}
          >
            {busy ?? 'Create team'}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => show('overseer')}>
            Open the Overseer
          </Button>
        )}
        <Button variant="ghost" disabled={busy !== null} onClick={() => writeAgent(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A new team's recovery phrase, shown once, until the person says they
 *  kept it. Shows nothing otherwise. */
export function Phrase() {
  const phrase = usePhrase();
  if (!phrase) return null;
  const words = phrase.trim().split(/\s+/);
  return (
    <div className="flex max-w-[520px] flex-col gap-3" data-phrase>
      <div>
        <p className="text-[13px] font-medium">Team created. Write down its recovery phrase.</p>
        <p className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">
          It is shown once. If every device on the team is lost, these 24 words are the only way back in.
        </p>
      </div>
      <ol className="bg-surface-control grid grid-cols-3 gap-x-4 gap-y-1 rounded-[8px] px-3 py-2.5 font-mono text-[12px]">
        {words.map((w, i) => (
          <li key={i} className="flex gap-2">
            <span className="text-muted-foreground w-5 text-right tabular-nums">{i + 1}</span>
            {w}
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <CopyButton text={phrase} />
        <Button onClick={() => setPhrase(null)}>I wrote it down</Button>
      </div>
    </div>
  );
}

/** For someone who lost every device: the server the team lives on and its
 *  24 words. Links to the server and signs in there (as a member of the
 *  team), asks it which team it hosts, then adds this Mac with the phrase.
 *  A link made here is taken back when it fails. */
function RecoverForm({ onDone }: { onDone: () => void }) {
  const [address, setAddress] = useState(HOSTED);
  const [text, setText] = useState('');
  const { busy, said, setSaid, run } = useStep();
  const sign = useSignIn();
  const server = serverAddress(address);
  const words = recoveryPhrase(text);

  const recover = () =>
    run('Connecting…', async (step) => {
      if (!server || !words) return;
      const linked = await linkAndSignIn(server, machineName(server), step, sign.begin(), 'Recover');
      if (typeof linked === 'string') return setSaid({ ok: false, text: linked });
      step('Recovering…');
      try {
        const { team } = await call('team.hosted', { machine: linked.name });
        await call('team.recover', { team, machine: linked.name, phrase: words });
      } catch (e) {
        await linked.giveUp();
        throw e;
      }
      onDone();
    });

  return (
    <form
      className="flex max-w-[440px] flex-col gap-3"
      data-recover
      onSubmit={(e) => {
        e.preventDefault();
        void recover();
      }}
    >
      <Labeled id="team-recover-server" label="Server">
        <Input
          id="team-recover-server"
          value={address}
          disabled={busy !== null}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="https://"
          spellCheck={false}
          aria-invalid={!server}
          className="font-mono text-[12px]"
        />
      </Labeled>
      <Labeled
        id="team-phrase"
        label="Recovery phrase"
        about={text.trim() && !words ? 'It is 24 words.' : 'The 24 words shown when the team was created.'}
      >
        <Textarea
          id="team-phrase"
          autoFocus
          value={text}
          disabled={busy !== null}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={Boolean(text.trim()) && !words}
          className="font-mono text-[12px]"
        />
      </Labeled>
      {sign.code && <CodeLine code={sign.code} verb="sign in" onCancel={sign.cancel} />}
      <SaidLine said={said} />
      <div>
        <Button type="submit" disabled={busy !== null || !server || !words}>
          {busy ?? 'Recover team'}
        </Button>
      </div>
    </form>
  );
}

/** The invite link (pasted, or opened elsewhere), then Join: one field.
 *  Join does the rest: links this Mac to the team's server (asking first
 *  unless it is Dispatch's own), signs in there with the browser (the page
 *  offers this team, from the invite), then joins. */
export function JoinForm({ initial, onJoined }: { initial: string; onJoined: () => void }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const sign = useSignIn();
  // A server the link names that is not Dispatch's own: linked only when
  // the person says Add, never because a link said so.
  const [server, setServer] = useState<string | null>(null);
  useEffect(() => {
    if (initial) setText(initial);
  }, [initial]);
  const link = findInvite(text);
  useEffect(() => setServer(null), [link]);

  /** Links this core to `address` and waits for it to answer or give up. */
  const linkServer = async (address: string) => {
    const all = await machinesNow();
    const have = all.find((m) => m.server?.replace(/\/+$/, '') === address);
    const name = have?.name ?? freeName(machineName(address), all);
    if (!have) await callAny('machine.add', { name, server: address });
    await settled(name);
  };

  const join = async (approved?: string) => {
    if (!link) return;
    setBusy('Joining…');
    setSaid(null);
    setServer(null);
    try {
      // Each refusal leads to at most one step: link, then sign in, then join.
      for (let tries = 0; ; tries++) {
        try {
          await call('team.join', { link });
          break;
        } catch (e) {
          const why = refusal(e);
          const next = tries < 3 ? joinNext(link, why) : null;
          if (!next) throw e;
          if (next.step === 'add') {
            if (next.ask && approved !== next.server) {
              setServer(next.server);
              return;
            }
            setBusy('Connecting…');
            await linkServer(next.server);
          } else {
            setBusy('Waiting for you to approve in your browser…');
            const { shown, stopped } = sign.begin();
            const signed = await signIn(next.server, shown, link, stopped);
            if (signed === null) throw e;
            const linked = (await machinesNow()).find((m) => bareUrl(m.server) === bareUrl(next.server));
            if (linked) await settled(linked.name, 15_000, true);
          }
          setBusy('Joining…');
        }
      }
      clearInvite();
      onJoined();
    } catch (e) {
      if (!(e instanceof Error && e.message === STOPPED)) setSaid({ ok: false, text: refusal(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <form
      className="flex max-w-[440px] flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (link) void join();
      }}
    >
      <Labeled
        id="team-link"
        label="Invite link"
        about={
          link
            ? `A team hosted on ${hostOf(link)}. The link works once.`
            : text.trim()
              ? 'That is not an invite link. It starts with dispatch-join:'
              : 'Ask a teammate for one: Team, then Invite.'
        }
      >
        <Input
          id="team-link"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="dispatch-join:…"
          spellCheck={false}
          aria-invalid={Boolean(text.trim()) && !link}
          className="font-mono text-[12px]"
        />
      </Labeled>
      {sign.code && <CodeLine code={sign.code} verb="join" onCancel={sign.cancel} />}
      <SaidLine said={said} />
      {server ? (
        <div className="flex flex-col gap-2" role="alertdialog" aria-label="Add a team server" data-add-server>
          <p className="text-[13px] leading-[1.45]">
            This team lives on <span className="font-mono text-[12px] break-all">{server}</span>. Connect to it?
          </p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy !== null} onClick={() => void join(server)}>
              Connect and join
            </Button>
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setServer(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button type="submit" disabled={busy !== null || !link}>
            {busy ?? 'Join team'}
          </Button>
        </div>
      )}
    </form>
  );
}

// —— On a team ——

const DOT: Record<string, string> = {
  online: 'bg-state-review',
  away: 'bg-state-waiting',
  offline: 'border border-(--text-ghost) bg-transparent',
};

/** One team whole: its devices, its projects and whatever `children` add; or
 *  that you are off it. */
export function TeamBlock({
  team,
  all,
  onChange,
  children,
}: {
  team: TeamList;
  all: TeamList[];
  onChange: () => void;
  children?: ReactNode;
}) {
  if (wasRemoved(team)) return <Removed team={team} all={all} onChange={onChange} />;
  return (
    <div className="flex flex-col">
      <Members team={team} all={all} onChange={onChange} />
      <TeamProjects team={team} />
      {children}
    </div>
  );
}

/** A teammate removed this device. OK takes the team off this Mac too. */
function Removed({ team, all, onChange }: { team: TeamList; all: TeamList[]; onChange: () => void }) {
  const { busy, said, run } = useStep();
  return (
    <section className="flex flex-col items-start gap-2 px-2 pt-1 pb-2" data-removed={team.team}>
      <div>
        <h2 className="text-[13px] font-medium">
          You were removed from {all.length > 1 ? `the team ${teamTitle(team, all).toLowerCase()}` : 'the team'}
        </h2>
        <p className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">
          Its projects stay on this Mac but no longer sync.
        </p>
      </div>
      <SaidLine said={said} />
      <Button
        size="sm"
        disabled={busy !== null}
        onClick={() =>
          void run('Clearing…', async () => {
            await callAny('team.leave', { team: team.team });
            onChange();
          })
        }
      >
        {busy ?? 'OK'}
      </Button>
    </section>
  );
}

/** One team: Invite and Leave, then its devices, each other one with
 *  Remove. `onChange` re-reads the teams after a leave or a removal. */
export function Members({ team, all, onChange }: { team: TeamList; all: TeamList[]; onChange: () => void }) {
  const [invite, setInvite] = useState<{ link: string; expiresMs: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const devices = devicesInOrder(team);

  // A new key for the rest: what the removed device had, it keeps.
  const remove = async (device: string) => {
    setBusy(true);
    setSaid(null);
    try {
      await call('team.remove', { team: team.team, device });
      onChange();
    } catch (e) {
      setSaid({ ok: false, text: refusal(e) });
    }
    setBusy(false);
  };

  const makeInvite = async () => {
    setBusy(true);
    setSaid(null);
    try {
      setInvite(await call('team.invite', { team: team.team }));
    } catch (e) {
      setSaid({ ok: false, text: refusal(e) });
    }
    setBusy(false);
  };

  const leave = async () => {
    setBusy(true);
    setSaid(null);
    try {
      await callAny('team.leave', { team: team.team });
      onChange();
    } catch (e) {
      // `team.remove` of this device is no stand-in: it takes the device off
      // the list, then fails to hand the rest a new key and keeps the team here.
      setSaid({
        ok: false,
        text: lacksLeave(refusal(e))
          ? 'Leaving needs a newer Dispatch core. Nothing changed.'
          : refusal(e),
      });
    }
    setBusy(false);
  };

  return (
    <section className="flex flex-col" data-team={team.team}>
      <div className="flex h-8 items-center gap-2 px-2">
        <h2 className="text-muted-foreground text-[11px] font-medium">{teamTitle(team, all)}</h2>
        {team.devices.length > 0 && (
          <span className="text-muted-foreground font-book text-[11px] tabular-nums">{team.devices.length}</span>
        )}
        <span className="flex-1" />
        <Button size="xs" variant="outline" disabled={busy} onClick={() => void makeInvite()}>
          Invite
        </Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => setLeaving(true)}>
          Leave
        </Button>
      </div>
      {invite && (
        <div className="flex flex-col gap-1.5 px-2 pt-0.5 pb-2" data-invite>
          <div className="flex gap-1.5">
            <Input
              readOnly
              value={invite.link}
              aria-label="Invite link"
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono text-[12px]"
            />
            <CopyButton text={invite.link} />
          </div>
          <p className="text-muted-foreground font-book text-[12px]">
            Send it to one person. It works once, for {worksFor(invite.expiresMs)}.
          </p>
        </div>
      )}
      <SaidLine said={said} />
      <ul className="flex flex-col">
        {devices.map((d) => {
          const word = presenceWord(d);
          return (
            <li key={d.id} data-columns-row="device" className="flex h-8 items-center gap-2 px-2 text-[13px]" data-device={d.id}>
              <span className={cn('size-1.5 shrink-0 rounded-full', d.me ? DOT.online : team.unreachable ? DOT.offline : DOT[word])} />
              <span className="min-w-0 truncate font-medium">{deviceName(d)}</span>
              {d.me && <span className="text-muted-foreground font-book text-[12px]">this Mac</span>}
              <span className="flex-1" />
              {!d.me && !team.unreachable && (
                <RowCell
                  col="status"
                  className={cn('font-book w-12 text-[12px]', word === 'online' ? 'text-state-review' : 'text-muted-foreground')}
                >
                  {word}
                </RowCell>
              )}
              {!d.me && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setRemoving({ id: d.id, name: deviceName(d) })}
                >
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It gets nothing shared from now on. What it already has, it keeps.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && void remove(removing.id)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave {all.length > 1 ? 'this team' : 'your team'}?</AlertDialogTitle>
            <AlertDialogDescription>
              Shared projects stay on this Mac but stop syncing. Coming back takes a new invite.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void leave()}>
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** Your teams, or how to get on one: what Settings' Team page shows. */
export function TeamSetup({ invite }: { invite?: string | null }) {
  const { teams, error, refresh } = useTeams();
  const kept = usePhrase();
  if (!teams && !kept) return error ? <SaidLine said={{ ok: false, text: error }} /> : null;
  if (kept || !teams?.length)
    return (
      <div className="px-2">{kept ? <Phrase /> : <Start invite={invite} onDone={refresh} />}</div>
    );
  return (
    <div className="flex flex-col gap-3">
      {teams.map((t) => (
        <TeamBlock key={t.team} team={t} all={teams} onChange={refresh}>
          <TeamConnections team={t.team} />
        </TeamBlock>
      ))}
    </div>
  );
}
