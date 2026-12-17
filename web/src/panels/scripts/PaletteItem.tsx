// One script in ⌘K: Run <name> (Show <name> while it runs), its command in
// small mono. A pin whose command changed never runs from here: Enter or a click
// opens the Scripts panel's confirm, which shows the new command in full and
// runs it only on Run. Light: ⌘K imports it.
import { ArrowUpRightIcon, PlayIcon } from 'lucide-react';

import type { CoreMethods } from '@/core/methods.gen';
import { show } from '@/shell/nav';
import { CommandItem, CommandShortcut } from '@/ui/command';

import { pinState, runningIn, scriptId } from './model';
import { runScript, type Script } from './run';

type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];

export function ScriptItem({
  s,
  project,
  pins,
  terminals,
  go,
}: {
  s: Script;
  project: string;
  pins: readonly string[];
  terminals: Terminal[];
  go: (f: () => void) => void;
}) {
  const running = runningIn(s, terminals);
  const unseen = pinState(s, pins) === 'changed' && !running;
  return (
    <CommandItem
      value={`run script ${s.name} ${s.file}`}
      onSelect={() =>
        go(unseen ? () => show('scripts', { project, confirm: scriptId(s) }) : () => void runScript(s, terminals))
      }
    >
      {running ? <ArrowUpRightIcon /> : <PlayIcon />}
      <span className="shrink-0">
        {running ? 'Show' : 'Run'} {s.name}
      </span>
      {unseen && <span className="text-(--amber) shrink-0 text-[12px]">changed</span>}
      <span className="text-muted-foreground font-book min-w-0 truncate font-mono text-[11px]">{s.command}</span>
      <CommandShortcut className="font-book">{s.file}</CommandShortcut>
    </CommandItem>
  );
}
