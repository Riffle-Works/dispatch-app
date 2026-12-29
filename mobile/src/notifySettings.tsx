import { useEffect, useState } from 'react';
import { Linking, Switch } from 'react-native';

import { backgroundAvailable } from './background';
import { resetNews } from './news';
import { askPermission, usePermission } from './notifications';
import type { NotifyPrefs } from './prefs';
import { updatePrefs, usePrefs } from './settings';
import { useColours } from './theme';
import { Group, GroupRow } from './ui';

// The Mac tab's notification settings, as one inset group: the master
// switch (which asks iOS for permission), one switch per kind, and the
// background check.

/** A group row with a switch on its right. */
function Toggle({
  label,
  detail,
  value,
  onChange,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const c = useColours();
  return (
    <GroupRow
      label={label}
      {...(detail === undefined ? {} : { detail })}
      right={
        <Switch
          accessibilityLabel={label}
          value={value}
          onValueChange={onChange}
          trackColor={{ true: c.accent, false: c.surface3 }}
        />
      }
    />
  );
}

const set = (change: Partial<NotifyPrefs>) =>
  updatePrefs((p) => ({ notifications: { ...p.notifications, ...change } }));

/** Turns notifications on once iOS allows them; starts fresh, so turning
 *  them on never announces what happened while they were off. */
async function turnOn(): Promise<void> {
  if ((await askPermission()) !== 'granted') return;
  resetNews();
  set({ enabled: true });
}

export function NotifySettings() {
  const n = usePrefs().notifications;
  const permission = usePermission();
  const [canWake, setCanWake] = useState(true);
  useEffect(() => {
    void backgroundAvailable().then(setCanWake, () => setCanWake(false));
  }, []);
  const blocked = permission === 'denied';
  return (
    <Group
      title="Notifications"
      {...(blocked ? { footer: 'Off in iOS Settings.' } : {})}
    >
      <Toggle
        label="Notify me"
        value={n.enabled && !blocked}
        onChange={(on) => (on ? void turnOn() : set({ enabled: false }))}
      />
      {blocked ? (
        <GroupRow
          label="Open Settings"
          tone="accent"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      {!blocked && n.enabled ? (
        <Toggle
          label="Waiting on you"
          value={n.waiting}
          onChange={(waiting) => set({ waiting })}
        />
      ) : null}
      {!blocked && n.enabled ? (
        <Toggle
          label="Run failed"
          value={n.failed}
          onChange={(failed) => set({ failed })}
        />
      ) : null}
      {!blocked && n.enabled ? (
        <Toggle
          label="Ready to merge"
          value={n.ready}
          onChange={(ready) => set({ ready })}
        />
      ) : null}
      {!blocked && n.enabled ? (
        <Toggle
          label="Morning brief"
          value={n.brief}
          onChange={(brief) => set({ brief })}
        />
      ) : null}
      {!blocked && n.enabled ? (
        <Toggle
          label="Check while closed"
          detail={
            canWake
              ? 'Every 15 minutes at most, when iOS allows.'
              : 'Background App Refresh is off for Dispatch.'
          }
          value={n.background}
          onChange={(background) => set({ background })}
        />
      ) : null}
    </Group>
  );
}
