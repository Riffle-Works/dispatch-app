// Why the core refused an answer, for a person: its own words without the
// run's id in front, and the link they end on as somewhere to go. Pure, for
// node --test.

export type WhyNot = { text: string; url: string | null };

const URL_AT = /https?:\/\/[^\s)`'"]+/;
const NO_GITHUB = 'Dispatch isn’t connected to GitHub for this project.';
const CONNECT = 'Connect it in a terminal in the project’s folder: dispatch-core integrate connect --provider github';
/** The words that lead to the link, which the button says instead. */
const LEAD_IN = /[\s.;:,]*(?:(?:;|\.)\s*)?(?:Merge it on GitHub|Look at it again on GitHub|merge #\d+ on GitHub)\s*$/i;

export function whyNot(e: unknown): WhyNot {
  let said = String((e as { message?: unknown } | null)?.message ?? e ?? '').trim();
  let url: string | null = null;
  const at = URL_AT.exec(said);
  if (at) {
    url = at[0].replace(/[.,;:]+$/, '');
    const before = said.slice(0, at.index).replace(/[\s:]+$/, '').replace(LEAD_IN, '');
    const after = said.slice(at.index + at[0].length).trim();
    said = [before, after].filter(Boolean).join(' ');
  }
  // The commonest refusal, on every new project. (The core's own words name
  // the project by id, and say it twice.)
  if (/no GitHub connection/.test(said)) said = url ? NO_GITHUB : `${NO_GITHUB} ${CONNECT}`;
  // `r-4f2a… moved: …`: the row already names the task.
  said = said.replace(/^`dispatch\.call`:\s*/, '').replace(/^r-[0-9a-f]{6,} /, 'This run ');
  // The core's hint follows its words with no stop between them.
  said = said.replace(/([^.!?]) (?=(?:A run is ready to merge|Look at it again before) )/, '$1. ');
  said = said.replace(/\s+/g, ' ').trim() || 'The core gave no reason';
  said = said[0].toUpperCase() + said.slice(1);
  return { text: /[.!?]$/.test(said) || said.endsWith(CONNECT) ? said : `${said}.`, url };
}
