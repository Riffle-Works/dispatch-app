// Settings › Slack: connect a workspace with the two tokens of the person's
// own Slack app, pick the channels whose messages become tasks, choose the
// project, and turn the one reply on or off. All of it is `slack.*`. The
// tokens live in this component only until the core has them; it never sends
// them back.
import { useCallback, useState } from 'react';

import { call, type Project } from '@/core/store';
import { show } from '@/shell/nav';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import { Input } from '@/ui/input';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';

import { Row, Section, useEvery, useNote, why } from './parts';
import { type Channel, standing, type Status, toggled, unsaid, watched, wrongToken } from './slack-model';

const EVERY = 10_000;
/** While it connects: the core starts the connection on its own timer. */
const WHILE_CONNECTING = 2_000;

const nameOf = (p: Project) => p.name || 'Unnamed project';

function Projects({
  projects,
  value,
  disabled,
  onPick,
}: {
  projects: Project[];
  value: string;
  disabled: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <NativeSelect aria-label="Project for Slack tasks" value={value} disabled={disabled} onChange={(e) => onPick(e.target.value)}>
      {!projects.some((p) => p.id === value) && <NativeSelectOption value={value}>Choose a project</NativeSelectOption>}
      {projects.map((p) => (
        <NativeSelectOption key={p.id} value={p.id}>
          {nameOf(p)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

function Channels({ list, picked, onPick }: { list: Channel[]; picked: string[]; onPick: (ids: string[]) => void }) {
  if (!list.length)
    return (
      <p className="text-muted-foreground font-book px-2 py-3 text-[12px]">
        The app is in no channel yet. In Slack, open the channel, type /invite and pick the app, then look again.
      </p>
    );
  return (
    <div role="group" aria-label="Channels" className="flex max-h-60 flex-col overflow-y-auto px-2 py-2">
      {list.map((c) => (
        <label key={c.id} className="flex h-7 items-center gap-2 text-[13px]">
          <Checkbox checked={picked.includes(c.id)} onCheckedChange={() => onPick(toggled(picked, c.id))} />#{c.name}
        </label>
      ))}
    </div>
  );
}

export function Slack({ projects, live }: { projects: Project[]; live: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [app, setApp] = useState('');
  const [bot, setBot] = useState('');
  const [project, setProject] = useState<string | null>(null);
  // The channels the bot is in, once asked, and those ticked.
  const [found, setFound] = useState<{ workspace: string; channels: Channel[] } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, say] = useNote();

  const read = useCallback(async () => {
    try {
      setStatus(await call('slack.status', {}));
    } catch (e) {
      say(why(e), 'error');
    }
  }, [say]);
  const settling = !!status?.connected && status.state !== 'connected';
  useEvery(live ? (settling ? WHILE_CONNECTING : EVERY) : null, () => void read());

  const act = async (words: string, step: () => Promise<string | null>) => {
    setBusy(words);
    try {
      const said = await step();
      if (said) say(said);
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
  };

  /** Ask which channels the app is in: with the token typed, or the saved one. */
  const look = (watching: string[]) =>
    act('Asking Slack…', async () => {
      const r = await call('slack.channels', bot.trim() ? { botToken: bot.trim() } : {});
      setFound({ workspace: r.workspace.name, channels: r.channels });
      const here = r.channels.map((c) => c.id);
      setPicked(watching.length ? watching.filter((id) => here.includes(id)) : here.length === 1 ? here : []);
      return null;
    });

  const into = project ?? status?.project ?? projects[0]?.id ?? '';
  const connect = () =>
    act('Connecting…', async () => {
      setStatus(
        await call('slack.connect', { project: into, appToken: app.trim(), botToken: bot.trim(), channels: picked })
      );
      setApp('');
      setBot('');
      setFound(null);
      return 'Connected to Slack';
    });
  const change = (params: { project?: string; channels?: string[]; replies?: boolean }, said: string) =>
    act('Saving…', async () => {
      setStatus(await call('slack.set', params));
      setFound(null);
      return said;
    });

  if (!status)
    return (
      <Section id="slack" aside={note}>
        <Row label="Slack" about="Asking the core…" />
      </Section>
    );

  if (!status.connected) {
    const wrong = wrongToken(app, bot);
    return (
      <Section id="slack" aside={note}>
        <Row
          label="Bug reports from Slack"
          about="Each message in the channels you pick becomes a task that waits for you. No agent starts on it by itself. When the fix merges, its thread hears once."
        />
        <Row label="App token" about="In your Slack app: Basic Information, App-Level Tokens.">
          <Input
            type="password"
            autoComplete="off"
            aria-label="App token"
            placeholder="xapp-…"
            className="w-56"
            value={app}
            onChange={(e) => setApp(e.target.value)}
          />
        </Row>
        <Row label="Bot token" about="In your Slack app: OAuth & Permissions, once it is installed.">
          <Input
            type="password"
            autoComplete="off"
            aria-label="Bot token"
            placeholder="xoxb-…"
            className="w-56"
            value={bot}
            onChange={(e) => {
              setBot(e.target.value);
              setFound(null);
            }}
          />
        </Row>
        {found && (
          <>
            <Row label={`Channels in ${found.workspace}`} about="Those the app is in.">
              <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void look(picked)}>
                Look again
              </Button>
            </Row>
            <Channels list={found.channels} picked={picked} onPick={setPicked} />
            <Row label="Tasks go to">
              <Projects projects={projects} value={into} disabled={!!busy} onPick={setProject} />
            </Row>
          </>
        )}
        <Row label={wrong ? <span className="text-red">{wrong}</span> : ''}>
          {found ? (
            <Button size="sm" disabled={!live || !!busy || !!wrong || !picked.length || !into} onClick={() => void connect()}>
              {busy ?? 'Connect'}
            </Button>
          ) : (
            <Button size="sm" disabled={!live || !!busy || !!wrong || !app.trim() || !bot.trim()} onClick={() => void look([])}>
              {busy ?? 'Find channels'}
            </Button>
          )}
        </Row>
      </Section>
    );
  }

  const now = standing(status);
  const missed = unsaid(status);
  return (
    <Section id="slack" aside={note}>
      <Row
        label={status.workspace?.name ?? 'Slack'}
        about={<span className={now.bad ? 'text-red' : undefined}>{now.say}</span>}
      >
        {leaving ? (
          <>
            <span className="text-muted-foreground font-book text-[12px]">You’ll need both tokens to connect again.</span>
            <Button size="xs" variant="ghost" onClick={() => setLeaving(false)}>
              Keep
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={!!busy}
              onClick={() =>
                void act('Disconnecting…', async () => {
                  setStatus(await call('slack.disconnect', {}));
                  setLeaving(false);
                  return 'Slack is disconnected';
                })
              }
            >
              Disconnect
            </Button>
          </>
        ) : (
          <Button size="xs" variant="ghost" disabled={!live || !!busy} onClick={() => setLeaving(true)}>
            Disconnect…
          </Button>
        )}
      </Row>
      <Row label="Channels" about={`Each message in ${watched(status)} becomes a task.`}>
        {found ? (
          <>
            <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => setFound(null)}>
              Cancel
            </Button>
            <Button
              size="xs"
              disabled={!!busy || !picked.length}
              onClick={() => void change({ channels: picked }, 'Channels saved')}
            >
              Save
            </Button>
          </>
        ) : (
          <Button size="xs" variant="ghost" disabled={!live || !!busy || !status.canReply} onClick={() => void look(status.channels)}>
            {busy === 'Asking Slack…' ? busy : 'Change'}
          </Button>
        )}
      </Row>
      {found && <Channels list={found.channels} picked={picked} onPick={setPicked} />}
      <Row label="Tasks go to" about="They wait for you there. No agent starts on one unless an automation of yours says so.">
        <Button size="xs" variant="ghost" onClick={() => show('settings', { section: 'automations' })}>
          Automations
        </Button>
        <Projects
          projects={projects}
          value={status.project ?? ''}
          disabled={!live || !!busy}
          onPick={(id) => void change({ project: id }, 'New messages go there')}
        />
      </Row>
      <Row
        label="Tell the thread when its fix merges"
        about={
          status.canReply
            ? 'One reply, once: “A fix for this has merged (pull request #57).”'
            : 'Connect again with the bot token to reply.'
        }
      >
        <Switch
          aria-label="Tell the thread when its fix merges"
          checked={status.replies}
          disabled={!live || !!busy || !status.canReply}
          onCheckedChange={(replies) => void change({ replies }, replies ? 'Threads will hear' : 'Threads won’t hear')}
        />
      </Row>
      {missed && (
        <Row
          label="A reply didn’t get there"
          about={`${missed.error}${missed.state === 'waiting' ? '. It will be tried again.' : '.'}`}
        >
          <Button size="xs" variant="ghost" onClick={() => show('task', { project: missed.project, id: missed.task })}>
            Open the task
          </Button>
        </Row>
      )}
    </Section>
  );
}
