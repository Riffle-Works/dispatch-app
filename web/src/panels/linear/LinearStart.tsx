// One button that brings Linear in: Sign in to Linear, then Import from
// Linear. Importing needs a project connected to a Linear team; when that is
// already so, the button starts at once. When it is not, and there is only
// one project and one team, it connects them itself. Only when there is a
// real choice does it ask, with two pickers and Import.
import { useState } from 'react';

import { call, type Project, useProjects } from '@/core/store';
import { LinearWaiting } from '@/panels/settings/LinearWaiting';
import { why } from '@/panels/settings/parts';
import { addProject } from '@/shell/add-project';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { connect, connectedProjects, projectName, type Team, useLinearAccount } from './account';
import { type Import, startImport } from './importer';

type Pick = { projects: Project[]; teams: Team[]; project: string; team: string };

export function LinearStart({ from, size = 'default' }: { from: Import['from']; size?: 'default' | 'sm' }) {
  const projects = useProjects();
  const { live, who, link, error, setError, signIn } = useLinearAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);

  const run = async (words: string, step: () => Promise<void>) => {
    setBusy(words);
    setError(null);
    try {
      await step();
    } catch (e) {
      setError(`${why(e)}. Try again, or connect in Settings › Linear.`);
    }
    setBusy(null);
  };

  const go = (p: Project, team: Team | null) =>
    run('Starting…', async () => {
      if (team) await connect(p, team);
      setPick(null);
      void startImport([{ id: p.id, name: projectName(p) }], from);
    });

  const importFromLinear = () =>
    run('Asking Linear…', async () => {
      const linked = await connectedProjects(projects);
      if (linked.length) {
        void startImport(linked.map((p) => ({ id: p.id, name: projectName(p) })), from);
        return;
      }
      const { teams } = await call('linear.teams', {});
      if (!teams.length) {
        setError('Your Linear workspace has no teams. Make one in Linear, then import.');
        return;
      }
      let list = projects;
      if (!list.length) {
        const made = await addProject();
        if (!made) return;
        list = [made];
      }
      if (list.length === 1 && teams.length === 1) {
        setBusy(null);
        await go(list[0], teams[0]);
        return;
      }
      setPick({ projects: list, teams, project: list[0].id, team: teams[0].id });
    });

  if (pick) {
    const p = pick.projects.find((x) => x.id === pick.project)!;
    const team = pick.teams.find((t) => t.id === pick.team)!;
    return (
      <div className="flex flex-col items-center gap-3">
        <p className="text-[13px]">Which Linear team, into which project?</p>
        <div className="flex items-center gap-2">
          <Select value={pick.team} onValueChange={(v) => v && setPick({ ...pick, team: v })}>
            <SelectTrigger size="sm" aria-label="Linear team" className="max-w-48">
              <SelectValue>{team.name}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {pick.teams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-[12px]">into</span>
          <Select value={pick.project} onValueChange={(v) => v && setPick({ ...pick, project: v })}>
            <SelectTrigger size="sm" aria-label="Project" className="max-w-48">
              <SelectValue>{projectName(p)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {pick.projects.map((x) => (
                <SelectItem key={x.id} value={x.id}>
                  {projectName(x)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2">
          <Button size="sm" disabled={!!busy} onClick={() => void go(p, team)}>
            {busy ?? 'Import'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPick(null)}>
            Back
          </Button>
        </div>
        {error && <p role="alert" className="text-red max-w-80 text-center text-[12px]">{error}</p>}
      </div>
    );
  }

  let button;
  if (who?.waiting)
    return (
      <div className="flex flex-col items-center gap-2">
        <p className="text-[13px]">
          {link.opened ? 'Approve Dispatch in your browser.' : 'Your browser didn’t open. Open the link to approve Dispatch.'}
        </p>
        <div className="flex gap-2">
          <LinearWaiting url={who.authorizeUrl ?? link.url} restart={() => void signIn()} size="sm" />
        </div>
      </div>
    );
  else if (who?.signedIn)
    button = (
      <Button size={size} disabled={!live || !!busy} onClick={() => void importFromLinear()}>
        {busy ?? 'Import from Linear'}
      </Button>
    );
  else
    button = (
      <Button size={size} variant="outline" disabled={!live || !!busy || !who} onClick={() => void run('Opening Linear…', signIn)}>
        {busy ?? 'Sign in to Linear'}
      </Button>
    );

  return (
    <>
      {button}
      {(error || who?.failure) && (
        <p role="alert" className="text-red basis-full text-center text-[12px]">
          {error ?? `The last sign-in didn’t finish: ${who?.failure}. Sign in again.`}
        </p>
      )}
    </>
  );
}
