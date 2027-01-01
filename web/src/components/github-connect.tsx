// Connect GitHub, wherever a project turns out not to be connected: one
// button, and the form only once the core asks for more. Shared by a refused
// answer (`Refused`) and Settings › GitHub.
import { type ReactNode, useState, useSyncExternalStore } from 'react';

import { call, runsNow } from '@/core/store';
import { githubLinks, NEW_TOKEN, NOTICE, repoFor } from '@/lib/github';
import { openOutside } from '@/shell/outside';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';

const links = githubLinks((params) => call('integrate.connect', params));

/** How often a project was connected from this window: changes as it connects. */
export const useGithubTimes = (project: string) =>
  useSyncExternalStore(links.subscribe, () => links.times(project));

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

  const connect = async (typed?: { repo: string; token: string }) => {
    setBusy(true);
    const r = await links.connect(project, typed);
    setBusy(false);
    if (r.ok) {
      setToken('');
      return setRefused(null);
    }
    // The form stays open through a retry that found no core.
    setRefused((was) => ({ say: r.say, form: r.form || !!was?.form }));
    if (!typed) setRepo(repoFor(project, runsNow(), url) ?? '');
  };

  const said = refused && (
    <p role="alert" className="text-state-failed [overflow-wrap:anywhere] select-text">
      {refused.say}
    </p>
  );
  const button = !refused?.form && (
    <Button size="xs" variant="outline" disabled={busy || disabled} onClick={() => void connect()}>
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
        value={repo}
        disabled={busy}
        onChange={(e) => setRepo(e.target.value)}
      />
      <Input
        type="password"
        aria-label="GitHub token"
        placeholder="GitHub token"
        autoComplete="off"
        value={token}
        disabled={busy}
        onChange={(e) => setToken(e.target.value)}
      />
      {said}
      <div className="flex gap-1">
        <Button type="submit" size="xs" disabled={busy || disabled || !(repo.trim() || token.trim())}>
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => void openOutside(NEW_TOKEN)}>
          Get a token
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
