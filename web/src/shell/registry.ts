// The panels: every folder in `src/panels/` with a `meta.ts` is one. Metas
// load at start (they are tiny); each `Panel.tsx` is its own chunk, loaded the
// first time it is shown. Adding a panel is adding a folder: nothing in the
// shell names a panel.
import type { LucideIcon } from 'lucide-react';

import type { Snapshot } from '@/core/store';
import { type ComponentType, lazy, type LazyExoticComponent } from 'react';

export type PanelMeta = {
  /** The folder's name; also what `DISPATCH_VIEW` and an app-folder file use. */
  name: string;
  title: string;
  icon: LucideIcon;
  /**
   * Where it shows. `main` panels are views picked in the sidebar; `right` is
   * the column beside a view that asks for it (`sides`).
   */
  place: 'main' | 'right';
  /**
   * Where it sits in the sidebar: a section (`main` is the unlabeled top
   * group; any other name makes or joins a labeled section, ordered by
   * `SECTIONS`) and its order in it (lower first). Leave out to keep it off
   * the sidebar; it still opens with `show(name)` and from ⌘K.
   */
  nav?: { section: string; order: number };
  /**
   * A count beside it in the sidebar, read from the core's state (a pure
   * selector, run on every change: keep it cheap). `attention` adds the dot
   * that means it waits on the person. The `right` panel's opens its column by
   * itself, until the person hides it.
   */
  count?: (s: Snapshot) => number | undefined;
  attention?: boolean;
  /** For a main panel: show the `right` column beside it. */
  sides?: boolean;
  /** A detail page, opened with arguments (`show('task', { project, id })`):
   *  never offered as a pin. */
  detail?: boolean;
  /** Keyboard shortcut to open it, e.g. `mod+1`. */
  key?: string;
};

/** What a panel's `Slot.tsx` gets: whether its page is the one shown. */
export type SlotProps = { active: boolean };

export type PanelEntry = PanelMeta & {
  Component: LazyExoticComponent<ComponentType>;
  /**
   * From the folder's `Slot.tsx`, if it has one: drawn at the sidebar's top,
   * above the pins, in place of a row (Coming in and what waits under it).
   * Such a panel is never a pin and never in More.
   */
  Slot?: ComponentType<SlotProps>;
  /** Starts loading the chunk (on hover, or before it is needed). */
  preload: () => Promise<unknown>;
};

const metas = import.meta.glob<PanelMeta>('../panels/*/meta.ts', { eager: true, import: 'meta' });
const loaders = import.meta.glob<{ default: ComponentType }>('../panels/*/Panel.tsx');
// Slots show at launch, so they load with the shell.
const slots = import.meta.glob<ComponentType<SlotProps>>('../panels/*/Slot.tsx', {
  eager: true,
  import: 'default',
});

function folder(path: string) {
  return path.split('/').at(-2) ?? path;
}

export const panels: PanelEntry[] = Object.entries(metas)
  .map(([path, meta]) => {
    const load = loaders[path.replace('meta.ts', 'Panel.tsx')];
    if (!load) throw new Error(`${folder(path)}: meta.ts without Panel.tsx`);
    if (meta.name !== folder(path)) throw new Error(`${folder(path)}: meta.name must be the folder's name`);
    const Slot = slots[path.replace('meta.ts', 'Slot.tsx')];
    return { ...meta, Component: lazy(load), preload: load, Slot };
  })
  .sort((a, b) => (a.nav?.order ?? 999) - (b.nav?.order ?? 999));

/** Sidebar sections after `main`, in this order; unknown ones follow, by name.
 *  `more` is collapsed until opened: the daily views stay alone at the top. */
export const SECTIONS: Record<string, { label: string; order: number }> = {
  more: { label: 'More', order: 90 },
};

export const panel = (name: string) => panels.find((p) => p.name === name);
export const mainPanels = panels.filter((p) => p.place === 'main');
/** What may be pinned to the sidebar: every main panel but the detail pages and slotted ones. */
export const pinnable = mainPanels.filter((p) => !p.detail && !p.Slot);
/** The panels drawn at the sidebar's top by their `Slot`. */
export const slotted = mainPanels.filter((p) => p.Slot);
export const sidePanel = (place: 'right') => panels.find((p) => p.place === place);
