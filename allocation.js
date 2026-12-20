// src/assets/domain/allocation.js
// Satu-satunya implementasi alokasi pembulatan kanonis (PRD 12.2, E-09).
// Selisih pembulatan ditambahkan seluruhnya ke baris dengan basis terbesar; tie-break id terkecil secara leksikografis.

import { AppError } from '../core/errors.js';
import { divRound, toBigIntMinor } from '../core/money.js';

/**
 * @param {string|bigint} totalMinor
 * @param {Array<{id: string, basis: string|bigint}>} lines
 * @returns {Array<{id: string, amountMinor: string}>}
 */
export function allocateRounded(totalMinor, lines) {
  const total = toBigIntMinor(totalMinor);
  if (!Array.isArray(lines) || lines.length === 0) {
    if (total === 0n) return [];
    throw new AppError('VALIDATION_ERR', 'Alokasi membutuhkan minimal satu baris.');
  }

  let totalBasis = 0n;
  const parsed = lines.map((line) => {
    const basis = toBigIntMinor(line.basis);
    if (basis < 0n) {
      throw new AppError('VALIDATION_ERR', `Basis alokasi tidak boleh negatif: ${line.id}`);
    }
    totalBasis += basis;
    return { id: String(line.id), basis };
  });

  if (totalBasis === 0n) {
    if (total === 0n) return parsed.map((p) => ({ id: p.id, amountMinor: '0' }));
    throw new AppError('VALIDATION_ERR', 'Total basis alokasi tidak boleh nol saat nominal non-nol.');
  }

  let sumAllocated = 0n;
  const result = parsed.map((p) => {
    const share = divRound(total * p.basis, totalBasis);
    sumAllocated += share;
    return { id: p.id, basis: p.basis, share };
  });

  const diff = total - sumAllocated;
  if (diff !== 0n) {
    let bestIdx = 0;
    for (let i = 1; i < result.length; i++) {
      const a = result[i];
      const b = result[bestIdx];
      if (a.basis > b.basis || (a.basis === b.basis && a.id < b.id)) {
        bestIdx = i;
      }
    }
    result[bestIdx].share += diff;
  }

  return result.map((r) => ({ id: r.id, amountMinor: r.share.toString() }));
}
