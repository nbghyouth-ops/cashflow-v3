// src/assets/domain/hpp.js
// Perhitungan HPP Moving Average & FIFO, konsumsi lot, dan alokasi landed cost (PRD 12.5).

import { AppError } from '../core/errors.js';
import { divRound, mulQtyPrice, toBigIntMinor, QTY_FACTOR } from '../core/money.js';
import { toBigIntMilli } from '../core/quantity.js';
import { allocateRounded } from './allocation.js';

/**
 * Moving average pada penerimaan stok masuk.
 */
export function calcMovingAverageIn({ prevQtyMilli, prevValueMinor, inQtyMilli, inUnitCostMinor }) {
  const pq = toBigIntMilli(prevQtyMilli);
  const pv = toBigIntMinor(prevValueMinor);
  const iq = toBigIntMilli(inQtyMilli);
  if (iq <= 0n) throw new AppError('VALIDATION_ERR', 'Kuantitas masuk harus positif.');
  const inValue = toBigIntMinor(mulQtyPrice(iq, inUnitCostMinor));
  const newQty = pq + iq;
  const newValue = pv + inValue;
  const newAvgCost = newQty > 0n ? divRound(newValue * QTY_FACTOR, newQty) : 0n;
  return {
    inValueMinor: inValue.toString(),
    newQtyMilli: newQty.toString(),
    newValueMinor: newValue.toString(),
    newAvgCostMinor: newAvgCost.toString(),
  };
}

/**
 * Moving average pada pengeluaran stok (penjualan/pemakaian).
 */
export function calcMovingAverageOut({ prevQtyMilli, prevValueMinor, outQtyMilli, allowNegative = false }) {
  const pq = toBigIntMilli(prevQtyMilli);
  const pv = toBigIntMinor(prevValueMinor);
  const oq = toBigIntMilli(outQtyMilli);
  if (oq <= 0n) throw new AppError('VALIDATION_ERR', 'Kuantitas keluar harus positif.');
  if (oq > pq && !allowNegative) {
    throw new AppError('STOCK_NEGATIVE');
  }

  let outValue;
  if (oq === pq) {
    outValue = pv; // tutup tepat ke nol tanpa sisa pembulatan
  } else if (pq > 0n) {
    const avgCost = divRound(pv * QTY_FACTOR, pq);
    outValue = toBigIntMinor(mulQtyPrice(oq, avgCost));
  } else {
    outValue = 0n;
  }

  const newQty = pq - oq;
  const newValue = pv - outValue;
  const newAvgCost = newQty > 0n ? divRound(newValue * QTY_FACTOR, newQty) : 0n;
  return {
    outValueMinor: outValue.toString(),
    newQtyMilli: newQty.toString(),
    newValueMinor: newValue.toString(),
    newAvgCostMinor: newAvgCost.toString(),
  };
}

/**
 * Konsumsi lot FIFO (urut receivedAt ASC, lalu id ASC).
 * Mengembalikan lot yang diperbarui dan total biaya HPP.
 */
export function consumeFifoLots({ lots, outQtyMilli, businessDate = null, allowExpired = false, allowNegative = false }) {
  const neededInitial = toBigIntMilli(outQtyMilli);
  if (neededInitial <= 0n) throw new AppError('VALIDATION_ERR', 'Kuantitas FIFO keluar harus positif.');

  const sorted = [...lots]
    .filter((l) => toBigIntMilli(l.qtyRemainingMilli) > 0n)
    .filter((l) => allowExpired || !businessDate || !l.expiryDate || l.expiryDate >= businessDate)
    .sort((a, b) => {
      if (a.receivedAt < b.receivedAt) return -1;
      if (a.receivedAt > b.receivedAt) return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  let remaining = neededInitial;
  let totalCost = 0n;
  const consumptions = [];
  const updatedLots = [];

  for (const lot of sorted) {
    if (remaining === 0n) break;
    const avail = toBigIntMilli(lot.qtyRemainingMilli);
    const take = avail < remaining ? avail : remaining;
    const cost = toBigIntMinor(mulQtyPrice(take, lot.unitCostMinor));
    totalCost += cost;
    remaining -= take;
    consumptions.push({
      lotId: lot.id,
      qtyMilli: take.toString(),
      unitCostMinor: toBigIntMinor(lot.unitCostMinor).toString(),
      costMinor: cost.toString(),
    });
    updatedLots.push({
      ...lot,
      qtyRemainingMilli: (avail - take).toString(),
    });
  }

  if (remaining > 0n && !allowNegative) {
    throw new AppError('STOCK_NEGATIVE');
  }

  return {
    consumptions,
    updatedLots,
    totalCostMinor: totalCost.toString(),
    shortageMilli: remaining.toString(),
  };
}

/**
 * Alokasi landed cost ke baris penerimaan (PRD 12.5).
 * Porsi barang yang sudah terjual masuk HPP; sisanya menambah nilai persediaan.
 */
export function allocateLandedCost({ totalCostMinor, lines }) {
  const allocated = allocateRounded(
    totalCostMinor,
    lines.map((l) => ({ id: l.id, basis: l.basis }))
  );
  const byId = new Map(allocated.map((a) => [a.id, toBigIntMinor(a.amountMinor)]));
  return lines.map((l) => {
    const share = byId.get(String(l.id)) ?? 0n;
    const totalQty = toBigIntMilli(l.receivedQtyMilli);
    const remainingQty = toBigIntMilli(l.remainingQtyMilli);
    const invPart = totalQty > 0n ? divRound(share * remainingQty, totalQty) : 0n;
    const cogsPart = share - invPart;
    return {
      id: l.id,
      totalShareMinor: share.toString(),
      inventoryAddMinor: invPart.toString(),
      cogsAddMinor: cogsPart.toString(),
    };
  });
}
