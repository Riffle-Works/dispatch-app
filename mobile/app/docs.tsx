import { router } from 'expo-router';
import { memo } from 'react';
import {
  FlatList,
  type ListRenderItem,
  Pressable,
  RefreshControl,
} from 'react-native';

import { docChip, type DocRow } from '../src/docs';
import { useDocs, useProjects } from '../src/queries';
import {
  agoMs,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  TitleRow,
} from '../src/ui';

// Every project's docs, the most recently changed first: each one's title,
// its state and when it last changed. A row opens the doc to read.

const Row = memo(function Row({
  doc,
  showProject,
}: {
  doc: DocRow;
  showProject: boolean;
}) {
  return (
    <Pressable
      onPress={() =>
        router.push({
          pathname: '/doc/[ref]',
          params: { ref: doc.handle, project: doc.project },
        })
      }
    >
      <Card>
        <TitleRow title={doc.title} right={<Chip {...docChip(doc)} />} />
        <Meta>
          {showProject
            ? `${doc.projectName} · ${agoMs(doc.updatedMs)}`
            : agoMs(doc.updatedMs)}
        </Meta>
      </Card>
    </Pressable>
  );
});

const key = (d: DocRow) => `${d.project}/${d.id}`;

export default function Docs() {
  const live = useDocs();
  const showProject = (useProjects().data?.length ?? 0) > 1;
  const render: ListRenderItem<DocRow> = ({ item }) => (
    <Row doc={item} showProject={showProject} />
  );
  return (
    <FlatList
      data={live.data ?? []}
      keyExtractor={key}
      renderItem={render}
      ListHeaderComponent={<ConnectionNotice />}
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>{live.error ?? 'No docs.'}</Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      initialNumToRender={10}
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
