// Setup, over the whole window: a splash and a welcome, then a page per step
// with the steps listed down the left (what is done, where you are), and
// Back, Skip and Continue under each. Every step can be skipped; finishing
// or skipping writes the `onboarded` flag (`closeWelcome`) and lands in the
// Overseer with a first prompt in its box. Every change is saved, so a
// restart resumes here. Someone with a team invite link (opened elsewhere,
// or "Create or join a team") gets Your team first. Modeled on
// Rex's first run.
import { invoke } from '@tauri-apps/api/core';
import { ArrowLeftIcon, CheckIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { inTauri } from '@/core/store';
import { cn } from '@/lib/utils';
import { TeamProjects } from '@/panels/team/Projects';
import { Members, Phrase, Start, usePhrase, useTeams } from '@/panels/team/Setup';
import { useInvite } from '@/shell/invite';
import { show } from '@/shell/nav';
import { closeWelcome, useWelcome } from '@/shell/welcome';
import { Button } from '@/ui/button';

import { handOff, Import } from './Import';
import { Linear } from './Linear';
import logo from './logo.png';
import { type Made, madeNow, useMade } from './made';
import { countedSteps, nextStep, type Progress, prevStep, STEP_NAMES, type Step } from './model';
import { Permissions } from './Permissions';
import { Agents, Look, Phone } from './steps';

const SPLASH_MS = 1400;

/** `fill`: the body takes the window's height and scrolls inside itself. */
type Page = { title: string; line?: string; wide?: boolean; fill?: boolean };

const PAGES: Record<Exclude<Step, 'splash' | 'welcome'>, Page> = {
  team: { title: 'Your team', line: 'Create one, or join with the link a teammate sent you.' },
  look: { title: 'Look' },
  agents: { title: 'Connect your agents' },
  permissions: { title: 'Permissions' },
  phone: { title: 'Your iPhone', line: 'Answer agents from anywhere.' },
  linear: { title: 'Connect Linear' },
  bring: {
    title: 'Bring your work',
    line: 'Your Overseer turns open work into tasks.',
    wide: true,
    fill: true,
  },
};

/** Whether a step's work is done, for the tick beside it in the list. */
function finished(step: Step, made: Made): boolean {
  if (step === 'agents') return made.agents;
  if (step === 'permissions') return made.notifications;
  if (step === 'linear') return made.linear;
  return false;
}

export default function Onboarding({ first }: { first: Step }) {
  const resumed = useWelcome().seen;
  const [step, setStep] = useState<Step>(first);
  const [seen, setSeen] = useState<Set<Step>>(() => new Set([...resumed, first]));
  const made = useMade();
  // Saved on every step and choice; read back on launch (`startWelcome`).
  useEffect(() => {
    if (!inTauri || step === 'splash') return;
    const progress: Progress = { step, seen: [...seen], made };
    void invoke('onboarding_progress', { progress }).catch(() => {});
  }, [step, seen, made]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Your team is a step once there is a link or it was asked for, and stays one.
  const invite = useInvite();
  const [joining, setJoining] = useState(() => first === 'team' || resumed.includes('team'));
  useEffect(() => {
    if (invite) setJoining(true);
  }, [invite]);
  const counted = countedSteps(joining);
  const go = (s: Step) => {
    setStep(s);
    setSeen((v) => new Set(v).add(s));
  };
  const ticked = made.proposal?.picks.filter((p) => p.checked).length ?? 0;
  // Adds the ticked projects and starts the Overseer on them; stays here
  // only if something failed, so the person sees what.
  const finish = async () => {
    setBusy(true);
    setFailed(null);
    const err = await handOff();
    setBusy(false);
    if (err && !madeNow().added.length) return setFailed(err);
    closeWelcome();
    show('overseer');
  };

  if (step === 'splash') return <Splash onDone={() => go('welcome')} />;

  return (
    <div className="bg-frame fixed inset-0 z-50 flex" role="dialog" aria-label="Set up Dispatch">
      {step === 'welcome' ? (
        <div className="flex flex-1 flex-col">
          {/* The traffic lights sit here; the strip moves the window. */}
          <div data-tauri-drag-region className="h-10 shrink-0" />
          <Welcome
            onStart={() => go(nextStep('welcome', joining))}
            onInvite={() => {
              setJoining(true);
              go('team');
            }}
            onSkip={closeWelcome}
          />
        </div>
      ) : (
        <>
          <Rail step={step} steps={counted} seen={seen} onGo={go} />
          <main className="flex min-w-0 flex-1 flex-col">
            <div data-tauri-drag-region className="h-10 shrink-0" />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div
                key={step}
                className={cn(
                  'animate-in fade-in slide-in-from-bottom-1 mx-auto flex flex-col px-10 pt-[5vh] pb-6 duration-300',
                  PAGES[step].wide ? 'max-w-[880px]' : 'max-w-[640px]',
                  PAGES[step].fill && 'h-full'
                )}
              >
                <div className="text-muted-foreground text-[11.5px] font-medium tabular-nums">
                  Step {counted.indexOf(step) + 1} of {counted.length}
                </div>
                <h1 className="mt-1.5 text-[24px] font-semibold tracking-[-0.015em]">{PAGES[step].title}</h1>
                {PAGES[step].line && (
                  <p className="text-muted-foreground font-book mt-1 text-[13px]">{PAGES[step].line}</p>
                )}
                <div className={cn('mt-6', PAGES[step].fill && 'flex min-h-[320px] flex-1 flex-col')}>
                  <Body step={step} invite={invite} />
                </div>
              </div>
            </div>
            <footer
              className={cn(
                'mx-auto flex w-full shrink-0 items-center gap-2 px-10 pt-2 pb-7',
                PAGES[step].wide ? 'max-w-[880px]' : 'max-w-[640px]'
              )}
            >
              <Button variant="ghost" size="lg" onClick={() => go(prevStep(step, joining))}>
                <ArrowLeftIcon />
                Back
              </Button>
              <div className="flex-1" />
              {step === 'bring' ? (
                <>
                  {failed && (
                    <span className="text-red font-book max-w-[360px] truncate text-[11.5px]" title={failed}>
                      {failed}
                    </span>
                  )}
                  <Button size="lg" disabled={busy} onClick={() => void finish()}>
                    {ticked ? `Add ${ticked} and open the Overseer` : 'Open the Overseer'}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="lg" onClick={() => go(nextStep(step, joining))}>
                    Skip
                  </Button>
                  <Button size="lg" className="min-w-[112px]" onClick={() => go(nextStep(step, joining))}>
                    Continue
                  </Button>
                </>
              )}
            </footer>
          </main>
        </>
      )}
    </div>
  );
}

function Body({ step, invite }: { step: Step; invite: string | null }): ReactNode {
  switch (step) {
    case 'team':
      return <TeamStep invite={invite} />;
    case 'look':
      return <Look />;
    case 'agents':
      return <Agents />;
    case 'permissions':
      return <Permissions />;
    case 'phone':
      return <Phone />;
    case 'linear':
      return <Linear />;
    case 'bring':
      return <Import />;
    default:
      return null;
  }
}

/** Create a team or join one. Creating shows the recovery phrase first;
 *  then, as after joining, the team itself: who is on it, and Invite.
 *  Continue moves on. */
function TeamStep({ invite }: { invite: string | null }) {
  const phrase = usePhrase();
  const { teams, refresh } = useTeams();
  if (phrase) return <Phrase />;
  if (teams?.length)
    return (
      <div className="-mx-2 flex flex-col gap-3" data-onboarding-team>
        {teams.map((t) => (
          <div key={t.team} className="flex flex-col">
            <Members team={t} all={teams} onChange={refresh} />
            <TeamProjects team={t} />
          </div>
        ))}
      </div>
    );
  return <Start invite={invite} onDone={refresh} />;
}

/** The steps down the left: done ones ticked, this one marked, any one
 *  already seen a click away. "Skip setup" ends it from anywhere. */
function Rail({
  step,
  steps,
  seen,
  onGo,
}: {
  step: Step;
  steps: Step[];
  seen: Set<Step>;
  onGo: (s: Step) => void;
}) {
  const made = useMade();
  const at = steps.indexOf(step);
  return (
    <aside className="border-border-subtle flex w-[216px] shrink-0 flex-col border-r-[0.5px] px-3 pb-5">
      <div data-tauri-drag-region className="h-12 shrink-0" />
      <div className="flex items-center gap-2 px-2 pb-4">
        <img src={logo} alt="" width={20} height={20} draggable={false} />
        <span className="text-[13px] font-semibold">Set up Dispatch</span>
      </div>
      <nav className="flex flex-col gap-px" aria-label="Setup steps">
        {steps.map((s, i) => {
          const done = i < at && finished(s, made);
          const here = s === step;
          return (
            <button
              key={s}
              type="button"
              disabled={!seen.has(s) && i > at}
              onClick={() => onGo(s)}
              aria-current={here ? 'step' : undefined}
              className={cn(
                'flex h-8 items-center gap-2.5 rounded-[6px] px-2 text-left text-[12.5px] transition-colors',
                here
                  ? 'bg-surface-active text-foreground font-medium'
                  : 'text-muted-foreground hover:bg-surface-secondary',
                'disabled:hover:bg-transparent disabled:opacity-60'
              )}
            >
              <span
                className={cn(
                  'flex size-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold tabular-nums',
                  done
                    ? 'bg-primary text-primary-foreground'
                    : here
                      ? 'ring-primary text-primary ring-[1.5px]'
                      : 'ring-border-strong ring-1'
                )}
              >
                {done ? <CheckIcon className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              {STEP_NAMES[s]}
            </button>
          );
        })}
      </nav>
      <div className="mt-auto px-2">
        <div className="bg-border-subtle h-1 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full rounded-full transition-all duration-500"
            style={{ width: `${((at + 1) / steps.length) * 100}%` }}
          />
        </div>
        <Button variant="ghost" size="sm" className="mt-3 -ml-2" onClick={closeWelcome}>
          Skip setup
        </Button>
      </div>
    </aside>
  );
}

/** The logo on the accent's gradient, then the welcome. A click skips it.
 *  Timed from the first animation frame: the window stays hidden (and gets
 *  none) until the first view has data, so the splash is never missed. */
function Splash({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() => (t = setTimeout(onDone, SPLASH_MS)));
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [onDone]);
  return (
    <div
      data-tauri-drag-region
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{
        background: 'radial-gradient(120% 90% at 50% 15%, #60a5fa 0%, var(--accent) 45%, #1e3a8a 100%)',
      }}
      onClick={onDone}
    >
      <img src={logo} alt="Dispatch" width={88} height={88} draggable={false} />
    </div>
  );
}

function Welcome({ onStart, onInvite, onSkip }: { onStart: () => void; onInvite: () => void; onSkip: () => void }) {
  return (
    <div className="animate-in fade-in flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center duration-500">
      <img src={logo} alt="" width={52} height={52} draggable={false} />
      <h1 className="mt-6 text-[26px] font-semibold tracking-[-0.015em]">Get started with Dispatch</h1>
      <p className="text-muted-foreground font-book mt-2 max-w-[400px] text-[14px] leading-[1.5]">
        Agents do the work. You decide.
      </p>
      <Button size="lg" className="mt-8 w-[220px]" onClick={onStart}>
        Continue
      </Button>
      <Button variant="ghost" size="sm" className="mt-2" onClick={onInvite}>
        Create or join a team
      </Button>
      <Button variant="ghost" size="sm" onClick={onSkip}>
        Skip setup
      </Button>
      <p className="text-muted-foreground font-book mt-10 text-[11.5px]">About 2 minutes</p>
    </div>
  );
}
