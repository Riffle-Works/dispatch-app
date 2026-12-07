// Settings › iPhone (docs/settings-iphone.md): show a one-time pairing code
// for the Dispatch iPhone app, list the paired phones and unpair one. All of
// it is `phone.pair`, `phone.list` and `phone.revoke`. The code's link holds a
// secret: it lives only in this component's state while it is on screen.
import { CheckIcon, CopyIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { Empty } from '@/components/Empty';
import { call } from '@/core/store';
import { Button } from '@/ui/button';

import { ago, Row, Section, useEvery, useNote, why } from './parts';
import { Qr } from './Qr';

type List = CoreMethods['phone.list']['result'];
type Code = CoreMethods['phone.pair']['result'];

const EVERY = 10_000;
const WHILE_CODE = 2_000;

function linkLine(l: List | null): string {
  if (!l) return '';
  const where = `Through ${l.relay}`;
  switch (l.link.state) {
    case 'off':
      return 'The phone link is off (DISPATCH_REMOTE=off).';
    case 'idle':
      return `${where}: idle until a phone pairs.`;
    case 'error':
      return `${where}: ${l.link.error ?? 'error'}.`;
    default:
      return `${where}: ${l.link.state}.`;
  }
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function Phone({ live }: { live: boolean }) {
  const [list, setList] = useState<List | null>(null);
  const [code, setCode] = useState<Code | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [note, say] = useNote();
  const before = useRef(0);

  const read = useCallback(async () => {
    try {
      const l = await call('phone.list', {});
      setList(l);
      return l;
    } catch (e) {
      say(why(e), 'error');
      return null;
    }
  }, [say]);

  useEvery(live ? EVERY : null, () => void read());

  // While a code shows: the first phone to use it burns it, so a new phone in
  // the list means it is spent. Hide it then, and once it expires.
  useEvery(code ? WHILE_CODE : null, () => {
    if (!code) return;
    if (Date.now() >= code.expiresAtMs) {
      setCode(null);
      say('The code expired');
      return;
    }
    void read().then((l) => {
      if (l && l.phones.length > before.current) {
        setCode(null);
        say('Phone paired');
      }
    });
  });
  useEffect(() => setCopied(false), [code]);

  const pair = async () => {
    setBusy('pair');
    try {
      before.current = list?.phones.length ?? 0;
      setCode(await call('phone.pair', {}));
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
  };

  const unpair = async (id: string, name: string) => {
    setBusy(id);
    try {
      await call('phone.revoke', { phone: id });
      say(`${name} is unpaired`);
    } catch (e) {
      say(why(e), 'error');
    }
    setBusy(null);
    void read();
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.url);
      setCopied(true);
    } catch {
      say('Could not copy; select the link instead', 'error');
    }
  };

  const off = list?.link.state === 'off';
  const phones = list?.phones ?? [];
  return (
    <Section id="iphone" title="iPhone" aside={note}>
      {code ? (
        <>
          <Row
            label="Scan with the Dispatch app"
            about={
              <>
                On the iPhone, open Dispatch and choose Use the camera. Before you tap Pair, check the app shows
                this key: <span className="text-foreground font-mono tabular-nums">{code.fingerprint}</span>. The
                code works once, until {clock(code.expiresAtMs)}.
              </>
            }
          >
            <Button size="xs" variant="ghost" onClick={() => setCode(null)}>
              Hide
            </Button>
          </Row>
          <div className="flex items-start gap-4 px-2 py-3">
            {code.qr?.length ? (
              <Qr rows={code.qr} />
            ) : (
              <div className="text-muted-foreground font-book w-[200px] text-[12px]">
                This core sends no QR code; update it, or paste the link.
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-muted-foreground font-book text-[12px]">Or paste this link into the app:</div>
              <div className="bg-surface-secondary mt-1.5 rounded-[6px] p-2 font-mono text-[11px] leading-[1.5] break-all select-text">
                {code.url}
              </div>
              <Button size="xs" variant="outline" className="mt-1.5" onClick={() => void copy()}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <Row
          label="Pair an iPhone"
          about={
            off
              ? 'Answer agents, watch runs and merge work from your phone. ' + linkLine(list)
              : `Answer agents, watch runs and merge work from your phone. It reaches this Mac through the relay, encrypted end to end. ${linkLine(list)}`
          }
        >
          <Button size="sm" disabled={off || busy === 'pair' || !live} onClick={() => void pair()}>
            {busy === 'pair' ? 'Making a code…' : 'Show pairing code'}
          </Button>
        </Row>
      )}
      {list && phones.length === 0 && <Empty className="px-2 py-2.5">No phones paired</Empty>}
      {phones.map((p) => (
        <Row
          key={p.id}
          label={p.name}
          about={`Paired ${ago(p.pairedAtMs)}. ${
            p.connected ? 'Connected now.' : p.seenAtMs ? `Last seen ${ago(p.seenAtMs)}.` : 'Not seen yet.'
          }`}
        >
          <Button size="xs" variant="ghost" disabled={busy === p.id} onClick={() => void unpair(p.id, p.name)}>
            {busy === p.id ? 'Unpairing…' : 'Unpair'}
          </Button>
        </Row>
      ))}
    </Section>
  );
}
