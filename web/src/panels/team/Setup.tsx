// Getting on a team, and the team you are on: the Team page's top, Settings'
// Team page, and setup's Join your team step. Not on a team: Create a team
// (`team.found` on a machine that hosts its device list, then the recovery
// phrase, once) or Join with a link (`team.join`). On one: who is on it,
// Invite (a one-time link, `team.invite`) and Leave (`team.leave`).
import { CheckIcon, CircleAlertIcon, CopyIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { callAny, refusal, useCoreRead } from '@/components/mail';
import { call } from '@/core/store';
import { cn } from '@/lib/utils';
import { clearInvite } from '@/shell/invite';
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
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import {
  deviceName,
  devicesInOrder,
  findInvite,
  hostChoices,
  hostOf,
  lacksLeave,
  type Machine,
  machineFrom,
  machineName,
  serverToAdd,
  presenceWord,
  type TeamList,
  teamTitle,
  worksFor,
} from './model';

/** The teams this device is on, read again whenever a team changes.
 *  `team.members` answers from the list this core last verified, which only
 *  a shared project's sync or `team.devices` brings up to date, so each
 *  team's list is checked with its host too; out of reach, the kept one. */
async function readTeams(): Promise<TeamList[]> {
  const { teams } = await call('team.members', {});
  return Promise.all(
    teams.map((t) =>
      call('team.devices', { team: t.team }).then(
        (fresh) => ({ team: t.team, devices: fresh.devices }),
        () => t as TeamList
      )
    )
  );
}

export function useTeams() {
  const { data, error, refresh } = useCoreRead(readTeams, ['team.', 'presence.']);
  return { teams: data, error, refresh };
}

type Said = { ok: boolean; text: string } | null;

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

type Mode = 'create' | 'join' | null;

/** Create a team or Join with a link; `invite` opens Join with it filled in. */
export function Start({ invite, onDone }: { invite?: string | null; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(invite ? 'join' : null);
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
      </div>
      {mode === 'create' && <CreateForm onDone={onDone} />}
      {mode === 'join' && <JoinForm initial={invite ?? ''} onJoined={onDone} />}
    </div>
  );
}

const ADD = '+add';

/** Your name, a machine to host the team, then Create. */
function CreateForm({ onDone }: { onDone: () => void }) {
  const machines = useCoreRead(() => call('machine.list', {}), ['machine.']);
  const hosts = useMemo(() => hostChoices((machines.data?.machines ?? []) as Machine[]), [machines.data]);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const loaded = machines.data !== null;
  // The first reachable machine, until one is picked; adding one when none is reachable.
  const picked = host || hosts.find((h) => h.ok)?.name || (loaded ? ADD : '');
  const adding = picked === ADD;

  const addMachine = async () => {
    const how = machineFrom(address);
    if (!how) return setSaid({ ok: false, text: 'Type user@host for SSH, or a server’s https:// address.' });
    setBusy(true);
    setSaid(null);
    try {
      const n = machineName(address);
      await callAny('machine.add', { name: n, ...how });
      machines.refresh();
      setHost(n);
      setAddress('');
    } catch (e) {
      const why = refusal(e);
      setSaid({
        ok: false,
        text:
          'server' in how && /sign|token|login/i.test(why)
            ? `Sign this Mac in to ${how.server} first: run dispatch-core server login ${how.server} in a terminal.`
            : why,
      });
    }
    setBusy(false);
  };

  const create = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await call('team.found', { machine: picked, name: name.trim() });
      setPhrase(r.recoveryPhrase);
      onDone();
    } catch (e) {
      setSaid({ ok: false, text: refusal(e) });
    }
    setBusy(false);
  };

  return (
    <form
      className="flex max-w-[440px] flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!adding && picked && name.trim()) void create();
      }}
    >
      <Labeled id="team-name" label="Your name" about="What teammates see beside your work.">
        <Input id="team-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
      </Labeled>
      <Labeled
        id="team-host"
        label="Hosted on"
        about="The host keeps the list of the team’s devices. It never gets the team’s key, so it cannot read your work."
      >
        <NativeSelect
          id="team-host"
          className="w-full"
          value={picked}
          disabled={!loaded}
          onChange={(e) => setHost(e.target.value)}
        >
          {!loaded && <NativeSelectOption value="">Reading your machines…</NativeSelectOption>}
          {hosts.map((h) => (
            <NativeSelectOption key={h.name} value={h.name} disabled={!h.ok}>
              {h.name} · {h.about}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={ADD}>Add a machine…</NativeSelectOption>
        </NativeSelect>
      </Labeled>
      {adding && (
        <Labeled
          id="team-address"
          label="Machine’s address"
          about="user@host for one of your machines over SSH, or a Dispatch server’s https:// address."
        >
          <div className="flex gap-1.5">
            <Input
              id="team-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addMachine();
                }
              }}
              placeholder="me@box or https://…"
              spellCheck={false}
              className="font-mono text-[12px]"
            />
            <Button type="button" variant="outline" disabled={busy || !address.trim()} onClick={() => void addMachine()}>
              Add
            </Button>
          </div>
        </Labeled>
      )}
      <SaidLine said={said} />
      <div>
        <Button type="submit" disabled={busy || adding || !picked || !name.trim()}>
          {busy && !adding ? 'Creating…' : 'Create team'}
        </Button>
      </div>
    </form>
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

/** The invite link (pasted, or opened elsewhere), your name, then Join. */
export function JoinForm({ initial, onJoined }: { initial: string; onJoined: () => void }) {
  const [text, setText] = useState(initial);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  // A server the link names that this core has no link to: added only when
  // the person says Add, never because a link said so.
  const [server, setServer] = useState<string | null>(null);
  useEffect(() => {
    if (initial) setText(initial);
  }, [initial]);
  const link = findInvite(text);
  useEffect(() => setServer(null), [link]);

  const join = async () => {
    if (!link) return;
    setBusy(true);
    setSaid(null);
    setServer(null);
    try {
      await call('team.join', { link, name: name.trim() });
      clearInvite();
      onJoined();
    } catch (e) {
      const unknown = serverToAdd(link, refusal(e));
      if (unknown) setServer(unknown);
      else setSaid({ ok: false, text: refusal(e) });
    }
    setBusy(false);
  };

  const addServer = async () => {
    if (!server) return;
    setBusy(true);
    try {
      await callAny('machine.add', { name: machineName(server), server });
    } catch {
      setServer(null);
      setSaid({
        ok: false,
        text: `Sign this Mac in to ${server} first: run dispatch-core server login ${server} in a terminal, then Join again.`,
      });
      setBusy(false);
      return;
    }
    setBusy(false);
    await join();
  };

  return (
    <form
      className="flex max-w-[440px] flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (link && name.trim()) void join();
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
          autoFocus={!initial}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="dispatch-join:…"
          spellCheck={false}
          aria-invalid={Boolean(text.trim()) && !link}
          className="font-mono text-[12px]"
        />
      </Labeled>
      <Labeled id="team-join-name" label="Your name" about="What teammates see beside your work.">
        <Input
          id="team-join-name"
          autoFocus={Boolean(initial)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
        />
      </Labeled>
      <SaidLine said={said} />
      {server ? (
        <div className="flex flex-col gap-2" role="alertdialog" aria-label="Add a team server" data-add-server>
          <p className="text-[13px] leading-[1.45]">
            Add <span className="font-mono text-[12px] break-all">{server}</span> as a team server?
          </p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => void addServer()}>
              Add
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setServer(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button type="submit" disabled={busy || !link || !name.trim()}>
            {busy ? 'Joining…' : 'Join team'}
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

/** One team: Invite and Leave, then its devices. */
export function Members({ team, all, onLeft }: { team: TeamList; all: TeamList[]; onLeft: () => void }) {
  const [invite, setInvite] = useState<{ link: string; expiresMs: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const [leaving, setLeaving] = useState(false);
  const devices = devicesInOrder(team);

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
      onLeft();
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
            <li key={d.id} className="flex h-8 items-center gap-2 px-2 text-[13px]" data-device={d.id}>
              <span className={cn('size-1.5 shrink-0 rounded-full', d.me ? DOT.online : DOT[word])} />
              <span className="min-w-0 truncate font-medium">{deviceName(d)}</span>
              {d.me && <span className="text-muted-foreground font-book text-[12px]">this Mac</span>}
              <span className="flex-1" />
              {!d.me && (
                <span
                  className={cn('font-book text-[12px]', word === 'online' ? 'text-state-review' : 'text-muted-foreground')}
                >
                  {word}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave {all.length > 1 ? 'this team' : 'your team'}?</AlertDialogTitle>
            <AlertDialogDescription>
              This Mac stops getting the team’s shared projects and messages. Coming back takes a new invite.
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
        <Members key={t.team} team={t} all={teams} onLeft={refresh} />
      ))}
    </div>
  );
}
