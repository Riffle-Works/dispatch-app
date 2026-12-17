// What the core does when an agent runs out of usage (`usage.settings`,
// `usage.configure`): try again by itself, once, when the agent's usage resets.
import { useEffect, useState } from 'react';

import { call } from '@/core/store';
import { Switch } from '@/ui/ai/switch';

import { Row, Section, useNote, why } from './parts';

export function Usage({ live }: { live: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, say] = useNote();
  useEffect(() => {
    if (!live) return;
    let current = true;
    call('usage.settings', {})
      .then((s) => current && setOn(s.retryAtReset ?? false))
      .catch((e) => current && say(why(e), 'error'));
    return () => {
      current = false;
    };
  }, [live, say]);
  const set = async (next: boolean) => {
    const was = on;
    setOn(next);
    try {
      const s = await call('usage.configure', { retryAtReset: next });
      setOn(s.retryAtReset ?? next);
    } catch (e) {
      setOn(was);
      say(why(e), 'error');
    }
  };
  return (
    <Section id="usage" title="Out of usage" aside={note}>
      <Row label="Try again when usage resets" about="Once, for runs and the Overseer.">
        <Switch
          aria-label="Try again when usage resets"
          checked={on === true}
          disabled={!live || on === null}
          onCheckedChange={(next) => void set(next)}
        />
      </Row>
    </Section>
  );
}
