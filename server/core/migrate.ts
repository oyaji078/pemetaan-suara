import type { Db } from "./db.ts"
import { nikCrypto, type NikCrypto } from "./nikcrypto.ts"
import { max } from "drizzle-orm"
import { schemaVersion } from "./schema.ts"

// Migrasi berversi. Tiap langkah dijalankan SEKALI (dicatat di schema_version) dan aman diulang bila terputus di tengah.
// DDL SQL mentah untuk MySQL/MariaDB (ADD COLUMN satu per satu, tanpa DEFAULT pada TEXT).
const now = () => new Date().toISOString()

/** ADD COLUMN yang tidak gagal bila kolomnya sudah ada (langkah terputus lalu diulang). */
async function addCol(db: Db, table: string, def: string) {
  try {
    await db.run(`ALTER TABLE ${table} ADD COLUMN ${def}`)
  } catch (e) {
    if (!/duplicate column/i.test(String(e))) throw e
  }
}

// Langkah 1 = skema awal (CREATE IF NOT EXISTS, jadi aman di database lama yang belum punya schema_version).
const BASE = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(40) PRIMARY KEY, nama VARCHAR(120) NOT NULL, username VARCHAR(60) NOT NULL UNIQUE,
    pass_hash VARCHAR(255) NOT NULL, role VARCHAR(20) NOT NULL, scope TEXT NOT NULL, aktif TINYINT NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(40) NOT NULL, expires_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS votes (
    desa VARCHAR(20) PRIMARY KEY, kk INT NOT NULL, votes INT NOT NULL, by_name VARCHAR(120) NOT NULL, updated_at VARCHAR(30) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS penerima (
    id VARCHAR(40) PRIMARY KEY, nik_enc TEXT NOT NULL, nik_hash CHAR(64) NOT NULL UNIQUE, nik_mask VARCHAR(20) NOT NULL,
    nama VARCHAR(120) NOT NULL, jk CHAR(1) NOT NULL, tgl_lahir CHAR(10) NOT NULL,
    alamat VARCHAR(255) NOT NULL, rt VARCHAR(5) NOT NULL, rw VARCHAR(5) NOT NULL,
    desa VARCHAR(20) NOT NULL, kec VARCHAR(20) NOT NULL, kab VARCHAR(10) NOT NULL,
    sekolah VARCHAR(120) NOT NULL, jenjang VARCHAR(10) NOT NULL, kelas VARCHAR(20) NOT NULL, program VARCHAR(80) NOT NULL,
    tahun INT, status VARCHAR(12) NOT NULL, hp VARCHAR(20) NOT NULL, wali VARCHAR(120) NOT NULL,
    sosmed TEXT NOT NULL, catatan TEXT NOT NULL, sumber VARCHAR(10) NOT NULL, verifikasi VARCHAR(10) NOT NULL,
    dibuat_oleh VARCHAR(40) NOT NULL, dibuat_nama VARCHAR(120) NOT NULL, updated_at VARCHAR(30) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kontak_wilayah (
    id VARCHAR(40) PRIMARY KEY, desa VARCHAR(20) NOT NULL, nama VARCHAR(120) NOT NULL, jabatan VARCHAR(80) NOT NULL, hp VARCHAR(20) NOT NULL,
    sosmed TEXT NOT NULL, dibuat_oleh VARCHAR(40) NOT NULL, updated_at VARCHAR(30) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kunjungan (
    id VARCHAR(40) PRIMARY KEY, tanggal CHAR(10) NOT NULL, mulai CHAR(5) NOT NULL, selesai CHAR(5) NOT NULL, lat DOUBLE NOT NULL, lng DOUBLE NOT NULL,
    desa VARCHAR(20) NOT NULL, kec VARCHAR(20) NOT NULL, kab VARCHAR(10) NOT NULL, tujuan VARCHAR(30) NOT NULL, catatan TEXT NOT NULL,
    tautan VARCHAR(300) NOT NULL, kontak_id VARCHAR(40) NOT NULL, dibuat_oleh VARCHAR(40) NOT NULL, dibuat_nama VARCHAR(120) NOT NULL, updated_at VARCHAR(30) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kunjungan_penerima (
    kunjungan_id VARCHAR(40) NOT NULL, penerima_id VARCHAR(40) NOT NULL, PRIMARY KEY (kunjungan_id, penerima_id))`,
  `CREATE TABLE IF NOT EXISTS format_impor (
    id CHAR(32) PRIMARY KEY, user_id VARCHAR(40) NOT NULL, nama VARCHAR(80) NOT NULL, mapping TEXT NOT NULL, updated_at VARCHAR(30) NOT NULL)`,
]

async function addIndex(db: Db, nama: string, sasaran: string) {
  try {
    await db.run(`CREATE INDEX ${nama} ON ${sasaran}`)
  } catch (e) {
    if (!/duplicate key name/i.test(String(e))) throw e // MySQL tak punya CREATE INDEX IF NOT EXISTS
  }
}

type Step = { v: number; run: (db: Db, kunci?: NikCrypto) => Promise<void> }
export const STEPS: Step[] = [
  { v: 1, run: async (db) => { for (const sql of BASE) await db.run(sql) } },
  {
    // Akun bertingkat, penguncian di database, sesi yang bisa dilihat, dan log audit.
    v: 2,
    run: async (db) => {
      for (const c of [
        "must_change TINYINT NOT NULL DEFAULT 0", "last_login VARCHAR(30) NOT NULL DEFAULT ''", "failed INT NOT NULL DEFAULT 0",
        "locked_until BIGINT NOT NULL DEFAULT 0", "created_by VARCHAR(40) NOT NULL DEFAULT ''", "expires_at VARCHAR(10) NOT NULL DEFAULT ''",
        "hp VARCHAR(20) NOT NULL DEFAULT ''", "catatan VARCHAR(255) NOT NULL DEFAULT ''",
        "izin_tambah VARCHAR(600) NOT NULL DEFAULT '[]'", "izin_cabut VARCHAR(600) NOT NULL DEFAULT '[]'",
      ]) await addCol(db, "users", c)
      for (const c of ["created_at BIGINT NOT NULL DEFAULT 0", "last_seen BIGINT NOT NULL DEFAULT 0", "ua VARCHAR(200) NOT NULL DEFAULT ''", "ip VARCHAR(60) NOT NULL DEFAULT ''"])
        await addCol(db, "sessions", c)
      await db.run("UPDATE users SET role = 'koor_desa' WHERE role = 'koordinator'")
      // Hanya-tambah: tak ada UI/API untuk mengubah atau menghapus baris. Tanpa data pribadi di detail.
      await db.run(`CREATE TABLE IF NOT EXISTS audit_log (
        id VARCHAR(40) PRIMARY KEY, ts VARCHAR(30) NOT NULL, user_id VARCHAR(40) NOT NULL, user_nama VARCHAR(120) NOT NULL, role VARCHAR(20) NOT NULL,
        aksi VARCHAR(40) NOT NULL, target_jenis VARCHAR(20) NOT NULL, target_id VARCHAR(40) NOT NULL, wilayah VARCHAR(20) NOT NULL,
        detail TEXT NOT NULL, ip VARCHAR(60) NOT NULL, ua VARCHAR(200) NOT NULL)`)
    },
  },
  {
    // Satu register orang untuk penerima beasiswa, pendukung, dan relawan (`jenis`). Hash NIK beasiswa tidak berubah (lihat modul/penerima/service.ts).
    // Tabel `votes` (angka KK/suara per desa) diganti oleh hitungan orang per desa dan tidak dipakai lagi.
    v: 3,
    run: async (db) => {
      await addCol(db, "penerima", "jenis VARCHAR(12) NOT NULL DEFAULT 'beasiswa'")
      await db.run("DROP TABLE IF EXISTS votes")
    },
  },
  {
    // Isian penerima lengkap (No. KK terenkripsi, wali, periode, koordinat…), riwayat perubahan, Sampah, penolakan verifikasi, master program.
    v: 4,
    run: async (db) => {
      for (const c of [
        "kk_enc VARCHAR(500) NOT NULL DEFAULT ''", "kk_mask VARCHAR(20) NOT NULL DEFAULT ''", "tempat VARCHAR(80) NOT NULL DEFAULT ''", "dusun VARCHAR(80) NOT NULL DEFAULT ''",
        "email VARCHAR(120) NOT NULL DEFAULT ''", "nisn VARCHAR(20) NOT NULL DEFAULT ''", "jurusan VARCHAR(80) NOT NULL DEFAULT ''", "nominal BIGINT",
        "mulai CHAR(10) NOT NULL DEFAULT ''", "selesai CHAR(10) NOT NULL DEFAULT ''", "alasan VARCHAR(255) NOT NULL DEFAULT ''", "hubungan VARCHAR(40) NOT NULL DEFAULT ''",
        "hp_wali VARCHAR(20) NOT NULL DEFAULT ''", "kerja_wali VARCHAR(80) NOT NULL DEFAULT ''", "kondisi VARCHAR(80) NOT NULL DEFAULT ''",
        "lat DOUBLE", "lng DOUBLE", "lengkap INT NOT NULL DEFAULT 0", "catatan_verif VARCHAR(255) NOT NULL DEFAULT ''", "deleted_at VARCHAR(30) NOT NULL DEFAULT ''",
        "deleted_by VARCHAR(40) NOT NULL DEFAULT ''",
      ]) await addCol(db, "penerima", c)
      await db.run(`CREATE TABLE IF NOT EXISTS penerima_riwayat (
        id VARCHAR(40) PRIMARY KEY, penerima_id VARCHAR(40) NOT NULL, ts VARCHAR(30) NOT NULL, user_id VARCHAR(40) NOT NULL, user_nama VARCHAR(120) NOT NULL,
        kolom VARCHAR(30) NOT NULL, lama VARCHAR(255) NOT NULL, baru VARCHAR(255) NOT NULL)`)
      await db.run(`CREATE TABLE IF NOT EXISTS program_beasiswa (
        id VARCHAR(40) PRIMARY KEY, nama VARCHAR(80) NOT NULL, tahun INT, nominal BIGINT, kuota INT, aktif TINYINT NOT NULL DEFAULT 1, updated_at VARCHAR(30) NOT NULL)`)
    },
  },
  {
    // Tanpa verifikasi: semua data langsung sah. `created_at` (untuk grafik harian; diisi dari penanda waktu di id untuk baris lama)
    // dan `asal` (wilayah akun pengunggah, untuk menandai kiriman lintas wilayah) ditambahkan.
    v: 5,
    run: async (db) => {
      await addCol(db, "penerima", "created_at VARCHAR(30) NOT NULL DEFAULT ''")
      await addCol(db, "penerima", "asal VARCHAR(255) NOT NULL DEFAULT ''")
      for (const r of await db.all("SELECT id FROM penerima WHERE created_at = ''")) {
        const ms = parseInt(String(r.id).slice(1, 9), 36)
        if (ms > 1.5e12 && ms < 4e12) await db.run("UPDATE penerima SET created_at = ? WHERE id = ?", [new Date(ms).toISOString(), r.id])
      }
      await db.run("UPDATE penerima SET verifikasi = 'ok', catatan_verif = '' WHERE verifikasi <> 'ok'")
    },
  },
  {
    // Berkas per data: foto profil (tidak dienkripsi, tetap perlu izin), foto KTP, KK, dokumen (terenkripsi AES-GCM).
    v: 6,
    run: async (db) => {
      await db.run(`CREATE TABLE IF NOT EXISTS berkas (
        id VARCHAR(40) PRIMARY KEY, penerima_id VARCHAR(40) NOT NULL, jenis VARCHAR(12) NOT NULL, nama_asli VARCHAR(100) NOT NULL, mime VARCHAR(40) NOT NULL,
        bytes INT NOT NULL, sha256 CHAR(64) NOT NULL, data LONGBLOB NOT NULL, dibuat_oleh VARCHAR(40) NOT NULL, dibuat_pada VARCHAR(30) NOT NULL)`)
    },
  },
  {
    // Ekspor terkendali: pengajuan, persetujuan atasan, masa berlaku, batas unduhan.
    v: 7,
    run: async (db) => {
      await db.run(`CREATE TABLE IF NOT EXISTS ekspor (
        id VARCHAR(40) PRIMARY KEY, nomor VARCHAR(20) NOT NULL, pemohon_id VARCHAR(40) NOT NULL, pemohon_nama VARCHAR(120) NOT NULL, pemohon_role VARCHAR(20) NOT NULL,
        wilayah TEXT NOT NULL, jenis VARCHAR(12) NOT NULL, pii TINYINT NOT NULL, alasan VARCHAR(255) NOT NULL, baris INT NOT NULL, dibuat VARCHAR(30) NOT NULL,
        status VARCHAR(14) NOT NULL, penyetuju_nama VARCHAR(120) NOT NULL, diputuskan VARCHAR(30) NOT NULL, kedaluwarsa VARCHAR(30) NOT NULL, unduhan INT NOT NULL, catatan VARCHAR(255) NOT NULL)`)
    },
  },
  {
    // Indeks untuk saringan yang dipakai setiap daftar (sebelumnya hanya PK/UNIQUE).
    v: 8,
    run: async (db) => {
      for (const [nama, sasaran] of [
        ["i_penerima_desa", "penerima (desa)"], ["i_penerima_kec", "penerima (kec)"], ["i_penerima_kab", "penerima (kab)"], ["i_penerima_jenis", "penerima (jenis, deleted_at)"],
        ["i_penerima_updated", "penerima (updated_at)"], ["i_audit_ts", "audit_log (ts)"], ["i_audit_user", "audit_log (user_id)"],
        ["i_berkas_penerima", "berkas (penerima_id)"], ["i_riwayat_penerima", "penerima_riwayat (penerima_id)"],
      ]) await addIndex(db, nama, sasaran)
    },
  },
  {
    // Data pribadi disandikan: HP, alamat, email, koordinat rumah, tanggal lahir, foto profil. TIDAK BISA DIBALIK: cadangkan dulu.
    // Tiap nilai diperiksa dengan mencoba membukanya, jadi langkah yang terputus aman diulang.
    v: 9,
    run: async (db, k) => {
      if (!k) throw new Error("NIK_KEY wajib diisi untuk menyandikan data (migrasi 9).")
      for (const kolom of [
        "users MODIFY hp VARCHAR(120) NOT NULL DEFAULT ''", "kontak_wilayah MODIFY hp VARCHAR(120) NOT NULL", "penerima MODIFY hp VARCHAR(120) NOT NULL",
        "penerima MODIFY hp_wali VARCHAR(120) NOT NULL DEFAULT ''", "penerima MODIFY tgl_lahir VARCHAR(100) NOT NULL", "penerima MODIFY alamat TEXT NOT NULL",
        "penerima MODIFY email VARCHAR(700) NOT NULL DEFAULT ''", "penerima MODIFY lat VARCHAR(100)", "penerima MODIFY lng VARCHAR(100)",
      ]) await db.run(`ALTER TABLE ${kolom}`)
      await addCol(db, "penerima", "lahir_sidik CHAR(64) NOT NULL DEFAULT ''")
      await addIndex(db, "i_penerima_lahir", "penerima (lahir_sidik)")
      const segel = (v: unknown) => (v === null || v === "" || k.tersegel(String(v)) ? v : k.segel(String(v)))
      const sandikan = async (tabel: string, kolom: string[], tambahan: (r: Record<string, any>) => Record<string, unknown> = () => ({})) => {
        for (const r of await db.all(`SELECT id, ${kolom.join(", ")} FROM ${tabel}`)) {
          const isi: Record<string, unknown> = { ...Object.fromEntries(kolom.map((c) => [c, segel(r[c])])), ...tambahan(r) }
          await db.run(`UPDATE ${tabel} SET ${Object.keys(isi).map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [...Object.values(isi), r.id])
        }
      }
      await sandikan("users", ["hp"])
      await sandikan("kontak_wilayah", ["hp"])
      await sandikan("penerima", ["alamat", "hp", "hp_wali", "email", "tgl_lahir", "lat", "lng"], (r) => ({ lahir_sidik: k.sidik(k.buka(String(r.tgl_lahir))) }))
      for (const { id } of await db.all("SELECT id FROM berkas WHERE jenis = 'profil'")) {
        const data = Buffer.from((await db.all("SELECT data FROM berkas WHERE id = ?", [id]))[0].data)
        try {
          k.decryptBytes(data) // sudah terenkripsi
        } catch {
          await db.run("UPDATE berkas SET data = ? WHERE id = ?", [k.encryptBytes(data), id])
        }
      }
      await db.run("UPDATE penerima_riwayat SET lama = '', baru = '' WHERE kolom = 'alamat'")
    },
  },
  {
    // Wilayah sebagai data sendiri (diisi dari berkas peta saat server mulai), SLS pada penerima, dan feature flag.
    v: 10,
    run: async (db) => {
      await db.run("CREATE TABLE IF NOT EXISTS wilayah (kode VARCHAR(20) PRIMARY KEY, tingkat TINYINT NOT NULL, nama VARCHAR(160) NOT NULL, induk VARCHAR(20) NOT NULL)")
      await addIndex(db, "i_wilayah_induk", "wilayah (induk)")
      await db.run("CREATE TABLE IF NOT EXISTS fitur (kode VARCHAR(40) PRIMARY KEY, aktif TINYINT NOT NULL, diubah VARCHAR(30) NOT NULL, oleh VARCHAR(120) NOT NULL)")
      await addCol(db, "penerima", "sls VARCHAR(20) NOT NULL DEFAULT ''")
    },
  },
  {
    // NIK terbaca, diminta pemilik data sebagai jaga-jaga bila NIK_KEY hilang. Siapa pun yang memegang database bisa membacanya.
    v: 11,
    run: async (db, k) => {
      if (!k) throw new Error("NIK_KEY wajib diisi untuk mengisi NIK terbaca (migrasi 11).")
      await addCol(db, "penerima", "nik_asli VARCHAR(16) NOT NULL DEFAULT ''")
      for (const r of await db.all("SELECT id, nik_enc FROM penerima WHERE nik_asli = ''")) await db.run("UPDATE penerima SET nik_asli = ? WHERE id = ?", [k.decrypt(String(r.nik_enc)), r.id])
    },
  },
  {
    // Persetujuan menampilkan nama di halaman publik (kosong = tidak setuju; isi = waktu persetujuan dicatat).
    v: 12,
    run: async (db) => {
      await addCol(db, "penerima", "setuju_publik VARCHAR(30) NOT NULL DEFAULT ''")
    },
  },
  {
    // Antrean foto KTP yang dibaca server di latar belakang. Foto dan hasil tersandi.
    v: 13,
    run: async (db) => {
      await db.run(`CREATE TABLE IF NOT EXISTS ktp_antrean (
        id VARCHAR(40) PRIMARY KEY, user_id VARCHAR(40) NOT NULL, jenis VARCHAR(12) NOT NULL, nama_berkas VARCHAR(160) NOT NULL, status VARCHAR(8) NOT NULL,
        hasil TEXT NOT NULL, galat VARCHAR(160) NOT NULL, foto LONGBLOB NOT NULL, gambar1 LONGBLOB NOT NULL, gambar2 LONGBLOB NOT NULL, durasi_ms INT NOT NULL, dibuat VARCHAR(30) NOT NULL)`)
      await addIndex(db, "i_antrean_user", "ktp_antrean (user_id)")
      await addIndex(db, "i_antrean_status", "ktp_antrean (status, dibuat)")
    },
  },
  {
    // Ekspor sebagian: baris terpilih, saringan, dan kolom pilihan (JSON; kosong = semua seperti sebelumnya).
    v: 14,
    run: async (db) => {
      await addCol(db, "ekspor", "saring TEXT")
    },
  },
  {
    // Verifikasi dua langkah: rahasia TOTP tersandi, calon rahasia saat mendaftar, dan langkah waktu terakhir (kode tak bisa dipakai ulang).
    v: 15,
    run: async (db) => {
      for (const c of ["totp VARCHAR(200) NOT NULL DEFAULT ''", "totp_calon VARCHAR(200) NOT NULL DEFAULT ''", "totp_pakai BIGINT NOT NULL DEFAULT 0"]) await addCol(db, "users", c)
    },
  },
  {
    // Persetujuan relawan atas penyimpanan datanya, dan penanda "bukan ganda" untuk menu Perlu diperiksa.
    v: 16,
    run: async (db) => {
      for (const c of ["setuju_data VARCHAR(30) NOT NULL DEFAULT ''", "mirip_ok CHAR(64) NOT NULL DEFAULT ''"]) await addCol(db, "penerima", c)
    },
  },
  {
    // Persetujuan terpisah untuk foto dan rincian beasiswa di halaman publik; persetujuan nama saja tidak mencakupnya.
    v: 17,
    run: async (db) => {
      await addCol(db, "penerima", "setuju_profil VARCHAR(30) NOT NULL DEFAULT ''")
    },
  },
  {
    // Gambar tampilan yang diunggah Superadmin (latar header halaman beasiswa). Bukan data pribadi, jadi tidak disandikan.
    v: 18,
    run: async (db) => {
      await db.run("CREATE TABLE IF NOT EXISTS tampilan (kunci VARCHAR(30) PRIMARY KEY, mime VARCHAR(40) NOT NULL, data LONGBLOB NOT NULL, diubah VARCHAR(30) NOT NULL)")
    },
  },
]

/** `nikKey` diperlukan oleh langkah penyandian. `sampai`: berhenti di versi itu (dipakai pemindah data sebelum menyalin baris lama). */
export async function migrate(db: Db, { nikKey, sampai = Infinity }: { nikKey?: string; sampai?: number } = {}) {
  const kunci = nikKey ? nikCrypto(nikKey) : undefined
  await db.run("CREATE TABLE IF NOT EXISTS schema_version (v INT PRIMARY KEY, applied_at VARCHAR(30) NOT NULL)")
  const cur = Number((await db.orm.select({ v: max(schemaVersion.v) }).from(schemaVersion))[0]?.v ?? 0)
  for (const s of STEPS)
    if (s.v > cur && s.v <= sampai) {
      await s.run(db, kunci)
      await db.run("INSERT INTO schema_version (v, applied_at) VALUES (?,?)", [s.v, now()])
    }
}
