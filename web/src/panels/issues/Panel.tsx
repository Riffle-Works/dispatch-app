// Tasks: the list and board of app lane U1 (`src/views/issues/`), as a panel.
// `show('issues', {project, display})` opens it on a project, with a display.
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { usePanelArgs } from '@/shell/nav';
import { IssuesView } from '@/views/issues/IssuesView';

import { ImportLine, Start } from './Start';

type Args = { project?: string; display?: unknown };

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
          </>
        )}
      />
    </div>
  );
}
