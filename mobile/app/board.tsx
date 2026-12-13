import { router, useLocalSearchParams } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  type BoardCard,
  type BoardColumn,
  boardColumns,
  firstColumn,
} from '../src/board';
import { useProjects } from '../src/queries';
import { pickStatus } from '../src/statusPicker';
import { useTaskActions } from '../src/taskActions';
import { useBoardTasks, useStatuses } from '../src/taskQueries';
import { font, size, toneColours, useColours } from '../src/theme';
import {
  Button,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  TitleRow,
} from '../src/ui';

// A project's board: a chip per status and the cards in the one picked. A
// card opens its task; Move puts it in another status.

/** One status in the row along the top, with its count. */
function StatusTab({
  column,
  selected,
  onPress,
}: {
  column: BoardColumn;
  selected: boolean;
  onPress: () => void;
}) {
  const c = useColours();
  const count = column.cards.length + column.more;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${column.label}, ${count}`}
      onPress={onPress}
      style={[
        s.tab,
        {
          backgroundColor: selected ? c.accentSoft : c.surface,
          borderColor: selected ? c.accentLine : c.border,
        },
      ]}
    >
      <View
        style={[s.dot, { backgroundColor: toneColours(c, column.tone).ink }]}
      />
      <Text style={[s.tabText, { color: selected ? c.accentInk : c.text }]}>
        {column.label}
      </Text>
      <Text style={[s.count, { color: selected ? c.accentInk : c.text3 }]}>
        {count}
      </Text>
    </Pressable>
  );
}

const BoardCardView = memo(function BoardCardView({
  card,
  column,
  busy,
  onOpen,
  onMove,
}: {
  card: BoardCard;
  column: BoardColumn;
  busy: boolean;
  onOpen: (card: BoardCard) => void;
  onMove: (card: BoardCard) => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpen(card)}>
      <Card>
        <TitleRow
          title={card.title}
          right={<Chip label={column.label} tone={column.tone} />}
        />
        <View style={s.cardFoot}>
          <View style={{ flex: 1 }}>
            {card.detail === '' ? null : <Meta>{card.detail}</Meta>}
          </View>
          <Button label="Move" disabled={busy} onPress={() => onMove(card)} />
        </View>
      </Card>
    </Pressable>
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
                <Button
                  key={p.id}
                  label={p.name}
                  tone={p.id === project ? 'primary' : 'plain'}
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
              <StatusTab
                key={col.status}
                column={col}
                selected={col.status === column?.status}
                onPress={() => setPicked(col.status)}
              />
            ))}
          </ScrollView>
        </View>
      }
      renderItem={({ item }) =>
        column === undefined ? null : (
          <BoardCardView
            card={item}
            column={column}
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
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}

const s = StyleSheet.create({
  strip: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tabText: { fontFamily: font.medium, fontSize: size.small },
  count: { fontFamily: font.regular, fontSize: size.small },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  more: { marginHorizontal: 18, marginTop: 12 },
});
