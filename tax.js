// src/assets/domain/tax.js
// Perhitungan pajak berdasarkan taxCodes yang dikonfigurasi pengguna (E-08).
// Tidak ada tarif pajak default/hardcoded di kode.

import { mulBp, sumMoney, toBigIntMinor } from '../core/money.js';
import { allocateRounded } from './allocation.js';

/**
 * @param {Array<{id: string, taxableBaseMinor: string, taxRateBp?: string}>} lines
 * @param {'line'|'document'} roundingBasis
 */
export function computeDocumentTax(lines, { roundingBasis = 'line', documentRateBp = null } = {}) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { totalTaxMinor: '0', lineTaxes: [] };
  }

  if (roundingBasis === 'document' && documentRateBp !== null && documentRateBp !== undefined) {
    const totalBase = sumMoney(lines.map((l) => l.taxableBaseMinor));
    const totalTax = mulBp(totalBase, documentRateBp);
    const alloc = allocateRounded(
      totalTax,
      lines.map((l) => ({ id: l.id, basis: l.taxableBaseMinor }))
    );
    return {
      totalTaxMinor: totalTax,
      lineTaxes: alloc.map((a) => ({ id: a.id, taxMinor: a.amountMinor })),
    };
  }

  const lineTaxes = lines.map((l) => {
    const rate = l.taxRateBp ?? documentRateBp ?? '0';
    const tax = toBigIntMinor(rate) === 0n ? '0' : mulBp(l.taxableBaseMinor, rate);
    return { id: l.id, taxMinor: tax };
  });

  return {
    totalTaxMinor: sumMoney(lineTaxes.map((t) => t.taxMinor)),
    lineTaxes,
  };
}
