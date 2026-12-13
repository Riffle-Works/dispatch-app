import { router } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import {
  Children,
  isValidElement,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Keyboard,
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
  leading,
  radius,
  size,
  space,
  type Tone,
  toneColours,
  useColours,
} from './theme';

// The app's building blocks, drawn with the Mac app's colours (src/theme.ts)
// in the shapes of Linear's and T3 Code's phone apps: one flat page, dense
// one-line rows for lists, cards only for decisions and grouped settings,
// one capsule of header actions, and one status glyph for tasks and runs.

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
      <Text style={[styles.filterText, { color: selected ? c.text : c.text3 }]}>
        {label}
      </Text>
      {count === undefined ? null : (
        <Text style={[styles.filterText, { color: c.text4 }]}>{count}</Text>
      )}
    </Pressable>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'link';

/**
 * The one button: a pill. Primary fills with ink, secondary is outlined,
 * destructive is red words with no edge, link is muted words. `large` runs
 * the width of its column at 44pt, for a card's actions; `small` fits a
 * row's trailing edge.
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
        : variant === 'link'
          ? c.text3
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

/** One action in a screen header's capsule. */
export interface HeaderAction {
  Icon: LucideIcon;
  label: string;
  onPress: () => void;
}

/** A screen header's actions side by side in one capsule, as Linear groups
 *  them, instead of a circle each. */
export function ActionCapsule({
  actions,
}: {
  actions: readonly HeaderAction[];
}) {
  const c = useColours();
  if (actions.length === 0) return null;
  return (
    <View
      style={[
        styles.capsule,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}
    >
      {actions.map(({ Icon, label, onPress }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={4}
          onPress={onPress}
          style={({ pressed }) => [
            styles.capsuleButton,
            { opacity: pressed ? 0.5 : 1 },
          ]}
        >
          <Icon color={c.text} size={18} strokeWidth={1.75} />
        </Pressable>
      ))}
    </View>
  );
}

/** A tab's own header: a compact title at the top left and one capsule of
 *  actions on its right. Tabs draw this instead of a nav bar. */
export function ScreenHeader({
  title,
  actions = [],
}: {
  title: string;
  actions?: readonly HeaderAction[];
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
      <ActionCapsule actions={actions} />
    </View>
  );
}

/** The floating tab bar's height. */
export const TAB_BAR_HEIGHT = 56;

/** How far the floating tab bar floats above the screen's bottom edge:
 *  just over the home indicator, or a small gap without one. */
export function tabBarBottom(safeBottom: number): number {
  return Math.max(safeBottom - 6, 10);
}

/** How far a tab's content must end above the screen's bottom edge so the
 *  floating tab bar never covers it. */
export function useTabClearance(): number {
  const insets = useSafeAreaInsets();
  return tabBarBottom(insets.bottom) + TAB_BAR_HEIGHT + 16;
}

/** Whether the keyboard is up: the floating tab bar hides under it, and
 *  the Overseer's composer sits on it instead of above the bar. */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setShown(true));
    const hide = Keyboard.addListener('keyboardWillHide', () =>
      setShown(false)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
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
 * One row of a list, T3 and Linear style: a leading glyph, a one-line title
 * with its time on the right, and an optional one-line gray meta line led
 * by a task key in mono. A control (Start, Move) sits at the row's end.
 */
export function ListRow({
  leading,
  title,
  keyLabel,
  meta,
  trailing,
  onPress,
  muted = false,
}: {
  leading?: ReactNode;
  title: string;
  keyLabel?: string | null;
  meta?: readonly (string | null | undefined | false)[];
  /** A time for the title's line, or a control for the row's end. */
  trailing?: ReactNode;
  onPress?: () => void;
  /** Only for what is settled for good: merged, closed, stopped. */
  muted?: boolean;
}) {
  const c = useColours();
  const parts = (meta ?? []).filter(
    (part): part is string => typeof part === 'string' && part !== ''
  );
  const hasKey = keyLabel !== undefined && keyLabel !== null && keyLabel !== '';
  const second =
    !hasKey && parts.length === 0 ? null : (
      <Text numberOfLines={1} style={[styles.rowMeta, { color: c.text3 }]}>
        {hasKey ? <Text style={styles.rowKey}>{keyLabel}</Text> : null}
        {hasKey && parts.length > 0 ? '  ' : ''}
        {parts.join(' · ')}
      </Text>
    );
  const time = typeof trailing === 'string' ? trailing : '';
  const control = typeof trailing === 'string' ? null : (trailing ?? null);
  const inner = (
    <>
      {leading === undefined ? null : (
        <View style={styles.rowLead}>{leading}</View>
      )}
      <View style={styles.rowText}>
        <View style={styles.rowTop}>
          <Text
            numberOfLines={1}
            style={[styles.rowTitle, { color: muted ? c.text3 : c.text }]}
          >
            {title}
          </Text>
          {time === '' ? null : (
            <Text style={[styles.rowTime, { color: c.text4 }]}>{time}</Text>
          )}
        </View>
        {second}
      </View>
      {control === null ? null : <View style={styles.rowTrail}>{control}</View>}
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
        <Text numberOfLines={1} style={[styles.groupValue, { color: c.text3 }]}>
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

/** A small muted heading over a list's rows: its name, how many, and a
 *  "+" or something else on its right, as Linear's groups read. */
export function SectionLabel({
  children,
  count,
  onAdd,
  addLabel = 'New',
  right,
}: {
  children: ReactNode;
  count?: number;
  onAdd?: () => void;
  addLabel?: string;
  right?: ReactNode;
}) {
  const c = useColours();
  return (
    <View style={styles.sectionHead}>
      <Text style={[styles.section, { color: c.text3 }]}>
        {children}
        {count === undefined ? null : (
          <Text style={{ color: c.text4 }}>{`  ${count}`}</Text>
        )}
      </Text>
      {right ?? null}
      {onAdd === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addLabel}
          hitSlop={10}
          onPress={onAdd}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          <Text style={[styles.sectionAdd, { color: c.text3 }]}>+</Text>
        </Pressable>
      )}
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
    padding: 16,
    marginHorizontal: space.gutter,
    marginTop: 12,
    gap: 10,
    overflow: 'hidden',
  },
  title: {
    fontFamily: font.semibold,
    fontSize: size.heading,
    lineHeight: leading.heading,
    letterSpacing: -0.2,
  },
  detailHead: { marginHorizontal: space.gutter + 4, marginTop: 8, gap: 4 },
  eyebrow: {
    fontFamily: font.mono,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  detailTitle: {
    fontFamily: font.semibold,
    fontSize: size.title,
    lineHeight: leading.title,
    letterSpacing: -0.3,
  },
  body: {
    fontFamily: font.regular,
    fontSize: size.body,
    lineHeight: leading.body,
  },
  meta: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  mono: {
    fontFamily: font.mono,
    fontSize: size.mono,
    lineHeight: leading.mono,
    borderRadius: radius.input,
    borderWidth: HAIR,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  section: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  sectionAdd: { fontFamily: font.regular, fontSize: 20, lineHeight: 20 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: space.gutter + 4,
    marginTop: space.section,
    marginBottom: 4,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  stacked: { gap: 8, marginTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  button: {
    borderRadius: radius.pill,
    borderWidth: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonLarge: { alignSelf: 'stretch', minHeight: 44 },
  buttonSmall: { minHeight: 30, paddingHorizontal: 12 },
  buttonText: {
    fontFamily: font.medium,
    fontSize: size.callout + 1,
    lineHeight: leading.callout,
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    borderWidth: HAIR,
  },
  capsuleButton: {
    width: 36,
    height: 36,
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
    marginTop: 14,
  },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: HAIR,
    paddingHorizontal: 12,
    height: 30,
  },
  filterText: { fontFamily: font.medium, fontSize: size.callout },
  dot: { width: 7, height: 7, borderRadius: 4 },
  screenHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: space.gutter + 4,
    paddingTop: 6,
    paddingBottom: 4,
  },
  large: {
    flex: 1,
    fontFamily: font.semibold,
    fontSize: size.title,
    lineHeight: leading.title,
    letterSpacing: -0.4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: space.gutter + 4,
    paddingVertical: space.row,
  },
  rowLead: { width: 16, paddingTop: (leading.body - 16) / 2 },
  rowText: { flex: 1, gap: 1 },
  rowTop: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  rowTitle: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: size.body,
    lineHeight: leading.body,
    letterSpacing: -0.1,
  },
  rowMeta: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  rowKey: { fontFamily: font.mono, fontSize: size.small - 1 },
  rowTrail: { alignSelf: 'center' },
  rowTime: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  groupWrap: { marginHorizontal: space.gutter, marginTop: 22 },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 4,
    marginBottom: 8,
  },
  groupTitle: {
    fontFamily: font.medium,
    fontSize: size.small,
    lineHeight: leading.small,
  },
  group: { borderRadius: radius.sheet, borderWidth: HAIR, overflow: 'hidden' },
  groupRule: { height: HAIR, marginLeft: 16 },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  groupLabel: {
    fontFamily: font.regular,
    fontSize: size.body,
    lineHeight: leading.body,
  },
  groupMono: { fontFamily: font.mono, fontSize: size.mono },
  groupValue: {
    fontFamily: font.regular,
    fontSize: size.callout,
    maxWidth: '55%',
  },
  groupFoot: {
    fontFamily: font.regular,
    fontSize: size.small,
    lineHeight: leading.small,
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
    borderRadius: radius.sheet,
    borderWidth: HAIR,
  },
  noticeDot: { marginHorizontal: 4 },
  noticeTitle: {
    fontFamily: font.medium,
    fontSize: size.callout + 1,
    lineHeight: leading.callout,
  },
  empty: {
    alignItems: 'center',
    gap: 14,
    marginTop: 96,
    marginHorizontal: 40,
  },
  emptyText: {
    fontFamily: font.regular,
    fontSize: size.callout + 1,
    lineHeight: leading.callout,
    textAlign: 'center',
  },
});
