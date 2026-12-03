// Web mods: a panel is `<app folder>/web-mods/<name>/panel.tsx`, a React
// component its agent edits. The Rust side lists them, serves their source and
// says when a file changes; here each is compiled with sucrase (TypeScript +
// JSX, in the webview, ~2 ms for a panel), turned into an ES module through a
// blob URL (no eval: the CSP allows `blob:` scripts only), and mounted. An
// edit re-mounts it; a file that does not compile keeps the last good panel
// and says why above it, as the GPUI mods do.
//
// What a mod may import is the table below: React, `dispatch` (the core's
// data and calls) and `@dispatch/ui` (the shadcn kit). Nothing else resolves.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { Component, type ComponentType, type ReactNode, useEffect, useState } from 'react';
import { transform } from 'sucrase';

import { Markdown } from '@/components/Markdown';
import { PriorityGlyph, StatusGlyph, statusLabel } from '@/components/task-glyphs';
import * as store from '@/core/store';
import { inTauri } from '@/core/store';
import { cn } from '@/lib/utils';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { LabelPill, Pill, PillButton } from '@/ui/ai/pill';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/chrome/empty-state';
import { ScrollArea } from '@/ui/scroll-area';

const MODULES: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': jsxRuntime,
  dispatch: {
    call: store.call,
    useCore: store.useCore,
    useTasks: store.useTasks,
    useProjects: store.useProjects,
    useOverseer: store.useOverseer,
    useCoreState: store.useCoreState,
  },
  '@dispatch/ui': {
    Badge,
    Button,
    cn,
    EmptyState,
    GroupHeader,
    LabelPill,
    ListRow,
    Markdown,
    Pill,
    PillButton,
    PriorityGlyph,
    ScrollArea,
    StatusGlyph,
    statusLabel,
  },
};
(window as unknown as { __dispatchMods: unknown }).__dispatchMods = (name: string) => {
  if (name in MODULES) return MODULES[name];
  throw new Error(`a mod cannot import "${name}": only react, dispatch and @dispatch/ui`);
};

export type ModInfo = { name: string; stamp: string; path: string | null };

/** Compiles a panel's source into its default export. */
export async function compile(source: string): Promise<ComponentType> {
  const started = performance.now();
  const { code } = transform(source, {
    transforms: ['typescript', 'jsx', 'imports'],
    jsxRuntime: 'automatic',
    production: true,
  });
  const wrapped =
    'const require = window.__dispatchMods; const module = { exports: {} }; const exports = module.exports;\n' +
    code +
    '\nexport default (module.exports.default ?? module.exports);';
  const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript' }));
  try {
    const mod = (await import(/* @vite-ignore */ url)) as { default: unknown };
    if (typeof mod.default !== 'function') throw new Error('the panel has no default export component');
    console.debug(`mod compiled in ${(performance.now() - started).toFixed(1)} ms`);
    return mod.default as ComponentType;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The web mods in the app folder, kept current as files appear and change. */
export function useModList() {
  const [mods, setMods] = useState<ModInfo[]>([]);
  useEffect(() => {
    if (!inTauri) return;
    const read = () => invoke<ModInfo[]>('mods_list').then(setMods);
    void read();
    const off = listen('mods://changed', () => void read());
    return () => void off.then((f) => f());
  }, []);
  return mods;
}

class Boundary extends Component<{ children: ReactNode; onError: (e: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    this.props.onError(e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mounts one web mod and re-mounts it when its file changes. */
export function ModPanel({ mod }: { mod: ModInfo }) {
  const [Panel, setPanel] = useState<{ C: ComponentType; v: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    invoke<string>('mod_source', { name: mod.name })
      .then(compile)
      .then((C) => {
        if (!live) return;
        setPanel((p) => ({ C, v: (p?.v ?? 0) + 1 }));
        setError(null);
      })
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [mod.name, mod.stamp]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error !== null && (
        <div className="bg-state-failed-surface text-state-failed font-book shrink-0 px-4 py-2 font-mono text-[12px] whitespace-pre-wrap">
          {mod.name}: {error}
          {Panel !== null && <span className="text-muted-foreground"> — showing the last panel that worked.</span>}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {Panel !== null && (
          <Boundary key={Panel.v} onError={(e) => setError(`${e.message}`)}>
            <Panel.C />
          </Boundary>
        )}
      </div>
    </div>
  );
}
