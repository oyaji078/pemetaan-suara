import {
  bigint,
  char,
  customType,
  double,
  int,
  mysqlTable,
  primaryKey,
  text,
  tinyint,
  varchar,
} from "drizzle-orm/mysql-core"

const longBlob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "longblob",
})

export const tampilan = mysqlTable("tampilan", {
  kunci: varchar("kunci", { length: 30 }).primaryKey(),
  mime: varchar("mime", { length: 40 }).notNull(),
  data: longBlob("data").notNull(),
  diubah: varchar("diubah", { length: 30 }).notNull(),
})

export const users = mysqlTable("users", {
  id: varchar("id", { length: 40 }).primaryKey(),
  nama: varchar("nama", { length: 120 }).notNull(),
  username: varchar("username", { length: 60 }).notNull().unique(),
  passHash: varchar("pass_hash", { length: 255 }).notNull(),
  role: varchar("role", { length: 20 }).notNull(),
  scope: text("scope").notNull(),
  aktif: tinyint("aktif").notNull().default(1),
  mustChange: tinyint("must_change").notNull().default(0),
  lastLogin: varchar("last_login", { length: 30 }).notNull().default(""),
  failed: int("failed").notNull().default(0),
  lockedUntil: bigint("locked_until", { mode: "number" }).notNull().default(0),
  createdBy: varchar("created_by", { length: 40 }).notNull().default(""),
  expiresAt: varchar("expires_at", { length: 10 }).notNull().default(""),
  hp: varchar("hp", { length: 120 }).notNull().default(""), // tersandi
  catatan: varchar("catatan", { length: 255 }).notNull().default(""),
  izinTambah: varchar("izin_tambah", { length: 600 }).notNull().default("[]"),
  izinCabut: varchar("izin_cabut", { length: 600 }).notNull().default("[]"),
  totp: varchar("totp", { length: 200 }).notNull().default(""), // tersandi; kosong = dua langkah tidak aktif
  totpCalon: varchar("totp_calon", { length: 200 }).notNull().default(""),
  totpPakai: bigint("totp_pakai", { mode: "number" }).notNull().default(0),
})

export const sessions = mysqlTable("sessions", {
  tokenHash: char("token_hash", { length: 64 }).primaryKey(),
  userId: varchar("user_id", { length: 40 }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull().default(0),
  lastSeen: bigint("last_seen", { mode: "number" }).notNull().default(0),
  ua: varchar("ua", { length: 200 }).notNull().default(""),
  ip: varchar("ip", { length: 60 }).notNull().default(""),
})

export const penerima = mysqlTable("penerima", {
  id: varchar("id", { length: 40 }).primaryKey(),
  nikEnc: text("nik_enc").notNull(),
  nikAsli: varchar("nik_asli", { length: 16 }).notNull().default(""), // terbaca di database (jaga-jaga kunci hilang); dibuang saat baris dibaca
  setujuPublik: varchar("setuju_publik", { length: 30 }).notNull().default(""),
  setujuProfil: varchar("setuju_profil", { length: 30 }).notNull().default(""),
  setujuData: varchar("setuju_data", { length: 30 }).notNull().default(""),
  miripOk: char("mirip_ok", { length: 64 }).notNull().default(""), // kelompok mirip yang sudah dinyatakan bukan ganda
  nikHash: char("nik_hash", { length: 64 }).notNull().unique(),
  nikMask: varchar("nik_mask", { length: 20 }).notNull(),
  nama: varchar("nama", { length: 120 }).notNull(),
  jk: char("jk", { length: 1 }).notNull(),
  tglLahir: varchar("tgl_lahir", { length: 100 }).notNull(), // tersandi (juga alamat, hp, hpWali, email, lat, lng)
  alamat: text("alamat").notNull(),
  rt: varchar("rt", { length: 5 }).notNull(),
  rw: varchar("rw", { length: 5 }).notNull(),
  desa: varchar("desa", { length: 20 }).notNull(),
  kec: varchar("kec", { length: 20 }).notNull(),
  kab: varchar("kab", { length: 10 }).notNull(),
  sekolah: varchar("sekolah", { length: 120 }).notNull(),
  jenjang: varchar("jenjang", { length: 10 }).notNull(),
  kelas: varchar("kelas", { length: 20 }).notNull(),
  program: varchar("program", { length: 80 }).notNull(),
  tahun: int("tahun"),
  status: varchar("status", { length: 12 }).notNull(),
  hp: varchar("hp", { length: 120 }).notNull(),
  wali: varchar("wali", { length: 120 }).notNull(),
  sosmed: text("sosmed").notNull(),
  catatan: text("catatan").notNull(),
  sumber: varchar("sumber", { length: 10 }).notNull(),
  verifikasi: varchar("verifikasi", { length: 10 }).notNull(),
  dibuatOleh: varchar("dibuat_oleh", { length: 40 }).notNull(),
  dibuatNama: varchar("dibuat_nama", { length: 120 }).notNull(),
  updatedAt: varchar("updated_at", { length: 30 }).notNull(),
  jenis: varchar("jenis", { length: 12 }).notNull().default("beasiswa"),
  kkEnc: varchar("kk_enc", { length: 500 }).notNull().default(""),
  kkMask: varchar("kk_mask", { length: 20 }).notNull().default(""),
  tempat: varchar("tempat", { length: 80 }).notNull().default(""),
  dusun: varchar("dusun", { length: 80 }).notNull().default(""),
  email: varchar("email", { length: 700 }).notNull().default(""),
  nisn: varchar("nisn", { length: 20 }).notNull().default(""),
  jurusan: varchar("jurusan", { length: 80 }).notNull().default(""),
  nominal: bigint("nominal", { mode: "number" }),
  mulai: char("mulai", { length: 10 }).notNull().default(""),
  selesai: char("selesai", { length: 10 }).notNull().default(""),
  alasan: varchar("alasan", { length: 255 }).notNull().default(""),
  hubungan: varchar("hubungan", { length: 40 }).notNull().default(""),
  hpWali: varchar("hp_wali", { length: 120 }).notNull().default(""),
  kerjaWali: varchar("kerja_wali", { length: 80 }).notNull().default(""),
  kondisi: varchar("kondisi", { length: 80 }).notNull().default(""),
  lat: varchar("lat", { length: 100 }),
  lng: varchar("lng", { length: 100 }),
  lahirSidik: char("lahir_sidik", { length: 64 }).notNull().default(""),
  lengkap: int("lengkap").notNull().default(0),
  catatanVerif: varchar("catatan_verif", { length: 255 }).notNull().default(""),
  deletedAt: varchar("deleted_at", { length: 30 }).notNull().default(""),
  deletedBy: varchar("deleted_by", { length: 40 }).notNull().default(""),
  createdAt: varchar("created_at", { length: 30 }).notNull().default(""),
  asal: varchar("asal", { length: 255 }).notNull().default(""),
  sls: varchar("sls", { length: 20 }).notNull().default(""),
})

export const wilayah = mysqlTable("wilayah", {
  kode: varchar("kode", { length: 20 }).primaryKey(),
  tingkat: tinyint("tingkat").notNull(), // 2 kabupaten/kota, 3 kecamatan, 4 desa/kelurahan, 5 SLS
  nama: varchar("nama", { length: 160 }).notNull(),
  induk: varchar("induk", { length: 20 }).notNull(),
})

export const fitur = mysqlTable("fitur", {
  kode: varchar("kode", { length: 40 }).primaryKey(),
  aktif: tinyint("aktif").notNull(),
  diubah: varchar("diubah", { length: 30 }).notNull(),
  oleh: varchar("oleh", { length: 120 }).notNull(),
})

export const kontakWilayah = mysqlTable("kontak_wilayah", {
  id: varchar("id", { length: 40 }).primaryKey(),
  desa: varchar("desa", { length: 20 }).notNull(),
  nama: varchar("nama", { length: 120 }).notNull(),
  jabatan: varchar("jabatan", { length: 80 }).notNull(),
  hp: varchar("hp", { length: 120 }).notNull(), // tersandi
  sosmed: text("sosmed").notNull(),
  dibuatOleh: varchar("dibuat_oleh", { length: 40 }).notNull(),
  updatedAt: varchar("updated_at", { length: 30 }).notNull(),
})

export const kunjungan = mysqlTable("kunjungan", {
  id: varchar("id", { length: 40 }).primaryKey(),
  tanggal: char("tanggal", { length: 10 }).notNull(),
  mulai: char("mulai", { length: 5 }).notNull(),
  selesai: char("selesai", { length: 5 }).notNull(),
  lat: double("lat").notNull(),
  lng: double("lng").notNull(),
  desa: varchar("desa", { length: 20 }).notNull(),
  kec: varchar("kec", { length: 20 }).notNull(),
  kab: varchar("kab", { length: 10 }).notNull(),
  tujuan: varchar("tujuan", { length: 30 }).notNull(),
  catatan: text("catatan").notNull(),
  tautan: varchar("tautan", { length: 300 }).notNull(),
  kontakId: varchar("kontak_id", { length: 40 }).notNull(),
  dibuatOleh: varchar("dibuat_oleh", { length: 40 }).notNull(),
  dibuatNama: varchar("dibuat_nama", { length: 120 }).notNull(),
  updatedAt: varchar("updated_at", { length: 30 }).notNull(),
})

export const kunjunganPenerima = mysqlTable("kunjungan_penerima", {
  kunjunganId: varchar("kunjungan_id", { length: 40 }).notNull(),
  penerimaId: varchar("penerima_id", { length: 40 }).notNull(),
}, (table) => [primaryKey({ columns: [table.kunjunganId, table.penerimaId] })])

export const formatImpor = mysqlTable("format_impor", {
  id: char("id", { length: 32 }).primaryKey(),
  userId: varchar("user_id", { length: 40 }).notNull(),
  nama: varchar("nama", { length: 80 }).notNull(),
  mapping: text("mapping").notNull(),
  updatedAt: varchar("updated_at", { length: 30 }).notNull(),
})

export const auditLog = mysqlTable("audit_log", {
  id: varchar("id", { length: 40 }).primaryKey(),
  ts: varchar("ts", { length: 30 }).notNull(),
  userId: varchar("user_id", { length: 40 }).notNull(),
  userNama: varchar("user_nama", { length: 120 }).notNull(),
  role: varchar("role", { length: 20 }).notNull(),
  aksi: varchar("aksi", { length: 40 }).notNull(),
  targetJenis: varchar("target_jenis", { length: 20 }).notNull(),
  targetId: varchar("target_id", { length: 40 }).notNull(),
  wilayah: varchar("wilayah", { length: 20 }).notNull(),
  detail: text("detail").notNull(),
  ip: varchar("ip", { length: 60 }).notNull(),
  ua: varchar("ua", { length: 200 }).notNull(),
})

export const penerimaRiwayat = mysqlTable("penerima_riwayat", {
  id: varchar("id", { length: 40 }).primaryKey(),
  penerimaId: varchar("penerima_id", { length: 40 }).notNull(),
  ts: varchar("ts", { length: 30 }).notNull(),
  userId: varchar("user_id", { length: 40 }).notNull(),
  userNama: varchar("user_nama", { length: 120 }).notNull(),
  kolom: varchar("kolom", { length: 30 }).notNull(),
  lama: varchar("lama", { length: 255 }).notNull(),
  baru: varchar("baru", { length: 255 }).notNull(),
})

export const programBeasiswa = mysqlTable("program_beasiswa", {
  id: varchar("id", { length: 40 }).primaryKey(),
  nama: varchar("nama", { length: 80 }).notNull(),
  tahun: int("tahun"),
  nominal: bigint("nominal", { mode: "number" }),
  kuota: int("kuota"),
  aktif: tinyint("aktif").notNull().default(1),
  updatedAt: varchar("updated_at", { length: 30 }).notNull(),
})

export const ktpAntrean = mysqlTable("ktp_antrean", {
  id: varchar("id", { length: 40 }).primaryKey(),
  userId: varchar("user_id", { length: 40 }).notNull(),
  jenis: varchar("jenis", { length: 12 }).notNull(),
  namaBerkas: varchar("nama_berkas", { length: 160 }).notNull(),
  status: varchar("status", { length: 8 }).notNull(), // antre | proses | siap | gagal
  hasil: text("hasil").notNull(), // JSON tersandi
  galat: varchar("galat", { length: 160 }).notNull(),
  foto: longBlob("foto").notNull(), // tersandi, juga dua gambar bantu di bawah
  gambar1: longBlob("gambar1").notNull(),
  gambar2: longBlob("gambar2").notNull(),
  durasiMs: int("durasi_ms").notNull(),
  dibuat: varchar("dibuat", { length: 30 }).notNull(),
})

export const berkas = mysqlTable("berkas", {
  id: varchar("id", { length: 40 }).primaryKey(),
  penerimaId: varchar("penerima_id", { length: 40 }).notNull(),
  jenis: varchar("jenis", { length: 12 }).notNull(),
  namaAsli: varchar("nama_asli", { length: 100 }).notNull(),
  mime: varchar("mime", { length: 40 }).notNull(),
  bytes: int("bytes").notNull(),
  sha256: char("sha256", { length: 64 }).notNull(),
  data: longBlob("data").notNull(),
  dibuatOleh: varchar("dibuat_oleh", { length: 40 }).notNull(),
  dibuatPada: varchar("dibuat_pada", { length: 30 }).notNull(),
})

export const ekspor = mysqlTable("ekspor", {
  saring: text("saring"), // JSON `Saring`, kosong = semua baris dalam wilayah
  id: varchar("id", { length: 40 }).primaryKey(),
  nomor: varchar("nomor", { length: 20 }).notNull(),
  pemohonId: varchar("pemohon_id", { length: 40 }).notNull(),
  pemohonNama: varchar("pemohon_nama", { length: 120 }).notNull(),
  pemohonRole: varchar("pemohon_role", { length: 20 }).notNull(),
  wilayah: text("wilayah").notNull(),
  jenis: varchar("jenis", { length: 12 }).notNull(),
  pii: tinyint("pii").notNull(),
  alasan: varchar("alasan", { length: 255 }).notNull(),
  baris: int("baris").notNull(),
  dibuat: varchar("dibuat", { length: 30 }).notNull(),
  status: varchar("status", { length: 14 }).notNull(),
  penyetujuNama: varchar("penyetuju_nama", { length: 120 }).notNull(),
  diputuskan: varchar("diputuskan", { length: 30 }).notNull(),
  kedaluwarsa: varchar("kedaluwarsa", { length: 30 }).notNull(),
  unduhan: int("unduhan").notNull(),
  catatan: varchar("catatan", { length: 255 }).notNull(),
})

export const schemaVersion = mysqlTable("schema_version", {
  v: int("v").primaryKey(),
  appliedAt: varchar("applied_at", { length: 30 }).notNull(),
})
