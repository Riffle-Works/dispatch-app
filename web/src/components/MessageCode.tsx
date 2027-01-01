// A code block in a message: the kit's CodeBlock, given the block's source,
// with play where it is a command the person can run.
import { type ComponentProps, useContext } from 'react';
import type { ExtraProps } from 'react-markdown';

import { runnable } from '@/lib/commands';
import { CodeBlock } from '@/ui/ai/code-block';

import { RunCommand } from './RunCommand';
import { RunContext } from './run-context';

/** react-markdown's `pre`. The source is read from the parsed tree, not the page. */
export function MessageCode({ node, children }: ComponentProps<'pre'> & ExtraProps) {
  const from = useContext(RunContext);
  const code = node?.children[0];
  if (code?.type !== 'element') return <pre>{children}</pre>;
  const source = code.children.map((c) => (c.type === 'text' ? c.value : '')).join('');
  const classes = code.properties.className;
  const language = Array.isArray(classes)
    ? classes.map(String).find((c) => c.startsWith('language-'))?.slice('language-'.length)
    : undefined;
  // The parser ends every block with a newline the message does not have.
  const shown = source.replace(/\n$/, '');
  const command = from && runnable(language, shown);
  return (
    <div className="my-2">
      <CodeBlock
        code={shown}
        language={language}
        actions={from && command && <RunCommand command={command} from={from} line={node?.position?.start.line ?? 0} />}
      />
    </div>
  );
}
