// src/assets/domain/depreciation.js
// Jadwal penyusutan garis lurus & saldo menurun (nilai residu tepat di akhir umur).

import { AppError } from '../core/errors.js';
import { divRound, toBigIntMinor } from '../core/money.js';

export function calcMonthlyDepreciation({
  method,
  acquisitionCostMinor,
  salvageValueMinor,
  usefulLifeMonths,
  accumulatedDepMinor,
  monthIndex, // 1..usefulLifeMonths
  decliningFactorBp = '20000', // 200% default untuk double declining
}) {
  const cost = toBigIntMinor(acquisitionCostMinor);
  const salvage = toBigIntMinor(salvageValueMinor);
  const accum = toBigIntMinor(accumulatedDepMinor);
  const depreciable = cost - salvage;
  if (usefulLifeMonths <= 0) throw new AppError('VALIDATION_ERR', 'Umur manfaat harus > 0 bulan.');
  if (depreciable <= 0n) return '0';

  const maxAllowed = depreciable - accum;
  if (maxAllowed <= 0n) return '0';

  // Bulan terakhir menutup tepat ke nilai residu
  if (monthIndex >= usefulLifeMonths) {
    return maxAllowed.toString();
  }

  let dep;
  if (method === 'declining_balance') {
    const bookValue = cost - accum;
    const annualRateBp = divRound(BigInt(decliningFactorBp), BigInt(Math.max(1, Math.ceil(usefulLifeMonths / 12))));
    dep = divRound(bookValue * annualRateBp, 10000n * 12n);
  } else {
    dep = divRound(depreciable, BigInt(usefulLifeMonths));
  }

  if (dep > maxAllowed) dep = maxAllowed;
  if (dep < 0n) dep = 0n;
  return dep.toString();
}
