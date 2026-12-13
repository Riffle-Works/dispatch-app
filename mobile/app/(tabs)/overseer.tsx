import * as Haptics from 'expo-haptics';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import SquarePen from 'lucide-react-native/icons/square-pen';
import { useRef, useState } from 'react';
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
  IconButton,
  ScreenHeader,
  Stacked,
  StatusGlyph,
  TabScreen,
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
        <View style={[s.bubble, { backgroundColor: c.accentSoft }]}>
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
      const deny = (choice: string) =>
        choice === 'deny' || choice === 'cancel';
      const yes = item.item.choices.filter((choice) => !deny(choice));
      const no = item.item.choices.filter(deny);
      return (
        <Card>
          <View style={s.confirmHead}>
            <StatusGlyph kind="waiting" size={14} />
            <Text style={[s.meta, s.flat, { color: c.text3 }]}>
              {item.tool === null ? 'The Overseer wants to' : 'Approval'}
            </Text>
            {busy ? <ActivityIndicator size="small" /> : null}
          </View>
          {item.tool === null ? (
            <Body>{asked}</Body>
          ) : (
            <>
              <Text style={[s.question, { color: c.text }]}>
                {`Allow ${item.tool}?`}
              </Text>
              <Body mono>{asked}</Body>
            </>
          )}
          <Stacked>
            {yes.map((choice, i) => (
              <Button
                key={choice}
                label={CHOICE[choice] ?? choice}
                variant={i === 0 ? 'primary' : 'secondary'}
                size="large"
                disabled={deciding !== null}
                onPress={() => decide(item.item, choice)}
              />
            ))}
          </Stacked>
          {no.length === 0 ? null : (
            <View style={s.quiet}>
              {no.map((choice) => (
                <Button
                  key={choice}
                  label={CHOICE[choice] ?? choice}
                  variant="destructive"
                  size="small"
                  disabled={deciding !== null}
                  onPress={() => decide(item.item, choice)}
                />
              ))}
            </View>
          )}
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
  const fail = (err: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setError(err instanceof Error ? err.message : String(err));
  };
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ThreadItem>>(null);
  const rows = view.rows;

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
    <TabScreen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScreenHeader
          title="Overseer"
          {...(view.conversation === undefined
            ? {}
            : {
                right: (
                  <IconButton
                    Icon={SquarePen}
                    label="New conversation"
                    onPress={() => void view.startOver().catch(fail)}
                  />
                ),
              })}
        />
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
              <Empty>{view.error ?? 'Ask the Overseer anything.'}</Empty>
            ) : (
              <ActivityIndicator style={{ marginTop: 48 }} />
            )
          }
          onContentSizeChange={() =>
            list.current?.scrollToEnd({ animated: true })
          }
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingBottom: 16 }}
        />
        {error === null ? null : (
          <Text style={[s.meta, s.error, { color: c.red }]}>{error}</Text>
        )}
        <View
          style={[
            s.composer,
            {
              backgroundColor: c.surface,
              borderColor: c.border,
              shadowColor: c.text,
            },
          ]}
        >
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={
              view.conversation === undefined
                ? 'Ask the Overseer…'
                : 'Reply…'
            }
            placeholderTextColor={c.text4}
            multiline
            style={[s.input, { color: c.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={sending || text.trim() === ''}
            onPress={() => void send()}
            style={[
              s.send,
              {
                backgroundColor: c.text,
                opacity: sending || text.trim() === '' ? 0.25 : 1,
              },
            ]}
          >
            <ArrowUp color={c.textInv} size={18} strokeWidth={2.4} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </TabScreen>
  );
}

const s = StyleSheet.create({
  row: { marginTop: 12 },
  text: { fontFamily: font.regular, fontSize: size.body, lineHeight: 24 },
  say: { marginHorizontal: 20 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  confirmHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  flat: { flex: 1, marginHorizontal: 0 },
  question: {
    fontFamily: font.semibold,
    fontSize: size.heading,
    lineHeight: 23,
  },
  quiet: { flexDirection: 'row', justifyContent: 'flex-end' },
  tool: {
    fontFamily: font.mono,
    fontSize: size.mono,
    marginHorizontal: 20,
  },
  meta: {
    fontFamily: font.regular,
    fontSize: size.small,
    marginHorizontal: 20,
  },
  working: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
  },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  error: { marginBottom: 6 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 10,
    paddingLeft: 16,
    paddingRight: 7,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sheet + 4,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  input: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: size.body,
    maxHeight: 140,
    paddingTop: 9,
    paddingBottom: 9,
  },
  send: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
