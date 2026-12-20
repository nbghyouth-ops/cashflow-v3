// src/assets/services/import-export.js
// Parser CSV RFC 4180 dan ekspor CSV dengan mitigasi CSV formula injection (PRD 15.4, 15.5, 14.2).

const SAFE_INT_RE = /^-?\d+$/;

export function sanitizeCsvCell(value, { isNumeric = false } = {}) {
  const s = value === null || value === undefined ? '' : String(value);
  if (isNumeric && SAFE_INT_RE.test(s)) {
    return s;
  }
  const escaped = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(escaped)) {
    return `"${escaped.replace(/"/g, '""')}"`;
  }
  return escaped;
}

export function exportToCsv(headers, rows, { numericColumns = [] } = {}) {
  const numSet = new Set(numericColumns);
  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(
      headers.map((h, idx) => sanitizeCsvCell(row[h] ?? row[idx] ?? '', { isNumeric: numSet.has(h) || numSet.has(idx) })).join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Parser CSV RFC 4180 murni (mendukung kutip escaped, newline dalam kutip, UTF-8 BOM, prototype-safe).
 */
export function parseCsvRfc4180(input, { delimiter = ',' } = {}) {
  const text = String(input || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return { headers: [], records: [] };

  const rawHeaders = rows[0].map((h, idx) => ({ name: h.trim(), idx }));
  const safeHeaders = rawHeaders.filter((h) => h.name && h.name !== '__proto__' && h.name !== 'constructor' && h.name !== 'prototype');
  const headers = safeHeaders.map((h) => h.name);
  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r];
    if (vals.length === 1 && vals[0] === '') continue;
    const obj = Object.create(null);
    for (const h of safeHeaders) {
      obj[h.name] = vals[h.idx] ?? '';
    }
    records.push(obj);
  }
  return { headers, records };
}
