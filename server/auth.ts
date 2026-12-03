import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>

export async function hashPassword(pw: string) {
  const salt = randomBytes(16)
  return `s1$${salt.toString("hex")}$${(await scryptAsync(pw, salt, 32)).toString("hex")}`
}

export async function verifyPassword(pw: string, stored: string) {
  const [v, salt, hash] = stored.split("$")
  if (v !== "s1" || !salt || !hash) return false
  const got = await scryptAsync(pw, Buffer.from(salt, "hex"), 32)
  const want = Buffer.from(hash, "hex")
  return got.length === want.length && timingSafeEqual(got, want)
}

export const newToken = () => randomBytes(32).toString("base64url")
// Hanya hash token yang disimpan, jadi bocornya database tidak membocorkan sesi aktif.
export const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex")

// ---- Verifikasi dua langkah: TOTP (RFC 6238, SHA-1, 6 angka, 30 detik), cocok dengan aplikasi autentikator umum ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
export function base32(b: Buffer) {
  const bit = [...b].map((x) => x.toString(2).padStart(8, "0")).join("")
  return (bit.match(/.{1,5}/g) ?? []).map((g) => B32[parseInt(g.padEnd(5, "0"), 2)]).join("")
}
const dariBase32 = (s: string) => Buffer.from(([...s].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("").match(/.{8}/g) ?? []).map((g) => parseInt(g, 2)))
export const rahasiaTotp = () => base32(randomBytes(20))

export function totp(rahasia: string, langkah: number) {
  const pencacah = Buffer.alloc(8)
  pencacah.writeBigUInt64BE(BigInt(langkah))
  const h = createHmac("sha1", dariBase32(rahasia)).update(pencacah).digest()
  const awal = h[h.length - 1] & 15
  return String((h.readUInt32BE(awal) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}
/** Langkah waktu yang cocok (toleransi satu langkah ke belakang/depan), atau 0 bila salah. */
export function cekTotp(rahasia: string, kode: string, kini = Date.now()) {
  const l = Math.floor(kini / 30_000)
  return [l - 1, l, l + 1].find((x) => totp(rahasia, x) === kode) ?? 0
}
