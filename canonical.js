// src/assets/core/canonical.js
// Serialisasi JSON kanonik (kunci diurutkan, tanpa spasi, BigInt sebagai string, E-22).

export function canonicalize(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (typeof value === 'boolean' || typeof value === 'number') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalize(v === undefined ? null : v)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined && k !== '__proto__' && k !== 'constructor' && k !== 'prototype')
      .sort();
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`);
    return '{' + parts.join(',') + '}';
  }
  return 'null';
}
