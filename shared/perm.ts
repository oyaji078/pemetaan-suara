// IZIN & WILAYAH — satu-satunya tempat aturan siapa boleh apa. Dipakai frontend (menyembunyikan tombol)
// dan server (yang sebenarnya menolak). Jangan pernah mengandalkan frontend saja.
export type Role = "superadmin" | "admin" | "koor_kec" | "koor_desa" | "pengamat" | "pimpinan"
export const ROLES: Role[] = ["superadmin", "admin", "koor_kec", "koor_desa", "pengamat", "pimpinan"]
export const ROLE_LABEL: Record<Role, string> = {
  superadmin: "Superadmin",
  admin: "Admin Kabupaten/Kota",
  koor_kec: "Koordinator Kecamatan",
  koor_desa: "Koordinator Desa",
  pengamat: "Pengamat",
  pimpinan: "Pimpinan",
}

export type Izin =
  | "tulis" // buat/ubah penerima, kunjungan, kontak
  | "verifikasi" // mengelola data buatan pengguna lain di wilayahnya (mis. ubah/hapus kunjungan orang lain); tidak ada lagi persetujuan data
  | "hapus" // hapus ke Sampah
  | "nik.buka" // tampilkan NIK utuh (selalu tercatat)
  | "berkas.sensitif" // lihat foto KTP/KK/dokumen (selalu tercatat)
  | "akun.kelola" // buat/ubah/reset akun di bawahnya
  | "log.lihat" // log aktivitas wilayahnya
  | "ekspor.langsung"
  | "ekspor.ajukan"
  | "ekspor.setujui"
  | "ekspor.pii" // kolom NIK/KK/HP/alamat lengkap di ekspor
  | "laporan.lihat" // laporan bergrafik di wilayahnya (angka saja)
  | "pengaturan" // pengaturan global
export const IZIN_LABEL: Record<Izin, string> = {
  tulis: "Menginput penerima, kunjungan, kontak",
  verifikasi: "Mengelola data pengguna lain di wilayahnya",
  hapus: "Menghapus ke Sampah",
  "nik.buka": "Menampilkan NIK utuh",
  "berkas.sensitif": "Melihat foto KTP/KK/dokumen",
  "akun.kelola": "Mengelola akun di bawahnya",
  "log.lihat": "Melihat log aktivitas wilayah",
  "ekspor.langsung": "Mengunduh data langsung",
  "ekspor.ajukan": "Mengajukan unduhan data",
  "ekspor.setujui": "Menyetujui unduhan data",
  "ekspor.pii": "Unduhan memuat NIK/KK/HP utuh",
  "laporan.lihat": "Melihat laporan",
  pengaturan: "Pengaturan global",
}
export const ALL_IZIN = Object.keys(IZIN_LABEL) as Izin[]

// "sendiri": untuk koor_desa, nik.buka dan berkas.sensitif hanya berlaku pada data yang ia buat (dicek di route).
const DEFAULT: Record<Role, Izin[]> = {
  superadmin: ALL_IZIN,
  admin: ["tulis", "verifikasi", "hapus", "nik.buka", "berkas.sensitif", "akun.kelola", "log.lihat", "ekspor.ajukan", "ekspor.setujui", "laporan.lihat"],
  koor_kec: ["tulis", "verifikasi", "hapus", "nik.buka", "berkas.sensitif", "akun.kelola", "log.lihat", "ekspor.ajukan", "laporan.lihat"],
  koor_desa: ["tulis", "nik.buka", "berkas.sensitif", "ekspor.ajukan"],
  pengamat: [],
  pimpinan: ["laporan.lihat"], // server menolak rute lain untuk peran ini (server/app.ts)
}

export type User = {
  id: string
  nama: string
  username: string
  role: Role
  /** Kode wilayah setingkat peran: admin = kab (ID5203), koor_kec = kecamatan, koor_desa = desa, pengamat = apa pun. Superadmin: kosong = semua. */
  scope: string[]
  aktif: boolean
  hp: string
  /** yyyy-mm-dd; kosong = tanpa batas */
  expires_at: string
  must_change: boolean
  last_login: string
  izin_tambah: Izin[]
  izin_cabut: Izin[]
  /** terkunci karena salah sandi berulang (hanya diisi server saat daftar akun) */
  terkunci?: boolean
}

type Pelaku = Pick<User, "role"> & Partial<Pick<User, "izin_tambah" | "izin_cabut">>

/** Apakah `u` punya izin ini (bawaan peran, ditambah/dikurangi izin per akun). Superadmin selalu punya semuanya. */
export function can(u: Pelaku, izin: Izin) {
  if (u.role === "superadmin") return true
  if (u.izin_cabut?.includes(izin)) return false
  return DEFAULT[u.role].includes(izin) || !!u.izin_tambah?.includes(izin)
}

/** Kode wilayah: ID+4 digit = kabupaten (6 karakter), +3 = kecamatan (9), +3 = desa (12). */
export const levelOf = (code: string) => (code.length === 6 ? "kab" : code.length === 9 ? "kec" : code.length === 12 ? "desa" : null)
const SCOPE_LEN: Record<Role, number[]> = { superadmin: [], admin: [6], koor_kec: [9], koor_desa: [12], pengamat: [6, 9, 12], pimpinan: [6, 9, 12] }
/** Panjang kode scope sesuai peran (superadmin: tak ada scope). */
export const scopeOk = (role: Role, scope: string[]) =>
  role === "superadmin" ? scope.length === 0 : scope.length > 0 && scope.every((c) => SCOPE_LEN[role].includes(c.length) && /^ID\d+$/.test(c))

/** Wilayah = awalan kode, untuk semua tingkat: kode desa yang diawali kode kabupaten/kecamatan/dirinya sendiri. */
export const inScope = (user: Pick<User, "role" | "scope">, code: string) => user.role === "superadmin" || user.scope.some((s) => code.startsWith(s))

export const rolesCreatableBy = (actor: Pick<User, "role">): Role[] =>
  actor.role === "superadmin" ? ["admin", "koor_kec", "koor_desa", "pengamat", "pimpinan"] : actor.role === "admin" ? ["koor_kec", "koor_desa", "pengamat", "pimpinan"] : actor.role === "koor_kec" ? ["koor_desa"] : []

/** Boleh membuat/mengubah/mereset/menonaktifkan akun `target`? Tingkatnya lebih rendah dan seluruh wilayahnya dicakup wilayah actor. */
export function canManage(actor: User | Pick<User, "id" | "role" | "scope">, target: Pick<User, "id" | "role" | "scope">) {
  if (actor.id === target.id) return false // tidak ada yang mengelola dirinya sendiri
  if (!rolesCreatableBy(actor).includes(target.role)) return false
  return actor.role === "superadmin" || target.scope.every((c) => actor.scope.some((s) => c.startsWith(s)))
}

/** Izin yang boleh ditambahkan/dicabut `actor` pada akun bawahannya: hanya yang ia sendiri punya. */
export const grantable = (actor: Pelaku) => ALL_IZIN.filter((i) => can(actor, i))

/** Rute yang boleh dipanggil Pimpinan; selain ini ditolak, apa pun izin tambahannya. */
export const bolehPimpinan = (path: string) => /^\/api\/(bootstrap|login|logout|sandi|sesi|2fa|laporan|publik)(\/|$)/.test(path)
