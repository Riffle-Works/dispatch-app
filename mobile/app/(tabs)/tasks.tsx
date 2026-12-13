import { type Href, router } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import FileText from 'lucide-react-native/icons/file-text';
import Flag from 'lucide-react-native/icons/flag';
import Plus from 'lucide-react-native/icons/plus';
import SquareKanban from 'lucide-react-native/icons/square-kanban';
import { memo, useMemo, useState } from 'react';
import {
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
  IconButton,
  ListRow,
  ScreenHeader,
  SectionLabel,
  StatusGlyph,
  TabScreen,
} from '../../src/ui';

// Every project's open tasks, most urgent first, grouped by project or
// narrowed to one. A row opens the task. The header leads to the board,
// milestones, docs and a new task.

const LINKS: { label: string; href: Href; Icon: LucideIcon }[] = [
  { label: 'Board', href: '/board', Icon: SquareKanban },
  { label: 'Milestones', href: '/milestones', Icon: Flag },
  { label: 'Docs', href: '/docs', Icon: FileText },
  { label: 'New task', href: '/task/new', Icon: Plus },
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
      meta={[
        statusLabel(row.status),
        row.priority === 'none' ? null : statusLabel(row.priority),
      ]}
      trailing={sinceIso(row.updated)}
      onPress={() => openTask(row)}
    />
  );
});

export default function Tasks() {
  const live = useOpenTasks();
  const [only, setOnly] = useState<string | null>(null);

  const lists = useMemo(() => live.data ?? [], [live.data]);
  // A project picked and since removed shows them all again.
  const picked = lists.some((l) => l.project.id === only) ? only : null;
  const sections = useMemo(
    () => byProject(openTasks(lists, picked), lists.map((l) => l.project)),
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

  const header = (
    <ScreenHeader
      title="Tasks"
      right={LINKS.map(({ label, href, Icon }) => (
        <IconButton
          key={label}
          Icon={Icon}
          label={label}
          onPress={() => router.push(href)}
        />
      ))}
    />
  );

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
            <SectionLabel>{section.title}</SectionLabel>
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
                ? {
                    action: {
                      label: 'New task',
                      onPress: () => router.push('/task/new'),
                    },
                  }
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
        contentContainerStyle={{ paddingBottom: 32 }}
      />
    </TabScreen>
  );
}

const s = StyleSheet.create({
  filter: { gap: 4, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 4 },
});
