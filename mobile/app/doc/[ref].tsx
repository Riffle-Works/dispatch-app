import { Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';

import type { DocMeta } from '../../src/core';
import { docChip, type DocRow, withoutTitle } from '../../src/docs';
import { useLive, useStored } from '../../src/live';
import { Markdown } from '../../src/markdownView';
import {
  agoMs,
  Body,
  Card,
  Chip,
  ConnectionNotice,
  Empty,
  Meta,
} from '../../src/ui';

// One doc to read: its state and when it last changed, then its text drawn
// as Markdown. `ref` is the doc's handle (its slug, or `~slug` if personal).

interface DocRead {
  doc: DocMeta;
  title: string;
  text: string;
}

export default function DocScreen() {
  const { ref, project } = useLocalSearchParams<{
    ref: string;
    project: string;
  }>();
  // The docs list already has this one: name the screen at once.
  const listed = useStored<DocRow[]>('docs')?.find(
    (d) => d.handle === ref && d.project === project
  );
  const live = useLive<DocRead>(
    `doc:${project}/${ref}`,
    (c) => c.call('doc.get', { project, doc: ref }),
    ['doc.changed']
  );
  const doc = live.data?.doc ?? listed;
  const title = live.data?.title ?? doc?.title;
  const text =
    live.data === undefined
      ? undefined
      : withoutTitle(live.data.text, title ?? '');

  return (
    <ScrollView
      refreshControl={
        <RefreshControl
          refreshing={live.refreshing}
          onRefresh={() => void live.refresh()}
        />
      }
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <Stack.Screen options={{ title: title ?? 'Doc' }} />
      <ConnectionNotice />
      {doc === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginHorizontal: 16,
            marginTop: 12,
          }}
        >
          <Chip {...docChip(doc)} />
          <Meta>{agoMs(doc.updatedMs)}</Meta>
        </View>
      )}
      {text === undefined ? (
        live.error === null ? null : (
          <Card>
            <Body>{live.error}</Body>
          </Card>
        )
      ) : text.trim() === '' ? (
        <Empty>Empty.</Empty>
      ) : (
        <View style={{ marginTop: 12 }}>
          <Markdown text={text} />
        </View>
      )}
    </ScrollView>
  );
}
