import { type Href, router } from 'expo-router';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Plus from 'lucide-react-native/icons/plus';
import { memo, useMemo, useState } from 'react';
import {
  ActionSheetIOS,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';

import type { StatusDef } from '../../src/core';
import { sinceIso, taskGlyph } from '../../src/glyph';
import { statusLabel } from '../../src/statuses';
import { useOpenTasks } from '../../src/taskQueries';
import { byProject, openTasks, type TaskRow } from '../../src/tasks';
import {
  ConnectionNotice,
  Empty,
  FilterPill,
  type HeaderAction,
  ListRow,
  ScreenHeader,
  SectionLabel,
  StatusGlyph,
  TabScreen,
  useTabClearance,
} from '../../src/ui';

// Every project's open tasks, most urgent first, grouped by project or
// narrowed to one. A row opens the task. The header leads to the board,
// milestones, docs (behind ⋯) and a new task.

/** The pages behind the header's ⋯. */
const MORE: { label: string; href: Href }[] = [
  { label: 'Board', href: '/board' },
  { label: 'Milestones', href: '/milestones' },
  { label: 'Docs', href: '/docs' },
];

const newTask = () => router.push('/task/new');

/** The ⋯ menu: an iOS action sheet of the pages a tap away. */
const openMore = () =>
  ActionSheetIOS.showActionSheetWithOptions(
    {
      options: [...MORE.map((m) => m.label), 'Cancel'],
      cancelButtonIndex: MORE.length,
    },
    (i) => {
      const picked = MORE[i];
      if (picked !== undefined) router.push(picked.href);
    }
  );

const ACTIONS: HeaderAction[] = [
  { Icon: Plus, label: 'New task', onPress: newTask },
  { Icon: Ellipsis, label: 'More', onPress: openMore },
];

const openTask = (row: TaskRow) =>
  router.push({
    pathname: '/task/[id]',
    params: { project: row.project, id: row.id },
  });

const TaskRowView = memo(function TaskRowView({
  row,
  statuses,
}: {
  row: TaskRow;
  statuses: readonly StatusDef[];
}) {
  return (
    <ListRow
      leading={<StatusGlyph kind={taskGlyph(row.status, statuses)} />}
      title={row.title}
      keyLabel={row.key}
      meta={[row.priority === 'none' ? null : statusLabel(row.priority)]}
      trailing={sinceIso(row.updated)}
      onPress={() => openTask(row)}
    />
  );
});

export default function Tasks() {
  const live = useOpenTasks();
  const [only, setOnly] = useState<string | null>(null);
  const clearance = useTabClearance();

  const lists = useMemo(() => live.data ?? [], [live.data]);
  // A project picked and since removed shows them all again.
  const picked = lists.some((l) => l.project.id === only) ? only : null;
  const sections = useMemo(
    () =>
      byProject(
        openTasks(lists, picked),
        lists.map((l) => l.project)
      ),
    [lists, picked]
  );
  const statusesOf = useMemo(
    () => new Map(lists.map((l) => [l.project.id, l.statuses])),
    [lists]
  );

  const filter =
    lists.length < 2 ? null : (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.filter}
      >
        <FilterPill
          label="All"
          selected={picked === null}
          onPress={() => setOnly(null)}
        />
        {lists.map(({ project }) => (
          <FilterPill
            key={project.id}
            label={project.name}
            selected={picked === project.id}
            onPress={() => setOnly(project.id)}
          />
        ))}
      </ScrollView>
    );

  const header = <ScreenHeader title="Tasks" actions={ACTIONS} />;

  return (
    <TabScreen>
      <SectionList
        sections={sections}
        keyExtractor={(row) => `${row.project}/${row.id}`}
        renderItem={({ item }) => (
          <TaskRowView
            row={item}
            statuses={statusesOf.get(item.project) ?? []}
          />
        )}
        renderSectionHeader={({ section }) =>
          lists.length < 2 || picked !== null ? null : (
            <SectionLabel
              count={section.data.length}
              onAdd={newTask}
              addLabel="New task"
            >
              {section.title}
            </SectionLabel>
          )
        }
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View>
            {header}
            <ConnectionNotice />
            {filter}
          </View>
        }
        ListEmptyComponent={
          live.data === undefined ? undefined : (
            <Empty
              {...(live.error === null
                ? { action: { label: 'New task', onPress: newTask } }
                : {})}
            >
              {live.error ?? 'No open tasks.'}
            </Empty>
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={live.refreshing}
            onRefresh={() => void live.refresh()}
          />
        }
        initialNumToRender={10}
        contentContainerStyle={{ paddingBottom: clearance }}
      />
    </TabScreen>
  );
}

const s = StyleSheet.create({
  filter: { gap: 4, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 6 },
});
