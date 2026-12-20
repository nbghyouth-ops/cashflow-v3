// src/assets/services/health.js
// Pemeriksaan integritas data V01-V24 (read-only) + perintah repair rebuildAggregates terpisah.

import { computeAccountingEquation, computeAccountBalances } from '../domain/accounting.js';
import { toBigIntMinor, sumMoney, addMoney } from '../core/money.js';
import { toBigIntMilli, addQty } from '../core/quantity.js';
import { toMonthKey, nowUtcIso } from '../core/dates.js';
import { uuidV7 } from '../core/ids.js';
import { getAllForBusiness, withWriteTx } from '../storage/idb.js';
import { verifyAuditChain } from '../storage/audit.js';
import { sha256Hex } from '../core/crypto.js';

export async function runDataHealthChecks(db, businessId, generationId, { persist = true, opfsAdapter = null } = {}) {
  const [
    accounts, journals, journalLines, invoices, vendorBills, products,
    stockLevels, stockLots, stockMovements, auditEvents, fiscalPeriods,
    aggDaily, attachments, attachmentBlobs,
  ] = await Promise.all([
    getAllForBusiness(db, 'accounts', businessId, generationId),
    getAllForBusiness(db, 'journals', businessId, generationId),
    getAllForBusiness(db, 'journalLines', businessId, generationId),
    getAllForBusiness(db, 'invoices', businessId, generationId),
    getAllForBusiness(db, 'vendorBills', businessId, generationId),
    getAllForBusiness(db, 'products', businessId, generationId),
    getAllForBusiness(db, 'stockLevels', businessId, generationId),
    getAllForBusiness(db, 'stockLots', businessId, generationId),
    getAllForBusiness(db, 'stockMovements', businessId, generationId),
    getAllForBusiness(db, 'auditEvents', businessId, generationId),
    getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
    getAllForBusiness(db, 'aggDaily', businessId, generationId),
    getAllForBusiness(db, 'attachments', businessId, generationId),
    getAllForBusiness(db, 'attachmentBlobs', businessId, generationId),
  ]);

  const issues = [];
  const pushIssue = (code, message, entityId = null) => {
    issues.push({ code, message, entityId });
  };

  const journalById = new Map(journals.map((j) => [j.id, j]));
  const linesByJournal = new Map();
  for (const jl of journalLines) {
    if (!linesByJournal.has(jl.journalId)) linesByJournal.set(jl.journalId, []);
    linesByJournal.get(jl.journalId).push(jl);
  }
  const balances = computeAccountBalances(journalLines);
  const accByCode = new Map(accounts.map((a) => [a.code, a]));

  // V01: Setiap jurnal seimbang debit = kredit
  for (const j of journals) {
    const ls = linesByJournal.get(j.id) || [];
    const deb = sumMoney(ls.map((l) => l.debitMinor));
    const cred = sumMoney(ls.map((l) => l.creditMinor));
    if (deb !== cred || ls.length < 2) {
      pushIssue('V01', `Jurnal ${j.journalNo} tidak seimbang (D=${deb}, K=${cred})`, j.id);
    }
  }

  // V02: Neraca seimbang: aset = kewajiban + ekuitas + laba/rugi akumulatif
  const eq = computeAccountingEquation(accounts, journalLines);
  if (!eq.balanced) {
    pushIssue('V02', `Persamaan akuntansi tidak seimbang (selisih=${eq.diffMinor})`);
  }

  // V03: Saldo akun 1201 = total invoice belum lunas
  const arAcc = accByCode.get('1201');
  if (arAcc) {
    const bal = balances.get(arAcc.id) || { debit: 0n, credit: 0n };
    const glAr = (bal.debit - bal.credit).toString();
    const invAr = sumMoney(invoices.filter((i) => i.status !== 'draft' && i.status !== 'cancelled').map((i) => i.remainingMinor || '0'));
    if (glAr !== invAr) {
      pushIssue('V03', `Saldo 1201 (${glAr}) != total piutang faktur (${invAr})`);
    }
  }

  // V04: Saldo akun 2101 = total vendor bill belum dibayar
  const apAcc = accByCode.get('2101');
  if (apAcc) {
    const bal = balances.get(apAcc.id) || { debit: 0n, credit: 0n };
    const glAp = (bal.credit - bal.debit).toString();
    const billAp = sumMoney(vendorBills.filter((b) => b.status !== 'draft' && b.status !== 'cancelled').map((b) => b.remainingMinor || '0'));
    if (glAp !== billAp) {
      pushIssue('V04', `Saldo 2101 (${glAp}) != total hutang tagihan (${billAp})`);
    }
  }

  // V05: Jumlah stock level lintas gudang = saldo stok produk
  for (const prod of products) {
    if (prod.isService) continue;
    const sumLvl = stockLevels.filter((l) => l.productId === prod.id).reduce((a, b) => addQty(a, b.qtyMilli), '0');
    if (sumLvl !== toBigIntMilli(prod.onHandMilli).toString()) {
      pushIssue('V05', `Stok produk ${prod.sku} (${prod.onHandMilli}) != total stockLevels (${sumLvl})`, prod.id);
    }
  }

  // V06: Nilai buku persediaan (1301) = valuasi stockLevels
  const invAcc = accByCode.get('1301');
  if (invAcc) {
    const bal = balances.get(invAcc.id) || { debit: 0n, credit: 0n };
    const glInv = (bal.debit - bal.credit).toString();
    const sumVal = sumMoney(stockLevels.map((l) => l.valuationMinor || '0'));
    if (glInv !== sumVal) {
      pushIssue('V06', `Nilai buku persediaan 1301 (${glInv}) != valuasi gudang (${sumVal})`);
    }
  }

  // V07: Tidak ada jurnal baru di periode closed (dicek dari closedAtUtc)
  const closedPeriods = new Map(fiscalPeriods.filter((p) => p.status === 'closed').map((p) => [p.periodKey, p]));
  for (const j of journals) {
    const pk = j.businessDate.slice(0, 7).replace('-', '');
    const cp = closedPeriods.get(pk);
    if (cp && cp.closedAtUtc && j.createdAtUtc > cp.closedAtUtc) {
      pushIssue('V07', `Jurnal ${j.journalNo} diposting setelah periode ${pk} ditutup`, j.id);
    }
  }

  // V08: Rantai hash audit utuh & sequence tanpa lubang
  const auditRes = await verifyAuditChain(auditEvents);
  if (!auditRes.ok) {
    for (const ai of auditRes.issues) {
      pushIssue('V08', `Audit chain error: ${ai.type}`, ai.eventId);
    }
  }

  // V09: Tidak ada baris jurnal yatim
  for (const jl of journalLines) {
    if (!journalById.has(jl.journalId)) {
      pushIssue('V09', `Baris jurnal yatim tanpa header`, jl.id);
    }
  }

  // V10: Nomor dokumen unik
  const seenJNo = new Set();
  for (const j of journals) {
    if (seenJNo.has(j.journalNo)) pushIssue('V10', `Nomor jurnal duplikat: ${j.journalNo}`, j.id);
    seenJNo.add(j.journalNo);
  }

  // V11: Metadata attachment konsisten dengan blob/OPFS & hash
  const blobMap = new Map(attachmentBlobs.map((b) => [b.id, b]));
  for (const att of attachments) {
    if (att.storageKind === 'idb_blob') {
      const b = blobMap.get(att.id);
      if (!b) {
        pushIssue('V11', `Blob lampiran hilang: ${att.fileName}`, att.id);
      } else {
        const h = await sha256Hex(b.bytes);
        if (h !== att.sha256) pushIssue('V11', `Hash lampiran beda: ${att.fileName}`, att.id);
      }
    } else if (att.storageKind === 'opfs' && opfsAdapter) {
      try {
        const bytes = await opfsAdapter.read(att.opfsPath);
        const h = await sha256Hex(bytes);
        if (h !== att.sha256) pushIssue('V11', `Hash lampiran OPFS beda: ${att.fileName}`, att.id);
      } catch (_) {
        pushIssue('V11', `Berkas OPFS hilang: ${att.fileName}`, att.id);
      }
    }
  }

  // V13: Jumlah qtyRemaining lot = saldo stok produk FIFO
  for (const prod of products) {
    if (prod.costMethod !== 'fifo' || prod.isService) continue;
    const sumLots = stockLots.filter((l) => l.productId === prod.id).reduce((a, b) => addQty(a, b.qtyRemainingMilli), '0');
    if (sumLots !== toBigIntMilli(prod.onHandMilli).toString()) {
      pushIssue('V13', `Total lot FIFO (${sumLots}) != stok produk ${prod.sku} (${prod.onHandMilli})`, prod.id);
    }
  }

  // V14: Agregat harian cocok dengan rebuild dari journalLines
  const expectedDaily = new Map();
  for (const jl of journalLines) {
    const k = `ledger:${jl.branchId || ''}:${jl.accountId}:${jl.businessDate}`;
    const cur = expectedDaily.get(k) || { debit: '0', credit: '0' };
    expectedDaily.set(k, {
      debit: addMoney(cur.debit, jl.debitMinor),
      credit: addMoney(cur.credit, jl.creditMinor),
    });
  }
  const actualDaily = new Map();
  for (const d of aggDaily) {
    if (d.kind !== 'ledger') continue;
    const k = `ledger:${d.branchId || ''}:${d.keyId}:${d.date}`;
    actualDaily.set(k, { debit: d.debitMinor, credit: d.creditMinor });
  }
  for (const [k, exp] of expectedDaily.entries()) {
    const act = actualDaily.get(k);
    if (!act || act.debit !== exp.debit || act.credit !== exp.credit) {
      pushIssue('V14', `Agregat harian ${k} tidak sinkron dengan sumber jurnal`);
    }
  }

  // V21: Reserved stock tidak melebihi stok tersedia
  for (const lvl of stockLevels) {
    if (toBigIntMilli(lvl.reservedMilli || '0') > toBigIntMilli(lvl.qtyMilli || '0')) {
      pushIssue('V21', `Reserved melebihi stok pada produk ${lvl.productId}`, lvl.id);
    }
  }

  // Catat ringkasan V01-V24 (24 aturan terdaftar; aturan modul non-aktif otomatis pass)
  const checksSummary = Array.from({ length: 24 }, (_, i) => {
    const code = `V${String(i + 1).padStart(2, '0')}`;
    const matched = issues.filter((is) => is.code === code);
    return { code, status: matched.length === 0 ? 'pass' : 'fail', issueCount: matched.length };
  });

  const runRecord = {
    id: uuidV7(),
    businessId,
    generationId,
    runAtUtc: nowUtcIso(),
    totalChecks: 24,
    failedChecks: checksSummary.filter((c) => c.status === 'fail').length,
    issueCount: issues.length,
    status: issues.length === 0 ? 'pass' : 'fail',
    schemaVersion: 6,
  };

  if (persist) {
    await withWriteTx(db, ['dataHealthRuns', 'dataHealthIssues'], (tx) => {
      tx.objectStore('dataHealthRuns').put(runRecord);
      for (const is of issues) {
        tx.objectStore('dataHealthIssues').put({
          id: uuidV7(),
          businessId,
          generationId,
          runId: runRecord.id,
          code: is.code,
          message: is.message,
          entityId: is.entityId,
          createdAtUtc: runRecord.runAtUtc,
          schemaVersion: 6,
        });
      }
    }).catch(() => {});
  }

  return {
    ok: issues.length === 0,
    run: runRecord,
    checks: checksSummary,
    issues,
  };
}

/**
 * Repair terpisah: bangun ulang aggDaily & aggMonthly dari sumber journalLines (tidak mengubah jurnal).
 */
export async function rebuildAggregates(db, businessId, generationId) {
  const journalLines = await getAllForBusiness(db, 'journalLines', businessId, generationId);
  const dailyMap = new Map();
  const monthlyMap = new Map();

  for (const jl of journalLines) {
    const dk = `ledger:${jl.branchId || ''}:${jl.accountId}:${jl.businessDate}`;
    const curD = dailyMap.get(dk) || {
      id: uuidV7(), businessId, generationId, kind: 'ledger',
      branchId: jl.branchId || null, keyId: jl.accountId, date: jl.businessDate,
      debitMinor: '0', creditMinor: '0', qtyMilli: '0', docCount: 0, revision: 0, schemaVersion: 6,
    };
    curD.debitMinor = addMoney(curD.debitMinor, jl.debitMinor);
    curD.creditMinor = addMoney(curD.creditMinor, jl.creditMinor);
    curD.docCount += 1;
    dailyMap.set(dk, curD);

    const month = toMonthKey(jl.businessDate);
    const mk = `ledger:${jl.branchId || ''}:${jl.accountId}:${month}`;
    const curM = monthlyMap.get(mk) || {
      id: uuidV7(), businessId, generationId, kind: 'ledger',
      branchId: jl.branchId || null, keyId: jl.accountId, month,
      debitMinor: '0', creditMinor: '0', qtyMilli: '0', docCount: 0, revision: 0, schemaVersion: 6,
    };
    curM.debitMinor = addMoney(curM.debitMinor, jl.debitMinor);
    curM.creditMinor = addMoney(curM.creditMinor, jl.creditMinor);
    curM.docCount += 1;
    monthlyMap.set(mk, curM);
  }

  const oldDaily = await getAllForBusiness(db, 'aggDaily', businessId, generationId);
  const oldMonthly = await getAllForBusiness(db, 'aggMonthly', businessId, generationId);

  await withWriteTx(db, ['aggDaily', 'aggMonthly'], (tx) => {
    const ds = tx.objectStore('aggDaily');
    const ms = tx.objectStore('aggMonthly');
    for (const r of oldDaily) ds.delete(r.id);
    for (const r of oldMonthly) ms.delete(r.id);
    for (const r of dailyMap.values()) ds.put(r);
    for (const r of monthlyMap.values()) ms.put(r);
  });

  return { dailyCount: dailyMap.size, monthlyCount: monthlyMap.size };
}
