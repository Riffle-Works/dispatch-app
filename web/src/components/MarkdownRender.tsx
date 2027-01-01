import type { ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { type Part, remarkTextLinks } from '@/lib/text-links';

import { MessageCode } from './MessageCode';

/** Draws a link itself (an id chip), or returns undefined for a plain link. */
export type LinkRenderer = (href: string | undefined, children: ReactNode, title?: string) => ReactNode | undefined;

// `dispatch:` links name things in the app; every other link is sanitized as usual.
const keepDispatch = (url: string) => (url.startsWith('dispatch:') ? url : defaultUrlTransform(url));

export default function MarkdownRender({
  content,
  link,
  split,
}: {
  content: string;
  link?: LinkRenderer;
  split?: (text: string) => Part[];
}) {
  const components: Components = link
    ? {
        pre: MessageCode,
        a: ({ href, title, children, node: _node, ...rest }) =>
          link(href, children, title) ?? (
            <a href={href} title={title} {...rest}>
              {children}
            </a>
          ),
      }
    : { pre: MessageCode };
  return (
    <ReactMarkdown
      remarkPlugins={split ? [remarkGfm, [remarkTextLinks, split]] : [remarkGfm]}
      components={components}
      urlTransform={link ? keepDispatch : undefined}
    >
      {content}
    </ReactMarkdown>
  );
}
