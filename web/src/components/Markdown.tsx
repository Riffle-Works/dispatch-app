// Markdown, loaded on first use: react-markdown is the heaviest thing a panel
// pulls in, so it stays out of the start-up bundle.
import { lazy, memo, Suspense } from 'react';

import { cn } from '@/lib/utils';

import type { LinkRenderer } from './MarkdownRender';

const Render = lazy(() => import('./MarkdownRender'));

export const Markdown = memo(function Markdown({
  content,
  className,
  link,
}: {
  content: string;
  className?: string;
  /** Draws chosen links itself (keep it stable: the render is memoized). */
  link?: LinkRenderer;
}) {
  return (
    <div className={cn('dispatch-md font-book text-[13px] leading-[1.55]', className)}>
      <Suspense fallback={<p className="whitespace-pre-wrap">{content}</p>}>
        <Render content={content} link={link} />
      </Suspense>
    </div>
  );
});
