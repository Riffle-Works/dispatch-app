// Setup's last step, Bring your work: Dispatch reads what is already on this
// Mac (`setup_scan`, read-only) and lists the repositories it found, the
// likely ones ticked. Nothing is written until "Hand it to the Overseer"
// (`handOff`): it adds each ticked repository as a project, then asks the
// Overseer, in the person's own chat and on their chosen agent, to bring in
// their open work, proposing tasks before it makes any.
import { invoke } from '@tauri-apps/api/core';
import { FolderPlusIcon, ShieldIcon, WaypointsIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { call, useCoreState, useProjects } from '@/core/store';
import { Linear } from '@/panels/settings/Linear';
import { why } from '@/panels/settings/parts';
import { openParams, storedChoice } from '@/shell/overseer-choice';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import { ScrollArea } from '@/ui/scroll-area';

import { madeNow, setMade, useMade } from './made';
import { type AgentSetup, bringPrompt, diskProposal, type Pick, type Scan } from './model';
import { Card } from './steps';

/** Reads this Mac's setup once per run, and ticks what looks active. */
async function begin(added: string[]) {
  const m = madeNow();
  if (m.proposal) return;
  try {
    const scan = m.scan ?? (await invoke<Scan>('setup_scan'));
    setMade({ scan, proposal: diskProposal(scan, added) });
  } catch (e) {
    setMade({ scanNote: `Could not read this Mac’s setup: ${why(e)}` });
  }
}

/** Adds the ticked repositories (copying any Dispatch board in one), then
 *  hands the Overseer the rest in a new conversation. Returns what failed,
 *  if anything; the Overseer is asked about whatever was added. */
export async function handOff(): Promise<string | null> {
  const m = madeNow();
  const picks = m.proposal?.picks.filter((p) => p.checked) ?? [];
  const added: Pick[] = [];
  const failed: string[] = [];
  for (const p of picks) {
    try {
      const r = await call('project.add', { path: p.path });
      if (p.board) await call('project.import', { project: r.id }).catch(() => null);
      added.push(p);
    } catch (e) {
      failed.push(`${p.name}: ${why(e)}`);
    }
  }
  setMade({ added: added.map((p) => p.path) });
  if (!m.scan || !added.length) return failed.length ? failed.join('; ') : null;
  try {
    const conv = await call('overseer.open', openParams(storedChoice()));
    await call('overseer.say', { text: bringPrompt(m.scan, added), conversation: conv.id });
  } catch (e) {
    failed.push(`The Overseer: ${why(e)}`);
  }
  return failed.length ? failed.join('; ') : null;
}

export function Import() {
  const projects = useProjects();
  const live = useCoreState().state === 'connected';
  const made = useMade();
  const have = useMemo(() => projects.map((p) => p.path).filter((p): p is string => !!p), [projects]);
  const [linear, setLinear] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void begin(have);
  }, [have]);

  const picks = made.proposal?.picks ?? [];
  const chosen = picks.filter((p) => p.checked);
  const toggle = (path: string, checked: boolean) =>
    setMade((m) =>
      m.proposal
        ? {
            proposal: {
              ...m.proposal,
              picks: m.proposal.picks.map((p) => (p.path === path ? { ...p, checked } : p)),
            },
          }
        : {}
    );
  const all = (checked: boolean) =>
    setMade((m) =>
      m.proposal
        ? { proposal: { ...m.proposal, picks: m.proposal.picks.map((p) => ({ ...p, checked })) } }
        : {}
    );

  // A folder picked by hand joins the list, ticked.
  const addFolder = async () => {
    setNote(null);
    const folder = await invoke<string | null>('pick_folder').catch((e) => (setNote(why(e)), null));
    if (!folder) return;
    const name = folder.split('/').filter(Boolean).pop() ?? folder;
    setMade((m) =>
      m.proposal && !m.proposal.picks.some((p) => p.path === folder)
        ? {
            proposal: {
              ...m.proposal,
              picks: [
                {
                  path: folder,
                  name,
                  sources: ['folder'],
                  activeMs: 0,
                  board: false,
                  guarded: false,
                  why: 'Picked by you',
                  checked: true,
                },
                ...m.proposal.picks,
              ],
            },
          }
        : {}
    );
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_248px] gap-4">
      <Card className="flex min-h-0 flex-col">
        <div className="flex items-center gap-2.5 px-4 py-3">
          <div className="min-w-0 flex-1 text-[12.5px] leading-[1.4]">
            {!made.proposal && !made.scanNote ? (
              <ShimmerLabel className="text-[12.5px] font-medium">Reading this Mac’s setup…</ShimmerLabel>
            ) : (
              <>
                <div className="font-medium">
                  {picks.length ? `${chosen.length} of ${picks.length} projects ticked` : 'Projects'}
                </div>
                <div className="text-muted-foreground font-book text-[11.5px]">
                  {made.scanNote ??
                    'Ticked: changed in the last two weeks, used with Claude Code, or in an earlier Dispatch.'}
                </div>
              </>
            )}
          </div>
          {picks.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => all(chosen.length === 0)}>
              {chosen.length === 0 ? 'Select all' : 'Select none'}
            </Button>
          )}
        </div>
        <ScrollArea className="h-[min(44vh,380px)]">
          {picks.length === 0 && made.proposal && (
            <div className="text-muted-foreground font-book px-4 py-6 text-center text-[12px]">
              No repositories found under ~/Sites, ~/Code, ~/Projects or where Claude Code ran. Add a folder
              below.
            </div>
          )}
          {picks.map((p) => (
            <Row key={p.path} pick={p} onToggle={(c) => toggle(p.path, c)} />
          ))}
        </ScrollArea>
        <div className="flex items-center gap-2 px-4 py-2.5">
          <Button size="sm" variant="ghost" disabled={!live} onClick={() => void addFolder()}>
            <FolderPlusIcon />
            Add a folder…
          </Button>
          {note && <span className="text-red font-book text-[11.5px]">{note}</span>}
        </div>
      </Card>
      <div className="flex flex-col gap-3">
        <AgentCard title="Claude Code" a={made.scan?.claude} />
        <AgentCard title="Codex" a={made.scan?.codex} />
        <Card>
          <div className="px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
              <WaypointsIcon className="text-muted-foreground size-3.5" />
              Linear
            </div>
            <LinearLine onOpen={() => setLinear((v) => !v)} open={linear} live={live} />
          </div>
        </Card>
        {!!made.scan?.homes.length && (
          <Card>
            <div className="px-3.5 py-3">
              <div className="text-[12.5px] font-medium">Earlier Dispatch</div>
              {made.scan.homes.map((h) => (
                <div
                  key={h.path}
                  className="text-muted-foreground font-book mt-1 text-[11.5px] leading-[1.45]"
                >
                  {h.path.replace(/^\/Users\/[^/]+/, '~')}: {h.projects.length} project
                  {h.projects.length === 1 ? '' : 's'}, listed with the rest
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
      {linear && (
        <Card className="col-span-2 px-2 py-0.5 [&_section>div:last-child]:border-t-0">
          <Linear projects={projects} live={live} />
        </Card>
      )}
    </div>
  );
}

function Row({ pick, onToggle }: { pick: Pick; onToggle: (checked: boolean) => void }) {
  return (
    <label className="hover:bg-surface-secondary/60 flex cursor-default items-center gap-3 px-4 py-2">
      <Checkbox checked={pick.checked} onCheckedChange={(c) => onToggle(!!c)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[12.5px] font-medium">{pick.name}</span>
          {pick.board && (
            <Badge variant="secondary" className="h-4 px-1 text-[10px]">
              Board
            </Badge>
          )}
          {pick.guarded && (
            <Badge variant="secondary" className="h-4 gap-0.5 px-1 text-[10px]">
              <ShieldIcon className="size-2.5" />
              Guarded folder
            </Badge>
          )}
        </div>
        <div className="text-muted-foreground font-book truncate text-[11px]">
          {pick.path.replace(/^\/Users\/[^/]+/, '~')}
        </div>
      </div>
      <div
        className="text-muted-foreground font-book max-w-[42%] shrink-0 truncate text-right text-[11.5px]"
        title={pick.why}
      >
        {pick.why}
      </div>
    </label>
  );
}

/** An agent's setup as found, and that Dispatch's runs keep it as it is. */
function AgentCard({ title, a }: { title: string; a?: AgentSetup }) {
  const servers = a ? [...new Set(a.mcp.map((m) => m.name))].filter((n) => n !== 'dispatch') : [];
  return (
    <Card>
      <div className="px-3.5 py-3">
        <div className="flex items-center justify-between text-[12.5px] font-medium">
          {title}
          {a && (
            <span className="text-muted-foreground font-book text-[11px]">
              {a.found ? (a.model ?? 'default model') : 'not found'}
            </span>
          )}
        </div>
        <div className="text-muted-foreground font-book mt-1 text-[11.5px] leading-[1.45]">
          {!a
            ? '…'
            : !a.found
              ? 'Nothing to bring over.'
              : `${servers.length ? `MCP: ${servers.slice(0, 6).join(', ')}${servers.length > 6 ? ` +${servers.length - 6}` : ''}. ` : ''}Agents Dispatch runs keep these settings; nothing to copy.`}
        </div>
      </div>
    </Card>
  );
}

function LinearLine({ onOpen, open, live }: { onOpen: () => void; open: boolean; live: boolean }) {
  const [who, setWho] = useState<{ signedIn: boolean; org?: string } | null>(null);
  useEffect(() => {
    if (!live) return;
    void call('linear.whoami', {})
      .then((w) => setWho({ signedIn: w.signedIn, org: w.person?.organizationName }))
      .catch(() => setWho({ signedIn: false }));
  }, [live, open]);
  return (
    <div className="text-muted-foreground font-book mt-1 text-[11.5px] leading-[1.45]">
      {who?.signedIn ? `Signed in to ${who.org ?? 'Linear'}. ` : 'Not signed in. '}
      <Button size="xs" variant="link" className="h-auto p-0 text-[11.5px]" onClick={onOpen}>
        {open ? 'Hide' : who?.signedIn ? 'Link projects to teams' : 'Sign in'}
      </Button>
    </div>
  );
}
