// What a web mod may import, typed, so an agent's edit is checked by `tsc`.
declare module 'dispatch' {
  export { call, useCore, useTasks, useProjects, useOverseer, useCoreState } from '@/core/store';
}
declare module '@dispatch/ui' {
  export { Badge } from '@/ui/badge';
  export { Button } from '@/ui/button';
  export { cn } from '@/lib/utils';
  export { EmptyState } from '@/ui/chrome/empty-state';
  export { GroupHeader } from '@/ui/ai/group-header';
  export { LabelPill, Pill, PillButton } from '@/ui/ai/pill';
  export { ListRow } from '@/ui/ai/list-row';
  export { Markdown } from '@/components/Markdown';
  export { PriorityGlyph, StatusGlyph, statusLabel } from '@/components/task-glyphs';
  export { ScrollArea } from '@/ui/scroll-area';
}
