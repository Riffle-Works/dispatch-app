import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Switch, Text, View } from 'react-native';

import { backgroundAvailable } from './background';
import { resetNews } from './news';
import { askPermission, usePermission } from './notifications';
import type { NotifyPrefs } from './prefs';
import { updatePrefs, usePrefs } from './settings';
import { font, size, useColours } from './theme';
import { Body, Button, Card, Row, Title } from './ui';

// The Mac tab's notification settings: the master switch (which asks iOS
// for permission), one switch per kind, and the background check.

/** A labelled switch, with an optional line under the label. */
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
    <View style={s.toggle}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.label, { color: c.text }]}>{label}</Text>
        {detail === undefined ? null : (
          <Text style={[s.detail, { color: c.text3 }]}>{detail}</Text>
        )}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.accent, false: c.surface3 }}
      />
    </View>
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
    <Card>
      <Title>Notifications</Title>
      <Toggle
        label="Notify me"
        value={n.enabled && !blocked}
        onChange={(on) => (on ? void turnOn() : set({ enabled: false }))}
      />
      {blocked ? (
        <>
          <Body muted>Off in iOS Settings.</Body>
          <Row>
            <Button
              label="Open Settings"
              onPress={() => void Linking.openSettings()}
            />
          </Row>
        </>
      ) : n.enabled ? (
        <>
          <Toggle
            label="Waiting on you"
            value={n.waiting}
            onChange={(waiting) => set({ waiting })}
          />
          <Toggle
            label="Run failed"
            value={n.failed}
            onChange={(failed) => set({ failed })}
          />
          <Toggle
            label="Ready to merge"
            value={n.ready}
            onChange={(ready) => set({ ready })}
          />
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
        </>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  label: { fontFamily: font.medium, fontSize: size.body },
  detail: { fontFamily: font.regular, fontSize: size.small },
});
