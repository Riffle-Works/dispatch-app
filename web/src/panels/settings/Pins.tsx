// Settings › Sidebar: what is pinned at the top of the sidebar, in order, and
// everything else that can be. Right-clicking a sidebar row does the same.
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';

import { movePin, pin, resetPins, unpin, usePins } from '@/shell/pins';
import { mainPanels, panel, type PanelEntry } from '@/shell/registry';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';

import { Row, Section } from './parts';

function Label({ p }: { p: PanelEntry }) {
  return (
    <span className="flex items-center gap-2">
      <p.icon className="text-muted-foreground size-3.5" />
      {p.title}
    </span>
  );
}

export function Pins() {
  const pins = usePins();
  const pinned = pins.map((n) => panel(n)).filter((p): p is PanelEntry => p !== undefined);
  const rest = mainPanels.filter((p) => !pins.includes(p.name)).sort((a, b) => a.title.localeCompare(b.title));
  return (
    <>
      <Section
        id="pinned"
        title="Pinned"
        aside={
          <Button size="xs" variant="ghost" onClick={resetPins}>
            Reset
          </Button>
        }
      >
        {pinned.map((p, i) => (
          <Row key={p.name} label={<Label p={p} />} className="min-h-9 py-1">
            {i < 9 && <span className="text-muted-foreground font-book mr-1 text-[11px]">⌘{i + 1}</span>}
            <IconButton label={`Move ${p.title} up`} disabled={i === 0} onClick={() => movePin(p.name, -1)}>
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              label={`Move ${p.title} down`}
              disabled={i === pinned.length - 1}
              onClick={() => movePin(p.name, 1)}
            >
              <ArrowDownIcon />
            </IconButton>
            <Button size="xs" variant="ghost" onClick={() => unpin(p.name)}>
              Unpin
            </Button>
          </Row>
        ))}
      </Section>
      <Section id="unpinned" title="In More or ⌘K">
        {rest.map((p) => (
          <Row key={p.name} label={<Label p={p} />} className="min-h-9 py-1">
            <Button size="xs" variant="ghost" onClick={() => pin(p.name)}>
              Pin
            </Button>
          </Row>
        ))}
      </Section>
    </>
  );
}
