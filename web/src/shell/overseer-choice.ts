// Which agent the Overseer runs on, and which model: Claude Code or Codex,
// each on a named model or on its own default (whatever the person's
// ~/.claude/settings.json or ~/.codex/config.toml says). Setup asks once;
// the Overseer's model menu changes it. Kept per viewer in localStorage.

export type OverseerChoice = { id: string; label: string; agent: 'claude' | 'codex'; model: string | null };

export const CHOICES: OverseerChoice[] = [
  { id: 'claude:default', label: 'Claude Code · your default', agent: 'claude', model: null },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', agent: 'claude', model: 'claude-opus-5-5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', agent: 'claude', model: 'claude-sonnet-5-5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', agent: 'claude', model: 'claude-haiku-5-5' },
  { id: 'codex:default', label: 'Codex · your default', agent: 'codex', model: null },
];

const KEY = 'overseer.modelId';

/** A stored id as a choice. `default` (from before Codex) is Claude's default;
 *  an id not listed is a Claude model by that name. */
export function choiceOf(id: string | null | undefined): OverseerChoice {
  if (!id || id === 'default') return CHOICES[0];
  return CHOICES.find((c) => c.id === id) ?? { id, label: id, agent: 'claude', model: id };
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
