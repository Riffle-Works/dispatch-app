import Box from 'lucide-react-native/icons/box';
import Diamond from 'lucide-react-native/icons/diamond';
import Target from 'lucide-react-native/icons/target';
import {
  type ComponentRef,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  View,
} from 'react-native';

import { taskGlyph } from './glyph';
import { typed, wordsOf } from './linked';
import { type Boxed, find, fold, type Item, put, searchAt } from './links.gen';
import { useLinkable } from './linkText';
import { useStored } from './live';
import type { ProjectTasks } from './tasks';
import { font, leading, size, useColours } from './theme';
import { StatusGlyph } from './ui';

// The message box that links: `@` and a few letters, or its button, lists
// what matches above the box, and a tap puts it in the text by its name.

const EMPTY: Boxed = { text: '', marks: [] };
/** Rows that fit above the box with the keyboard up. */
const ROWS = 5;

export function useLinkBox() {
  const known = useLinkable();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [box, setBox] = useState(EMPTY);
  const [caret, setCaret] = useState(0);
  // Where the caret goes once the box shows what was put in it.
  const goTo = useRef<number | null>(null);
  useEffect(() => {
    if (goTo.current === null) return;
    input.current?.setSelection(goTo.current, goTo.current);
    goTo.current = null;
  }, [box]);

  const place = (next: Boxed & { caret: number }) => {
    goTo.current = next.caret;
    setBox(next);
    setCaret(next.caret);
  };
  const search = searchAt(box, caret);
  return {
    input,
    box,
    /** The message to send, its links in it. */
    message: fold(box),
    options: search === null ? [] : find(known.items, search.query, null, ROWS),
    type: (text: string) => {
      const next = typed(box, text, caret);
      setBox(next);
      setCaret(next.caret);
    },
    moved: setCaret,
    pick: (item: Item) => {
      if (search === null) return;
      const linked = put(box, search.start, caret, wordsOf(item), item.href);
      const spaced = /^\s/.test(linked.text.slice(linked.caret));
      place(spaced ? linked : put(linked, linked.caret, linked.caret, ' '));
    },
    /** What the button does: starts a search where the caret is. */
    ask: () => {
      input.current?.focus();
      if (search !== null) return;
      const before = box.text.slice(0, caret);
      place(put(box, caret, caret, /(^|[\s(])$/.test(before) ? '@' : ' @'));
    },
    clear: useCallback(() => {
      setBox(EMPTY);
      setCaret(0);
    }, []),
  };
}

type LinkBox = ReturnType<typeof useLinkBox>;

export function LinkInput({
  box: { input, box, type, moved },
  placeholder,
  style,
}: {
  box: LinkBox;
  placeholder: string;
  style: StyleProp<TextStyle>;
}) {
  const c = useColours();
  // A box with no link stays a plain one; with one, the links are tinted.
  const plain = box.marks.length === 0;
  let from = 0;
  return (
    <TextInput
      ref={input}
      {...(plain ? { value: box.text } : {})}
      onChangeText={type}
      onSelectionChange={(e) => moved(e.nativeEvent.selection.end)}
      placeholder={placeholder}
      placeholderTextColor={c.text4}
      multiline
      style={style}
    >
      {plain ? undefined : (
        <Text>
          {box.marks.map((m) => {
            const before = box.text.slice(from, m.start);
            from = m.end;
            return (
              <Text key={m.start}>
                {before}
                <Text style={{ color: c.accentInk }}>
                  {box.text.slice(m.start, m.end)}
                </Text>
              </Text>
            );
          })}
          {box.text.slice(from)}
        </Text>
      )}
    </TextInput>
  );
}

const ICON = { initiative: Target, project: Box, milestone: Diamond };

function ItemGlyph({ item }: { item: Item }) {
  const c = useColours();
  const lists = useStored<ProjectTasks[]>('tasks');
  if (item.kind === 'repo')
    return <View style={[s.dot, { backgroundColor: c.text4 }]} />;
  if (item.kind === 'task')
    return (
      <StatusGlyph
        kind={taskGlyph(
          item.status,
          lists?.find((l) => l.project.id === item.project)?.statuses ?? []
        )}
      />
    );
  const Icon = ICON[item.kind];
  return <Icon color={c.text3} size={16} strokeWidth={1.75} />;
}

/** What the search finds, over the box. */
export function LinkList({ box: { options, pick } }: { box: LinkBox }) {
  const c = useColours();
  if (options.length === 0) return null;
  return (
    <View
      style={[
        s.list,
        {
          backgroundColor: c.surface,
          borderColor: c.border,
          shadowColor: c.shadow,
        },
      ]}
    >
      {options.map((item) => (
        <Pressable
          key={item.href}
          accessibilityRole="button"
          accessibilityLabel={[wordsOf(item), item.where]
            .filter((part) => part !== '')
            .join(', ')}
          onPress={() => pick(item)}
          style={({ pressed }) => [
            s.row,
            pressed ? { backgroundColor: c.surface3 } : null,
          ]}
        >
          <View style={s.lead}>
            <ItemGlyph item={item} />
          </View>
          <Text numberOfLines={1} style={[s.title, { color: c.text }]}>
            {item.key === null ? null : (
              <Text style={{ color: c.text3 }}>{`${item.key}  `}</Text>
            )}
            {item.title}
          </Text>
          <Text numberOfLines={1} style={[s.where, { color: c.text3 }]}>
            {item.where}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  list: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  lead: { width: 16, alignItems: 'center' },
  title: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: size.body,
    lineHeight: leading.body,
  },
  where: {
    maxWidth: '40%',
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  dot: { width: 8, height: 8, borderRadius: 3 },
});
