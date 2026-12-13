import { useColorScheme } from 'react-native';

import { type Colours, dark, light, radius as macRadius } from './theme.gen';

// The phone's design system: the desktop's colours (generated into
// theme.gen.ts), Geist at a phone-sized scale, and the status tones of
// docs/architecture.md §8.2. Screens read colours through useColours() and
// never write a hex of their own.

/** Corner radii: the Mac's small ones for chips and code, plus the
 *  phone's rounder shapes, inset groups, sheets and pills, as iOS draws
 *  them. */
export const radius = {
  ...macRadius,
  input: 12,
  group: 14,
  sheet: 20,
  pill: 999,
} as const;

/** Spacing: the screen's side margin, a row's vertical padding, and the
 *  gap above a section. */
export const space = {
  gutter: 16,
  row: 10,
  section: 22,
} as const;
export type { Colours };

/** The phone's own surfaces over the Mac's colours: one flat page
 *  (#fcfcfc / #0a0a0a), cards a step above it, and the floating tab bar's
 *  translucent fill. */
const phoneLight = {
  ...light,
  bg: '#fcfcfc',
  surface: '#ffffff',
  glass: 'rgba(255, 255, 255, 0.86)',
  shadow: '#000000',
} as const;
const phoneDark = {
  ...dark,
  bg: '#0a0a0a',
  surface: '#111111',
  glass: 'rgba(30, 30, 32, 0.84)',
  shadow: '#000000',
} as const;

export type PhoneColours = Colours & { glass: string; shadow: string };

export function useColours(): PhoneColours {
  return useColorScheme() === 'dark' ? phoneDark : phoneLight;
}

/** The desktop's typefaces, Geist and Geist Mono, by PostScript name: iOS
 *  picks a custom font by name, not by fontWeight, so each weight the app
 *  uses is its own. The files are built into the app (expo-font in
 *  app.json), so the first frame already has them. */
export const font = {
  regular: 'Geist-Regular',
  medium: 'Geist-Medium',
  semibold: 'Geist-SemiBold',
  mono: 'GeistMono-Regular',
  monoMedium: 'GeistMono-Medium',
} as const;

/** Type sizes, Linear's phone scale: 11, 13, 14, 16, 18 and 22, each with
 *  its line height in `leading`. */
export const size = {
  caption: 11,
  small: 13,
  callout: 14,
  body: 16,
  heading: 18,
  title: 22,
  mono: 13,
} as const;

/** The line height for each size in `size`. */
export const leading = {
  caption: 14,
  small: 17,
  callout: 19,
  body: 23,
  heading: 23,
  title: 28,
  mono: 18,
} as const;

/**
 * What a colour means, as on desktop: amber is waiting on you, blue is live,
 * green is review or succeeded, red is failed, gray is done or inactive. The
 * accent is for actions and selection, and never a status.
 */
export type Tone = 'accent' | 'amber' | 'blue' | 'green' | 'red' | 'gray';

export interface ToneColours {
  /** Text, icons and dots in the tone. */
  ink: string;
  /** The tint a chip or a card fills with. */
  soft: string;
  /** A tinted border. */
  line: string;
}

export function toneColours(c: Colours, tone: Tone): ToneColours {
  switch (tone) {
    case 'accent':
      return { ink: c.accentInk, soft: c.accentSoft, line: c.accentLine };
    case 'amber':
      return { ink: c.amber, soft: c.amberSoft, line: c.amberLine };
    case 'blue':
      return { ink: c.blue, soft: c.blueSoft, line: c.blueLine };
    case 'green':
      return { ink: c.green, soft: c.greenSoft, line: c.greenLine };
    case 'red':
      return { ink: c.red, soft: c.redSoft, line: c.redLine };
    case 'gray':
      return { ink: c.text3, soft: c.surface3, line: c.borderStrong };
  }
}
