// Saluran "Hubungi admin". Isiannya diketik di panel lalu dirender sebagai <a href> untuk siapa saja,
// jadi tautannya selalu disusun di sini dan hanya bentuk yang dikenal yang lolos.
import { normalizeHp, normalizeSosmed } from "./penerima.ts"

export const SALURAN = {
  wa: { nama: "WhatsApp", contoh: "081234567890" },
  telepon: { nama: "Telepon", contoh: "081234567890" },
  instagram: { nama: "Instagram", contoh: "@namaakun" },
  facebook: { nama: "Facebook", contoh: "namahalaman" },
  tiktok: { nama: "TikTok", contoh: "@namaakun" },
  telegram: { nama: "Telegram", contoh: "@namaakun" },
  email: { nama: "Email", contoh: "admin@contoh.id" },
  tautan: { nama: "Tautan lain", contoh: "https://contoh.id/kontak" },
} as const
export type JenisSaluran = keyof typeof SALURAN
export type Saluran = { jenis: JenisSaluran; isi: string; label: string }
export type TautanSaluran = { jenis: JenisSaluran; nama: string; url: string }
export const MAKS_SALURAN = 8
export const isJenisSaluran = (v: unknown): v is JenisSaluran => typeof v === "string" && Object.hasOwn(SALURAN, v)

export function tautanSaluran(jenis: JenisSaluran, isi: string): { url: string } | { error: string } {
  const s = isi.trim()
  const salah = { error: `${SALURAN[jenis].nama}: isian tidak valid (contoh ${SALURAN[jenis].contoh}).` }
  if (!s || s.length > 200) return salah
  if (jenis === "wa" || jenis === "telepon") {
    const r = normalizeHp(s)
    if ("error" in r || !r.hp) return salah
    const antarbangsa = "62" + r.hp.slice(1)
    return { url: jenis === "wa" ? `https://wa.me/${antarbangsa}` : `tel:+${antarbangsa}` }
  }
  if (jenis === "instagram" || jenis === "facebook" || jenis === "tiktok") {
    const r = normalizeSosmed(jenis, s)
    return "error" in r || !r.url ? salah : r
  }
  if (jenis === "telegram") {
    const nama = s.replace(/^(https:\/\/t\.me\/|@)/, "")
    return /^[A-Za-z0-9_]{5,32}$/.test(nama) ? { url: `https://t.me/${nama}` } : salah
  }
  // tanpa ? & # %: alamat email tidak boleh menyelipkan subjek atau isi pesan ke tautan mailto
  if (jenis === "email") return /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(s) ? { url: `mailto:${s}` } : salah
  try {
    const u = new URL(s)
    return u.protocol === "https:" && !u.username && !u.password ? { url: u.href } : salah
  } catch {
    return salah
  }
}
