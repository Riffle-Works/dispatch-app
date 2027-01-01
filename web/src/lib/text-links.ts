// A remark plugin that turns words in a message into links (an id, an
// `@handle`) after the Markdown is parsed. It sees text only, so code, in any
// of Markdown's forms, and the links already there stay exactly as written.

/** A piece of text: plain, or a link to draw in its place. */
export type Part = string | { text: string; href: string; title?: string };

type Node = { type: string; value?: string; children?: Node[]; url?: string; title?: string | null };

const isLink = (n: Node) => n.type === 'link' || n.type === 'linkReference';

const plain = (n: Node): string => n.value ?? (n.children ?? []).map(plain).join('');

/** Finds the links in a piece of text; `after` is what the message goes on with. */
export type Split = (text: string, after: () => string) => Part[];

/** Use as `[remarkTextLinks, split]`, after the plugins that parse. */
export function remarkTextLinks(split: Split) {
  const walk = (node: Node, beyond: () => string) => {
    if (!node.children || isLink(node)) return;
    const was = node.children;
    node.children = was.flatMap((child, i): Node[] => {
      const after = () => was.slice(i + 1).map(plain).join('') + beyond();
      if (child.type !== 'text') {
        walk(child, after);
        return [child];
      }
      return split(child.value ?? '', after).map((p) =>
        typeof p === 'string'
          ? { type: 'text', value: p }
          : { type: 'link', url: p.href, title: p.title ?? null, children: [{ type: 'text', value: p.text }] }
      );
    });
  };
  return (tree: Node) => walk(tree, () => '');
}
