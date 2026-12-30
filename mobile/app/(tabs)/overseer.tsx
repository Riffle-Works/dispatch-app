import * as Haptics from 'expo-haptics';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import AtSign from 'lucide-react-native/icons/at-sign';
import SquarePen from 'lucide-react-native/icons/square-pen';
import Wrench from 'lucide-react-native/icons/wrench';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { Waiting } from '../../src/core';
import { LinkInput, LinkList, useLinkBox } from '../../src/linkBox';
import { Said } from '../../src/linkText';
import type { ThreadItem } from '../../src/overseer';
import { useOpenTasks } from '../../src/taskQueries';
import { font, leading, size, useColours } from '../../src/theme';
import {
  Button,
  Card,
  ConnectionNotice,
  Empty,
  ScreenHeader,
  Stacked,
  TabScreen,
  useKeyboardShown,
  useTabClearance,
} from '../../src/ui';
import { useOverseer } from '../../src/useOverseer';

// The Overseer on the phone: the core's newest open conversation, its lines
// as rows (src/overseer.ts), and a box to type in. What the Overseer wants
// to do or run that waits on the person is a native card answered here;
// its replies appear as the core records them, and as they are written
// when the core sends `overseer.typing`. Dictation is the keyboard's own
// microphone.

/** Words for the choices an Overseer's ask offers. */
const CHOICE: Record<string, string> = {
  approve: 'Allow once',
  allow: 'Allow once',
  'approve-session': 'Allow for run',
  confirm: 'Confirm',
  deny: 'Deny',
  cancel: 'Cancel',
};

/** A blinking caret at the end of the reply being written. */
function Caret() {
  const c = useColours();
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const blink = Animated.loop(
      Animated.sequence([
        Animated.timing(fade, {
          toValue: 0.15,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(fade, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
      ])
    );
    blink.start();
    return () => blink.stop();
  }, [fade]);
  return (
    <Animated.View
      style={[s.caret, { backgroundColor: c.text3, opacity: fade }]}
    />
  );
}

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
          <Text style={[s.text, { color: c.text }]}>
            <Said text={item.text} />
          </Text>
        </View>
      ) : (
        <Text style={[s.text, s.say, { color: c.text }]}>
          <Said text={item.text} />
        </Text>
      );
    case 'live':
      return (
        <View style={[s.say, s.live]}>
          <Text style={[s.text, { color: c.text }]}>
            <Said text={item.text} />
          </Text>
          <Caret />
        </View>
      );
    case 'narration':
      return (
        <Text style={[s.text, s.say, { color: c.text2 }]}>
          <Said text={item.text} />
        </Text>
      );
    case 'tool':
      return (
        <View style={s.tool}>
          <Wrench color={c.text4} size={12} strokeWidth={1.75} />
          <Text numberOfLines={1} style={[s.toolText, { color: c.text3 }]}>
            {item.text}
          </Text>
        </View>
      );
    case 'confirm': {
      const busy = deciding === item.item.item;
      const asked = item.item.asked?.text ?? '';
      const deny = (choice: string) => choice === 'deny' || choice === 'cancel';
      const yes = item.item.choices.filter((choice) => !deny(choice));
      const no = item.item.choices.filter(deny);
      return (
        <Card>
          <View style={s.confirmHead}>
            <Text style={[s.eyebrow, { color: c.text3 }]}>
              {item.tool === null ? 'OVERSEER' : 'APPROVAL'}
            </Text>
            {busy ? <ActivityIndicator size="small" /> : null}
          </View>
          <Text style={[s.question, { color: c.text }]}>
            {item.tool === null
              ? 'The Overseer wants to'
              : `Allow ${item.tool}?`}
          </Text>
          {asked === '' ? null : item.tool === null ? (
            <Text numberOfLines={4} style={[s.body, { color: c.text2 }]}>
              {asked}
            </Text>
          ) : (
            <Text
              numberOfLines={4}
              style={[
                s.code,
                {
                  color: c.text2,
                  backgroundColor: c.sunken,
                  borderColor: c.divider,
                },
              ]}
            >
              {asked}
            </Text>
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
            {no.map((choice) => (
              <Button
                key={choice}
                label={CHOICE[choice] ?? choice}
                variant="destructive"
                size="large"
                disabled={deciding !== null}
                onPress={() => decide(item.item, choice)}
              />
            ))}
          </Stacked>
        </Card>
      );
    }
    case 'pending':
      return (
        <View style={s.working}>
          <ActivityIndicator size="small" color={c.text3} />
          <Text style={[s.meta, { color: c.text3 }]}>Thinking…</Text>
        </View>
      );
    case 'failed':
      return <Text style={[s.meta, { color: c.red }]}>{item.error}</Text>;
    case 'notice':
      return (
        <Text numberOfLines={1} style={[s.notice, { color: c.text4 }]}>
          {item.text}
        </Text>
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
  // What a message links to, and what its links are called now.
  useOpenTasks();
  const box = useLinkBox();
  const { message: text, clear } = box;
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ThreadItem>>(null);
  const rows = view.rows;
  const clearance = useTabClearance();
  const keyboard = useKeyboardShown();

  const send = async () => {
    const line = text.trim();
    if (line === '') return;
    setSending(true);
    setError(null);
    try {
      await view.send(line);
      clear();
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
          actions={
            view.conversation === undefined
              ? []
              : [
                  {
                    Icon: SquarePen,
                    label: 'New conversation',
                    onPress: () => void view.startOver().catch(fail),
                  },
                ]
          }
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
          contentContainerStyle={{ paddingBottom: 12 }}
        />
        {error === null ? null : (
          <Text style={[s.meta, s.error, { color: c.red }]}>{error}</Text>
        )}
        <LinkList box={box} />
        <View
          style={[
            s.composer,
            {
              backgroundColor: c.surface,
              borderColor: c.border,
              shadowColor: c.shadow,
              marginBottom: keyboard ? 8 : clearance - 8,
            },
          ]}
        >
          <LinkInput
            box={box}
            placeholder={
              view.conversation === undefined ? 'Ask the Overseer…' : 'Reply…'
            }
            style={[s.input, { color: c.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Link"
            onPress={box.ask}
            style={s.at}
          >
            <AtSign color={c.text3} size={18} strokeWidth={1.9} />
          </Pressable>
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
  row: { marginTop: 10 },
  text: {
    fontFamily: font.regular,
    fontSize: size.body,
    lineHeight: leading.body,
  },
  say: { marginHorizontal: 20 },
  live: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  caret: { width: 2, height: 17, marginLeft: 2, marginBottom: 3 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  confirmHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrow: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: size.caption,
    lineHeight: leading.caption,
    letterSpacing: 0.8,
  },
  question: {
    fontFamily: font.semibold,
    fontSize: size.heading,
    lineHeight: leading.heading,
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
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    overflow: 'hidden',
  },
  tool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 20,
    marginTop: -4,
  },
  toolText: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  meta: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
    marginHorizontal: 20,
  },
  working: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
  },
  notice: {
    fontFamily: font.regular,
    fontSize: size.caption,
    lineHeight: leading.caption,
    marginHorizontal: 20,
    marginTop: -4,
  },
  error: { marginBottom: 6 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginHorizontal: 12,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 27,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  input: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: size.body,
    maxHeight: 140,
    paddingTop: 10,
    paddingBottom: 10,
  },
  at: {
    width: 32,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
