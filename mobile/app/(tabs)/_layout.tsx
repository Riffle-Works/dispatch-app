import { Tabs } from 'expo-router';
import {
  CirclePlay,
  GitPullRequest,
  Inbox,
  Laptop,
  type LucideIcon,
  Sparkles,
} from 'lucide-react-native';
import type { ColorValue } from 'react-native';

import { ATTENTION_EVENTS } from '../../src/decisions';
import { useLive } from '../../src/live';
import type { CoreClient } from '../../src/rpc';
import { font, size, useColours } from '../../src/theme';

/** A tab's Lucide icon, the Mac app's icon set, at the tab bar's tint. */
const icon =
  (Glyph: LucideIcon) =>
  ({ color }: { color: ColorValue }) => (
    <Glyph color={String(color)} size={22} strokeWidth={1.75} />
  );

const countOpen = (client: CoreClient) =>
  client.call('overseer.attention', {}).then((r) => r.items.length);

export default function TabsLayout() {
  const c = useColours();
  // The Needs you count as the tab's badge, in amber: waiting on you.
  const open = useLive(countOpen, ATTENTION_EVENTS);
  const badge = (open.data ?? 0) > 0 ? open.data : undefined;
  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: c.bg },
        headerStyle: { backgroundColor: c.bg },
        headerShadowVisible: false,
        headerTitleAlign: 'left',
        headerTitleStyle: {
          color: c.text,
          fontFamily: font.semibold,
          fontSize: size.title,
        },
        tabBarStyle: { backgroundColor: c.bgSide, borderTopColor: c.border },
        tabBarActiveTintColor: c.accentInk,
        tabBarInactiveTintColor: c.text3,
        tabBarLabelStyle: { fontFamily: font.medium },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Needs you',
          tabBarIcon: icon(Inbox),
          ...(badge === undefined ? {} : { tabBarBadge: badge }),
          tabBarBadgeStyle: {
            backgroundColor: c.amber,
            color: c.onRed,
            fontFamily: font.semibold,
          },
        }}
      />
      <Tabs.Screen
        name="runs"
        options={{ title: 'Runs', tabBarIcon: icon(CirclePlay) }}
      />
      <Tabs.Screen
        name="overseer"
        options={{ title: 'Overseer', tabBarIcon: icon(Sparkles) }}
      />
      <Tabs.Screen
        name="review"
        options={{ title: 'Review', tabBarIcon: icon(GitPullRequest) }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Mac', tabBarIcon: icon(Laptop) }}
      />
    </Tabs>
  );
}
