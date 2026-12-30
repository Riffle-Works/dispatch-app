// The Overseer's morning brief: on or off, its time, and one now to see.
import { useCallback, useEffect, useState } from 'react';

import { type Briefs, call, useCore } from '@/core/store';
import { show } from '@/shell/nav';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { clockWords, timesWith } from '../overseer/brief';
import { Row, Section, useNote, why } from './parts';

export function MorningBrief({ live }: { live: boolean }) {
  const [b, setB] = useState<Briefs | null>(null);
  const off = useCore((s) => s.overseer.willing) === false;
  const [busy, setBusy] = useState(false);
  const [note, say] = useNote();
  useEffect(() => {
    if (!live) return;
    let here = true;
    call('overseer.brief.get', {})
      .then((r) => here && setB(r))
      .catch(() => {});
    return () => {
      here = false;
    };
  }, [live]);
  const set = useCallback(
    async (change: { on?: boolean; at?: string }) => {
      try {
        setB(await call('overseer.brief.set', change));
      } catch (e) {
        say(why(e), 'error');
      }
    },
    [say]
  );
  const now = async () => {
    setBusy(true);
    try {
      const { brief } = await call('overseer.brief.now', {});
      if (brief) show('overseer', { project: null });
      else say('Nothing to say right now');
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(false);
  };
  // A core from before the brief has nothing to set.
  if (!b) return null;
  return (
    <Section id="brief" title="Morning brief" aside={note}>
      <Row
        label="Send me a morning brief"
        about={
          off
            ? 'The Overseer is off, so none comes until it is on again.'
            : 'What needs you, what failed or got stuck, and what merged overnight. Nothing comes on a morning with nothing to say. It uses no tokens.'
        }
      >
        <Switch
          aria-label="Send me a morning brief"
          checked={b.on}
          disabled={!live}
          onCheckedChange={(on) => void set({ on })}
        />
      </Row>
      {b.on && (
        <Row label="Time" about="If your Mac is asleep then, it comes when the Mac wakes, up to six hours late.">
          <NativeSelect
            aria-label="When the morning brief comes"
            value={b.at}
            disabled={!live}
            onChange={(e) => void set({ at: e.target.value })}
          >
            {timesWith(b.at).map((t) => (
              <NativeSelectOption key={t} value={t}>
                {clockWords(t)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Row>
      )}
      <Row label="See one now">
        <Button size="sm" variant="outline" disabled={!live || busy} onClick={() => void now()}>
          Show me
        </Button>
      </Row>
    </Section>
  );
}
