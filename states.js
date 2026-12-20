// src/assets/domain/states.js
// State machine eksplisit untuk dokumen & periode fiskal (PRD 11.10 & 11.15).

import { AppError } from '../core/errors.js';

export const STATE_TRANSITIONS = Object.freeze({
  invoice: {
    draft: ['posted', 'cancelled'],
    posted: ['partial', 'paid', 'reversed', 'credited'],
    partial: ['paid', 'reversed', 'credited'],
    paid: ['reversed', 'credited'],
    reversed: [],
    credited: [],
    cancelled: [],
  },
  vendorBill: {
    draft: ['posted', 'cancelled'],
    posted: ['partial', 'paid', 'reversed', 'debited'],
    partial: ['paid', 'reversed', 'debited'],
    paid: ['reversed', 'debited'],
    reversed: [],
    debited: [],
    cancelled: [],
  },
  quotation: {
    draft: ['sent', 'cancelled'],
    sent: ['accepted', 'rejected', 'expired'],
    accepted: [],
    rejected: [],
    expired: [],
    cancelled: [],
  },
  po: {
    draft: ['approved', 'ordered', 'cancelled'],
    approved: ['ordered', 'cancelled'],
    ordered: ['partial_received', 'received', 'closed'],
    partial_received: ['received', 'closed'],
    received: ['closed'],
    closed: [],
    cancelled: [],
  },
  workOrder: {
    planned: ['in_progress', 'cancelled'],
    in_progress: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  },
  serviceTicket: {
    received: ['diagnosing', 'cancelled'],
    diagnosing: ['waiting_part', 'in_progress', 'cancelled'],
    waiting_part: ['in_progress', 'cancelled'],
    in_progress: ['ready', 'cancelled'],
    ready: ['picked_up'],
    picked_up: [],
    cancelled: [],
  },
  payroll: {
    draft: ['reviewed', 'cancelled'],
    reviewed: ['posted', 'draft'],
    posted: ['partially_paid', 'paid', 'reversed'],
    partially_paid: ['paid', 'reversed'],
    paid: ['reversed'],
    reversed: [],
    cancelled: [],
  },
  fiscalPeriod: {
    open: ['soft_locked', 'closed'],
    soft_locked: ['open', 'closed'],
    closed: ['open'], // hanya dengan alasan + audit (reopen)
  },
});

export function canTransition(entityType, fromState, toState) {
  const table = STATE_TRANSITIONS[entityType];
  if (!table) return false;
  const allowed = table[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

export function assertTransition(entityType, fromState, toState, reason = '') {
  if (!canTransition(entityType, fromState, toState)) {
    throw new AppError(
      'VALIDATION_ERR',
      `Transisi status tidak sah untuk ${entityType}: ${fromState} -> ${toState}.`
    );
  }
  if (entityType === 'fiscalPeriod' && fromState === 'closed' && toState === 'open' && !String(reason || '').trim()) {
    throw new AppError('VALIDATION_ERR', 'Reopen periode tertutup wajib menyertakan alasan.');
  }
  return true;
}

export function computePaymentStatus(grandTotalMinor, paidAmountMinor) {
  const total = BigInt(grandTotalMinor);
  const paid = BigInt(paidAmountMinor);
  if (paid <= 0n) return 'posted';
  if (paid >= total) return 'paid';
  return 'partial';
}
