import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import Laptop from 'lucide-react-native/icons/laptop';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  type ListRenderItem,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { store } from '../../src/cache';
import type { Attention, Waiting } from '../../src/core';
import {
  type Answer,
  type DecisionCard,
  decisionCard,
} from '../../src/decisions';
import { since } from '../../src/glyph';
import { useStoreKey } from '../../src/live';
import { useMark, useRenderCount } from '../../src/perf';
import { useAttention, useRuns, useTaskTitles } from '../../src/queries';
import { useRemote } from '../../src/remote';
import { securityIssues } from '../../src/runs';
import { font, leading, radius, size, useColours } from '../../src/theme';
import { titleKey } from '../../src/titles';
import {
  Button,
  Card,
  ConnectionNotice,
  Empty,
  ScreenHeader,
  Stacked,
  styles,
  TabScreen,
  useTabClearance,
} from '../../src/ui';

// Everything waiting on this person, as the core lists it: a tool call to
// approve, a question, a change the Overseer proposed, a run ready to merge
// or failed. Each answer goes to `overseer.answer`, the same call the
// Overseer makes. What each card shows and sends comes from
// src/decisions.ts.

type AnswerFn = (item: Waiting, reply: Answer) => Promise<void>;

/** The small uppercase word over a decision: what kind of ask it is. */
const EYEBROW: Record<DecisionCard['kind'], string> = {
  approval: 'Approval',
  action: 'Overseer',
  question: 'Question',
  run: 'Run',
  connection: 'Teammate',
};

const Decision = memo(function Decision({
  item,
  taskTitle,
  issues,
  answer,
}: {
  item: Waiting;
  taskTitle: string | null;
  /** A security item's high findings, counted from its run. */
  issues: number;
  answer: AnswerFn;
}) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const c = useColours();
  useRenderCount('decision');
  const card = decisionCard(item, taskTitle, issues);
  const cut = card.code !== null && !whole && isLong(card.code);

  const send = async (reply: Answer) => {
    setBusy(true);
    setError(null);
    try {
      await answer(item, reply);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const primary = card.actions.filter((a) => a.tone === 'primary');
  const plain = card.actions.filter((a) => a.tone === 'plain');
  const danger = card.actions.filter((a) => a.tone === 'danger');
  const runId = card.runId;

  return (
    <Card>
      <View style={s.head}>
        <Text style={[s.eyebrow, { color: c.text3 }]}>
          {EYEBROW[card.kind].toUpperCase()}
        </Text>
        <Text style={[s.when, { color: c.text4 }]}>{since(item.atMs)}</Text>
      </View>
      <Text style={[s.question, { color: c.text }]}>{card.title}</Text>
      {card.body === '' ? null : (
        <Text numberOfLines={4} style={[s.body, { color: c.text2 }]}>
          {card.body}
        </Text>
      )}
      {card.code === null ? null : (
        <Text
          {...(cut ? { numberOfLines: 4 } : {})}
          style={[
            s.code,
            {
              color: c.text2,
              backgroundColor: c.sunken,
              borderColor: c.divider,
            },
          ]}
        >
          {card.code}
        </Text>
      )}
      {cut ? (
        <Button
          label="Show all"
          size="small"
          onPress={() => setWhole(true)}
        />
      ) : null}
      {card.freeText ? (
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Answer in your own words"
          placeholderTextColor={c.text4}
          multiline
          style={[
            styles.body,
            s.input,
            {
              color: c.text,
              backgroundColor: c.sunken,
              borderColor: c.controlBorder,
            },
          ]}
        />
      ) : null}
      {error === null ? null : (
        <Text style={[styles.meta, { color: c.red }]}>{error}</Text>
      )}
      {card.actions.length === 0 && !card.freeText ? null : (
        <Stacked>
          {primary.map((action) => (
            <Button
              key={action.label}
              label={action.label}
              variant="primary"
              size="large"
              disabled={busy}
              onPress={() => void send(action.answer)}
            />
          ))}
          {card.freeText ? (
            <Button
              label="Send"
              variant="primary"
              size="large"
              disabled={busy || text.trim() === ''}
              onPress={() => void send({ choice: 'reply', body: text.trim() })}
            />
          ) : null}
          {plain.map((action) => (
            <Button
              key={action.label}
              label={action.label}
              size="large"
              disabled={busy}
              onPress={() => void send(action.answer)}
            />
          ))}
          {danger.map((action) => (
            <Button
              key={action.label}
              label={action.label}
              variant="destructive"
              size="large"
              disabled={busy}
              onPress={() => void send(action.answer)}
            />
          ))}
        </Stacked>
      )}
      {runId === null ? null : (
        <View style={s.foot}>
          <Button
            label="Open run"
            variant="link"
            size="small"
            onPress={() =>
              router.push({ pathname: '/run/[id]', params: { id: runId } })
            }
          />
        </View>
      )}
    </Card>
  );
});

/** Whether a command is too long for the card's four lines: then it shows
 *  cut, with Show all, so nothing past the cut goes unseen. */
const isLong = (code: string) =>
  code.split('\n').length > 4 || code.length > 160;

const openMac = () => router.push('/mac');
const MAC = [{ Icon: Laptop, label: 'Mac', onPress: openMac }];

const itemKey = (w: Waiting) => `${w.kind}:${w.item}`;

export default function NeedsYou() {
  const { client } = useRemote();
  const live = useAttention();
  const key = useStoreKey('attention');
  const items = useMemo(
    () => live.data?.items.slice().sort((a, b) => b.atMs - a.atMs) ?? [],
    [live.data]
  );
  useMark('needs-you', live.data !== undefined);
  const clearance = useTabClearance();
  // The tasks the cards are about, by title: the core's own lines name ids.
  const refs = useMemo(
    () =>
      items.flatMap((w) =>
        typeof w.project === 'string' && typeof w.task === 'string'
          ? [{ project: w.project, task: w.task }]
          : []
      ),
    [items]
  );
  const titles = useTaskTitles(refs);
  // Each flagged run's security issues, for its card's count.
  const runs = useRuns();
  const issues = useMemo(
    () =>
      new Map(
        (runs.data ?? []).flatMap((r) => {
          const n = securityIssues(r);
          return n > 0 ? [[r.id, n] as const] : [];
        })
      ),
    [runs.data]
  );

  // An answered card leaves the list at once; the read the core's events
  // set off confirms it.
  const answer = useCallback<AnswerFn>(
    async (item, reply) => {
      if (client === null) throw new Error('Not connected');
      await client.call('overseer.answer', {
        item: item.item,
        choice: reply.choice,
        ...(reply.body === undefined ? {} : { body: reply.body }),
      });
      store.update<Attention>(key, (a) => ({
        ...a,
        items: a.items.filter((w) => w.item !== item.item),
      }));
    },
    [client, key]
  );
  const renderItem = useCallback<ListRenderItem<Waiting>>(
    ({ item }) => (
      <Decision
        item={item}
        taskTitle={
          typeof item.project === 'string' && typeof item.task === 'string'
            ? (titles?.[titleKey(item.project, item.task)] ?? null)
            : null
        }
        issues={item.kind === 'security' ? (issues.get(item.run ?? '') ?? 0) : 0}
        answer={answer}
      />
    ),
    [answer, titles, issues]
  );

  return (
    <TabScreen>
      <FlatList
        data={items}
        keyExtractor={itemKey}
        ListHeaderComponent={
          <>
            <ScreenHeader title="Needs you" actions={MAC} />
            <ConnectionNotice />
          </>
        }
        renderItem={renderItem}
        ListEmptyComponent={
          live.data === undefined ? undefined : (
            <Empty>{live.error ?? 'Nothing needs you.'}</Empty>
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={live.refreshing}
            onRefresh={() => void live.refresh()}
          />
        }
        contentContainerStyle={{ paddingBottom: clearance }}
      />
    </TabScreen>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: size.caption,
    lineHeight: leading.caption,
    letterSpacing: 0.8,
  },
  when: {
    fontFamily: font.regular,
    fontSize: size.caption,
    lineHeight: leading.caption,
  },
  question: {
    fontFamily: font.semibold,
    fontSize: size.heading,
    lineHeight: leading.heading,
    letterSpacing: -0.2,
  },
  body: {
    fontFamily: font.regular,
    fontSize: size.callout,
    lineHeight: leading.callout,
  },
  code: {
    fontFamily: font.mono,
    fontSize: size.mono,
    lineHeight: leading.mono,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    overflow: 'hidden',
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
  },
  foot: { alignItems: 'center', marginTop: -4, marginBottom: -6 },
});
