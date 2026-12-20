// src/assets/services/onboarding.js
// Commit onboarding atomik (Welcome -> Wizard 3 langkah -> Workspace Rp 0,00 tanpa transaksi contoh).

import { SYSTEM_COA_TEMPLATE } from '../domain/coa-template.js';
import { BUSINESS_PROFILES } from '../core/feature-registry.js';
import { uuidV7 } from '../core/ids.js';
import { todayJakarta, toPeriodKey, nowUtcIso } from '../core/dates.js';
import { hashPin, randomBytes, bytesToBase64 } from '../core/crypto.js';
import { AppError, ok, fail } from '../core/errors.js';
import { executeWriteCommand } from '../storage/commit.js';
import { getAllFromStore, getAllForBusiness } from '../storage/idb.js';
import { APP_CONFIG } from '../../app-config.js';

export async function createWorkspace({
  db,
  businessName,
  ownerName = '',
  address = '',
  profileNo = 1,
  viewMode = 'Sederhana',
  fiscalStartMonth = 1,
  pin = '',
  startTour = true,
  onlineGateCheck = null,
  clock = () => nowUtcIso(),
  idFactory = () => uuidV7(),
  businessDate = null,
}) {
  const cleanName = String(businessName || '').trim();
  if (!cleanName) return fail('VALIDATION_ERR', 'Nama usaha atau profil wajib diisi.');

  const profile = BUSINESS_PROFILES.find((p) => p.no === Number(profileNo)) || BUSINESS_PROFILES[0];
  const validModes = ['Sederhana', 'Menengah', 'Lengkap'];
  const mode = validModes.includes(viewMode) ? viewMode : profile.mode;

  if (pin && !/^\d{6}$/.test(String(pin))) {
    return fail('VALIDATION_ERR', 'PIN harus tepat 6 digit angka.');
  }

  let pinHash = null;
  let pinSalt = null;
  if (pin) {
    const salt = randomBytes(16);
    pinSalt = bytesToBase64(salt);
    pinHash = await hashPin(pin, salt, APP_CONFIG.pbkdf2Iterations);
  }

  const businessId = idFactory();
  const generationId = idFactory();
  const branchId = idFactory();
  const profileId = idFactory();
  const today = businessDate || todayJakarta();
  const periodKey = toPeriodKey(today);

  return executeWriteCommand({
    db,
    businessId,
    generationId,
    actorProfileId: profileId,
    idempotencyKey: `onboarding_${businessId}`,
    action: 'WORKSPACE_CREATE',
    entityType: 'business',
    entityId: businessId,
    storeNames: [
      'businesses',
      'branches',
      'settings',
      'moduleSwitches',
      'localProfiles',
      'uiPreferences',
      'accounts',
      'cashAccounts',
      'fiscalPeriods',
    ],
    onlineGateCheck,
    clock,
    idFactory,
    validateAndPlan: async ({ nowUtc }) => {
      const business = {
        id: businessId,
        businessId,
        generationId,
        name: cleanName,
        ownerName: String(ownerName || '').trim(),
        address: String(address || '').trim(),
        profileCode: `P${String(profile.no).padStart(2, '0')}`,
        profileName: profile.name,
        baseCurrency: APP_CONFIG.defaultCurrency,
        timezone: APP_CONFIG.defaultTimezone,
        fiscalStartMonth: Number(fiscalStartMonth) || 1,
        activeGenerationId: generationId,
        status: 'active',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const branch = {
        id: branchId,
        businessId,
        generationId,
        code: 'PUSAT',
        name: 'Kantor Pusat',
        address: business.address,
        isActive: true,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const localProfile = {
        id: profileId,
        businessId,
        generationId,
        displayName: business.ownerName || 'Pemilik',
        roleCode: 'owner',
        pinHash,
        pinSalt,
        autoLockMin: 15,
        isActive: true,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const uiPrefs = {
        id: `uipref_${businessId}`,
        businessId,
        generationId,
        viewMode: mode,
        welcomedDismissed: true,
        tourVersion: APP_CONFIG.tourVersion,
        tourLastStep: 0,
        tourCompletedAt: startTour ? null : nowUtc,
        checklistDismissed: false,
        privacyMaskAmounts: false,
        pinnedMenus: [],
        recentRoutes: ['dashboard'],
        openedReportOnce: false,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const settings = {
        id: `settings_${businessId}`,
        businessId,
        generationId,
        purchasePostingPolicy: 'on_grn', // E-06
        stockOutPolicy: 'on_invoice',
        allowNegativeStockPos: false, // E-11
        taxRoundingBasis: 'line',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const moduleSwitch = {
        id: `modsw_${businessId}`,
        businessId,
        generationId,
        enabledModules: profile.modules,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const fiscalPeriod = {
        id: `fp_${businessId}_${periodKey}`,
        businessId,
        generationId,
        year: Number(today.slice(0, 4)),
        month: Number(today.slice(5, 7)),
        periodKey,
        status: 'open',
        closedAtUtc: null,
        reopenReason: null,
        closedBy: null,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        createdBy: profileId,
        updatedBy: profileId,
        schemaVersion: APP_CONFIG.schemaVersion,
      };

      const ops = [
        { store: 'businesses', type: 'put', record: business },
        { store: 'branches', type: 'put', record: branch },
        { store: 'localProfiles', type: 'put', record: localProfile },
        { store: 'uiPreferences', type: 'put', record: uiPrefs },
        { store: 'settings', type: 'put', record: settings },
        { store: 'moduleSwitches', type: 'put', record: moduleSwitch },
        { store: 'fiscalPeriods', type: 'put', record: fiscalPeriod },
      ];

      // Seed template COA sistem (tanpa transaksi contoh / saldo Rp 0,00)
      for (const acc of SYSTEM_COA_TEMPLATE) {
        ops.push({
          store: 'accounts',
          type: 'put',
          record: {
            id: idFactory(),
            businessId,
            generationId,
            code: acc.code,
            name: acc.name,
            accountType: acc.accountType,
            normalBalance: acc.normalBalance,
            parentId: null,
            isSystem: acc.isSystem,
            isActive: true,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            createdBy: profileId,
            updatedBy: profileId,
            schemaVersion: APP_CONFIG.schemaVersion,
          },
        });
      }

      return {
        entityId: businessId,
        operations: ops,
        auditPayload: { name: business.name, profileCode: business.profileCode, viewMode: mode },
        resultRef: { businessId, generationId, branchId, profileId },
        value: { business, branch, localProfile, uiPrefs },
      };
    },
  });
}

/**
 * Menghitung checklist memulai 6 item dari query data nyata (PRD 8.4).
 */
export async function computeOnboardingChecklist(db, businessId, generationId) {
  const [businesses, cashAccounts, products, journals, sentinels, prefs] = await Promise.all([
    getAllFromStore(db, 'businesses'),
    getAllForBusiness(db, 'cashAccounts', businessId, generationId),
    getAllForBusiness(db, 'products', businessId, generationId),
    getAllForBusiness(db, 'journals', businessId, generationId),
    getAllFromStore(db, 'sentinelMeta'),
    getAllForBusiness(db, 'uiPreferences', businessId, generationId),
  ]);

  const biz = businesses.find((b) => b.id === businessId);
  const sentinel = sentinels.find((s) => s.id === 'singleton');
  const pref = prefs[0];

  const items = [
    { no: 1, label: 'Lengkapi profil dan alamat usaha', done: Boolean(biz && biz.address && biz.address.trim().length > 0) },
    { no: 2, label: 'Tambah akun Kas/Bank pertama', done: cashAccounts.some((c) => c.isActive !== false) },
    { no: 3, label: 'Tambah produk/layanan/kategori', done: products.length > 0 },
    { no: 4, label: 'Catat transaksi pertama', done: journals.some((j) => j.status === 'posted') },
    { no: 5, label: 'Unduh & verifikasi backup pertama', done: Boolean(sentinel && sentinel.lastBackupVerifiedAt) },
    { no: 6, label: 'Tinjau laporan awal', done: Boolean(pref && pref.openedReportOnce) },
  ];

  const completed = items.filter((i) => i.done).length;
  return { items, completed, total: 6, ready: completed === 6 };
}

export async function getActiveBusiness(db) {
  const all = await getAllFromStore(db, 'businesses');
  return all.find((b) => b.status === 'active') || all[0] || null;
}
