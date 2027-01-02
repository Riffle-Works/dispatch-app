// Setup's first prompt for the Overseer, kept until the person says yes:
// setup saves it, the Overseer's empty screen asks "Let the Overseer look
// around and suggest a setup?" once, and after "Not now" still offers it
// there, for the message box. "Yes" sends it. Kept per viewer in localStorage.
import { useSyncExternalStore } from 'react';

export type Offer = { text: string; asked: boolean };

const KEY = 'overseer.setupOffer';
const subs = new Set<() => void>();
let cached: { raw: string | null; offer: Offer | null } = { raw: null, offer: null };

function read(): Offer | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw === cached.raw) return cached.offer;
  let offer: Offer | null = null;
  try {
    const o = raw ? (JSON.parse(raw) as Partial<Offer>) : null;
    if (o && typeof o.text === 'string' && o.text) offer = { text: o.text, asked: o.asked === true };
  } catch {}
  cached = { raw, offer };
  return offer;
}

function write(offer: Offer | null) {
  try {
    if (offer) localStorage.setItem(KEY, JSON.stringify(offer));
    else localStorage.removeItem(KEY);
  } catch {}
  subs.forEach((f) => f());
}

/** Keeps setup's prompt to offer; asks about it afresh. */
export const saveOffer = (text: string) => write({ text, asked: false });

/** "Not now": it stays offered, but is not asked about again. */
export const notNow = () => {
  const o = read();
  if (o) write({ ...o, asked: true });
};

/** Sent: nothing left to offer. */
export const clearOffer = () => write(null);

export const useOffer = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), read);
