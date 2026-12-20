// src/assets/services/ledger.js
// Use-case jurnal umum, kas/bank, transfer internal, pembalik, penomoran, dan kunci periode.

import { buildBalancedJournal, buildReversalLines, formatDocNumber } from '../domain/accounting.js';
import { checkPeriodForPosting } from '../domain/periods.js';
import { assertTransition } from '../domain/states.js';
import { toPeriodKey, toFiscalYear, toMonthKey, nowUtcIso } from '../core/dates.js';
import { addMoney, toBigIntMinor } from '../core/money.js';
import { uuidV7 } from '../core/ids.js';
import { AppError, fail } from '../core/errors.js';
import { executeWriteCommand } from '../storage/commit.js';
import { getAllForBusiness } from '../storage/idb.js';

export function nextSequencePlan({ existingSequences, businessId, generationId, branchId, docType, dateStr, fiscalStartMonth = 1, nowUtc, actorProfileId, idFactory, multiBranch = false, branchCode = null }) {
  const periodKey = toPeriodKey(dateStr);
  const fiscalYear = toFiscalYear(dateStr, fiscalStartMonth);
  const existing = existingSequences.find(
    (s) => s.branchId === (branchId || null) && s.docType === docType && s.fiscalYear === fiscalYear && s.periodKey === periodKey
  );
  const nextNo = existing ? existing.lastNumber + 1 : 1;
  const seqRecord = existing
    ? { ...existing, lastNumber: nextNo, version: (existing.version || 0) + 1, updatedAtUtc: nowUtc }
    : {
      id: idFactory(),
      businessId,
      generationId,
      branchId: branchId || null,
      docType,
      fiscalYear,
      periodKey,
      lastNumber: nextNo,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      createdBy: actorProfileId,
      updatedBy: actorProfileId,
      schemaVersion: 6,
    };
  const docNo = formatDocNumber({ prefix: docType, dateStr, sequenceNo: nextNo, branchCode, multiBranch });
  return { seqRecord, docNo, sequenceNo: nextNo };
}

export function buildAggDeltas({ existingDaily, existingMonthly, businessId, generationId, branchId, businessDate, journalLines, nowUtc, idFactory }) {
  const month = toMonthKey(businessDate);
  const dailyMap = new Map();
  const monthlyMap = new Map();

  for (const r of existingDaily) {
    dailyMap.set(`${r.kind}:${r.branchId || ''}:${r.keyId}:${r.date}`, r);
  }
  for (const r of existingMonthly) {
    monthlyMap.set(`${r.kind}:${r.branchId || ''}:${r.keyId}:${r.month}`, r);
  }

  const touchedDaily = new Map();
  const touchedMonthly = new Map();

  for (const ln of journalLines) {
    const dk = `ledger:${branchId || ''}:${ln.accountId}:${businessDate}`;
    const mk = `ledger:${branchId || ''}:${ln.accountId}:${month}`;
    const curD = touchedDaily.get(dk) || dailyMap.get(dk) || {
      id: idFactory(),
      businessId,
      generationId,
      kind: 'ledger',
      branchId: branchId || null,
      keyId: ln.accountId,
      date: businessDate,
      debitMinor: '0',
      creditMinor: '0',
      qtyMilli: '0',
      docCount: 0,
      revision: 0,
      schemaVersion: 6,
    };
    touchedDaily.set(dk, {
      ...curD,
      debitMinor: addMoney(curD.debitMinor, ln.debitMinor),
      creditMinor: addMoney(curD.creditMinor, ln.creditMinor),
      docCount: (curD.docCount || 0) + 1,
      updatedAtUtc: nowUtc,
    });

    const curM = touchedMonthly.get(mk) || monthlyMap.get(mk) || {
      id: idFactory(),
      businessId,
      generationId,
      kind: 'ledger',
      branchId: branchId || null,
      keyId: ln.accountId,
      month,
      debitMinor: '0',
      creditMinor: '0',
      qtyMilli: '0',
      docCount: 0,
      revision: 0,
      schemaVersion: 6,
    };
    touchedMonthly.set(mk, {
      ...curM,
      debitMinor: addMoney(curM.debitMinor, ln.debitMinor),
      creditMinor: addMoney(curM.creditMinor, ln.creditMinor),
      docCount: (curM.docCount || 0) + 1,
      updatedAtUtc: nowUtc,
    });
  }

  return [
    ...Array.from(touchedDaily.values()).map((r) => ({ store: 'aggDaily', type: 'put', record: r })),
    ...Array.from(touchedMonthly.values()).map((r) => ({ store: 'aggMonthly', type: 'put', record: r })),
  ];
}

export async function createCashAccount({
  db,
  businessId,
  generationId,
  branchId = null,
  name,
  accountType = 'cash',
  accountCode = '1101',
  accountNumber = '',
  actorProfileId = 'owner',
  idempotencyKey = null,
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return fail('VALIDATION_ERR', 'Nama akun kas/bank wajib diisi.');

  return executeWriteCommand({
    db,
    businessId,
    generationId,
    actorProfileId,
    idempotencyKey,
    action: 'CASH_ACCOUNT_CREATE',
    entityType: 'cashAccount',
    storeNames: ['cashAccounts', 'accounts'],
    onlineGateCheck,
    clock,
    idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const accounts = await getAllForBusiness(db, 'accounts', businessId, generationId);
      const glAccount = accounts.find((a) => a.code === accountCode);
      if (!glAccount) throw new AppError('VALIDATION_ERR', `Akun COA ${accountCode} tidak ditemukan.`);
      const id = idFactory();
      const record = {
        id,
        businessId,
        generationId,
        branchId,
        name: cleanName,
        kind: accountType,
        glAccountId: glAccount.id,
        glAccountCode: glAccount.code,
        accountNumber: String(accountNumber || ''),
        isActive: true,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: actorProfileId,
        updatedBy: actorProfileId,
        schemaVersion: 6,
      };
      return {
        entityId: id,
        operations: [{ store: 'cashAccounts', type: 'put', record }],
        auditPayload: { name: cleanName, glAccountCode: accountCode },
        resultRef: { cashAccountId: id },
        value: record,
      };
    },
  });
}

export async function postJournal({
  db,
  businessId,
  generationId,
  branchId = null,
  businessDate,
  sourceType = 'manual',
  sourceId = null,
  memo = '',
  lines,
  actorProfileId = 'owner',
  idempotencyKey = null,
  allowSoftLocked = false,
  softLockReason = '',
  reversalOfId = null,
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
  storeWriter = undefined,
}) {
  return executeWriteCommand({
    db,
    businessId,
    generationId,
    actorProfileId,
    idempotencyKey,
    action: reversalOfId ? 'JOURNAL_REVERSE' : 'JOURNAL_POST',
    entityType: 'journal',
    storeNames: ['accounts', 'fiscalPeriods', 'sequences', 'journals', 'journalLines', 'aggDaily', 'aggMonthly'],
    onlineGateCheck,
    clock,
    idFactory,
    storeWriter,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);

      checkPeriodForPosting(periods, businessDate, { allowSoftLocked, reason: softLockReason });

      const validAccountIds = new Set(accounts.map((a) => a.id));
      const { seqRecord, docNo } = nextSequencePlan({
        existingSequences: seqs,
        businessId,
        generationId,
        branchId,
        docType: 'JU',
        dateStr: businessDate,
        nowUtc,
        actorProfileId,
        idFactory,
      });

      const journalId = idFactory();
      const { journal, journalLines } = buildBalancedJournal({
        id: journalId,
        businessId,
        generationId,
        branchId,
        journalNo: docNo,
        businessDate,
        sourceType,
        sourceId: sourceId || journalId,
        memo,
        idempotencyKey: idempotencyKey || journalId,
        actorProfileId,
        nowUtc,
        lines,
        lineIdFactory: () => idFactory(),
        validAccountIds,
        reversalOfId,
      });

      const aggOps = buildAggDeltas({
        existingDaily,
        existingMonthly,
        businessId,
        generationId,
        branchId,
        businessDate,
        journalLines,
        nowUtc,
        idFactory,
      });

      return {
        entityId: journalId,
        operations: [
          { store: 'sequences', type: 'put', record: seqRecord },
          { store: 'journals', type: 'put', record: journal },
          ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
          ...aggOps,
        ],
        auditPayload: { journalNo: docNo, totalDebitMinor: journal.totalDebitMinor, businessDate, memo },
        resultRef: { journalId, journalNo: docNo },
        value: { journal, journalLines },
      };
    },
  });
}

export async function reverseJournal({
  db,
  businessId,
  generationId,
  originalJournalId,
  businessDate,
  reason = '',
  actorProfileId = 'owner',
  idempotencyKey = null,
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
}) {
  if (!String(reason || '').trim()) {
    return fail('VALIDATION_ERR', 'Alasan reversal jurnal wajib diisi.');
  }
  const [journals, allLines] = await Promise.all([
    getAllForBusiness(db, 'journals', businessId, generationId),
    getAllForBusiness(db, 'journalLines', businessId, generationId),
  ]);
  const orig = journals.find((j) => j.id === originalJournalId);
  if (!orig) return fail('NOT_FOUND', 'Jurnal asal tidak ditemukan.');
  const origLines = allLines.filter((l) => l.journalId === originalJournalId);
  const revLines = buildReversalLines(origLines);

  return postJournal({
    db,
    businessId,
    generationId,
    branchId: orig.branchId,
    businessDate: businessDate || orig.businessDate,
    sourceType: 'reversal',
    sourceId: originalJournalId,
    memo: `Reversal ${orig.journalNo}: ${reason}`,
    lines: revLines,
    actorProfileId,
    idempotencyKey,
    reversalOfId: originalJournalId,
    onlineGateCheck,
    clock,
    idFactory,
  });
}

export async function setFiscalPeriodStatus({
  db,
  businessId,
  generationId,
  periodKey,
  targetStatus,
  reason = '',
  actorProfileId = 'owner',
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db,
    businessId,
    generationId,
    actorProfileId,
    action: 'FISCAL_PERIOD_STATUS',
    entityType: 'fiscalPeriod',
    storeNames: ['fiscalPeriods'],
    onlineGateCheck,
    clock,
    idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const periods = await getAllForBusiness(db, 'fiscalPeriods', businessId, generationId);
      const existing = periods.find((p) => p.periodKey === periodKey);
      const curStatus = existing ? existing.status : 'open';
      assertTransition('fiscalPeriod', curStatus, targetStatus, reason);

      const rec = existing
        ? {
          ...existing,
          status: targetStatus,
          closedAtUtc: targetStatus === 'closed' ? nowUtc : existing.closedAtUtc,
          closedBy: targetStatus === 'closed' ? actorProfileId : existing.closedBy,
          reopenReason: curStatus === 'closed' && targetStatus === 'open' ? reason : existing.reopenReason,
          updatedAtUtc: nowUtc,
          updatedBy: actorProfileId,
        }
        : {
          id: `fp_${businessId}_${periodKey}`,
          businessId,
          generationId,
          year: Number(periodKey.slice(0, 4)),
          month: Number(periodKey.slice(4, 6)),
          periodKey,
          status: targetStatus,
          closedAtUtc: targetStatus === 'closed' ? nowUtc : null,
          closedBy: targetStatus === 'closed' ? actorProfileId : null,
          reopenReason: null,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          createdBy: actorProfileId,
          updatedBy: actorProfileId,
          schemaVersion: 6,
        };

      return {
        entityId: rec.id,
        operations: [{ store: 'fiscalPeriods', type: 'put', record: rec }],
        auditPayload: { periodKey, from: curStatus, to: targetStatus, reason },
        resultRef: { periodId: rec.id, periodKey, status: targetStatus },
        value: rec,
      };
    },
  });
}

export async function recordInternalTransfer({
  db,
  businessId,
  generationId,
  fromAccountId,
  toAccountId,
  amountMinor,
  businessDate,
  memo = 'Transfer kas internal',
  actorProfileId = 'owner',
  idempotencyKey = null,
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
}) {
  if (fromAccountId === toAccountId) {
    return fail('VALIDATION_ERR', 'Akun asal dan tujuan tidak boleh sama.');
  }
  const amt = toBigIntMinor(amountMinor);
  if (amt <= 0n) return fail('VALIDATION_ERR', 'Nominal transfer harus lebih dari nol.');

  return postJournal({
    db,
    businessId,
    generationId,
    businessDate,
    sourceType: 'cash_transfer',
    memo,
    lines: [
      { accountId: toAccountId, debitMinor: amt.toString(), creditMinor: '0', memo },
      { accountId: fromAccountId, debitMinor: '0', creditMinor: amt.toString(), memo },
    ],
    actorProfileId,
    idempotencyKey,
    onlineGateCheck,
    clock,
    idFactory,
  });
}
