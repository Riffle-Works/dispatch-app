import { router } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { type ConnectionView, connectionView } from './connection';
import { useRemote } from './remote';
import {
  font,
  radius,
  size,
  type Tone,
  toneColours,
  useColours,
} from './theme';

// The app's building blocks, drawn with the Mac app's tokens (src/theme.ts):
// neutral surfaces and hairlines, the indigo accent for actions only, and
// status tones kept to a stripe, a dot or a badge, as the Mac does.

/** A card on the plain surface. A tone marks it with a thin stripe on its
 *  leading edge (amber: waiting on you), never a tinted fill. */
export function Card({ children, tone }: { children: ReactNode; tone?: Tone }) {
  const c = useColours();
  const t = tone === undefined ? null : toneColours(c, tone);
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}
    >
      {t === null ? null : (
        <View
          pointerEvents="none"
          style={[styles.stripe, { backgroundColor: t.ink }]}
        />
      )}
      {children}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const c = useColours();
  return <Text style={[styles.title, { color: c.text }]}>{children}</Text>;
}

export function Body({
  children,
  muted = false,
  mono = false,
  lines,
}: {
  children: ReactNode;
  muted?: boolean;
  mono?: boolean;
  lines?: number;
}) {
  const c = useColours();
  return (
    <Text
      {...(lines === undefined ? {} : { numberOfLines: lines })}
      style={[
        mono ? styles.mono : styles.body,
        { color: muted ? c.text3 : mono ? c.text2 : c.text },
        mono ? { backgroundColor: c.sunken, borderColor: c.divider } : null,
      ]}
    >
      {children}
    </Text>
  );
}

/** Small grey text under a title: when, where from, which run. */
export function Meta({ children }: { children: ReactNode }) {
  const c = useColours();
  return <Text style={[styles.meta, { color: c.text3 }]}>{children}</Text>;
}

/** A status badge: a dot in the tone and a word, outlined like the Mac's. */
export function Chip({ label, tone }: { label: string; tone: Tone }) {
  const c = useColours();
  const t = toneColours(c, tone);
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: c.surface, borderColor: c.controlBorder },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: t.ink }]} />
      <Text style={[styles.chipText, { color: c.text2 }]}>{label}</Text>
    </View>
  );
}

type ButtonTone = 'primary' | 'plain' | 'danger';

export function Button({
  label,
  onPress,
  tone = 'plain',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
}) {
  const c = useColours();
  const fill = tone === 'primary' ? c.accent : c.surface;
  const color =
    tone === 'primary' ? c.onAccent : tone === 'danger' ? c.red : c.text;
  const edge =
    tone === 'primary' ? c.accent : tone === 'danger' ? c.redLine : c.border;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: fill,
          borderColor: edge,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** A title with something on its right: a chip, a time. */
export function TitleRow({
  title,
  right,
}: {
  title: ReactNode;
  right: ReactNode;
}) {
  return (
    <View style={styles.titleRow}>
      <View style={{ flex: 1 }}>
        <Title>{title}</Title>
      </View>
      {right}
    </View>
  );
}

/** A small heading over a group of cards, like desktop's section eyebrows. */
export function SectionLabel({ children }: { children: ReactNode }) {
  const c = useColours();
  return <Text style={[styles.section, { color: c.text3 }]}>{children}</Text>;
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

/** The link to the Mac as a person reads it, or null while it is ready. */
export function useConnectionView(): ConnectionView | null {
  const { status, settled, paired } = useRemote();
  return connectionView(status, settled, paired?.daemonName ?? 'Your Mac');
}

/** What to show while the link is not ready, or null once it is: what is
 *  wrong, what to do about it, and Retry (or Pair again, once refused). */
export function ConnectionNotice() {
  const { retry } = useRemote();
  const view = useConnectionView();
  const c = useColours();
  if (view === null) return null;
  const t = toneColours(c, view.tone);
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.notice,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}
    >
      <View style={styles.noticeHead}>
        {view.busy ? (
          <ActivityIndicator color={t.ink} />
        ) : (
          <View style={[styles.dot, { backgroundColor: t.ink }]} />
        )}
        <Text style={[styles.noticeTitle, { color: c.text }]}>
          {view.title}
        </Text>
      </View>
      {view.detail === '' ? null : (
        <Text style={[styles.body, { color: c.text2 }]}>{view.detail}</Text>
      )}
      {view.canRetry ? (
        <Row>
          <Button label="Retry" onPress={retry} />
        </Row>
      ) : view.kind === 'refused' ? (
        <Row>
          <Button label="Pair again" onPress={() => router.push('/pair')} />
        </Row>
      ) : null}
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  const c = useColours();
  return (
    <Text style={[styles.body, styles.empty, { color: c.text3 }]}>
      {children}
    </Text>
  );
}

/** "3m ago", "2h ago": how long something has waited. */
export function ago(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** `ago` for a time in milliseconds, as the core sends times. */
export function agoMs(ms: number, now = Date.now()): string {
  return ago(new Date(ms).toISOString(), now);
}

export const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginHorizontal: 16,
    marginTop: 10,
    gap: 8,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  title: {
    fontFamily: font.semibold,
    fontSize: size.heading - 1,
    letterSpacing: -0.1,
  },
  body: { fontFamily: font.regular, fontSize: size.body, lineHeight: 21 },
  meta: { fontFamily: font.regular, fontSize: size.small },
  mono: {
    fontFamily: font.mono,
    fontSize: size.mono,
    lineHeight: 18,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  section: {
    fontFamily: font.medium,
    fontSize: size.small,
    marginHorizontal: 18,
    marginTop: 22,
    marginBottom: 2,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  button: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  buttonText: { fontFamily: font.medium, fontSize: size.body - 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderRadius: radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontFamily: font.medium, fontSize: size.caption },
  notice: {
    gap: 8,
    margin: 16,
    marginBottom: 0,
    padding: 12,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  noticeTitle: { flex: 1, fontFamily: font.semibold, fontSize: size.body },
  empty: { textAlign: 'center', marginTop: 48, marginHorizontal: 32 },
});
