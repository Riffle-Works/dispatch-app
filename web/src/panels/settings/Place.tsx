// Settings › Always on: whether Dispatch runs on this Mac or on a server of
// yours, so agents go on with the Mac closed. Sets a server up (`cloud.add`),
// moves projects to it and back (`project.move`, `project.home`), and opens
// Dispatch there. It asks this Mac's own core throughout (`core/place.ts`),
// so it works while the server is out of reach.
import { CheckIcon } from 'lucide-react';
import { type FormEvent, useCallback, useMemo, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { callHere, moveProject, runOn } from '@/core/place';
import { useCoreState } from '@/core/store';
import { hosts, type HereProject, leftToDo, type Machine, machineOf, older, type Spot, spots, sshHost } from '@/lib/place';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { freeName, machineFrom, machineName } from '../team/model';
import { Row, Section, useEvery, useNote, why } from './parts';

type Check = CoreMethods['cloud.check']['result'];
type Added = CoreMethods['cloud.add']['result'];
type Data = { machines: Machine[]; projects: HereProject[]; version: string };

const EVERY = 10_000;
const SIGN_INS: Record<string, string> = { claude: 'Claude', github: 'GitHub', codex: 'Codex' };

export function Place() {
  const core = useCoreState();
  const on = machineOf(core);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // One thing at a time: what is under way, in words, and on which row.
  const [busy, setBusy] = useState<{ at: string; words: string } | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  // What went wrong last, under the row it happened on: it says what to do.
  const [wrong, setWrong] = useState<{ at: string; text: string } | null>(null);
  const [note, say] = useNote();

  const read = useCallback(async () => {
    try {
      const [m, p, s] = await Promise.all([
        callHere('machine.list', {}),
        callHere('project.list', {}),
        callHere('core.status', {}),
      ]);
      setData({ machines: m.machines, projects: p.projects, version: s.version });
      setFailed(null);
    } catch (e) {
      setFailed(why(e));
    }
  }, []);
  useEvery(EVERY, () => void read());

  const step = async (at: string, words: string, work: (to: (words: string) => void) => Promise<string | null>) => {
    setBusy({ at, words });
    setNotes([]);
    setWrong(null);
    try {
      const done = await work((next) => setBusy({ at, words: next }));
      if (done) say(done);
    } catch (e) {
      setWrong({ at, text: why(e).replace(/`/g, '') });
    }
    setBusy(null);
    void read();
  };

  /** Moves `projects` there one by one, then opens Dispatch there. A project
   *  that cannot move stops it: nothing is opened half way. */
  const use = (machine: string, projects: HereProject[]) =>
    step(machine, `Asking ${machine}…`, async (to) => {
      for (const p of projects) {
        to(`Moving ${p.name}…`);
        const { notes } = await moveProject(p.id, machine);
        setNotes((all) => [...all, ...notes]);
      }
      to(`Opening on ${machine}…`);
      await runOn(machine);
      return null;
    });

  const update = (m: Machine, host: string) =>
    step(m.name, `Updating ${m.name}…`, async () => {
      const r = await callHere('cloud.add', { target: 'ssh', host, name: m.name });
      return r.core?.ok === false ? Promise.reject(new Error(r.core.said)) : `${m.name} is up to date`;
    });

  if (!data)
    return (
      <Section id="place">
        <Row label={failed ? 'This Mac’s core did not answer' : 'Looking for your machines…'} about={failed} />
      </Section>
    );

  const machines = hosts(data.machines);
  const all = spots(data.projects, data.machines);
  const here = all.filter((s) => s.at === 'here').map((s) => s.project);
  return (
    <>
      <Section id="place" title="Dispatch runs on" aside={note}>
        <Row label="This Mac" about="Agents stop while it sleeps or is shut down.">
          {on === null ? (
            <InUse />
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void step('', 'Opening on this Mac…', () => runOn(null).then(() => null))}
            >
              {busy?.at === '' ? busy.words : 'Use this Mac'}
            </Button>
          )}
        </Row>
        <Wrong at="" wrong={wrong} />
        {machines.map((m) => {
          const host = sshHost(m);
          const there = core.state === 'connected' && on === m.name ? core.version : null;
          const old = there !== null && older(there, data.version);
          return (
            <div key={m.name} data-machine={m.name}>
              <Row
                label={m.name}
                about={
                  there === null && m.status.state !== 'up' && m.status.error
                    ? `Can’t reach it: ${m.status.error}`
                    : old
                      ? `It has core ${there}; this Mac has ${data.version}.`
                      : 'Agents go on with this Mac closed.'
                }
              >
                {old && host && (
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void update(m, host)}>
                    Update
                  </Button>
                )}
                {busy?.at === m.name ? (
                  <span role="status" className="text-muted-foreground font-book text-[12px]">
                    {busy.words}
                  </span>
                ) : on === m.name ? (
                  <InUse />
                ) : (
                  choosing !== m.name && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => (here.length ? setChoosing(m.name) : void use(m.name, []))}
                    >
                      Use {m.name}
                    </Button>
                  )
                )}
              </Row>
              <Wrong at={m.name} wrong={wrong} />
              {choosing === m.name && on !== m.name && (
                <Choose
                  machine={m.name}
                  projects={here}
                  busy={busy !== null}
                  onCancel={() => setChoosing(null)}
                  onUse={(picked) => void use(m.name, picked)}
                />
              )}
            </div>
          );
        })}
        {notes.map((n) => (
          <p key={n} className="text-muted-foreground font-book px-2 py-2 text-[12px] leading-[1.45]">
            {n}
          </p>
        ))}
        {adding ? (
          <AddServer
            machines={data.machines}
            onCancel={() => setAdding(false)}
            onAdded={(name, more) => {
              setAdding(false);
              setNotes(more);
              say(`${name} is ready`);
              void read().then(() => setChoosing(name));
            }}
          />
        ) : (
          <Row label="Add a server" about="A machine you can SSH into, or a service in your Railway account. It stays yours.">
            <Button size="sm" variant={machines.length ? 'outline' : 'default'} onClick={() => setAdding(true)}>
              Add…
            </Button>
          </Row>
        )}
      </Section>
      {machines.length > 0 && all.length > 0 && (
        <Projects
          spots={all}
          machines={machines}
          on={on}
          busy={busy}
          wrong={wrong}
          onMove={(p, to) =>
            void step(p.id, 'Moving…', async () => {
              const r = await moveProject(p.id, to);
              setNotes(r.notes);
              return `${p.name} is on ${to}`;
            })
          }
          onBack={(p) =>
            void step(p.id, 'Bringing back…', async () => {
              await callHere('project.home', { project: p.id, here: true });
              return `${p.name} is on this Mac`;
            })
          }
        />
      )}
    </>
  );
}

function Wrong({ at, wrong }: { at: string; wrong: { at: string; text: string } | null }) {
  if (wrong?.at !== at) return null;
  return (
    <p role="alert" className="text-red px-2 pb-2.5 text-[12px] leading-[1.45] break-words">
      {wrong.text}
    </p>
  );
}

const InUse = () => (
  <span className="text-muted-foreground flex items-center gap-1 text-[12px]">
    <CheckIcon className="text-green size-3.5" /> In use
  </span>
);

/** Which of this Mac's projects come along, all ticked at first. */
function Choose({
  machine,
  projects,
  busy,
  onCancel,
  onUse,
}: {
  machine: string;
  projects: HereProject[];
  busy: boolean;
  onCancel: () => void;
  onUse: (picked: HereProject[]) => void;
}) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const picked = projects.filter((p) => !off.has(p.id));
  return (
    <div className="flex flex-col gap-2 px-2 pt-1 pb-3">
      <p className="text-muted-foreground font-book text-[12px] leading-[1.45]">
        Bring these projects. {machine} clones each from its git remote, so push what it should have. Work already
        running finishes on this Mac.
      </p>
      <Ticks
        items={projects.map((p) => ({ id: p.id, label: p.name, about: p.path }))}
        off={off}
        disabled={busy}
        onChange={setOff}
      />
      <div className="flex gap-1.5">
        <Button size="sm" disabled={busy} onClick={() => onUse(picked)}>
          {picked.length ? `Move ${picked.length} and use ${machine}` : `Use ${machine}`}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Ticks({
  items,
  off,
  disabled,
  onChange,
}: {
  items: { id: string; label: string; about?: string }[];
  off: ReadonlySet<string>;
  disabled: boolean;
  onChange: (off: ReadonlySet<string>) => void;
}) {
  const toggle = (id: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  return (
    <ul className="flex max-h-60 flex-col overflow-y-auto">
      {items.map((i) => (
        <li key={i.id}>
          <Label className="h-7 text-[13px]">
            <Checkbox checked={!off.has(i.id)} disabled={disabled} onCheckedChange={(on) => toggle(i.id, on)} />
            <span className="shrink-0">{i.label}</span>
            <span className="text-muted-foreground font-book min-w-0 truncate text-[12px]">{i.about}</span>
          </Label>
        </li>
      ))}
    </ul>
  );
}

function Projects({
  spots,
  machines,
  on,
  busy,
  wrong,
  onMove,
  onBack,
}: {
  spots: Spot[];
  machines: Machine[];
  on: string | null;
  busy: { at: string; words: string } | null;
  wrong: { at: string; text: string } | null;
  onMove: (p: HereProject, to: string) => void;
  onBack: (p: HereProject) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const to = machines.find((m) => m.name === (picked ?? on)) ?? machines[0];
  return (
    <Section
      id="place-projects"
      title="Projects"
      aside={
        machines.length > 1 && (
          <NativeSelect aria-label="Move projects to" value={to.name} onChange={(e) => setPicked(e.target.value)}>
            {machines.map((m) => (
              <NativeSelectOption key={m.name} value={m.name}>
                {m.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )
      }
    >
      {spots.map((s) => (
        <div key={s.project.id}>
          <Row
            label={s.project.name}
            about={s.at === 'here' ? 'On this Mac' : `On ${s.machine.name}, with a copy here`}
          >
            <Button
              size="xs"
              variant={s.at === 'here' ? 'outline' : 'ghost'}
              disabled={busy !== null}
              onClick={() => (s.at === 'here' ? onMove(s.project, to.name) : onBack(s.project))}
            >
              {busy?.at === s.project.id ? busy.words : s.at === 'here' ? `Move to ${to.name}` : 'Bring back'}
            </Button>
          </Row>
          <Wrong at={s.project.id} wrong={wrong} />
        </div>
      ))}
    </Section>
  );
}

const OTHER = 'other';
const RAILWAY = 'railway';

/** Sets a server up: where it is, and which sign-ins it may have. */
function AddServer({
  machines,
  onCancel,
  onAdded,
}: {
  machines: Machine[];
  onCancel: () => void;
  onAdded: (name: string, notes: string[]) => void;
}) {
  const [check, setCheck] = useState<Check | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Once: what this Mac has (`~/.ssh/config`, Railway, sign-ins).
  useEvery(check ? null : EVERY, () => {
    callHere('cloud.check', {}).then(setCheck, (e) => setError(why(e)));
  });

  const known = useMemo(() => {
    const has = new Set(machines.map(sshHost));
    return (check?.sshHosts ?? []).filter((h) => !has.has(h));
  }, [check, machines]);
  if (!check)
    return <Row label={error ? 'This Mac could not be checked' : 'Looking at this Mac’s SSH hosts…'} about={error} />;

  const at = key ?? known[0] ?? OTHER;
  const typed = machineFrom(address.trim());
  const host = at === RAILWAY ? null : at === OTHER ? (typed && 'target' in typed ? typed.target : null) : at;
  const found = check.signIns.filter((s) => s.found);
  const claude = check.signIns.find((s) => s.name === 'claude' && !s.found);
  const ready = at === RAILWAY || host !== null;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const signIns = found.filter((s) => !off.has(s.name)).map((s) => s.name);
    if (token.trim()) signIns.push('claude');
    try {
      const r: Added = await callHere('cloud.add', {
        ...(host ? { target: 'ssh', host } : { target: 'railway' }),
        name: freeName(host ? machineName(host) : 'cloud', machines),
        signIns,
        claudeToken: token.trim() || null,
      });
      if (!r.machine || r.core?.ok === false) throw new Error(r.core?.said || 'It did not answer.');
      onAdded(r.machine.name, [...leftToDo(r.notes), ...(r.agent?.ok === false ? [r.agent.said] : [])]);
    } catch (e) {
      setError(why(e));
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-3 px-2 py-3" onSubmit={(e) => void add(e)}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="place-host" className="text-[12px] font-medium">
          Server
        </Label>
        {(known.length > 0 || check.railway.signedIn) && (
          <NativeSelect id="place-host" className="w-full" value={at} disabled={busy} onChange={(e) => setKey(e.target.value)}>
            {known.map((h) => (
              <NativeSelectOption key={h} value={h}>
                {h}
              </NativeSelectOption>
            ))}
            {check.railway.signedIn && (
              <NativeSelectOption value={RAILWAY}>Railway · a new service, billed by Railway</NativeSelectOption>
            )}
            <NativeSelectOption value={OTHER}>Another address…</NativeSelectOption>
          </NativeSelect>
        )}
        {at === OTHER && (
          <Input
            id={known.length > 0 || check.railway.signedIn ? undefined : 'place-host'}
            aria-label="SSH address"
            placeholder="you@server"
            value={address}
            disabled={busy}
            spellCheck={false}
            onChange={(e) => setAddress(e.target.value)}
            className="font-mono text-[12px]"
          />
        )}
        {at !== RAILWAY && (
          <p className="text-muted-foreground font-book text-[12px] leading-[1.45]">
            Linux or macOS, reached with an SSH key. 4 GB of memory suits two or three agents.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-medium">Sign-ins to copy there</span>
        {found.length > 0 && (
          <Ticks
            items={found.map((s) => ({ id: s.name, label: SIGN_INS[s.name] ?? s.name, about: s.from }))}
            off={off}
            disabled={busy}
            onChange={setOff}
          />
        )}
        {claude && (
          <Input
            type="password"
            aria-label="Claude token"
            placeholder="Claude token, from `claude setup-token`"
            value={token}
            disabled={busy}
            autoComplete="off"
            onChange={(e) => setToken(e.target.value)}
            className="font-mono text-[12px]"
          />
        )}
        <p className="text-muted-foreground font-book text-[12px] leading-[1.45]">
          Agents there use them. They are kept on that server, readable by you only.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-red text-[12px] leading-[1.45] break-words">
          {error}
        </p>
      )}
      <div className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={!ready || busy}>
          {busy ? 'Setting up… a minute or two' : 'Set up'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
