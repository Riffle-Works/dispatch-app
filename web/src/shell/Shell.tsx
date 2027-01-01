// The frame: the sidebar on the window's surface, then the view in a panel
// inset into it, with the `right` column beside views that ask for it, and the
// terminal panel at the right of any. Every
// column resizes by its edge and collapses; widths and states are kept per
// viewer. Keys: ⌘K go to, ⌘\ sidebar, ⌘[ / ⌘] back and forward, ⌥⌘] the right column, ⌘1… the pinned views, ⌘, Settings, C a new task.
// On a first launch the welcome (`src/onboarding`) covers it all.
import { invoke } from '@tauri-apps/api/core';
import {
  Activity,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { inTauri, isLoaded, useCore, useCoreState } from '@/core/store';
import { commandKey, onWindows } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { AskAlerts } from '@/shell/AskAlerts';
import { Boundary } from '@/shell/Boundary';
import { runBench } from '@/shell/bench';
import { ResizeEdge, useFlag, useWidth } from '@/shell/layout';
import { DOCK_MIN, dockWidth } from '@/panels/terminal/model';
import { showPage, useTerminalPanel } from '@/panels/terminal/open';
import { savedChoice, type SideChoice, sideShown, tight } from '@/shell/side';
import { usePanelFiles } from '@/shell/panel-files';
import { preloadIdle } from '@/shell/preload';
import { getPins } from '@/shell/pins';
import { panel, panels, sidePanel } from '@/shell/registry';
import { Sidebar } from '@/shell/Sidebar';
import { type Frame, FrameContext } from '@/shell/frame';
import { forceTheme } from '@/shell/theme';
import { goBack, goForward, show, useView } from '@/shell/nav';
import { isNewTaskKey, openNewTask, useNewTask } from '@/shell/new-task';
import { useAskedRepo } from '@/shell/repo-address';
import { useImportOpen } from '@/shell/import-chats';
import { useHistoryGestures } from '@/shell/NavArrows';
import { useRowId } from '@/shell/row-id';
import { useTaskModal } from '@/shell/task-modal';
import { startWelcome, useWelcome } from '@/shell/welcome';
import { isStep } from '@/onboarding/model';
import { Toaster } from '@/ui/sonner';

const FilePanel = lazy(() => import('@/shell/file-panels'));
const Palette = lazy(() => import('@/shell/Palette'));
const NewTask = lazy(() => import('@/shell/NewTask'));
const RepoAddress = lazy(() => import('@/shell/RepoAddress'));
const ImportChats = lazy(() => import('@/shell/ImportChats'));
const TaskModal = lazy(() => import('@/shell/TaskModal'));
const terminalDock = () => import('@/panels/terminal/Dock');
const TerminalDock = lazy(terminalDock);
const Onboarding = lazy(() => import('@/onboarding/Onboarding'));

export { useFrame } from '@/shell/frame';

/** Tells Rust the first view with data is ready (the window shows then). */
function Interactive() {
  const core = useCoreState();
  const hasLists = useCore((s) => s.lists.projects !== undefined);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || !inTauri) return;
    const settled =
      core.state === 'connected' ? isLoaded() && hasLists : core.state === 'missing' || core.state === 'down';
    if (!settled) return;
    sent.current = true;
    // Committed and laid out; the hidden window gets no animation frames
    // (WebKit pauses them), so say so now and let showing it paint.
    void document.body.offsetHeight;
    void invoke('ready', { what: 'interactive' });
    // Every other panel's chunk, once the first one is on screen and the page is
    // idle, a few at a time: switching is then instant, and launch keeps the CPU.
    preloadIdle([...panels.map((p) => p.preload), terminalDock]);
  }, [core.state, hasLists]);
  return null;
}

function Column({
  width,
  setWidth,
  reset,
  over,
  children,
}: {
  width: number;
  setWidth: (w: number) => void;
  reset: () => void;
  /** Laid over the view, where there is no room beside it. */
  over: boolean;
  children: ReactNode;
}) {
  return (
    <aside
      className={cn('h-full min-h-0 shrink-0', over ? 'bg-background shadow-overlay absolute inset-y-0 right-0 z-30' : 'relative')}
      style={{ width }}
    >
      {children}
      <ResizeEdge side="left" width={width} onWidth={setWidth} onReset={reset} />
    </aside>
  );
}

const SIDE = 'frame.right';

/** The right column: whether it shows (`side.ts`), and showing or hiding it. */
function useSide(main: number, width: number, count: number) {
  const [choice, setChoice] = useState<SideChoice>(() => {
    try {
      return savedChoice(localStorage.getItem(SIDE), localStorage.getItem('frame.right.hidden'));
    } catch {
      return null;
    }
  });
  const [over, setOver] = useState(false);
  // Stays open once it opened itself: finishing the last follow-up moves nothing.
  const waited = useRef(false);
  waited.current ||= count > 0;
  const narrow = tight(main, width);
  const shown = sideShown({ choice, waited: waited.current, tight: narrow, over });
  useEffect(() => {
    if (!narrow) setOver(false);
  }, [narrow]);
  const set = useCallback(
    (show: boolean) => {
      if (narrow) return setOver(show);
      const next = show ? 'shown' : 'hidden';
      setChoice(next);
      try {
        localStorage.setItem(SIDE, next);
      } catch {}
    },
    [narrow]
  );
  return { shown, over: narrow, set };
}

/** An element's width, px, as it changes. */
function useMeasured<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Shell() {
  const view = useView();
  const files = usePanelFiles();
  const [hidden, setHidden] = useFlag('frame.sidebar.hidden');
  const [sideW, setSideW, resetSideW] = useWidth('frame.sidebar.width', 200, 176, 320);
  const [rightW, setRightW, resetRightW] = useWidth('frame.right.width', 280, 200, 420);
  // ⌘K; the palette's chunk loads the first time it opens.
  const [palette, setPalette] = useState<boolean | null>(null);
  const welcome = useWelcome();
  // Loaded on the first task opened, then kept mounted so it can animate closed.
  const taskRef = useTaskModal();
  const taskSeen = useRef(false);
  if (taskRef) taskSeen.current = true;
  const taskOpen = taskSeen.current;
  // New task, the same way.
  const repoAsked = useAskedRepo() !== null;
  const newTask = useNewTask();
  const newTaskSeen = useRef(false);
  if (newTask.open) newTaskSeen.current = true;
  const importSeen = useRef(false);
  if (useImportOpen()) importSeen.current = true;

  const fileName = view.startsWith('file:') ? view.slice(5) : view;
  const file = files.find((f) => f.name === fileName);
  const shown = panel(view) ?? (file ? undefined : panel('overseer'));
  const sides = shown?.sides === true;
  const Right = sidePanel('right');
  const rightFile = Right && files.find((f) => f.name === Right.name);
  // The Overseer opens as the conversation alone until something waits beside it.
  const [main, mainW] = useMeasured<HTMLDivElement>();
  const [room, roomW] = useMeasured<HTMLElement>();
  const terminals = useTerminalPanel();
  const [termW, setTermW, resetTermW] = useWidth('frame.terminal.width', 520, DOCK_MIN, 1600);
  const waits = useCore((s) => Right?.count?.(s) ?? 0);
  const { shown: rightOn, over: rightOver, set: setRight } = useSide(mainW, rightW, waits);
  // Over the view, it goes with it.
  useEffect(() => {
    if (rightOver && !sides) setRight(false);
  }, [rightOver, sides, setRight]);
  useEffect(() => {
    if (!rightOver || !rightOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role=dialog],[role=menu]')) return;
      setRight(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rightOver, rightOn, setRight]);

  // Launch options: screenshots and benches pick the view, theme and board.
  useEffect(() => {
    if (!inTauri) return;
    void invoke<{
      bench: string | null;
      view: string | null;
      theme: string | null;
      board: string | null;
      welcome: string | null;
    }>('launch_options').then((o) => {
      if (o.theme === 'light' || o.theme === 'dark') forceTheme(o.theme);
      if (!o.bench) startWelcome(isStep(o.welcome) ? o.welcome : undefined);
      if (o.board) {
        const [project, mode] = o.board.split(':');
        show('board', { project, mode });
      } else if (o.view) showPage(o.view);
      if (o.bench === 'scroll-list' || o.bench === 'scroll-columns') {
        show('board', {
          project: 'perf',
          mode: o.bench === 'scroll-columns' ? 'columns' : 'list',
          words: '',
        });
      }
      if (o.bench) void runBench(o.bench);
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!commandKey(e) || welcome.open) return;
      // A terminal's program reads Ctrl keys itself; AltGr is Ctrl+Alt to the page.
      if (onWindows && (e.getModifierState('AltGraph') || (e.target instanceof Element && e.target.closest('[data-terminal]')))) return;
      // ⌥ changes e.key (] becomes ‘), so the column goes by the key's place.
      if (e.altKey) {
        if (e.code === 'BracketRight') setRight(!rightOn);
        else return;
      } else if (e.key === 'k') setPalette((o) => !o);
      else if (e.key === '\\') setHidden((h) => !h);
      else if (e.key === '[') goBack();
      else if (e.key === ']') goForward();
      else if (e.key === ',') show('settings');
      else if (/^[1-9]$/.test(e.key)) {
        const p = getPins()[Number(e.key) - 1];
        if (p) show(p);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setHidden, setRight, rightOn, welcome.open]);
  // C: a new task, from any page. Not over a dialog, and not without a core to make it.
  const connected = useCoreState().state === 'connected';
  useEffect(() => {
    if (!connected || welcome.open || taskRef) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isNewTaskKey(e, e.target instanceof Element ? e.target : null)) return;
      if (document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')) return;
      e.preventDefault();
      openNewTask();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [connected, welcome.open, taskRef]);
  useHistoryGestures();

  useRowId();
  const frame: Frame = useMemo(
    () => ({
      sidebarHidden: hidden,
      toggleSidebar: () => setHidden((h) => !h),
      right: { collapsed: !rightOn, toggle: () => setRight(!rightOn), present: sides && !!Right, count: waits },
    }),
    [hidden, rightOn, waits, sides, Right, setHidden, setRight]
  );

  // Views stay mounted once shown (React's <Activity>: hidden ones keep their
  // state and defer their updates), so switching back only shows them.
  const current = file ? `file:${file.name}` : (shown?.name ?? '');
  const visited = useRef(new Set<string>());
  visited.current.add(current);
  const sidesSeen = useRef(false);
  sidesSeen.current ||= sides;
  const render = (key: string) => {
    if (key.startsWith('file:')) {
      const f = files.find((x) => `file:${x.name}` === key);
      return f ? <FilePanel file={f} /> : null;
    }
    const p = panel(key);
    const override = files.find((x) => x.name === key);
    return override ? <FilePanel file={override} /> : p ? <p.Component /> : null;
  };

  return (
    <FrameContext.Provider value={frame}>
      <div className="bg-frame flex h-full">
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          <div className="relative h-full shrink-0" style={{ width: sideW }}>
            <Boundary name="sidebar">
              <Sidebar
                view={view}
                onView={(v) => show(v)}
                onProject={(id) => show('issues', { project: id })}
                files={files}
                onHide={() => setHidden(true)}
              />
            </Boundary>
            <ResizeEdge side="right" width={sideW} onWidth={setSideW} onReset={resetSideW} />
          </div>
        </Activity>
        <main
          ref={room}
          className={cn(
            'bg-background border-border-panel shadow-panel relative my-1.5 mr-1.5 flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[10px] border-[0.5px]',
            hidden && 'ml-1.5'
          )}
        >
          <div ref={main} className="relative flex min-h-0 min-w-0 flex-1">
            <Suspense fallback={null}>
              {[...visited.current].map((key) => (
                <Activity key={key} mode={key === current ? 'visible' : 'hidden'}>
                  <section className="min-h-0 min-w-0 flex-1">
                    <Boundary name={key}>{render(key)}</Boundary>
                  </section>
                </Activity>
              ))}
              {sidesSeen.current && Right && (
                <Activity mode={sides && rightOn ? 'visible' : 'hidden'}>
                  {rightOver && <div aria-hidden className="absolute inset-0 z-20" onClick={() => setRight(false)} />}
                  <Column width={rightW} setWidth={setRightW} reset={resetRightW} over={rightOver}>
                    <Boundary name="right">{rightFile ? <FilePanel file={rightFile} /> : <Right.Component />}</Boundary>
                  </Column>
                </Activity>
              )}
              <Interactive />
            </Suspense>
          </div>
          {terminals.open && (
            <Column width={dockWidth(roomW, termW)} setWidth={setTermW} reset={resetTermW} over={false}>
              <Boundary name="terminal">
                <Suspense fallback={null}>
                  <TerminalDock />
                </Suspense>
              </Boundary>
            </Column>
          )}
        </main>
      </div>
      {welcome.open && (
        <Suspense fallback={<div className="bg-frame fixed inset-0 z-50" />}>
          <Boundary name="welcome">
            <Onboarding first={welcome.step} />
          </Boundary>
        </Suspense>
      )}
      {taskOpen && (
        <Suspense fallback={null}>
          <Boundary name="task">
            <TaskModal />
          </Boundary>
        </Suspense>
      )}
      {newTaskSeen.current && (
        <Suspense fallback={null}>
          <Boundary name="new task">
            <NewTask />
          </Boundary>
        </Suspense>
      )}
      {repoAsked && (
        <Suspense fallback={null}>
          <Boundary name="add a project">
            <RepoAddress />
          </Boundary>
        </Suspense>
      )}
      {importSeen.current && (
        <Suspense fallback={null}>
          <Boundary name="import">
            <ImportChats />
          </Boundary>
        </Suspense>
      )}
      <Toaster position="bottom-right" />
      <AskAlerts />
      {palette !== null && (
        <Suspense fallback={null}>
          <Palette open={palette} onOpenChange={setPalette} />
        </Suspense>
      )}
    </FrameContext.Provider>
  );
}
