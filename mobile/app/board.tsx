import { router, useLocalSearchParams } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { type BoardCard, boardColumns, firstColumn } from '../src/board';
import { type GlyphKind, taskGlyph } from '../src/glyph';
import { useProjects } from '../src/queries';
import { pickStatus } from '../src/statusPicker';
import { useTaskActions } from '../src/taskActions';
import { useBoardTasks, useStatuses } from '../src/taskQueries';
import {
  Button,
  ConnectionNotice,
  Empty,
  FilterPill,
  ListRow,
  Meta,
  StatusGlyph,
} from '../src/ui';

// A project's board: a filter per status and the tasks in the one picked,
// as rows. A row opens its task; Move puts it in another status.

const BoardRow = memo(function BoardRow({
  card,
  glyph,
  busy,
  onOpen,
  onMove,
}: {
  card: BoardCard;
  glyph: GlyphKind;
  busy: boolean;
  onOpen: (card: BoardCard) => void;
  onMove: (card: BoardCard) => void;
}) {
  return (
    <ListRow
      leading={<StatusGlyph kind={glyph} />}
      title={card.title}
      meta={[card.detail]}
      trailing={
        <Button
          label="Move"
          size="small"
          disabled={busy}
          onPress={() => onMove(card)}
        />
      }
      onPress={() => onOpen(card)}
    />
  );
});

export default function Board() {
  const params = useLocalSearchParams<{ project?: string }>();
  const projects = useProjects().data ?? [];
  const [chosen, setChosen] = useState<string | null>(params.project ?? null);
  const project =
    projects.find((p) => p.id === chosen)?.id ?? projects[0]?.id ?? null;

  const tasks = useBoardTasks(project);
  const statusesLive = useStatuses(project);
  const statuses = useMemo(() => statusesLive.data ?? [], [statusesLive.data]);
  const { busy, setStatus } = useTaskActions();
  const [picked, setPicked] = useState<string | null>(null);

  const columns = useMemo(
    () => boardColumns(tasks.data ?? [], statuses),
    [tasks.data, statuses]
  );
  const column =
    columns.find((col) => col.status === picked) ??
    firstColumn(columns, statuses);

  const open = (card: BoardCard) => {
    if (project !== null)
      router.push({
        pathname: '/task/[id]',
        params: { project, id: card.id },
      });
  };
  const move = (card: BoardCard) =>
    pickStatus(statuses, card.status, (next) => {
      if (project !== null)
        void setStatus(project, card.id, next).then(() => tasks.refresh());
    });

  return (
    <FlatList
      data={column?.cards ?? []}
      keyExtractor={(card) => card.id}
      contentInsetAdjustmentBehavior="automatic"
      ListHeaderComponent={
        <View>
          <ConnectionNotice />
          {projects.length < 2 ? null : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.strip}
            >
              {projects.map((p) => (
                <FilterPill
                  key={p.id}
                  label={p.name}
                  selected={p.id === project}
                  onPress={() => {
                    setChosen(p.id);
                    setPicked(null);
                  }}
                />
              ))}
            </ScrollView>
          )}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.strip}
          >
            {columns.map((col) => (
              <FilterPill
                key={col.status}
                label={col.label}
                glyph={taskGlyph(col.status, statuses)}
                count={col.cards.length + col.more}
                selected={col.status === column?.status}
                onPress={() => setPicked(col.status)}
              />
            ))}
          </ScrollView>
        </View>
      }
      renderItem={({ item }) =>
        column === undefined ? null : (
          <BoardRow
            card={item}
            glyph={taskGlyph(column.status, statuses)}
            busy={busy}
            onOpen={open}
            onMove={move}
          />
        )
      }
      ListEmptyComponent={
        tasks.error !== null ? (
          <Empty>{tasks.error}</Empty>
        ) : tasks.data === undefined ? undefined : (
          <Empty>Nothing here.</Empty>
        )
      }
      ListFooterComponent={
        column === undefined || column.more === 0 ? undefined : (
          <View style={s.more}>
            <Meta>{`${column.more} older on your Mac`}</Meta>
          </View>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={tasks.refreshing}
          onRefresh={() => {
            void tasks.refresh();
            void statusesLive.refresh();
          }}
        />
      }
      contentContainerStyle={{ paddingBottom: 32 }}
    />
  );
}

const s = StyleSheet.create({
  strip: { gap: 4, paddingHorizontal: 14, paddingTop: 10 },
  more: { marginHorizontal: 20, marginTop: 14 },
});
