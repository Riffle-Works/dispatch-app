// The side chat's small rules. Pure, so `sidechat.test.mjs` runs on Node.

/** The Claude Code session id a transcript is named for, or null. */
export function claudeId(transcript: string | null | undefined): string | null {
  const m = /\/([A-Za-z0-9][A-Za-z0-9-]*)\.jsonl$/.exec(transcript ?? '');
  return m ? m[1] : null;
}

/** The side chat's terminal name for a session. */
export const sideName = (session: string) => `${session}.side`;

/** Continues a past chat, in a login shell so `claude` is on PATH. */
export function resumeCommand(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) throw new Error('bad session id');
  return `exec "\${SHELL:-/bin/zsh}" -lc 'exec claude --resume ${id}'`;
}

/** The terminal's name for a past chat: its title, in the letters, digits, `-`,
 *  `_` and `.` the core takes (`check_name`). */
export function resumeName(title: string): string {
  const name = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_.]+/g, '-')
    .slice(0, 40)
    .replace(/^[-.]+|[-.]+$/g, '');
  return name || 'past-chat';
}

/** A fork of the session's conversation, read-only (plan mode), in a login
 *  shell so `claude` is on PATH. `id` is checked to be letters, digits, `-`. */
export function sideCommand(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) throw new Error('bad session id');
  return `exec "\${SHELL:-/bin/zsh}" -lc 'exec claude --resume ${id} --fork-session --permission-mode plan'`;
}
