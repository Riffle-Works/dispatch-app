// The real panels, against the fixture (main.tsx installs the fake core
// before this loads): `?scene=overseer` (Coming in, the Overseer, Going out),
// `run`, `task` and `settings`.
import { createRoot } from 'react-dom/client';

import { connect } from '@/core/store';
import ComingIn from '@/panels/comingin/Panel';
import GoingOut from '@/panels/goingout/Panel';
import Overseer from '@/panels/overseer/Panel';
import RunPage from '@/panels/run/Panel';
import Settings from '@/panels/settings/Panel';
import TaskPage from '@/panels/task/Panel';
import { setPanelArgs } from '@/shell/nav';
import { TooltipProvider } from '@/ui/tooltip';

function Scene({ scene }: { scene: string }) {
  if (scene === 'run') return <RunPage />;
  if (scene === 'task') return <TaskPage />;
  if (scene === 'settings') return <Settings />;
  return (
    <div className="flex h-full">
      <div className="border-border-subtle w-[300px] shrink-0 border-r-[0.5px]">
        <ComingIn />
      </div>
      <div className="min-w-0 flex-1">
        <Overseer />
      </div>
      <div className="border-border-subtle w-[280px] shrink-0 border-l-[0.5px]">
        <GoingOut />
      </div>
    </div>
  );
}

export async function start() {
  const scene = new URLSearchParams(location.search).get('scene') ?? 'overseer';
  setPanelArgs('run', { run: 'r-1' });
  setPanelArgs('task', { project: 'p-app', id: 't-1' });
  setPanelArgs('settings', { section: 'overseer' });
  await connect();
  createRoot(document.getElementById('root')!).render(
    <TooltipProvider>
      <div className="bg-background text-foreground h-full">
        <Scene scene={scene} />
      </div>
    </TooltipProvider>
  );
}
