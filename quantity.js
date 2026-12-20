// src/assets/core/quantity.js
// Aritmatika kuantitas eksak berbasis BigInt milli-unit (scale 3, string desimal).

import { AppError } from './errors.js';
import { divRound, QTY_FACTOR } from './money.js';

const INT_STR_RE = /^-?\d+$/;

export function toBigIntMilli(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && INT_STR_RE.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new AppError('QTY_PARSE_ERR', `Nilai milli-unit harus string integer desimal: ${String(value)}`);
}

export function parseQtyToMilli(input, { locale = 'id-ID', allowNegative = false } = {}) {
  if (typeof input === 'bigint') {
    if (!allowNegative && input < 0n) throw new AppError('QTY_PARSE_ERR', 'Kuantitas negatif hanya diizinkan pada reversal.');
    return input.toString();
  }
  if (typeof input !== 'string') throw new AppError('QTY_PARSE_ERR', 'Kuantitas harus berupa teks.');
  let s = input.trim();
  if (!s) throw new AppError('QTY_PARSE_ERR', 'Kuantitas tidak boleh kosong.');
  let neg = false;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  if (neg && !allowNegative) {
    throw new AppError('QTY_PARSE_ERR', 'Kuantitas negatif hanya diizinkan pada reversal.');
  }

  const decSep = locale === 'en-US' ? '.' : ',';
  const thouSep = locale === 'en-US' ? ',' : '.';
  const parts = s.split(decSep);
  if (parts.length > 2) throw new AppError('QTY_PARSE_ERR', `Terlalu banyak pemisah desimal: ${input}`);
  const intRaw = parts[0];
  const fracRaw = parts.length === 2 ? parts[1] : '';
  if (fracRaw.length > 3 || (fracRaw.length > 0 && !/^\d+$/.test(fracRaw))) {
    throw new AppError('QTY_PARSE_ERR', `Kuantitas maksimal 3 angka desimal: ${input}`);
  }
  let intDigits = intRaw;
  if (intRaw.includes(thouSep)) {
    const groups = intRaw.split(thouSep);
    if (!/^\d{1,3}$/.test(groups[0])) throw new AppError('QTY_PARSE_ERR', `Format ribuan salah: ${input}`);
    for (let i = 1; i < groups.length; i++) {
      if (!/^\d{3}$/.test(groups[i])) throw new AppError('QTY_PARSE_ERR', `Format ribuan salah: ${input}`);
    }
    intDigits = groups.join('');
  } else if (!/^\d+$/.test(intRaw)) {
    throw new AppError('QTY_PARSE_ERR', `Karakter tidak valid pada kuantitas: ${input}`);
  }
  const combined = BigInt(intDigits) * QTY_FACTOR + BigInt(fracRaw.padEnd(3, '0'));
  if (combined === 0n) return '0';
  return (neg ? -combined : combined).toString();
}

export function formatMilliQty(milli, { trimZeros = true } = {}) {
  const val = toBigIntMilli(milli);
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const intPart = (abs / QTY_FACTOR).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  let fracPart = (abs % QTY_FACTOR).toString().padStart(3, '0');
  if (trimZeros) fracPart = fracPart.replace(/0+$/, '');
  const sign = neg ? '-' : '';
  return fracPart ? `${sign}${intPart},${fracPart}` : `${sign}${intPart}`;
}

export function addQty(a, b) {
  return (toBigIntMilli(a) + toBigIntMilli(b)).toString();
}

export function subQty(a, b) {
  return (toBigIntMilli(a) - toBigIntMilli(b)).toString();
}

export function mulQty(qtyMilli, factorMilli) {
  return divRound(toBigIntMilli(qtyMilli) * toBigIntMilli(factorMilli), QTY_FACTOR).toString();
}

export function convertUnitQty(qtyMilli, num, den) {
  const n = toBigIntMilli(num);
  const d = toBigIntMilli(den);
  if (d <= 0n || n <= 0n) throw new AppError('VALIDATION_ERR', 'Rasio konversi satuan harus positif.');
  return divRound(toBigIntMilli(qtyMilli) * n, d).toString();
}
