// Settings › GitHub: each project's connection (`integrate.*`). A connected
// one opens pull requests for its runs.
import { useCallback, useEffect, useRef, useState } from 'react';

import { githubSeen, useConnectGithub, useGithubTimes } from '@/components/github-connect';
import type { CoreMethods } from '@/core/methods.gen';
import { call, type Project } from '@/core/store';
import { NOTICE } from '@/lib/github';
import { Button } from '@/ui/button';

import { Row, Section, useEvery, useNote, why } from './parts';

type Link = CoreMethods['integrate.status']['result']['connections'][number];

const EVERY = 10_000;

export function Github({ projects, live }: { projects: Project[]; live: boolean }) {
  const [note, say] = useNote();
  return (
    <Section id="github" aside={note}>
      <p className="text-muted-foreground font-book px-2 py-2 text-[12px]">{NOTICE}</p>
      {projects.map((p) => (
        <One key={p.id} p={p} live={live} say={say} />
      ))}
    </Section>
  );
}

function One({ p, live, say }: { p: Project; live: boolean; say: (text: string, tone?: 'ok' | 'error') => void }) {
  // Undefined until the core has said.
  const [link, setLink] = useState<Link | null>();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = p.name || 'Unnamed project';

  // Only the newest answer counts: one asked before a connect says "not connected".
  const asked = useRef(0);
  const connected = useRef(false);
  const read = useCallback(async () => {
    const n = ++asked.current;
    try {
      const { connections } = await call('integrate.status', { project: p.id });
      if (n !== asked.current) return;
      const now = connections.find((c) => c.provider === 'github') ?? null;
      setLink(now);
      setFailed(null);
      const fresh = now && !connected.current;
      connected.current = !!now;
      if (fresh) githubSeen(p.id);
    } catch (e) {
      if (n === asked.current) setFailed(why(e));
    }
  }, [p.id]);
  useEvery(live ? EVERY : null, () => void read());
  // Connected from this window: no Connect again while that is read back.
  const times = useGithubTimes(p.id);
  useEffect(() => {
    if (!times) return;
    setLink((was) => was ?? undefined);
    void read();
  }, [times, read]);

  const disconnect = async () => {
    setBusy(true);
    try {
      await call('integrate.disconnect', { project: p.id, provider: 'github' });
      await read();
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(false);
  };

  if (link === undefined) return <Row label={name} about={failed ?? 'Asking the core…'} />;
  if (link === null) return <Unconnected project={p.id} name={name} live={live} failed={failed} />;
  const problem = failed ?? link.problem ?? link.last?.errors[0];
  return (
    <Row
      label={name}
      about={
        <>
          {link.settings.repo}
          {problem && <p className="text-red">{problem}</p>}
        </>
      }
    >
      <Button size="xs" variant="ghost" disabled={!live || busy} onClick={() => void disconnect()}>
        Disconnect
      </Button>
    </Row>
  );
}

/** Its own, so what was typed goes once the project is connected. */
function Unconnected({ project, name, live, failed }: { project: string; name: string; live: boolean; failed: string | null }) {
  const { button, form } = useConnectGithub(project, { disabled: !live });
  return (
    <Row label={name} about={form || failed}>
      {button}
    </Row>
  );
}
