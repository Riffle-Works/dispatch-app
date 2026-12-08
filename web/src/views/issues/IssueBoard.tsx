// The board: a column per group with a tinted head, and, with a sub-grouping,
// a swimlane per sub-group across every column. Cards drag between columns
// and lanes and reorder within one.
import { ChevronDownIcon } from 'lucide-react';
import { Fragment } from 'react';

import { cn } from '@/lib/utils';
import { GroupHeader } from '@/ui/ai/group-header';
import { Button } from '@/ui/button';

import type { Issue } from './data';
import { useGroupLook } from './groups';
import { DROP_INTO, IssueCard, type Place, useGroupDrop } from './IssueRow';
import { type GroupField, laneKeys, type Section } from './model';

const COLUMN = 'w-[296px] shrink-0';

function Cell({ section, place }: { section: Section<Issue>; place: Place }) {
  const drop = useGroupDrop(place);
  return (
    <div role="list" {...drop} className={cn(COLUMN, 'flex min-h-16 flex-col gap-1.5 rounded-card p-1', DROP_INTO)}>
      {section.rows.map((r) => (
        <IssueCard key={r.index} row={r} place={place} />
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
  return (
    <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
      <div className="flex min-h-full w-max flex-col">
        <div className="bg-background sticky top-0 z-10 flex gap-2 pb-1">
          {sections.map((s) => (
            <ColumnHead key={s.key ?? ''} section={s} field={group} />
          ))}
        </div>
        {lanes.length === 0 ? (
          <div className="flex flex-1 gap-2">
            {sections.map((s) => (
              <Cell key={s.key ?? ''} section={s} place={{ section: s, group: s.key }} />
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
                      return <Cell key={s.key ?? ''} section={sub} place={{ section: sub, group: s.key, lane }} />;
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
