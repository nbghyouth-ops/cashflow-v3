// src/app-config.js
// Konstanta non-rahasia Cash Flow Monitor (PRD N-01, N-02, 4.1).
// Tidak boleh memuat API key, secret, credential, atau env variable.

export const APP_CONFIG = Object.freeze({
  appName: 'Cash Flow Monitor',
  shortName: 'CashFlow',
  appVersion: '6.0.0',
  buildHash: 'cfm-v6-0001',
  dbName: 'cfm_business_db',
  schemaVersion: 6,
  defaultTimezone: 'Asia/Jakarta',
  defaultCurrency: 'IDR',
  defaultLocale: 'id-ID',
  moneyScale: 2,
  qtyScale: 3,
  fxScale: 8,
  pageSize: 50,
  probePath: '/health.txt',
  probeIntervalMs: 30000,
  probeTimeoutMs: 5000,
  probeFreshnessMs: 5000,
  backupFormatVersion: 3,
  backupChunkTargetBytes: 524288, // 512 KiB
  pbkdf2Iterations: 600000,
  retentionDays: 7,
  storageWarningRatio: 0.70,
  storageCriticalRatio: 0.85,
  tourVersion: 1,
});
