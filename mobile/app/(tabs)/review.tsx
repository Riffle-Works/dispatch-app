import { router } from 'expo-router';
import { memo, useMemo } from 'react';
import {
  FlatList,
  type ListRenderItem,
  Pressable,
  RefreshControl,
} from 'react-native';

import { useMark } from '../../src/perf';
import { useRuns, useTitled } from '../../src/queries';
import { awaitsReview, runStatus, stateText } from '../../src/runs';
import { sameRow, type TitledRun } from '../../src/titles';
import {
  agoMs,
  Body,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  TitleRow,
} from '../../src/ui';

// The runs waiting on a review: ready to merge, a pull request open, or
// checks that failed. Opening one shows its diff with Merge and Send back.
// The list is the Runs tab's, filtered: one read serves both.

const ReviewRow = memo(
  function ReviewRow({ run }: { run: TitledRun }) {
    return (
      <Pressable
        onPress={() =>
          router.push({ pathname: '/run/[id]', params: { id: run.id } })
        }
      >
        <Card>
          <TitleRow title={run.title} right={<Chip {...runStatus(run)} />} />
          {run.state === 'ready' ? (
            <Meta>Finished {agoMs(run.updatedAtMs)}</Meta>
          ) : (
            <Body muted lines={3}>
              {stateText(run)}
            </Body>
          )}
        </Card>
      </Pressable>
    );
  },
  (a, b) => sameRow(a.run, b.run)
);

const renderRun: ListRenderItem<TitledRun> = ({ item }) => (
  <ReviewRow run={item} />
);
const runKey = (r: TitledRun) => r.id;

export default function Review() {
  const live = useRuns();
  const waiting = useMemo(
    () =>
      live.data
        ?.filter(awaitsReview)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [live.data]
  );
  const runs = useTitled(waiting);
  useMark('review', live.data !== undefined);
  return (
    <FlatList
      data={runs}
      keyExtractor={runKey}
      renderItem={renderRun}
      ListHeaderComponent={<ConnectionNotice />}
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>{live.error ?? 'Nothing to review.'}</Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      initialNumToRender={8}
      windowSize={7}
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
