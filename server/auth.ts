import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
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
