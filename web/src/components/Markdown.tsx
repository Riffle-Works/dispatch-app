// Markdown, loaded on first use: react-markdown is the heaviest thing a panel
// pulls in, so it stays out of the start-up bundle.
import { lazy, memo, Suspense } from 'react';

import type { Part } from '@/lib/text-links';
import { cn } from '@/lib/utils';

import type { LinkRenderer } from './MarkdownRender';

const Render = lazy(() => import('./MarkdownRender'));

export const Markdown = memo(function Markdown({
  content,
  className,
  link,
  split,
}: {
  content: string;
  className?: string;
  /** Draws chosen links itself (keep it stable: the render is memoized). */
  link?: LinkRenderer;
  /** Finds words outside code to draw as links (keep it stable too). */
  split?: (text: string) => Part[];
}) {
  return (
    <div className={cn('dispatch-md font-book text-[13px] leading-[1.55]', className)}>
      <Suspense fallback={<p className="whitespace-pre-wrap">{content}</p>}>
        <Render content={content} link={link} split={split} />
      </Suspense>
    </div>
  );
});
