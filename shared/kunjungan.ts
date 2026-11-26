import type { SosmedKind } from "./penerima.ts"

export const TUJUAN = ["Penyerahan beasiswa", "Silaturahmi", "Sosialisasi", "Survei", "Lainnya"] as const
/** Kotak kasar NTB: menolak koordinat nol/di luar daerah (salah baca GPS, salah ketik). */
export const NTB_BOX = { lat: [-9.5, -7.5], lng: [115.5, 119.5] } as const
export const inNtb = (lat: number, lng: number) => lat >= NTB_BOX.lat[0] && lat <= NTB_BOX.lat[1] && lng >= NTB_BOX.lng[0] && lng <= NTB_BOX.lng[1]
export const validTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

export type Sosmed = Partial<Record<SosmedKind, string>>
export type Kontak = { id: string; desa: string; nama: string; jabatan: string; hp: string; sosmed: Sosmed; diubah: string }
export type KontakInput = { desa: string; nama: string; jabatan: string; hp: string; sosmed: Sosmed }

export type Kunjungan = {
  id: string
  tanggal: string // yyyy-mm-dd
  mulai: string // HH:MM
  selesai: string // HH:MM atau ""
  lat: number
  lng: number
  desa: string
  kec: string
  kab: string
  tujuan: (typeof TUJUAN)[number]
  catatan: string
  tautan: string
  kontak: { id: string; nama: string; jabatan: string; hp: string } | null
  penerima: { id: string; nama: string }[]
  oleh: string
  oleh_id: string
  diubah: string
}
/** `kontak`: {id} = kontak yang sudah ada; objek isian = kontak baru (otomatis disimpan untuk desa itu); null = tanpa kontak. */
export type KunjunganInput = {
  tanggal: string
  mulai: string
  selesai: string
  lat: number
  lng: number
  desa: string
  tujuan: string
  catatan: string
  tautan: string
  penerima: string[]
  kontak: { id: string } | Omit<KontakInput, "desa"> | null
}
/** Ringkasan per desa untuk lapisan peta dan kartu wilayah. */
export type Ringkas = { desa: string; kunjungan: number; terakhir: string; penerima: number; kontak: number }
