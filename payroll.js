// src/assets/domain/payroll.js
// Perhitungan payroll bersih & potongan kasbon/pajak/BPJS (catatan lokal).

import { addMoney, subMoney, sumMoney } from '../core/money.js';

export function computePayrollLine({
  baseSalaryMinor = '0',
  allowancesMinor = '0',
  overtimeMinor = '0',
  bonusMinor = '0',
  advanceDeductionMinor = '0',
  taxDeductionMinor = '0',
  otherDeductionMinor = '0',
}) {
  const gross = sumMoney([baseSalaryMinor, allowancesMinor, overtimeMinor, bonusMinor]);
  const deductions = sumMoney([advanceDeductionMinor, taxDeductionMinor, otherDeductionMinor]);
  const net = subMoney(gross, deductions);
  return {
    grossMinor: gross,
    totalDeductionsMinor: deductions,
    netPayMinor: net,
  };
}

export function computePayrollTotals(lines) {
  let totalGross = '0';
  let totalDed = '0';
  let totalNet = '0';
  for (const ln of lines) {
    totalGross = addMoney(totalGross, ln.grossMinor);
    totalDed = addMoney(totalDed, ln.totalDeductionsMinor);
    totalNet = addMoney(totalNet, ln.netPayMinor);
  }
  return { totalGrossMinor: totalGross, totalDeductionsMinor: totalDed, totalNetPayMinor: totalNet };
}
