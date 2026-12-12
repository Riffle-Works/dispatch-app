import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  type ListRenderItem,
  RefreshControl,
  TextInput,
} from 'react-native';

import { store } from '../../src/cache';
import type { Attention, Waiting } from '../../src/core';
import { type Answer, decisionCard } from '../../src/decisions';
import { useStoreKey } from '../../src/live';
import { useMark, useRenderCount } from '../../src/perf';
import { useAttention } from '../../src/queries';
import { useRemote } from '../../src/remote';
import { radius, useColours } from '../../src/theme';
import {
  agoMs,
  Body,
  Button,
  Card,
  ConnectionNotice,
  Empty,
  Meta,
  Row,
  styles,
  TitleRow,
} from '../../src/ui';

// Everything waiting on this person, as the core lists it: a tool call to
// approve, a question, a change the Overseer proposed, a run ready to merge
// or failed. Each answer goes to `overseer.answer`, the same call the
// Overseer makes. What each card shows and sends comes from
// src/decisions.ts.

type AnswerFn = (item: Waiting, reply: Answer) => Promise<void>;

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

  return (
    <Card tone="amber">
      <TitleRow title={card.title} right={<Meta>{agoMs(item.atMs)}</Meta>} />
      {card.body === '' ? null : <Body>{card.body}</Body>}
      {card.code === null ? null : <Body mono>{card.code}</Body>}
      {card.actions.length === 0 ? null : (
        <Row>
          {card.actions.map((action) => (
            <Button
              key={action.label}
              label={action.label}
              tone={action.tone}
              disabled={busy}
              onPress={() => void send(action.answer)}
            />
          ))}
        </Row>
      )}
      {card.freeText ? (
        <>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Answer in your own words"
            placeholderTextColor={c.text4}
            multiline
            style={[
              styles.body,
              {
                color: c.text,
                backgroundColor: c.surface,
                borderColor: c.controlBorder,
                borderWidth: 1,
                borderRadius: radius.lg,
                padding: 10,
                minHeight: 44,
              },
            ]}
          />
          <Row>
            <Button
              label="Send"
              tone="primary"
              disabled={busy || text.trim() === ''}
              onPress={() => void send({ choice: 'reply', body: text.trim() })}
            />
          </Row>
        </>
      ) : null}
      {error === null ? null : <Body>{error}</Body>}
      {card.runId === null ? null : (
        <Row>
          <Button
            label="Open run"
            onPress={() => {
              const id = card.runId;
              if (id !== null)
                router.push({ pathname: '/run/[id]', params: { id } });
            }}
          />
        </Row>
      )}
    </Card>
  );
});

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
    <FlatList
      data={items}
      keyExtractor={itemKey}
      ListHeaderComponent={<ConnectionNotice />}
      renderItem={renderItem}
      ListEmptyComponent={
        live.data === undefined ? undefined : (
          <Empty>
            {live.error ??
              'Nothing needs you. Agents will ask here when they do.'}
          </Empty>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
