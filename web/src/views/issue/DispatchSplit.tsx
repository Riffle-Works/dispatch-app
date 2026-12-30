// The Dispatch split button: the main part dispatches; the chevron opens a
// popover for extra context the agent gets in its opening prompt. The task
// page, the task modal, the issue list's selection bar and a milestone's
// Dispatch (with Stop in the popover) all use it.
import { ChevronDownIcon, PlayIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Button } from '@/ui/button';
import { ButtonGroup } from '@/ui/button-group';
import { Kbd } from '@/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { Textarea } from '@/ui/textarea';

export function DispatchSplit({
  onDispatch,
  disabled,
  canDispatch = true,
  label = 'Dispatch',
  extra,
  size = 'xs',
  quiet = false,
}: {
  /** Starts the run(s); `context` is the popover's text, when it has any. */
  onDispatch: (context?: string) => void;
  disabled?: boolean;
  /** False leaves only `extra` in the popover. */
  canDispatch?: boolean;
  label?: string;
  /** More in the popover, at the start of its footer (a milestone's Stop); `close` shuts it. */
  extra?: (close: () => void) => ReactNode;
  size?: 'xs' | 'sm';
  /** Grey: one of many on the page. Blue is for the one next thing. */
  quiet?: boolean;
}) {
  const variant = quiet ? 'secondary' : 'default';
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const submit = () => {
    setOpen(false);
    onDispatch(text);
    setText('');
  };
  return (
    <ButtonGroup className="gap-px">
      <Button variant={variant} size={size} disabled={disabled || !canDispatch} onClick={() => onDispatch()}>
        <PlayIcon />
        {label}
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant={variant}
              size={size}
              disabled={disabled || (!canDispatch && !extra)}
              aria-label={canDispatch ? `${label} with context` : 'More'}
              className="px-1 has-[>svg]:px-1"
            >
              <ChevronDownIcon />
            </Button>
          }
        />
        <PopoverContent align="end" className={canDispatch ? 'flex w-80 flex-col gap-2' : 'flex w-auto flex-col gap-2'}>
          {canDispatch && (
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
          )}
          <div className="flex items-center justify-end gap-2">
            {extra && <span className="mr-auto flex items-center">{extra(() => setOpen(false))}</span>}
            {canDispatch && (
              <>
                <span className="text-muted-foreground flex items-center gap-0.5 text-[11px]">
                  <Kbd>⌘</Kbd>
                  <Kbd>↵</Kbd>
                </span>
                <Button size="xs" disabled={disabled} onClick={submit}>
                  <PlayIcon />
                  {label}
                </Button>
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </ButtonGroup>
  );
}
