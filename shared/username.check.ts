// node shared/username.check.ts
import assert from "node:assert/strict"
import { randomInt } from "node:crypto"
import { WORD_COUNT, checkPassword, makePassword, slug, strength, usernameFor } from "./username.ts"

assert.equal(slug("Khusus Kota Selong"), "khusus-kota-selong")
assert.equal(slug("  Hu'U  "), "hu-u")
assert.equal(slug("Müller É"), "muller-e")

assert.equal(usernameFor("koor_desa", "Pancor", new Set()), "desa.pancor")
assert.equal(usernameFor("koor_kec", "Selong", new Set()), "kec.selong")
assert.equal(usernameFor("admin", "Lombok Timur", new Set()), "admin.lombok-timur")
// bentrok → akhiran angka, berurutan
const taken = new Set(["desa.pancor", "desa.pancor.2"])
assert.equal(usernameFor("koor_desa", "Pancor", taken), "desa.pancor.3")
assert.equal(usernameFor("koor_desa", "!!!", new Set()), "desa.akun") // nama tanpa huruf tetap menghasilkan username sah
// username selalu lolos aturan server /^[a-z0-9._-]{3,60}$/
for (const n of ["Pancor", "Dasan Agung Baru", "Oi Fo O", "Tolo' Oi", "Labuhan Mapin"]) assert.match(usernameFor("koor_desa", n, new Set()), /^[a-z0-9._-]{3,60}$/)

// sandi awal: kata-1234, lolos aturan sandi, dan cukup beragam
assert.ok(WORD_COUNT >= 140, `daftar kata terlalu pendek: ${WORD_COUNT}`)
const seen = new Set<string>()
for (let i = 0; i < 500; i++) {
  const p = makePassword((n) => randomInt(n))
  assert.match(p, /^[a-z]{3,8}-\d{4}$/)
  assert.equal(checkPassword(p, "desa.pancor"), null)
  seen.add(p)
}
assert.ok(seen.size > 450, `sandi acak terlalu sering sama (${seen.size}/500)`)

// aturan sandi
assert.match(checkPassword("pendek1")!, /minimal 8/)
assert.match(checkPassword("semuahuruf")!, /huruf dan angka/)
assert.match(checkPassword("12345678")!, /umum/)
assert.match(checkPassword("Admin123", "admin")!, /nama pengguna/) // memuat username
assert.equal(checkPassword("kuda-4821", "desa.pancor"), null)
assert.ok(strength("abc") <= 1 && strength("Kuda-Biru-4821!") >= 3)

console.log("OK — username dan sandi")
