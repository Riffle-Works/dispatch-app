// Shows and hides the terminal panel: in the sidebar's footer, and in a
// page's header while the sidebar is hidden.
import { SquareTerminalIcon } from 'lucide-react';

import { toggleTerminals, useTerminalPanel } from '@/panels/terminal/open';
import { IconButton } from '@/ui/ai/icon-button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

export function TerminalToggle() {
  const { open } = useTerminalPanel();
  return (
    <Tooltip>
      <TooltipTrigger
        render={<IconButton label="Terminal" aria-pressed={open} active={open} onClick={toggleTerminals} />}
      >
        <SquareTerminalIcon />
      </TooltipTrigger>
      <TooltipContent>{open ? 'Hide terminal' : 'Terminal'}</TooltipContent>
    </Tooltip>
  );
}
