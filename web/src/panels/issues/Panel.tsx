// Tasks: the list and board of app lane U1 (`src/views/issues/`), as a panel,
// with your open follow-ups above them when there are any.
// `show('issues', {project, display})` opens it on a project, with a display.
import { memo, useCallback, useMemo, useState } from 'react';

import { type Followup, FollowupRow, openSource, useFollowups } from '@/components/followups';
import { VirtualList } from '@/components/VirtualList';
import { useList } from '@/core/store';
import type { Session } from '@/panels/sessions/model';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { usePanelArgs } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { GroupHeader } from '@/ui/ai/group-header';
import { IssuesView } from '@/views/issues/IssuesView';

import { ImportLine, Start } from './Start';

type Args = { project?: string; display?: unknown };

/** Folded by the viewer, kept across launches. */
function useSavedFold(key: string) {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    setFolded((f) => {
      try {
        localStorage.setItem(key, f ? '0' : '1');
      } catch {}
      return !f;
    });
  }, [key]);
  return [folded, toggle] as const;
}

/** Where a follow-up opens: its task in the modal, else where it came from. */
function opener(f: Followup, terminalOf: (session: string) => string | null | undefined) {
  const { project, task } = f;
  if (project && task) return () => openTaskModal(project, task);
  return openSource(f, terminalOf);
}

/** A follow-up's height, px (`FollowupRow`'s `h-8`). */
const ROW = 32;

/** Your open follow-ups, as the Follow-ups page lists them; nothing when there are none.
 * Memoised, its openers too: the tasks below redraw on every run update, and these need not. */
const Followups = memo(function Followups() {
  const items = useFollowups();
  const sessions = useList<Session>('sessions');
  const [folded, toggle] = useSavedFold('tasks.followups.folded');
  const terminalOf = useMemo(() => {
    const by = new Map(sessions.map((s) => [s.id, s.terminal]));
    return (id: string) => by.get(id);
  }, [sessions]);
  const opens = useMemo(() => new Map(items.map((f) => [f.id, opener(f, terminalOf)])), [items, terminalOf]);
  if (items.length === 0) return null;
  return (
    <section aria-label="Follow-ups" className="shrink-0 px-1.5 pt-1">
      <GroupHeader name="Follow-ups" count={items.length} collapsed={folded} onToggle={toggle} />
      {!folded && (
        <div className="flex max-h-48" style={{ height: items.length * ROW }}>
          <VirtualList
            tabStops
            items={items}
            size={() => ROW}
            itemKey={(f) => f.id}
            render={(f, i) => <FollowupRow f={f} open={opens.get(f.id)} at={i + 1} of={items.length} />}
          />
        </div>
      )}
    </section>
  );
});

export default function Issues() {
  const frame = useFrame();
  const args = usePanelArgs<Args>('issues');
  return (
    <div className="flex h-full min-h-0 flex-col">
      <IssuesView
        key={`${args.project ?? ''}:${args._seq ?? 0}`}
        project={args.project}
        display={args.display}
        empty={<Start />}
        header={(controls, total) => (
          <>
            <PanelHeader
              inset={frame.sidebarHidden}
              title={
                <span className="flex items-baseline gap-1.5">
                  Tasks
                  {total !== null && <span className="text-muted-foreground font-book text-[12px] tabular-nums">{total}</span>}
                </span>
              }
            >
              {controls}
            </PanelHeader>
            <ImportLine />
            <Followups />
          </>
        )}
      />
    </div>
  );
}
