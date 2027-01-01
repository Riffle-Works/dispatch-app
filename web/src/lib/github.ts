// Connecting a project to GitHub (`integrate.connect`). It is asked with
// nothing first: a core that finds the repository and sign-in by itself
// connects at once, and one that needs more refuses, which opens the form. The
// token typed there goes to the core and is not kept here. Pure, for node --test.

type Connect = { project: string; provider: 'github'; repo?: string; token?: string };
export type Typed = { repo?: string; token?: string };
/** `form`: whether typing the repository and a token could help. `repo`: the
 *  one the refusal names. */
export type Outcome = { ok: true } | { ok: false; say: string; form: boolean; repo: string | null };

/** The core's notice, which it only gives once connected. */
export const NOTICE = 'Everyone who can see the repository can read synced tasks.';
/** GitHub's page for a new token, set to what a connection needs. */
export const NEW_TOKEN = 'https://github.com/settings/tokens/new?scopes=repo&description=Dispatch';

/** The call got no answer from the core: its client's words, or the system's
 *  (`Broken pipe (os error 32)`) with nothing of the core's around them. */
const NO_CORE = /^(?:no core is connected|the connection closed|no answer in time|[^`]*\(os error \d+\))\.?$/;

/** `owner/name` out of a GitHub link or address, or as typed; else null. */
export function repoIn(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  const at = /^(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?(?:www\.|ssh\.)?github\.com(?::\d+)?[/:](.*)$/i.exec(t);
  const [owner, name, ...rest] = (at ? at[1] : t).replace(/\/+$/, '').split('/');
  if (!at && rest.length) return null;
  const repo = `${owner}/${(name ?? '').replace(/\.git$/, '')}`;
  return /^[\w-]+\/[\w.-]+$/.test(repo) ? repo : null;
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

const wordsOf = (e: unknown) => String((e as { message?: unknown } | null)?.message ?? e ?? '').trim();

/** The repository in the command a refusal suggests (not its `owner/name`). */
function named(said: string): string | null {
  const repo = /--repo ([\w-]+\/[\w.-]*\w)/.exec(said)?.[1];
  return repo && repo !== 'owner/name' ? repo : null;
}

/** A refusal without the command line in it: the form is the way here. */
function plain(words: string, token?: string): string {
  let said = token ? words.replaceAll(token, '•••') : words;
  // Sentences that give a command to run, whole: a command can hold stops.
  said = said.replace(/`[^`]*\bdispatch-core\b[^`]*`|\bdispatch-core\b.*$/g, '\0');
  said = said.replace(/(^|[.!?]\s+)[^.!?\0]*\0[^.!?]*[.!?]?/g, '$1').trim();
  said = said.replace(/--repo owner\/name/g, 'a repository (owner/name)').replace(/--repo\b/g, 'a repository');
  said = said.replace(/--token\b/g, 'a token') || 'The core gave no reason';
  // A name the core quotes keeps its case: gh, a project's.
  said = (said[0] === '`' ? said : said[0].toUpperCase() + said.slice(1)).replace(/`/g, '');
  return /[.!?]$/.test(said) ? said : `${said}.`;
}

type Core = {
  /** Whether the project has a GitHub connection. */
  connected: (project: string) => Promise<boolean>;
  connect: (params: Connect) => Promise<unknown>;
};

/** The window's GitHub connections: makes them, and tells what shows an older
 *  refusal when its project has been connected since. */
export function githubLinks(core: Core) {
  const found = new Map<string, number>();
  const subs = new Set<() => void>();
  /** The project turned out to be connected. */
  const seen = (project: string) => {
    found.set(project, (found.get(project) ?? 0) + 1);
    for (const f of subs) f();
  };
  return {
    seen,
    /** How often a project was found connected: more than before, and it is connected since. */
    times: (project: string) => found.get(project) ?? 0,
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    /** Asks the core, for a connection made elsewhere. */
    async look(project: string) {
      if (await core.connected(project).catch(() => false)) seen(project);
    },
    async connect(project: string, typed: Typed = {}): Promise<Outcome> {
      const repo = repoIn(typed.repo) ?? typed.repo?.trim();
      const token = typed.token?.trim();
      try {
        // Connecting again would put the defaults over a connection's settings.
        if (!(await core.connected(project)))
          await core.connect({ project, provider: 'github', ...(repo && { repo }), ...(token && { token }) });
      } catch (e) {
        const words = wordsOf(e);
        if (NO_CORE.test(words))
          return { ok: false, say: 'Dispatch couldn’t reach its core. Try again.', form: false, repo: null };
        return { ok: false, say: plain(words, token), form: true, repo: named(words) };
      }
      seen(project);
      return { ok: true };
    },
  };
}
