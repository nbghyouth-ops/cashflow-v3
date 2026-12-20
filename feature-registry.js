// src/assets/core/feature-registry.js
// Registri kanonis 22 modul inti (229 fitur), 9 ekstensi, dan visibilitas per fase (PRD Bab 9 & 18).

export const MODULES = Object.freeze([
  { code: 'KEU', name: 'Akuntansi & Keuangan', featureCount: 17, phase: 'F1', status: 'ready' },
  { code: 'JUAL', name: 'Penjualan & Pelanggan', featureCount: 15, phase: 'F2', status: 'ready' },
  { code: 'KSR', name: 'Kasir & Toko (POS)', featureCount: 10, phase: 'F2', status: 'ready' },
  { code: 'BELI', name: 'Pembelian & Pemasok', featureCount: 12, phase: 'F2', status: 'ready' },
  { code: 'STOK', name: 'Stok & Gudang', featureCount: 16, phase: 'F2', status: 'ready' },
  { code: 'PROD', name: 'Produksi & Siklus', featureCount: 8, phase: 'F4', status: 'ready' },
  { code: 'JASA', name: 'Jasa, Servis & Janji', featureCount: 10, phase: 'F4', status: 'ready' },
  { code: 'FNB', name: 'Kuliner (F&B)', featureCount: 9, phase: 'F4', status: 'ready' },
  { code: 'SEWA', name: 'Sewa, Kos & Rental', featureCount: 9, phase: 'F4', status: 'ready' },
  { code: 'ORG', name: 'Organisasi & Koperasi', featureCount: 11, phase: 'F4', status: 'ready' },
  { code: 'SDM', name: 'Karyawan & Gaji', featureCount: 13, phase: 'F4', status: 'ready' },
  { code: 'ASET', name: 'Aset & Inventaris', featureCount: 9, phase: 'F4', status: 'ready' },
  { code: 'PROY', name: 'Proyek & Kontraktor', featureCount: 11, phase: 'F4', status: 'ready' },
  { code: 'PJK', name: 'Pajak (Catatan)', featureCount: 8, phase: 'F4', status: 'ready' },
  { code: 'DOK', name: 'Dokumen & Cetak', featureCount: 8, phase: 'F2', status: 'ready' },
  { code: 'KTL', name: 'Kontrol & Audit', featureCount: 12, phase: 'F1', status: 'ready' },
  { code: 'DSB', name: 'Dasbor & Analitik', featureCount: 9, phase: 'F1', status: 'ready' },
  { code: 'LAP', name: 'Laporan', featureCount: 6, phase: 'F3', status: 'ready' },
  { code: 'DATA', name: 'Data & Utilitas', featureCount: 10, phase: 'F1', status: 'ready' },
  { code: 'PRIB', name: 'Keuangan Pribadi', featureCount: 9, phase: 'F3', status: 'ready' },
  { code: 'AGD', name: 'Agenda & Pengingat', featureCount: 7, phase: 'F3', status: 'ready' },
  { code: 'LNTAS', name: 'Fitur Lintas Modul', featureCount: 10, phase: 'F1', status: 'ready' },
]);

export const EXTENSIONS = Object.freeze([
  { code: 'EXT-01', name: 'Marketplace Lokal', phase: 'F5', status: 'ready' },
  { code: 'EXT-02', name: 'RFQ Pemasok', phase: 'F5', status: 'ready' },
  { code: 'EXT-03', name: 'Tugas & Kanban', phase: 'F5', status: 'ready' },
  { code: 'EXT-04', name: 'Kualitas (QC) & Armada', phase: 'F5', status: 'ready' },
  { code: 'EXT-05', name: 'SOP & Pusat Belajar', phase: 'F5', status: 'ready' },
  { code: 'EXT-06', name: 'Insights Statistik Lokal', phase: 'F5', status: 'ready' },
  { code: 'EXT-07', name: 'Katalog Produk Cetak', phase: 'F5', status: 'ready' },
  { code: 'EXT-08', name: 'Ringkasan Eksekutif Pemilik', phase: 'F5', status: 'ready' },
  { code: 'EXT-09', name: 'Pustaka Template Industri', phase: 'F5', status: 'ready' },
]);

export const BUSINESS_PROFILES = Object.freeze([
  { no: 1, name: 'Warung / pedagang', modules: ['KSR', 'STOK', 'KEU', 'PRIB'], mode: 'Sederhana' },
  { no: 2, name: 'Toko ritel', modules: ['KSR', 'STOK', 'BELI', 'JUAL'], mode: 'Menengah' },
  { no: 3, name: 'Kuliner (F&B)', modules: ['FNB', 'KSR', 'PROD', 'STOK'], mode: 'Menengah' },
  { no: 4, name: 'Salon / barber / klinik kecil', modules: ['JASA', 'KSR', 'JUAL'], mode: 'Menengah' },
  { no: 5, name: 'Bengkel / servis / laundry', modules: ['JASA', 'STOK', 'JUAL'], mode: 'Menengah' },
  { no: 6, name: 'Freelancer / agensi', modules: ['JUAL', 'PROY', 'PJK'], mode: 'Menengah' },
  { no: 7, name: 'Grosir / distributor', modules: ['JUAL', 'BELI', 'STOK', 'KEU'], mode: 'Lengkap' },
  { no: 8, name: 'Produksi / kerajinan', modules: ['PROD', 'STOK', 'BELI'], mode: 'Menengah' },
  { no: 9, name: 'Kontraktor', modules: ['PROY', 'BELI', 'KEU'], mode: 'Lengkap' },
  { no: 10, name: 'Kos / properti / rental', modules: ['SEWA', 'KEU', 'ASET'], mode: 'Menengah' },
  { no: 11, name: 'Sekolah / kursus', modules: ['ORG', 'SDM', 'KEU'], mode: 'Menengah' },
  { no: 12, name: 'Organisasi / koperasi / yayasan', modules: ['ORG', 'KEU', 'DOK'], mode: 'Menengah' },
  { no: 13, name: 'Pertanian / peternakan / perikanan', modules: ['PROD', 'STOK', 'KEU'], mode: 'Menengah' },
  { no: 14, name: 'Perusahaan / multi-cabang', modules: MODULES.map((m) => m.code), mode: 'Lengkap' },
  { no: 15, name: 'Keluarga / pribadi', modules: ['PRIB'], mode: 'Sederhana' },
]);

export function isModuleReady(code) {
  const m = MODULES.find((x) => x.code === code);
  return Boolean(m && m.status === 'ready');
}

export function getReadyModules() {
  return MODULES.filter((m) => m.status === 'ready');
}
