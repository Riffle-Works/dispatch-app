// One script in ⌘K: Run <name> (Show <name> while it runs), its command in
// small mono. A pin whose command changed never runs on Enter: Enter opens the
// Scripts panel, and only a click on the new command runs it. Light: ⌘K imports it.
import { ArrowUpRightIcon, PlayIcon } from 'lucide-react';

import type { CoreMethods } from '@/core/methods.gen';
import { show } from '@/shell/nav';
import { Button } from '@/ui/button';
import { CommandItem, CommandShortcut } from '@/ui/command';

import { pinState, runningIn } from './model';
import { runChanged, runScript, type Script } from './run';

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
      onSelect={() => go(unseen ? () => show('scripts', { project }) : () => void runScript(s, terminals))}
    >
      {running ? <ArrowUpRightIcon /> : <PlayIcon />}
      <span className="shrink-0">
        {running ? 'Show' : 'Run'} {s.name}
      </span>
      {unseen ? (
        <>
          <span className="text-(--amber) shrink-0 text-[12px]">changed</span>
          <Button
            size="xs"
            variant="outline"
            className="min-w-0 font-mono text-[11px]"
            aria-label={`Run ${s.command}`}
            onClick={(e) => {
              e.stopPropagation();
              go(() => void runChanged(s, terminals));
            }}
          >
            <span className="truncate">{s.command}</span>
          </Button>
        </>
      ) : (
        <span className="text-muted-foreground font-book min-w-0 truncate font-mono text-[11px]">{s.command}</span>
      )}
      <CommandShortcut className="font-book">{s.file}</CommandShortcut>
    </CommandItem>
  );
}
