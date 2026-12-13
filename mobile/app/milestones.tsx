import { router } from 'expo-router';
import { memo } from 'react';
import {
  FlatList,
  type ListRenderItem,
  Pressable,
  RefreshControl,
} from 'react-native';

import {
  doneFraction,
  type MilestoneRow,
  progressLine,
  standingChip,
} from '../src/milestones';
import { ProgressBar } from '../src/progressBar';
import { useMilestones, useProjects } from '../src/queries';
import {
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  TitleRow,
} from '../src/ui';

// Every project's milestones, what needs a look first: each one's standing,
// how much is done and the days left. A row opens the milestone's tasks.

const Row = memo(function Row({
  item,
  showProject,
}: {
  item: MilestoneRow;
  showProject: boolean;
}) {
  const standing = standingChip(item);
  return (
    <Pressable
      onPress={() =>
        router.push({
          pathname: '/milestone/[id]',
          params: { id: item.id, project: item.project },
        })
      }
    >
      <Card>
        <TitleRow title={item.title} right={<Chip {...standing} />} />
        <ProgressBar value={doneFraction(item)} tone={standing.tone} />
        <Meta>
          {showProject
            ? `${item.projectName} · ${progressLine(item)}`
            : progressLine(item)}
        </Meta>
      </Card>
    </Pressable>
  );
});

const key = (m: MilestoneRow) => `${m.project}/${m.id}`;

export default function Milestones() {
  const live = useMilestones();
  const showProject = (useProjects().data?.length ?? 0) > 1;
  const render: ListRenderItem<MilestoneRow> = ({ item }) => (
    <Row item={item} showProject={showProject} />
  );
  return (
    <FlatList
      data={live.data ?? []}
      keyExtractor={key}
      renderItem={render}
      ListHeaderComponent={<ConnectionNotice />}
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>{live.error ?? 'No milestones.'}</Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
