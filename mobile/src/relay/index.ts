// The phone's end of dispatch-remote: the sealed handshake, the pairing
// link and the connection through the relay. Moved here from the old
// monorepo's packages/remote, without the old daemon's side (the Rust core
// has its own, in dispatch-core's `phone` module).
export { fromBase64Url, toBase64Url } from './bytes';
export { generateKeyPair, publicKeyOf } from './handshake';
export type { KeyPair, RandomBytes } from './handshake';
export {
  fingerprintOf,
  isAllowedRelay,
  pairingUrl,
  parsePairingUrl,
} from './pairing';
export type { PairingOffer } from './pairing';
export { RemoteConnection } from './phone';
export type { RelaySocket, RemoteStatus } from './phone';
