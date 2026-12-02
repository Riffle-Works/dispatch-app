import * as Haptics from 'expo-haptics';
import { useNavigation } from 'expo-router';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { Waiting } from '../../src/core';
import type { ThreadItem } from '../../src/overseer';
import { font, radius, size, useColours } from '../../src/theme';
import {
  Body,
  Button,
  Card,
  ConnectionNotice,
  Empty,
  Meta,
  Row,
  TitleRow,
} from '../../src/ui';
import { useOverseer } from '../../src/useOverseer';

// The Overseer on the phone: the core's newest open conversation, its lines
// as rows (src/overseer.ts), and a box to type in. What the Overseer wants
// to do or run that waits on the person is a native card answered here;
// its replies appear as the core records them. Dictation is the keyboard's
// own microphone.

/** Words for the choices an Overseer's ask offers. */
const CHOICE: Record<string, string> = {
  approve: 'Allow',
  allow: 'Allow',
  confirm: 'Confirm',
  deny: 'Deny',
  cancel: 'Cancel',
};

function Line({
  item,
  deciding,
  decide,
}: {
  item: ThreadItem;
  deciding: string | null;
  decide: (item: Waiting, choice: string) => void;
}) {
  const c = useColours();
  switch (item.kind) {
    case 'message':
      return item.role === 'user' ? (
        <View style={[s.bubble, { backgroundColor: c.surface3 }]}>
          <Text style={[s.text, { color: c.text }]}>{item.text}</Text>
        </View>
      ) : (
        <Text style={[s.text, s.say, { color: c.text }]}>{item.text}</Text>
      );
    case 'narration':
      return (
        <Text style={[s.text, s.say, { color: c.text2 }]}>{item.text}</Text>
      );
    case 'tool':
      return (
        <Text numberOfLines={2} style={[s.tool, { color: c.text3 }]}>
          › {item.text}
        </Text>
      );
    case 'confirm': {
      const busy = deciding === item.item.item;
      const asked = item.item.asked?.text ?? item.item.todo;
      return (
        <Card tone="amber">
          <TitleRow
            title={
              item.tool === null
                ? 'The Overseer wants to'
                : `Allow ${item.tool}?`
            }
            right={null}
          />
          <Body mono={item.tool !== null} lines={6}>
            {asked}
          </Body>
          <Row>
            {item.item.choices.map((choice) => (
              <Button
                key={choice}
                label={CHOICE[choice] ?? choice}
                tone={
                  choice === 'deny' || choice === 'cancel'
                    ? 'danger'
                    : 'primary'
                }
                disabled={deciding !== null}
                onPress={() => decide(item.item, choice)}
              />
            ))}
            {busy ? <ActivityIndicator /> : null}
          </Row>
        </Card>
      );
    }
    case 'pending':
      return (
        <View style={s.working}>
          <ActivityIndicator size="small" color={c.blue} />
          <Text style={[s.meta, { color: c.text3 }]}>Working…</Text>
        </View>
      );
    case 'failed':
      return <Text style={[s.meta, { color: c.red }]}>{item.error}</Text>;
    case 'notice':
      return (
        <View style={s.notice}>
          <View style={[s.rule, { backgroundColor: c.border }]} />
          <Text style={[s.meta, { color: c.text3 }]}>{item.text}</Text>
          <View style={[s.rule, { backgroundColor: c.border }]} />
        </View>
      );
  }
}

export default function Overseer() {
  const view = useOverseer();
  const c = useColours();
  const navigation = useNavigation();
  const fail = (err: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setError(err instanceof Error ? err.message : String(err));
  };
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ThreadItem>>(null);
  const rows = view.rows;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        view.conversation === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            onPress={() => void view.startOver().catch(fail)}
            style={{ paddingHorizontal: 16 }}
          >
            <Text style={{ color: c.accentInk, fontFamily: font.medium }}>
              New
            </Text>
          </Pressable>
        ),
    });
  }, [navigation, view.conversation, view.startOver, c.accentInk]);

  const send = async () => {
    const line = text.trim();
    if (line === '') return;
    setSending(true);
    setError(null);
    try {
      await view.send(line);
      setText('');
    } catch (err) {
      fail(err);
    } finally {
      setSending(false);
    }
  };

  const decide = (item: Waiting, choice: string) => {
    setError(null);
    view
      .decide(item, choice)
      .then(
        () =>
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success
          ),
        fail
      );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={100}
    >
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={<ConnectionNotice />}
        renderItem={({ item }) => (
          <View style={s.row}>
            <Line item={item} deciding={view.deciding} decide={decide} />
          </View>
        )}
        ListEmptyComponent={
          view.loaded ? (
            <Empty>
              {view.error ??
                'Ask the Overseer anything: what is stuck, what landed, what to start next.'}
            </Empty>
          ) : (
            <ActivityIndicator style={{ marginTop: 48 }} />
          )
        }
        onContentSizeChange={() =>
          list.current?.scrollToEnd({ animated: true })
        }
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingBottom: 12 }}
      />
      {error === null ? null : (
        <Text style={[s.meta, s.error, { color: c.red }]}>{error}</Text>
      )}
      <View
        style={[
          s.composer,
          { backgroundColor: c.surface, borderColor: c.borderStrong },
        ]}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={
            view.conversation === undefined
              ? 'Ask the Overseer…'
              : 'Reply to the Overseer…'
          }
          placeholderTextColor={c.text4}
          multiline
          style={[s.input, { color: c.text }]}
        />
        {
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={sending || text.trim() === ''}
            onPress={() => void send()}
            style={[
              s.send,
              {
                backgroundColor: c.accent,
                opacity: sending || text.trim() === '' ? 0.4 : 1,
              },
            ]}
          >
            <Text style={[s.sendGlyph, { color: c.onAccent }]}>↑</Text>
          </Pressable>
        }
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  row: { marginTop: 10 },
  text: { fontFamily: font.regular, fontSize: size.body, lineHeight: 22 },
  say: { marginHorizontal: 16 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    marginHorizontal: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderBottomRightRadius: 4,
  },
  tool: {
    fontFamily: font.mono,
    fontSize: size.mono,
    marginHorizontal: 16,
  },
  meta: {
    fontFamily: font.regular,
    fontSize: size.small,
    marginHorizontal: 16,
  },
  working: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
  },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  error: { marginBottom: 6 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 10,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: radius.xl * 2,
  },
  input: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: size.body,
    maxHeight: 120,
    paddingTop: 8,
    paddingBottom: 8,
  },
  send: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendGlyph: { fontFamily: font.semibold, fontSize: 18 },
});
