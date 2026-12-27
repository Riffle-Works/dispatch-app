// Tasks with no issues at all: two buttons, Create issue and Sign in to
// Linear (Import from Linear once signed in). While an import runs, its
// progress takes their place.
import { useCore } from '@/core/store';
import { ImportProgress } from '@/panels/linear/ImportProgress';
import { useImport } from '@/panels/linear/importer';
import { LinearStart } from '@/panels/linear/LinearStart';
import { NewTaskButton } from '@/shell/NewTaskButton';

export function Start() {
  const imp = useImport();
  if (imp) return <ImportProgress imp={imp} full />;
  return (
    <div className="flex flex-1 flex-wrap content-center items-center justify-center gap-2 p-6">
      <NewTaskButton />
      <LinearStart from="tasks" />
    </div>
  );
}

/** The import's one line above a list that already has issues. */
export function ImportLine() {
  const imp = useImport();
  const none = useCore((s) => s.lists.tasks?.length === 0);
  return imp && !none ? <ImportProgress imp={imp} /> : null;
}
