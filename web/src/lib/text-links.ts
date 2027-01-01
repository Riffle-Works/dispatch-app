// A remark plugin that turns words in a message into links (an id, an
// `@handle`) after the Markdown is parsed. It sees text only, so code, in any
// of Markdown's forms, and the links already there stay exactly as written.

/** A piece of text: plain, or a link to draw in its place. */
export type Part = string | { text: string; href: string; title?: string };

type Node = { type: string; value?: string; children?: Node[]; url?: string; title?: string | null };

const isLink = (n: Node) => n.type === 'link' || n.type === 'linkReference';

/** Use as `[remarkTextLinks, split]`, after the plugins that parse. */
export function remarkTextLinks(split: (text: string) => Part[]) {
  const walk = (node: Node) => {
    if (!node.children || isLink(node)) return;
    node.children = node.children.flatMap((child): Node[] => {
      if (child.type !== 'text') {
        walk(child);
        return [child];
      }
      return split(child.value ?? '').map((p) =>
        typeof p === 'string'
          ? { type: 'text', value: p }
          : { type: 'link', url: p.href, title: p.title ?? null, children: [{ type: 'text', value: p.text }] }
      );
    });
  };
  return walk;
}
