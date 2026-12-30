import { router } from 'expo-router';
import { useMemo } from 'react';
import { Text } from 'react-native';

import type { CoreEvent, Run } from './core';
import {
  itemOf,
  type Linkable,
  linkable,
  pieces,
  routeOf,
  type Target,
  targetOf,
  wordsOf,
} from './linked';
import type { Item } from './links.gen';
import { useLive, useStored } from './live';
import { CoreError } from './rpc';
import { TASK_EVENTS } from './taskFeed';
import type { ProjectTasks } from './tasks';
import { useColours } from './theme';

// A message's links on the phone, inside its text: what each is called now,
// and a tap opens it. One that is gone reads as its words, quiet.

const NONE: readonly ProjectTasks[] = [];
/** Built once per read of the lists, however many lines ask. */
const built = new WeakMap<readonly ProjectTasks[], Linkable>();

export function useLinkable(): Linkable {
  const lists = useStored<readonly ProjectTasks[]>('tasks') ?? NONE;
  let known = built.get(lists);
  if (known === undefined) built.set(lists, (known = linkable(lists)));
  return known;
}

function Words({
  words,
  target,
  kind,
}: {
  words: string;
  /** Null when there is nothing to open. */
  target: Target | null;
  kind?: Item['kind'] | undefined;
}) {
  const c = useColours();
  if (target === null)
    return <Text style={{ color: c.text3 }}>{words}</Text>;
  return (
    <Text
      accessibilityRole="link"
      onPress={() => router.push(routeOf(target, kind))}
      style={{ color: c.accentInk }}
    >
      {words}
    </Text>
  );
}

/** A link to what the open tasks do not hold: one that is done, or gone. */
function Far({
  words,
  target,
}: {
  words: string;
  target: Extract<Target, { kind: 'task' }>;
}) {
  const { project, id } = target;
  const { data } = useLive<Item | null>(
    `linked/${project}/${id}`,
    (c) =>
      c.call('task.get', { project, id }).then(itemOf, (err: unknown) => {
        if (err instanceof CoreError && GONE.has(err.kind)) return null;
        throw err;
      }),
    TASK_EVENTS,
    { when: (event: CoreEvent) => event.id === id }
  );
  if (data === null) return <Words words={words} target={null} />;
  if (data === undefined) return <Words words={words} target={target} />;
  // One that moved to another project opens there.
  return (
    <Words
      words={wordsOf(data)}
      target={targetOf(data.href) ?? target}
      kind={data.kind}
    />
  );
}

/** What the core says of a task that is deleted or not this person's. */
const GONE = new Set<string | null>(['not_found', 'forbidden']);

/** One link, to `href`. */
export function LinkText({ words, href }: { words: string; href: string }) {
  const known = useLinkable();
  const runs = useStored<readonly Run[]>('runs');
  const target = useMemo(() => targetOf(href), [href]);
  const [piece] = pieces(`[x](${href})`, known);
  const item = typeof piece === 'object' ? piece.item : undefined;
  if (item !== undefined)
    return (
      <Words
        words={wordsOf(item)}
        target={targetOf(item.href)}
        kind={item.kind}
      />
    );
  if (target?.kind === 'task') return <Far words={words} target={target} />;
  const here =
    target?.kind === 'run' && runs?.some((r) => r.id === target.id) === true;
  return <Words words={words} target={here ? target : null} />;
}

/** `text` with its links drawn, for inside a `Text`. */
export function Said({ text }: { text: string }) {
  const known = useLinkable();
  return pieces(text, known).map((piece, i) =>
    typeof piece === 'string' ? (
      piece
    ) : piece.item === undefined ? (
      <LinkText key={i} words={piece.words} href={piece.href} />
    ) : (
      <Words
        key={i}
        words={piece.words}
        target={targetOf(piece.href)}
        kind={piece.item.kind}
      />
    )
  );
}
