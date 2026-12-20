// src/assets/core/dates.js
// Tanggal bisnis YYYY-MM-DD (Asia/Jakarta) dan aritmatika kalender integer murni.
// Tidak pernah mengonversi tanggal bisnis lewat UTC untuk logika hari.

import { AppError } from './errors.js';

export const DEFAULT_TZ = 'Asia/Jakarta';
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

export function parseIsoDate(dateStr) {
  if (typeof dateStr !== 'string') throw new AppError('VALIDATION_ERR', 'Tanggal harus string YYYY-MM-DD.');
  const m = DATE_RE.exec(dateStr.trim());
  if (!m) throw new AppError('VALIDATION_ERR', `Format tanggal tidak valid: ${dateStr}`);
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12) throw new AppError('VALIDATION_ERR', `Bulan tidak valid: ${dateStr}`);
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) throw new AppError('VALIDATION_ERR', `Hari tidak valid untuk bulan tersebut: ${dateStr}`);
  return { year, month, day };
}

export function formatIsoDate({ year, month, day }) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Mengonversi tanggal UTC ms ke YYYY-MM-DD di zona waktu bisnis menggunakan Intl.DateTimeFormat.
 */
export function todayInTimezone(tz = DEFAULT_TZ, clockMs = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(new Date(clockMs));
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

export function todayJakarta(clockMs = Date.now()) {
  return todayInTimezone(DEFAULT_TZ, clockMs);
}

export function nowUtcIso(clockMs = Date.now()) {
  return new Date(clockMs).toISOString();
}

export function toPeriodKey(dateStr) {
  const { year, month } = parseIsoDate(dateStr);
  return `${String(year).padStart(4, '0')}${String(month).padStart(2, '0')}`;
}

export function toFiscalYear(dateStr, fiscalStartMonth = 1) {
  const { year, month } = parseIsoDate(dateStr);
  return month >= fiscalStartMonth ? year : year - 1;
}

export function toMonthKey(dateStr) {
  const { year, month } = parseIsoDate(dateStr);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function addDays(dateStr, deltaDays) {
  const { year, month, day } = parseIsoDate(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatIsoDate({
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  });
}

export function addMonthsSafe(dateStr, deltaMonths) {
  const { year, month, day } = parseIsoDate(dateStr);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(day, maxDay);
  return formatIsoDate({ year: targetYear, month: targetMonth, day: targetDay });
}

export function monthEndSafe(dateStr) {
  const { year, month } = parseIsoDate(dateStr);
  return formatIsoDate({ year, month, day: daysInMonth(year, month) });
}

export function diffBusinessDays(startDateStr, endDateStr) {
  const s = parseIsoDate(startDateStr);
  const e = parseIsoDate(endDateStr);
  const msStart = Date.UTC(s.year, s.month - 1, s.day);
  const msEnd = Date.UTC(e.year, e.month - 1, e.day);
  return Math.round((msEnd - msStart) / 86400000);
}

export function isClockRollback(currentUtcIso, lastKnownMaxUtcIso) {
  if (!lastKnownMaxUtcIso) return false;
  return Date.parse(currentUtcIso) < Date.parse(lastKnownMaxUtcIso);
}

export function formatDisplayDateId(dateStr) {
  const { year, month, day } = parseIsoDate(dateStr);
  const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${day} ${bulan[month - 1]} ${year}`;
}
