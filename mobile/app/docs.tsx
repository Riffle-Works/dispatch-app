import { router } from 'expo-router';
import FileText from 'lucide-react-native/icons/file-text';
import { memo } from 'react';
import { FlatList, type ListRenderItem, RefreshControl } from 'react-native';

import { docChip, type DocRow } from '../src/docs';
import { since } from '../src/glyph';
import { useDocs, useProjects } from '../src/queries';
import { toneColours, useColours } from '../src/theme';
import { ConnectionNotice, Empty, ListRow } from '../src/ui';

// Every project's docs, the most recently changed first: each one's title,
// its state and when it last changed. A row opens the doc to read.

const Row = memo(function Row({
  doc,
  showProject,
}: {
  doc: DocRow;
  showProject: boolean;
}) {
  const c = useColours();
  const chip = docChip(doc);
  // A conflict or an unreviewed doc tints its icon; the rest stay gray.
  const ink =
    chip.tone === 'red' || chip.tone === 'amber'
      ? toneColours(c, chip.tone).ink
      : c.text3;
  return (
    <ListRow
      leading={<FileText color={ink} size={17} strokeWidth={1.6} />}
      title={doc.title}
      meta={[chip.label, showProject ? doc.projectName : null]}
      trailing={since(doc.updatedMs)}
      onPress={() =>
        router.push({
          pathname: '/doc/[ref]',
          params: { ref: doc.handle, project: doc.project },
        })
      }
    />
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
      contentInsetAdjustmentBehavior="automatic"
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
      contentContainerStyle={{ paddingBottom: 32 }}
    />
  );
}
