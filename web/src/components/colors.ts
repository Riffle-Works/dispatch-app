// A label's (or a project's) colour: common names get their usual hue, any
// other name always gets the same token hue.
const KNOWN: Record<string, string> = {
  bug: 'var(--red)',
  design: 'var(--accent)',
  infra: 'var(--blue)',
  perf: 'var(--green)',
  docs: 'var(--teal)',
};
const HUES = [
  'var(--red)',
  'var(--blue)',
  'var(--green)',
  'var(--teal)',
  'var(--status-progress)',
  'var(--accent)',
];

export function labelColor(name: string) {
  if (KNOWN[name]) return KNOWN[name];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}
