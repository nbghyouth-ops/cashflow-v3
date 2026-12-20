// src/assets/core/bigjson.js
// Serialisasi JSON aman untuk BigInt (selalu string integer desimal, E-20).

export function stringifyBigJson(value) {
  return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
}

export function parseBigJson(text) {
  return JSON.parse(text);
}

export function cloneSafe(obj) {
  return parseBigJson(stringifyBigJson(obj));
}
