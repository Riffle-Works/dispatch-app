import { type Href, router, useNavigation } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import FileText from 'lucide-react-native/icons/file-text';
import Flag from 'lucide-react-native/icons/flag';
import Plus from 'lucide-react-native/icons/plus';
import SquareKanban from 'lucide-react-native/icons/square-kanban';
import { memo, useLayoutEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';

import type { StatusDef } from '../../src/core';
import { statusChip } from '../../src/statuses';
import { useOpenTasks } from '../../src/taskQueries';
import { byProject, openTasks, type TaskRow } from '../../src/tasks';
import { useColours } from '../../src/theme';
import {
  ago,
  Button,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  SectionLabel,
  TitleRow,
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
    <Pressable accessibilityRole="button" onPress={() => openTask(row)}>
      <Card>
        <TitleRow
          title={row.title}
          right={<Chip {...statusChip(row.status, statuses)} />}
        />
        <Meta>
          {[
            row.key,
            row.priority === 'none' ? null : row.priority,
            row.updated === '' ? null : ago(row.updated),
          ]
            .filter((part) => part !== null)
            .join(' · ')}
        </Meta>
      </Card>
    </Pressable>
  );
});

export default function Tasks() {
  const c = useColours();
  const navigation = useNavigation();
  const live = useOpenTasks();
  const [only, setOnly] = useState<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={s.header}>
          {LINKS.map(({ label, href, Icon }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              hitSlop={6}
              onPress={() => router.push(href)}
            >
              <Icon color={c.accentInk} size={22} strokeWidth={1.75} />
            </Pressable>
          ))}
        </View>
      ),
    });
  }, [navigation, c.accentInk]);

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
        <Button
          label="All"
          tone={picked === null ? 'primary' : 'plain'}
          onPress={() => setOnly(null)}
        />
        {lists.map(({ project }) => (
          <Button
            key={project.id}
            label={project.name}
            tone={picked === project.id ? 'primary' : 'plain'}
            onPress={() => setOnly(project.id)}
          />
        ))}
      </ScrollView>
    );

  return (
    <SectionList
      sections={sections}
      keyExtractor={(row) => `${row.project}/${row.id}`}
      renderItem={({ item }) => (
        <TaskRowView row={item} statuses={statusesOf.get(item.project) ?? []} />
      )}
      renderSectionHeader={({ section }) =>
        lists.length < 2 || picked !== null ? null : (
          <SectionLabel>{section.title}</SectionLabel>
        )
      }
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <View>
          <ConnectionNotice />
          {filter}
        </View>
      }
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>{live.error ?? 'No open tasks.'}</Empty>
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

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 18, paddingHorizontal: 16 },
  filter: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
});
