// The Dispatch split button: the main part dispatches; the chevron opens a
// popover for extra context the agent gets in its opening prompt. The task
// page, the task modal and the issue list's selection bar all use it.
import { ChevronDownIcon, PlayIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/ui/button';
import { ButtonGroup } from '@/ui/button-group';
import { Kbd } from '@/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { Textarea } from '@/ui/textarea';

export function DispatchSplit({
  onDispatch,
  disabled,
  size = 'xs',
}: {
  /** Starts the run(s); `context` is the popover's text, when it has any. */
  onDispatch: (context?: string) => void;
  disabled?: boolean;
  size?: 'xs' | 'sm';
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const submit = () => {
    setOpen(false);
    onDispatch(text);
    setText('');
  };
  return (
    <ButtonGroup className="gap-px">
      <Button size={size} disabled={disabled} onClick={() => onDispatch()}>
        <PlayIcon />
        Dispatch
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button size={size} disabled={disabled} aria-label="Dispatch with context" className="px-1 has-[>svg]:px-1">
              <ChevronDownIcon />
            </Button>
          }
        />
        <PopoverContent align="end" className="flex w-80 flex-col gap-2">
          <Textarea
            autoFocus
            aria-label="Extra context"
            placeholder="Anything the agent should know"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            className="max-h-60 min-h-20"
          />
          <div className="flex items-center justify-end gap-2">
            <span className="text-muted-foreground flex items-center gap-0.5 text-[11px]">
              <Kbd>⌘</Kbd>
              <Kbd>↵</Kbd>
            </span>
            <Button size="xs" disabled={disabled} onClick={submit}>
              <PlayIcon />
              Dispatch
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  );
}
