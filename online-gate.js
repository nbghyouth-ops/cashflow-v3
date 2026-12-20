// src/assets/services/online-gate.js
// Online Gate & state machine PRD Bab 6.1 (online-only, no offline shell).

import { APP_CONFIG } from '../../app-config.js';

export function parseHealthVersion(text) {
  const m = /CFM_HEALTH\s+v=([^\s]+)(?:\s+build=([^\s]+))?/.exec(String(text || '').trim());
  if (!m) return null;
  return { version: m[1], build: m[2] || null };
}

export function createOnlineGate({
  probePath = APP_CONFIG.probePath,
  expectedVersion = APP_CONFIG.appVersion,
  timeoutMs = APP_CONFIG.probeTimeoutMs,
  freshnessMs = APP_CONFIG.probeFreshnessMs,
  fetchFn = (...args) => globalThis.fetch(...args),
  clockMs = () => Date.now(),
  onStateChange = null,
} = {}) {
  let state = 'BOOT';
  let lastOkAtMs = 0;
  let lastError = null;
  let detectedVersion = expectedVersion;

  const setState = (next) => {
    if (state !== next) {
      state = next;
      if (typeof onStateChange === 'function') onStateChange({ state, lastOkAtMs, lastError, detectedVersion });
    }
  };

  async function probe() {
    setState('CHECKING');
    if (typeof globalThis.navigator !== 'undefined' && globalThis.navigator.onLine === false) {
      lastError = 'navigator.onLine === false';
      setState('OFFLINE_LOCKED');
      return { ok: false, state, code: 'NET_OFFLINE' };
    }

    const controller = typeof globalThis.AbortController === 'function' ? new globalThis.AbortController() : null;
    let timer = null;
    try {
      const fetchPromise = fetchFn(`${probePath}?t=${clockMs()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (controller) controller.abort();
          reject(new Error('PROBE_TIMEOUT'));
        }, timeoutMs);
      });
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      clearTimeout(timer);

      if (!res || !res.ok) {
        lastError = `HTTP ${res?.status ?? 'ERR'}`;
        setState('OFFLINE_LOCKED');
        return { ok: false, state, code: 'NET_OFFLINE' };
      }

      const body = await res.text();
      const parsed = parseHealthVersion(body);
      if (!parsed) {
        lastError = 'INVALID_HEALTH_BODY';
        setState('OFFLINE_LOCKED');
        return { ok: false, state, code: 'NET_OFFLINE' };
      }
      detectedVersion = parsed.version;
      if (parsed.version !== expectedVersion) {
        setState('UPDATE_AVAILABLE');
        return { ok: true, state, code: 'UPDATE_REQUIRED', detectedVersion };
      }

      lastOkAtMs = clockMs();
      lastError = null;
      setState('ONLINE');
      return { ok: true, state, detectedVersion };
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err?.message || String(err);
      setState('OFFLINE_LOCKED');
      return { ok: false, state, code: 'NET_OFFLINE' };
    }
  }

  async function ensureFresh() {
    if (state === 'ONLINE' && (clockMs() - lastOkAtMs) <= freshnessMs) {
      return true;
    }
    const r = await probe();
    return Boolean(r.ok && r.state === 'ONLINE');
  }

  return {
    probe,
    ensureFresh,
    getState: () => ({ state, lastOkAtMs, lastError, detectedVersion }),
    isOnline: () => state === 'ONLINE',
  };
}
