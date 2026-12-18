// The board: a column per group with a tinted head, and, with a sub-grouping,
// a swimlane per sub-group across every column. Cards drag between columns
// and lanes and reorder within one.
import { ChevronDownIcon } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Fragment, type RefObject, useLayoutEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { GroupHeader } from '@/ui/ai/group-header';
import { Button } from '@/ui/button';

import type { Issue } from './data';
import { useGroupLook } from './groups';
import { DROP_INTO, IssueCard, type Place, useGroupDrop } from './IssueRow';
import { type GroupField, laneKeys, type Section } from './model';

const COLUMN = 'w-[296px] shrink-0';

// A column past this many cards draws only those near the view, so an
// import of thousands mounts a screenful per column, not every card.
const VIRTUAL_FROM = 60;
const CARD = 82; // a card's usual height, 76 px, and the 6 px gap below it

type Scroller = RefObject<HTMLDivElement | null>;

function Cell({ section, place, scroller }: { section: Section<Issue>; place: Place; scroller: Scroller }) {
  const drop = useGroupDrop(place);
  const long = section.rows.length >= VIRTUAL_FROM;
  return (
    <div role="list" {...drop} className={cn(COLUMN, 'flex min-h-16 flex-col gap-1.5 rounded-card p-1', DROP_INTO)}>
      {long ? (
        <VirtualCards section={section} place={place} scroller={scroller} />
      ) : (
        section.rows.map((r) => <IssueCard key={r.index} row={r} place={place} />)
      )}
    </div>
  );
}

/** A long column's cards, drawn only near the view. Every column scrolls
 *  with the board, so each measures how far down the board it starts. */
function VirtualCards({ section, place, scroller }: { section: Section<Issue>; place: Place; scroller: Scroller }) {
  const box = useRef<HTMLDivElement>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    const sc = scroller.current;
    if (!el || !sc) return;
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
    if (Math.abs(top - margin) > 0.5) setMargin(top);
  });
  const rows = section.rows;
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => CARD,
    getItemKey: (i) => rows[i].index,
    scrollMargin: margin,
    overscan: 6,
  });
  return (
    <div ref={box} style={{ height: v.getTotalSize(), position: 'relative' }}>
      {v.getVirtualItems().map((vi) => (
        <div
          key={vi.key}
          data-index={vi.index}
          ref={v.measureElement}
          className="absolute inset-x-0 top-0 pb-1.5"
          style={{ transform: `translateY(${vi.start - margin}px)` }}
        >
          <IssueCard row={rows[vi.index]} place={place} />
        </div>
      ))}
    </div>
  );
}

function ColumnHead({ section, field }: { section: Section<Issue>; field: GroupField }) {
  const look = useGroupLook(field)(section.key);
  const drop = useGroupDrop({ section, group: section.key });
  return (
    <div {...drop} className={cn(COLUMN, 'rounded-card px-1', DROP_INTO)}>
      <GroupHeader tint={look.tint} icon={look.icon} name={look.name} count={section.count} />
    </div>
  );
}

const empty = (key: string | null): Section<Issue> => ({ key, count: 0, order: [], rows: [], subs: [] });

export function IssueBoard({
  sections,
  group,
  subGroup,
  folded,
  toggleFold,
}: {
  sections: Section<Issue>[];
  group: GroupField;
  subGroup: GroupField;
  folded: ReadonlySet<string>;
  toggleFold: (id: string) => void;
}) {
  const laneLook = useGroupLook(subGroup);
  const lanes = subGroup !== 'none' ? laneKeys(sections) : [];
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
      <div className="flex min-h-full w-max flex-col">
        <div className="bg-background sticky top-0 z-10 flex gap-2 pb-1">
          {sections.map((s) => (
            <ColumnHead key={s.key ?? ''} section={s} field={group} />
          ))}
        </div>
        {lanes.length === 0 ? (
          <div className="flex flex-1 gap-2">
            {sections.map((s) => (
              <Cell key={s.key ?? ''} section={s} place={{ section: s, group: s.key }} scroller={scroller} />
            ))}
          </div>
        ) : (
          lanes.map((lane) => {
            const id = `lane:${lane ?? ''}`;
            const look = laneLook(lane);
            const open = !folded.has(id);
            const count = sections.reduce((n, s) => n + (s.subs.find((x) => x.key === lane)?.count ?? 0), 0);
            return (
              <Fragment key={id}>
                <div className="sticky left-0 flex h-8 w-fit items-center gap-1.5 px-1">
                  <Button variant="ghost" size="icon-xs" aria-label={open ? 'Hide row' : 'Show row'} aria-expanded={open} onClick={() => toggleFold(id)}>
                    <ChevronDownIcon className={cn('transition-transform duration-100', !open && '-rotate-90')} />
                  </Button>
                  <span className="flex size-3.5 items-center justify-center [&_svg]:size-3.5">{look.icon}</span>
                  <span className="text-[13px] font-medium">{look.name}</span>
                  <span className="text-muted-foreground text-[13px] tabular-nums">{count}</span>
                </div>
                {open && (
                  <div className="border-border mb-1 flex gap-2 border-b-[0.5px] pb-1">
                    {sections.map((s) => {
                      const sub = s.subs.find((x) => x.key === lane) ?? empty(lane);
                      return <Cell key={s.key ?? ''} section={sub} place={{ section: sub, group: s.key, lane }} scroller={scroller} />;
                    })}
                  </div>
                )}
              </Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}
