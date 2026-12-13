import { StyleSheet, View } from 'react-native';

import { type Tone, toneColours, useColours } from './theme';

/** A thin bar filled to `value` (0 to 1) in a status tone, on a neutral
 *  track: how much of a milestone is done. */
export function ProgressBar({
  value,
  tone = 'green',
}: {
  value: number;
  tone?: Tone;
}) {
  const c = useColours();
  const filled = Math.min(1, Math.max(0, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(filled * 100) }}
      style={[s.track, { backgroundColor: c.surface3 }]}
    >
      <View
        style={[
          s.fill,
          {
            width: `${filled * 100}%`,
            backgroundColor: toneColours(c, tone).ink,
          },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
