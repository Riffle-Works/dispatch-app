import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import type { Container, MilestoneChild } from '../../src/core';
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
import {
  Body,
  Button,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
  Row,
  SectionLabel,
  TitleRow,
} from '../../src/ui';

// One milestone: its standing and how much is done, then its tasks wave by
// wave, each with its phase. A task opens the task; Run opens its latest run.

interface MilestoneRead {
  /** The milestone as `planning.progress` shows it; null if it has none. */
  container: Container | null;
  children: MilestoneChild[];
}

function ChildCard({
  child,
  project,
}: {
  child: MilestoneChild;
  project: string;
}) {
  const run = child.run ?? null;
  return (
    <Pressable
      onPress={() =>
        router.push({
          pathname: '/task/[id]',
          params: { id: child.id, project },
        })
      }
    >
      <Card>
        <TitleRow title={child.title} right={<Chip {...phaseChip(child)} />} />
        {run === null ? null : (
          <Row>
            <Button
              label="Run"
              onPress={() =>
                router.push({ pathname: '/run/[id]', params: { id: run } })
              }
            />
          </Row>
        )}
      </Card>
    </Pressable>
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
      <Stack.Screen options={{ title: container?.title ?? 'Milestone' }} />
      <ConnectionNotice />
      {container === null ? null : (
        <Card>
          <TitleRow
            title={progressLine(container)}
            right={<Chip {...standingChip(container)} />}
          />
          <ProgressBar
            value={doneFraction(container)}
            tone={standingChip(container).tone}
          />
          {reasonsText(container) === null ? null : (
            <Meta>{reasonsText(container)}</Meta>
          )}
        </Card>
      )}
      {children === undefined ? (
        live.error === null ? null : (
          <Card>
            <Body>{live.error}</Body>
          </Card>
        )
      ) : children.length === 0 ? (
        <Empty>No tasks yet.</Empty>
      ) : (
        byWave(children).map(({ wave, children: tasks }) => (
          <View key={wave}>
            <SectionLabel>{`Wave ${wave + 1}`}</SectionLabel>
            {tasks.map((child) => (
              <ChildCard key={child.id} child={child} project={project} />
            ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}
