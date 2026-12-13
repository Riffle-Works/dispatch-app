import { Tabs } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
// One file per icon: the package's index pulls in every icon it has.
import CirclePlay from 'lucide-react-native/icons/circle-play';
import GitPullRequest from 'lucide-react-native/icons/git-pull-request';
import Inbox from 'lucide-react-native/icons/inbox';
import Laptop from 'lucide-react-native/icons/laptop';
import ListTodo from 'lucide-react-native/icons/list-todo';
import Sparkles from 'lucide-react-native/icons/sparkles';
import type { ColorValue } from 'react-native';

import { useAttention } from '../../src/queries';
import { font, size, useColours } from '../../src/theme';

/** A tab's Lucide icon, the Mac app's icon set, at the tab bar's tint. */
const icon =
  (Glyph: LucideIcon) =>
  ({ color }: { color: ColorValue }) => (
    <Glyph color={String(color)} size={22} strokeWidth={1.75} />
  );

export default function TabsLayout() {
  const c = useColours();
  // The Needs you count as the tab's badge, in amber: waiting on you.
  // The same read as the Needs you list, so opening the app costs one.
  const open = useAttention().data?.items.length ?? 0;
  const badge = open > 0 ? open : undefined;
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
        name="tasks"
        options={{ title: 'Tasks', tabBarIcon: icon(ListTodo) }}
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
