// The list: group headings, sub-group bars, and rows with nested
// sub-issues. Virtualized, so 1,000 issues cost what 30 do.
import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef, useSyncExternalStore } from 'react';

import { cn } from '@/lib/utils';
import { GroupHeader } from '@/ui/ai/group-header';
import { Checkbox } from '@/ui/checkbox';

import type { Issue } from './data';
import { useGroupLook } from './groups';
import { DROP_INTO, IssueRow, type Place, useGroupDrop, useIssues } from './IssueRow';
import { type GroupField, type Row, type Section, uid } from './model';
import { AT_REST } from './row-select';
import { howMany } from './selection';
import { useAnySelected } from './SelectionBar';

type Item =
  | { kind: 'group'; id: string; section: Section<Issue>; place: Place; folded: boolean }
  | { kind: 'sub'; id: string; section: Section<Issue>; place: Place; folded: boolean }
  | { kind: 'row'; id: string; row: Row<Issue>; place: Place };

const SIZE = { group: 36, sub: 32, row: 32 } as const;

/** A group's checkbox: selects every task in it, or clears them when all are. */
function SelectGroup({ section }: { section: Section<Issue> }) {
  const ctx = useIssues();
  const ids = useMemo(() => section.rows.map((r) => uid(r.task)), [section]);
  const state = useSyncExternalStore(ctx.selection.subscribe, () => howMany(ctx.selection.get(), ids));
  const any = useAnySelected(ctx.selection);
  if (ids.length === 0) return null;
  return (
    <span data-select onClick={(e) => e.stopPropagation()} className={cn('flex', !any && AT_REST)}>
      <Checkbox
        aria-label="Select all in group"
        checked={state === 'all'}
        indeterminate={state === 'some'}
        onCheckedChange={() => ctx.selectAll(ids, state !== 'all')}
      />
    </span>
  );
}

function GroupBar({
  item,
  field,
  onToggle,
}: {
  item: Extract<Item, { kind: 'group' | 'sub' }>;
  field: GroupField;
  onToggle: () => void;
}) {
  const look = useGroupLook(field)(item.section.key);
  const drop = useGroupDrop(item.place);
  const sub = item.kind === 'sub';
  return (
    <div {...drop} className={cn('rounded-card', sub ? 'pt-0.5 pl-5' : 'pt-1.5', DROP_INTO)}>
      <GroupHeader
        state={sub ? undefined : look.state}
        icon={look.icon}
        name={look.name}
        actions={<SelectGroup section={item.section} />}
        count={item.section.count}
        collapsed={item.folded}
        onToggle={onToggle}
      />
    </div>
  );
}

export function IssueList({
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
  const grouped = group !== 'none';
  const items = useMemo(() => {
    const out: Item[] = [];
    for (const s of sections) {
      const gid = `g:${s.key ?? ''}`;
      const place: Place = { section: s, group: s.key };
      const f = folded.has(gid);
      if (grouped) out.push({ kind: 'group', id: gid, section: s, place, folded: f });
      if (f) continue;
      if (s.subs.length) {
        for (const sub of s.subs) {
          const sid = `${gid}/${sub.key ?? ''}`;
          const sp: Place = { section: sub, group: s.key, lane: sub.key };
          const sf = folded.has(sid);
          out.push({ kind: 'sub', id: sid, section: sub, place: sp, folded: sf });
          if (!sf) for (const r of sub.rows) out.push({ kind: 'row', id: `${sid}:${r.index}`, row: r, place: sp });
        }
      } else {
        for (const r of s.rows) out.push({ kind: 'row', id: `${gid}:${r.index}`, row: r, place });
      }
    }
    return out;
  }, [sections, folded, grouped]);

  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => SIZE[items[i].kind],
    getItemKey: (i) => items[i].id,
    overscan: 12,
  });

  return (
    <div ref={scroller} role="table" aria-label="Tasks" className="@container min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((vi) => {
          const it = items[vi.index];
          return (
            <div key={vi.key} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: vi.size, transform: `translateY(${vi.start}px)` }}>
              {it.kind === 'row' ? (
                <IssueRow row={it.row} place={it.place} />
              ) : (
                <GroupBar item={it} field={it.kind === 'group' ? group : subGroup} onToggle={() => toggleFold(it.id)} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
