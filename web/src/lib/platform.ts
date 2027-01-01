// Which system the window runs on, and what differs for the page there.

/** Windows: Ctrl is the command key, and the system draws the title bar. */
export const onWindows = typeof navigator !== 'undefined' && /Win/.test(navigator.platform);

type Mods = Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>;

/** Whether the command key alone is down: ⌘ on a Mac, Ctrl on Windows. */
export const commandKey = (e: Mods, windows = onWindows) =>
  windows ? e.ctrlKey && !e.metaKey : e.metaKey && !e.ctrlKey;
