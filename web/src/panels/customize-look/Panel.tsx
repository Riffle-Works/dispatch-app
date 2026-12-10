// Look (defaults/mods/customize-look): the appearance, picked by sight. Each
// choice is a small window in its own colours; a click sets `appearance` in
// settings.json and the whole window follows at once. This window has no
// theme files or layouts yet (the GPUI app's themes/ and layouts/), so
// anything else about the look goes to the agent, as a panel file. Density
// (`density` in settings.json) widens the spacing unit.
import { CheckIcon } from 'lucide-react';
import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { type Appearance, type Density, setAppearance, setDensity, useAppearance, useDensity } from '@/shell/theme';
import { PillButton } from '@/ui/ai/pill';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { ask } from '../customize/area';
import { Heading } from '../customize/bits';

// The tokens' colours (styles/tokens.css), for drawing each choice in its own
// look whatever the window shows now.
const SWATCH = {
  light: { frame: '#efeff0', panel: '#f9f9fa', text: '#282a30', muted: '#a4a3ab', line: '#e2e2e2' },
  dark: { frame: '#08080a', panel: '#131313', text: '#fefeff', muted: '#575659', line: '#232426' },
};
const ACCENT = '#2563eb';
const TONES = ['#4cb782', '#f2994a', '#eb5757'];

const CHOICES: { id: Appearance; label: string; about: string }[] = [
  { id: 'system', label: 'System', about: 'Follows macOS' },
  { id: 'light', label: 'Light', about: 'Always light' },
  { id: 'dark', label: 'Dark', about: 'Always dark' },
];

const ASKS = [
  'Make me a panel with a warmer, low-contrast look for reading',
  'Give the board a compact mode, one line per issue',
  'Use a bigger type size in the Overseer',
];

function Window({ look, style }: { look: 'light' | 'dark'; style?: CSSProperties }) {
  const s = SWATCH[look];
  return (
    <div className="flex h-full" style={{ background: s.frame, ...style }}>
      <div className="flex w-[30%] flex-col gap-1 p-1.5">
        <div className="h-1 w-3/5 rounded-full" style={{ background: ACCENT }} />
        <div className="h-1 w-4/5 rounded-full" style={{ background: s.muted }} />
        <div className="h-1 w-3/5 rounded-full" style={{ background: s.muted }} />
      </div>
      <div
        className="my-1 mr-1 flex flex-1 flex-col gap-1.5 rounded-[4px] p-1.5"
        style={{ background: s.panel, boxShadow: `inset 0 0 0 0.5px ${s.line}` }}
      >
        <div className="h-1.5 w-1/2 rounded-full" style={{ background: s.text }} />
        <div className="h-1 w-4/5 rounded-full" style={{ background: s.muted }} />
        <div className="h-1 w-3/5 rounded-full" style={{ background: s.muted }} />
        <div className="mt-auto flex items-center gap-1">
          {TONES.map((c) => (
            <span key={c} className="size-1.5 rounded-full" style={{ background: c }} />
          ))}
          <span className="ml-auto h-2 w-5 rounded-[2px]" style={{ background: ACCENT }} />
        </div>
      </div>
    </div>
  );
}

const DENSITIES: [Density, string][] = [
  ['compact', 'Compact'],
  ['comfortable', 'Comfortable'],
];

export default function CustomizeLook() {
  const frame = useFrame();
  const appearance = useAppearance();
  const density = useDensity();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Look" />
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <Heading about="the whole window follows at once">Appearance</Heading>
        <div role="radiogroup" aria-label="Appearance" className="flex flex-wrap gap-3 px-2 pt-1">
          {CHOICES.map((c) => {
            const on = appearance === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                data-appearance={c.id}
                onClick={() => setAppearance(c.id)}
                className="group/look flex w-[168px] flex-col gap-1.5 text-left outline-none"
              >
                <div
                  className={cn(
                    'relative h-[92px] overflow-hidden rounded-[8px] transition-shadow',
                    on
                      ? 'shadow-[0_0_0_2px_var(--accent)]'
                      : 'shadow-[0_0_0_0.5px_var(--border-strong)] group-hover/look:shadow-[0_0_0_1px_var(--border-strong)] group-focus-visible/look:shadow-[0_0_0_2px_var(--accent)]'
                  )}
                >
                  {c.id === 'system' ? (
                    <>
                      <Window
                        look="light"
                        style={{ clipPath: 'inset(0 50% 0 0)', position: 'absolute', inset: 0 }}
                      />
                      <Window
                        look="dark"
                        style={{ clipPath: 'inset(0 0 0 50%)', position: 'absolute', inset: 0 }}
                      />
                    </>
                  ) : (
                    <Window look={c.id} />
                  )}
                </div>
                <div className="flex h-5 items-center gap-1.5 px-0.5 text-[13px]">
                  <span className={cn(on ? 'font-medium' : 'text-(--text-secondary)')}>{c.label}</span>
                  <span className="text-muted-foreground font-book text-[11px]">{c.about}</span>
                  {on && <CheckIcon className="ml-auto size-3.5 text-(--accent)" />}
                </div>
              </button>
            );
          })}
        </div>
        <div className="pt-4">
          <Heading about="compact fits more on screen">Density</Heading>
          <ToggleGroup
            value={[density]}
            onValueChange={(v) => v[0] && setDensity(v[0] as Density)}
            aria-label="Density"
            className="mx-2"
          >
            {DENSITIES.map(([v, words]) => (
              <ToggleGroupItem key={v} value={v} className="px-2.5 text-[12px]">
                {words}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="pt-4">
          <Heading about="the agent makes it a panel file you can undo">Anything else</Heading>
          <div className="flex flex-wrap gap-1.5 px-2">
            {ASKS.map((text) => (
              <PillButton key={text} className="h-6 text-[11px]" onClick={() => ask(text)}>
                {text}
              </PillButton>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
