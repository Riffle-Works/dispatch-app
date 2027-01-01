// What a panel file in the app folder may import, typed, so an agent's edit
// can be checked with `tsc` before the window loads it.
declare module 'dispatch' {
  export {
    call,
    useCore,
    useList,
    useTasks,
    useRuns,
    useProjects,
    useOverseer,
    useCoreState,
    useCoreEvent,
  } from '@/core/store';
  export { showPage as show } from '@/panels/terminal/open';
}
declare module '@dispatch/ui' {
  export * from '@/shell/panel-kit';
}
