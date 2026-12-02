// Daftar fitur yang bisa dinyalakan/dimatikan Superadmin. Statusnya di tabel `fitur`; server yang menegakkan, tombol hanya disembunyikan.
export const FITUR = [
  { kode: "scan_ktp", nama: "Pindai KTP", ket: "Membaca foto KTP (di perangkat maupun lewat Claude) dan menyimpan hasilnya.", bawaan: true },
  { kode: "impor_excel", nama: "Impor dari Excel", ket: "Memasukkan banyak data dari berkas Excel atau CSV beserta templat kolomnya.", bawaan: true },
] as const
export type KodeFitur = (typeof FITUR)[number]["kode"]
export type StatusFitur = Record<KodeFitur, boolean>
