import { router } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { NotifySettings } from '../../src/notifySettings';
import { statusText, useRemote } from '../../src/remote';
import { useColours } from '../../src/theme';
import {
  Group,
  GroupRow,
  Meta,
  ScreenHeader,
  TabScreen,
} from '../../src/ui';

// The Macs this phone is paired with: which one the app is talking to, a tap
// to switch to another, pairing one more, forgetting one, and what to be
// notified about. Inset groups, as iOS settings are.

const ENCRYPTED =
  'End-to-end encrypted: the relay never sees what your phone and Mac say.';

/** What Forget does, under its row. */
const forgetNote = (more: boolean) =>
  `Removes its keys from this phone${more ? ' and switches to your next Mac' : ''}. Also run \`dispatch-core phone revoke\` on the Mac.`;

export default function Settings() {
  const { paired, macs, status, switchTo, forget, retry } = useRemote();
  const c = useColours();
  const connected = status.kind === 'ready';
  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <ScreenHeader title="Mac" />
        <Group footer={ENCRYPTED}>
          <GroupRow
            label={paired?.daemonName ?? 'No Mac paired'}
            detail={statusText(status)}
            right={
              paired === null ? null : (
                <View style={s.state}>
                  <View
                    style={[
                      s.dot,
                      { backgroundColor: connected ? c.green : c.amber },
                    ]}
                  />
                  <Meta>{connected ? 'Connected' : 'Offline'}</Meta>
                </View>
              )
            }
          />
          <GroupRow label="Reconnect" tone="accent" onPress={retry} />
          <GroupRow
            label="Pair another Mac"
            tone="accent"
            onPress={() => router.push('/pair')}
          />
        </Group>

        {paired === null ? null : <NotifySettings />}

        {macs.length < 2 ? null : (
          <Group title="Your Macs" footer="Each keeps its own keys.">
            {macs.map((mac) => {
              const current = mac.daemonId === paired?.daemonId;
              return (
                <GroupRow
                  key={mac.daemonId}
                  label={mac.daemonName}
                  {...(current
                    ? {}
                    : { onPress: () => void switchTo(mac.daemonId) })}
                  right={
                    current ? (
                      <Check color={c.accentInk} size={18} strokeWidth={2} />
                    ) : null
                  }
                />
              );
            })}
          </Group>
        )}

        {paired === null ? null : (
          <Group
            footer={forgetNote(macs.length > 1)}
          >
            <GroupRow
              label={`Forget ${paired.daemonName}`}
              tone="destructive"
              onPress={() =>
                Alert.alert(`Forget ${paired.daemonName}?`, undefined, [
                  { text: 'Not now', style: 'cancel' },
                  {
                    text: 'Forget',
                    style: 'destructive',
                    onPress: () => void forget(paired.daemonId),
                  },
                ])
              }
            />
          </Group>
        )}
      </ScrollView>
    </TabScreen>
  );
}

const s = StyleSheet.create({
  state: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
