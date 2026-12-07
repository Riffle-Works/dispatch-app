// The terminal pane (defaults/mods/terminal): one terminal the core holds,
// attached and typed into. It shows the terminal it was opened with
// (`show('terminal', {terminal})`, which is how a session opens its own),
// else the newest live one. Tabs along the top switch between live ones.
import { lazy, Suspense, useMemo } from 'react';

import { Empty } from '@/components/Empty';
import { StateDot } from '@/components/session-state';
import { useCoreState, useList } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { Tabs, TabsList, TabsTrigger } from '@/ui/tabs';

import type { Session, Terminal } from '../sessions/model';

const XTerm = lazy(() => import('./XTerm'));

const title = (t: Terminal) => t.name || t.argv.join(' ') || t.id;

export default function TerminalPanel() {
  const frame = useFrame();
  const core = useCoreState();
  const all = useList<Terminal>('terminals');
  const sessions = useList<Session>('sessions');
  const args = usePanelArgs<{ terminal?: string }>('terminal');
  const live = useMemo(() => all.filter((t) => t.state === 'live'), [all]);
  const shown = all.find((t) => t.id === args.terminal || t.name === args.terminal) ?? live.at(-1) ?? null;
  // An ended terminal opened by name keeps its tab while it is shown.
  const tabs = shown && !live.includes(shown) ? [...live, shown] : live;
  const stateOf = useMemo(() => {
    const by = new Map(sessions.filter((s) => s.terminal).map((s) => [s.terminal!, s.state]));
    return (t: Terminal) => (t.state === 'ended' ? 'ended' : (by.get(t.id) ?? t.status?.state ?? null));
  }, [sessions]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={tabs.length === 0 ? 'Terminal' : undefined}>
        {tabs.length > 0 && (
          <Tabs
            value={shown?.id ?? null}
            onValueChange={(id) => show('terminal', { terminal: id })}
            className="min-w-0"
          >
            <TabsList className="max-w-full overflow-x-auto [scrollbar-width:none]">
              {tabs.map((t) => {
                const st = stateOf(t);
                return (
                  <TabsTrigger key={t.id} value={t.id} data-terminal-tab={t.id} className="max-w-56">
                    <StateDot state={st} className="size-1.5" />
                    <span className="truncate">{title(t)}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
      </PanelHeader>
      {core.state !== 'connected' ? (
        <Empty className="m-auto">Terminals appear once a core is connected.</Empty>
      ) : !shown ? (
        <Empty className="m-auto">
          No terminal is running. Open one from a session, or start one with terminal.run.
        </Empty>
      ) : (
        <>
          <div className="text-muted-foreground font-book shadow-hairline-bottom flex h-7 shrink-0 items-center gap-3 px-3 text-[11px]">
            <span className="text-foreground shrink-0 font-mono">{title(shown)}</span>
            <span className="min-w-0 truncate font-mono">{shown.cwd}</span>
            <span className="flex-1" />
            <span className="shrink-0 tabular-nums">
              {shown.state === 'live'
                ? 'Shift-Page Up or the wheel scrolls back'
                : `Ended${shown.exitCode != null ? `, exit ${shown.exitCode}` : ''}`}
            </span>
          </div>
          <div className="min-h-0 flex-1 px-2 pt-1 pb-1">
            <Suspense fallback={null}>
              <XTerm key={shown.id} terminal={shown.id} live={shown.state === 'live'} />
            </Suspense>
          </div>
        </>
      )}
    </div>
  );
}
