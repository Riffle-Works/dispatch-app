// New task: a title and, with more than one project, which one; then the new
// task opens. With no project yet, the first step adds a folder as one. The
// Shell keeps one; `openNewTask` (`new-task.ts`) opens it.
import { useEffect, useState } from 'react';

import { call, type Project, useCore, useProjects } from '@/core/store';
import { machineOf } from '@/lib/place';
import { projectName } from '@/panels/linear/account';
import { addProject } from '@/shell/add-project';
import { why } from '@/panels/settings/parts';
import { defaultProject } from '@/panels/terminal/model';
import { projectInView } from '@/shell/nav';
import { closeNewTask, useNewTask } from '@/shell/new-task';
import { openTaskModal } from '@/shell/task-modal';
import { Button } from '@/ui/button';
import { Dialog, DialogBody, DialogChrome, DialogContent, DialogFooter, DialogTitle } from '@/ui/dialog';
import { Input } from '@/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

export default function NewTask() {
  const projects = useProjects();
  const { open, project: asked } = useNewTask();
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [added, setAdded] = useState<Project | null>(null);
  const on = useCore((s) => machineOf(s.core));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = added && !projects.some((p) => p.id === added.id) ? [...projects, added] : projects;
  const project = defaultProject(list, [picked, asked, projectInView()]) ?? list[0] ?? null;
  // Each opening starts in the project it was opened for; a title left
  // unsent (Esc by mistake) is still there.
  useEffect(() => {
    if (!open) return;
    setPicked(null);
    setError(null);
  }, [open, asked]);

  const add = async () => {
    setError(null);
    try {
      const p = await addProject();
      if (p) {
        setAdded(p);
        setPicked(p.id);
      }
    } catch (e) {
      setError(`That folder didn’t become a project: ${why(e)}.`);
    }
  };

  const create = async () => {
    if (!project || !title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call('task.create', { project: project.id, title: title.trim() });
      closeNewTask();
      setTitle('');
      openTaskModal(r.task.project, r.task.id);
    } catch (e) {
      setError(`The task wasn’t created: ${why(e)}. Try again.`);
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeNewTask()}>
      <DialogContent>
        <DialogChrome>
          <DialogTitle className="text-[12px] font-medium">
            {project ? `${projectName(project)} › New task` : 'New task'}
          </DialogTitle>
        </DialogChrome>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <DialogBody>
            {project ? (
              <Input
                autoFocus
                aria-label="Title"
                placeholder="Task title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            ) : (
              <div className="flex flex-col items-start gap-2">
                <p className="text-[13px]">A task lives in a project. {on ? 'Add a repository.' : 'Pick the folder you work in.'}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void add()}>
                  {on ? 'Add a project…' : 'Choose a folder…'}
                </Button>
              </div>
            )}
            {error && (
              <p role="alert" className="text-red text-[12px]">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter
            leading={
              list.length > 1 &&
              project && (
                <Select value={project.id} onValueChange={(v) => v && setPicked(v)}>
                  <SelectTrigger size="sm" aria-label="Project" className="max-w-48">
                    <SelectValue>{projectName(project)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {list.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {projectName(p)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )
            }
          >
            <Button type="submit" size="sm" disabled={!project || !title.trim() || busy}>
              {busy ? 'Creating…' : 'Create task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
