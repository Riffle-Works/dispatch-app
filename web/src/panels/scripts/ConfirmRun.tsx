// Confirms a pinned script whose command changed since it was pinned: the whole
// command, wrapped, its newlines kept, nothing cut. Only Run pins the new command
// and runs it; Cancel, Escape or a click outside leaves the pin as it was.
import { useRef } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';

import type { Terminal } from '../sessions/model';
import { runChanged, type Script } from './run';

export function ConfirmRun({ s, terminals, onClose }: { s: Script | null; terminals: Terminal[]; onClose: () => void }) {
  // The script stays on screen while the dialog closes.
  const last = useRef(s);
  if (s) last.current = s;
  const shown = s ?? last.current;
  return (
    <AlertDialog open={s !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Run {shown?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its command changed since you pinned it. Run pins this command and runs it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <pre
          aria-label="Command"
          className="bg-muted mx-4 max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md px-3 py-2 font-mono text-[12px] [overflow-wrap:anywhere]"
        >
          {shown?.command}
        </pre>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => shown && void runChanged(shown, terminals)}>Run</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
