// Coming in, beside the Overseer: what waits on you (oldest first, each with
// its answers as buttons, `overseer.answer`), then what the Overseer flagged
// (newest first; read marks are kept per viewer, as the GPUI mod keeps them).
import {
  BellIcon,
  CheckIcon,
  CircleAlertIcon,
  MessageCircleQuestionIcon,
  PanelLeftCloseIcon,
  PlaneLandingIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, type Item, useOverseer } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';

const KIND: Record<string, { label: string; icon: typeof BellIcon; tone: string }> = {
  gate: { label: 'Approval', icon: ShieldCheckIcon, tone: 'text-state-waiting' },
  question: { label: 'Question', icon: MessageCircleQuestionIcon, tone: 'text-state-waiting' },
  review: { label: 'Ready to land', icon: PlaneLandingIcon, tone: 'text-state-review' },
  failed: { label: 'Failed', icon: CircleAlertIcon, tone: 'text-state-failed' },
};

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};
const choiceLabel = (c: string) => (c[0]?.toUpperCase() ?? '') + c.slice(1).replace(/[-_]/g, ' ');

function Waiting({ it }: { it: Item }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = KIND[it.kind] ?? { label: it.kind, icon: BellIcon, tone: 'text-muted-foreground' };
  const answer = async (choice: string) => {
    setBusy(choice);
    try {
      await call('overseer.answer', { item: it.item, choice });
      setDone(choice);
    } catch {
      setBusy(null);
    }
  };
  return (
    <div className="hover:bg-surface-hover rounded-control flex flex-col gap-1.5 px-2 py-1.5">
      <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', k.tone)}>
        <k.icon className="size-3" />
        {k.label}
        <span className="text-muted-foreground font-book ml-auto tabular-nums">{ago(it.atMs)}</span>
      </div>
      <p className="font-book text-[13px] leading-snug">{it.asked?.text ?? it.todo}</p>
      {done ? (
        <div className="text-muted-foreground flex items-center gap-1 text-[12px]">
          <CheckIcon className="size-3" /> {choiceLabel(done)}
        </div>
      ) : (
        it.choices.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {it.choices.map((c, i) => (
              <Button
                key={c}
                size="xs"
                variant={i === 0 ? 'default' : 'ghost'}
                disabled={busy !== null}
                onClick={() => void answer(c)}
              >
                {choiceLabel(c)}
              </Button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col">
      <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium">
        {title}
        {count !== undefined && count > 0 && <span className="font-book tabular-nums">{count}</span>}
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </section>
  );
}

export default function ComingIn() {
  const o = useOverseer();
  const frame = useFrame();
  const [readN, setReadN] = useState(() => {
    try {
      return Number(localStorage.getItem('comingin.readN') ?? 0);
    } catch {
      return 0;
    }
  });
  const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
  const flags = o.lines.filter((l) => l.role === 'report').reverse();
  const unread = flags.filter((l) => l.n > readN).length;
  const markRead = () => {
    const n = flags[0]?.n ?? 0;
    setReadN(n);
    try {
      localStorage.setItem('comingin.readN', String(n));
    } catch {}
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Coming in">
        <div className="flex-1" />
        <IconButton label="Hide Coming in (⌘[)" onClick={frame.left.toggle}>
          <PanelLeftCloseIcon />
        </IconButton>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <Section title="Needs you" count={items.length}>
          {items.length === 0 ? (
            <Empty>Nothing waits on you.</Empty>
          ) : (
            items.map((it) => <Waiting key={it.item} it={it} />)
          )}
        </Section>
        <Section
          title="Notifications"
          count={unread}
          action={
            unread > 0 && (
              <Button size="xs" variant="ghost" className="-mr-1 h-5 px-1.5 text-[11px]" onClick={markRead}>
                Mark all read
              </Button>
            )
          }
        >
          {flags.length === 0 ? (
            <Empty>Nothing new.</Empty>
          ) : (
            flags.slice(0, 50).map((l) => (
              <div
                key={l.n}
                className="hover:bg-surface-hover rounded-control flex gap-2 px-2 py-1.5 text-[13px]"
              >
                <span
                  className={cn(
                    'mt-[7px] size-1.5 shrink-0 rounded-full',
                    l.n > readN ? 'bg-primary' : 'bg-transparent'
                  )}
                />
                <span
                  className={cn(
                    'font-book line-clamp-3 min-w-0 flex-1',
                    l.n <= readN && 'text-muted-foreground'
                  )}
                >
                  {l.text}
                </span>
                <span className="text-muted-foreground font-book shrink-0 text-[11px] tabular-nums">
                  {ago(l.atMs)}
                </span>
              </div>
            ))
          )}
        </Section>
      </div>
    </div>
  );
}
