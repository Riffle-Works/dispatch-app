import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@/styles/tailwind.css';
import '@/styles/tokens.css';
import '@/styles/markdown.css';
import '@/styles/global.css';
import { createRoot } from 'react-dom/client';
import { Markdown } from '@/components/Markdown';
const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme')!;
document.documentElement.style.colorScheme = q.get('theme')!;
const md = `The relay is failing its health check. Run this to see why:

\`\`\`sh
if [ -n "$RELAY" ]; then
    curl --fail --silent --header "Accept: application/json" --header "X-Trace: on" "https://relay.example.com/v1/health/${'9f8e7d6c5b4a'.repeat(9)}?verbose=true"
fi
\`\`\`

Then set \`retries\` in the config:

\`\`\`json
{ "retries": 3, "endpoints": ["https://relay-a.example.com/v1/health", "https://relay-b.example.com/v1/health"] }
\`\`\`

1. Restart it:

   \`\`\`
   relay restart
   \`\`\`
`;
(window as any).md = md;
createRoot(document.getElementById('root')!).render(<div id="col" className="bg-background text-foreground p-5"><Markdown content={md} /></div>);
