// src/assets/domain/periods.js
// Aturan validasi periode fiskal (open / soft_locked / closed, V07).

import { AppError } from '../core/errors.js';
import { toPeriodKey } from '../core/dates.js';

export function checkPeriodForPosting(fiscalPeriods, businessDate, { allowSoftLocked = false, reason = '' } = {}) {
  const periodKey = toPeriodKey(businessDate);
  const period = Array.isArray(fiscalPeriods)
    ? fiscalPeriods.find((p) => p.periodKey === periodKey)
    : null;

  if (!period) {
    // Jika belum ada record periode eksplisit untuk bulan ini, dianggap open
    return { allowed: true, periodKey, status: 'open' };
  }
  if (period.status === 'closed') {
    throw new AppError('PERIOD_CLOSED');
  }
  if (period.status === 'soft_locked') {
    if (!allowSoftLocked || !String(reason || '').trim()) {
      throw new AppError('PERIOD_CLOSED', 'Periode soft_locked memerlukan izin dan alasan eksplisit.');
    }
    return { allowed: true, periodKey, status: 'soft_locked', requiresAuditReason: true };
  }
  return { allowed: true, periodKey, status: 'open' };
}
