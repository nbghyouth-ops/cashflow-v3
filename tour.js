// src/assets/onboarding/tour.js
// Katalog 12 langkah tur interaktif kanonis PRD 8.3 (ID DOM tepat).

export const TOUR_STEPS = Object.freeze([
  { step: 1, target: '#cfm-greeting', text: 'Selamat datang; ruang kerja ini dimulai dengan saldo Rp 0,00.' },
  { step: 2, target: '#cfm-online-badge', text: 'Status koneksi; seluruh fitur memerlukan jaringan aktif.' },
  { step: 3, target: '#cfm-sidebar', text: 'Navigasi delapan kelompok modul utama.' },
  { step: 4, target: '#cfm-hero-cash', text: 'Arus kas, uang masuk/keluar, dan likuiditas aktual.' },
  { step: 5, target: '#cfm-chart-sales', text: 'Klik periode grafik untuk drill-down faktur/struk asli.' },
  { step: 6, target: '#cfm-chart-revenue', text: 'Bedakan pendapatan diakui dengan kas diterima.' },
  { step: 7, target: '#cfm-recent-tx', text: 'Transaksi terbaru muncul setelah posting nyata.' },
  { step: 8, target: '#cfm-growth-top', text: 'Pertumbuhan dan produk terlaris hanya muncul bila ada data baseline.' },
  { step: 9, target: '#cfm-search-k', text: 'Cari transaksi, SKU, kontak, akun, atau menu dengan Ctrl+K.' },
  { step: 10, target: '#cfm-add-widget', text: 'Pilih widget yang tersedia dan relevan dengan modul aktif.' },
  { step: 11, target: '#cfm-bell-privacy', text: 'Pengingat nyata dan privacy mask nominal (Alt+P).' },
  { step: 12, target: '#cfm-backup-card', text: 'Cadangan terenkripsi menjaga data yang tersimpan lokal.' },
]);

export function findVisibleTourSteps(doc = globalThis.document) {
  return TOUR_STEPS.filter((s) => Boolean(doc && doc.querySelector(s.target)));
}
