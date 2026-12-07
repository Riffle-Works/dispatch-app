// Change it with an agent (defaults/mods/customize): the middle of Customize.
// Say what should change and the person's coding agent (Claude or Codex,
// picked here and in the Overseer) starts in a terminal the core holds, in the
// app folder, with those words (`terminal.run`, as the GPUI host's
// `app.customize`). Its conversation then fills this place, typed into
// directly or through the box under it (`terminal.send`). The agent edits
// `panels/<name>/panel.tsx` there; the window reloads each file as it saves,
// and Live lists what changed, with undo.
//
// `show('customize', {draft})` puts words in the box (Files and Live do, for
// "Ask the agent"); `show('customize', {terminal})` shows that conversation.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { StateDot } from '@/components/session-state';
import { call, useCoreState, useList } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import type { Terminal } from '@/panels/sessions/model';
import { ListRow } from '@/ui/ai/list-row';
import { PillButton } from '@/ui/ai/pill';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { Button } from '@/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { type Agent, AGENTS, agentName, OURS, setAgent, startAgent, tilde, useArea } from './area';
import { ago, Heading, PathLine } from './bits';

// The terminal view is lane 2's (panels/terminal), lazy: xterm is its own chunk.
const XTerm = lazy(() => import('@/panels/terminal/XTerm'));

// Things to ask for, by what they change. A chip puts its words in the box.
const EXAMPLES: [string, string[]][] = [
  [
    'Panels',
    ['Add a panel that shows my open pull requests', 'Give the board a compact mode, one line per issue'],
  ],
  ['Look', ['Make the Overseer’s text bigger', 'Add a clock and today’s date to a panel of its own']],
  ['Fix', ['The review-queue panel does not load: fix it']],
];

const agentOf = (t: Terminal): Agent => (t.name?.startsWith('codex') ? 'codex' : 'claude');
const label = (a: Agent) => AGENTS.find((x) => x.id === a)!.label;

export default function Customize() {
  const frame = useFrame();
  const core = useCoreState();
  const home = useArea((a) => a.home);
  const terminals = useList<Terminal>('terminals');
  const args = usePanelArgs<{ draft?: string; terminal?: string }>('customize');
  const [agent, pick] = useState<Agent>(agentName);
  const [draft, setDraft] = useState('');
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  // A draft from "Ask the agent" lands in the box once per call.
  useEffect(() => {
    if (args.draft) setDraft(args.draft);
  }, [args.draft, args._seq]);

  const ours = useMemo(() => terminals.filter((t) => OURS.test(t.name ?? '')), [terminals]);
  const asked =
    args.terminal && !hidden.has(args.terminal) ? ours.find((t) => t.id === args.terminal) : undefined;
  const shown = asked ?? ours.filter((t) => t.state === 'live' && !hidden.has(t.id)).at(-1) ?? null;
  const live = shown?.state === 'live';

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    setError(null);
    try {
      if (shown && live) await call('terminal.send', { terminal: shown.id, text, enter: true });
      else await startAgent(text, agent);
      setDraft('');
    } catch (e) {
      setError(`${label(agent)} did not start: ${String(e)}`);
    }
  };

  const choose = (a: Agent) => {
    pick(a);
    setAgent(a);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Change with an agent">
        <div data-tauri-drag-region className="h-full flex-1" />
        {shown && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              setHidden((h) => new Set(h).add(shown.id));
              show('customize', {});
            }}
          >
            New conversation
          </Button>
        )}
        {shown && live && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void call('terminal.kill', { terminal: shown.id })}
          >
            Stop
          </Button>
        )}
        <ToggleGroup
          value={[agent]}
          onValueChange={(v) => v[0] && choose(v[0] as Agent)}
          aria-label="Agent"
          size="sm"
        >
          {AGENTS.map((a) => (
            <ToggleGroupItem key={a.id} value={a.id} className="px-2 text-[12px]">
              {a.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PanelHeader>

      {core.state !== 'connected' ? (
        <Empty className="m-auto">
          The agent runs in a terminal the core holds; it starts once a core is connected.
        </Empty>
      ) : shown ? (
        <>
          <div className="text-muted-foreground font-book shadow-hairline-bottom flex h-7 shrink-0 items-center gap-2 px-3 text-[11px]">
            <StateDot state={live ? 'working' : 'ended'} className="size-1.5" />
            <span className="text-foreground shrink-0">
              {live ? `${label(agentOf(shown))} is working in the app folder` : 'This conversation ended'}
            </span>
            <span className="min-w-0 truncate font-mono">{tilde(shown.cwd)}</span>
          </div>
          <div className="min-h-0 flex-1 px-2 pt-1 pb-1">
            <Suspense fallback={null}>
              <XTerm key={shown.id} terminal={shown.id} live={live} />
            </Suspense>
          </div>
          <div className="shadow-hairline-top flex shrink-0 flex-col gap-1.5 px-2 pt-2 pb-2">
            <PromptBar
              value={draft}
              onChange={setDraft}
              onSubmit={() => void send()}
              placeholder={live ? `Tell ${label(agentOf(shown))} more` : `Start again with ${label(agent)}`}
              ariaLabel="Message the agent"
            />
            <Examples onPick={setDraft} compact />
            {error && <p className="text-state-failed px-1 text-[12px]">{error}</p>}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-4 pt-8 pb-6">
            <div className="flex flex-col gap-1 px-1">
              <h2 className="text-[15px] font-semibold">What should change?</h2>
              <p className="text-muted-foreground font-book text-[13px] leading-[1.5]">
                Every panel of this window is a file your agent can edit:{' '}
                <span className="font-mono text-[12px]">{tilde(home)}/panels/&lt;name&gt;/panel.tsx</span>.{' '}
                {label(agent)} starts there with your words, the window reloads each file as it saves, and
                Live lists each change with undo.
              </p>
            </div>
            <PromptBar
              value={draft}
              onChange={setDraft}
              onSubmit={() => void send()}
              placeholder="Say it as you would to a person"
              ariaLabel="What should change"
              focusOnMount
            />
            {error && <p className="text-state-failed px-1 text-[12px]">{error}</p>}
            <Examples onPick={setDraft} />
            {ours.length > 0 && (
              <section className="flex flex-col">
                <Heading count={ours.length}>Earlier conversations</Heading>
                {ours
                  .slice(-5)
                  .reverse()
                  .map((t) => (
                    <ListRow
                      key={t.id}
                      role="button"
                      className="h-8 px-2"
                      leading={
                        <StateDot state={t.state === 'live' ? 'working' : 'ended'} className="size-1.5" />
                      }
                      title={<span className="font-normal">{t.argv[1] ?? t.name}</span>}
                      trailing={
                        <span className="text-muted-foreground font-book text-[11px]">
                          {label(agentOf(t))} · {t.state === 'live' ? 'working' : ago(t.startedAtMs ?? 0)}
                        </span>
                      }
                      onClick={() => {
                        setHidden((h) => {
                          const n = new Set(h);
                          n.delete(t.id);
                          return n;
                        });
                        show('customize', { terminal: t.id });
                      }}
                    />
                  ))}
              </section>
            )}
            <PathLine className="px-1" path={home} />
            <p className="text-muted-foreground font-book -mt-2 px-1 text-[11px] leading-[1.5]">
              Nothing shipped is edited: a file there wins over the shipped panel of its name, and moving it
              away brings the shipped one back.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Examples({ onPick, compact = false }: { onPick: (s: string) => void; compact?: boolean }) {
  if (compact) {
    return (
      <div className="flex items-center gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
        <span className="text-muted-foreground shrink-0 text-[11px]">Try</span>
        {EXAMPLES.map(([, list]) => (
          <PillButton key={list[0]} className="h-6 text-[11px]" onClick={() => onPick(list[0])}>
            {list[0]}
          </PillButton>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {EXAMPLES.map(([group, list]) => (
        <section key={group} className="flex flex-col">
          <Heading>{group}</Heading>
          <div className="flex flex-wrap gap-1.5 px-2">
            {list.map((text) => (
              <PillButton key={text} className="h-6 text-[11px]" onClick={() => onPick(text)}>
                {text}
              </PillButton>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
