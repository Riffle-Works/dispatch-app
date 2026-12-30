// Writes src/links.gen.ts from the Mac app's web/src/lib/links.ts, so a link
// reads, searches and edits the same on both.
//   bun run links

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const OUTPUT_PATH = join(import.meta.dir, '../src/links.gen.ts');
export const SOURCE_PATH = join(import.meta.dir, '../../web/src/lib/links.ts');

export const copied = (source: string): string =>
  `// Copied by mobile/scripts/links.ts from web/src/lib/links.ts. Do not edit by
// hand: change it there and run \`bun run links\`.

${source}`;

if (import.meta.main) {
  writeFileSync(OUTPUT_PATH, copied(readFileSync(SOURCE_PATH, 'utf8')));
  console.log(`wrote ${OUTPUT_PATH}`);
}
