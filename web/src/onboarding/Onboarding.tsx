// The first-run welcome, over the whole window: a splash, then one page per
// step (how it looks, agents and notifications, bringing work in, the phone,
// the keys). Every step can be skipped; finishing or skipping writes the
// `onboarded` flag (`closeWelcome`). Modeled on Rex's first run.
import { ArrowLeftIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import { show } from '@/shell/nav';
import { closeWelcome } from '@/shell/welcome';
import { Button } from '@/ui/button';

import logo from './logo.png';
import { COUNTED, nextStep, prevStep, type Step } from './model';
import { Agents, Done, Look, Phone, Work } from './steps';

const SPLASH_MS = 1400;

const PAGES: Record<Exclude<Step, 'splash' | 'welcome'>, { title: string; line: string; body: () => ReactNode }> = {
  look: { title: 'Make it yours', line: 'Change these any time in Settings.', body: () => <Look /> },
  agents: {
    title: 'Agents and permissions',
    line: 'One click each. Nothing else on your Mac changes.',
    body: () => <Agents />,
  },
  work: {
    title: 'Bring your work',
    line: 'Add the folders you work in, connect Linear, or let an agent do it.',
    body: () => <Work />,
  },
  phone: {
    title: 'Dispatch on your iPhone',
    line: 'See what your agents need and answer them from anywhere.',
    body: () => <Phone />,
  },
  done: { title: 'You’re all set', line: 'Three things to know.', body: () => <Done /> },
};

export default function Onboarding({ first }: { first: Step }) {
  const [step, setStep] = useState<Step>(first);
  const finish = () => {
    closeWelcome();
    show('overseer');
  };

  if (step === 'splash') return <Splash onDone={() => setStep('welcome')} />;

  return (
    <div className="bg-frame fixed inset-0 z-50 flex flex-col" role="dialog" aria-label="Welcome to Dispatch">
      {/* The traffic lights sit here; the strip moves the window. */}
      <div data-tauri-drag-region className="h-10 shrink-0" />
      {step === 'welcome' ? (
        <Welcome onStart={() => setStep('look')} onSkip={closeWelcome} />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div
              key={step}
              className="animate-in fade-in slide-in-from-bottom-1 mx-auto flex max-w-[560px] flex-col px-6 pt-[6vh] pb-6 duration-300"
            >
              <Dots step={step} />
              <h1 className="mt-5 text-[22px] font-semibold tracking-[-0.01em]">{PAGES[step].title}</h1>
              <p className="text-muted-foreground font-book mt-1 text-[13px]">{PAGES[step].line}</p>
              <div className="mt-6">{PAGES[step].body()}</div>
            </div>
          </div>
          <footer className="mx-auto flex w-full max-w-[560px] shrink-0 items-center gap-2 px-6 pt-2 pb-8">
            <Button variant="ghost" size="icon" aria-label="Back" onClick={() => setStep(prevStep(step))}>
              <ArrowLeftIcon />
            </Button>
            <div className="flex-1" />
            {step === 'done' ? (
              <Button size="lg" onClick={finish}>
                Start using Dispatch
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="lg" onClick={closeWelcome}>
                  Skip setup
                </Button>
                <Button size="lg" onClick={() => setStep(nextStep(step))}>
                  Continue
                </Button>
              </>
            )}
          </footer>
        </>
      )}
    </div>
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
        background:
          'radial-gradient(120% 90% at 50% 15%, #60a5fa 0%, var(--accent) 45%, #1e3a8a 100%)',
      }}
      onClick={onDone}
    >
      <img
        src={logo}
        alt="Dispatch"
        width={88}
        height={88}
        draggable={false}
      />
    </div>
  );
}

function Welcome({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="animate-in fade-in flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center duration-500">
      <img src={logo} alt="" width={52} height={52} draggable={false} />
      <h1 className="mt-6 text-[26px] font-semibold tracking-[-0.015em]">Get started with Dispatch</h1>
      <p className="text-muted-foreground font-book mt-2 max-w-[400px] text-[14px] leading-[1.5]">
        Hand your agents work, see what they did, and step in only when they need you.
      </p>
      <Button size="lg" className="mt-8 w-[220px]" onClick={onStart}>
        Continue
      </Button>
      <Button variant="ghost" size="sm" className="mt-2" onClick={onSkip}>
        Skip for now
      </Button>
    </div>
  );
}

function Dots({ step }: { step: Step }) {
  const at = COUNTED.indexOf(step);
  return (
    <div className="flex gap-1.5" aria-label={`Step ${at + 1} of ${COUNTED.length}`}>
      {COUNTED.map((s, i) => (
        <span
          key={s}
          className={cn(
            'h-1 rounded-full transition-all duration-300',
            i === at ? 'bg-primary w-5' : i < at ? 'bg-primary/40 w-1.5' : 'bg-border-strong w-1.5'
          )}
        />
      ))}
    </div>
  );
}
