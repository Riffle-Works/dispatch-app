// A code block in a message: the kit's CodeBlock, given the block's source.
import type { ComponentProps } from 'react';
import type { ExtraProps } from 'react-markdown';

import { CodeBlock } from '@/ui/ai/code-block';

/** react-markdown's `pre`. The source is read from the parsed tree, not the page. */
export function MessageCode({ node, children }: ComponentProps<'pre'> & ExtraProps) {
  const code = node?.children[0];
  if (code?.type !== 'element') return <pre>{children}</pre>;
  const source = code.children.map((c) => (c.type === 'text' ? c.value : '')).join('');
  const classes = code.properties.className;
  const language = Array.isArray(classes)
    ? classes.map(String).find((c) => c.startsWith('language-'))?.slice('language-'.length)
    : undefined;
  return (
    <div className="my-2">
      {/* The parser ends every block with a newline the message does not have. */}
      <CodeBlock code={source.replace(/\n$/, '')} language={language} />
    </div>
  );
}
