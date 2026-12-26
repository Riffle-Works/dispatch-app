import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import { type Disk, Store } from './store';

// The app's one Store, kept in the caches folder: iOS may clear it when
// space runs low, which costs one cold start with spinners and nothing else.
// Only lists worth drawing at launch are written; a run's diff and log are
// read fresh each time.

const PERSISTED = /\/(runs|titles|projects|ready|attention)$/;

function fileDisk(): Disk | null {
  try {
    const dir = new Directory(Paths.cache, 'dispatch-store-v1');
    if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
    const file = (key: string) =>
      new File(dir, `${key.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
    return {
      read(key) {
        if (!PERSISTED.test(key)) return null;
        const f = file(key);
        return f.exists ? f.textSync() : null;
      },
      write(key, text) {
        if (!PERSISTED.test(key)) return;
        // Off the JS thread: the next read is a launch away.
        void file(key)
          .write(text)
          .catch(() => {});
      },
    };
  } catch {
    return null;
  }
}

export const store = new Store(fileDisk());

// iOS may end the app any time after it leaves the screen, without a word.
AppState.addEventListener('change', (state) => {
  if (state !== 'active') store.flush();
});
