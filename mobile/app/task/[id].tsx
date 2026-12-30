import { router, Stack, useLocalSearchParams } from 'expo-router';
import Folder from 'lucide-react-native/icons/folder';
import SignalHigh from 'lucide-react-native/icons/signal-high';
import { useMemo } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { runGlyph, since, taskGlyph } from '../../src/glyph';
import { Markdown } from '../../src/markdownView';
import { useProjects, useRuns } from '../../src/queries';
import { stateText } from '../../src/runs';
import { pickStatus } from '../../src/statusPicker';
import { statusLabel } from '../../src/statuses';
import { useTaskActions } from '../../src/taskActions';
import { useStatuses, useTask } from '../../src/taskQueries';
import { canStart, isWork, runsOf, taskName, textField } from '../../src/tasks';
import { space } from '../../src/theme';
import {
  Button,
  ConnectionNotice,
  DetailTitle,
  Empty,
  Group,
  GroupRow,
  Pill,
  Pills,
  StatusGlyph,
} from '../../src/ui';

// One task, as Linear draws an issue: its key over its title, its
// properties as pills (tap the status to move it), Start, what it asks for,
// then its runs. Start sends an agent and opens the run.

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
  const projectName = useProjects().data?.find((p) => p.id === project)?.name;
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
      <Stack.Screen options={{ title: '' }} />
      <ConnectionNotice />
      {task === undefined ? (
        live.error === null ? null : <Empty>{live.error}</Empty>
      ) : (
        <>
          <DetailTitle
            eyebrow={task.key ?? null}
            title={textField(task.fields, 'title') || taskName(task)}
          />
          <Pills>
            <Pill
              glyph={taskGlyph(status, statuses)}
              label={statusLabel(status) || 'No status'}
              disabled={busy || statuses.length === 0}
              onPress={move}
            />
            {priority === '' || priority === 'none' ? null : (
              <Pill Icon={SignalHigh} label={statusLabel(priority)} />
            )}
            {projectName === undefined ? null : (
              <Pill Icon={Folder} label={projectName} />
            )}
          </Pills>
          {isWork(task) && canStart(status, statuses, runs) ? (
            <View style={{ marginHorizontal: space.gutter, marginTop: 16 }}>
              <Button
                label={busy ? 'Starting…' : 'Start'}
                variant="primary"
                size="large"
                disabled={busy}
                onPress={startRun}
              />
            </View>
          ) : null}
          {body === '' ? null : (
            <View style={{ marginTop: 20, marginHorizontal: 4 }}>
              <Markdown
                text={
                  body.length > BODY_CHARS
                    ? `${body.slice(0, BODY_CHARS)}\n\n… the rest is on your Mac`
                    : body
                }
              />
            </View>
          )}
          {runs.length === 0 ? null : (
            <Group title="Runs">
              {runs.map((run) => (
                <GroupRow
                  key={run.id}
                  leading={<StatusGlyph kind={runGlyph(run.state)} />}
                  label={stateText(run)}
                  value={`${run.agent} · ${since(run.updatedAtMs)}`}
                  onPress={() =>
                    router.push({
                      pathname: '/run/[id]',
                      params: { id: run.id },
                    })
                  }
                />
              ))}
            </Group>
          )}
        </>
      )}
    </ScrollView>
  );
}
