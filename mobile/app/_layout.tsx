import { Redirect, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';

// Also defines the background check, which iOS may ask for before any
// screen draws.
import { NotificationWatcher } from '../src/notifications';
import { mark } from '../src/perf';
import { RemoteProvider, useRemote } from '../src/remote';
import { font, useColours } from '../src/theme';

mark('js');

function Gate() {
  const { loaded, paired } = useRemote();
  const segments = useSegments();
  const c = useColours();
  if (!loaded) {
    return (
      <View
        style={{ flex: 1, justifyContent: 'center', backgroundColor: c.bg }}
      >
        <ActivityIndicator />
      </View>
    );
  }
  // Nothing but pairing until this phone has a Mac.
  if (paired === null && segments[0] !== 'pair')
    return <Redirect href="/pair" />;
  // A list one level down (board, milestones, docs) opens on a large title
  // that folds into the bar as it scrolls, as iOS lists do.
  const largeTitle = {
    headerLargeTitle: true,
    headerLargeTitleShadowVisible: false,
    headerLargeStyle: { backgroundColor: c.bg },
    headerLargeTitleStyle: { color: c.text, fontFamily: font.semibold },
  } as const;
  return (
    <>
      {paired === null ? null : <NotificationWatcher />}
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: c.bg },
          headerStyle: { backgroundColor: c.bg },
          headerShadowVisible: false,
          headerTintColor: c.text,
          headerTitleStyle: { color: c.text, fontFamily: font.semibold },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="pair"
          options={{ title: 'Pair with your Mac', presentation: 'modal' }}
        />
        <Stack.Screen name="mac" options={{ title: 'Mac', ...largeTitle }} />
        <Stack.Screen name="run/[id]" options={{ title: 'Run' }} />
        <Stack.Screen
          name="milestones"
          options={{ title: 'Milestones', ...largeTitle }}
        />
        <Stack.Screen name="milestone/[id]" options={{ title: 'Milestone' }} />
        <Stack.Screen name="docs" options={{ title: 'Docs', ...largeTitle }} />
        <Stack.Screen name="doc/[ref]" options={{ title: 'Doc' }} />
        <Stack.Screen
          name="task/new"
          options={{ title: 'New task', presentation: 'modal' }}
        />
        <Stack.Screen name="task/[id]" options={{ title: 'Task' }} />
        <Stack.Screen
          name="board"
          options={{ title: 'Board', ...largeTitle }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <RemoteProvider>
      <StatusBar style="auto" />
      <Gate />
    </RemoteProvider>
  );
}
