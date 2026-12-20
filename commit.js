// src/assets/storage/commit.js
// SATU-SATUNYA jalur tulis kanonis 6 langkah (PRD 5.2, E-03, E-04).
// 1) Online gate fresh-check
// 2) Validasi payload/aturan/periode
// 3) Web Locks exclusive (fallback CAS retry)
// 4) Baca snapshot + hitung hash audit di luar tx
// 5) Satu transaksi IDB readwrite atomik + CAS check + write docs/ledger/audit/revision
// 6) BroadcastChannel REVISION_BUMP

import { AppError, ok, fail } from '../core/errors.js';
import { withWriteTx, getAllForBusiness, reqToPromise } from './idb.js';
import { withBusinessWriteLock, publishRevision } from './locks.js';
import { buildAuditEvent, GENESIS_HASH } from './audit.js';
import { saveSentinelMeta } from './sentinel.js';
import { uuidV7 } from '../core/ids.js';

const MAX_CAS_RETRIES = 5;

function defaultStoreWriter(tx, op) {
  const store = tx.objectStore(op.store);
  if (op.type === 'delete') {
    store.delete(op.key);
  } else {
    store.put(op.record);
  }
}

/**
 * Menjalankan command tulis bisnis secara atomik melalui 6 langkah kanonis.
 */
export async function executeWriteCommand({
  db,
  businessId,
  generationId,
  actorProfileId = 'owner',
  idempotencyKey,
  action,
  entityType,
  entityId,
  storeNames,
  onlineGateCheck,
  validateAndPlan,
  clock = () => new Date().toISOString(),
  idFactory = () => uuidV7(),
  storeWriter = defaultStoreWriter,
  lockProvider = null,
  channelFactory = null,
  skipSentinelUpdate = false,
}) {
  try {
    // Langkah 1: Online gate fresh-check
    if (typeof onlineGateCheck === 'function') {
      const gateOk = await onlineGateCheck();
      if (!gateOk) return fail('NET_OFFLINE');
    }

    const key = idempotencyKey || idFactory();

    // Langkah 3: Akuisisi lock eksklusif lintas tab
    return await withBusinessWriteLock(businessId, generationId, async () => {
      for (let attempt = 1; attempt <= MAX_CAS_RETRIES; attempt++) {
        // Langkah 4: Baca snapshot revision, audit terakhir, dan cek idempotency di luar tx
        const existingAudits = await getAllForBusiness(db, 'auditEvents', businessId, generationId);
        const dup = existingAudits.find((ev) => ev.idempotencyKey === key);
        if (dup) {
          return ok({
            duplicate: true,
            code: 'DUPLICATE_IDEMPOTENCY',
            resultRef: dup.resultRef,
            auditEventId: dup.id,
          });
        }

        const revList = await getAllForBusiness(db, 'revisionCounters', businessId, generationId);
        const revRecord = revList[0] || {
          id: `rev_${businessId}_${generationId}`,
          businessId,
          generationId,
          revision: 0,
          activeGenerationId: generationId,
          changedAtUtc: clock(),
          schemaVersion: 6,
        };
        const expectedRevision = revRecord.revision;

        const sortedAudits = [...existingAudits].sort((a, b) => a.sequenceNo - b.sequenceNo);
        const lastAudit = sortedAudits.length > 0 ? sortedAudits[sortedAudits.length - 1] : null;
        const nextSeqNo = lastAudit ? lastAudit.sequenceNo + 1 : 1;
        const prevHash = lastAudit ? lastAudit.hash : GENESIS_HASH;
        const nowUtc = clock();

        // Langkah 2: Validasi domain & susun rencana operasi tulis murni
        const plan = await validateAndPlan({
          businessId,
          generationId,
          nowUtc,
          expectedRevision,
          nextSeqNo,
          idFactory,
        });

        const operations = Array.isArray(plan.operations) ? plan.operations : [];
        const newRevision = expectedRevision + 1;
        const resolvedEntityId = plan.entityId || entityId || key;

        // Hitung hash audit di LUAR transaksi IDB
        const auditEvent = await buildAuditEvent({
          id: idFactory(),
          businessId,
          generationId,
          sequenceNo: nextSeqNo,
          timestampUtc: nowUtc,
          actorProfileId,
          action,
          entityType,
          entityId: resolvedEntityId,
          payload: plan.auditPayload || { entityId: resolvedEntityId, action },
          previousHash: prevHash,
          idempotencyKey: key,
          resultRef: plan.resultRef || { entityId: resolvedEntityId },
        });

        const nextRevRecord = {
          ...revRecord,
          revision: newRevision,
          changedAtUtc: nowUtc,
        };

        const txStores = Array.from(new Set([...(storeNames || []), 'auditEvents', 'revisionCounters']));

        // Langkah 5: SATU transaksi readwrite multi-store dengan CAS check
        let casConflict = false;
        try {
          await withWriteTx(db, txStores, async (tx) => {
            // Re-validate revision CAS di dalam tx
            const revStore = tx.objectStore('revisionCounters');
            const liveRev = await reqToPromise(revStore.get(revRecord.id));
            const liveVal = liveRev ? liveRev.revision : 0;
            if (liveVal !== expectedRevision) {
              casConflict = true;
              throw new AppError('REVISION_CONFLICT');
            }

            // Eksekusi setiap operasi tulis melalui storeWriter (dapat disuntik untuk tes atomisitas)
            for (const op of operations) {
              storeWriter(tx, op);
            }
            storeWriter(tx, { store: 'auditEvents', type: 'put', record: auditEvent });
            storeWriter(tx, { store: 'revisionCounters', type: 'put', record: nextRevRecord });
          });
        } catch (err) {
          if (casConflict && attempt < MAX_CAS_RETRIES) {
            continue; // retry dari langkah 4
          }
          throw err;
        }

        // Update sentinel (best-effort di luar tx bisnis utama)
        if (!skipSentinelUpdate) {
          const allJournals = await getAllForBusiness(db, 'journals', businessId, generationId).catch(() => []);
          await saveSentinelMeta(db, {
            lastBusinessIds: [businessId],
            lastJournalCount: allJournals.length,
            lastKnownMaxUtc: nowUtc,
          }).catch(() => {});
        }

        // Langkah 6: Broadcast REVISION_BUMP setelah commit sukses
        publishRevision({ businessId, generationId, revision: newRevision, channelFactory });

        return ok({
          duplicate: false,
          revision: newRevision,
          auditEventId: auditEvent.id,
          resultRef: plan.resultRef || { entityId: resolvedEntityId },
          value: plan.value ?? plan.resultRef,
        });
      }

      return fail('REVISION_CONFLICT');
    }, { lockProvider });
  } catch (err) {
    if (err instanceof AppError) {
      return fail(err.code, err.message, err.details);
    }
    return fail('IDB_ABORT', err?.message || String(err));
  }
}
