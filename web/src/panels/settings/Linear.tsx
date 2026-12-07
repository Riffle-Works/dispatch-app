// Settings › Linear: sign in to Linear from the window, then connect each
// project to a team, sync it, import its issues or disconnect it. Everything
// is a core call (`linear.*`, `integrate.*`, `sync.take`), as in
// defaults/mods/settings/linear.js; this keeps what the core last said.
import { useCallback, useRef, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, type Project } from '@/core/store';
import { Button } from '@/ui/button';

import { ago, Row, Section, useEvery, useNote, why } from './parts';

type Who = CoreMethods['linear.whoami']['result'];
type Team = CoreMethods['linear.teams']['result']['teams'][number];
type Link = CoreMethods['integrate.status']['result']['connections'][number];

// How often the account and each project's link are asked for, and how often
// while a browser sign-in waits.
const EVERY = 10_000;
const WAITING_EVERY = 1_500;

// Board statuses as they ship, and the state a new Linear team has for each.
const SUGGESTED: Record<string, string> = {
  draft: 'Backlog',
  ready: 'Todo',
  working: 'In Progress',
  landed: 'Done',
  dropped: 'Canceled',
};

// Seconds between sync passes: several projects on one team each poll it, and
// every 30 seconds runs into Linear's rate limit.
const INTERVAL_SEC = 120;

const TIP = 'Linear approves the workspace open in your browser, so switch to the one you want before you approve.';

const nameOf = (p: Project) => p.name ?? p.id;

export function Linear({ projects, live }: { projects: Project[]; live: boolean }) {
  const [who, setWho] = useState<Who | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [links, setLinks] = useState<Record<string, Link | null>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [note, say] = useNote();
  const teamsRef = useRef<Team[]>([]);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  const refresh = useCallback(async () => {
    try {
      const w = await call('linear.whoami', {});
      setWho(w);
      if (!w.signedIn) {
        teamsRef.current = [];
        return;
      }
      if (!teamsRef.current.length) {
        teamsRef.current = (await call('linear.teams', {})).teams;
        setTeams(teamsRef.current);
      }
      const next: Record<string, Link | null> = {};
      for (const p of projectsRef.current) {
        const s = await call('integrate.status', { project: p.id });
        next[p.id] = s.connections.find((c) => c.provider === 'linear') ?? null;
      }
      setLinks(next);
    } catch (e) {
      setWho({ signedIn: false, failure: why(e), notice: '' });
    }
  }, []);

  useEvery(live ? (who?.waiting ? WAITING_EVERY : EVERY) : null, () => void refresh());

  // One step for a project (or the account): shown as busy, a refusal said
  // beside the heading, then asked again.
  const act = async (key: string, words: string, step: () => Promise<string | null>) => {
    setBusy((b) => ({ ...b, [key]: words }));
    try {
      const said = await step();
      if (said) say(said);
    } catch (e) {
      say(`${words} did not work: ${why(e)}`, 'error');
    }
    setBusy(({ [key]: _, ...rest }) => rest);
    void refresh();
  };

  const signIn = () =>
    act('account', 'Signing in', async () => {
      const started = await call('linear.signIn', {});
      setWho(started);
      if (started.authorizeUrl) window.open(started.authorizeUrl, '_blank', 'noopener');
      return null;
    });

  const connect = (p: Project, team: Team) =>
    act(p.id, 'Connecting', async () => {
      await call('integrate.connect', { project: p.id, provider: 'linear', team: team.key, intervalSec: INTERVAL_SEC });
      await call('sync.take', { project: p.id });
      await call('integrate.sync', { project: p.id, provider: 'linear' });
      return `${nameOf(p)} is connected to ${team.name}`;
    });

  const suggest = (p: Project, link: Link, missing: string[]) => {
    const team = teams.find((t) => t.id === link.settings.team);
    const statuses = { ...(link.settings.mapping.statuses ?? {}) };
    for (const s of missing) if (SUGGESTED[s]) statuses[s] = SUGGESTED[s];
    return act(p.id, 'Mapping statuses', async () => {
      await call('integrate.connect', {
        project: p.id,
        provider: 'linear',
        team: team?.key ?? link.settings.team ?? undefined,
        statuses,
        intervalSec: link.settings.intervalSec ?? INTERVAL_SEC,
      });
      await call('integrate.sync', { project: p.id, provider: 'linear' });
      return `${nameOf(p)}'s statuses are mapped`;
    });
  };

  const account = busy.account;
  let head;
  if (!who) head = <Row label="Linear" about="Asking the core…" />;
  else if (who.waiting)
    head = (
      <Row label="Waiting for Linear" about={`Approve Dispatch in the browser tab that opened. ${TIP}`}>
        {who.authorizeUrl && (
          <Button size="xs" variant="ghost" onClick={() => window.open(who.authorizeUrl!, '_blank', 'noopener')}>
            Open again
          </Button>
        )}
      </Row>
    );
  else if (!who.signedIn)
    head = (
      <Row
        label="Linear"
        about={`${who.failure ? `The last sign-in did not finish: ${who.failure}. ` : ''}Sign in to keep each project's tasks and its Linear issues in step, both ways. ${TIP}`}
      >
        <Button size="sm" disabled={!!account || !live} onClick={() => void signIn()}>
          {account ?? 'Sign in to Linear'}
        </Button>
      </Row>
    );
  else
    head = (
      <Row
        label={`Signed in as ${who.person?.name ?? 'you'}`}
        about={`Workspace: ${who.person?.organizationName ?? 'Linear'}. Edits you make on the board go to Linear as you.`}
      >
        <Button size="xs" variant="ghost" disabled={!!account} onClick={() => void signIn()}>
          Switch workspace
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={!!account}
          onClick={() =>
            void act('account', 'Signing out', async () => (await call('linear.signOut', {}), 'Signed out of Linear'))
          }
        >
          Sign out
        </Button>
      </Row>
    );

  return (
    <Section id="linear" title="Linear" aside={note}>
      {head}
      {who?.signedIn &&
        projects.map((p) => {
          const link = links[p.id];
          const doing = busy[p.id];
          const working = doing && <span className="text-muted-foreground font-book text-[12px]">{doing}…</span>;
          if (link === undefined) return <Row key={p.id} label={nameOf(p)} about="Asking the core…" />;
          if (link === null)
            return (
              <Row key={p.id} label={nameOf(p)} about="Not connected to Linear.">
                {working ||
                  teams.map((t) => (
                    <Button key={t.id} size="xs" variant="outline" onClick={() => void connect(p, t)}>
                      {teams.length === 1 ? `Connect to ${t.name}` : t.key}
                    </Button>
                  ))}
              </Row>
            );
          const team = teams.find((t) => t.id === link.settings.team);
          const last = link.last;
          const missing = [
            ...new Set(link.unmapped.filter((u) => u.field === 'status' && u.direction === 'push').map((u) => u.value)),
          ];
          const errors = [...(last?.errors ?? []), ...(last?.containers?.errors ?? [])];
          const words = [`${team?.name ?? 'A Linear team'}${link.lastMs ? `, synced ${ago(link.lastMs)}` : ', not synced yet'}.`];
          if (link.problem) words.push(link.problem);
          if (errors.length)
            words.push(`Last pass: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`);
          if (missing.length) words.push(`No Linear state for ${missing.join(', ')}.`);
          return (
            <Row key={p.id} label={nameOf(p)} about={words.join(' ')}>
              {working || (
                <>
                  {missing.some((s) => SUGGESTED[s]) && (
                    <Button size="xs" onClick={() => void suggest(p, link, missing)}>
                      Use suggested mapping
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      void act(p.id, 'Syncing', async () => {
                        await call('integrate.sync', { project: p.id, provider: 'linear' });
                        return null;
                      })
                    }
                  >
                    Sync now
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      void act(p.id, 'Importing', async () => {
                        const r = await call('linear.import', { project: p.id });
                        return `Imported ${r.createdLocal} issues into ${nameOf(p)}`;
                      })
                    }
                  >
                    Import issues
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      void act(p.id, 'Disconnecting', async () => {
                        await call('integrate.disconnect', { project: p.id, provider: 'linear' });
                        return `${nameOf(p)} is no longer synced`;
                      })
                    }
                  >
                    Disconnect
                  </Button>
                </>
              )}
            </Row>
          );
        })}
    </Section>
  );
}
