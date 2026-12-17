// While a Linear sign-in waits for the browser: the link itself, to open
// again or copy, so the person is never left with only "check your browser".
// The core does not repeat the link once given; without it, `restart` makes
// a new one.
import { CheckIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { openOutside } from '@/shell/outside';
import { Button } from '@/ui/button';

export function LinearWaiting({
  url,
  restart,
  size = 'xs',
}: {
  url: string | null;
  restart: () => void;
  size?: 'xs' | 'sm';
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  if (!url)
    return (
      <Button size={size} variant="outline" onClick={restart}>
        <ExternalLinkIcon />
        Open Linear
      </Button>
    );
  return (
    <>
      <Button size={size} variant="outline" onClick={() => void openOutside(url).catch(() => undefined)}>
        <ExternalLinkIcon />
        Open again
      </Button>
      <Button
        size={size}
        variant="ghost"
        onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </>
  );
}
