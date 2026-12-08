import assert from "node:assert/strict"
import { isJenisSaluran, tautanSaluran, type JenisSaluran } from "./kontak-admin.ts"

const url = (j: JenisSaluran, s: string) => {
  const r = tautanSaluran(j, s)
  return "url" in r ? r.url : null
}

assert.equal(url("wa", "0812-3456-7890"), "https://wa.me/6281234567890")
assert.equal(url("wa", "+62 812 3456 7890"), "https://wa.me/6281234567890")
assert.equal(url("telepon", "081234567890"), "tel:+6281234567890")
assert.equal(url("instagram", "@jejak.suara"), "https://www.instagram.com/jejak.suara")
assert.equal(url("telegram", "@jejaksuara"), "https://t.me/jejaksuara")
assert.equal(url("email", "admin@contoh.id"), "mailto:admin@contoh.id")
assert.equal(url("tautan", "https://contoh.id/kontak"), "https://contoh.id/kontak")

// yang harus ditolak: skema berbahaya, situs lain, isi tambahan, kosong
for (const [j, s] of [
  ["tautan", "javascript:alert(1)"],
  ["tautan", "data:text/html,x"],
  ["tautan", "http://contoh.id"],
  ["tautan", "https://orang:sandi@contoh.id"],
  ["instagram", "https://contoh.id/x"],
  ["facebook", "javascript:alert(1)"],
  ["telegram", "ab/../c"],
  ["email", "a@b.id?body=halo"],
  ["wa", "halo"],
  ["wa", ""],
] as [JenisSaluran, string][])
  assert.equal(url(j, s), null, `${j}: ${s}`)

assert.ok(isJenisSaluran("wa") && !isJenisSaluran("toString") && !isJenisSaluran(1))
console.log("OK — tautan hubungi admin")
