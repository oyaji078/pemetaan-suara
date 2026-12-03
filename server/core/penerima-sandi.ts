// Kolom data pribadi pada baris penerima: disandikan saat ditulis, dibuka saat dibaca. Dipakai hanya oleh repo.
import type { NikCrypto } from "./nikcrypto.ts"
import type { penerima } from "./schema.ts"

type Tersimpan = typeof penerima.$inferSelect
/** Bentuk yang dipakai aturan aplikasi: teks asli, koordinat berupa angka. */
export type BarisPenerima = Omit<Tersimpan, "lat" | "lng" | "nikAsli"> & { lat: number | null; lng: number | null }
export type IsiPenerima = Omit<typeof penerima.$inferInsert, "lat" | "lng" | "lahirSidik" | "nikAsli"> & { lat?: number | null; lng?: number | null }

const TEKS = ["alamat", "hp", "hpWali", "email", "tglLahir"] as const
const ANGKA = ["lat", "lng"] as const

export function segelPenerima(k: NikCrypto, isi: Partial<IsiPenerima>) {
  const out: Record<string, unknown> = { ...isi }
  for (const f of TEKS) if (isi[f] !== undefined) out[f] = k.segel(isi[f])
  for (const f of ANGKA) if (isi[f] !== undefined) out[f] = isi[f] === null ? null : k.segel(String(isi[f]))
  if (isi.tglLahir !== undefined) out.lahirSidik = k.sidik(isi.tglLahir)
  if (isi.nikEnc !== undefined) out.nikAsli = k.decrypt(isi.nikEnc)
  return out as Partial<typeof penerima.$inferInsert>
}

export function bukaPenerima<T extends object>(k: NikCrypto, r: T) {
  const out = { ...r } as Record<string, unknown>
  delete out.nikAsli // tidak boleh sampai ke aturan, API, atau unduhan
  for (const f of TEKS) if (typeof out[f] === "string") out[f] = k.buka(out[f] as string)
  for (const f of ANGKA) if (typeof out[f] === "string") out[f] = Number(k.buka(out[f] as string))
  return out as Omit<T, "lat" | "lng"> & { lat: number | null; lng: number | null }
}
