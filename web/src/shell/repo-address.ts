// The one dialog that asks for a repository's git address (`RepoAddress.tsx`),
// for when Dispatch runs on a server: its folders are not on this Mac, so the
// system's folder panel cannot pick one. Asking gives a promise of the folder
// the repository was cloned into there, or null when it was closed.
import { useSyncExternalStore } from 'react';

type Asked = { on: string; done: (path: string | null) => void };

let asked: Asked | null = null;
const subs = new Set<() => void>();
const set = (next: Asked | null) => {
  asked = next;
  subs.forEach((f) => f());
};

/** Asks for a repository to clone on `on`, the server Dispatch runs on. */
export function askRepo(on: string): Promise<string | null> {
  asked?.done(null);
  return new Promise((done) => set({ on, done }));
}

export function answerRepo(path: string | null) {
  const was = asked;
  set(null);
  was?.done(path);
}

export const useAskedRepo = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => asked
  );
