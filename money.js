// src/assets/core/money.js
// Aritmatika uang eksak berbasis BigInt minor-unit (scale 2, string desimal).
// Pembulatan kanonis: half away from zero (simetris untuk positif/negatif, E-09).

import { AppError } from './errors.js';

export const MONEY_SCALE = 2;
export const MONEY_FACTOR = 100n;
export const BP_FACTOR = 10000n;
export const QTY_FACTOR = 1000n;

const INT_STR_RE = /^-?\d+$/;

export function toBigIntMinor(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && INT_STR_RE.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new AppError('MONEY_PARSE_ERR', `Nilai minor-unit harus string integer desimal: ${String(value)}`);
}

export function toMinorString(value) {
  return toBigIntMinor(value).toString();
}

/**
 * Pembagian bulat dengan pembulatan half away from zero (simetris).
 * n, d adalah BigInt; d !== 0n.
 */
export function divRound(n, d) {
  const num = BigInt(n);
  const den = BigInt(d);
  if (den === 0n) {
    throw new AppError('VALIDATION_ERR', 'Pembagian dengan nol tidak diizinkan.');
  }
  const sign = (num < 0n) !== (den < 0n) ? -1n : 1n;
  const absN = num < 0n ? -num : num;
  const absD = den < 0n ? -den : den;
  const q = absN / absD;
  const r = absN % absD;
  const rounded = r * 2n >= absD ? q + 1n : q;
  return sign * rounded;
}

export function roundHalfAwayFromZero(numerator, denominator = 1n) {
  return divRound(numerator, denominator);
}

/**
 * Parse string uang locale id-ID secara ketat ke string integer minor unit (scale 2).
 * Aturan id-ID: '.' pemisah ribuan (harus tepat per 3 digit jika dipakai), ',' pemisah desimal (maks 2 digit).
 * Menolak lebih dari 2 desimal, karakter asing, atau posisi ribuan salah.
 */
export function parseMoney(input, { locale = 'id-ID' } = {}) {
  if (typeof input === 'bigint') return input.toString();
  if (typeof input !== 'string') {
    throw new AppError('MONEY_PARSE_ERR', 'Nominal uang harus berupa teks.');
  }
  let s = input.trim();
  if (!s) throw new AppError('MONEY_PARSE_ERR', 'Nominal uang tidak boleh kosong.');

  // Hapus simbol mata uang "Rp" dan spasi setelahnya bila ada
  s = s.replace(/^([+-]?)\s*(?:Rp\.?\s*)?([+-]?)/i, (_, s1, s2) => {
    if (s1 && s2) return '__INVALID__';
    return s1 || s2 || '';
  }).trim();
  if (s.includes('__INVALID__') || !s) {
    throw new AppError('MONEY_PARSE_ERR', `Nominal tidak valid: ${input}`);
  }

  let neg = false;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  if (!s) throw new AppError('MONEY_PARSE_ERR', `Nominal tidak valid: ${input}`);

  const decSep = locale === 'en-US' ? '.' : ',';
  const thouSep = locale === 'en-US' ? ',' : '.';

  const parts = s.split(decSep);
  if (parts.length > 2) {
    throw new AppError('MONEY_PARSE_ERR', `Terlalu banyak pemisah desimal: ${input}`);
  }

  const intPartRaw = parts[0];
  const fracPartRaw = parts.length === 2 ? parts[1] : '';

  if (fracPartRaw.length > 2 || (fracPartRaw.length > 0 && !/^\d+$/.test(fracPartRaw))) {
    throw new AppError('MONEY_PARSE_ERR', `Desimal maksimal 2 digit: ${input}`);
  }

  let intDigits = intPartRaw;
  if (intPartRaw.includes(thouSep)) {
    const groups = intPartRaw.split(thouSep);
    if (!/^\d{1,3}$/.test(groups[0])) {
      throw new AppError('MONEY_PARSE_ERR', `Posisi pemisah ribuan salah: ${input}`);
    }
    for (let i = 1; i < groups.length; i++) {
      if (!/^\d{3}$/.test(groups[i])) {
        throw new AppError('MONEY_PARSE_ERR', `Posisi pemisah ribuan salah: ${input}`);
      }
    }
    intDigits = groups.join('');
  } else if (!/^\d+$/.test(intPartRaw)) {
    throw new AppError('MONEY_PARSE_ERR', `Karakter tidak valid dalam nominal: ${input}`);
  }

  const fracDigits = fracPartRaw.padEnd(2, '0');
  const combined = BigInt(intDigits) * MONEY_FACTOR + BigInt(fracDigits);
  if (combined === 0n) return '0';
  return (neg ? -combined : combined).toString();
}

export function formatMoney(minor, { symbol = true, showPlus = false } = {}) {
  const val = toBigIntMinor(minor);
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const intPart = (abs / MONEY_FACTOR).toString();
  const fracPart = (abs % MONEY_FACTOR).toString().padStart(2, '0');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = neg ? '-' : (showPlus && val > 0n ? '+' : '');
  const prefix = symbol ? 'Rp ' : '';
  return `${sign}${prefix}${grouped},${fracPart}`;
}

export function addMoney(a, b) {
  return (toBigIntMinor(a) + toBigIntMinor(b)).toString();
}

export function subMoney(a, b) {
  return (toBigIntMinor(a) - toBigIntMinor(b)).toString();
}

export function negMoney(a) {
  const v = toBigIntMinor(a);
  return v === 0n ? '0' : (-v).toString();
}

export function absMoney(a) {
  const v = toBigIntMinor(a);
  return (v < 0n ? -v : v).toString();
}

export function cmpMoney(a, b) {
  const va = toBigIntMinor(a);
  const vb = toBigIntMinor(b);
  return va < vb ? -1 : va > vb ? 1 : 0;
}

export function sumMoney(list) {
  let total = 0n;
  for (const x of list) total += toBigIntMinor(x);
  return total.toString();
}

export function mulQtyPrice(qtyMilli, unitMinor) {
  const q = toBigIntMinor(qtyMilli);
  const p = toBigIntMinor(unitMinor);
  return divRound(q * p, QTY_FACTOR).toString();
}

export function mulBp(amountMinor, bp) {
  const amt = toBigIntMinor(amountMinor);
  const rate = toBigIntMinor(bp);
  return divRound(amt * rate, BP_FACTOR).toString();
}

export function convertFx(foreignMinor, rateScaled, fxScale = 8) {
  const amt = toBigIntMinor(foreignMinor);
  const rate = toBigIntMinor(rateScaled);
  const scaleFactor = 10n ** BigInt(fxScale);
  return divRound(amt * rate, scaleFactor).toString();
}

export function isZeroMoney(a) {
  return toBigIntMinor(a) === 0n;
}
