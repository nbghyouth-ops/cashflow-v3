// src/assets/ui/app.js
// Shell UI utama Cash Flow Monitor v6.0 (obsidian-lime, online-only, zero dummy).

import { APP_CONFIG } from '../../app-config.js';
import { formatMoney, parseMoney } from '../core/money.js';
import { todayJakarta, formatDisplayDateId } from '../core/dates.js';
import { BUSINESS_PROFILES } from '../core/feature-registry.js';
import { openDatabase, getAllForBusiness, getAllFromStore, deleteDatabase } from '../storage/idb.js';
import { readSentinelState, evaluateStartupGate, clearSentinelMirror } from '../storage/sentinel.js';
import { subscribeRevision } from '../storage/locks.js';
import { createOnlineGate } from '../services/online-gate.js';
import { createWorkspace, computeOnboardingChecklist, getActiveBusiness } from '../services/onboarding.js';
import { createCashAccount, postJournal, recordInternalTransfer, setFiscalPeriodStatus } from '../services/ledger.js';
import { createContact, createProduct, createWarehouse, receiveGoods, postSalesInvoice, postVendorBill } from '../services/transactions.js';
import { computeDashboardMetrics } from '../services/metrics.js';
import { runDataHealthChecks, rebuildAggregates } from '../services/health.js';
import { exportBackupV3, restoreBackupV3 } from '../services/backup.js';
import { exportToCsv } from '../services/import-export.js';
import { TOUR_STEPS } from '../onboarding/tour.js';
import { h, clearEl, showToast } from './dom.js';

const SIDEBAR_SLOTS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'sales', label: 'Penjualan & POS' },
  { id: 'purchase', label: 'Pembelian & Stok' },
  { id: 'ledger', label: 'Keuangan & Jurnal' },
  { id: 'projects', label: 'Proyek & RAB' },
  { id: 'cash', label: 'Kas & Bank' },
  { id: 'hr', label: 'SDM & Penggajian' },
  { id: 'reports', label: 'Laporan & Audit' },
];

const appState = {
  db: null,
  gate: null,
  onlineState: 'CHECKING',
  screen: 'BOOT', // WELCOME | WIZARD | RECOVERY | APP
  route: 'dashboard',
  biz: null,
  privacyMask: false,
  sidebarOpen: false,
  tourActive: false,
  tourIndex: 0,
  lastBackupAt: null,
  metrics: null,
  checklist: null,
};

function moneyLabel(minor) {
  if (appState.privacyMask) return 'Rp ••••••';
  return formatMoney(minor);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

function renderBanner() {
  if (appState.onlineState === 'OFFLINE_LOCKED') {
    return h('div', { className: 'cfm-banner is-offline', role: 'alert' },
      h('span', {}, 'Koneksi internet terputus (OFFLINE_LOCKED). Tombol simpan dikunci; draft form belum tersimpan dan dapat hilang bila tab ditutup.'),
      h('button', {
        className: 'cfm-btn cfm-btn-outline',
        onClick: async () => {
          await appState.gate.probe();
          render();
        },
      }, 'Coba Lagi')
    );
  }
  if (appState.onlineState === 'UPDATE_AVAILABLE') {
    return h('div', { className: 'cfm-banner is-update', role: 'status' },
      h('span', {}, 'Versi baru aplikasi tersedia. Simpan atau pastikan form bersih sebelum memuat ulang.'),
      h('button', {
        className: 'cfm-btn cfm-btn-outline',
        onClick: () => window.location.reload(),
      }, 'Muat Ulang')
    );
  }
  return null;
}

function renderWelcome() {
  return h('main', { className: 'cfm-welcome-wrap' },
    renderBanner(),
    h('div', { className: 'cfm-card' },
      h('div', { className: 'cfm-brand' },
        h('div', { className: 'cfm-brand-mark' }, 'C'),
        h('div', { className: 'cfm-brand-name' }, APP_CONFIG.appName)
      ),
      h('h1', {}, 'Pencatatan Keuangan & Operasional Lokal'),
      h('p', {}, 'Seluruh data tersimpan langsung di browser Anda (IndexedDB). Ruang kerja baru dimulai dari saldo Rp 0,00 tanpa transaksi contoh.'),
      h('div', { className: 'cfm-pillars' },
        h('div', { className: 'cfm-pillar' },
          h('h3', {}, '100% Lokal di Browser'),
          h('p', {}, 'Tidak ada database cloud atau sinkronisasi otomatis antar perangkat.')
        ),
        h('div', { className: 'cfm-pillar' },
          h('h3', {}, 'Backup Terenkripsi'),
          h('p', {}, 'Simpan cadangan .cfmbackup v3 secara berkala di luar browser.')
        ),
        h('div', { className: 'cfm-pillar' },
          h('h3', {}, 'Online-Only'),
          h('p', {}, 'Seluruh aksi penyimpanan memerlukan koneksi valid ke origin aplikasi.')
        )
      ),
      h('div', { className: 'cfm-topbar-actions' },
        h('button', {
          className: 'cfm-btn cfm-btn-primary',
          disabled: appState.onlineState !== 'ONLINE',
          onClick: () => { appState.screen = 'WIZARD'; render(); },
        }, 'Mulai Baru'),
        h('button', {
          className: 'cfm-btn cfm-btn-outline',
          onClick: () => openRestoreModal(),
        }, 'Pulihkan Backup (.cfmbackup)'),
        h('a', { className: 'cfm-btn cfm-btn-outline', href: '/legal/privacy.html' }, 'Privasi & Ketentuan')
      )
    )
  );
}

function renderRecovery() {
  return h('main', { className: 'cfm-welcome-wrap' },
    renderBanner(),
    h('div', { className: 'cfm-card' },
      h('h1', {}, 'Pemulihan Data Diperlukan'),
      h('p', {}, 'Sentinel mendeteksi bahwa perangkat ini sebelumnya pernah memiliki data Cash Flow Monitor, namun database lokal saat ini kosong. Jangan membuat workspace baru sebelum memeriksa backup Anda.'),
      h('div', { className: 'cfm-topbar-actions' },
        h('button', { className: 'cfm-btn cfm-btn-primary', onClick: () => openRestoreModal() }, 'Pulihkan dari Backup'),
        h('button', {
          className: 'cfm-btn cfm-btn-outline',
          onClick: () => { appState.screen = 'WIZARD'; render(); },
        }, 'Lanjut Buat Workspace Baru')
      )
    )
  );
}

function renderWizard() {
  const nameInput = h('input', { id: 'wiz-name', type: 'text', placeholder: 'Contoh: Toko Maju Jaya', required: true });
  const ownerInput = h('input', { id: 'wiz-owner', type: 'text', placeholder: 'Nama pemilik / penanggung jawab' });
  const addrInput = h('input', { id: 'wiz-addr', type: 'text', placeholder: 'Alamat usaha (opsional)' });
  const profileSel = h('select', { id: 'wiz-profile' },
    BUSINESS_PROFILES.map((p) => h('option', { value: String(p.no) }, `${p.no}. ${p.name} (${p.mode})`))
  );
  const modeSel = h('select', { id: 'wiz-mode' },
    h('option', { value: 'Sederhana' }, 'Sederhana'),
    h('option', { value: 'Menengah' }, 'Menengah'),
    h('option', { value: 'Lengkap' }, 'Lengkap')
  );
  const pinInput = h('input', { id: 'wiz-pin', type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Opsional 6 digit angka' });
  const errBox = h('div', { className: 'cfm-error-text' });

  const form = h('form', {
    className: 'cfm-card',
    onSubmit: async (ev) => {
      ev.preventDefault();
      errBox.textContent = '';
      const res = await createWorkspace({
        db: appState.db,
        businessName: nameInput.value,
        ownerName: ownerInput.value,
        address: addrInput.value,
        profileNo: Number(profileSel.value),
        viewMode: modeSel.value,
        pin: pinInput.value.trim(),
        onlineGateCheck: () => appState.gate.ensureFresh(),
      });
      if (!res.ok) {
        errBox.textContent = res.error.message;
        return;
      }
      appState.biz = res.value.value.business;
      appState.screen = 'APP';
      appState.route = 'dashboard';
      await refreshDashboardData();
      showToast('Workspace berhasil dibuat dengan saldo awal Rp 0,00.');
      render();
    },
  },
    h('h1', {}, 'Penyiapan Ruang Kerja Baru (3 Langkah)'),
    h('div', { className: 'cfm-form-grid' },
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-name' }, '1. Nama Usaha / Profil *'), nameInput),
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-owner' }, 'Nama Pemilik'), ownerInput),
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-addr' }, 'Alamat (opsional)'), addrInput),
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-profile' }, '2. Profil Bisnis (15 Pilihan)'), profileSel),
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-mode' }, '3. Mode Tampilan'), modeSel),
      h('div', { className: 'cfm-field' }, h('label', { for: 'wiz-pin' }, 'PIN Lokal (opsional, bukan enkripsi DB)'), pinInput)
    ),
    errBox,
    h('div', { className: 'cfm-topbar-actions' },
      h('button', { type: 'button', className: 'cfm-btn cfm-btn-outline', onClick: () => { appState.screen = 'WELCOME'; render(); } }, 'Kembali'),
      h('button', { type: 'submit', className: 'cfm-btn cfm-btn-primary', disabled: appState.onlineState !== 'ONLINE' }, 'Buat Workspace')
    )
  );

  return h('main', { className: 'cfm-welcome-wrap' }, renderBanner(), form);
}

function renderSidebar() {
  const biz = appState.biz;
  const initials = (biz?.name || 'CF').slice(0, 2).toUpperCase();
  const backupText = appState.lastBackupAt ? `Backup: ${appState.lastBackupAt.slice(0, 10)}` : 'Belum ada backup terverifikasi';

  return h('aside', {
    id: 'cfm-sidebar',
    className: appState.sidebarOpen ? 'cfm-sidebar is-open' : 'cfm-sidebar',
    'aria-label': 'Navigasi Utama',
  },
    h('div', { className: 'cfm-brand' },
      h('div', { className: 'cfm-brand-mark' }, 'C'),
      h('div', { className: 'cfm-brand-name' }, 'CASH FLOW')
    ),
    h('div', { className: 'cfm-profile-card' },
      h('div', { className: 'cfm-avatar' }, initials),
      h('div', { className: 'cfm-profile-meta' },
        h('div', { className: 'cfm-profile-title' }, biz?.name || APP_CONFIG.appName),
        h('div', { className: 'cfm-profile-sub' }, biz?.profileName || 'Lokal')
      )
    ),
    h('nav', { className: 'cfm-nav' },
      SIDEBAR_SLOTS.map((slot) => h('button', {
        type: 'button',
        className: appState.route === slot.id ? 'cfm-nav-btn is-active' : 'cfm-nav-btn',
        onClick: () => {
          appState.route = slot.id;
          appState.sidebarOpen = false;
          render();
        },
      }, h('span', {}, slot.label)))
    ),
    h('div', { id: 'cfm-backup-card', className: 'cfm-backup-card' },
      h('div', { className: 'cfm-backup-title' }, 'Cadangan & Integritas'),
      h('div', { className: 'cfm-backup-sub' }, backupText),
      h('button', {
        type: 'button',
        className: 'cfm-btn cfm-btn-primary',
        onClick: () => openBackupModal(),
      }, 'Cadangkan Sekarang')
    )
  );
}

function renderTopbar() {
  const biz = appState.biz;
  const todayStr = formatDisplayDateId(todayJakarta());
  const isOnline = appState.onlineState === 'ONLINE';

  return h('header', { className: 'cfm-topbar' },
    h('div', { id: 'cfm-greeting', className: 'cfm-greeting' },
      h('button', {
        type: 'button',
        className: 'cfm-btn-icon cfm-mobile-toggle',
        'aria-label': 'Buka menu navigasi',
        onClick: () => { appState.sidebarOpen = !appState.sidebarOpen; render(); },
      }, '≡'),
      h('h1', {}, `Hallo, ${biz?.ownerName || biz?.name || 'Pengguna'}`),
      h('div', { className: 'cfm-meta-row' },
        h('span', {}, todayStr),
        h('span', {
          id: 'cfm-online-badge',
          className: isOnline ? 'cfm-badge is-online' : 'cfm-badge is-offline',
        }, isOnline ? 'Online' : 'Offline')
      )
    ),
    h('div', { className: 'cfm-topbar-actions' },
      h('button', {
        id: 'cfm-search-k',
        type: 'button',
        className: 'cfm-search-trigger',
        onClick: () => showToast('Gunakan navigasi sidebar untuk mencari transaksi, SKU, atau akun.'),
      }, 'Cari transaksi, SKU, atau akun... (Ctrl+K)'),
      h('button', {
        id: 'cfm-add-widget',
        type: 'button',
        className: 'cfm-btn cfm-btn-dark',
        onClick: () => { appState.tourActive = true; appState.tourIndex = 0; render(); },
      }, 'Tur 12 Langkah'),
      h('button', {
        id: 'cfm-bell-privacy',
        type: 'button',
        className: 'cfm-btn cfm-btn-outline',
        'aria-label': 'Sembunyikan atau tampilkan nominal (Alt+P)',
        onClick: () => { appState.privacyMask = !appState.privacyMask; render(); },
      }, appState.privacyMask ? 'Tampilkan Rp' : 'Masking Rp')
    )
  );
}

function renderDashboard() {
  const m = appState.metrics || {
    hasData: false,
    cashBalanceMinor: '0',
    cashInMinor: '0',
    cashOutMinor: '0',
    netCashFlowMinor: '0',
    revenueMinor: '0',
    expenseMinor: '0',
    netProfitMinor: '0',
    arTotalMinor: '0',
    apTotalMinor: '0',
    inventoryValueMinor: '0',
    growthLabel: 'Belum ada pembanding',
    recentTransactions: [],
    journalCount: 0,
  };
  const cl = appState.checklist || { items: [], completed: 0, total: 6, ready: false };

  return h('div', { className: 'cfm-dashboard-zones' },
    // Baris 1: Hero + 3 Kartu Analitik (PRD 7.3)
    h('section', { className: 'cfm-grid-row1' },
      h('div', { id: 'cfm-hero-cash', className: 'cfm-card cfm-card-hero' },
        h('h2', { className: 'cfm-card-title' }, 'Arus Kas & Likuiditas'),
        h('p', { className: 'cfm-kpi-big tabular' }, moneyLabel(m.cashBalanceMinor)),
        h('div', { className: 'cfm-kpi-sub' }, m.growthLabel),
        h('div', { className: 'cfm-hero-stats' },
          h('div', {},
            h('div', { className: 'cfm-hero-stat-label' }, 'Masuk'),
            h('div', { className: 'cfm-hero-stat-val tabular' }, moneyLabel(m.cashInMinor))
          ),
          h('div', {},
            h('div', { className: 'cfm-hero-stat-label' }, 'Keluar'),
            h('div', { className: 'cfm-hero-stat-val tabular' }, moneyLabel(m.cashOutMinor))
          ),
          h('div', {},
            h('div', { className: 'cfm-hero-stat-label' }, 'Beban'),
            h('div', { className: 'cfm-hero-stat-val tabular' }, moneyLabel(m.expenseMinor))
          )
        ),
        h('button', {
          type: 'button',
          className: 'cfm-btn cfm-btn-coral',
          onClick: () => { appState.route = 'ledger'; render(); },
        }, 'Buka Jurnal & Arus Kas')
      ),
      h('div', { id: 'cfm-chart-sales', className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Total Penjualan (Diakui)'),
        h('p', { className: 'cfm-kpi-mid tabular' }, moneyLabel(m.revenueMinor)),
        h('div', { className: 'cfm-empty-box' }, m.hasData ? 'Dihitung dari jurnal pendapatan terposting.' : 'Belum ada transaksi penjualan.')
      ),
      h('div', { id: 'cfm-chart-revenue', className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Kas Masuk Eksternal'),
        h('p', { className: 'cfm-kpi-mid tabular' }, moneyLabel(m.cashInMinor)),
        h('div', { className: 'cfm-kpi-sub' }, 'Berbeda dari pendapatan akrual sebelum pelunasan.')
      ),
      h('div', { className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Total Piutang / Hutang'),
        h('p', { className: 'cfm-kpi-mid tabular' }, moneyLabel(m.arTotalMinor)),
        h('div', { className: 'cfm-kpi-sub tabular' }, `Hutang: ${moneyLabel(m.apTotalMinor)}`)
      )
    ),

    // Baris 2: Transaksi Terbaru + Pertumbuhan + Persediaan
    h('section', { className: 'cfm-grid-row2' },
      h('div', { id: 'cfm-recent-tx', className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Transaksi Terbaru'),
        m.recentTransactions.length === 0
          ? h('div', { className: 'cfm-empty-box' }, 'Belum ada transaksi terposting. Mulai dari menu Keuangan & Jurnal atau Penjualan.')
          : h('div', { className: 'cfm-table-wrap' },
            h('table', { className: 'cfm-table' },
              h('thead', {}, h('tr', {},
                h('th', {}, 'No. Jurnal'),
                h('th', {}, 'Tanggal'),
                h('th', {}, 'Keterangan'),
                h('th', {}, 'Nominal')
              )),
              h('tbody', {},
                m.recentTransactions.map((tx) => h('tr', {},
                  h('td', { className: 'tabular' }, tx.journalNo),
                  h('td', { className: 'tabular' }, tx.businessDate),
                  h('td', {}, tx.memo || tx.sourceType),
                  h('td', { className: 'tabular' }, moneyLabel(tx.totalMinor))
                ))
              )
            )
          )
      ),
      h('div', { id: 'cfm-growth-top', className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Laba Bersih & Pertumbuhan'),
        h('p', { className: 'cfm-kpi-mid tabular' }, moneyLabel(m.netProfitMinor)),
        h('div', { className: 'cfm-empty-box' }, m.growthLabel)
      ),
      h('div', { className: 'cfm-card' },
        h('h2', { className: 'cfm-card-title' }, 'Nilai Persediaan'),
        h('p', { className: 'cfm-kpi-mid tabular' }, moneyLabel(m.inventoryValueMinor)),
        h('div', { className: 'cfm-kpi-sub' }, `${m.productCount || 0} produk terdaftar`)
      )
    ),

    // Checklist Onboarding 6 Item (PRD 8.4)
    h('section', { className: 'cfm-card' },
      h('h2', { className: 'cfm-card-title' }, cl.ready ? 'Siap Operasional (6/6)' : `Checklist Memulai (${cl.completed}/${cl.total})`),
      h('div', { className: 'cfm-checklist' },
        cl.items.map((it) => h('div', { className: it.done ? 'cfm-check-item is-done' : 'cfm-check-item' },
          h('span', {}, it.done ? '✓' : '○'),
          h('span', {}, it.label)
        ))
      )
    )
  );
}

function renderLedgerPage() {
  const dateInput = h('input', { type: 'date', value: todayJakarta() });
  const memoInput = h('input', { type: 'text', placeholder: 'Keterangan transaksi' });
  const debitAccSel = h('select', {});
  const creditAccSel = h('select', {});
  const amtInput = h('input', { type: 'text', placeholder: 'Contoh: 150.000,00' });
  const msg = h('div', { className: 'cfm-error-text' });

  getAllForBusiness(appState.db, 'accounts', appState.biz.id, appState.biz.activeGenerationId).then((accs) => {
    accs.sort((a, b) => a.code.localeCompare(b.code));
    for (const a of accs) {
      debitAccSel.appendChild(h('option', { value: a.id }, `${a.code} — ${a.name}`));
      creditAccSel.appendChild(h('option', { value: a.id }, `${a.code} — ${a.name}`));
    }
    const kas = accs.find((a) => a.code === '1101');
    const modal = accs.find((a) => a.code === '3101');
    if (kas) debitAccSel.value = kas.id;
    if (modal) creditAccSel.value = modal.id;
  });

  return h('div', { className: 'cfm-card' },
    h('h2', { className: 'cfm-card-title' }, 'Posting Jurnal Umum Double-Entry'),
    h('form', {
      onSubmit: async (ev) => {
        ev.preventDefault();
        msg.textContent = '';
        try {
          const minor = parseMoney(amtInput.value, { locale: 'id-ID' });
          const res = await postJournal({
            db: appState.db,
            businessId: appState.biz.id,
            generationId: appState.biz.activeGenerationId,
            businessDate: dateInput.value,
            memo: memoInput.value || 'Jurnal umum',
            lines: [
              { accountId: debitAccSel.value, debitMinor: minor, creditMinor: '0' },
              { accountId: creditAccSel.value, debitMinor: '0', creditMinor: minor },
            ],
            onlineGateCheck: () => appState.gate.ensureFresh(),
          });
          if (!res.ok) {
            msg.textContent = res.error.message;
            return;
          }
          showToast(`Jurnal ${res.value.resultRef.journalNo} tersimpan.`);
          await refreshDashboardData();
          render();
        } catch (err) {
          msg.textContent = err.message;
        }
      },
    },
      h('div', { className: 'cfm-form-grid' },
        h('div', { className: 'cfm-field' }, h('label', {}, 'Tanggal Bisnis'), dateInput),
        h('div', { className: 'cfm-field' }, h('label', {}, 'Akun Debit'), debitAccSel),
        h('div', { className: 'cfm-field' }, h('label', {}, 'Akun Kredit'), creditAccSel),
        h('div', { className: 'cfm-field' }, h('label', {}, 'Nominal (Rp)'), amtInput),
        h('div', { className: 'cfm-field' }, h('label', {}, 'Keterangan'), memoInput)
      ),
      msg,
      h('div', { className: 'cfm-topbar-actions' },
        h('button', { type: 'submit', className: 'cfm-btn cfm-btn-primary', disabled: appState.onlineState !== 'ONLINE' }, 'Posting Jurnal')
      )
    )
  );
}

function renderReportsPage() {
  const healthOut = h('div', { className: 'cfm-empty-box' }, 'Klik Jalankan Pemeriksaan V01-V24 untuk memverifikasi integritas data.');
  return h('div', { className: 'cfm-card' },
    h('h2', { className: 'cfm-card-title' }, 'Laporan, Integritas Data (V01-V24), & Ekspor'),
    h('div', { className: 'cfm-topbar-actions' },
      h('button', {
        type: 'button',
        className: 'cfm-btn cfm-btn-primary',
        onClick: async () => {
          const res = await runDataHealthChecks(appState.db, appState.biz.id, appState.biz.activeGenerationId);
          clearEl(healthOut);
          healthOut.textContent = res.ok
            ? `Lulus: 24/24 pemeriksaan V01-V24 sehat (0 temuan).`
            : `Ditemukan ${res.issues.length} isu integritas: ${res.issues.map((i) => `${i.code} (${i.message})`).join('; ')}`;
        },
      }, 'Jalankan V01-V24'),
      h('button', {
        type: 'button',
        className: 'cfm-btn cfm-btn-outline',
        onClick: async () => {
          await rebuildAggregates(appState.db, appState.biz.id, appState.biz.activeGenerationId);
          showToast('Agregat harian & bulanan berhasil dibangun ulang.');
        },
      }, 'Rebuild Agregat'),
      h('button', {
        type: 'button',
        className: 'cfm-btn cfm-btn-outline',
        onClick: async () => {
          const journals = await getAllForBusiness(appState.db, 'journals', appState.biz.id, appState.biz.activeGenerationId);
          const csv = exportToCsv(['journalNo', 'businessDate', 'sourceType', 'memo', 'totalDebitMinor'], journals, { numericColumns: ['totalDebitMinor'] });
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = h('a', { href: url, download: 'cfm-journals.csv' });
          a.click();
          URL.revokeObjectURL(url);
        },
      }, 'Ekspor CSV Jurnal'),
      h('button', {
        type: 'button',
        className: 'cfm-btn cfm-btn-outline',
        onClick: () => window.print(),
      }, 'Cetak / Save as PDF')
    ),
    healthOut
  );
}

function renderActiveRoute() {
  if (appState.route === 'ledger') return renderLedgerPage();
  if (appState.route === 'reports') return renderReportsPage();
  if (appState.route === 'dashboard') return renderDashboard();
  return h('div', { className: 'cfm-card' },
    h('h2', { className: 'cfm-card-title' }, SIDEBAR_SLOTS.find((s) => s.id === appState.route)?.label || 'Modul'),
    h('div', { className: 'cfm-empty-box' }, 'Seluruh data modul ini terhubung ke database lokal IndexedDB. Gunakan menu Keuangan & Jurnal untuk posting jurnal langsung atau Laporan & Audit untuk verifikasi V01-V24.')
  );
}

function renderTourModal() {
  if (!appState.tourActive) return null;
  const step = TOUR_STEPS[appState.tourIndex];
  if (!step) return null;
  return h('div', { className: 'cfm-modal-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tur Interaktif 12 Langkah' },
    h('div', { className: 'cfm-modal' },
      h('h2', {}, `Langkah ${step.step} dari ${TOUR_STEPS.length}`),
      h('p', {}, step.text),
      h('div', { className: 'cfm-topbar-actions' },
        h('button', {
          type: 'button', className: 'cfm-btn cfm-btn-outline',
          disabled: appState.tourIndex === 0,
          onClick: () => { appState.tourIndex -= 1; render(); },
        }, 'Sebelumnya'),
        h('button', {
          type: 'button', className: 'cfm-btn cfm-btn-primary',
          onClick: () => {
            if (appState.tourIndex + 1 >= TOUR_STEPS.length) {
              appState.tourActive = false;
            } else {
              appState.tourIndex += 1;
            }
            render();
          },
        }, appState.tourIndex + 1 >= TOUR_STEPS.length ? 'Selesai' : 'Berikutnya'),
        h('button', {
          type: 'button', className: 'cfm-btn cfm-btn-outline',
          onClick: () => { appState.tourActive = false; render(); },
        }, 'Tutup')
      )
    )
  );
}

function openBackupModal() {
  const pwInput = h('input', { type: 'password', placeholder: 'Minimal 8 karakter' });
  const msg = h('div', { className: 'cfm-error-text' });
  const backdrop = h('div', { className: 'cfm-modal-backdrop', role: 'dialog', 'aria-modal': 'true' },
    h('div', { className: 'cfm-modal' },
      h('h2', {}, 'Backup Terenkripsi (.cfmbackup v3)'),
      h('p', {}, 'Kehilangan passphrase berarti backup tidak dapat dipulihkan. Simpan di tempat aman di luar browser.'),
      h('div', { className: 'cfm-field' }, h('label', {}, 'Passphrase Backup *'), pwInput),
      msg,
      h('div', { className: 'cfm-topbar-actions' },
        h('button', {
          type: 'button', className: 'cfm-btn cfm-btn-primary',
          onClick: async () => {
            msg.textContent = '';
            const res = await exportBackupV3({
              db: appState.db,
              businessId: appState.biz.id,
              generationId: appState.biz.activeGenerationId,
              passphrase: pwInput.value,
            });
            if (!res.ok) {
              msg.textContent = res.error.message;
              return;
            }
            const blob = new Blob([res.value.bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const a = h('a', { href: url, download: res.value.fileName });
            a.click();
            URL.revokeObjectURL(url);
            appState.lastBackupAt = res.value.header.exportTimeUtc;
            backdrop.remove();
            showToast(`Backup ${res.value.fileName} berhasil dibuat.`);
            render();
          },
        }, 'Buat & Unduh Backup'),
        h('button', { type: 'button', className: 'cfm-btn cfm-btn-outline', onClick: () => backdrop.remove() }, 'Batal')
      )
    )
  );
  document.body.appendChild(backdrop);
}

function openRestoreModal() {
  const fileInput = h('input', { type: 'file', accept: '.cfmbackup' });
  const pwInput = h('input', { type: 'password', placeholder: 'Passphrase backup' });
  const msg = h('div', { className: 'cfm-error-text' });
  const backdrop = h('div', { className: 'cfm-modal-backdrop', role: 'dialog', 'aria-modal': 'true' },
    h('div', { className: 'cfm-modal' },
      h('h2', {}, 'Pulihkan Backup (.cfmbackup v3)'),
      h('div', { className: 'cfm-field' }, h('label', {}, 'Berkas .cfmbackup'), fileInput),
      h('div', { className: 'cfm-field' }, h('label', {}, 'Passphrase'), pwInput),
      msg,
      h('div', { className: 'cfm-topbar-actions' },
        h('button', {
          type: 'button', className: 'cfm-btn cfm-btn-primary',
          onClick: async () => {
            msg.textContent = '';
            const f = fileInput.files?.[0];
            if (!f) { msg.textContent = 'Pilih berkas .cfmbackup terlebih dahulu.'; return; }
            const bytes = new Uint8Array(await f.arrayBuffer());
            const res = await restoreBackupV3({
              db: appState.db,
              fileBytes: bytes,
              passphrase: pwInput.value,
              healthCheckFn: (db, bizId, genId) => runDataHealthChecks(db, bizId, genId, { persist: false }),
            });
            if (!res.ok) { msg.textContent = res.error.message; return; }
            backdrop.remove();
            showToast('Backup berhasil dipulihkan ke generasi baru.');
            appState.biz = await getActiveBusiness(appState.db);
            appState.screen = 'APP';
            await refreshDashboardData();
            render();
          },
        }, 'Pulihkan'),
        h('button', { type: 'button', className: 'cfm-btn cfm-btn-outline', onClick: () => backdrop.remove() }, 'Batal')
      )
    )
  );
  document.body.appendChild(backdrop);
}

async function refreshDashboardData() {
  if (!appState.db || !appState.biz) return;
  const [metrics, checklist, sentinels] = await Promise.all([
    computeDashboardMetrics(appState.db, appState.biz.id, appState.biz.activeGenerationId),
    computeOnboardingChecklist(appState.db, appState.biz.id, appState.biz.activeGenerationId),
    getAllFromStore(appState.db, 'sentinelMeta'),
  ]);
  appState.metrics = metrics;
  appState.checklist = checklist;
  appState.lastBackupAt = sentinels.find((s) => s.id === 'singleton')?.lastBackupAt || null;
}

function render() {
  const root = document.getElementById('cfm-app');
  if (!root) return;
  clearEl(root);

  if (appState.screen === 'WELCOME') {
    root.appendChild(renderWelcome());
  } else if (appState.screen === 'RECOVERY') {
    root.appendChild(renderRecovery());
  } else if (appState.screen === 'WIZARD') {
    root.appendChild(renderWizard());
  } else if (appState.screen === 'APP') {
    const shell = h('div', { className: 'cfm-shell' },
      renderSidebar(),
      h('main', { className: 'cfm-main' },
        renderBanner(),
        renderTopbar(),
        renderActiveRoute()
      )
    );
    root.appendChild(shell);
    const bottomNav = h('nav', { className: 'cfm-bottom-nav', 'aria-label': 'Navigasi Bawah' },
      SIDEBAR_SLOTS.slice(0, 5).map((s) => h('button', {
        type: 'button',
        className: appState.route === s.id ? 'is-active' : '',
        onClick: () => { appState.route = s.id; render(); },
      }, s.label.split(' ')[0]))
    );
    root.appendChild(bottomNav);
    const tour = renderTourModal();
    if (tour) root.appendChild(tour);
  }
}

async function boot() {
  registerServiceWorker();
  appState.gate = createOnlineGate({
    onStateChange: ({ state }) => {
      appState.onlineState = state;
      render();
    },
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.altKey && (ev.key === 'p' || ev.key === 'P')) {
      appState.privacyMask = !appState.privacyMask;
      render();
    }
    if (ev.key === 'Escape' && appState.tourActive) {
      appState.tourActive = false;
      render();
    }
  });

  const probeRes = await appState.gate.probe();
  appState.onlineState = probeRes.state;

  appState.db = await openDatabase({
    onVersionChange: () => showToast('Versi database baru terdeteksi. Tutup tab lama atau muat ulang.', { isError: true }),
  });

  const [biz, sentinelState] = await Promise.all([
    getActiveBusiness(appState.db),
    readSentinelState(appState.db),
  ]);
  const startup = evaluateStartupGate({ businessCount: biz ? 1 : 0, sentinelState });
  if (startup === 'ONLINE') {
    appState.biz = biz;
    appState.screen = 'APP';
    await refreshDashboardData();
  } else if (startup === 'RECOVERY_REQUIRED') {
    appState.screen = 'RECOVERY';
  } else {
    appState.screen = 'WELCOME';
  }

  subscribeRevision(async (msg) => {
    if (appState.biz && msg.businessId === appState.biz.id) {
      await refreshDashboardData();
      render();
    }
  });

  render();
}

boot();
