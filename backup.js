// src/assets/services/backup.js
// Format biner .cfmbackup v3 (E-15, PRD 15.1):
// [8B "CFMBKP03"][4B headerLen BE][headerJSON][32B SHA256(headerJSON)]
// [4B manLen BE][12B nonce][encManifest||tag]
// [chunk i: 4B ctLen BE][12B noncePrefix||counter][ct||tag]
// [8B "CFMEND03"][32B SHA256(all bytes before footer)]

import { APP_CONFIG } from '../../app-config.js';
import { AppError, ok, fail } from '../core/errors.js';
import { stringifyBigJson, parseBigJson } from '../core/bigjson.js';
import {
  randomBytes,
  sha256Bytes,
  sha256Hex,
  bytesToBase64,
  base64ToBytes,
  bytesToBase64Url,
  base64UrlToBytes,
  deriveAesKeyFromPassphrase,
  importRawAesKey,
  aesGcmEncrypt,
  aesGcmDecrypt,
  timingSafeEqual,
} from '../core/crypto.js';
import { uuidV7 } from '../core/ids.js';
import { nowUtcIso } from '../core/dates.js';
import { ALL_STORES } from '../storage/schema.js';
import { getAllForBusiness, getAllFromStore, withWriteTx, reqToPromise } from '../storage/idb.js';
import { saveSentinelMeta } from '../storage/sentinel.js';

const MAGIC_START = new TextEncoder().encode('CFMBKP03');
const MAGIC_END = new TextEncoder().encode('CFMEND03');
const ENC = new TextEncoder();
const DEC = new TextDecoder();

function u32BE(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}

function readU32BE(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
}

function makeChunkNonce(prefix4, counter) {
  const n = new Uint8Array(12);
  n.set(prefix4, 0);
  const dv = new DataView(n.buffer);
  dv.setBigUint64(4, BigInt(counter), false);
  return n;
}

function makeAad(headerHash32, chunkIdx, isLast) {
  const aad = new Uint8Array(32 + 4 + 1);
  aad.set(headerHash32, 0);
  new DataView(aad.buffer).setUint32(32, chunkIdx, false);
  aad[36] = isLast ? 1 : 0;
  return aad;
}

function concatBytes(arrays) {
  const total = arrays.reduce((acc, a) => acc + a.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.byteLength;
  }
  return out;
}

export function generateKeyfile() {
  const keyBytes = randomBytes(32);
  const keyId = uuidV7();
  return {
    format: 'cfmkey1',
    keyId,
    keyB64u: bytesToBase64Url(keyBytes),
  };
}

export async function exportBackupV3({
  db,
  businessId,
  generationId,
  keyMode = 'passphrase',
  passphrase = '',
  keyfile = null,
  kdfIterations = APP_CONFIG.pbkdf2Iterations,
  clock = () => nowUtcIso(),
}) {
  try {
    if (keyMode === 'passphrase' && (!passphrase || passphrase.length < 8)) {
      return fail('VALIDATION_ERR', 'Passphrase backup minimal 8 karakter.');
    }
    if (keyMode === 'keyfile' && (!keyfile || keyfile.format !== 'cfmkey1')) {
      return fail('VALIDATION_ERR', 'Keyfile .cfmkey tidak valid.');
    }

    const salt = keyMode === 'passphrase' ? randomBytes(16) : null;
    const key = keyMode === 'passphrase'
      ? await deriveAesKeyFromPassphrase(passphrase, salt, kdfIterations)
      : await importRawAesKey(base64UrlToBytes(keyfile.keyB64u));

    const revList = await getAllForBusiness(db, 'revisionCounters', businessId, generationId);
    const revisionAtSnapshot = revList[0]?.revision || 0;

    // Kumpulkan semua record per store untuk generasi aktif
    const allLines = [];
    const counts = {};
    for (const storeName of ALL_STORES) {
      if (storeName === 'sentinelMeta' || storeName === 'appMigrations') continue;
      let recs = await getAllFromStore(db, storeName);
      if (storeName !== 'businesses') {
        recs = recs.filter((r) => r.businessId === businessId && r.generationId === generationId);
      } else {
        recs = recs.filter((r) => r.id === businessId);
      }
      if (recs.length > 0) {
        counts[storeName] = recs.length;
        for (const r of recs) {
          allLines.push(stringifyBigJson({ s: storeName, r }));
        }
      }
    }

    // Bagi NDJSON menjadi chunk <= 512 KiB
    const targetBytes = APP_CONFIG.backupChunkTargetBytes;
    const plainChunks = [];
    let current = [];
    let currentSize = 0;
    for (const line of allLines) {
      const lb = ENC.encode(line + '\n');
      if (currentSize > 0 && currentSize + lb.byteLength > targetBytes) {
        const joined = concatBytes(current);
        const framed = new Uint8Array(1 + joined.byteLength);
        framed[0] = 0x01; // NDJSON
        framed.set(joined, 1);
        plainChunks.push(framed);
        current = [];
        currentSize = 0;
      }
      current.push(lb);
      currentSize += lb.byteLength;
    }
    if (current.length > 0 || plainChunks.length === 0) {
      const joined = current.length > 0 ? concatBytes(current) : new Uint8Array(0);
      const framed = new Uint8Array(1 + joined.byteLength);
      framed[0] = 0x01;
      framed.set(joined, 1);
      plainChunks.push(framed);
    }

    const noncePrefix = randomBytes(4);
    const headerObj = {
      format: 3,
      app: APP_CONFIG.appName,
      schemaVersion: APP_CONFIG.schemaVersion,
      exportTimeUtc: clock(),
      businessId,
      generationId,
      keyMode,
      kdf: keyMode === 'passphrase'
        ? { name: 'PBKDF2-HMAC-SHA256', iterations: kdfIterations, saltB64: bytesToBase64(salt) }
        : null,
      keyId: keyMode === 'keyfile' ? keyfile.keyId : null,
      cipher: 'AES-256-GCM',
      chunkTarget: targetBytes,
      chunkCount: plainChunks.length,
      noncePrefixB64: bytesToBase64(noncePrefix),
    };

    const headerBytes = ENC.encode(stringifyBigJson(headerObj));
    const headerHash = await sha256Bytes(headerBytes);

    const chunkManifest = [];
    const encryptedChunkFrames = [];
    for (let i = 0; i < plainChunks.length; i++) {
      const pc = plainChunks[i];
      const sha = await sha256Hex(pc);
      const isLast = i === plainChunks.length - 1;
      const nonce = makeChunkNonce(noncePrefix, i + 1);
      const aad = makeAad(headerHash, i, isLast);
      const ct = await aesGcmEncrypt(key, pc, nonce, aad);
      chunkManifest.push({ i, type: 1, plainLen: pc.byteLength, sha256Hex: sha });
      encryptedChunkFrames.push(u32BE(ct.byteLength), nonce, ct);
    }

    const manifestBytes = ENC.encode(stringifyBigJson({
      chunks: chunkManifest,
      attachments: [],
      counts,
      revisionAtSnapshot,
    }));
    const manifestNonce = makeChunkNonce(noncePrefix, 0);
    const manifestCt = await aesGcmEncrypt(key, manifestBytes, manifestNonce, headerHash);

    const body = concatBytes([
      MAGIC_START,
      u32BE(headerBytes.byteLength),
      headerBytes,
      headerHash,
      u32BE(manifestCt.byteLength),
      manifestNonce,
      manifestCt,
      ...encryptedChunkFrames,
    ]);

    const footerHash = await sha256Bytes(body);
    const fullBytes = concatBytes([body, MAGIC_END, footerHash]);
    const fileSha256 = await sha256Hex(fullBytes);

    await saveSentinelMeta(db, {
      lastBusinessIds: [businessId],
      lastBackupAt: headerObj.exportTimeUtc,
      lastBackupHash: fileSha256,
    });

    return ok({
      bytes: fullBytes,
      fileName: `cfm-backup-${headerObj.exportTimeUtc.slice(0, 10)}.cfmbackup`,
      fileSha256,
      header: headerObj,
      counts,
      sizeBytes: fullBytes.byteLength,
    });
  } catch (err) {
    if (err instanceof AppError) return fail(err.code, err.message, err.details);
    return fail('IDB_ABORT', err?.message || String(err));
  }
}

export async function inspectBackupV3(fileBytes) {
  try {
    if (!(fileBytes instanceof Uint8Array) || fileBytes.byteLength < 8 + 4 + 32 + 8 + 32) {
      return fail('BACKUP_FORMAT_ERR', 'Ukuran berkas backup terlalu kecil atau kosong.');
    }
    const startMagic = fileBytes.subarray(0, 8);
    if (!timingSafeEqual(startMagic, MAGIC_START)) {
      return fail('BACKUP_FORMAT_ERR', 'Magic header backup tidak cocok (bukan .cfmbackup v3).');
    }

    // Verifikasi footer CFMEND03 + SHA-256 seluruh isi sebelum footer
    const footerOffset = fileBytes.byteLength - 40;
    const endMagic = fileBytes.subarray(footerOffset, footerOffset + 8);
    if (!timingSafeEqual(endMagic, MAGIC_END)) {
      return fail('BACKUP_CHECKSUM_ERR', 'Magic footer backup hilang atau rusak.');
    }
    const expectedFooterHash = fileBytes.subarray(footerOffset + 8, fileBytes.byteLength);
    const actualFooterHash = await sha256Bytes(fileBytes.subarray(0, footerOffset));
    if (!timingSafeEqual(expectedFooterHash, actualFooterHash)) {
      return fail('BACKUP_CHECKSUM_ERR');
    }

    const headerLen = readU32BE(fileBytes, 8);
    const headerStart = 12;
    const headerEnd = headerStart + headerLen;
    if (headerEnd + 32 > footerOffset) {
      return fail('BACKUP_FORMAT_ERR', 'Panjang header backup korup.');
    }
    const headerBytes = fileBytes.subarray(headerStart, headerEnd);
    const expectedHeaderHash = fileBytes.subarray(headerEnd, headerEnd + 32);
    const actualHeaderHash = await sha256Bytes(headerBytes);
    if (!timingSafeEqual(expectedHeaderHash, actualHeaderHash)) {
      return fail('BACKUP_CHECKSUM_ERR', 'Checksum header backup tidak cocok.');
    }

    const header = parseBigJson(DEC.decode(headerBytes));
    if (header.format !== 3 || header.schemaVersion > APP_CONFIG.schemaVersion) {
      return fail('BACKUP_FORMAT_ERR', `Versi format/skema backup tidak didukung: v${header.format} / schema ${header.schemaVersion}`);
    }

    return ok({
      header,
      headerHash: actualHeaderHash,
      manifestOffset: headerEnd + 32,
      footerOffset,
    });
  } catch (err) {
    return fail('BACKUP_FORMAT_ERR', err?.message || String(err));
  }
}

/**
 * Restore ke generationId baru (staging) -> verifikasi -> satu transaksi pointer switch atomik.
 * Jika gagal di titik mana pun, generasi aktif TIDAK berubah.
 */
export async function restoreBackupV3({
  db,
  fileBytes,
  passphrase = '',
  keyfile = null,
  healthCheckFn = null,
  clock = () => nowUtcIso(),
}) {
  const inspected = await inspectBackupV3(fileBytes);
  if (!inspected.ok) return inspected;

  const { header, headerHash, manifestOffset, footerOffset } = inspected.value;
  let key;
  try {
    if (header.keyMode === 'passphrase') {
      if (!passphrase) return fail('BACKUP_KEY_INVALID');
      const salt = base64ToBytes(header.kdf.saltB64);
      key = await deriveAesKeyFromPassphrase(passphrase, salt, header.kdf.iterations);
    } else if (header.keyMode === 'keyfile') {
      if (!keyfile || keyfile.format !== 'cfmkey1' || keyfile.keyId !== header.keyId) {
        return fail('BACKUP_KEY_INVALID');
      }
      key = await importRawAesKey(base64UrlToBytes(keyfile.keyB64u));
    } else {
      return fail('BACKUP_FORMAT_ERR', 'Mode kunci tidak dikenal.');
    }
  } catch (_) {
    return fail('BACKUP_KEY_INVALID');
  }

  try {
    // Dekripsi manifest
    let pos = manifestOffset;
    const manLen = readU32BE(fileBytes, pos); pos += 4;
    const manNonce = fileBytes.subarray(pos, pos + 12); pos += 12;
    const manCt = fileBytes.subarray(pos, pos + manLen); pos += manLen;
    let manifestBytes;
    try {
      manifestBytes = await aesGcmDecrypt(key, manCt, manNonce, headerHash);
    } catch (_) {
      return fail('BACKUP_KEY_INVALID');
    }
    const manifest = parseBigJson(DEC.decode(manifestBytes));

    // Dekripsi & verifikasi seluruh chunk
    const stagingGenId = uuidV7();
    const stagedByStore = new Map();
    for (let i = 0; i < header.chunkCount; i++) {
      if (pos + 4 + 12 > footerOffset) return fail('BACKUP_CHECKSUM_ERR', 'Chunk backup terpotong.');
      const ctLen = readU32BE(fileBytes, pos); pos += 4;
      const nonce = fileBytes.subarray(pos, pos + 12); pos += 12;
      if (pos + ctLen > footerOffset) return fail('BACKUP_CHECKSUM_ERR', 'Data chunk backup terpotong.');
      const ct = fileBytes.subarray(pos, pos + ctLen); pos += ctLen;
      const isLast = i === header.chunkCount - 1;
      const aad = makeAad(headerHash, i, isLast);
      let plain;
      try {
        plain = await aesGcmDecrypt(key, ct, nonce, aad);
      } catch (_) {
        return fail('BACKUP_KEY_INVALID', 'Dekripsi chunk gagal (kunci salah atau data diubah).');
      }
      const chunkHash = await sha256Hex(plain);
      if (!manifest.chunks[i] || manifest.chunks[i].sha256Hex !== chunkHash) {
        return fail('BACKUP_CHECKSUM_ERR', `Hash chunk #${i} tidak cocok.`);
      }
      if (plain[0] === 0x01) {
        const text = DEC.decode(plain.subarray(1));
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          const entry = parseBigJson(line);
          if (!stagedByStore.has(entry.s)) stagedByStore.set(entry.s, []);
          const rec = { ...entry.r };
          if (entry.s !== 'businesses') {
            if (entry.s === 'auditEvents') {
              rec.originGenerationId = rec.originGenerationId || entry.r.generationId;
              rec.originEntityId = rec.originEntityId || entry.r.entityId;
            }
            rec.generationId = stagingGenId;
            // Hindari tabrakan primary key antar generasi
            rec.id = `${entry.r.id}__g_${stagingGenId.slice(0, 8)}`;
          }
          stagedByStore.get(entry.s).push(rec);
        }
      }
    }

    // Impor ke IDB dengan generationId staging (tanpa menyentuh generasi aktif)
    const bizRecords = stagedByStore.get('businesses') || [];
    const targetBiz = bizRecords[0];
    if (!targetBiz) return fail('BACKUP_FORMAT_ERR', 'Record bisnis tidak ditemukan dalam backup.');

    const storesToWrite = [...stagedByStore.keys()].filter((s) => s !== 'businesses');
    // Petakan ulang ID lama ke ID generasi baru agar referensi FK (journalId, accountId, dll.) tetap utuh
    const idMap = new Map();
    for (const s of storesToWrite) {
      for (const rec of stagedByStore.get(s)) {
        const origId = rec.id.split('__g_')[0];
        idMap.set(origId, rec.id);
      }
    }
    const remapRefs = (obj) => {
      const out = { ...obj };
      for (const field of ['journalId', 'accountId', 'glAccountId', 'invoiceId', 'billId', 'productId', 'warehouseId', 'contactId', 'branchId', 'parentId', 'sourceId', 'reversalOfId', 'lotId', 'cashAccountId', 'keyId']) {
        if (out[field] && idMap.has(out[field])) {
          out[field] = idMap.get(out[field]);
        }
      }
      return out;
    };

    if (storesToWrite.length > 0) {
      await withWriteTx(db, storesToWrite, (tx) => {
        for (const s of storesToWrite) {
          const st = tx.objectStore(s);
          for (const rec of stagedByStore.get(s)) {
            st.put(remapRefs(rec));
          }
        }
      });
    }

    // Opsional: jalankan pemeriksaan V01-V24 pada generasi staging sebelum pointer switch
    if (typeof healthCheckFn === 'function') {
      const hc = await healthCheckFn(db, targetBiz.id, stagingGenId);
      if (!hc.ok) {
        return fail('RESTORE_HEALTH_FAIL', 'Pemeriksaan integritas pada data staging gagal.', hc.issues);
      }
    }

    // SATU transaksi IDB atomik: alihkan pointer activeGenerationId ke generasi staging
    const nowUtc = clock();
    await withWriteTx(db, ['businesses', 'restoreOperations'], (tx) => {
      tx.objectStore('businesses').put({
        ...targetBiz,
        activeGenerationId: stagingGenId,
        generationId: stagingGenId,
        updatedAtUtc: nowUtc,
      });
      tx.objectStore('restoreOperations').put({
        id: uuidV7(),
        businessId: targetBiz.id,
        generationId: stagingGenId,
        previousGenerationId: targetBiz.activeGenerationId,
        restoredAtUtc: nowUtc,
        backupTimeUtc: header.exportTimeUtc,
        schemaVersion: APP_CONFIG.schemaVersion,
      });
    });

    await saveSentinelMeta(db, {
      lastBusinessIds: [targetBiz.id],
      lastBackupVerifiedAt: nowUtc,
    });

    return ok({
      businessId: targetBiz.id,
      previousGenerationId: targetBiz.activeGenerationId,
      activeGenerationId: stagingGenId,
      counts: manifest.counts,
    });
  } catch (err) {
    if (err instanceof AppError) return fail(err.code, err.message, err.details);
    return fail('IDB_ABORT', err?.message || String(err));
  }
}
