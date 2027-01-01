// Connecting a project to GitHub (`integrate.connect`). It is asked with
// nothing first: a core that finds the repository and sign-in by itself
// connects at once, and one that needs more refuses, which opens the form. The
// token typed there goes to the core and is not kept here. Pure, for node --test.

type Connect = { project: string; provider: 'github'; repo?: string; token?: string };
export type Typed = { repo?: string; token?: string };
/** `form`: whether typing the repository and a token could help. */
export type Outcome = { ok: true } | { ok: false; say: string; form: boolean };

/** The core's notice, which it only gives once connected. */
export const NOTICE = 'Everyone who can see the repository can read synced tasks.';
/** GitHub's page for a new token, set to what a connection needs. */
export const NEW_TOKEN = 'https://github.com/settings/tokens/new?scopes=repo&description=Dispatch';

const NO_CORE = /no core is connected|connection closed|no answer in time/;

/** `owner/name` out of a GitHub link or address, or as typed; else null. */
export function repoIn(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  const m = /^(?:(?:https?:\/\/|ssh:\/\/git@|git@)?github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/.exec(t);
  if (!m) return null;
  return /github\.com/.test(t) || t.split('/').length === 2 ? `${m[1]}/${m[2]}` : null;
}

/** The repository a project's pull requests are in, as far as the app knows:
 *  by the link in the refusal, else by its runs. */
export function repoFor(
  project: string,
  runs: readonly { project: string; pr?: { url: string } | null }[],
  url?: string | null
): string | null {
  return repoIn(url) ?? repoIn(runs.find((r) => r.project === project && r.pr)?.pr?.url);
}

function plain(e: unknown, token?: string): string {
  let said = String((e as { message?: unknown } | null)?.message ?? e ?? '').trim() || 'The core gave no reason';
  if (token) said = said.replaceAll(token, '•••');
  said = said.replace(/--repo owner\/name/g, 'a repository (owner/name)').replace(/--repo\b/g, 'a repository');
  said = said.replace(/--token\b/g, 'a token');
  said = said[0].toUpperCase() + said.slice(1);
  return /[.!?]$/.test(said) ? said : `${said}.`;
}

/** The window's GitHub connections: makes them, and tells what shows an older
 *  refusal when its project has been connected since. */
export function githubLinks(send: (params: Connect) => Promise<unknown>) {
  const made = new Map<string, number>();
  const subs = new Set<() => void>();
  return {
    /** How often a project was connected here: more than before, and it is connected since. */
    times: (project: string) => made.get(project) ?? 0,
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    async connect(project: string, typed: Typed = {}): Promise<Outcome> {
      const repo = repoIn(typed.repo) ?? typed.repo?.trim();
      const token = typed.token?.trim();
      try {
        await send({ project, provider: 'github', ...(repo && { repo }), ...(token && { token }) });
      } catch (e) {
        if (NO_CORE.test(String(e))) return { ok: false, say: 'Dispatch couldn’t reach its core. Try again.', form: false };
        return { ok: false, say: plain(e, token), form: true };
      }
      made.set(project, (made.get(project) ?? 0) + 1);
      for (const f of subs) f();
      return { ok: true };
    },
  };
}
