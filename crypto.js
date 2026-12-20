// src/assets/core/crypto.js
// Utilitas kriptografi first-party berbasis WebCrypto API.

export function getSubtle() {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('WebCrypto SubtleCrypto tidak tersedia.');
}

export function randomBytes(length) {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(b64u) {
  let s = b64u.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return base64ToBytes(s);
}

export async function sha256Bytes(data) {
  const subtle = getSubtle();
  const input = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await subtle.digest('SHA-256', input);
  return new Uint8Array(digest);
}

export async function sha256Hex(data) {
  const digest = await sha256Bytes(data);
  return bytesToHex(digest);
}

export async function deriveAesKeyFromPassphrase(passphrase, saltBytes, iterations = 600000) {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey', 'deriveBits']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function hashPin(pin, saltBytes, iterations = 600000) {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}

export async function importRawAesKey(rawKeyBytes) {
  const subtle = getSubtle();
  return subtle.importKey('raw', rawKeyBytes, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function aesGcmEncrypt(key, plaintextBytes, nonce12, aadBytes = null) {
  const subtle = getSubtle();
  const params = { name: 'AES-GCM', iv: nonce12, tagLength: 128 };
  if (aadBytes) params.additionalData = aadBytes;
  const ct = await subtle.encrypt(params, key, plaintextBytes);
  return new Uint8Array(ct);
}

export async function aesGcmDecrypt(key, ciphertextBytes, nonce12, aadBytes = null) {
  const subtle = getSubtle();
  const params = { name: 'AES-GCM', iv: nonce12, tagLength: 128 };
  if (aadBytes) params.additionalData = aadBytes;
  const pt = await subtle.decrypt(params, key, ciphertextBytes);
  return new Uint8Array(pt);
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
