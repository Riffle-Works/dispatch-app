import * as Haptics from 'expo-haptics';
import { router, useNavigation } from 'expo-router';
import { useLayoutEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';

import type { NextTask } from '../../src/core';
import { useLive } from '../../src/live';
import { mark, useMark, useRenderCount } from '../../src/perf';
import { useRemote } from '../../src/remote';
import type { CoreClient } from '../../src/rpc';
import { byRecency, isLive, runStatus, stateText } from '../../src/runs';
import { font, useColours } from '../../src/theme';
import { type TitledRun, withTitles } from '../../src/titles';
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

/** A task ready to start, with the project it is in. */
type ReadyTask = NextTask & { project: string; projectName: string };

const loadRuns = async (client: CoreClient) => {
  const { runs } = await client.call('run.list', { all: true });
  return withTitles(client, runs.slice().sort(byRecency).slice(0, 50));
};

/** The best next tasks of every project, best first. */
const loadReady = async (client: CoreClient): Promise<ReadyTask[]> => {
  const { projects } = await client.call('project.list', {});
  const lists = await Promise.all(
    projects.map((p) =>
      client
        .call('task.next', { project: p.id, limit: READY_SHOWN + 1 })
        .then((r) =>
          r.tasks.map((t) => ({ ...t, project: p.id, projectName: p.name }))
        )
        .catch(() => [] as ReadyTask[])
    )
  );
  return lists.flat().sort((a, b) => b.score - a.score);
};

function RunRow({ run }: { run: TitledRun }) {
  useRenderCount('run-row');
  return (
    <Pressable
      onPress={() => {
        mark(`run-tap:${run.id}`);
        router.push({ pathname: '/run/[id]', params: { id: run.id } });
      }}
    >
      <Card>
        <TitleRow title={run.title} right={<Chip {...runStatus(run)} />} />
        <Body muted={!isLive(run)} lines={2}>
          {stateText(run)}
        </Body>
        <Meta>{agoMs(run.updatedAtMs)}</Meta>
      </Card>
    </Pressable>
  );
}

function ReadyRow({
  task,
  starting,
  onStart,
}: {
  task: ReadyTask;
  starting: boolean;
  onStart: () => void;
}) {
  return (
    <Card>
      <TitleRow
        title={task.title}
        right={
          <Button
            label={starting ? 'Starting…' : 'Start'}
            disabled={starting}
            onPress={onStart}
          />
        }
      />
      <Meta>{`${task.projectName} · ${task.id}`}</Meta>
    </Card>
  );
}

export default function Runs() {
  const c = useColours();
  const navigation = useNavigation();
  const { client } = useRemote();
  const live = useLive(loadRuns, ['run.changed', 'run.started']);
  const ready = useLive(loadReady, [
    'task.created',
    'task.changed',
    'run.started',
  ]);
  const [starting, setStarting] = useState<string | null>(null);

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
  const start = async (task: ReadyTask) => {
    if (client === null || starting !== null) return;
    setStarting(task.id);
    try {
      const run = await client.call('run.start', {
        project: task.project,
        task: task.id,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.push({ pathname: '/run/[id]', params: { id: run.id } });
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert(
        'Could not start it',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setStarting(null);
      void ready.refresh();
    }
  };

  const queue = ready.data ?? [];
  const more = queue.length - READY_SHOWN;
  const runs = live.data ?? [];
  useMark('runs', live.data !== undefined && ready.data !== undefined);

  return (
    <FlatList
      data={runs}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={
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
                  onStart={() => void start(task)}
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
      }
      renderItem={({ item }) => <RunRow run={item} />}
      ListEmptyComponent={
        live.data === undefined || queue.length > 0 ? undefined : (
          <Empty>
            {live.error ?? 'No runs yet. Tap New to write a task and start it.'}
          </Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.loading}
          onRefresh={() => {
            void live.refresh();
            void ready.refresh();
          }}
        />
      }
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
