// Whether the import dialog (`ImportChats.tsx`) is open. Sessions and ⌘K open it.
import { useSyncExternalStore } from 'react';

let open = false;
const subs = new Set<() => void>();
const set = (next: boolean) => {
  open = next;
  subs.forEach((f) => f());
};

export const openImport = () => set(true);
export const closeImport = () => set(false);
export const useImportOpen = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => open
  );
