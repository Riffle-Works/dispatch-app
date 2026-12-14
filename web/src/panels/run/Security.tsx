// The run's security pass, after its log: each finding worst first with its
// severity, where (a click shows that line in Changes), why in a line, and the
// suggested fix. Send back to fix hands every finding to the run's agent
// (`run.sendBack` with `security`).
import { CheckIcon, ShieldAlertIcon, ShieldCheckIcon, ShieldIcon } from 'lucide-react';
import { useState } from 'react';

import { call, type Run } from '@/core/store';
import { bySeverity, type Finding, isHigh } from '@/lib/security';
import { cn } from '@/lib/utils';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Spinner } from '@/ui/spinner';

/** States `run.sendBack` takes. */
const SENDABLE = new Set(['checks-failed', 'pr-open', 'ready']);

const severityWord = (s: string) => (s[0]?.toUpperCase() ?? '') + s.slice(1);

function Row({ f, onShow }: { f: Finding; onShow: (f: Finding) => void }) {
  return (
    <li className="flex flex-col gap-0.5 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5">
        <Badge variant={isHigh(f) ? 'destructive' : 'secondary'} className="h-5 px-1.5 text-[11px]">
          {severityWord(f.severity)}
        </Badge>
        <span className="min-w-0 truncate text-[13px] font-medium">{f.title}</span>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => onShow(f)}
          title="Show in Changes"
          className="text-muted-foreground -my-1 ml-auto block max-w-[45%] shrink-0 truncate font-mono"
        >
          {f.file}:{f.line}
        </Button>
      </div>
      <p className="text-muted-foreground font-book line-clamp-1 text-[12px]" title={f.why}>
        {f.why}
      </p>
      <p className="font-book text-[12px] leading-snug [overflow-wrap:anywhere]">
        <span className="text-muted-foreground">Fix: </span>
        {f.fix}
      </p>
    </li>
  );
}

export function Security({ run: r, onShow }: { run: Run; onShow: (f: Finding) => void }) {
  const [sent, setSent] = useState<'sending' | 'sent' | string | null>(null);
  const pass = r.security;
  if (!pass) return null;
  const findings = bySeverity(pass.findings);
  const high = findings.some(isHigh);
  const Icon = pass.status !== 'done' ? ShieldIcon : findings.length === 0 ? ShieldCheckIcon : ShieldAlertIcon;
  const said =
    pass.status === 'running'
      ? 'Reviewing…'
      : pass.status === 'failed'
        ? "Didn't finish"
        : findings.length === 0
          ? 'Nothing found'
          : String(findings.length);

  const sendBack = async () => {
    setSent('sending');
    try {
      await call('run.sendBack', { run: r.id, security: true });
      setSent('sent');
    } catch (e) {
      setSent(`Not sent: ${e}`);
    }
  };

  return (
    <section aria-label="Security" className="mt-5 flex flex-col">
      <h3 className="text-muted-foreground flex h-7 items-center gap-1.5 text-[11px] font-medium">
        <Icon
          className={cn(
            'size-3',
            pass.status === 'done' && findings.length > 0 && (high ? 'text-state-failed' : 'text-state-waiting')
          )}
        />
        Security
        <span className="font-book tabular-nums" title={pass.error ?? undefined}>
          {said}
        </span>
        {pass.status === 'running' && <Spinner className="size-3" />}
        <span className="flex-1" />
        {pass.status === 'done' &&
          findings.length > 0 &&
          SENDABLE.has(r.state) &&
          (sent === 'sent' ? (
            <span className="font-book flex items-center gap-1 text-[12px]">
              <CheckIcon className="size-3" /> Sent back
            </span>
          ) : (
            <Button size="xs" variant={high ? 'default' : 'secondary'} disabled={sent === 'sending'} onClick={() => void sendBack()}>
              Send back to fix
            </Button>
          ))}
      </h3>
      {sent && sent !== 'sending' && sent !== 'sent' && <p className="text-state-failed font-book text-[12px]">{sent}</p>}
      {findings.length > 0 && (
        <ul className="divide-border-subtle flex flex-col divide-y-[0.5px]">
          {findings.map((f, i) => (
            <Row key={`${f.file}:${f.line}:${i}`} f={f} onShow={onShow} />
          ))}
        </ul>
      )}
    </section>
  );
}
