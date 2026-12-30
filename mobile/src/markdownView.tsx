import { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LinkText } from './linkText';
import { type Block, parseMarkdown, plain, type Span } from './markdown';
import { font, radius, size, useColours } from './theme';

// Markdown in the app's type, for a doc, a task's body or a reply. Wide
// things (tables, code) scroll sideways on their own, so the page never does.

function Spans({ spans }: { spans: Span[] }) {
  const c = useColours();
  return spans.map((span, i) => {
    const { href } = span;
    if (href?.startsWith('dispatch:') === true)
      return <LinkText key={i} words={span.text} href={href} />;
    return (
      <Text
        key={i}
        {...(href === undefined
          ? {}
          : {
              accessibilityRole: 'link' as const,
              onPress: () => void Linking.openURL(href).catch(() => {}),
            })}
        style={[
          span.bold === true ? { fontFamily: font.semibold } : null,
          span.italic === true ? { fontStyle: 'italic' } : null,
          span.strike === true ? { textDecorationLine: 'line-through' } : null,
          span.code === true
            ? {
                fontFamily: font.mono,
                fontSize: size.mono + 0.5,
                backgroundColor: c.surface3,
              }
            : null,
          href === undefined ? null : { color: c.accentInk },
        ]}
      >
        {span.text}
      </Text>
    );
  });
}

/** A column wide enough for its longest cell, within reason: longer wraps. */
function columnWidth(cells: Span[][]): number {
  const longest = Math.max(...cells.map((cell) => plain(cell).length));
  return Math.min(220, Math.max(48, longest * 7.6 + 22));
}

function Table({ head, rows }: { head: Span[][]; rows: Span[][][] }) {
  const c = useColours();
  const widths = head.map((cell, at) =>
    columnWidth([cell, ...rows.map((row) => row[at] ?? [])])
  );
  const all = [head, ...rows];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={[s.table, { borderColor: c.border }]}>
        {all.map((row, y) => (
          <View
            key={y}
            style={[
              s.tableRow,
              { borderTopColor: c.border, borderTopWidth: y === 0 ? 0 : HAIR },
              y === 0 ? { backgroundColor: c.surface2 } : null,
            ]}
          >
            {row.map((cell, x) => (
              <Text
                key={x}
                style={[
                  s.cell,
                  {
                    color: c.text,
                    width: widths[x] ?? 48,
                    fontFamily: y === 0 ? font.semibold : font.regular,
                    borderLeftColor: c.border,
                    borderLeftWidth: x === 0 ? 0 : HAIR,
                  },
                ]}
              >
                <Spans spans={cell} />
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function BlockView({ block, color }: { block: Block; color: string }) {
  const c = useColours();
  switch (block.kind) {
    case 'paragraph':
      return (
        <Text style={[s.text, { color }]}>
          <Spans spans={block.spans} />
        </Text>
      );
    case 'heading':
      return (
        <Text
          accessibilityRole="header"
          style={[
            s.heading,
            { color, fontSize: block.level <= 2 ? size.heading + 1 : 16 },
          ]}
        >
          <Spans spans={block.spans} />
        </Text>
      );
    case 'item':
      return (
        <View style={[s.item, { marginLeft: block.depth * 16 }]}>
          <Text style={[s.text, s.marker, { color: c.text3 }]}>
            {block.marker}
          </Text>
          <Text style={[s.text, { color, flex: 1 }]}>
            <Spans spans={block.spans} />
          </Text>
        </View>
      );
    case 'code':
      return (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[s.code, { backgroundColor: c.surface2 }]}
        >
          <Text style={[s.codeText, { color: c.text2 }]}>{block.text}</Text>
        </ScrollView>
      );
    case 'quote':
      return (
        <View style={[s.quote, { borderLeftColor: c.borderStrong }]}>
          <Text style={[s.text, { color: c.text2 }]}>
            <Spans spans={block.spans} />
          </Text>
        </View>
      );
    case 'table':
      return <Table head={block.head} rows={block.rows} />;
    case 'rule':
      return <View style={[s.rule, { backgroundColor: c.border }]} />;
  }
}

/** `text` drawn as Markdown, in `color` (the body text colour by default). */
export function Markdown({ text, color }: { text: string; color?: string }) {
  const c = useColours();
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const ink = color ?? c.text;
  return (
    <View style={s.blocks}>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} color={ink} />
      ))}
    </View>
  );
}

const HAIR = StyleSheet.hairlineWidth;

const s = StyleSheet.create({
  blocks: { gap: 10, marginHorizontal: 16 },
  text: { fontFamily: font.regular, fontSize: size.body, lineHeight: 24 },
  heading: { fontFamily: font.semibold, lineHeight: 25, marginTop: 8 },
  item: { flexDirection: 'row', gap: 8 },
  marker: { minWidth: 14 },
  code: { borderRadius: radius.input, flexGrow: 0 },
  codeText: {
    fontFamily: font.mono,
    fontSize: size.mono,
    lineHeight: 18,
    padding: 12,
  },
  quote: { borderLeftWidth: 3, paddingLeft: 10 },
  table: {
    borderWidth: HAIR,
    borderRadius: radius.input,
    overflow: 'hidden',
  },
  tableRow: { flexDirection: 'row' },
  cell: {
    fontSize: size.small,
    lineHeight: 18,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  rule: { height: HAIR, marginVertical: 4 },
});
