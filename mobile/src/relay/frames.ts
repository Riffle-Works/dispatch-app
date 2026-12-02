import { concatBytes, utf8Decode, utf8Encode } from './bytes';

// What a phone and its core say inside the encryption: one JSON-RPC
// message per `rpc` frame, plus the session's own ready, ping and pong. Each frame is a
// 4-byte big-endian header length, a JSON header, and the raw body bytes, so
// a response body (a diff, a log) is never base64'd on top of the cipher.

/** Phone to core. */
export type PhoneFrame =
  /** The body is one JSON-RPC message. */
  { t: 'rpc' } | { t: 'ping' };

/** Core to phone. */
export type DaemonFrame =
  | { t: 'ready'; name: string; device: string }
  /** The body is one JSON-RPC answer or notification. */
  | { t: 'rpc' }
  | { t: 'error'; id: number | null; message: string }
  | { t: 'pong' };

export type AnyFrame = PhoneFrame | DaemonFrame;

/** One frame and its body as bytes. */
export function encodeFrame(
  header: AnyFrame,
  body: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const head = utf8Encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, head.length);
  return concatBytes(length, head, body);
}

/** A frame back from its bytes; throws on anything that is not one. */
export function decodeFrame<T extends AnyFrame>(
  bytes: Uint8Array
): { header: T; body: Uint8Array } {
  if (bytes.length < 4) throw new Error('short frame');
  const length = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength
  ).getUint32(0);
  if (4 + length > bytes.length) throw new Error('truncated frame header');
  const header = JSON.parse(utf8Decode(bytes.subarray(4, 4 + length))) as T;
  if (typeof header !== 'object' || header === null || !('t' in header))
    throw new Error('malformed frame header');
  return { header, body: bytes.subarray(4 + length) };
}
