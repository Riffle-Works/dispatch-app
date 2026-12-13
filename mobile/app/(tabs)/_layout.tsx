import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import type { LucideIcon } from 'lucide-react-native';
// One file per icon: the package's index pulls in every icon it has.
import CirclePlay from 'lucide-react-native/icons/circle-play';
import Inbox from 'lucide-react-native/icons/inbox';
import ListTodo from 'lucide-react-native/icons/list-todo';
import Sparkles from 'lucide-react-native/icons/sparkles';
import {
  type ColorValue,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAttention } from '../../src/queries';
import { font, useColours } from '../../src/theme';
import { TAB_BAR_HEIGHT, tabBarBottom, useKeyboardShown } from '../../src/ui';

/** A tab's Lucide icon, the Mac app's icon set, at the tab bar's tint. */
const icon =
  (Glyph: LucideIcon) =>
  ({ color }: { color: ColorValue }) => (
    <Glyph color={String(color)} size={22} strokeWidth={1.7} />
  );

/** The amber count on a tab's icon: what waits on you. */
function Badge({ count }: { count: number | string }) {
  const c = useColours();
  return (
    <View style={[s.badge, { backgroundColor: c.amber, borderColor: c.bg }]}>
      <Text style={[s.badgeText, { color: c.onRed }]}>{count}</Text>
    </View>
  );
}

/**
 * The tab bar, as Linear and T3 Code draw theirs: icons only in a rounded
 * translucent pill floating over the content, above the home indicator.
 * Each icon keeps its name for VoiceOver. Hidden while the keyboard is up.
 */
function FloatingTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: BottomTabBarProps) {
  const c = useColours();
  const keyboard = useKeyboardShown();
  if (keyboard) return null;
  return (
    <View
      pointerEvents="box-none"
      style={[s.wrap, { bottom: tabBarBottom(insets.bottom) }]}
    >
      <View
        role="tablist"
        style={[
          s.bar,
          {
            backgroundColor: c.glass,
            borderColor: c.border,
            shadowColor: c.shadow,
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options;
          const focused = index === state.index;
          const label =
            options?.tabBarAccessibilityLabel ?? options?.title ?? route.name;
          const badge = options?.tabBarBadge;
          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };
          return (
            <Pressable
              key={route.key}
              role="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              onPress={onPress}
              onLongPress={() =>
                emitter.emit({ type: 'tabLongPress', target: route.key })
              }
              style={({ pressed }) => [
                s.item,
                focused ? { backgroundColor: c.surface3 } : null,
                { opacity: pressed ? 0.6 : 1 },
              ]}
            >
              {options?.tabBarIcon?.({
                focused,
                color: focused ? c.text : c.text3,
                size: 22,
              }) ?? null}
              {badge === undefined ? null : <Badge count={badge} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const tabBar = (props: BottomTabBarProps) => <FloatingTabBar {...props} />;

export default function TabsLayout() {
  const c = useColours();
  // The Needs you count as the tab's badge, in amber: waiting on you.
  // The same read as the Needs you list, so opening the app costs one.
  const open = useAttention().data?.items.length ?? 0;
  return (
    <Tabs
      tabBar={tabBar}
      screenOptions={{
        // Each tab draws its own compact title (ScreenHeader in src/ui.tsx).
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Needs you',
          tabBarIcon: icon(Inbox),
          ...(open > 0 ? { tabBarBadge: open > 99 ? '99+' : open } : {}),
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
    </Tabs>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: TAB_BAR_HEIGHT,
    paddingHorizontal: 6,
    gap: 2,
    borderRadius: TAB_BAR_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  item: {
    width: 62,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 4,
    left: 34,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: font.semibold, fontSize: 10, lineHeight: 12 },
});
