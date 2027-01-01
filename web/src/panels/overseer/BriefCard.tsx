// The morning brief in the conversation: what needs you, what failed or got
// stuck, what merged overnight. One line each, opening what it names; a row
// fades once it is dealt with. The core writes it (`refs.brief`), once a day.
import { CheckIcon, SettingsIcon } from 'lucide-react';
import { memo, useMemo } from 'react';

import { SubjectLink, useNamer } from '@/components/attention';
import { useOverseer } from '@/core/store';
import { cn } from '@/lib/utils';
import { show } from '@/shell/nav';
import { Columns, ColumnsRow } from '@/ui/ai/columns';
import { IconButton } from '@/ui/ai/icon-button';

import { type Brief, type BriefEntry, briefTitle, settled, severalProjects, unlisted } from './brief';

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function BriefRow({ e, done, project }: { e: BriefEntry; done: boolean; project: boolean }) {
  const named = useNamer()({
    project: e.project,
    task: e.task,
    run: e.run,
    names: { source: '', key: e.key, title: e.title, project: e.projectName },
  });
  // What names no task keeps the words the core gave it.
  const subject = e.task ? named : { ...named, name: e.title };
  return (
    <ColumnsRow role="listitem" name="brief" className={cn('items-baseline text-[13px]', done && 'text-muted-foreground')}>
      <span className="flex min-w-0">
        <SubjectLink subject={subject} className={cn('min-w-0 truncate', done && 'text-muted-foreground font-book')} />
      </span>
      <span data-col="project" className="text-muted-foreground font-book truncate text-[12px]">
        {project && e.projectName}
      </span>
      <span
        data-col="say"
        title={e.say}
        className="text-muted-foreground font-book truncate text-[12px] tabular-nums"
      >
        {done ? (
          <span className="inline-flex items-center gap-1">
            <CheckIcon aria-hidden className="size-3" />
            Dealt with
          </span>
        ) : (
          e.say
        )}
      </span>
    </ColumnsRow>
  );
}

export const BriefCard = memo(function BriefCard({ brief }: { brief: Brief }) {
  const { items } = useOverseer();
  const waiting = useMemo(() => new Set(items.map((i) => i.item)), [items]);
  const several = severalProjects(brief);
  return (
    <section
      aria-label={briefTitle(brief)}
      data-slot="brief"
      className="bg-surface-quaternary rounded-card shadow-card flex flex-col gap-3 self-stretch p-3"
    >
      <div className="flex flex-col gap-1">
        <div className="text-muted-foreground font-book flex h-5 items-center gap-1.5 text-[12px]">
          <span>{briefTitle(brief)}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums" title={new Date(brief.atMs).toLocaleString()}>
            {time(brief.atMs)}
          </span>
          <div className="flex-1" />
          <IconButton
            label="Change its time, or turn it off"
            className="-my-1 -mr-1"
            onClick={() => show('settings', { section: 'overseer' })}
          >
            <SettingsIcon />
          </IconButton>
        </div>
        <p className="text-[13px] font-medium">{brief.headline}</p>
      </div>
      {brief.sections.map((s) => {
        const more = unlisted(s);
        return (
          <div key={s.part} className="flex flex-col gap-1">
            <h3 className="text-muted-foreground text-[11px] font-medium">{s.title}</h3>
            {/* Shares of the card, not of a section's words, so the sections line up too. */}
            <Columns role="list" template={`minmax(0,3fr) ${several ? '6rem' : '0'} minmax(0,2fr)`} className="gap-y-1">
              {s.entries.map((e, i) => (
                <BriefRow
                  key={e.item ?? e.run ?? `${e.project}/${e.task}/${i}`}
                  e={e}
                  done={settled(e, waiting)}
                  project={several}
                />
              ))}
            </Columns>
            {more > 0 &&
              (s.part === 'done' ? (
                <span className="text-muted-foreground font-book text-[12px]">and {more} more</span>
              ) : (
                <button
                  type="button"
                  onClick={() => show('comingin', {})}
                  className="text-muted-foreground font-book hover:text-foreground cursor-pointer self-start text-[12px] underline-offset-2 hover:underline"
                >
                  and {more} more in Coming in
                </button>
              ))}
          </div>
        );
      })}
    </section>
  );
});
