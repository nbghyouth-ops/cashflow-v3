// src/assets/storage/locks.js
// Serialisasi tulis lintas tab via Web Locks API + BroadcastChannel REVISION_BUMP (PRD 5.1, 5.2).

export const BROADCAST_CHANNEL_NAME = 'cfm';

export function hasWebLocks() {
  return typeof globalThis.navigator !== 'undefined' && typeof globalThis.navigator.locks?.request === 'function';
}

export async function withBusinessWriteLock(businessId, generationId, fn, { lockProvider = null } = {}) {
  const lockName = `cfm-write:${businessId}:${generationId}`;
  const locks = lockProvider || (hasWebLocks() ? globalThis.navigator.locks : null);
  if (locks && typeof locks.request === 'function') {
    return locks.request(lockName, { mode: 'exclusive' }, async () => fn({ lockedBy: 'web-locks' }));
  }
  // Fallback CAS murni (ditangani di commit.js dengan revision check + retry)
  return fn({ lockedBy: 'cas-fallback' });
}

export function publishRevision({ businessId, generationId, revision, channelFactory = null }) {
  try {
    const BC = channelFactory || globalThis.BroadcastChannel;
    if (typeof BC !== 'function') return false;
    const ch = new BC(BROADCAST_CHANNEL_NAME);
    ch.postMessage({ type: 'REVISION_BUMP', businessId, generationId, revision });
    ch.close();
    return true;
  } catch (_) {
    return false;
  }
}

export function subscribeRevision(onBump, { channelFactory = null } = {}) {
  try {
    const BC = channelFactory || globalThis.BroadcastChannel;
    if (typeof BC !== 'function') return () => {};
    const ch = new BC(BROADCAST_CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev?.data?.type === 'REVISION_BUMP') onBump(ev.data);
    };
    return () => {
      try { ch.close(); } catch (_) { /* noop */ }
    };
  } catch (_) {
    return () => {};
  }
}
