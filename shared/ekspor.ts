// Kolom yang bisa diunduh. Dipakai server (yang menegakkan) dan Bank Data (pilihan kolom).
export const KOLOM_UMUM = ["Nama", "Jenis kelamin", "Desa/kelurahan", "Kecamatan", "Kabupaten/kota", "Sekolah", "Jenjang", "Program", "Tahun", "Status", "Kelengkapan (%)"]
export const KOLOM_PRIBADI = ["NIK", "No. KK", "Tanggal lahir", "No. HP", "Alamat", "RT", "RW", "Nama wali", "HP wali"]
/** Hanya ikut bila diminta. */
export const UMUM_TAMBAHAN = ["SLS", "Kelas", "NISN/NIM", "Jurusan", "Nominal", "Diinput oleh", "Tanggal input", "Persetujuan data"]
export const PRIBADI_TAMBAHAN = ["Tempat lahir", "Dusun", "Email", "Catatan"]
const KHUSUS_BEASISWA = ["Sekolah", "Jenjang", "Program", "Tahun", "Status", "Nama wali", "HP wali", "Kelas", "NISN/NIM", "Jurusan", "Nominal"]
const KHUSUS_RELAWAN = ["Persetujuan data"]
export const berlakuUntuk = (jenis: string, kolom: string[]) => kolom.filter((k) => !(jenis === "beasiswa" ? KHUSUS_RELAWAN : KHUSUS_BEASISWA).includes(k))

export const KUNCI_SARING = ["kab", "kec", "desa", "jenjang", "status", "q"] as const
export type Saring = { ids?: string[]; filter?: Partial<Record<(typeof KUNCI_SARING)[number], string>>; kolom?: string[] }
export const MAKS_PILIH = 2000
