import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import Plus from 'lucide-react-native/icons/plus';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  type ListRenderItem,
  RefreshControl,
  View,
} from 'react-native';

import { runGlyph, since } from '../../src/glyph';
import { mark, useMark, useRenderCount } from '../../src/perf';
import {
  type ReadyTask,
  useReady,
  useRuns,
  useTitled,
} from '../../src/queries';
import { useRemote } from '../../src/remote';
import { awaitsReview, byRecency, isSettled, stateText } from '../../src/runs';
import { sameRow, type TitledRun } from '../../src/titles';
import {
  Button,
  ConnectionNotice,
  Empty,
  ListRow,
  Meta,
  ScreenHeader,
  SectionLabel,
  StatusGlyph,
  TabScreen,
  useTabClearance,
} from '../../src/ui';

// Starting and watching work. Runs waiting on a review come first (ready to
// merge, a pull request open, failed checks); then the tasks ready to start,
// each with Start; then the rest, newest first. New opens a task typed here.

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
      <ListRow
        leading={<StatusGlyph kind={runGlyph(run.state)} />}
        title={run.title}
        meta={[stateText(run), run.projectName]}
        trailing={since(run.updatedAtMs)}
        muted={isSettled(run)}
        onPress={() => openRun(run.id)}
      />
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
    <ListRow
      leading={<StatusGlyph kind="todo" />}
      title={task.title}
      meta={[task.projectName]}
      trailing={
        <Button
          label={starting ? 'Starting…' : 'Start'}
          size="small"
          disabled={starting}
          onPress={() => onStart(task)}
        />
      }
    />
  );
});

const renderRun: ListRenderItem<TitledRun> = ({ item }) => (
  <RunRow run={item} />
);
const runKey = (r: TitledRun) => r.id;

const newTask = () => router.push('/task/new');

const NEW_TASK = [{ Icon: Plus, label: 'New task', onPress: newTask }];

export default function Runs() {
  const { client } = useRemote();
  const clearance = useTabClearance();
  const all = useRuns();
  const ready = useReady();
  const [starting, setStarting] = useState<string | null>(null);

  const sorted = useMemo(() => all.data?.slice().sort(byRecency), [all.data]);
  const review = useTitled(
    useMemo(() => sorted?.filter(awaitsReview), [sorted])
  );
  const runs = useTitled(
    useMemo(
      () => sorted?.filter((r) => !awaitsReview(r)).slice(0, RUNS_SHOWN),
      [sorted]
    )
  );
  useMark('runs', all.data !== undefined && ready.data !== undefined);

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
      <ScreenHeader title="Runs" actions={NEW_TASK} />
      <ConnectionNotice />
      {review.length === 0 ? null : (
        <>
          <SectionLabel count={review.length}>To review</SectionLabel>
          {review.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </>
      )}
      {queue.length === 0 ? null : (
        <>
          <SectionLabel
            count={queue.length}
            onAdd={newTask}
            addLabel="New task"
          >
            Ready
          </SectionLabel>
          {queue.slice(0, READY_SHOWN).map((task) => (
            <ReadyRow
              key={`${task.project}/${task.id}`}
              task={task}
              starting={starting === task.id}
              onStart={onStart}
            />
          ))}
          {more > 0 ? (
            <View style={{ marginHorizontal: 20, marginTop: 4 }}>
              <Meta>{`${more} more on your Mac`}</Meta>
            </View>
          ) : null}
        </>
      )}
      {runs.length === 0 || queue.length + review.length === 0 ? null : (
        <SectionLabel count={runs.length}>Runs</SectionLabel>
      )}
    </View>
  );

  return (
    <TabScreen>
      <FlatList
        data={runs}
        keyExtractor={runKey}
        renderItem={renderRun}
        ListHeaderComponent={header}
        ListEmptyComponent={
          all.data === undefined ||
          queue.length + review.length > 0 ? undefined : (
            <Empty
              {...(all.error === null
                ? { action: { label: 'New task', onPress: newTask } }
                : {})}
            >
              {all.error ?? 'No runs yet.'}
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
        contentContainerStyle={{ paddingBottom: clearance }}
      />
    </TabScreen>
  );
}
