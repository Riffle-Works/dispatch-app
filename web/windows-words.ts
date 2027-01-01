// The window's words on Windows. The source says them for a Mac; a Windows
// build swaps the names of things and keys here, in one place.
import type { Plugin } from 'vite';

const WORDS: [RegExp, string][] = [
  [/\b([Tt]his|[Tt]he|[Yy]our) Mac\b/g, '$1 PC'],
  [/\?\? 'Mac'/g, "?? 'PC'"],
  [/Show in Finder/g, 'Show in File Explorer'],
  // `${SHELL:-…}` in a command the core's `sh` runs: Git's, which has no zsh.
  [/\/bin\/zsh/g, '/bin/sh'],
  [/>⌘</g, '>Ctrl<'],
  [/⌥⌘/g, 'Ctrl+Alt+'],
  [/⌘ ?⇧ ?/g, 'Ctrl+Shift+'],
  [/⌘ ?/g, 'Ctrl+'],
];

export const windowsWords = (code: string) => WORDS.reduce((s, [from, to]) => s.replace(from, to), code);

/** Applies them to the app's own source. Not to `keycaps.tsx`, whose ⌘ is a
 *  name it matches keys by. */
export const windowsWordsPlugin = (): Plugin => ({
  name: 'windows-words',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0].replaceAll('\\', '/');
    if (!/\/web\/src\/.*\.tsx?$/.test(file) || file.endsWith('/keycaps.tsx')) return null;
    const out = windowsWords(code);
    return out === code ? null : { code: out, map: null };
  },
});
