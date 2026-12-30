// Which agent the Overseer runs on, and which model: Claude Code or Codex,
// each on its own default (whatever the person's ~/.claude/settings.json or
// ~/.codex/config.toml says), or Claude Code on a model picked here. Setup
// asks once; the Overseer's model menu changes it. Kept per viewer in
// localStorage.

export type OverseerChoice = { id: string; label: string; agent: 'claude' | 'codex'; model: string | null };

// Claude Code's own aliases, not dated ids: it keeps each on the newest model
// the person's plan or provider offers, so this list never names an old one.
export const CHOICES: OverseerChoice[] = [
  { id: 'claude:default', label: 'Claude', agent: 'claude', model: null },
  { id: 'fable', label: 'Fable', agent: 'claude', model: 'fable' },
  { id: 'opus', label: 'Opus', agent: 'claude', model: 'opus' },
  { id: 'sonnet', label: 'Sonnet', agent: 'claude', model: 'sonnet' },
  { id: 'haiku', label: 'Haiku', agent: 'claude', model: 'haiku' },
  { id: 'codex:default', label: 'Codex', agent: 'codex', model: null },
];

const KEY = 'overseer.modelId';

/** `claude-opus-5-5` as `Opus 5.5`; a name it cannot read stays as it is. */
export function modelName(model: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(model);
  if (!m) return model;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[3] ? `${m[2]}.${m[3]}` : m[2]}`;
}

/** A stored id as a choice. `default` (from before Codex) is Claude's default;
 *  an id not listed is a Claude model by that name, kept as picked. */
export function choiceOf(id: string | null | undefined): OverseerChoice {
  if (!id || id === 'default') return CHOICES[0];
  return CHOICES.find((c) => c.id === id) ?? { id, label: modelName(id), agent: 'claude', model: id };
}

/** What the menu offers: the list, and the picked model when it is not on it
 *  (one picked when the menu named versions). */
export function offeredWith(id: string): OverseerChoice[] {
  const picked = choiceOf(id);
  return CHOICES.some((c) => c.id === picked.id) ? CHOICES : [...CHOICES, picked];
}

/** The choice for a conversation the core reports (its agent and model). */
export function choiceForConversation(agent: string, model: string | null | undefined): OverseerChoice {
  const a = agent === 'codex' ? 'codex' : 'claude';
  return (
    CHOICES.find((c) => c.agent === a && c.model === (model ?? null)) ??
    choiceOf(a === 'codex' ? 'codex:default' : model)
  );
}

export function storedChoice(): OverseerChoice {
  try {
    return choiceOf(localStorage.getItem(KEY));
  } catch {
    return CHOICES[0];
  }
}

export function storeChoice(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {}
}

/** `overseer.open`'s params for a choice. */
export function openParams(c: OverseerChoice): { agent: string; model?: string } {
  return c.model ? { agent: c.agent, model: c.model } : { agent: c.agent };
}
