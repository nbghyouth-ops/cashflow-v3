// src/assets/core/ids.js
// Generator UUIDv7 first-party (timestamp ms + random bits).

function getCrypto() {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    return globalThis.crypto;
  }
  throw new Error('WebCrypto API tidak tersedia untuk membuat ID acak.');
}

export function uuidV7(nowMs = Date.now()) {
  const c = getCrypto();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);

  const ts = BigInt(nowMs);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // Variant RFC 4122 (10xxxxxx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function shortDraftId() {
  const c = getCrypto();
  const bytes = new Uint8Array(4);
  c.getRandomValues(bytes);
  return 'DRAFT-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
