// Files a person attaches to what they say to the Overseer (`overseer.say`
// `files`): the core's limits, checked here first so a refusal is one line
// before sending rather than an error after, and the shape the core takes.

/** The most files one message carries, and the largest one may be: the core's
 *  limits (dispatch-core `overseer/attach.rs`). */
export const MAX_FILES = 10;
export const MAX_BYTES = 10 * 1024 * 1024;

/** The image types the agents are shown as images; any other goes as a file. */
const IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export const isImage = (mime: string) => IMAGES.includes(mime);

/** A file's media type as the core takes it, `type/subtype` and nothing else;
 *  a file the browser has no type for goes as plain bytes. */
export function mimeOf(type: string): string {
  const m = type.split(';')[0].trim().toLowerCase();
  return /^[a-z0-9+.-]+\/[a-z0-9+.-]+$/.test(m) && m.length <= 100 ? m : 'application/octet-stream';
}

/** Which of `incoming` may join the `held` files already waiting, and, when
 *  any may not, one line saying why. */
export function admit<F extends { name: string; size: number }>(
  held: number,
  incoming: F[]
): { take: F[]; refused: string | null } {
  const big = incoming.filter((f) => f.size > MAX_BYTES);
  const fits = incoming.filter((f) => f.size <= MAX_BYTES);
  const room = Math.max(0, MAX_FILES - held);
  const take = fits.slice(0, room);
  const reasons: string[] = [];
  if (big.length > 0) {
    const who = big.length === 1 ? big[0].name : `${big[0].name} and ${big.length - 1} more`;
    reasons.push(`${who} ${big.length === 1 ? 'is' : 'are'} over 10 MB`);
  }
  if (fits.length > room) reasons.push(`at most ${MAX_FILES} files go with one message`);
  const refused = reasons.length === 0 ? null : `Not attached: ${reasons.join('; ')}.`;
  return { take, refused };
}

/** Bytes as standard base64, in chunks so a large file does not overflow
 *  `String.fromCharCode`'s arguments. */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}
