// A screen's project, beside its title: its square, its name and a chevron, as
// the Overseer's own picker reads. The same on every screen that has one.
import { ProjectMark } from '@/components/project-color';
import type { Project } from '@/core/store';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/ui/select';

const ALL = '*';

/** A pick beside a screen's title: words, no box. */
export const PICK =
  'text-muted-foreground hover:text-foreground max-w-44 border-0 bg-transparent px-1.5 text-[13px] font-normal hover:bg-transparent';

export function ProjectPick({
  projects,
  value,
  onChange,
  all = false,
}: {
  projects: readonly Project[];
  /** A project's id; null is every project (`all`). */
  value: string | null;
  onChange: (id: string | null) => void;
  /** Offers every project at once. */
  all?: boolean;
}) {
  if (projects.length < 2) return null;
  const name = projects.find((p) => p.id === value)?.name;
  return (
    <Select value={value ?? ALL} onValueChange={(v) => v && onChange(v === ALL ? null : v)}>
      <SelectTrigger size="sm" aria-label="Project" className={PICK}>
        <span className="flex min-w-0 items-center gap-1.5">
          <ProjectMark id={value} />
          <span className="truncate">{value === null ? 'All' : name || 'Unnamed project'}</span>
        </span>
      </SelectTrigger>
      <SelectContent>
        {all && <SelectItem value={ALL}>All</SelectItem>}
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            <ProjectMark id={p.id} /> {p.name || 'Unnamed project'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
