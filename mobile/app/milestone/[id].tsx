import { router, Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import type { Container, MilestoneChild } from '../../src/core';
import { phaseGlyph } from '../../src/glyph';
import { useLive, useStored } from '../../src/live';
import {
  byWave,
  doneFraction,
  type MilestoneRow,
  phaseChip,
  progressLine,
  reasonsText,
  standingChip,
} from '../../src/milestones';
import { ProgressBar } from '../../src/progressBar';
import { space } from '../../src/theme';
import {
  Button,
  ConnectionNotice,
  DetailTitle,
  Empty,
  ListRow,
  Meta,
  Pill,
  Pills,
  SectionLabel,
  StatusGlyph,
} from '../../src/ui';

// One milestone: its title, standing and how much is done, then its tasks
// wave by wave, each with its phase. A task opens the task; Run opens its
// latest run.

interface MilestoneRead {
  /** The milestone as `planning.progress` shows it; null if it has none. */
  container: Container | null;
  children: MilestoneChild[];
}

/** One task of the milestone: its glyph, title and phase; Run opens its
 *  latest run. */
function ChildRow({
  child,
  project,
}: {
  child: MilestoneChild;
  project: string;
}) {
  const run = child.run ?? null;
  return (
    <ListRow
      leading={<StatusGlyph kind={phaseGlyph(child)} />}
      title={child.title}
      meta={[phaseChip(child).label]}
      trailing={
        run === null ? undefined : (
          <Button
            label="Run"
            size="small"
            onPress={() =>
              router.push({ pathname: '/run/[id]', params: { id: run } })
            }
          />
        )
      }
      onPress={() =>
        router.push({
          pathname: '/task/[id]',
          params: { id: child.id, project },
        })
      }
    />
  );
}

export default function MilestoneScreen() {
  const { id, project } = useLocalSearchParams<{
    id: string;
    project: string;
  }>();
  // The milestones list already has this one: draw its header at once.
  const listed = useStored<MilestoneRow[]>('milestones')?.find(
    (m) => m.id === id && m.project === project
  );
  const live = useLive<MilestoneRead>(
    `milestone:${project}/${id}`,
    async (c) => {
      const [progress, planning] = await Promise.all([
        c.call('milestone.progress', { project, milestone: id }),
        c
          .call('planning.progress', { project, id })
          .catch(() => ({ containers: [] as Container[] })),
      ]);
      return {
        container: planning.containers.find((m) => m.id === id) ?? null,
        children: progress.children,
      };
    },
    ['task.created', 'task.changed', 'run.started', 'run.changed']
  );
  const container = live.data?.container ?? listed ?? null;
  const children = live.data?.children;

  return (
    <ScrollView
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <Stack.Screen options={{ title: '' }} />
      <ConnectionNotice />
      {container === null ? null : (
        <>
          <DetailTitle title={container.title} />
          <Pills>
            <Pill
              tone={standingChip(container).tone}
              label={standingChip(container).label}
            />
            <Pill label={progressLine(container)} />
          </Pills>
          <View style={{ marginHorizontal: space.gutter + 4, marginTop: 16 }}>
            <ProgressBar
              value={doneFraction(container)}
              tone={standingChip(container).tone}
            />
            {reasonsText(container) === null ? null : (
              <View style={{ marginTop: 10 }}>
                <Meta>{reasonsText(container)}</Meta>
              </View>
            )}
          </View>
        </>
      )}
      {children === undefined ? (
        live.error === null ? null : <Empty>{live.error}</Empty>
      ) : children.length === 0 ? (
        <Empty>No tasks yet.</Empty>
      ) : (
        byWave(children).map(({ wave, children: tasks }) => (
          <View key={wave}>
            <SectionLabel>{`Wave ${wave + 1}`}</SectionLabel>
            {tasks.map((child) => (
              <ChildRow key={child.id} child={child} project={project} />
            ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}
