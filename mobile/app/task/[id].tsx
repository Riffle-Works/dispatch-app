import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView } from 'react-native';

import { Markdown } from '../../src/markdownView';
import { useRuns } from '../../src/queries';
import { runStatus, stateText } from '../../src/runs';
import { pickStatus } from '../../src/statusPicker';
import { statusChip } from '../../src/statuses';
import { useTaskActions } from '../../src/taskActions';
import { useStatuses, useTask } from '../../src/taskQueries';
import { canStart, runsOf, taskName, textField } from '../../src/tasks';
import {
  agoMs,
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

// One task: its title, status and what it asks for, then its runs. Status
// moves it on the board; Start sends an agent and opens the run.

/** The description shown before "the rest is on your Mac". */
const BODY_CHARS = 6000;

export default function TaskScreen() {
  const { project = '', id = '' } = useLocalSearchParams<{
    project: string;
    id: string;
  }>();
  const live = useTask(project, id);
  const statuses = useStatuses(project).data ?? [];
  const allRuns = useRuns();
  const { busy, setStatus, start } = useTaskActions();

  const task = live.data;
  const runs = useMemo(
    () => runsOf(allRuns.data ?? [], project, id),
    [allRuns.data, project, id]
  );

  const refresh = () => {
    void live.refresh();
    void allRuns.refresh();
  };

  const status = task === undefined ? '' : textField(task.fields, 'status');
  const priority = task === undefined ? '' : textField(task.fields, 'priority');
  const body = task === undefined ? '' : textField(task.fields, 'body').trim();

  const move = () =>
    pickStatus(statuses, status, (next) => {
      void setStatus(project, id, next).then(() => live.refresh());
    });

  const startRun = () =>
    void start(project, id).then((run) => {
      if (run !== null)
        router.push({ pathname: '/run/[id]', params: { id: run.id } });
    });

  return (
    <ScrollView
      refreshControl={
        <RefreshControl refreshing={live.refreshing} onRefresh={refresh} />
      }
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <Stack.Screen
        options={{ title: task === undefined ? 'Task' : (task.key ?? 'Task') }}
      />
      <ConnectionNotice />
      {task === undefined ? (
        live.error === null ? null : <Empty>{live.error}</Empty>
      ) : (
        <>
          <Card>
            <TitleRow
              title={textField(task.fields, 'title') || taskName(task)}
              right={<Chip {...statusChip(status, statuses)} />}
            />
            {priority === '' || priority === 'none' ? null : (
              <Meta>{`${priority} priority`}</Meta>
            )}
            <Row>
              {canStart(status, statuses, runs) ? (
                <Button
                  label={busy ? 'Starting…' : 'Start'}
                  tone="primary"
                  disabled={busy}
                  onPress={startRun}
                />
              ) : null}
              <Button
                label="Move"
                disabled={busy || statuses.length === 0}
                onPress={move}
              />
            </Row>
          </Card>
          {body === '' ? null : (
            <Card>
              <Markdown
                text={
                  body.length > BODY_CHARS
                    ? `${body.slice(0, BODY_CHARS)}\n\n… the rest is on your Mac`
                    : body
                }
              />
            </Card>
          )}
          {runs.length === 0 ? null : (
            <>
              <SectionLabel>Runs</SectionLabel>
              {runs.map((run) => (
                <Pressable
                  key={run.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: '/run/[id]',
                      params: { id: run.id },
                    })
                  }
                >
                  <Card>
                    <TitleRow
                      title={stateText(run)}
                      right={<Chip {...runStatus(run)} />}
                    />
                    <Meta>{`${run.agent} · ${agoMs(run.updatedAtMs)}`}</Meta>
                  </Card>
                </Pressable>
              ))}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
