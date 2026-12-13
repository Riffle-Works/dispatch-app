import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { Project } from '../../src/core';
import { useRemote } from '../../src/remote';
import { draftFromParams, taskFromText } from '../../src/tasks';
import { font, radius, size, space, useColours } from '../../src/theme';
import {
  Button,
  ConnectionNotice,
  FilterPill,
  Meta,
  Stacked,
} from '../../src/ui';

// A task typed on the phone: the first line is its title, the rest its
// description, in the project picked above it (the only one, when there is
// one). Save puts it on the board; Save and start also starts a run on it
// and opens that run.
//
// A `dispatch-remote://task/new?title=…&url=…` link (an iOS Shortcut on the
// share sheet) opens this screen filled in. It only ever fills in the text:
// nothing is saved or started until someone taps.

export default function NewTask() {
  const params = useLocalSearchParams();
  const { client, status } = useRemote();
  const c = useColours();
  const [text, setText] = useState(() => draftFromParams(params));
  const [busy, setBusy] = useState<'save' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<string | null>(null);

  const ready = status.kind === 'ready';
  useEffect(() => {
    if (client === null || !ready) return;
    void client
      .call('project.list', {})
      .then((r) => {
        setProjects(r.projects);
        setProject((now) => now ?? r.projects[0]?.id ?? null);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : String(err))
      );
  }, [client, ready]);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/runs');
  };

  // A second tap before the busy state renders must not save twice.
  const saving = useRef(false);

  const save = async (andStart: boolean) => {
    if (saving.current) return;
    const task = taskFromText(text);
    if (!task.ok) {
      setError(task.error);
      return;
    }
    if (client === null) return;
    if (project === null) {
      setError('Add a project on your Mac first.');
      return;
    }
    saving.current = true;
    setBusy(andStart ? 'start' : 'save');
    setError(null);
    try {
      const { task: made } = await client.call('task.create', {
        project,
        title: task.input.title,
        // Ready to start, as the board's own word for it.
        status: 'ready',
        ...(task.input.description === undefined
          ? {}
          : { body: task.input.description }),
      });
      if (andStart) {
        const run = await client
          .call('run.start', { project, task: made.id })
          .catch((err: unknown) => {
            // The task is saved either way; say so rather than lose it.
            throw new Error(
              `Saved, but it did not start: ${err instanceof Error ? err.message : String(err)}`
            );
          });
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
        router.replace({ pathname: '/run/[id]', params: { id: run.id } });
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      leave();
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      saving.current = false;
      setBusy(null);
    }
  };

  const empty = text.trim() === '';
  const disabled =
    busy !== null || status.kind !== 'ready' || empty || project === null;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <ConnectionNotice />
        {projects.length < 2 ? null : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.projects}
          >
            {projects.map((p) => (
              <FilterPill
                key={p.id}
                label={p.name}
                selected={p.id === project}
                onPress={() => setProject(p.id)}
              />
            ))}
          </ScrollView>
        )}
        <View style={s.body}>
          <TextInput
            value={text}
            onChangeText={(next) => {
              setText(next);
              if (error !== null) setError(null);
            }}
            placeholder={'What needs doing?\n\nAdd details on the lines below.'}
            placeholderTextColor={c.text4}
            multiline
            // The screen is only this field, opened by asking to write a
            // task: an iOS compose sheet opens with the keyboard up.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            textAlignVertical="top"
            style={[
              s.input,
              {
                color: c.text,
                backgroundColor: c.surface,
                borderColor: c.border,
              },
            ]}
          />
          <Meta>The first line is the title.</Meta>
          {error === null ? null : (
            <Text style={[s.error, { color: c.red }]}>{error}</Text>
          )}
          <Stacked>
            <Button
              label={busy === 'start' ? 'Starting…' : 'Save and start'}
              variant="primary"
              size="large"
              disabled={disabled}
              onPress={() => void save(true)}
            />
            <Button
              label={busy === 'save' ? 'Saving…' : 'Save'}
              size="large"
              disabled={disabled}
              onPress={() => void save(false)}
            />
          </Stacked>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  body: { marginHorizontal: space.gutter, marginTop: 12, gap: 12 },
  projects: { gap: 4, paddingHorizontal: space.gutter - 2, paddingTop: 12 },
  input: {
    minHeight: 200,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.group,
    padding: 16,
    fontFamily: font.regular,
    fontSize: size.body,
    lineHeight: 23,
  },
  error: { fontFamily: font.regular, fontSize: size.small, lineHeight: 18 },
});
