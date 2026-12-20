// src/assets/storage/opfs.js
// Staged attachment lifecycle: allowlist MIME/ext -> SHA-256 -> OPFS (Worker) / fallback IDB Blob -> verify read-back (PRD 5.4, V11).

import { AppError } from '../core/errors.js';
import { sha256Hex } from '../core/crypto.js';
import { withWriteTx, getById, reqToPromise } from './idb.js';

export const ALLOWED_ATTACHMENT_MIMES = Object.freeze({
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
  'text/csv': ['.csv'],
  'text/plain': ['.txt'],
});

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateAttachmentFile({ fileName, mimeType, sizeBytes }) {
  const cleanName = String(fileName || '').replace(/[\\/]/g, '').trim();
  if (!cleanName || cleanName.includes('..') || cleanName.includes('\0')) {
    throw new AppError('VALIDATION_ERR', 'Nama berkas lampiran tidak aman.');
  }
  const lower = cleanName.toLowerCase();
  // Tolak SVG/HTML dan ekstensi ganda berbahaya
  if (lower.endsWith('.svg') || lower.endsWith('.html') || lower.endsWith('.htm') || lower.endsWith('.js')) {
    throw new AppError('VALIDATION_ERR', 'Berkas SVG/HTML/JS tidak diizinkan sebagai lampiran tepercaya.');
  }
  const allowedExts = ALLOWED_ATTACHMENT_MIMES[mimeType];
  if (!allowedExts || !allowedExts.some((ext) => lower.endsWith(ext))) {
    throw new AppError('VALIDATION_ERR', `Tipe atau ekstensi berkas tidak didukung: ${mimeType}`);
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new AppError('VALIDATION_ERR', 'Ukuran berkas lampiran melebihi batas 10 MB.');
  }
  return cleanName;
}

export async function isOpfsAvailable() {
  return Boolean(
    typeof globalThis.navigator !== 'undefined' &&
    typeof globalThis.navigator.storage?.getDirectory === 'function'
  );
}

export async function storeAttachmentStaged({
  db,
  id,
  businessId,
  generationId,
  entityType,
  entityId,
  fileName,
  mimeType,
  bytes,
  actorProfileId,
  nowUtc,
  opfsAdapter = null,
}) {
  const safeName = validateAttachmentFile({
    fileName,
    mimeType,
    sizeBytes: bytes.byteLength,
  });
  const sha256 = await sha256Hex(bytes);
  const opfsPath = `cfm/${generationId}/${id}`;
  let storageKind = 'idb_blob';

  if (opfsAdapter && typeof opfsAdapter.write === 'function') {
    try {
      await opfsAdapter.write(opfsPath, bytes);
      const readBack = await opfsAdapter.read(opfsPath);
      const verifyHash = await sha256Hex(readBack);
      if (verifyHash !== sha256) {
        throw new AppError('ATTACHMENT_HASH_MISMATCH');
      }
      storageKind = 'opfs';
    } catch (err) {
      if (err instanceof AppError && err.code === 'ATTACHMENT_HASH_MISMATCH') throw err;
      // Fallback ke IDB Blob bila OPFS gagal
      storageKind = 'idb_blob';
    }
  }

  const metaRecord = {
    id,
    businessId,
    generationId,
    entityType,
    entityId,
    fileName: safeName,
    mimeType,
    sizeBytes: bytes.byteLength,
    sha256,
    storageKind,
    opfsPath: storageKind === 'opfs' ? opfsPath : null,
    status: 'ready',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
    createdBy: actorProfileId,
    updatedBy: actorProfileId,
    schemaVersion: 6,
  };

  await withWriteTx(db, ['attachments', 'attachmentBlobs', 'opfsIndex'], (tx) => {
    tx.objectStore('attachments').put(metaRecord);
    if (storageKind === 'idb_blob') {
      tx.objectStore('attachmentBlobs').put({
        id,
        businessId,
        generationId,
        bytes: new Uint8Array(bytes),
        sha256,
        createdAtUtc: nowUtc,
        schemaVersion: 6,
      });
    } else {
      tx.objectStore('opfsIndex').put({
        id,
        businessId,
        generationId,
        opfsPath,
        sha256,
        sizeBytes: bytes.byteLength,
        createdAtUtc: nowUtc,
        schemaVersion: 6,
      });
    }
  });

  // Verifikasi baca ulang IDB Blob
  if (storageKind === 'idb_blob') {
    const saved = await getById(db, 'attachmentBlobs', id);
    if (!saved) throw new AppError('ATTACHMENT_HASH_MISMATCH');
    const backHash = await sha256Hex(saved.bytes);
    if (backHash !== sha256) throw new AppError('ATTACHMENT_HASH_MISMATCH');
  }

  return metaRecord;
}

export async function removeAttachmentRecord(db, id) {
  await withWriteTx(db, ['attachments', 'attachmentBlobs', 'opfsIndex'], (tx) => {
    tx.objectStore('attachments').delete(id);
    tx.objectStore('attachmentBlobs').delete(id);
    tx.objectStore('opfsIndex').delete(id);
  });
}

export async function getStorageEstimateInfo() {
  try {
    if (typeof globalThis.navigator !== 'undefined' && typeof globalThis.navigator.storage?.estimate === 'function') {
      const est = await globalThis.navigator.storage.estimate();
      const usage = est.usage || 0;
      const quota = est.quota || 0;
      return { usage, quota, ratio: quota > 0 ? usage / quota : 0 };
    }
  } catch (_) { /* noop */ }
  return { usage: 0, quota: 0, ratio: 0 };
}

export async function requestPersistentStorage() {
  try {
    if (typeof globalThis.navigator !== 'undefined' && typeof globalThis.navigator.storage?.persist === 'function') {
      const granted = await globalThis.navigator.storage.persist();
      return granted ? 'granted' : 'denied';
    }
  } catch (_) { /* noop */ }
  return 'n/a';
}
