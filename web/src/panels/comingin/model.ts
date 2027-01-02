// What Coming in's page and its sidebar slot share: each kind's icon and tone,
// what makes two items the same news, and the waiting items in order.
import {
  BellIcon,
  CircleAlertIcon,
  GitPullRequestClosedIcon,
  GitPullRequestIcon,
  HourglassIcon,
  MessageCircleQuestionIcon,
  PlaneLandingIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UsersIcon,
} from 'lucide-react';

import type { Item } from '@/core/store';
import { isOverseerAction } from '../../components/asks.ts';
import { collapse } from '../../lib/names.ts';

export const ICON: Record<string, { icon: typeof BellIcon; tone: string }> = {
  gate: { icon: ShieldCheckIcon, tone: 'text-state-waiting' },
  proposal: { icon: ShieldCheckIcon, tone: 'text-state-waiting' },
  question: { icon: MessageCircleQuestionIcon, tone: 'text-state-waiting' },
  review: { icon: PlaneLandingIcon, tone: 'text-state-review' },
  pr: { icon: GitPullRequestIcon, tone: 'text-state-review' },
  closed: { icon: GitPullRequestClosedIcon, tone: 'text-state-failed' },
  failed: { icon: CircleAlertIcon, tone: 'text-state-failed' },
  interrupted: { icon: CircleAlertIcon, tone: 'text-state-failed' },
  'usage-limit': { icon: HourglassIcon, tone: 'text-state-waiting' },
  'checks-failed': { icon: CircleAlertIcon, tone: 'text-state-failed' },
  unfinished: { icon: CircleAlertIcon, tone: 'text-state-waiting' },
  'milestone-task': { icon: ShieldCheckIcon, tone: 'text-state-waiting' },
  security: { icon: ShieldAlertIcon, tone: 'text-state-failed' },
  connection: { icon: UsersIcon, tone: 'text-state-waiting' },
};
export const iconOf = (kind: string) => ICON[kind] ?? { icon: BellIcon, tone: 'text-muted-foreground' };

/** What makes two items the same news: the kind and what it is about. Two
 *  teammates asking for one agent are two asks, each with its own answer; so
 *  are two actions the Overseer asks for from one session. */
export const sameAs = (it: Item) =>
  `${it.kind}:${it.kind === 'connection' || isOverseerAction(it) ? it.item : (it.task ?? it.session ?? it.item)}`;

/** What waits on you, oldest first, repeats folded into one with a count. */
export const waiting = (items: readonly Item[]) =>
  collapse(
    [...items].sort((a, b) => a.atMs - b.atMs),
    sameAs,
    (it) => it.atMs
  );
