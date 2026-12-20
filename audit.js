// src/assets/storage/audit.js
// Rantai hash audit SHA-256 tamper-evident (PRD 14.1 V08, E-22).
// Hash selalu dihitung di LUAR transaksi IDB karena WebCrypto bersifat async.

import { canonicalize } from '../core/canonical.js';
import { sha256Hex } from '../core/crypto.js';

export const GENESIS_HASH = '0'.repeat(64);

export async function computePayloadHash(payload) {
  return sha256Hex(canonicalize(payload ?? null));
}

export async function computeAuditHash(eventFields) {
  const canonicalPayload = canonicalize({
    businessId: eventFields.businessId,
    generationId: eventFields.originGenerationId || eventFields.generationId,
    sequenceNo: eventFields.sequenceNo,
    timestampUtc: eventFields.timestampUtc,
    actorProfileId: eventFields.actorProfileId || 'system',
    action: eventFields.action,
    entityType: eventFields.entityType,
    entityId: eventFields.originEntityId || eventFields.entityId,
    payloadHash: eventFields.payloadHash,
    previousHash: eventFields.previousHash,
    idempotencyKey: eventFields.idempotencyKey,
  });
  return sha256Hex(canonicalPayload);
}

export async function buildAuditEvent({
  id,
  businessId,
  generationId,
  sequenceNo,
  timestampUtc,
  actorProfileId,
  action,
  entityType,
  entityId,
  payload,
  previousHash = GENESIS_HASH,
  idempotencyKey,
  resultRef = null,
}) {
  const payloadHash = await computePayloadHash(payload);
  const hash = await computeAuditHash({
    businessId,
    generationId,
    sequenceNo,
    timestampUtc,
    actorProfileId,
    action,
    entityType,
    entityId,
    payloadHash,
    previousHash,
    idempotencyKey,
  });
  return {
    id,
    businessId,
    generationId,
    sequenceNo,
    timestampUtc,
    actorProfileId: actorProfileId || 'system',
    action,
    entityType,
    entityId,
    payloadHash,
    previousHash,
    hash,
    idempotencyKey,
    resultRef,
    schemaVersion: 6,
  };
}

/**
 * Memverifikasi keutuhan rantai hash dan urutan sequence tanpa lubang (V08).
 */
export async function verifyAuditChain(events) {
  const sorted = [...events].sort((a, b) => a.sequenceNo - b.sequenceNo);
  const issues = [];
  let expectedPrev = GENESIS_HASH;
  let expectedSeq = 1;

  for (const ev of sorted) {
    if (ev.sequenceNo !== expectedSeq) {
      issues.push({
        type: 'SEQ_GAP',
        eventId: ev.id,
        expected: expectedSeq,
        actual: ev.sequenceNo,
      });
    }
    if (ev.previousHash !== expectedPrev) {
      issues.push({
        type: 'BROKEN_PREV_HASH',
        eventId: ev.id,
        expected: expectedPrev,
        actual: ev.previousHash,
      });
    }
    const recomputed = await computeAuditHash(ev);
    if (ev.hash !== recomputed) {
      issues.push({
        type: 'HASH_MISMATCH',
        eventId: ev.id,
        expected: recomputed,
        actual: ev.hash,
      });
    }
    expectedPrev = ev.hash;
    expectedSeq = ev.sequenceNo + 1;
  }

  return {
    ok: issues.length === 0,
    count: sorted.length,
    issues,
  };
}
