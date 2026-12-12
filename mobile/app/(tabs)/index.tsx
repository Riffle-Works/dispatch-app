import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, TextInput } from 'react-native';

import type { Waiting } from '../../src/core';
import {
  type Answer,
  ATTENTION_EVENTS,
  decisionCard,
} from '../../src/decisions';
import { useLive } from '../../src/live';
import { useMark, useRenderCount } from '../../src/perf';
import { useRemote } from '../../src/remote';
import type { CoreClient } from '../../src/rpc';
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

const load = (client: CoreClient) =>
  client
    .call('overseer.attention', {})
    .then((r) => r.items.slice().sort((a, b) => b.atMs - a.atMs));

function Decision({
  item,
  answer,
}: {
  item: Waiting;
  answer: (item: Waiting, reply: Answer) => Promise<void>;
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
}

export default function NeedsYou() {
  const { client } = useRemote();
  const live = useLive(load, ATTENTION_EVENTS);
  const items = live.data ?? [];
  useMark('needs-you', live.data !== undefined);

  const answer = async (item: Waiting, reply: Answer) => {
    if (client === null) throw new Error('Not connected');
    await client.call('overseer.answer', {
      item: item.item,
      choice: reply.choice,
      ...(reply.body === undefined ? {} : { body: reply.body }),
    });
    await live.refresh();
  };

  return (
    <FlatList
      data={items}
      keyExtractor={(w) => `${w.kind}:${w.item}`}
      ListHeaderComponent={<ConnectionNotice />}
      renderItem={({ item }) => <Decision item={item} answer={answer} />}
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
          refreshing={live.loading}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}
