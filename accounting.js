// src/assets/domain/accounting.js
// Mesin akuntansi double-entry murni tanpa I/O (PRD Bab 12, E-06, E-10, E-19, E-21).

import { AppError } from '../core/errors.js';
import { toBigIntMinor, sumMoney, negMoney } from '../core/money.js';

export const DOC_PREFIXES = Object.freeze({
  JU: 'JU',
  INV: 'INV',
  POS: 'POS',
  QT: 'QT',
  PO: 'PO',
  GRN: 'GRN',
  BILL: 'BILL',
  TRF: 'TRF',
  OPN: 'OPN',
  WO: 'WO',
  SRV: 'SRV',
  SEW: 'SEW',
  PAY: 'PAY',
  RFQ: 'RFQ',
});

/**
 * Format nomor dokumen sesuai PRD 20.1 & E-10.
 */
export function formatDocNumber({ prefix, dateStr, sequenceNo, branchCode = null, multiBranch = false }) {
  const cleanPrefix = String(prefix).toUpperCase();
  const y = dateStr.slice(0, 4);
  const m = dateStr.slice(5, 7);
  const d = dateStr.slice(8, 10);
  const seqStr = String(sequenceNo).padStart(4, '0');
  if (cleanPrefix === 'POS') {
    return multiBranch && branchCode
      ? `POS/${branchCode}/${y}${m}${d}/${seqStr}`
      : `POS/${y}${m}${d}/${seqStr}`;
  }
  return multiBranch && branchCode
    ? `${cleanPrefix}/${branchCode}/${y}/${m}/${seqStr}`
    : `${cleanPrefix}/${y}/${m}/${seqStr}`;
}

/**
 * Validasi keseimbangan dan invarian baris jurnal double-entry (PRD 12.3).
 */
export function validateJournalLines(lines, validAccountIds = null) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new AppError('JRN_UNBALANCED', 'Jurnal minimal harus memiliki 2 baris.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || !ln.accountId) {
      throw new AppError('VALIDATION_ERR', `Baris jurnal #${i + 1} tidak memiliki accountId.`);
    }
    if (validAccountIds && !validAccountIds.has(ln.accountId)) {
      throw new AppError('VALIDATION_ERR', `Akun tidak ditemukan pada bisnis ini: ${ln.accountId}`);
    }
    const debit = toBigIntMinor(ln.debitMinor ?? '0');
    const credit = toBigIntMinor(ln.creditMinor ?? '0');
    if (debit < 0n || credit < 0n) {
      throw new AppError('VALIDATION_ERR', `Nilai debit/kredit tidak boleh negatif pada baris #${i + 1}.`);
    }
    if ((debit > 0n && credit > 0n) || (debit === 0n && credit === 0n)) {
      throw new AppError('JRN_UNBALANCED', `Baris jurnal #${i + 1} harus mengisi tepat satu sisi (> 0).`);
    }
    totalDebit += debit;
    totalCredit += credit;
  }

  if (totalDebit !== totalCredit || totalDebit === 0n) {
    throw new AppError('JRN_UNBALANCED');
  }

  return {
    totalDebitMinor: totalDebit.toString(),
    totalCreditMinor: totalCredit.toString(),
    balanced: true,
  };
}

/**
 * Membangun jurnal tervalidasi (murni, id disuntik pemanggil).
 */
export function buildBalancedJournal({
  id,
  businessId,
  generationId,
  branchId,
  journalNo,
  businessDate,
  sourceType,
  sourceId,
  memo,
  idempotencyKey,
  actorProfileId,
  nowUtc,
  lines,
  lineIdFactory,
  validAccountIds = null,
  reversalOfId = null,
}) {
  const { totalDebitMinor, totalCreditMinor } = validateJournalLines(lines, validAccountIds);
  const journal = {
    id,
    businessId,
    generationId,
    branchId: branchId || null,
    journalNo,
    businessDate,
    sourceType,
    sourceId,
    memo: String(memo || ''),
    idempotencyKey,
    status: 'posted',
    totalDebitMinor,
    totalCreditMinor,
    reversalOfId: reversalOfId || null,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
    createdBy: actorProfileId,
    updatedBy: actorProfileId,
    schemaVersion: 6,
  };

  const journalLines = lines.map((ln, idx) => ({
    id: lineIdFactory(idx),
    businessId,
    generationId,
    journalId: id,
    branchId: branchId || null,
    businessDate,
    accountId: ln.accountId,
    debitMinor: toBigIntMinor(ln.debitMinor ?? '0').toString(),
    creditMinor: toBigIntMinor(ln.creditMinor ?? '0').toString(),
    currency: ln.currency || 'IDR',
    rateScaled: ln.rateScaled || '100000000',
    contactId: ln.contactId || null,
    projectId: ln.projectId || null,
    costCenterId: ln.costCenterId || null,
    memo: String(ln.memo || ''),
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
    createdBy: actorProfileId,
    updatedBy: actorProfileId,
    schemaVersion: 6,
  }));

  return { journal, journalLines };
}

/**
 * Membangun jurnal pembalik (reversal) — cermin persis dari jurnal asal.
 */
export function buildReversalLines(originalLines) {
  return originalLines.map((ln) => ({
    accountId: ln.accountId,
    debitMinor: toBigIntMinor(ln.creditMinor ?? '0').toString(),
    creditMinor: toBigIntMinor(ln.debitMinor ?? '0').toString(),
    currency: ln.currency || 'IDR',
    rateScaled: ln.rateScaled || '100000000',
    contactId: ln.contactId || null,
    projectId: ln.projectId || null,
    costCenterId: ln.costCenterId || null,
    memo: `Reversal: ${ln.memo || ''}`.trim(),
  }));
}

/**
 * Menghitung saldo bersih per akun dari array journalLines.
 * Mengembalikan Map<accountId, { debit: bigint, credit: bigint, netDebit: bigint }>
 */
export function computeAccountBalances(journalLines) {
  const map = new Map();
  for (const ln of journalLines) {
    let entry = map.get(ln.accountId);
    if (!entry) {
      entry = { debit: 0n, credit: 0n };
      map.set(ln.accountId, entry);
    }
    entry.debit += toBigIntMinor(ln.debitMinor ?? '0');
    entry.credit += toBigIntMinor(ln.creditMinor ?? '0');
  }
  return map;
}

/**
 * Menghitung persamaan akuntansi (V02): Aset = Kewajiban + Ekuitas + Laba/Rugi Akumulatif.
 */
export function computeAccountingEquation(accounts, journalLines) {
  const balances = computeAccountBalances(journalLines);
  let assets = 0n;
  let liabilities = 0n;
  let equity = 0n;
  let revenue = 0n;
  let expense = 0n;

  for (const acc of accounts) {
    const bal = balances.get(acc.id) || { debit: 0n, credit: 0n };
    if (acc.accountType === 'asset') {
      assets += bal.debit - bal.credit;
    } else if (acc.accountType === 'liability') {
      liabilities += bal.credit - bal.debit;
    } else if (acc.accountType === 'equity') {
      equity += bal.credit - bal.debit;
    } else if (acc.accountType === 'revenue') {
      revenue += bal.credit - bal.debit;
    } else if (acc.accountType === 'expense') {
      expense += bal.debit - bal.credit;
    }
  }

  const netIncome = revenue - expense;
  const rightSide = liabilities + equity + netIncome;
  return {
    assetsMinor: assets.toString(),
    liabilitiesMinor: liabilities.toString(),
    equityMinor: equity.toString(),
    revenueMinor: revenue.toString(),
    expenseMinor: expense.toString(),
    netIncomeMinor: netIncome.toString(),
    diffMinor: (assets - rightSide).toString(),
    balanced: assets === rightSide,
  };
}

/**
 * Helper pembulatan kas (cash rounding) terpisah ke akun 6902.
 */
export function buildCashRoundingLine({ diffMinor, roundingAccountId }) {
  const d = toBigIntMinor(diffMinor);
  if (d === 0n) return null;
  if (d > 0n) {
    return { accountId: roundingAccountId, debitMinor: '0', creditMinor: d.toString(), memo: 'Pembulatan kas' };
  }
  return { accountId: roundingAccountId, debitMinor: negMoney(d), creditMinor: '0', memo: 'Pembulatan kas' };
}

export function sumLinesMinor(lines, field) {
  return sumMoney(lines.map((l) => l[field] ?? '0'));
}
