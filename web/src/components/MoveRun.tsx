// Move a run to another computer: one of the person's linked machines
// (`run.move`), or a file to open there (`run.export`, `run.import`). Its
// agent goes on there, under that computer's own sign-in.
import { invoke } from '@tauri-apps/api/core';
import { ArrowRightLeftIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { call, coreNow, type Run } from '@/core/store';
import { hosts, type Machine, machineOf } from '@/lib/place';
import { show } from '@/shell/nav';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import { failureText } from '@/views/issue/run-action';

/** Methods the vendored schema does not have yet. */
const ask = <T,>(method: string, params: object) => invoke<T>('call', { method, params });

type Moved = Run & { notes: string[] };

/** What did not come along, under the toast's own line. */
const about = (notes: string[]) => (notes.length ? { description: notes.join('\n') } : undefined);

export function MoveRun({ run }: { run: string }) {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [busy, setBusy] = useState(false);

  const go = async (move: () => Promise<void>) => {
    setBusy(true);
    try {
      await move();
    } catch (e) {
      toast.error(failureText(e));
    } finally {
      setBusy(false);
    }
  };
  const toMachine = (to: string) =>
    go(async () => {
      const { notes } = await ask<Moved>('run.move', { run, to });
      toast(`It goes on on ${to}`, about(notes));
    });
  const toFile = () =>
    go(async () => {
      const file = await invoke<string | null>('save_run_file', { run });
      if (!file) return;
      // The save panel asked already about a file that is there.
      const { notes } = await ask<{ notes: string[] }>('run.export', { run, file, replace: true });
      toast('Saved. Open it in Dispatch there.', about(notes));
    });

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) return;
        call('machine.list', {})
          .then((r) => setMachines(hosts(r.machines as Machine[])))
          .catch(() => setMachines([]));
      }}
    >
      <DropdownMenuTrigger render={<Button size="xs" variant="secondary" disabled={busy} />}>
        <ArrowRightLeftIcon />
        {busy ? 'Moving…' : 'Move'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {machines.map((m) => (
          <DropdownMenuItem key={m.name} disabled={m.status.state !== 'up'} onClick={() => void toMachine(m.name)}>
            {m.name}
          </DropdownMenuItem>
        ))}
        {/* The file is on this computer: not where a core elsewhere could write it. */}
        {!machineOf(coreNow()) && <DropdownMenuItem onClick={() => void toFile()}>To a file…</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Asks for a run's file and goes on with the run here. */
export async function openRunFile() {
  try {
    const file = await invoke<string | null>('pick_run_file');
    if (!file) return;
    const run = await ask<Moved>('run.import', { file });
    show('run', { run: run.id });
    toast('It goes on here', about(run.notes));
  } catch (e) {
    toast.error(failureText(e));
  }
}
