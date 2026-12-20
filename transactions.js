// src/assets/services/transactions.js
// Use-case transaksi utama: kontak, produk, gudang, pembelian (GRN/GRNI 2105/bill/bayar),
// penjualan (invoice/payment/retur/HPP MA & FIFO).

import { buildBalancedJournal } from '../domain/accounting.js';
import { checkPeriodForPosting } from '../domain/periods.js';
import { calcMovingAverageIn, calcMovingAverageOut, consumeFifoLots } from '../domain/hpp.js';
import { computeDocumentTax } from '../domain/tax.js';
import { computePaymentStatus } from '../domain/states.js';
import { addMoney, subMoney, mulQtyPrice, sumMoney, toBigIntMinor } from '../core/money.js';
import { addQty, subQty, toBigIntMilli } from '../core/quantity.js';
import { nowUtcIso } from '../core/dates.js';
import { uuidV7 } from '../core/ids.js';
import { AppError, fail } from '../core/errors.js';
import { executeWriteCommand } from '../storage/commit.js';
import { getAllForBusiness } from '../storage/idb.js';
import { nextSequencePlan, buildAggDeltas } from './ledger.js';

export async function createContact({
  db, businessId, generationId, name, type = 'customer', phone = '', email = '', address = '',
  actorProfileId = 'owner', onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return fail('VALIDATION_ERR', 'Nama kontak wajib diisi.');
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId,
    action: 'CONTACT_CREATE', entityType: 'contact', storeNames: ['contacts'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const id = idFactory();
      const record = {
        id, businessId, generationId, name: cleanName, type,
        phone: String(phone || ''), email: String(email || ''), address: String(address || ''),
        isActive: true, createdAtUtc: nowUtc, updatedAtUtc: nowUtc,
        createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };
      return {
        entityId: id,
        operations: [{ store: 'contacts', type: 'put', record }],
        auditPayload: { name: cleanName, type },
        resultRef: { contactId: id },
        value: record,
      };
    },
  });
}

export async function createProduct({
  db, businessId, generationId, sku, name, baseUnit = 'pcs', costMethod = 'moving_average',
  sellPriceMinor = '0', categoryId = null, isService = false, reorderPointMilli = '0',
  actorProfileId = 'owner', onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  const cleanSku = String(sku || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanSku || !cleanName) return fail('VALIDATION_ERR', 'SKU dan nama produk wajib diisi.');
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId,
    action: 'PRODUCT_CREATE', entityType: 'product', storeNames: ['products'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const existing = await getAllForBusiness(db, 'products', businessId, generationId);
      if (existing.some((p) => p.sku === cleanSku)) {
        throw new AppError('VALIDATION_ERR', `SKU sudah digunakan: ${cleanSku}`);
      }
      const id = idFactory();
      const record = {
        id, businessId, generationId, sku: cleanSku, name: cleanName,
        categoryId, baseUnit, costMethod: costMethod === 'fifo' ? 'fifo' : 'moving_average',
        avgCostMinor: '0', sellPriceMinor: toBigIntMinor(sellPriceMinor).toString(),
        onHandMilli: '0', reorderPointMilli: toBigIntMilli(reorderPointMilli).toString(),
        isService: Boolean(isService), isActive: true,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc,
        createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };
      return {
        entityId: id,
        operations: [{ store: 'products', type: 'put', record }],
        auditPayload: { sku: cleanSku, name: cleanName, costMethod: record.costMethod },
        resultRef: { productId: id },
        value: record,
      };
    },
  });
}

export async function createWarehouse({
  db, businessId, generationId, code, name, branchId = null,
  actorProfileId = 'owner', onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  const cleanCode = String(code || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanCode || !cleanName) return fail('VALIDATION_ERR', 'Kode dan nama gudang wajib diisi.');
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId,
    action: 'WAREHOUSE_CREATE', entityType: 'warehouse', storeNames: ['warehouses'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const id = idFactory();
      const record = {
        id, businessId, generationId, branchId, code: cleanCode, name: cleanName,
        isActive: true, createdAtUtc: nowUtc, updatedAtUtc: nowUtc,
        createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };
      return {
        entityId: id,
        operations: [{ store: 'warehouses', type: 'put', record }],
        auditPayload: { code: cleanCode, name: cleanName },
        resultRef: { warehouseId: id },
        value: record,
      };
    },
  });
}

/**
 * Penerimaan barang (GRN) dengan kebijakan on_grn: Dr Persediaan (1301) / Cr GRNI (2105).
 */
export async function receiveGoods({
  db, businessId, generationId, branchId = null, warehouseId, businessDate, contactId = null,
  lines, memo = 'Penerimaan barang', actorProfileId = 'owner', idempotencyKey = null,
  onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId, idempotencyKey,
    action: 'GRN_POST', entityType: 'goodsReceipt',
    storeNames: [
      'accounts', 'fiscalPeriods', 'sequences', 'products', 'stockLevels', 'stockMovements',
      'stockLots', 'goodsReceipts', 'journals', 'journalLines', 'aggDaily', 'aggMonthly',
    ],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, products, levels, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'products', businessId, generationId),
        getAllForBusiness(db, 'stockLevels', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);

      checkPeriodForPosting(periods, businessDate);
      const invAcc = accounts.find((a) => a.code === '1301');
      const grniAcc = accounts.find((a) => a.code === '2105');
      if (!invAcc || !grniAcc) throw new AppError('VALIDATION_ERR', 'Akun 1301/2105 belum tersedia.');

      const { seqRecord: grnSeq, docNo: grnNo } = nextSequencePlan({
        existingSequences: seqs, businessId, generationId, branchId,
        docType: 'GRN', dateStr: businessDate, nowUtc, actorProfileId, idFactory,
      });
      const { seqRecord: juSeq, docNo: juNo } = nextSequencePlan({
        existingSequences: [...seqs, grnSeq], businessId, generationId, branchId,
        docType: 'JU', dateStr: businessDate, nowUtc, actorProfileId, idFactory,
      });

      const grnId = idFactory();
      let totalValueMinor = '0';
      const ops = [];
      const prodMap = new Map(products.map((p) => [p.id, { ...p }]));
      const levelMap = new Map(levels.filter((l) => l.warehouseId === warehouseId).map((l) => [l.productId, { ...l }]));

      for (const ln of lines) {
        const prod = prodMap.get(ln.productId);
        if (!prod) throw new AppError('NOT_FOUND', `Produk tidak ditemukan: ${ln.productId}`);
        const qtyMilli = toBigIntMilli(ln.qtyMilli).toString();
        const unitCostMinor = toBigIntMinor(ln.unitCostMinor).toString();

        const lvl = levelMap.get(prod.id) || {
          id: idFactory(), businessId, generationId, warehouseId, productId: prod.id,
          qtyMilli: '0', reservedMilli: '0', valuationMinor: '0',
          createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
        };

        const ma = calcMovingAverageIn({
          prevQtyMilli: lvl.qtyMilli,
          prevValueMinor: lvl.valuationMinor,
          inQtyMilli: qtyMilli,
          inUnitCostMinor: unitCostMinor,
        });

        lvl.qtyMilli = ma.newQtyMilli;
        lvl.valuationMinor = ma.newValueMinor;
        lvl.updatedAtUtc = nowUtc;
        levelMap.set(prod.id, lvl);

        prod.onHandMilli = addQty(prod.onHandMilli, qtyMilli);
        prod.avgCostMinor = ma.newAvgCostMinor;
        prod.updatedAtUtc = nowUtc;
        prodMap.set(prod.id, prod);

        totalValueMinor = addMoney(totalValueMinor, ma.inValueMinor);

        const move = {
          id: idFactory(), businessId, generationId, businessDate, warehouseId,
          productId: prod.id, lotId: null, direction: 'in', qtyMilli,
          unitCostMinor, totalCostMinor: ma.inValueMinor,
          sourceType: 'GRN', sourceId: grnId, reversalOfId: null,
          createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
        };

        if (prod.costMethod === 'fifo') {
          const lotId = idFactory();
          move.lotId = lotId;
          ops.push({
            store: 'stockLots', type: 'put',
            record: {
              id: lotId, businessId, generationId, warehouseId, productId: prod.id,
              receivedAt: `${businessDate}T${nowUtc.slice(11)}`,
              expiryDate: ln.expiryDate || null,
              qtyInitialMilli: qtyMilli, qtyRemainingMilli: qtyMilli,
              unitCostMinor, sourceReceiptId: grnId,
              createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
            },
          });
        }

        ops.push({ store: 'stockMovements', type: 'put', record: move });
        ops.push({ store: 'stockLevels', type: 'put', record: lvl });
        ops.push({ store: 'products', type: 'put', record: prod });
      }

      const journalId = idFactory();
      const { journal, journalLines } = buildBalancedJournal({
        id: journalId, businessId, generationId, branchId, journalNo: juNo,
        businessDate, sourceType: 'GRN', sourceId: grnId, memo: `${memo} (${grnNo})`,
        idempotencyKey: idempotencyKey || grnId, actorProfileId, nowUtc,
        lines: [
          { accountId: invAcc.id, debitMinor: totalValueMinor, creditMinor: '0', contactId },
          { accountId: grniAcc.id, debitMinor: '0', creditMinor: totalValueMinor, contactId },
        ],
        lineIdFactory: () => idFactory(),
      });

      const grnRecord = {
        id: grnId, businessId, generationId, branchId, warehouseId, grnNo,
        contactId, businessDate, status: 'received', lines,
        totalValueMinor, journalId, memo,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };

      const aggOps = buildAggDeltas({
        existingDaily, existingMonthly, businessId, generationId, branchId, businessDate,
        journalLines, nowUtc, idFactory,
      });

      return {
        entityId: grnId,
        operations: [
          { store: 'sequences', type: 'put', record: grnSeq },
          { store: 'sequences', type: 'put', record: juSeq },
          { store: 'goodsReceipts', type: 'put', record: grnRecord },
          { store: 'journals', type: 'put', record: journal },
          ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
          ...ops,
          ...aggOps,
        ],
        auditPayload: { grnNo, totalValueMinor },
        resultRef: { grnId, grnNo, journalId },
        value: { grn: grnRecord, journal },
      };
    },
  });
}

/**
 * Posting faktur penjualan + HPP (MA/FIFO) + pengurangan stok + jurnal otomatis (PRD 12.4).
 */
export async function postSalesInvoice({
  db, businessId, generationId, branchId = null, warehouseId, contactId, issueDate, dueDate,
  lines, memo = 'Faktur penjualan', paidNowMinor = '0', cashAccountGlId = null,
  allowNegativeStock = false, actorProfileId = 'owner', idempotencyKey = null,
  onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId, idempotencyKey,
    action: 'INVOICE_POST', entityType: 'invoice',
    storeNames: [
      'accounts', 'fiscalPeriods', 'sequences', 'products', 'stockLevels', 'stockMovements',
      'stockLots', 'invoices', 'invoiceLines', 'invoicePayments', 'journals', 'journalLines',
      'aggDaily', 'aggMonthly',
    ],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, products, levels, lots, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'products', businessId, generationId),
        getAllForBusiness(db, 'stockLevels', businessId, generationId),
        getAllForBusiness(db, 'stockLots', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);

      checkPeriodForPosting(periods, issueDate);
      const arAcc = accounts.find((a) => a.code === '1201');
      const revAcc = accounts.find((a) => a.code === '4101');
      const cogsAcc = accounts.find((a) => a.code === '5101');
      const invAcc = accounts.find((a) => a.code === '1301');
      const taxOutAcc = accounts.find((a) => a.code === '2201');
      if (!arAcc || !revAcc || !cogsAcc || !invAcc) {
        throw new AppError('VALIDATION_ERR', 'Akun sistem penjualan belum lengkap.');
      }

      const { seqRecord: invSeq, docNo: invoiceNo } = nextSequencePlan({
        existingSequences: seqs, businessId, generationId, branchId,
        docType: 'INV', dateStr: issueDate, nowUtc, actorProfileId, idFactory,
      });
      const { seqRecord: juSeq, docNo: juNo } = nextSequencePlan({
        existingSequences: [...seqs, invSeq], businessId, generationId, branchId,
        docType: 'JU', dateStr: issueDate, nowUtc, actorProfileId, idFactory,
      });

      const invoiceId = idFactory();
      const prodMap = new Map(products.map((p) => [p.id, { ...p }]));
      const levelMap = new Map(levels.filter((l) => l.warehouseId === warehouseId).map((l) => [l.productId, { ...l }]));

      const computedLines = [];
      let subtotalMinor = '0';
      let totalDiscountMinor = '0';
      let totalCogsMinor = '0';
      const stockOps = [];

      for (const ln of lines) {
        const prod = prodMap.get(ln.productId);
        if (!prod) throw new AppError('NOT_FOUND', `Produk tidak ditemukan: ${ln.productId}`);
        const qtyMilli = toBigIntMilli(ln.qtyMilli).toString();
        const unitPriceMinor = toBigIntMinor(ln.unitPriceMinor ?? prod.sellPriceMinor).toString();
        const discountMinor = toBigIntMinor(ln.discountMinor ?? '0').toString();
        const grossMinor = mulQtyPrice(qtyMilli, unitPriceMinor);
        const netBaseMinor = subMoney(grossMinor, discountMinor);

        subtotalMinor = addMoney(subtotalMinor, grossMinor);
        totalDiscountMinor = addMoney(totalDiscountMinor, discountMinor);

        let lineCogsMinor = '0';
        if (!prod.isService) {
          const lvl = levelMap.get(prod.id) || {
            id: idFactory(), businessId, generationId, warehouseId, productId: prod.id,
            qtyMilli: '0', reservedMilli: '0', valuationMinor: '0',
            createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
          };

          if (prod.costMethod === 'fifo') {
            const prodLots = lots.filter((l) => l.warehouseId === warehouseId && l.productId === prod.id);
            const resFifo = consumeFifoLots({
              lots: prodLots, outQtyMilli: qtyMilli, businessDate: issueDate, allowNegative: allowNegativeStock,
            });
            lineCogsMinor = resFifo.totalCostMinor;
            for (const uLot of resFifo.updatedLots) {
              stockOps.push({ store: 'stockLots', type: 'put', record: uLot });
            }
            lvl.qtyMilli = subQty(lvl.qtyMilli, qtyMilli);
            lvl.valuationMinor = subMoney(lvl.valuationMinor, lineCogsMinor);
            lvl.updatedAtUtc = nowUtc;
            for (const c of resFifo.consumptions) {
              stockOps.push({
                store: 'stockMovements', type: 'put',
                record: {
                  id: idFactory(), businessId, generationId, businessDate: issueDate,
                  warehouseId, productId: prod.id, lotId: c.lotId, direction: 'out',
                  qtyMilli: c.qtyMilli, unitCostMinor: c.unitCostMinor, totalCostMinor: c.costMinor,
                  sourceType: 'INVOICE', sourceId: invoiceId, reversalOfId: null,
                  createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
                },
              });
            }
          } else {
            const ma = calcMovingAverageOut({
              prevQtyMilli: lvl.qtyMilli, prevValueMinor: lvl.valuationMinor,
              outQtyMilli: qtyMilli, allowNegative: allowNegativeStock,
            });
            lineCogsMinor = ma.outValueMinor;
            lvl.qtyMilli = ma.newQtyMilli;
            lvl.valuationMinor = ma.newValueMinor;
            lvl.updatedAtUtc = nowUtc;
            prod.avgCostMinor = ma.newAvgCostMinor;
            stockOps.push({
              store: 'stockMovements', type: 'put',
              record: {
                id: idFactory(), businessId, generationId, businessDate: issueDate,
                warehouseId, productId: prod.id, lotId: null, direction: 'out',
                qtyMilli, unitCostMinor: prod.avgCostMinor, totalCostMinor: lineCogsMinor,
                sourceType: 'INVOICE', sourceId: invoiceId, reversalOfId: null,
                createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
              },
            });
          }

          prod.onHandMilli = subQty(prod.onHandMilli, qtyMilli);
          prod.updatedAtUtc = nowUtc;
          levelMap.set(prod.id, lvl);
          prodMap.set(prod.id, prod);
          stockOps.push({ store: 'stockLevels', type: 'put', record: lvl });
          stockOps.push({ store: 'products', type: 'put', record: prod });
          totalCogsMinor = addMoney(totalCogsMinor, lineCogsMinor);
        }

        computedLines.push({
          id: idFactory(), businessId, generationId, invoiceId, businessDate: issueDate,
          productId: prod.id, qtyMilli, unitPriceMinor, discountMinor,
          taxableBaseMinor: netBaseMinor, taxRateBp: ln.taxRateBp || '0',
          cogsMinor: lineCogsMinor,
          createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
        });
      }

      const taxCalc = computeDocumentTax(computedLines);
      const taxMap = new Map(taxCalc.lineTaxes.map((t) => [t.id, t.taxMinor]));
      for (const cl of computedLines) {
        cl.taxMinor = taxMap.get(cl.id) || '0';
        cl.lineTotalMinor = addMoney(cl.taxableBaseMinor, cl.taxMinor);
      }

      const netRevenueMinor = subMoney(subtotalMinor, totalDiscountMinor);
      const grandTotalMinor = addMoney(netRevenueMinor, taxCalc.totalTaxMinor);
      const paidMinor = toBigIntMinor(paidNowMinor);
      const status = computePaymentStatus(grandTotalMinor, paidMinor.toString());
      const remainingMinor = subMoney(grandTotalMinor, paidMinor.toString());

      const jLines = [];
      if (paidMinor > 0n && cashAccountGlId) {
        jLines.push({ accountId: cashAccountGlId, debitMinor: paidMinor.toString(), creditMinor: '0', contactId });
        if (toBigIntMinor(remainingMinor) > 0n) {
          jLines.push({ accountId: arAcc.id, debitMinor: remainingMinor, creditMinor: '0', contactId });
        }
      } else {
        jLines.push({ accountId: arAcc.id, debitMinor: grandTotalMinor, creditMinor: '0', contactId });
      }
      jLines.push({ accountId: revAcc.id, debitMinor: '0', creditMinor: netRevenueMinor, contactId });
      if (toBigIntMinor(taxCalc.totalTaxMinor) > 0n && taxOutAcc) {
        jLines.push({ accountId: taxOutAcc.id, debitMinor: '0', creditMinor: taxCalc.totalTaxMinor, contactId });
      }
      if (toBigIntMinor(totalCogsMinor) > 0n) {
        jLines.push({ accountId: cogsAcc.id, debitMinor: totalCogsMinor, creditMinor: '0', contactId });
        jLines.push({ accountId: invAcc.id, debitMinor: '0', creditMinor: totalCogsMinor, contactId });
      }

      const journalId = idFactory();
      const { journal, journalLines } = buildBalancedJournal({
        id: journalId, businessId, generationId, branchId, journalNo: juNo,
        businessDate: issueDate, sourceType: 'INVOICE', sourceId: invoiceId,
        memo: `${memo} (${invoiceNo})`, idempotencyKey: idempotencyKey || invoiceId,
        actorProfileId, nowUtc, lines: jLines, lineIdFactory: () => idFactory(),
      });

      const invoice = {
        id: invoiceId, businessId, generationId, branchId, warehouseId, invoiceNo,
        contactId, issueDate, dueDate: dueDate || issueDate, status,
        subtotalMinor, discountMinor: totalDiscountMinor, taxMinor: taxCalc.totalTaxMinor,
        grandTotalMinor, paidMinor: paidMinor.toString(), remainingMinor, cogsMinor: totalCogsMinor,
        journalId, memo,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };

      const ops = [
        { store: 'sequences', type: 'put', record: invSeq },
        { store: 'sequences', type: 'put', record: juSeq },
        { store: 'invoices', type: 'put', record: invoice },
        ...computedLines.map((cl) => ({ store: 'invoiceLines', type: 'put', record: cl })),
        { store: 'journals', type: 'put', record: journal },
        ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
        ...stockOps,
      ];

      if (paidMinor > 0n && cashAccountGlId) {
        ops.push({
          store: 'invoicePayments', type: 'put',
          record: {
            id: idFactory(), businessId, generationId, invoiceId,
            paymentDate: issueDate, cashAccountId: cashAccountGlId,
            amountMinor: paidMinor.toString(), methodLabel: 'Tunai/Transfer',
            reference: invoiceNo, journalId, idempotencyKey: `pay_${idempotencyKey || invoiceId}`,
            createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
          },
        });
      }

      const aggOps = buildAggDeltas({
        existingDaily, existingMonthly, businessId, generationId, branchId, businessDate: issueDate,
        journalLines, nowUtc, idFactory,
      });

      return {
        entityId: invoiceId,
        operations: [...ops, ...aggOps],
        auditPayload: { invoiceNo, grandTotalMinor, cogsMinor: totalCogsMinor },
        resultRef: { invoiceId, invoiceNo, journalId },
        value: { invoice, lines: computedLines, journal },
      };
    },
  });
}

/**
 * Posting tagihan pemasok (Vendor Bill) yang menutup GRNI (2105) -> Hutang Usaha (2101).
 */
export async function postVendorBill({
  db, businessId, generationId, branchId = null, contactId, issueDate, dueDate,
  amountMinor, taxMinor = '0', grnId = null, memo = 'Tagihan pemasok',
  actorProfileId = 'owner', idempotencyKey = null, onlineGateCheck = null,
  clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId, idempotencyKey,
    action: 'VENDOR_BILL_POST', entityType: 'vendorBill',
    storeNames: ['accounts', 'fiscalPeriods', 'sequences', 'vendorBills', 'journals', 'journalLines', 'aggDaily', 'aggMonthly'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);
      checkPeriodForPosting(periods, issueDate);
      const grniAcc = accounts.find((a) => a.code === '2105');
      const apAcc = accounts.find((a) => a.code === '2101');
      const taxInAcc = accounts.find((a) => a.code === '1401');
      if (!grniAcc || !apAcc) throw new AppError('VALIDATION_ERR', 'Akun 2105/2101 belum tersedia.');

      const { seqRecord: billSeq, docNo: billNo } = nextSequencePlan({
        existingSequences: seqs, businessId, generationId, branchId,
        docType: 'BILL', dateStr: issueDate, nowUtc, actorProfileId, idFactory,
      });
      const { seqRecord: juSeq, docNo: juNo } = nextSequencePlan({
        existingSequences: [...seqs, billSeq], businessId, generationId, branchId,
        docType: 'JU', dateStr: issueDate, nowUtc, actorProfileId, idFactory,
      });

      const amt = toBigIntMinor(amountMinor).toString();
      const txm = toBigIntMinor(taxMinor).toString();
      const grandTotal = addMoney(amt, txm);
      const billId = idFactory();
      const journalId = idFactory();

      const jLines = [{ accountId: grniAcc.id, debitMinor: amt, creditMinor: '0', contactId }];
      if (toBigIntMinor(txm) > 0n && taxInAcc) {
        jLines.push({ accountId: taxInAcc.id, debitMinor: txm, creditMinor: '0', contactId });
      }
      jLines.push({ accountId: apAcc.id, debitMinor: '0', creditMinor: grandTotal, contactId });

      const { journal, journalLines } = buildBalancedJournal({
        id: journalId, businessId, generationId, branchId, journalNo: juNo,
        businessDate: issueDate, sourceType: 'VENDOR_BILL', sourceId: billId,
        memo: `${memo} (${billNo})`, idempotencyKey: idempotencyKey || billId,
        actorProfileId, nowUtc, lines: jLines, lineIdFactory: () => idFactory(),
      });

      const bill = {
        id: billId, businessId, generationId, branchId, billNo, contactId,
        grnId, issueDate, dueDate: dueDate || issueDate, status: 'posted',
        subtotalMinor: amt, taxMinor: txm, grandTotalMinor: grandTotal,
        paidMinor: '0', remainingMinor: grandTotal, journalId, memo,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };

      const aggOps = buildAggDeltas({
        existingDaily, existingMonthly, businessId, generationId, branchId, businessDate: issueDate,
        journalLines, nowUtc, idFactory,
      });

      return {
        entityId: billId,
        operations: [
          { store: 'sequences', type: 'put', record: billSeq },
          { store: 'sequences', type: 'put', record: juSeq },
          { store: 'vendorBills', type: 'put', record: bill },
          { store: 'journals', type: 'put', record: journal },
          ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
          ...aggOps,
        ],
        auditPayload: { billNo, grandTotalMinor: grandTotal },
        resultRef: { billId, billNo, journalId },
        value: { bill, journal },
      };
    },
  });
}

export async function recordInvoicePayment({
  db, businessId, generationId, invoiceId, cashAccountGlId, amountMinor, paymentDate,
  methodLabel = 'Transfer', reference = '', actorProfileId = 'owner', idempotencyKey = null,
  onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId, idempotencyKey,
    action: 'INVOICE_PAYMENT', entityType: 'invoicePayment',
    storeNames: ['accounts', 'fiscalPeriods', 'sequences', 'invoices', 'invoicePayments', 'journals', 'journalLines', 'aggDaily', 'aggMonthly'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, invoices, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'invoices', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);
      checkPeriodForPosting(periods, paymentDate);
      const inv = invoices.find((i) => i.id === invoiceId);
      if (!inv) throw new AppError('NOT_FOUND', 'Faktur tidak ditemukan.');
      const arAcc = accounts.find((a) => a.code === '1201');
      const amt = toBigIntMinor(amountMinor);
      if (amt <= 0n) throw new AppError('VALIDATION_ERR', 'Nominal pembayaran harus positif.');
      if (amt > toBigIntMinor(inv.remainingMinor)) {
        throw new AppError('VALIDATION_ERR', 'Pembayaran melebihi sisa tagihan faktur.');
      }

      const { seqRecord: juSeq, docNo: juNo } = nextSequencePlan({
        existingSequences: seqs, businessId, generationId, branchId: inv.branchId,
        docType: 'JU', dateStr: paymentDate, nowUtc, actorProfileId, idFactory,
      });

      const payId = idFactory();
      const journalId = idFactory();
      const { journal, journalLines } = buildBalancedJournal({
        id: journalId, businessId, generationId, branchId: inv.branchId, journalNo: juNo,
        businessDate: paymentDate, sourceType: 'INVOICE_PAYMENT', sourceId: payId,
        memo: `Pelunasan ${inv.invoiceNo}`, idempotencyKey: idempotencyKey || payId,
        actorProfileId, nowUtc,
        lines: [
          { accountId: cashAccountGlId, debitMinor: amt.toString(), creditMinor: '0', contactId: inv.contactId },
          { accountId: arAcc.id, debitMinor: '0', creditMinor: amt.toString(), contactId: inv.contactId },
        ],
        lineIdFactory: () => idFactory(),
      });

      const newPaid = addMoney(inv.paidMinor || '0', amt.toString());
      const newRemaining = subMoney(inv.grandTotalMinor, newPaid);
      const updatedInv = {
        ...inv,
        paidMinor: newPaid,
        remainingMinor: newRemaining,
        status: computePaymentStatus(inv.grandTotalMinor, newPaid),
        updatedAtUtc: nowUtc,
      };
      const payRecord = {
        id: payId, businessId, generationId, invoiceId, paymentDate,
        cashAccountId: cashAccountGlId, amountMinor: amt.toString(),
        methodLabel, reference, journalId, idempotencyKey: idempotencyKey || payId,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };

      const aggOps = buildAggDeltas({
        existingDaily, existingMonthly, businessId, generationId, branchId: inv.branchId, businessDate: paymentDate,
        journalLines, nowUtc, idFactory,
      });

      return {
        entityId: payId,
        operations: [
          { store: 'sequences', type: 'put', record: juSeq },
          { store: 'invoices', type: 'put', record: updatedInv },
          { store: 'invoicePayments', type: 'put', record: payRecord },
          { store: 'journals', type: 'put', record: journal },
          ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
          ...aggOps,
        ],
        auditPayload: { invoiceNo: inv.invoiceNo, amountMinor: amt.toString() },
        resultRef: { paymentId: payId, journalId, status: updatedInv.status },
        value: { payment: payRecord, invoice: updatedInv },
      };
    },
  });
}

export async function recordVendorPayment({
  db, businessId, generationId, billId, cashAccountGlId, amountMinor, paymentDate,
  methodLabel = 'Transfer', reference = '', actorProfileId = 'owner', idempotencyKey = null,
  onlineGateCheck = null, clock = () => nowUtcIso(), idFactory = () => uuidV7(),
}) {
  return executeWriteCommand({
    db, businessId, generationId, actorProfileId, idempotencyKey,
    action: 'VENDOR_PAYMENT', entityType: 'vendorPayment',
    storeNames: ['accounts', 'fiscalPeriods', 'sequences', 'vendorBills', 'vendorPayments', 'journals', 'journalLines', 'aggDaily', 'aggMonthly'],
    onlineGateCheck, clock, idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const [accounts, periods, seqs, bills, existingDaily, existingMonthly] = await Promise.all([
        getAllForBusiness(db, 'accounts', businessId, generationId),
        getAllForBusiness(db, 'fiscalPeriods', businessId, generationId),
        getAllForBusiness(db, 'sequences', businessId, generationId),
        getAllForBusiness(db, 'vendorBills', businessId, generationId),
        getAllForBusiness(db, 'aggDaily', businessId, generationId),
        getAllForBusiness(db, 'aggMonthly', businessId, generationId),
      ]);
      checkPeriodForPosting(periods, paymentDate);
      const bill = bills.find((b) => b.id === billId);
      if (!bill) throw new AppError('NOT_FOUND', 'Tagihan pemasok tidak ditemukan.');
      const apAcc = accounts.find((a) => a.code === '2101');
      const amt = toBigIntMinor(amountMinor);
      if (amt <= 0n || amt > toBigIntMinor(bill.remainingMinor)) {
        throw new AppError('VALIDATION_ERR', 'Nominal pembayaran vendor tidak valid.');
      }

      const { seqRecord: juSeq, docNo: juNo } = nextSequencePlan({
        existingSequences: seqs, businessId, generationId, branchId: bill.branchId,
        docType: 'JU', dateStr: paymentDate, nowUtc, actorProfileId, idFactory,
      });

      const payId = idFactory();
      const journalId = idFactory();
      const { journal, journalLines } = buildBalancedJournal({
        id: journalId, businessId, generationId, branchId: bill.branchId, journalNo: juNo,
        businessDate: paymentDate, sourceType: 'VENDOR_PAYMENT', sourceId: payId,
        memo: `Bayar tagihan ${bill.billNo}`, idempotencyKey: idempotencyKey || payId,
        actorProfileId, nowUtc,
        lines: [
          { accountId: apAcc.id, debitMinor: amt.toString(), creditMinor: '0', contactId: bill.contactId },
          { accountId: cashAccountGlId, debitMinor: '0', creditMinor: amt.toString(), contactId: bill.contactId },
        ],
        lineIdFactory: () => idFactory(),
      });

      const newPaid = addMoney(bill.paidMinor || '0', amt.toString());
      const newRemaining = subMoney(bill.grandTotalMinor, newPaid);
      const updatedBill = {
        ...bill, paidMinor: newPaid, remainingMinor: newRemaining,
        status: computePaymentStatus(bill.grandTotalMinor, newPaid), updatedAtUtc: nowUtc,
      };
      const payRecord = {
        id: payId, businessId, generationId, billId, paymentDate,
        cashAccountId: cashAccountGlId, amountMinor: amt.toString(),
        methodLabel, reference, journalId, idempotencyKey: idempotencyKey || payId,
        createdAtUtc: nowUtc, updatedAtUtc: nowUtc, createdBy: actorProfileId, updatedBy: actorProfileId, schemaVersion: 6,
      };

      const aggOps = buildAggDeltas({
        existingDaily, existingMonthly, businessId, generationId, branchId: bill.branchId, businessDate: paymentDate,
        journalLines, nowUtc, idFactory,
      });

      return {
        entityId: payId,
        operations: [
          { store: 'sequences', type: 'put', record: juSeq },
          { store: 'vendorBills', type: 'put', record: updatedBill },
          { store: 'vendorPayments', type: 'put', record: payRecord },
          { store: 'journals', type: 'put', record: journal },
          ...journalLines.map((jl) => ({ store: 'journalLines', type: 'put', record: jl })),
          ...aggOps,
        ],
        auditPayload: { billNo: bill.billNo, amountMinor: amt.toString() },
        resultRef: { paymentId: payId, journalId, status: updatedBill.status },
        value: { payment: payRecord, bill: updatedBill },
      };
    },
  });
}
