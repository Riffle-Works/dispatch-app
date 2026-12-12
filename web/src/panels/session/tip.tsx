// An icon control's name, shown on hover: the panes carry no visible labels.
import type { ReactElement } from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

export function Tip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
