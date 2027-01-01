// Connect GitHub, wherever a project turns out not to be connected: one
// button, and the form only once the core asks for more. Shared by a refused
// answer (`Refused`) and Settings › GitHub. Draw it only while the project is
// not connected: the token typed lives in it, and goes with it.
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { call, runsNow } from '@/core/store';
import { githubLinks, NEW_TOKEN, NOTICE, repoFor } from '@/lib/github';
import { openOutside } from '@/shell/outside';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';

const links = githubLinks({
  connected: async (project) =>
    (await call('integrate.status', { project })).connections.some((c) => c.provider === 'github'),
  connect: (params) => call('integrate.connect', params),
});

/** Tells the window a project is connected, when something else found out. */
export const githubSeen = links.seen;

/** How often a project was found connected: changes as it connects. */
export const useGithubTimes = (project: string) =>
  useSyncExternalStore(links.subscribe, () => links.times(project));

/** Shows until the project is connected, here or anywhere. Looks again as the
 *  window comes back in front: it may have been connected in a terminal. */
export function UntilConnected({ project, children }: { project: string; children: ReactNode }) {
  const times = useGithubTimes(project);
  const [before] = useState(times);
  const gone = times > before;
  useEffect(() => {
    if (gone) return;
    const look = () => void links.look(project);
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [project, gone]);
  return gone ? null : children;
}

/** The button, and what goes under it once the core refused. `url`: a pull
 *  request of the project, when one is at hand. */
export function useConnectGithub(
  project: string,
  { url, disabled = false }: { url?: string | null; disabled?: boolean } = {}
): { button: ReactNode; form: ReactNode } {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ say: string; form: boolean } | null>(null);
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  // Back from the form: the button takes the keyboard again.
  const [back, setBack] = useState(false);

  const connect = async (typed?: { repo: string; token: string }) => {
    if (busy || disabled) return;
    setBusy(true);
    const r = await links.connect(project, typed);
    setBusy(false);
    if (r.ok) {
      toast('GitHub is connected');
      setToken('');
      return setRefused(null);
    }
    // The form stays open through a retry that found no core.
    setRefused({ say: r.say, form: r.form || !!typed });
    if (!typed) setRepo(r.repo ?? repoFor(project, runsNow(), url) ?? '');
  };
  const cancel = () => {
    setToken('');
    setRefused(null);
    setBack(true);
  };

  const said = refused && (
    <p role="alert" className="text-state-failed [overflow-wrap:anywhere] select-text">
      {refused.say}
    </p>
  );
  const button = !refused?.form && (
    <Button size="xs" variant="outline" autoFocus={back} disabled={busy || disabled} onClick={() => void connect()}>
      {busy ? 'Connecting…' : 'Connect GitHub'}
    </Button>
  );
  const form = refused?.form ? (
    <form
      className="font-book flex w-full max-w-72 flex-col gap-1.5 text-[12px]"
      onSubmit={(e) => {
        e.preventDefault();
        void connect({ repo, token });
      }}
    >
      <Input
        aria-label="Repository"
        placeholder="owner/name"
        autoComplete="off"
        spellCheck={false}
        autoFocus={!repo}
        value={repo}
        onChange={(e) => setRepo(e.target.value)}
      />
      <Input
        type="password"
        aria-label="GitHub token"
        placeholder="GitHub token"
        autoComplete="off"
        autoFocus={!!repo}
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      {said}
      <div className="flex gap-1">
        <Button type="submit" size="xs" disabled={busy || disabled}>
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => void openOutside(NEW_TOKEN)}>
          Get a token
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
      </div>
    </form>
  ) : (
    said
  );
  return { button, form };
}

/** Under a line that says so: connect, and who will read what is synced. */
export function ConnectGithub({ project, url }: { project: string; url?: string | null }) {
  const { button, form } = useConnectGithub(project, { url });
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="text-muted-foreground">{NOTICE}</p>
      {form}
      {button}
    </div>
  );
}
