// Settings › Skills: the skills Dispatch's agents load (`skill.list`), for one
// project or none, grouped by where they come from, with whether runs and the
// Overseer get each. Read-only: skills are files Claude Code finds.
import { useEffect, useState } from 'react';

import { call, type Project } from '@/core/store';
import { RowCell } from '@/ui/ai/columns';
import { Badge } from '@/ui/badge';
import { Empty, EmptyDescription } from '@/ui/empty';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { Row, Section, useNote, why } from './parts';
import { groupSkills, oneLine, type Skill } from './skills-model';

const DOCS = 'https://code.claude.com/docs/en/skills';

export function Skills({ projects, live }: { projects: Project[]; live: boolean }) {
  // '' is no project: the person's and plugin skills alone.
  const [picked, setPicked] = useState<string | null>(null);
  const project = picked ?? projects[0]?.id ?? '';
  const [skills, setSkills] = useState<{ for: string; list: Skill[] } | null>(null);
  const [note, say] = useNote();
  useEffect(() => {
    if (!live) return;
    let stale = false;
    call('skill.list', { project: project || null }).then(
      (r) => !stale && setSkills({ for: project, list: r.skills }),
      (e) => !stale && say(why(e), 'error')
    );
    return () => {
      stale = true;
    };
  }, [live, project, say]);
  const shown = skills?.for === project ? skills.list : null;

  return (
    <>
      <Section id="skills" aside={note}>
        <Row label="Project">
          <NativeSelect aria-label="Project" value={project} onChange={(e) => setPicked(e.target.value)}>
            {projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name ?? 'A project'}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value="">None</NativeSelectOption>
          </NativeSelect>
        </Row>
      </Section>
      {shown?.length === 0 && (
        <Empty className="p-6 md:p-6">
          <EmptyDescription>
            No skills yet.{' '}
            <a href={DOCS} target="_blank" rel="noreferrer">
              How skills work
            </a>
          </EmptyDescription>
        </Empty>
      )}
      {shown &&
        groupSkills(shown).map((g) => (
          <Section key={g.source} id={`skills-${g.source}`} title={g.title}>
            {g.skills.map((s) => {
              const about = oneLine(s.description);
              return (
                <Row
                  key={s.path}
                  label={s.name}
                  about={about && <span className="block truncate" title={about}>{about}</span>}
                >
                  <RowCell col="runs" className="w-12">
                    {s.runs && <Badge variant="secondary">Runs</Badge>}
                  </RowCell>
                  <RowCell col="overseer" className="w-20">
                    {s.overseer && <Badge variant="secondary">Overseer</Badge>}
                  </RowCell>
                </Row>
              );
            })}
          </Section>
        ))}
    </>
  );
}
