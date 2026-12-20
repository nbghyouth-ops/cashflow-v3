// src/assets/domain/coa-template.js
// Template COA standar mempertahankan seluruh kode PRD 12.6 + E-06 (2105) + E-19 (6901/6902/7101).
// Tanpa saldo atau transaksi awal (zero dummy, PRD N-09).

export const SYSTEM_COA_TEMPLATE = Object.freeze([
  // Aset lancar
  { code: '1101', name: 'Kas', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1102', name: 'Bank', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1103', name: 'Kas Kecil', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1201', name: 'Piutang Usaha', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1205', name: 'Piutang Retensi Proyek', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1206', name: 'Piutang Karyawan (Kasbon)', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1207', name: 'Uang Muka Pemasok', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1301', name: 'Persediaan Barang Dagang', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1302', name: 'Persediaan Barang Jadi', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1303', name: 'Persediaan Barang Dalam Proses (WIP)', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1304', name: 'Persediaan Bahan Baku', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1401', name: 'PPN Masukan', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  // Aset tetap
  { code: '1501', name: 'Aset Tetap', accountType: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1509', name: 'Akumulasi Penyusutan', accountType: 'asset', normalBalance: 'credit', isSystem: true },
  // Kewajiban lancar
  { code: '2101', name: 'Hutang Usaha', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2104', name: 'Hutang PPN/Pajak Lain', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2105', name: 'Penerimaan Belum Ditagih (GRNI)', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2108', name: 'Hutang Retensi Subkontraktor', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2201', name: 'PPN Keluaran', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2203', name: 'Hutang Service Charge', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2204', name: 'Hutang Komisi Karyawan/Teknisi', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2205', name: 'Hutang Gaji & Potongan', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2301', name: 'Uang Muka Pelanggan', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2302', name: 'Deposit/Uang Jaminan Sewa', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2303', name: 'Pendapatan Diterima di Muka (Paket Sesi)', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2502', name: 'Simpanan Sukarela Anggota', accountType: 'liability', normalBalance: 'credit', isSystem: true },
  // Ekuitas
  { code: '3101', name: 'Modal Pemilik', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3201', name: 'Laba Ditahan', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3501', name: 'Simpanan Pokok Anggota', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3502', name: 'Simpanan Wajib Anggota', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3601', name: 'Aset Bersih/Dana Terikat', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3901', name: 'Ikhtisar Laba Rugi', accountType: 'equity', normalBalance: 'credit', isSystem: true },
  // Pendapatan
  { code: '4101', name: 'Penjualan', accountType: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '4102', name: 'Retur & Potongan Penjualan', accountType: 'revenue', normalBalance: 'debit', isSystem: true },
  { code: '4201', name: 'Pendapatan Donasi/Sumbangan', accountType: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '4301', name: 'Pendapatan Iuran/SPP', accountType: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '4302', name: 'Pendapatan Jasa/Operasional Organisasi', accountType: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '7101', name: 'Pendapatan Lain', accountType: 'revenue', normalBalance: 'credit', isSystem: true },
  // HPP & Varians
  { code: '5101', name: 'Harga Pokok Penjualan (HPP)', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '5102', name: 'Selisih Persediaan/Variance', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '5201', name: 'Varians Produksi', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  // Beban
  { code: '6101', name: 'Beban Gaji & Tunjangan', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '6116', name: 'Beban Komisi Penjualan/Teknisi', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '6201', name: 'Beban Penyusutan', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '6301', name: 'Beban Komisi & Promo Marketplace', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '6401', name: 'Beban Operasional Umum', accountType: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6901', name: 'Selisih Kurs', accountType: 'expense', normalBalance: 'debit', isSystem: true },
  { code: '6902', name: 'Selisih Pembulatan Kas', accountType: 'expense', normalBalance: 'debit', isSystem: true },
]);

export const ACCOUNT_CODE_MAP = Object.freeze(
  Object.fromEntries(SYSTEM_COA_TEMPLATE.map((a) => [a.code, a]))
);
