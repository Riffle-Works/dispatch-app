import { router } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import { Children, isValidElement, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { type ConnectionView, connectionView } from './connection';
import { type GlyphKind, glyphTone } from './glyph';
import { useRemote } from './remote';
import {
  font,
  radius,
  size,
  space,
  type Tone,
  toneColours,
  useColours,
} from './theme';

// The app's building blocks, drawn with the Mac app's colours (src/theme.ts)
// in the shapes of an iOS app: plain rows on hairlines for lists, inset
// groups for settings-like sections, pills for buttons and properties, and
// one status glyph shared by tasks and runs.

const HAIR = StyleSheet.hairlineWidth;

/** The inner disc of a glyph filled clockwise from 12 o'clock, `turns` of
 *  it, as an SVG path. */
function slice(turns: number): string {
  const inner = 3.25;
  const a = turns * 2 * Math.PI;
  const x = 8 + inner * Math.sin(a);
  const y = 8 - inner * Math.cos(a);
  const large = turns > 0.5 ? 1 : 0;
  return `M8 8 L8 ${8 - inner} A${inner} ${inner} 0 ${large} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`;
}

/** A status glyph, Linear style: dashed circle for backlog, empty for to
 *  do, half-filled in progress, a three-quarter disc in review, a filled
 *  check done, a red x failed, amber waiting on you, gray x canceled. */
export function StatusGlyph({
  kind,
  size: px = 16,
}: {
  kind: GlyphKind;
  size?: number;
}) {
  const c = useColours();
  const ink = toneColours(c, glyphTone(kind)).ink;
  const ringInk = kind === 'backlog' ? c.text4 : ink;
  const ring = (dash?: string) => (
    <Circle
      cx={8}
      cy={8}
      r={6.25}
      fill="none"
      stroke={ringInk}
      strokeWidth={1.5}
      {...(dash === undefined ? {} : { strokeDasharray: dash })}
    />
  );
  let body: ReactNode;
  switch (kind) {
    case 'backlog':
      body = ring('1.6 1.9');
      break;
    case 'todo':
      body = ring();
      break;
    case 'progress':
    case 'review':
      body = (
        <>
          {ring()}
          <Path d={slice(kind === 'progress' ? 0.5 : 0.75)} fill={ink} />
        </>
      );
      break;
    case 'done':
      body = (
        <>
          <Circle cx={8} cy={8} r={7} fill={ink} />
          <Path
            d="M5 8.2 L7.1 10.2 L11 6.2"
            fill="none"
            stroke={c.surface}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
      break;
    case 'failed':
    case 'canceled':
      body = (
        <>
          <Circle cx={8} cy={8} r={7} fill={ink} />
          <Path
            d="M5.6 5.6 L10.4 10.4 M10.4 5.6 L5.6 10.4"
            stroke={c.surface}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </>
      );
      break;
    case 'waiting':
      body = (
        <>
          <Circle cx={8} cy={8} r={7} fill={ink} />
          <Path
            d="M8 4.4 L8 8.8"
            stroke={c.surface}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
          <Circle cx={8} cy={11.2} r={1} fill={c.surface} />
        </>
      );
      break;
  }
  return (
    <Svg width={px} height={px} viewBox="0 0 16 16">
      {body}
    </Svg>
  );
}

/** A milestone's progress as a ring filled clockwise in a tone. */
export function ProgressRing({
  value,
  tone = 'green',
  size: px = 16,
}: {
  value: number;
  tone?: Tone;
  size?: number;
}) {
  const c = useColours();
  const filled = Math.min(1, Math.max(0, value));
  const around = 2 * Math.PI * 6;
  return (
    <Svg width={px} height={px} viewBox="0 0 16 16">
      <Circle
        cx={8}
        cy={8}
        r={6}
        fill="none"
        stroke={c.borderStrong}
        strokeWidth={2}
      />
      {filled === 0 ? null : (
        <Circle
          cx={8}
          cy={8}
          r={6}
          fill="none"
          stroke={toneColours(c, tone).ink}
          strokeWidth={2}
          strokeDasharray={`${around * filled} ${around}`}
          transform="rotate(-90 8 8)"
        />
      )}
    </Svg>
  );
}

/** A sheet-like card: a decision, a warning, a form. A tone draws its
 *  border in that tone (red: something is off). Lists use rows, not cards. */
export function Card({ children, tone }: { children: ReactNode; tone?: Tone }) {
  const c = useColours();
  const edge = tone === undefined ? c.border : toneColours(c, tone).line;
  return (
    <View
      style={[styles.card, { backgroundColor: c.surface, borderColor: edge }]}
    >
      {children}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const c = useColours();
  return <Text style={[styles.title, { color: c.text }]}>{children}</Text>;
}

/** A detail page's head: a small gray line (a key, where it lives) over a
 *  big bold title. */
export function DetailTitle({
  eyebrow,
  title,
}: {
  eyebrow?: string | null;
  title: string;
}) {
  const c = useColours();
  return (
    <View style={styles.detailHead}>
      {eyebrow === undefined || eyebrow === null || eyebrow === '' ? null : (
        <Text style={[styles.eyebrow, { color: c.text3 }]}>{eyebrow}</Text>
      )}
      <Text style={[styles.detailTitle, { color: c.text }]}>{title}</Text>
    </View>
  );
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

/** Small grey text: when, where from, which run. */
export function Meta({ children }: { children: ReactNode }) {
  const c = useColours();
  return <Text style={[styles.meta, { color: c.text3 }]}>{children}</Text>;
}

/** A status word with a dot in its tone, for what has no glyph (a doc's
 *  state, a milestone's standing). */
export function Chip({ label, tone }: { label: string; tone: Tone }) {
  const c = useColours();
  return (
    <View style={[styles.pill, styles.chip, { backgroundColor: c.surface3 }]}>
      <View
        style={[styles.dot, { backgroundColor: toneColours(c, tone).ink }]}
      />
      <Text style={[styles.pillText, { color: c.text2 }]}>{label}</Text>
    </View>
  );
}

/** A property pill on a detail page (status, priority, project): a glyph,
 *  an icon or a dot and a word, tappable when it changes something. */
export function Pill({
  label,
  glyph,
  Icon,
  tone,
  onPress,
  disabled = false,
}: {
  label: string;
  glyph?: GlyphKind;
  Icon?: LucideIcon;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const c = useColours();
  const inner = (
    <>
      {glyph === undefined ? null : <StatusGlyph kind={glyph} size={14} />}
      {Icon === undefined ? null : (
        <Icon color={c.text3} size={14} strokeWidth={1.75} />
      )}
      {tone === undefined ? null : (
        <View
          style={[styles.dot, { backgroundColor: toneColours(c, tone).ink }]}
        />
      )}
      <Text numberOfLines={1} style={[styles.pillText, { color: c.text }]}>
        {label}
      </Text>
    </>
  );
  const look = [
    styles.pill,
    { backgroundColor: c.surface, borderColor: c.border },
  ];
  if (onPress === undefined) return <View style={look}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        look,
        { opacity: disabled ? 0.5 : pressed ? 0.6 : 1 },
      ]}
    >
      {inner}
    </Pressable>
  );
}

/** A wrap row of property pills under a detail title. */
export function Pills({ children }: { children: ReactNode }) {
  return <View style={styles.pills}>{children}</View>;
}

/** One choice in a row of filters (a project, a status): the chosen one
 *  sits on a soft fill, the rest are plain words, as Linear's tabs are. */
export function FilterPill({
  label,
  selected,
  onPress,
  count,
  glyph,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  count?: number;
  glyph?: GlyphKind;
}) {
  const c = useColours();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filter,
        {
          backgroundColor: selected ? c.surface3 : 'transparent',
          borderColor: selected ? c.border : 'transparent',
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      {glyph === undefined ? null : <StatusGlyph kind={glyph} size={14} />}
      <Text
        style={[styles.filterText, { color: selected ? c.text : c.text3 }]}
      >
        {label}
      </Text>
      {count === undefined ? null : (
        <Text style={[styles.filterText, { color: c.text4 }]}>{count}</Text>
      )}
    </Pressable>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'destructive';

/**
 * The one button: a pill. Primary fills with ink, secondary is outlined,
 * destructive is red words with no edge. `large` runs the width of its
 * column, for a sheet's main actions; `small` fits a row's trailing edge.
 */
export function Button({
  label,
  onPress,
  variant = 'secondary',
  size: scale = 'regular',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'small' | 'regular' | 'large';
  disabled?: boolean;
}) {
  const c = useColours();
  const color =
    variant === 'primary'
      ? c.textInv
      : variant === 'destructive'
        ? c.red
        : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={scale === 'small' ? 6 : 0}
      style={({ pressed }) => [
        styles.button,
        scale === 'large'
          ? styles.buttonLarge
          : scale === 'small'
            ? styles.buttonSmall
            : null,
        {
          backgroundColor: variant === 'primary' ? c.text : 'transparent',
          borderColor:
            variant === 'secondary' ? c.controlBorder : 'transparent',
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          scale === 'small' ? { fontSize: size.small } : null,
          { color },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A round icon button for a screen's header: new, board, docs. */
export function IconButton({
  Icon,
  label,
  onPress,
}: {
  Icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  const c = useColours();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        {
          backgroundColor: c.surface,
          borderColor: c.border,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <Icon color={c.text} size={19} strokeWidth={1.75} />
    </Pressable>
  );
}

/** A tab's own header: a large left-aligned title under the status bar,
 *  with round buttons on its right. Tabs draw this instead of a nav bar. */
export function ScreenHeader({
  title,
  right,
}: {
  title: string;
  right?: ReactNode;
}) {
  const c = useColours();
  return (
    <View style={styles.screenHead}>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.large, { color: c.text }]}
      >
        {title}
      </Text>
      {right === undefined ? null : (
        <View style={styles.headActions}>{right}</View>
      )}
    </View>
  );
}

/** A tab's page: the screen's background from under the status bar down,
 *  so lists scroll below the clock, not under it. */
export function TabScreen({ children }: { children: ReactNode }) {
  const c = useColours();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: c.bg }}>
      {children}
    </View>
  );
}

/**
 * One row of a list: a leading glyph, a title (one or two lines), a small
 * gray second line, and a trailing time or control. A task key leads the
 * second line in mono. The hairline under it starts where the text does.
 */
export function ListRow({
  leading,
  title,
  keyLabel,
  meta,
  trailing,
  onPress,
  titleLines = 2,
  muted = false,
}: {
  leading?: ReactNode;
  title: string;
  keyLabel?: string | null;
  meta?: readonly (string | null | undefined | false)[];
  trailing?: ReactNode;
  onPress?: () => void;
  titleLines?: number;
  muted?: boolean;
}) {
  const c = useColours();
  const parts = (meta ?? []).filter(
    (part): part is string => typeof part === 'string' && part !== ''
  );
  const hasKey =
    keyLabel !== undefined && keyLabel !== null && keyLabel !== '';
  const second =
    !hasKey && parts.length === 0 ? null : (
      <Text numberOfLines={1} style={[styles.rowMeta, { color: c.text3 }]}>
        {hasKey ? <Text style={styles.rowKey}>{keyLabel}</Text> : null}
        {hasKey && parts.length > 0 ? '  ·  ' : ''}
        {parts.join('  ·  ')}
      </Text>
    );
  const end =
    typeof trailing === 'string' ? (
      trailing === '' ? null : (
        <Text style={[styles.rowTime, { color: c.text4 }]}>{trailing}</Text>
      )
    ) : (
      (trailing ?? null)
    );
  const inner = (
    <>
      {leading === undefined ? null : (
        <View style={styles.rowLead}>{leading}</View>
      )}
      <View style={[styles.rowMain, { borderBottomColor: c.divider }]}>
        <View style={styles.rowText}>
          <Text
            numberOfLines={titleLines}
            style={[styles.rowTitle, { color: muted ? c.text3 : c.text }]}
          >
            {title}
          </Text>
          {second}
        </View>
        {end === null ? null : <View style={styles.rowTrail}>{end}</View>}
      </View>
    </>
  );
  if (onPress === undefined) return <View style={styles.row}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed ? { backgroundColor: c.surface3 } : null,
      ]}
    >
      {inner}
    </Pressable>
  );
}

/**
 * An inset-grouped section, as iOS settings draw them: rows on a rounded
 * fill, hairlines between, an optional small heading above (with something
 * on its right) and a footnote below.
 */
export function Group({
  title,
  footer,
  right,
  children,
}: {
  title?: string;
  footer?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const c = useColours();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.groupWrap}>
      {title === undefined ? null : (
        <View style={styles.groupHead}>
          <Text style={[styles.groupTitle, { color: c.text3 }]}>{title}</Text>
          {right ?? null}
        </View>
      )}
      {rows.length === 0 ? null : (
        <View
          style={[
            styles.group,
            { backgroundColor: c.surface, borderColor: c.border },
          ]}
        >
          {rows.map((row, i) => (
            <View key={row.key ?? i}>
              {i === 0 ? null : (
                <View
                  style={[styles.groupRule, { backgroundColor: c.divider }]}
                />
              )}
              {row}
            </View>
          ))}
        </View>
      )}
      {footer === undefined ? null : (
        <Text style={[styles.groupFoot, { color: c.text3 }]}>{footer}</Text>
      )}
    </View>
  );
}

/** One row of a Group: a label, an optional line under it, and a value or
 *  control on the right. Tappable rows in `accent` or `destructive` read
 *  as actions. */
export function GroupRow({
  label,
  detail,
  value,
  right,
  leading,
  onPress,
  tone = 'plain',
  disabled = false,
  mono = false,
}: {
  label: string;
  detail?: string;
  value?: string;
  right?: ReactNode;
  leading?: ReactNode;
  onPress?: () => void;
  tone?: 'plain' | 'accent' | 'destructive';
  disabled?: boolean;
  mono?: boolean;
}) {
  const c = useColours();
  const ink =
    tone === 'accent' ? c.accentInk : tone === 'destructive' ? c.red : c.text;
  const inner = (
    <>
      {leading ?? null}
      <View style={styles.rowText}>
        <Text
          numberOfLines={2}
          style={[
            styles.groupLabel,
            mono ? styles.groupMono : null,
            { color: ink },
          ]}
        >
          {label}
        </Text>
        {detail === undefined ? null : (
          <Text style={[styles.meta, { color: c.text3 }]}>{detail}</Text>
        )}
      </View>
      {value === undefined ? null : (
        <Text
          numberOfLines={1}
          style={[styles.groupValue, { color: c.text3 }]}
        >
          {value}
        </Text>
      )}
      {right ?? null}
    </>
  );
  if (onPress === undefined)
    return <View style={styles.groupRow}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.groupRow,
        { opacity: disabled ? 0.45 : 1 },
        pressed ? { backgroundColor: c.surface3 } : null,
      ]}
    >
      {inner}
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

/** A small heading over a list's rows, with something on its right. */
export function SectionLabel({
  children,
  right,
}: {
  children: ReactNode;
  right?: ReactNode;
}) {
  const c = useColours();
  return (
    <View style={styles.sectionHead}>
      <Text style={[styles.section, { color: c.text3 }]}>{children}</Text>
      {right ?? null}
    </View>
  );
}

/** Buttons side by side, wrapping. */
export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.buttons}>{children}</View>;
}

/** Buttons stacked full width: a sheet's actions. */
export function Stacked({ children }: { children: ReactNode }) {
  return <View style={styles.stacked}>{children}</View>;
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
      {view.busy ? (
        <ActivityIndicator color={t.ink} />
      ) : (
        <View
          style={[styles.dot, styles.noticeDot, { backgroundColor: t.ink }]}
        />
      )}
      <View style={styles.rowText}>
        <Text style={[styles.noticeTitle, { color: c.text }]}>
          {view.title}
        </Text>
        {view.detail === '' ? null : (
          <Text style={[styles.meta, { color: c.text3 }]}>{view.detail}</Text>
        )}
      </View>
      {view.canRetry ? (
        <Button label="Retry" size="small" onPress={retry} />
      ) : view.kind === 'refused' ? (
        <Button
          label="Pair again"
          size="small"
          onPress={() => router.push('/pair')}
        />
      ) : null}
    </View>
  );
}

/** An empty list: one short line and, at most, one action, centred. */
export function Empty({
  children,
  action,
}: {
  children: ReactNode;
  action?: { label: string; onPress: () => void };
}) {
  const c = useColours();
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyText, { color: c.text3 }]}>{children}</Text>
      {action === undefined ? null : (
        <Button label={action.label} size="small" onPress={action.onPress} />
      )}
    </View>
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
    borderRadius: radius.sheet,
    borderWidth: HAIR,
    padding: 18,
    marginHorizontal: space.gutter,
    marginTop: 12,
    gap: 12,
    overflow: 'hidden',
  },
  title: {
    fontFamily: font.semibold,
    fontSize: size.heading,
    lineHeight: 23,
    letterSpacing: -0.2,
  },
  detailHead: { marginHorizontal: space.gutter + 4, marginTop: 8, gap: 6 },
  eyebrow: { fontFamily: font.mono, fontSize: size.small },
  detailTitle: {
    fontFamily: font.semibold,
    fontSize: size.title,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  body: { fontFamily: font.regular, fontSize: size.body, lineHeight: 23 },
  meta: { fontFamily: font.regular, fontSize: size.small, lineHeight: 18 },
  mono: {
    fontFamily: font.mono,
    fontSize: size.mono,
    lineHeight: 18,
    borderRadius: radius.input,
    borderWidth: HAIR,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  section: { fontFamily: font.medium, fontSize: size.small },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: space.gutter + 4,
    marginTop: space.section,
    marginBottom: 2,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  stacked: { gap: 8, marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  button: {
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonLarge: { alignSelf: 'stretch', minHeight: 48 },
  buttonSmall: { minHeight: 30, paddingHorizontal: 13 },
  buttonText: { fontFamily: font.medium, fontSize: size.body - 1 },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: HAIR,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: HAIR,
    borderColor: 'transparent',
    paddingHorizontal: 11,
    height: 30,
  },
  chip: { alignSelf: 'flex-start', height: 24, paddingHorizontal: 9 },
  pillText: { fontFamily: font.medium, fontSize: size.small },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: space.gutter,
    marginTop: 16,
  },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: HAIR,
    paddingHorizontal: 13,
    height: 34,
  },
  filterText: { fontFamily: font.medium, fontSize: size.small + 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  screenHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: space.gutter + 4,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  large: {
    flex: 1,
    fontFamily: font.semibold,
    fontSize: size.large,
    letterSpacing: -0.8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: space.gutter + 4,
  },
  rowLead: { width: 18, paddingTop: space.row + 2.5, marginRight: 13 },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: space.row,
    paddingRight: space.gutter + 4,
    borderBottomWidth: HAIR,
  },
  rowText: { flex: 1, gap: 3 },
  rowTitle: {
    fontFamily: font.medium,
    fontSize: size.body,
    lineHeight: 21,
    letterSpacing: -0.1,
  },
  rowMeta: { fontFamily: font.regular, fontSize: size.small },
  rowKey: { fontFamily: font.mono, fontSize: size.mono },
  rowTrail: { minHeight: 21, justifyContent: 'center' },
  rowTime: { fontFamily: font.regular, fontSize: size.small },
  groupWrap: { marginHorizontal: space.gutter, marginTop: 22 },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 4,
    marginBottom: 8,
  },
  groupTitle: { fontFamily: font.medium, fontSize: size.small },
  group: { borderRadius: radius.group, borderWidth: HAIR, overflow: 'hidden' },
  groupRule: { height: HAIR, marginLeft: 16 },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  groupLabel: { fontFamily: font.regular, fontSize: size.body },
  groupMono: { fontFamily: font.mono, fontSize: size.mono + 0.5 },
  groupValue: {
    fontFamily: font.regular,
    fontSize: size.body - 1,
    maxWidth: '55%',
  },
  groupFoot: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: 18,
    marginHorizontal: 4,
    marginTop: 8,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: space.gutter,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.group,
    borderWidth: HAIR,
  },
  noticeDot: { marginHorizontal: 4 },
  noticeTitle: { fontFamily: font.medium, fontSize: size.body - 1 },
  empty: {
    alignItems: 'center',
    gap: 14,
    marginTop: 96,
    marginHorizontal: 40,
  },
  emptyText: {
    fontFamily: font.regular,
    fontSize: size.body,
    textAlign: 'center',
  },
});
