import * as Haptics from 'expo-haptics';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import Bot from 'lucide-react-native/icons/bot';
import FileText from 'lucide-react-native/icons/file-text';
import GitPullRequest from 'lucide-react-native/icons/git-pull-request';
import {
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { store } from '../../src/cache';
import type { Diff, LogEntry, Run } from '../../src/core';
import { runGlyph } from '../../src/glyph';
import { useLive, useStored, useStoreKey } from '../../src/live';
import { plainLinks } from '../../src/links.gen';
import { useMark } from '../../src/perf';
import { useTitled } from '../../src/queries';
import { useRemote } from '../../src/remote';
import type { CoreClient } from '../../src/rpc';
import {
  awaitsReview,
  canMerge,
  canStop,
  runStatus,
  stateText,
} from '../../src/runs';
import { font, size, space, useColours } from '../../src/theme';
import {
  Body,
  Button,
  ConnectionNotice,
  DetailTitle,
  Empty,
  Group,
  GroupRow,
  Pill,
  Pills,
  Row,
  SectionLabel,
  StatusGlyph,
} from '../../src/ui';

// One run: where it stands, its log as it happens, and the actions a phone
// can take on it: stop while live; merge, send back or ask for a review once
// it is done working.

const LOG_LINES = 80;
const DIFF_CHARS = 20_000;

/** Whether a run in this state has a diff worth showing. */
const showsDiff = (run: Run) => awaitsReview(run) || run.state === 'landed';

/** One log line, as the run's activity reads at a glance. */
function line(entry: LogEntry): string | null {
  const text = plainLinks(entry.text.trim());
  if (text === '') return null;
  switch (entry.kind) {
    case 'assistant':
    case 'text':
      return text;
    case 'tool':
      return `› ${text.slice(0, 160)}`;
    case 'error':
      return `  failed: ${text.slice(0, 200)}`;
    default:
      return `· ${text}`;
  }
}

/** One diff line as a patch writes it. */
function diffLine(line: { kind: string; text: string }): string {
  const mark = line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' ';
  return `${mark}${line.text}`;
}

/** A diff as the text a phone shows: each file's hunks, cut short. */
function patchText(diff: Diff): string {
  const text = diff.files
    .flatMap((f) => [
      `--- ${f.oldPath ?? f.path}`,
      `+++ ${f.path}`,
      ...f.hunks.flatMap((h) => [h.header, ...h.lines.map(diffLine)]),
    ])
    .join('\n');
  return text.length > DIFF_CHARS || diff.truncated
    ? `${text.slice(0, DIFF_CHARS)}\n… the rest is on your Mac`
    : text;
}

/** The run's log: what it said so far, then each entry the core sends. */
function useRunLog(id: string): string[] {
  const { client, status, missed, subscribe } = useRemote();
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const ready = status.kind === 'ready';
  useEffect(() => {
    if (client === null || !ready) return;
    let live = true;
    void client
      .call('run.log', { run: id })
      .then((r) => {
        if (live) setEntries(r.entries);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [client, ready, missed, id]);
  useEffect(
    () =>
      subscribe((event) => {
        if (event.type !== 'run.entry' || event.run !== (id as unknown)) return;
        const entry = event.entry as LogEntry | undefined;
        if (entry === undefined) return;
        setEntries((now) =>
          entry.n !== undefined && now.some((e) => e.n === entry.n)
            ? now
            : [...now, entry]
        );
      }),
    [subscribe, id]
  );
  return entries
    .map(line)
    .filter((l): l is string => l !== null)
    .slice(-LOG_LINES);
}

/** A file's +/- counts in green and red, as a Changes row ends. */
function Counts({ add, del }: { add: number; del: number }) {
  const c = useColours();
  return (
    <Text style={s.counts}>
      <Text style={{ color: c.green }}>{`+${add}`}</Text>
      <Text style={{ color: c.red }}>{` −${del}`}</Text>
    </Text>
  );
}

export default function RunScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ink = useColours();
  const { client } = useRemote();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The runs list already has this run: draw it at once, then read it fresh.
  const listed = useStored<Run[]>('runs')?.find((r) => r.id === id);
  const runKey = useStoreKey(`run:${id}`);
  const live = useLive<Run>(
    `run:${id}`,
    (c) => c.call('run.get', { run: id }),
    ['run.changed'],
    {
      when: (event) => event.run?.id === id,
      apply: (_, event) => event.run,
    }
  );
  const fresh = live.data ?? listed;
  const freshRef = useRef(fresh);
  freshRef.current = fresh;
  // The diff is read beside the run, never after it: git on the Mac is the
  // slowest read here, and the rest of the screen does not wait for it.
  const diffLive = useLive<Diff | null>(
    `diff:${id}`,
    async (c) => {
      const run = freshRef.current ?? (await c.call('run.get', { run: id }));
      return showsDiff(run)
        ? await c.call('run.diff', { run: id }).catch(() => null)
        : null;
    },
    ['run.changed'],
    { when: (event) => event.run?.id === id }
  );
  const one = useMemo(
    () => (fresh === undefined ? undefined : [fresh]),
    [fresh]
  );
  const run = useTitled(one)[0];
  const log = useRunLog(id);
  useMark(`run-shown:${id}`, run !== undefined);

  const act = async (what: (c: CoreClient) => Promise<unknown>) => {
    if (client === null) return;
    setBusy(true);
    setError(null);
    try {
      const next = await what(client);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Each action answers with the run as it now is.
      if (next !== null && typeof next === 'object' && 'state' in next)
        store.set(runKey, next as Run);
      else await live.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const confirm = (title: string, verb: string, run: () => void) =>
    Alert.alert(title, undefined, [
      { text: 'Not now', style: 'cancel' },
      { text: verb, style: 'destructive', onPress: run },
    ]);

  const sendBack = (runId: string) =>
    Alert.prompt(
      'Send it back',
      'What should the agent fix?',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Send back',
          onPress: (why?: string) => {
            const reason = why?.trim() ?? '';
            if (reason !== '')
              void act((c) =>
                c.call('run.sendBack', { run: runId, why: reason })
              );
          },
        },
      ],
      'plain-text'
    );

  const diff = diffLive.data ?? null;
  const failed = (run?.checks ?? []).filter((check) => !check.ok);

  return (
    <ScrollView
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => {
            void live.refresh();
            void diffLive.refresh();
          }}
        />
      }
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <Stack.Screen options={{ title: '' }} />
      <ConnectionNotice />
      {run === undefined ? (
        live.error === null ? null : <Empty>{live.error}</Empty>
      ) : (
        <>
          <DetailTitle eyebrow={run.projectName} title={run.title} />
          <Pills>
            <Pill glyph={runGlyph(run.state)} label={runStatus(run).label} />
            <Pill Icon={Bot} label={run.agent} />
            {run.pr === undefined || run.pr === null ? null : (
              <Pill
                Icon={GitPullRequest}
                label={`#${run.pr.number}`}
                onPress={() => {
                  const url = run.pr?.url;
                  if (url !== undefined && url.startsWith('https://'))
                    void Linking.openURL(url);
                }}
              />
            )}
          </Pills>
          <View style={s.section}>
            <Text style={[s.state, { color: ink.text2 }]}>
              {stateText(run)}
            </Text>
            {error === null ? null : (
              <Text style={[s.state, { color: ink.red }]}>{error}</Text>
            )}
            <Row>
              {canMerge(run) ? (
                <Button
                  label="Merge"
                  variant="primary"
                  disabled={busy}
                  onPress={() =>
                    confirm(
                      'Merge this run?',
                      'Merge',
                      () =>
                        void act((c) => c.call('run.merge', { run: run.id }))
                    )
                  }
                />
              ) : null}
              {canMerge(run) ? (
                <Button
                  label="Review"
                  disabled={busy}
                  onPress={() =>
                    void act((c) => c.call('run.review', { run: run.id }))
                  }
                />
              ) : null}
              {awaitsReview(run) ? (
                <Button
                  label="Send back"
                  disabled={busy}
                  onPress={() => sendBack(run.id)}
                />
              ) : null}
              {canStop(run) ? (
                <Button
                  label="Stop run"
                  variant="destructive"
                  disabled={busy}
                  onPress={() =>
                    confirm(
                      'Stop this run?',
                      'Stop run',
                      () => void act((c) => c.call('run.stop', { run: run.id }))
                    )
                  }
                />
              ) : null}
            </Row>
          </View>
          {failed.length === 0 ? null : (
            <Group title="Checks">
              {failed.map((check) => (
                <GroupRow
                  key={check.name}
                  leading={<StatusGlyph kind="failed" />}
                  label={check.name}
                />
              ))}
            </Group>
          )}
          {diff === null ? null : (
            <Group
              title={`Changes ${diff.files.length}`}
              right={
                <Counts
                  add={diff.files.reduce((n, f) => n + f.additions, 0)}
                  del={diff.files.reduce((n, f) => n + f.deletions, 0)}
                />
              }
            >
              {diff.files.map((f) => (
                <GroupRow
                  key={f.path}
                  leading={
                    <FileText color={ink.text3} size={17} strokeWidth={1.6} />
                  }
                  label={f.path}
                  right={<Counts add={f.additions} del={f.deletions} />}
                />
              ))}
            </Group>
          )}
          {diff === null ? null : (
            <>
              <SectionLabel>Diff</SectionLabel>
              <View style={s.block}>
                <Body mono>{patchText(diff)}</Body>
              </View>
            </>
          )}
          <SectionLabel>Log</SectionLabel>
          <View style={s.block}>
            <Body mono>
              {log.length === 0 ? 'Nothing logged yet.' : log.join('\n')}
            </Body>
          </View>
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  section: { marginHorizontal: space.gutter + 4, marginTop: 18, gap: 14 },
  state: { fontFamily: font.regular, fontSize: size.body, lineHeight: 23 },
  counts: { fontFamily: font.mono, fontSize: size.mono + 0.5 },
  block: { marginHorizontal: space.gutter, marginTop: 6 },
});
