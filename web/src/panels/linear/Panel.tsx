// Linear import: the import running now (or last finished) in full, each
// Linear project's count, Cancel, and what came in. With none, the one
// button that starts one. The import itself lives in `importer.ts`, so
// leaving this page leaves it running.
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';

import { ImportProgress } from './ImportProgress';
import { useImport } from './importer';
import { LinearStart } from './LinearStart';

export default function LinearImport() {
  const frame = useFrame();
  const imp = useImport();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Linear import" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {imp ? (
          <ImportProgress imp={imp} full />
        ) : (
          <div className="flex h-full flex-wrap content-center items-center justify-center gap-2 p-6">
            <LinearStart from="panel" />
          </div>
        )}
      </div>
    </div>
  );
}
