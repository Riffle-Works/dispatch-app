import { router } from 'expo-router';
import { memo } from 'react';
import { FlatList, type ListRenderItem, RefreshControl } from 'react-native';

import {
  doneFraction,
  type MilestoneRow,
  progressLine,
  standingChip,
} from '../src/milestones';
import { useMilestones, useProjects } from '../src/queries';
import {
  Chip,
  ConnectionNotice,
  Empty,
  ListRow,
  ProgressRing,
} from '../src/ui';

// Every project's milestones, what needs a look first: a ring of how much
// is done, its standing and the days left. A row opens the milestone.

const Row = memo(function Row({
  item,
  showProject,
}: {
  item: MilestoneRow;
  showProject: boolean;
}) {
  const standing = standingChip(item);
  return (
    <ListRow
      leading={<ProgressRing value={doneFraction(item)} tone={standing.tone} />}
      title={item.title}
      meta={[progressLine(item), showProject ? item.projectName : null]}
      trailing={<Chip {...standing} />}
      onPress={() =>
        router.push({
          pathname: '/milestone/[id]',
          params: { id: item.id, project: item.project },
        })
      }
    />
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
      contentInsetAdjustmentBehavior="automatic"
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
      contentContainerStyle={{ paddingBottom: 32 }}
    />
  );
}
