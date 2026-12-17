// Settings › Connectors: the MCP servers a project's agents could get, read
// by the core from Claude Code's and Codex's config (`connector.list`), with
// a switch each for the project's runs and its Overseer (`connector.set`).
// The core never sends a server's arguments, headers or tokens.
import { useCallback, useEffect, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, type Project } from '@/core/store';
import { openOutside } from '@/shell/outside';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { about, type Connector, gets, pick, replace, turned, type Who } from './connectors-model';
import { Row, Section, useNote, why } from './parts';

const DOCS = 'https://code.claude.com/docs/en/mcp';
const SAVED = 'settings.connectors.project';

function saved(): string | null {
  try {
    return localStorage.getItem(SAVED);
  } catch {
    return null;
  }
}

export function Connectors({ projects, live }: { projects: Project[]; live: boolean }) {
  const [chosen, setChosen] = useState<string | null>(saved);
  const project = pick(
    projects.map((p) => p.id),
    chosen
  );
  const [list, setList] = useState<{ project: string; connectors: Connector[]; problems: string[] } | null>(
    null
  );
  const [note, say] = useNote();

  const choose = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(SAVED, id);
    } catch {}
  };

  const load = useCallback(
    async (p: string) => {
      try {
        const r = await call('connector.list', { project: p });
        setList({ project: p, connectors: r.connectors, problems: r.problems });
      } catch (e) {
        say(why(e), 'error');
      }
    },
    [say]
  );
  useEffect(() => {
    if (live && project) void load(project);
  }, [live, project, load]);

  const set = async (c: Connector, who: Who, on: boolean) => {
    if (!project) return;
    // Shown at once; put back if the core refuses.
    setList((l) => l && { ...l, connectors: replace(l.connectors, turned(c, who, on)) });
    try {
      const next = await call('connector.set', {
        project,
        name: c.name,
        ...(who === 'runs' ? { runs: on } : { overseer: on }),
      });
      setList((l) => (l && l.project === project ? { ...l, connectors: replace(l.connectors, next) } : l));
    } catch (e) {
      setList((l) => l && { ...l, connectors: replace(l.connectors, c) });
      say(why(e), 'error');
    }
  };

  // Last project's list stays up while the next one loads.
  const shown = list?.connectors ?? null;
  const stale = list?.project !== project;
  return (
    <Section id="connectors" aside={note}>
      {projects.length > 1 && (
        <Row label="Project">
          <NativeSelect aria-label="Project" value={project ?? ''} onChange={(e) => choose(e.target.value)}>
            {projects.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name || 'Unnamed project'}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Row>
      )}
      {!project && <Empty>No projects yet.</Empty>}
      {project && shown?.length === 0 && (
        <Empty>
          No MCP servers are set up in Claude Code or Codex.{' '}
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0 text-[12px]"
            onClick={() => void openOutside(DOCS).catch(() => undefined)}
          >
            How to add one
          </Button>
        </Empty>
      )}
      {shown?.map((c) => (
        <Row key={c.name} label={c.name} about={about(c)}>
          <Toggle
            label="Runs"
            server={c.name}
            checked={gets(c, 'runs')}
            disabled={!live || stale || !c.available}
            onChange={(on) => void set(c, 'runs', on)}
          />
          <Toggle
            label="Overseer"
            server={c.name}
            checked={gets(c, 'overseer')}
            disabled={!live || stale || !c.available}
            onChange={(on) => void set(c, 'overseer', on)}
          />
        </Row>
      ))}
      {list?.problems.map((p) => (
        <Empty key={p} className="text-red">
          {p}
        </Empty>
      ))}
    </Section>
  );
}

function Toggle({
  label,
  server,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  server: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="text-muted-foreground font-book flex items-center gap-1.5 pl-2 text-[12px]">
      {label}
      <Switch
        aria-label={`${server}: ${label}`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </label>
  );
}
