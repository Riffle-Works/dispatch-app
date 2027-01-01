// Who on a team may reach the agents on this machine: Deny, Always ask, or let
// the Overseer decide (with your own rules for it to go by), and what was
// decided lately, by whom and why, with End for a conversation you allowed.
// Settings' Team page shows all of it (`TeamConnections`); the Team page shows
// the setting in a line (`ConnectionsLine`).
import { useEffect, useState } from 'react';

import { useNamer } from '@/components/attention';
import { type Connection, decided, endable, type Mode, MODES, modeTitle, whoAsks } from '@/components/connections';
import { ago, refusal, useCoreRead } from '@/components/mail';
import { call } from '@/core/store';
import { show } from '@/shell/nav';
import { Columns, ColumnsRow } from '@/ui/ai/columns';
import { Button } from '@/ui/button';
import { Field, FieldLabel } from '@/ui/field';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Textarea } from '@/ui/textarea';

const EVENTS = ['connection.', 'team.'];
/** The record's rows before Show more, and how many it reads. */
const FEW = 4;
const MOST = 50;

function usePolicy(team: string) {
  const { data, error, refresh } = useCoreRead(() => call('connection.policy', {}), EVENTS, team);
  return { policy: data?.teams.find((t) => t.team === team) ?? null, error, refresh };
}

/** The setting in one line, with the way to change it. */
export function ConnectionsLine({ team }: { team: string }) {
  const { policy } = usePolicy(team);
  if (!policy) return null;
  return (
    <div className="flex h-8 items-center gap-2 px-2 text-[13px]" data-connections={policy.mode}>
      <span className="font-book min-w-0 truncate">When a teammate’s agent contacts yours</span>
      <span className="flex-1" />
      <span className="text-muted-foreground font-book shrink-0 text-[12px]">{modeTitle(policy.mode)}</span>
      <Button size="xs" variant="ghost" onClick={() => show('settings', { section: 'team' })}>
        Change
      </Button>
    </div>
  );
}

export function TeamConnections({ team }: { team: string }) {
  const { policy, error, refresh } = usePolicy(team);
  const [picked, setPicked] = useState<Mode | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  if (!policy) return error ? <p className="text-state-failed font-book px-2 text-[12px]">{error}</p> : null;

  const set = async (change: { mode?: Mode; rules?: string }) => {
    setFailed(null);
    try {
      await call('connection.policy', { team, ...change });
      refresh();
      return true;
    } catch (e) {
      setFailed(refusal(e));
      return false;
    }
  };
  // The pick shows at once and goes back if the core refuses it.
  const pick = async (mode: Mode) => {
    setPicked(mode);
    await set({ mode });
    setPicked(null);
  };
  const mode = picked ?? policy.mode;
  const heading = `connections-${team}`;
  return (
    <section className="flex flex-col gap-2 px-2 pt-3" data-connections={mode}>
      <div>
        <h3 id={heading} className="text-[13px] font-medium">
          When a teammate’s agent contacts yours
        </h3>
        <p className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">
          For your agents on this Mac. Each teammate sets their own.
        </p>
      </div>
      <RadioGroup
        aria-labelledby={heading}
        value={mode}
        onValueChange={(v) => void pick(v as Mode)}
        disabled={picked !== null}
        className="gap-2"
      >
        {MODES.map((m) => (
          <FieldLabel key={m.value} htmlFor={`${heading}-${m.value}`}>
            <Field orientation="horizontal" data-mode={m.value}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[13px] font-medium">{m.title}</span>
                <span className="text-muted-foreground font-book text-[12px] leading-[1.45]">{m.about}</span>
              </div>
              <RadioGroupItem id={`${heading}-${m.value}`} value={m.value} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {mode === 'overseer' && <Rules key={policy.rules} id={`${heading}-rules`} rules={policy.rules} save={(rules) => set({ rules })} />}
      {failed && <p className="text-state-failed font-book text-[12px]">Not changed: {failed}</p>}
      <Lately team={team} />
    </section>
  );
}

/** What the Overseer goes by when it decides, in the person's words. */
function Rules({ id, rules, save }: { id: string; rules: string; save: (rules: string) => Promise<boolean> }) {
  const [text, setText] = useState(rules);
  const [busy, setBusy] = useState(false);
  const changed = text.trim() !== rules.trim();
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor={id} className="text-[12px]">
        Your rules for it
      </FieldLabel>
      <Textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Questions about the API are fine. Ask me about anything to do with billing."
        maxLength={2000}
        rows={3}
        className="text-[13px]"
      />
      {changed && (
        <Button
          size="xs"
          className="self-start"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void save(text.trim()).finally(() => setBusy(false));
          }}
        >
          Save rules
        </Button>
      )}
    </div>
  );
}

/** Who reached your agents lately, or tried to. */
function Lately({ team }: { team: string }) {
  const { data, error, refresh } = useCoreRead(() => call('connection.list', { team, limit: MOST }), EVENTS, team);
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [team]);
  if (error && !data) return <p className="text-state-failed font-book text-[12px]">{error}</p>;
  const rows = data?.connections ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col pt-1">
      <h4 className="text-muted-foreground flex h-7 items-center text-[11px] font-medium">Lately</h4>
      <Columns role="list" template="minmax(0,1fr) repeat(3,auto)">
        {rows.slice(0, all ? MOST : FEW).map((c) => (
          <Row key={c.id} c={c} onEnded={refresh} />
        ))}
      </Columns>
      {!all && rows.length > FEW && (
        <Button size="xs" variant="ghost" className="self-start" onClick={() => setAll(true)}>
          Show {rows.length - FEW} more
        </Button>
      )}
    </div>
  );
}

function Row({ c, onEnded }: { c: Connection; onEnded: () => void }) {
  const mine = useNamer()({ kind: 'connection', project: c.project, session: c.to.split('/').pop() });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const end = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await call('connection.end', { connection: c.id });
      onEnded();
    } catch (e) {
      setFailed(refusal(e));
    }
    setBusy(false);
  };
  return (
    <ColumnsRow role="listitem" name="connection" className="font-book gap-y-0.5 py-1.5 text-[12px]" data-connection={c.state}>
        <span className="min-w-0 truncate text-[13px]">
          <span className="font-medium">{whoAsks(c)}</span>
          <span className="text-muted-foreground"> to {mine.name}</span>
        </span>
        <span data-col="decided" className="text-muted-foreground">
          {decided(c)}
        </span>
        <span data-col="time" className="text-muted-foreground text-right tabular-nums">
          {ago(c.lastMs)}
        </span>
        <span data-col="end" className="flex">
        {endable(c, Date.now()) && (
          <Button size="xs" variant="ghost" className="-my-1" disabled={busy} onClick={() => void end()}>
            End
          </Button>
        )}
        </span>
      <p className="text-muted-foreground col-span-full line-clamp-2 [overflow-wrap:anywhere]">
        “{c.said}”{c.count > 1 && ` · ${c.count} messages`}
      </p>
      {c.by === 'overseer' && c.why && <p className="text-muted-foreground col-span-full [overflow-wrap:anywhere]">Overseer: {c.why}</p>}
      {failed && <p className="text-state-failed col-span-full">Not ended: {failed}</p>}
    </ColumnsRow>
  );
}
