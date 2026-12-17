// Making or changing an automation: its name, what starts it, what it does,
// and what it may do without asking. A new one is made off, so a dry run can
// show what it would do before it fires.
import { useState } from 'react';

import { call } from '@/core/store';
import { Alert, AlertDescription } from '@/ui/alert';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import { Field, FieldLabel } from '@/ui/field';
import { Input } from '@/ui/input';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';
import { Textarea } from '@/ui/textarea';

import { why } from '../settings/parts';
import { core } from './core';
import { type Automation } from './Detail';
import { actOnShown, GRANTS, steerWarning, type Trigger, TRIGGERS, triggerExtra, triggerOf } from './model';

/** What the form starts from: a template, an automation, or nothing. */
export type Draft = {
  /** Changing this automation (its id). */
  id?: string;
  /** Making one from this built-in automation (its key). */
  template?: string;
  name: string;
  trigger: Trigger;
  instructions: string;
  grants: string[];
  /** Changing it: the fingerprint of the version the form started from. */
  fingerprint?: string;
};

export const BLANK: Draft = {
  name: '',
  trigger: { on: 'schedule', cron: '0 2 * * *' },
  instructions: '',
  grants: [],
};

const EXTRA: Record<string, { label: string; placeholder: string }> = {
  schedule: { label: 'Cron (UTC)', placeholder: '0 2 * * *' },
  'task.status': { label: 'To status (optional)', placeholder: 'done' },
  'slack.message': { label: 'Slack channel', placeholder: 'C0123456' },
};

export function AutomationForm({
  project,
  draft,
  onClose,
  onSaved,
  onChanged,
}: {
  project: string;
  draft: Draft | null;
  onClose: () => void;
  onSaved: (id: string) => void;
  /** It changed since the form opened: the new version, to approve. */
  onChanged: (latest: Automation) => void;
}) {
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {draft && (
          <Body
            key={draft.id ?? draft.template ?? 'new'}
            project={project}
            draft={draft}
            onClose={onClose}
            onSaved={onSaved}
            onChanged={onChanged}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  project,
  draft,
  onClose,
  onSaved,
  onChanged,
}: {
  project: string;
  draft: Draft;
  onClose: () => void;
  onSaved: (id: string) => void;
  onChanged: (latest: Automation) => void;
}) {
  const [name, setName] = useState(draft.name);
  const [on, setOn] = useState(draft.trigger.on);
  const [extra, setExtra] = useState(triggerExtra(draft.trigger));
  const [instructions, setInstructions] = useState(draft.instructions);
  const [grants, setGrants] = useState<string[]>(draft.grants);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trigger = triggerOf(on, extra);
  const ready = name.trim() !== '' && instructions.trim() !== '' && trigger !== null;
  const warning = steerWarning(on, grants);
  // A second press saves it: the first only shows it was read.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const confirming = warning !== null && confirmed === `${on}|${grants.join()}`;
  const editing = draft.id !== undefined;

  const save = async () => {
    if (!ready || busy) return;
    if (warning && !confirming) {
      setConfirmed(`${on}|${grants.join()}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const fields = { name: name.trim(), trigger, instructions: instructions.trim(), grants };
      if (draft.id !== undefined && draft.fingerprint !== undefined) {
        // Only over the version the form started from.
        const shown = { id: draft.id, fingerprint: draft.fingerprint };
        const r = await actOnShown<Automation>(core, project, shown, 'automation.set', {
          id: draft.id,
          ...fields,
        });
        if (r.done) onSaved(draft.id);
        else onChanged(r.latest);
        return;
      }
      const made = await call('automation.set', {
        project,
        template: draft.template ?? null,
        ...fields,
        enabled: false,
      });
      onSaved(made.id);
    } catch (e) {
      setError(why(e));
      setBusy(false);
    }
  };

  const more = EXTRA[on];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit automation' : 'New automation'}</DialogTitle>
        {!editing && <DialogDescription>Made off. Dry-run it, then turn it on.</DialogDescription>}
      </DialogHeader>
      <DialogBody>
        <Field>
          <FieldLabel htmlFor="automation-name">Name</FieldLabel>
          <Input id="automation-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <div className="flex gap-3">
          <Field className="flex-1">
            <FieldLabel htmlFor="automation-trigger">When</FieldLabel>
            <NativeSelect
              id="automation-trigger"
              value={on}
              onChange={(e) => {
                setOn(e.target.value);
                setExtra(e.target.value === 'schedule' ? '0 2 * * *' : '');
              }}
            >
              {TRIGGERS.map((t) => (
                <NativeSelectOption key={t.on} value={t.on}>
                  {t.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {more && (
            <Field className="flex-1">
              <FieldLabel htmlFor="automation-extra">{more.label}</FieldLabel>
              <Input
                id="automation-extra"
                value={extra}
                placeholder={more.placeholder}
                spellCheck={false}
                className="font-mono text-[12px]"
                onChange={(e) => setExtra(e.target.value)}
              />
            </Field>
          )}
        </div>
        <Field>
          <FieldLabel htmlFor="automation-instructions">Instructions</FieldLabel>
          <Textarea
            id="automation-instructions"
            value={instructions}
            className="max-h-48 min-h-24"
            onChange={(e) => setInstructions(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel>Without asking</FieldLabel>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {GRANTS.map((g) => (
              <label key={g.kind} className="font-book flex items-center gap-2 text-[13px]">
                <Checkbox
                  checked={grants.includes(g.kind)}
                  onCheckedChange={(checked) =>
                    setGrants((all) => (checked ? [...all, g.kind] : all.filter((k) => k !== g.kind)))
                  }
                />
                {g.label}
              </label>
            ))}
          </div>
        </Field>
        {warning && (
          <Alert variant="destructive">
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        )}
      </DialogBody>
      <DialogFooter
        leading={error && <span className="text-red font-book truncate text-[12px]">{error}</span>}
      >
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready || busy}>
          {confirming ? (editing ? 'Save anyway' : 'Create anyway') : editing ? 'Save' : 'Create'}
        </Button>
      </DialogFooter>
    </form>
  );
}
