// src/assets/storage/schema.js
// Definisi skema kanonis 160 store bernama untuk cfm_business_db (PRD Bab 13, E-04).
// Dihasilkan langsung dari docs/spec/store-phase.json agar 100% identik dengan PRD.

export const DB_NAME = 'cfm_business_db';
export const SCHEMA_VERSION = 6;

export const STORE_GROUPS_BY_PHASE = Object.freeze({
  "F1": [
    "businesses",
    "branches",
    "settings",
    "moduleSwitches",
    "localProfiles",
    "rolePermissions",
    "uiPreferences",
    "sequences",
    "fiscalPeriods",
    "restorePoints",
    "sentinelMeta",
    "revisionCounters",
    "appMigrations",
    "accounts",
    "journals",
    "journalLines",
    "cashAccounts",
    "cashTransfers",
    "aggDaily",
    "aggMonthly",
    "auditEvents",
    "dataHealthRuns",
    "dataHealthIssues",
    "importJobs",
    "restoreOperations",
    "attachments",
    "attachmentBlobs",
    "opfsIndex",
    "reminders",
    "recentItems",
    "undoStack",
    "tags",
    "entityTags",
    "entityNotes"
  ],
  "F2": [
    "contacts",
    "contactAddresses",
    "quotations",
    "salesOrders",
    "deliveries",
    "invoices",
    "invoiceLines",
    "invoicePayments",
    "salesReturns",
    "creditNotes",
    "customerDeposits",
    "priceTiers",
    "posShifts",
    "posTickets",
    "posTicketLines",
    "posPayments",
    "vouchers",
    "purchaseRequests",
    "purchaseOrders",
    "goodsReceipts",
    "vendorBills",
    "vendorBillLines",
    "vendorPayments",
    "purchaseReturns",
    "debitNotes",
    "landedCosts",
    "products",
    "productVariants",
    "unitConversions",
    "warehouses",
    "stockLevels",
    "stockMovements",
    "stockLots",
    "stockSerials",
    "stockTransfers",
    "stockOpnames",
    "stockReservations",
    "taxCodes",
    "taxLedgers",
    "printTemplates",
    "documentSignatures"
  ],
  "F3": [
    "dashboardLayouts",
    "savedReports",
    "reportCaches",
    "calendarEvents",
    "personalWallets",
    "personalBudgets",
    "personalGoals",
    "personalEntries"
  ],
  "F4": [
    "recurringJournals",
    "bankStatements",
    "bankStatementLines",
    "reconciliations",
    "budgets",
    "budgetLines",
    "currencies",
    "exchangeRates",
    "costCenters",
    "loyaltyAccounts",
    "loyaltyLedgers",
    "commissionRules",
    "commissions",
    "crmInteractions",
    "consignments",
    "boms",
    "bomLines",
    "workOrders",
    "productionConsumptions",
    "productionOutputs",
    "cropCycles",
    "serviceAppointments",
    "serviceTickets",
    "serviceWarranties",
    "servicePackages",
    "diningTables",
    "kitchenTickets",
    "recipes",
    "recipeLines",
    "recipeDeductions",
    "spoilageLogs",
    "modifiers",
    "rentalUnits",
    "rentalContracts",
    "rentalDeposits",
    "meterReadings",
    "maintenanceRequests",
    "orgMembers",
    "memberSavings",
    "memberLoans",
    "loanInstallments",
    "donations",
    "restrictedFunds",
    "shuAllocations",
    "tuitionBillings",
    "employees",
    "departments",
    "attendances",
    "leaveRequests",
    "overtimes",
    "employeeAdvances",
    "payrollRuns",
    "payrollLines",
    "timesheets",
    "fixedAssets",
    "depreciationSchedules",
    "assetTransfers",
    "assetDisposals",
    "projects",
    "projectWbs",
    "rabLines",
    "projectBillings",
    "retentions",
    "changeOrders",
    "efakturArchives",
    "approvalRequests",
    "anomalyFlags",
    "archivedPeriods"
  ],
  "F5": [
    "rfqs",
    "rfqQuotes",
    "marketplaceSettlements",
    "marketplaceOrders",
    "skuMappings",
    "tasks",
    "qualityChecks",
    "maintenanceLogs",
    "knowledgeArticles"
  ]
});

export const ALL_STORES = Object.freeze([
  ...STORE_GROUPS_BY_PHASE.F1,
  ...STORE_GROUPS_BY_PHASE.F2,
  ...STORE_GROUPS_BY_PHASE.F3,
  ...STORE_GROUPS_BY_PHASE.F4,
  ...STORE_GROUPS_BY_PHASE.F5,
]);

/**
 * Definisi indeks per store. Semua indeks majemuk dan unique diawali [businessId, generationId, ...] (E-04).
 */
export const STORE_INDEXES = Object.freeze({
  businesses: [
    { name: 'by_status', keyPath: 'status', unique: false },
  ],
  branches: [
    { name: 'by_biz_gen_code', keyPath: ['businessId', 'generationId', 'code'], unique: true },
  ],
  sequences: [
    { name: 'by_biz_gen_scope', keyPath: ['businessId', 'generationId', 'branchId', 'docType', 'fiscalYear', 'periodKey'], unique: true },
  ],
  fiscalPeriods: [
    { name: 'by_biz_gen_period', keyPath: ['businessId', 'generationId', 'periodKey'], unique: true },
  ],
  accounts: [
    { name: 'by_biz_gen_code', keyPath: ['businessId', 'generationId', 'code'], unique: true },
    { name: 'by_biz_gen_type', keyPath: ['businessId', 'generationId', 'accountType'], unique: false },
  ],
  journals: [
    { name: 'by_biz_gen_date', keyPath: ['businessId', 'generationId', 'businessDate'], unique: false },
    { name: 'by_biz_gen_status', keyPath: ['businessId', 'generationId', 'status'], unique: false },
    { name: 'by_biz_gen_source', keyPath: ['businessId', 'generationId', 'sourceType', 'sourceId'], unique: false },
    { name: 'by_biz_gen_idem', keyPath: ['businessId', 'generationId', 'idempotencyKey'], unique: true },
  ],
  journalLines: [
    { name: 'by_biz_gen_journal', keyPath: ['businessId', 'generationId', 'journalId'], unique: false },
    { name: 'by_biz_gen_account_date', keyPath: ['businessId', 'generationId', 'accountId', 'businessDate'], unique: false },
    { name: 'by_biz_gen_branch_date', keyPath: ['businessId', 'generationId', 'branchId', 'businessDate'], unique: false },
  ],
  invoices: [
    { name: 'by_biz_gen_no', keyPath: ['businessId', 'generationId', 'invoiceNo'], unique: true },
    { name: 'by_biz_gen_contact_date', keyPath: ['businessId', 'generationId', 'contactId', 'issueDate'], unique: false },
    { name: 'by_biz_gen_status_due', keyPath: ['businessId', 'generationId', 'status', 'dueDate'], unique: false },
  ],
  invoiceLines: [
    { name: 'by_biz_gen_invoice', keyPath: ['businessId', 'generationId', 'invoiceId'], unique: false },
    { name: 'by_biz_gen_product_date', keyPath: ['businessId', 'generationId', 'productId', 'businessDate'], unique: false },
  ],
  invoicePayments: [
    { name: 'by_biz_gen_invoice_date', keyPath: ['businessId', 'generationId', 'invoiceId', 'paymentDate'], unique: false },
    { name: 'by_biz_gen_idem', keyPath: ['businessId', 'generationId', 'idempotencyKey'], unique: true },
  ],
  posTicketLines: [
    { name: 'by_biz_gen_product_date', keyPath: ['businessId', 'generationId', 'productId', 'businessDate'], unique: false },
  ],
  vendorBills: [
    { name: 'by_biz_gen_no', keyPath: ['businessId', 'generationId', 'billNo'], unique: true },
    { name: 'by_biz_gen_status_due', keyPath: ['businessId', 'generationId', 'status', 'dueDate'], unique: false },
  ],
  products: [
    { name: 'by_biz_gen_sku', keyPath: ['businessId', 'generationId', 'sku'], unique: true },
    { name: 'by_biz_gen_category', keyPath: ['businessId', 'generationId', 'categoryId'], unique: false },
  ],
  stockLevels: [
    { name: 'by_biz_gen_wh_prod', keyPath: ['businessId', 'generationId', 'warehouseId', 'productId'], unique: true },
  ],
  stockMovements: [
    { name: 'by_biz_gen_prod_date', keyPath: ['businessId', 'generationId', 'productId', 'businessDate'], unique: false },
    { name: 'by_biz_gen_source', keyPath: ['businessId', 'generationId', 'sourceType', 'sourceId'], unique: false },
  ],
  stockLots: [
    { name: 'by_biz_gen_prod_recv', keyPath: ['businessId', 'generationId', 'productId', 'receivedAt'], unique: false },
  ],
  auditEvents: [
    { name: 'by_biz_gen_seq', keyPath: ['businessId', 'generationId', 'sequenceNo'], unique: true },
    { name: 'by_biz_gen_idem', keyPath: ['businessId', 'generationId', 'idempotencyKey'], unique: true },
  ],
  reportCaches: [
    { name: 'by_biz_gen_cache', keyPath: ['businessId', 'generationId', 'reportCode', 'filterHash', 'revision'], unique: true },
  ],
  aggDaily: [
    { name: 'by_biz_gen_kind_date', keyPath: ['businessId', 'generationId', 'kind', 'date'], unique: false },
  ],
  aggMonthly: [
    { name: 'by_biz_gen_kind_month', keyPath: ['businessId', 'generationId', 'kind', 'month'], unique: false },
  ],
  attachments: [
    { name: 'by_biz_gen_entity', keyPath: ['businessId', 'generationId', 'entityType', 'entityId'], unique: false },
  ],
});

/**
 * Migrasi additive idempoten dari oldVersion -> newVersion.
 */
export function applySchemaMigrations(db, tx, oldVersion, newVersion) {
  const createStores = (names) => {
    for (const name of names) {
      let store;
      if (!db.objectStoreNames.contains(name)) {
        store = db.createObjectStore(name, { keyPath: 'id' });
      } else {
        store = tx.objectStore(name);
      }
      const idxs = STORE_INDEXES[name] || [];
      for (const idx of idxs) {
        if (!store.indexNames.contains(idx.name)) {
          store.createIndex(idx.name, idx.keyPath, { unique: Boolean(idx.unique) });
        }
      }
    }
  };

  if (oldVersion < 1 && newVersion >= 1) createStores(STORE_GROUPS_BY_PHASE.F1);
  if (oldVersion < 2 && newVersion >= 2) createStores(STORE_GROUPS_BY_PHASE.F2);
  if (oldVersion < 3 && newVersion >= 3) createStores(STORE_GROUPS_BY_PHASE.F3);
  if (oldVersion < 4 && newVersion >= 4) createStores(STORE_GROUPS_BY_PHASE.F4);
  if (oldVersion < 5 && newVersion >= 5) createStores(STORE_GROUPS_BY_PHASE.F5);
  if (oldVersion < 6 && newVersion >= 6) {
    // Versi 6: pastikan seluruh 160 store & indeks wajib terpasang (idempoten)
    createStores(ALL_STORES);
  }
}
