import { ActionSheetIOS, Alert, Platform } from 'react-native';

import type { StatusDef } from './core';
import { orderedStatuses, statusLabel } from './statuses';

/**
 * Asks which status to move a task to, the current one marked, and calls
 * `onPick` with the one chosen (never the current one). An action sheet on
 * iOS; an alert elsewhere.
 */
export function pickStatus(
  statuses: readonly StatusDef[],
  current: string,
  onPick: (status: string) => void
): void {
  const names = orderedStatuses(statuses).map((s) => s.name);
  const labels = names.map((n) =>
    n === current ? `${statusLabel(n)} ✓` : statusLabel(n)
  );
  const choose = (i: number) => {
    const picked = names[i];
    if (picked !== undefined && picked !== current) onPick(picked);
  };
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: 'Move to',
        options: [...labels, 'Cancel'],
        cancelButtonIndex: labels.length,
      },
      choose
    );
    return;
  }
  Alert.alert('Move to', undefined, [
    ...labels.map((text, i) => ({ text, onPress: () => choose(i) })),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
}
