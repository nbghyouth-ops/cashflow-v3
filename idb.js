// src/assets/storage/idb.js
// Wrapper native IndexedDB tanpa Dexie/vendor (PRD N-07, 4.2, 5.1).
// Promise write transaction hanya resolve di tx.oncomplete (bukan req.onsuccess).

import { AppError } from '../core/errors.js';
import { DB_NAME, SCHEMA_VERSION, applySchemaMigrations } from './schema.js';

export function mapIdbError(err) {
  if (err instanceof AppError) return err;
  const name = err?.name || '';
  if (name === 'QuotaExceededError') return new AppError('STORAGE_QUOTA_LOW');
  if (name === 'AbortError') return new AppError('IDB_ABORT', err?.message);
  return new AppError('IDB_ABORT', err?.message || String(err));
}

export function openDatabase({
  name = DB_NAME,
  version = SCHEMA_VERSION,
  indexedDBFactory = globalThis.indexedDB,
  onBlocked = null,
  onVersionChange = null,
} = {}) {
  return new Promise((resolve, reject) => {
    if (!indexedDBFactory) {
      reject(new AppError('UNSUPPORTED_BROWSER', 'IndexedDB tidak tersedia pada browser ini.'));
      return;
    }
    const req = indexedDBFactory.open(name, version);
    req.onupgradeneeded = (event) => {
      try {
        const db = req.result;
        const tx = req.transaction;
        applySchemaMigrations(db, tx, event.oldVersion, version);
      } catch (err) {
        try { req.transaction?.abort(); } catch (_) { /* noop */ }
        reject(new AppError('MIGRATION_FAILED', err?.message || String(err)));
      }
    };
    req.onblocked = () => {
      const blockedErr = new AppError('IDB_BLOCKED');
      if (typeof onBlocked === 'function') onBlocked(blockedErr);
      reject(blockedErr);
    };
    req.onerror = () => {
      reject(mapIdbError(req.error));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        if (typeof onVersionChange === 'function') onVersionChange();
        try { db.close(); } catch (_) { /* noop */ }
      };
      resolve(db);
    };
  });
}

export function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(mapIdbError(req.error));
  });
}

export function withReadTx(db, storeNames, fn) {
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(names, 'readonly');
    } catch (err) {
      reject(mapIdbError(err));
      return;
    }
    let result;
    let settled = false;
    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    tx.onerror = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error));
      }
    };
    tx.onabort = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error || new Error('Transaction aborted')));
      }
    };
    try {
      const maybePromise = fn(tx);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((res) => { result = res; })
          .catch((err) => {
            if (!settled) {
              settled = true;
              try { tx.abort(); } catch (_) { /* noop */ }
              reject(mapIdbError(err));
            }
          });
      } else {
        result = maybePromise;
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        try { tx.abort(); } catch (_) { /* noop */ }
        reject(mapIdbError(err));
      }
    }
  });
}

export function withWriteTx(db, storeNames, fn) {
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(names, 'readwrite');
    } catch (err) {
      reject(mapIdbError(err));
      return;
    }
    let result;
    let settled = false;
    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    tx.onerror = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error));
      }
    };
    tx.onabort = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error || new Error('Write transaction aborted')));
      }
    };
    try {
      const maybePromise = fn(tx);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((res) => { result = res; })
          .catch((err) => {
            if (!settled) {
              settled = true;
              try { tx.abort(); } catch (_) { /* noop */ }
              reject(mapIdbError(err));
            }
          });
      } else {
        result = maybePromise;
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        try { tx.abort(); } catch (_) { /* noop */ }
        reject(mapIdbError(err));
      }
    }
  });
}

export async function getAllFromStore(db, storeName) {
  return withReadTx(db, [storeName], (tx) => reqToPromise(tx.objectStore(storeName).getAll()));
}

export async function getById(db, storeName, id) {
  return withReadTx(db, [storeName], (tx) => reqToPromise(tx.objectStore(storeName).get(id)));
}

export async function getAllForBusiness(db, storeName, businessId, generationId) {
  const all = await getAllFromStore(db, storeName);
  return all.filter((r) => r.businessId === businessId && r.generationId === generationId);
}

export async function deleteDatabase(name = DB_NAME, indexedDBFactory = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    const req = indexedDBFactory.deleteDatabase(name);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(mapIdbError(req.error));
    req.onblocked = () => reject(new AppError('IDB_BLOCKED'));
  });
}
