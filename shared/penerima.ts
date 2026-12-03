// Aturan data penerima beasiswa yang dipakai bersama frontend (pratinjau) dan server (yang menentukan).
/** Satu register orang: penerima beasiswa dan pendukung (relawan = pendukung). Isian sekolah/program hanya untuk beasiswa. */
export const JENIS = ["beasiswa", "pendukung"] as const
export type Jenis = (typeof JENIS)[number]
export const JENIS_LABEL: Record<Jenis, string> = { beasiswa: "Penerima beasiswa", pendukung: "Relawan" }
export const isJenis = (v: unknown): v is Jenis => (JENIS as readonly unknown[]).includes(v)
/** Masukan lama "relawan" dianggap pendukung. Bukan jenis dikenal = null. */
export const toJenis = (v: unknown): Jenis | null => (v === "relawan" ? "pendukung" : isJenis(v) ? v : null)

export const JENJANG = ["SD", "SMP", "SMA", "SMK", "Kuliah"] as const
export const STATUS = ["aktif", "lulus", "berhenti", "ditunda"] as const
export const STATUS_LABEL: Record<(typeof STATUS)[number], string> = { aktif: "Aktif", lulus: "Lulus", berhenti: "Berhenti", ditunda: "Ditunda" }
export const KONDISI = ["yatim", "piatu", "dhuafa", "disabilitas"] as const
export const KONDISI_LABEL: Record<(typeof KONDISI)[number], string> = { yatim: "Yatim", piatu: "Piatu", dhuafa: "Dhuafa", disabilitas: "Disabilitas" }

/** Nomor KK: 16 digit. Kosong = belum diisi. */
export function normalizeKk(raw: string): { kk: string } | { error: string } {
  const s = raw.replace(/\s/g, "")
  if (!s) return { kk: "" }
  return /^\d{16}$/.test(s) ? { kk: s } : { error: "Nomor KK harus 16 digit angka." }
}

/** Tanggal yyyy-mm-dd yang benar-benar ada. Kosong = belum diisi. */
export function normalizeTanggal(raw: string): { tgl: string } | { error: string } {
  if (!raw) return { tgl: "" }
  const d = new Date(raw + "T00:00:00Z")
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw ? { tgl: raw } : { error: "Tanggal tidak valid." }
}

/**
 * Kelengkapan isian (0–100) dan daftar yang masih kosong. Hanya isian pendukung yang dihitung; NIK, nama, desa wajib jadi tidak ikut.
 * Beasiswa punya isian lebih banyak daripada pendukung.
 */
export function kelengkapan(p: Partial<Record<string, unknown>>, jenis: Jenis): { persen: number; kurang: string[] } {
  const umum: [string, string][] = [["kk", "No. KK"], ["alamat", "Alamat"], ["rt", "RT"], ["rw", "RW"], ["hp", "No. HP"]]
  const beasiswa: [string, string][] = [["sekolah", "Sekolah"], ["jenjang", "Jenjang"], ["kelas", "Kelas"], ["program", "Program"], ["tahun", "Tahun"], ["wali", "Nama wali"], ["hpWali", "HP wali"]]
  const daftar = jenis === "beasiswa" ? [...umum, ...beasiswa] : umum
  const kurang = daftar.filter(([k]) => p[k] === undefined || p[k] === null || p[k] === "").map(([, label]) => label)
  return { persen: Math.round(((daftar.length - kurang.length) * 100) / daftar.length), kurang }
}

/** "+62 812-3456-789" / "62812…" / "0812…" -> "0812…"; kosong -> "". Galat bila bukan nomor Indonesia. */
export function normalizeHp(raw: string): { hp: string } | { error: string } {
  const s = raw.trim().replace(/[\s.-]/g, "").replace(/^\+?62/, "0")
  if (!s) return { hp: "" }
  return /^0\d{8,13}$/.test(s) ? { hp: s } : { error: "Nomor HP tidak valid (contoh 081234567890)." }
}

const HOST = { instagram: "instagram.com", facebook: "facebook.com", tiktok: "tiktok.com" } as const
export type SosmedKind = keyof typeof HOST
export const SOSMED_LABEL: Record<SosmedKind, string> = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" }

/**
 * Akun (`@nama`, `nama`) atau tautan -> URL https penuh. Kosong -> "".
 * Tautan hanya diterima bila http(s) dan hostnya milik platform itu, supaya `javascript:` dan situs lain tak lolos
 * (hasilnya dirender sebagai <a href>).
 */
export function normalizeSosmed(kind: SosmedKind, raw: string): { url: string } | { error: string } {
  const s = raw.trim()
  const bad = { error: `${SOSMED_LABEL[kind]}: akun atau tautan tidak valid.` }
  if (!s) return { url: "" }
  const host = HOST[kind]
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    try {
      const u = new URL(s)
      const ok = (u.protocol === "https:" || u.protocol === "http:") && (u.hostname === host || u.hostname.endsWith("." + host))
      return ok ? { url: u.href } : bad
    } catch {
      return bad
    }
  }
  const handle = s.replace(/^@/, "").replace(/\/+$/, "")
  if (!/^[A-Za-z0-9._]{1,40}$/.test(handle)) return bad
  return { url: kind === "tiktok" ? `https://www.tiktok.com/@${handle}` : `https://www.${host}/${handle}` }
}

/** 0812••••7890 — untuk peran tanpa hak melihat nomor utuh. */
export const maskHp = (hp: string) => (hp.length > 6 ? hp.slice(0, 4) + "•".repeat(hp.length - 8) + hp.slice(-4) : hp)

export type Penerima = {
  id: string
  nik: string // tersamar di daftar; utuh hanya di GET /api/penerima/:id
  nama: string
  jk: "L" | "P"
  lahir: string
  alamat: string
  rt: string
  rw: string
  desa: string
  sls: string // kode SLS/RT-dusun (boleh kosong)
  setujuPublik: boolean // nama boleh tampil di halaman beasiswa publik (disetujui orang tua/wali untuk anak)
  setujuProfil: boolean // foto dan rincian beasiswa juga boleh tampil (hanya berlaku bila nama boleh tampil)
  setujuData: string // relawan setuju datanya disimpan: waktu persetujuan dicatat, kosong = belum
  kec: string
  kab: string
  sekolah: string
  jenjang: string
  kelas: string
  program: string
  tahun: number | null
  status: (typeof STATUS)[number]
  hp: string
  wali: string
  sosmed: Partial<Record<SosmedKind, string>>
  catatan: string
  sumber: "manual" | "scan" | "excel"
  /** Tidak ada verifikasi: semua data langsung sah (selalu "ok"). Dipertahankan agar klien lama tidak rusak. */
  verifikasi: "ok"
  kk: string // tersamar
  tempat: string
  dusun: string
  email: string
  nisn: string
  jurusan: string
  nominal: number | null
  mulai: string
  selesai: string
  alasan: string // alasan status (mis. ditunda/berhenti)
  hubungan: string
  hpWali: string
  kerjaWali: string
  kondisi: (typeof KONDISI)[number][]
  lat: number | null
  lng: number | null
  lengkap: number // % kelengkapan
  kurang: string[]
  /** Di Sampah (dihapus, bisa dipulihkan). */
  terhapus: boolean
  /** Id foto profil (kosong = belum ada). Disajikan lewat /api/berkas/:id. */
  foto: string
  /** Kiriman dari akun wilayah lain untuk wilayah Anda (biru). */
  masuk: boolean
  oleh: string
  diubah: string
  /** Milik wilayah lain (diunggah pengguna ini): tampil oranye, baca-saja, tidak dihitung sebagai pekerjaannya. */
  luar: boolean
  jenis: Jenis
}

/** Menu "Perlu diperiksa": jumlah belum lengkap per jenis, dan kelompok yang mungkin satu orang yang sama. */
export type Periksa = { belumLengkap: Record<Jenis, number>; totalGanda: number; ganda: { jenis: Jenis; rows: Penerima[] }[] }

/** Yang dikirim form. jk, tgl lahir, kecamatan, kabupaten dihitung server dari NIK dan desa. */
export type PenerimaInput = Pick<Penerima, "nama" | "alamat" | "rt" | "rw" | "desa" | "sekolah" | "jenjang" | "kelas" | "program" | "status" | "hp" | "wali" | "catatan"> & Partial<Pick<Penerima, "setujuPublik" | "setujuProfil" | "sls" | "tempat" | "dusun" | "email" | "nisn" | "jurusan" | "mulai" | "selesai" | "alasan" | "hubungan" | "hpWali" | "kerjaWali" | "kondisi" | "lat" | "lng" | "nominal">> & {
  nik: string
  kk?: string // kosong/tidak dikirim = tidak diubah
  setujuData?: boolean // tidak dikirim = tidak diubah
  tahun: number | null
  sosmed: Partial<Record<SosmedKind, string>>
  sumber?: Penerima["sumber"]
  jenis?: Jenis // bawaan beasiswa
}
