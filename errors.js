// src/assets/core/errors.js
// Hasil bertipe dan 15 kode error kanonis PRD 20.2 + kode internal.

export const ERROR_MESSAGES = Object.freeze({
  // 15 kode kanonis PRD 20.2
  NET_OFFLINE: 'Koneksi internet dibutuhkan. Tidak ada transaksi disimpan saat ini. Periksa jaringan dan tekan Coba Lagi.',
  JRN_UNBALANCED: 'Jurnal tidak seimbang. Periksa akun dan nominal; data belum diposting.',
  PERIOD_CLOSED: 'Periode ini sudah ditutup. Pilih tanggal periode terbuka atau jalankan reopen dengan alasan dan audit.',
  STOCK_NEGATIVE: 'Stok tidak cukup di gudang/lot yang dipilih. Periksa transfer, opname, atau pembelian.',
  BACKUP_KEY_INVALID: 'Kunci tidak cocok dengan backup. Database aktif tidak berubah.',
  STORAGE_QUOTA_LOW: 'Ruang browser tidak cukup. Buat backup dan kurangi lampiran; transaksi ini dibatalkan.',
  SENTINEL_MISMATCH: 'Data lokal tidak ditemukan. Jangan membuat workspace baru sebelum memeriksa backup.',
  IMPORT_SCHEMA_ERR: 'Lengkapi mapping atau perbaiki baris yang salah. Tidak ada financial row yang dikomit.',
  CLOCK_ROLLBACK: 'Tanggal/jam perangkat perlu diperiksa. Sequence audit tetap menjadi urutan utama.',
  IDB_BLOCKED: 'Tutup tab Cash Flow Monitor lainnya lalu coba ulang; jangan tutup paksa tab dengan transaksi aktif.',
  IDB_ABORT: 'Tidak ada perubahan parsial. Pertahankan form dan coba ulang setelah penyebab ditangani.',
  ATTACHMENT_HASH_MISMATCH: 'Lampiran tidak ditautkan; file dapat dicoba ulang.',
  MIGRATION_FAILED: 'Workspace lama tetap dipertahankan; minta pengguna backup dan jalankan recovery path.',
  DUPLICATE_IDEMPOTENCY: 'Kembalikan hasil transaksi yang sudah ada; jangan membuat record baru.',
  CURRENCY_RATE_MISSING: 'Tambahkan kurs dan tanggal efektif sebelum posting.',

  // Kode internal tambahan
  VALIDATION_ERR: 'Input tidak valid. Periksa kembali isian formulir.',
  MONEY_PARSE_ERR: 'Format nominal uang tidak valid. Gunakan format id-ID (maksimal 2 desimal).',
  QTY_PARSE_ERR: 'Format kuantitas tidak valid. Maksimal 3 angka di belakang koma.',
  NOT_FOUND: 'Data yang diminta tidak ditemukan.',
  REVISION_CONFLICT: 'Data telah berubah oleh operasi lain. Coba simpan ulang.',
  UNSUPPORTED_BROWSER: 'Browser tidak mendukung fitur wajib penyimpanan lokal secara aman.',
  UPDATE_REQUIRED: 'Versi aplikasi baru tersedia. Muat ulang halaman untuk melanjutkan.',
  PERMISSION_UI: 'Peran lokal saat ini tidak diizinkan menjalankan tindakan ini.',
  BACKUP_FORMAT_ERR: 'Format berkas backup tidak dikenali atau tidak didukung.',
  BACKUP_CHECKSUM_ERR: 'Checksum berkas backup tidak cocok atau berkas rusak.',
  RESTORE_HEALTH_FAIL: 'Pemeriksaan integritas V01-V24 pada data restore gagal. Generasi aktif tidak diubah.',
});

export function ok(value) {
  return { ok: true, value };
}

export function fail(code, message, details = null) {
  const msg = message || ERROR_MESSAGES[code] || 'Terjadi kesalahan sistem lokal.';
  return { ok: false, error: { code, message: msg, details } };
}

export class AppError extends Error {
  constructor(code, message, details = null) {
    super(message || ERROR_MESSAGES[code] || code);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}
