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
import { since, waitingGlyph } from '../../src/glyph';
import { useStoreKey } from '../../src/live';
import { useMark, useRenderCount } from '../../src/perf';
import { useAttention } from '../../src/queries';
import { useRemote } from '../../src/remote';
import { font, radius, size, useColours } from '../../src/theme';
import {
  Body,
  Button,
  Card,
  ConnectionNotice,
  Empty,
  IconButton,
  ScreenHeader,
  Stacked,
  StatusGlyph,
  styles,
  TabScreen,
} from '../../src/ui';

// Everything waiting on this person, as the core lists it: a tool call to
// approve, a question, a change the Overseer proposed, a run ready to merge
// or failed. Each answer goes to `overseer.answer`, the same call the
// Overseer makes. What each card shows and sends comes from
// src/decisions.ts.

type AnswerFn = (item: Waiting, reply: Answer) => Promise<void>;

/** The small word over a decision: what kind of ask it is. */
const EYEBROW: Record<DecisionCard['kind'], string> = {
  approval: 'Approval',
  action: 'Overseer',
  question: 'Question',
  run: 'Run',
};

const Decision = memo(function Decision({
  item,
  answer,
}: {
  item: Waiting;
  answer: AnswerFn;
}) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const c = useColours();
  useRenderCount('decision');
  const card = decisionCard(item);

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
        <StatusGlyph kind={waitingGlyph(item.kind)} size={14} />
        <Text style={[s.eyebrow, { color: c.text3 }]}>
          {EYEBROW[card.kind]}
        </Text>
        <Text style={[s.eyebrow, { color: c.text4 }]}>{since(item.atMs)}</Text>
      </View>
      <Text style={[s.question, { color: c.text }]}>{card.title}</Text>
      {card.body === '' ? null : <Body>{card.body}</Body>}
      {card.code === null ? null : <Body mono>{card.code}</Body>}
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
      {primary.length + plain.length === 0 && !card.freeText ? null : (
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
        </Stacked>
      )}
      {runId === null && danger.length === 0 ? null : (
        <View style={s.foot}>
          {runId === null ? (
            <View />
          ) : (
            <Button
              label="Open run"
              size="small"
              onPress={() =>
                router.push({ pathname: '/run/[id]', params: { id: runId } })
              }
            />
          )}
          <View style={s.quiet}>
            {danger.map((action) => (
              <Button
                key={action.label}
                label={action.label}
                variant="destructive"
                size="small"
                disabled={busy}
                onPress={() => void send(action.answer)}
              />
            ))}
          </View>
        </View>
      )}
    </Card>
  );
});

const openMac = () => router.push('/mac');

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
    ({ item }) => <Decision item={item} answer={answer} />,
    [answer]
  );

  return (
    <TabScreen>
      <FlatList
        data={items}
        keyExtractor={itemKey}
        ListHeaderComponent={
          <>
            <ScreenHeader
              title="Needs you"
              right={<IconButton Icon={Laptop} label="Mac" onPress={openMac} />}
            />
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
        contentContainerStyle={{ paddingBottom: 32 }}
      />
    </TabScreen>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  eyebrow: { fontFamily: font.medium, fontSize: size.small },
  question: {
    fontFamily: font.semibold,
    fontSize: size.heading + 1,
    lineHeight: 24,
    letterSpacing: -0.2,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quiet: { flexDirection: 'row', gap: 4 },
});
