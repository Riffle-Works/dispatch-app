// Your Linear sign-in as the import needs it: whether you are signed in (asked
// on mount, and every WAITING ms while a browser sign-in waits), signing in,
// and which projects are connected to a team. Settings › Linear has the
// whole page; this is the part Tasks and the import panel use.
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, type Project, useCoreState } from '@/core/store';
import { signInWith } from '@/lib/outside';
import { why } from '@/panels/settings/parts';
import { openOutside } from '@/shell/outside';

export type Who = CoreMethods['linear.whoami']['result'];
export type Team = CoreMethods['linear.teams']['result']['teams'][number];

const WAITING = 1_500;
// Settings › Linear's pace: several projects on one team each poll it.
const INTERVAL_SEC = 120;

export const projectName = (p: Project) => p.name || 'Unnamed project';

export function useLinearAccount() {
  const live = useCoreState().state === 'connected';
  const [who, setWho] = useState<Who | null>(null);
  const [link, setLink] = useState<{ url: string | null; opened: boolean }>({ url: null, opened: true });
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setWho(await call('linear.whoami', {}));
    } catch (e) {
      setError(why(e));
    }
  }, []);

  useEffect(() => {
    if (live) void refresh();
  }, [live, refresh]);
  useEffect(() => {
    if (!who?.waiting) return;
    const t = setInterval(() => void refresh(), WAITING);
    return () => clearInterval(t);
  }, [who?.waiting, refresh]);

  const signIn = useCallback(async () => {
    setError(null);
    try {
      const r = await signInWith(() => call('linear.signIn', {}), openOutside);
      setWho(r.who);
      setLink({ url: r.who.authorizeUrl ?? null, opened: r.opened });
    } catch (e) {
      setError(`Linear didn’t open: ${why(e)}. Try again.`);
    }
  }, []);

  return { live, who, link, error, setError, signIn, refresh };
}

/** The projects connected to a Linear team. */
export async function connectedProjects(projects: Project[]): Promise<Project[]> {
  const out: Project[] = [];
  for (const p of projects) {
    const s = await call('integrate.status', { project: p.id });
    if (s.connections.some((c) => c.provider === 'linear')) out.push(p);
  }
  return out;
}

/** Connects a project to a team and takes its sync, as Settings does. */
export async function connect(p: Project, team: Team) {
  await call('integrate.connect', { project: p.id, provider: 'linear', team: team.key, intervalSec: INTERVAL_SEC });
  await call('sync.take', { project: p.id });
}

/** Asks for a folder and adds it as a project. Null when the person closed the picker. */
export async function addProject(): Promise<Project | null> {
  const folder = await invoke<string | null>('pick_folder');
  if (!folder) return null;
  const r = await call('project.add', { path: folder });
  return { id: r.id, name: r.name, path: r.path };
}
