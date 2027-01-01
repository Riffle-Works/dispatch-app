// Worktrees: where runs put them, when the core removes them, whether it deletes idle build
// output, and how much disk they use, with "Clean up now" behind a dry run
// that lists exactly what goes. The core decides and does all of it
// (`worktrees.*`); this page only shows and asks.
import { useCallback, useEffect, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call } from '@/core/store';
import { Switch } from '@/ui/ai/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { Row, Section, useNote, why } from './parts';

type Settings = CoreMethods['worktrees.settings']['result'];
type Usage = CoreMethods['worktrees.usage']['result'];
type Cleaned = CoreMethods['worktrees.clean']['result'];
type Item = Cleaned['items'][number];

const KINDS: Record<string, string> = {
  run: 'Run worktrees',
  project: 'Project worktrees',
  build: 'Build output inside them',
};

/** `1.2 GB`, `340 MB`. */
export function bytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** The home folder as `~`, so long paths fit. */
function short(path: string): string {
  return path.replace(/^(\/Users\/[^/]+|[A-Z]:\\Users\\[^\\]+)/, '~').replace(/^\/home\/[^/]+/, '~');
}

export function Worktrees({ live }: { live: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [note, say] = useNote();
  useEffect(() => {
    if (!live) return;
    call('worktrees.settings', {}).then(setSettings, (e) => say(why(e), 'error'));
  }, [live, say]);
  /** Store a change; false when the core refused it (the error shows). */
  const change = async (c: CoreMethods['worktrees.configure']['params']) => {
    try {
      setSettings(await call('worktrees.configure', c));
      return true;
    } catch (e) {
      say(why(e), 'error');
      return false;
    }
  };
  const off = !live || !settings;
  return (
    <>
      <Section id="worktrees" aside={note}>
        <Row label="Folder" about="Where new runs put their worktrees.">
          <Input
            key={settings?.folder ?? ''}
            aria-label="Worktree folder"
            disabled={off}
            className="h-7 w-72 font-mono text-[12px]"
            placeholder={settings ? short(settings.defaultFolder) : ''}
            defaultValue={settings?.folder ? short(settings.folder) : ''}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const input = e.currentTarget;
              const next = input.value.trim();
              const now = settings?.folder ? short(settings.folder) : '';
              if (next === now) return;
              void change({ folder: next }).then((ok) => {
                if (!ok) input.value = now;
              });
            }}
          />
        </Row>
        <Row
          label="Remove worktrees"
          about="When a run lands or ends. Its branch keeps local commits; uncommitted work is kept."
        >
          {settings?.cleanup === 'after-days' && (
            <Input
              type="number"
              min={1}
              aria-label="Idle days"
              className="h-7 w-14 text-[12px]"
              defaultValue={settings.afterDays}
              onBlur={(e) => {
                const d = Math.max(1, Math.round(Number(e.target.value) || 1));
                if (d !== settings.afterDays) void change({ afterDays: d });
              }}
            />
          )}
          <NativeSelect
            aria-label="When worktrees are removed"
            disabled={off}
            value={settings?.cleanup ?? 'on-land'}
            onChange={(e) => void change({ cleanup: e.target.value as Settings['cleanup'] })}
          >
            <NativeSelectOption value="on-land">When work lands</NativeSelectOption>
            <NativeSelectOption value="after-days">Also after idle days</NativeSelectOption>
            <NativeSelectOption value="never">Never on its own</NativeSelectOption>
          </NativeSelect>
        </Row>
        <Row
          label="Delete build output"
          about="target/, node_modules and .next in worktrees idle over a day, where git ignores them. The source stays."
        >
          <Switch
            aria-label="Delete idle build output"
            checked={settings?.pruneBuildOutput ?? true}
            disabled={off}
            onCheckedChange={(on) => void change({ pruneBuildOutput: on })}
          />
        </Row>
        <Row
          label="Include project worktrees"
          about="Also clean the worktrees other tools made in your projects (git worktree list): merged and clean ones go; build output in idle ones goes."
        >
          <Switch
            aria-label="Include project worktrees"
            checked={settings?.projects ?? false}
            disabled={off}
            onCheckedChange={(on) => void change({ projects: on })}
          />
        </Row>
      </Section>
      <DiskUse live={live} />
    </>
  );
}

function DiskUse({ live }: { live: boolean }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [plan, setPlan] = useState<Cleaned | null>(null);
  const [busy, setBusy] = useState<'measure' | 'plan' | 'clean' | null>(null);
  const [note, say] = useNote();
  const measure = useCallback(async () => {
    setBusy('measure');
    try {
      setUsage(await call('worktrees.usage', {}));
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
  }, [say]);
  const dryRun = async () => {
    setBusy('plan');
    try {
      setPlan(await call('worktrees.clean', { dryRun: true }));
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
  };
  const going = plan?.items.filter((i) => i.action !== 'keep') ?? [];
  const flagged = plan?.items.filter((i) => i.flagged) ?? [];
  const clean = async () => {
    const only = going.map((i) => i.path);
    setPlan(null);
    setBusy('clean');
    try {
      const done = await call('worktrees.clean', { only });
      const failed = done.items.filter((i) => i.error);
      say(
        failed.length
          ? `Freed ${bytes(done.freedBytes)}; ${failed.length} could not be cleaned`
          : `Freed ${bytes(done.freedBytes)}`,
        failed.length ? 'error' : 'ok'
      );
      if (usage) void measure();
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
  };
  return (
    <Section id="disk" title="Disk use" aside={note}>
      {usage ? (
        usage.kinds.map((k) => (
          <Row key={k.kind} label={KINDS[k.kind] ?? k.kind} about={`${k.count} worktrees`}>
            <span className="text-muted-foreground font-mono text-[12px]">{bytes(k.bytes)}</span>
          </Row>
        ))
      ) : (
        <Row label="Worktrees" about="Measuring reads every file in them, which takes a while on a full disk.">
          <Button size="sm" variant="outline" disabled={!live || busy !== null} onClick={() => void measure()}>
            {busy === 'measure' ? 'Measuring…' : 'Measure'}
          </Button>
        </Row>
      )}
      <Row label="Clean up now" about="Lists what would go first; nothing is removed until you confirm.">
        <Button size="sm" variant="outline" disabled={!live || busy !== null} onClick={() => void dryRun()}>
          {busy === 'plan' ? 'Looking…' : busy === 'clean' ? 'Cleaning…' : 'Clean up now'}
        </Button>
      </Row>
      <AlertDialog open={plan !== null} onOpenChange={(open) => !open && setPlan(null)}>
        <AlertDialogContent className="data-[size=default]:sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {going.length ? `Free ${bytes(plan?.freedBytes ?? 0)}?` : 'Nothing to clean up'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {going.length
                ? `${going.filter((i) => i.action === 'remove').length} worktrees go, and build output in ${going.filter((i) => i.action === 'prune').length} more. Source in kept worktrees stays.`
                : 'No worktree is merged, landed or idle long enough, by your settings.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-[50vh] overflow-y-auto px-4">
            <Items items={going} />
            {flagged.length > 0 && (
              <>
                <h3 className="text-muted-foreground mt-3 mb-1 text-[11px] font-medium">Kept: work would be lost</h3>
                <Items items={flagged} />
              </>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {going.length > 0 && (
              <AlertDialogAction variant="destructive" onClick={() => void clean()}>
                Clean up
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

function Items({ items }: { items: Item[] }) {
  return (
    <ul className="divide-border-subtle divide-y">
      {items.map((i) => (
        <li key={i.path} className="flex items-baseline gap-3 py-1.5 text-[12px]">
          <span className="w-12 shrink-0 font-medium">{i.action === 'prune' ? 'Build' : i.action === 'remove' ? 'Remove' : 'Keep'}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono" title={i.path}>
              {short(i.path)}
            </span>
            <span className="text-muted-foreground font-book block truncate">{i.why}</span>
          </span>
          {i.bytes > 0 && <span className="text-muted-foreground shrink-0 font-mono">{bytes(i.bytes)}</span>}
        </li>
      ))}
    </ul>
  );
}
