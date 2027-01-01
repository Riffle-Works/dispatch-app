// Panels kept as files: `<app folder>/panels/<name>/panel.tsx`, a React
// component the person's agent edits. A file named like a shipped panel
// replaces it; any other name adds a panel. The Rust side lists the folder,
// serves the source and says when a file changes; here each is compiled with
// sucrase (TypeScript + JSX, a few ms; loaded only when a file panel exists),
// turned into an ES module through a blob URL (no eval: the CSP allows `blob:`
// scripts only), and mounted. An edit re-mounts it; a file that does not
// compile keeps the last good panel and says why above it.
//
// What a panel file may import is the table below: React, `dispatch` (the
// core's data and calls, and `show` to open a panel) and `@dispatch/ui` (the
// kit). Nothing else resolves. A panel from the Hub is one of these files too.
import { invoke } from '@tauri-apps/api/core';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { Component, type ComponentType, type ReactNode, useEffect, useState } from 'react';

import * as store from '@/core/store';
import { showPage } from '@/panels/terminal/open';
import * as kit from '@/shell/panel-kit';

const MODULES: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': jsxRuntime,
  dispatch: {
    call: store.call,
    useCore: store.useCore,
    useList: store.useList,
    useTasks: store.useTasks,
    useRuns: store.useRuns,
    useProjects: store.useProjects,
    useOverseer: store.useOverseer,
    useCoreState: store.useCoreState,
    useCoreEvent: store.useCoreEvent,
    show: showPage,
  },
  '@dispatch/ui': kit,
};
(window as unknown as { __dispatchModules: unknown }).__dispatchModules = (name: string) => {
  if (name in MODULES) return MODULES[name];
  throw new Error(`a panel cannot import "${name}": only react, dispatch and @dispatch/ui`);
};

import type { PanelFile } from '@/shell/panel-files';

/** Compiles a panel file's source into its default export. */
export async function compile(source: string): Promise<ComponentType> {
  const { transform } = await import('sucrase');
  const { code } = transform(source, {
    transforms: ['typescript', 'jsx', 'imports'],
    jsxRuntime: 'automatic',
    production: true,
  });
  const wrapped =
    'const require = window.__dispatchModules; const module = { exports: {} }; const exports = module.exports;\n' +
    code +
    '\nexport default (module.exports.default ?? module.exports);';
  const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript' }));
  try {
    const mod = (await import(/* @vite-ignore */ url)) as { default: unknown };
    if (typeof mod.default !== 'function') throw new Error('the file has no default export component');
    return mod.default as ComponentType;
  } finally {
    URL.revokeObjectURL(url);
  }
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

/** Mounts one panel file, and re-mounts it when the file changes. */
export default function FilePanel({ file }: { file: PanelFile }) {
  const [panel, setPanel] = useState<{ C: ComponentType; v: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    invoke<string>('panel_source', { name: file.name })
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
  }, [file.name, file.stamp]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error !== null && (
        <div className="bg-state-failed-surface text-state-failed shrink-0 px-3 py-1.5 font-mono text-[11px] whitespace-pre-wrap">
          {file.name}: {error}
          {panel !== null && (
            <span className="text-muted-foreground"> · showing the last version that worked</span>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {panel !== null && (
          <Boundary key={panel.v} onError={(e) => setError(e.message)}>
            <panel.C />
          </Boundary>
        )}
      </div>
    </div>
  );
}
