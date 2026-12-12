import { router } from 'expo-router';
import { FlatList, Pressable, RefreshControl } from 'react-native';

import { useLive } from '../../src/live';
import { useMark } from '../../src/perf';
import type { CoreClient } from '../../src/rpc';
import { awaitsReview, runStatus, stateText } from '../../src/runs';
import { withTitles } from '../../src/titles';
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

const load = async (client: CoreClient) => {
  const { runs } = await client.call('run.list', { all: true });
  return withTitles(
    client,
    runs.filter(awaitsReview).sort((a, b) => b.updatedAtMs - a.updatedAtMs)
  );
};

export default function Review() {
  const live = useLive(load, ['run.changed']);
  useMark('review', live.data !== undefined);
  return (
    <FlatList
      data={live.data ?? []}
      keyExtractor={(run) => run.id}
      ListHeaderComponent={<ConnectionNotice />}
      renderItem={({ item: run }) => (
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
      )}
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>{live.error ?? 'Nothing to review.'}</Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.loading}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
