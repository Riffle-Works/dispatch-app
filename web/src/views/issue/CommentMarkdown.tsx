// A comment's Markdown with `@handle`s and links to things in Dispatch as
// chips. Loaded on first use, like components/MarkdownRender: react-markdown
// stays out of the start-up bundle.
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { idChip } from '@/components/IdText';
import { MessageCode } from '@/components/MessageCode';
import { remarkTextLinks } from '@/lib/text-links';

import { mentionParts } from './activity';

export default function CommentMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, [remarkTextLinks, mentionParts]]}
      urlTransform={(url) => (url.startsWith('mention:') || url.startsWith('dispatch:') ? url : defaultUrlTransform(url))}
      components={{
        pre: MessageCode,
        a: ({ href, children, title, node: _node, ...rest }) =>
          idChip(href, children, title) ??
          (href?.startsWith('mention:') ? (
            <span className="bg-primary/10 text-primary rounded-[4px] px-1 py-px font-medium">{children}</span>
          ) : (
            <a href={href} title={title} target="_blank" rel="noreferrer" {...rest}>
              {children}
            </a>
          )),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
