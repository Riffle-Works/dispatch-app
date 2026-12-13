import { router } from 'expo-router';
import { memo, useMemo } from 'react';
import { FlatList, type ListRenderItem, RefreshControl } from 'react-native';

import { runGlyph, since } from '../../src/glyph';
import { useMark } from '../../src/perf';
import { useRuns, useTitled } from '../../src/queries';
import { awaitsReview, stateText } from '../../src/runs';
import { sameRow, type TitledRun } from '../../src/titles';
import {
  ConnectionNotice,
  Empty,
  ListRow,
  ScreenHeader,
  StatusGlyph,
  TabScreen,
} from '../../src/ui';

// The runs waiting on a review: ready to merge, a pull request open, or
// checks that failed. Opening one shows its diff with Merge and Send back.
// The list is the Runs tab's, filtered: one read serves both.

const ReviewRow = memo(
  function ReviewRow({ run }: { run: TitledRun }) {
    return (
      <ListRow
        leading={<StatusGlyph kind={runGlyph(run.state)} />}
        title={run.title}
        meta={[stateText(run), run.projectName]}
        trailing={since(run.updatedAtMs)}
        onPress={() =>
          router.push({ pathname: '/run/[id]', params: { id: run.id } })
        }
      />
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
    <TabScreen>
      <FlatList
        data={runs}
        keyExtractor={runKey}
        renderItem={renderRun}
        ListHeaderComponent={
          <>
            <ScreenHeader title="Review" />
            <ConnectionNotice />
          </>
        }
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
        contentContainerStyle={{ paddingBottom: 32 }}
      />
    </TabScreen>
  );
}
