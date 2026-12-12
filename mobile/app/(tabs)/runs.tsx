import * as Haptics from 'expo-haptics';
import { router, useNavigation } from 'expo-router';
import { memo, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  type ListRenderItem,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';

import { mark, useMark, useRenderCount } from '../../src/perf';
import {
  type ReadyTask,
  useReady,
  useRuns,
  useTitled,
} from '../../src/queries';
import { useRemote } from '../../src/remote';
import { byRecency, isLive, runStatus, stateText } from '../../src/runs';
import { font, useColours } from '../../src/theme';
import { sameRow, type TitledRun } from '../../src/titles';
import {
  agoMs,
  Body,
  Button,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  SectionLabel,
  TitleRow,
} from '../../src/ui';

// Starting and watching work. The tasks ready to start come first, each with
// Start; then live runs, then the newest. New opens a task typed here.

/** Ready tasks shown before "more on your Mac"; the phone starts the next
 *  few, the board is where the queue gets sorted. */
const READY_SHOWN = 5;

/** Runs listed; older ones are on the Mac. */
const RUNS_SHOWN = 50;

const openRun = (id: string) => {
  mark(`run-tap:${id}`);
  router.push({ pathname: '/run/[id]', params: { id } });
};

const RunRow = memo(
  function RunRow({ run }: { run: TitledRun }) {
    useRenderCount('run-row');
    return (
      <Pressable onPress={() => openRun(run.id)}>
        <Card>
          <TitleRow title={run.title} right={<Chip {...runStatus(run)} />} />
          <Body muted={!isLive(run)} lines={2}>
            {stateText(run)}
          </Body>
          <Meta>{agoMs(run.updatedAtMs)}</Meta>
        </Card>
      </Pressable>
    );
  },
  (a, b) => sameRow(a.run, b.run)
);

const ReadyRow = memo(function ReadyRow({
  task,
  starting,
  onStart,
}: {
  task: ReadyTask;
  starting: boolean;
  onStart: (task: ReadyTask) => void;
}) {
  return (
    <Card>
      <TitleRow
        title={task.title}
        right={
          <Button
            label={starting ? 'Starting…' : 'Start'}
            disabled={starting}
            onPress={() => onStart(task)}
          />
        }
      />
      <Meta>{`${task.projectName} · ${task.id}`}</Meta>
    </Card>
  );
});

const renderRun: ListRenderItem<TitledRun> = ({ item }) => (
  <RunRow run={item} />
);
const runKey = (r: TitledRun) => r.id;

export default function Runs() {
  const c = useColours();
  const navigation = useNavigation();
  const { client } = useRemote();
  const all = useRuns();
  const ready = useReady();
  const [starting, setStarting] = useState<string | null>(null);

  const newest = useMemo(
    () => all.data?.slice().sort(byRecency).slice(0, RUNS_SHOWN),
    [all.data]
  );
  const runs = useTitled(newest);
  useMark('runs', all.data !== undefined && ready.data !== undefined);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New task"
          onPress={() => router.push('/task/new')}
          style={{ paddingHorizontal: 16 }}
        >
          <Text style={{ color: c.accentInk, fontFamily: font.medium }}>
            New
          </Text>
        </Pressable>
      ),
    });
  }, [navigation, c.accentInk]);

  // One tap starts an agent on the Mac, so the button is the only target:
  // a row tap while scrolling must not.
  const refreshReady = ready.refresh;
  const start = useCallback(
    async (task: ReadyTask) => {
      if (client === null) return;
      setStarting((now) => now ?? task.id);
      try {
        const run = await client.call('run.start', {
          project: task.project,
          task: task.id,
        });
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
        router.push({ pathname: '/run/[id]', params: { id: run.id } });
      } catch (err) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning
        );
        Alert.alert(
          'Could not start it',
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        setStarting(null);
        void refreshReady();
      }
    },
    [client, refreshReady]
  );
  const onStart = useCallback(
    (task: ReadyTask) => {
      if (starting === null) void start(task);
    },
    [start, starting]
  );

  const queue = ready.data ?? [];
  const more = queue.length - READY_SHOWN;

  const header = (
    <View>
      <ConnectionNotice />
      {queue.length === 0 ? null : (
        <>
          <SectionLabel>Ready to start</SectionLabel>
          {queue.slice(0, READY_SHOWN).map((task) => (
            <ReadyRow
              key={`${task.project}/${task.id}`}
              task={task}
              starting={starting === task.id}
              onStart={onStart}
            />
          ))}
          {more > 0 ? (
            <View style={{ marginHorizontal: 18, marginTop: 10 }}>
              <Meta>{`${more} more ready on your Mac`}</Meta>
            </View>
          ) : null}
          {runs.length === 0 ? null : <SectionLabel>Runs</SectionLabel>}
        </>
      )}
    </View>
  );

  return (
    <FlatList
      data={runs}
      keyExtractor={runKey}
      renderItem={renderRun}
      ListHeaderComponent={header}
      ListEmptyComponent={
        all.data === undefined || queue.length > 0 ? undefined : (
          <Empty>
            {all.error ?? 'No runs yet. Tap New to write a task and start it.'}
          </Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={all.refreshing}
          onRefresh={() => {
            void all.refresh();
            void ready.refresh();
          }}
        />
      }
      initialNumToRender={8}
      windowSize={7}
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
