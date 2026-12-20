// src/assets/storage/sentinel.js
// Sentinel deteksi kehilangan data lokal & mirror localStorage non-rahasia (PRD 14.3).
// Ini adalah SATU-SATUNYA file yang diizinkan mengakses localStorage.

import { getById, withWriteTx, reqToPromise } from './idb.js';

const MIRROR_KEY = 'cfm_sentinel_mirror_v6';

function readMirror() {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    const raw = globalThis.localStorage.getItem(MIRROR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeMirror(data) {
  try {
    if (typeof globalThis.localStorage === 'undefined') return false;
    globalThis.localStorage.setItem(MIRROR_KEY, JSON.stringify({
      hasWorkspace: Boolean(data.hasWorkspace),
      lastJournalCount: Number(data.lastJournalCount || 0),
      lastBackupAt: data.lastBackupAt || null,
      lastKnownMaxUtc: data.lastKnownMaxUtc || null,
    }));
    return true;
  } catch (_) {
    return false;
  }
}

export function clearSentinelMirror() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(MIRROR_KEY);
    }
  } catch (_) { /* noop */ }
}

export async function readSentinelState(db) {
  const idbSentinel = await getById(db, 'sentinelMeta', 'singleton');
  const mirror = readMirror();
  return {
    idbSentinel: idbSentinel || null,
    mirror,
    hasHistoricalSignal: Boolean(
      (idbSentinel && (idbSentinel.lastJournalCount > 0 || (idbSentinel.lastBusinessIds || []).length > 0)) ||
      (mirror && (mirror.hasWorkspace || mirror.lastJournalCount > 0))
    ),
  };
}

export async function saveSentinelMeta(db, patch) {
  const current = (await getById(db, 'sentinelMeta', 'singleton')) || {
    id: 'singleton',
    lastBusinessIds: [],
    lastJournalCount: 0,
    lastPostedDate: null,
    lastBackupAt: null,
    lastBackupVerifiedAt: null,
    lastBackupHash: null,
    lastKnownMaxUtc: null,
    schemaVersion: 6,
  };
  const updated = {
    ...current,
    ...patch,
    id: 'singleton',
  };
  await withWriteTx(db, ['sentinelMeta'], (tx) => reqToPromise(tx.objectStore('sentinelMeta').put(updated)));
  writeMirror({
    hasWorkspace: (updated.lastBusinessIds || []).length > 0,
    lastJournalCount: updated.lastJournalCount,
    lastBackupAt: updated.lastBackupAt,
    lastKnownMaxUtc: updated.lastKnownMaxUtc,
  });
  return updated;
}

export function evaluateStartupGate({ businessCount, sentinelState }) {
  if (businessCount > 0) return 'ONLINE';
  if (sentinelState.hasHistoricalSignal) return 'RECOVERY_REQUIRED';
  return 'WELCOME';
}
