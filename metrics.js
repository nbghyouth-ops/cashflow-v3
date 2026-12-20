// src/assets/services/metrics.js
// Definisi tunggal metrik dashboard (PRD 12.8) — tidak boleh ada angka 0% palsu untuk pertumbuhan.

import { computeAccountBalances, computeAccountingEquation } from '../domain/accounting.js';
import { addMoney, subMoney, toBigIntMinor, sumMoney } from '../core/money.js';
import { getAllForBusiness } from '../storage/idb.js';

export async function computeDashboardMetrics(db, businessId, generationId) {
  const [accounts, journals, journalLines, invoices, vendorBills, products, stockLevels] = await Promise.all([
    getAllForBusiness(db, 'accounts', businessId, generationId),
    getAllForBusiness(db, 'journals', businessId, generationId),
    getAllForBusiness(db, 'journalLines', businessId, generationId),
    getAllForBusiness(db, 'invoices', businessId, generationId),
    getAllForBusiness(db, 'vendorBills', businessId, generationId),
    getAllForBusiness(db, 'products', businessId, generationId),
    getAllForBusiness(db, 'stockLevels', businessId, generationId),
  ]);

  const balances = computeAccountBalances(journalLines);
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const cashCodes = new Set(['1101', '1102', '1103']);

  let cashBalance = 0n;
  let cashIn = 0n;
  let cashOut = 0n;

  for (const jl of journalLines) {
    const acc = accById.get(jl.accountId);
    if (!acc || !cashCodes.has(acc.code)) continue;
    const d = toBigIntMinor(jl.debitMinor);
    const c = toBigIntMinor(jl.creditMinor);
    cashBalance += d - c;
    // Keluarkan transfer internal dari cash in/out eksternal
    const parentJ = journals.find((j) => j.id === jl.journalId);
    if (parentJ?.sourceType === 'cash_transfer') continue;
    cashIn += d;
    cashOut += c;
  }

  const eq = computeAccountingEquation(accounts, journalLines);
  const arTotal = sumMoney(invoices.filter((i) => i.status !== 'draft' && i.status !== 'cancelled').map((i) => i.remainingMinor || '0'));
  const apTotal = sumMoney(vendorBills.filter((b) => b.status !== 'draft' && b.status !== 'cancelled').map((b) => b.remainingMinor || '0'));
  const inventoryValue = sumMoney(stockLevels.map((l) => l.valuationMinor || '0'));

  const recentTransactions = [...journals]
    .sort((a, b) => (b.businessDate + b.createdAtUtc).localeCompare(a.businessDate + a.createdAtUtc))
    .slice(0, 8)
    .map((j) => ({
      id: j.id,
      journalNo: j.journalNo,
      businessDate: j.businessDate,
      memo: j.memo,
      sourceType: j.sourceType,
      totalMinor: j.totalDebitMinor,
      status: j.status,
    }));

  const hasData = journals.length > 0;
  return {
    hasData,
    cashBalanceMinor: cashBalance.toString(),
    cashInMinor: cashIn.toString(),
    cashOutMinor: cashOut.toString(),
    netCashFlowMinor: (cashIn - cashOut).toString(),
    revenueMinor: eq.revenueMinor,
    expenseMinor: eq.expenseMinor,
    netProfitMinor: eq.netIncomeMinor,
    arTotalMinor: arTotal,
    apTotalMinor: apTotal,
    inventoryValueMinor: inventoryValue,
    growthLabel: hasData ? 'Belum ada pembanding' : 'Belum ada pembanding',
    recentTransactions,
    productCount: products.length,
    journalCount: journals.length,
    equationBalanced: eq.balanced,
  };
}
