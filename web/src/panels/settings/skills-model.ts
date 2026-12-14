// What Settings › Skills shows of `skill.list`: the skills in groups by where
// they come from, each with one line about it. Pure, so node tests it.
import type { CoreMethods } from '@/core/methods.gen';

export type Skill = CoreMethods['skill.list']['result']['skills'][number];
export type Group = { source: Skill['source']; title: string; skills: Skill[] };

const TITLES: [Skill['source'], string][] = [
  ['user', 'Yours'],
  ['project', 'This project'],
  ['plugin', 'Plugins'],
];

/** Yours, This project, Plugins, in that order; a group with none is left out.
 *  Within a group, the core's order (by name). */
export function groupSkills(skills: Skill[]): Group[] {
  return TITLES.map(([source, title]) => ({ source, title, skills: skills.filter((s) => s.source === source) })).filter(
    (g) => g.skills.length > 0
  );
}

/** A description's first line, its spaces collapsed; none when it is blank. */
export function oneLine(description: string | null | undefined): string | undefined {
  const line = (description ?? '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  return line ? line.replace(/\s+/g, ' ') : undefined;
}
