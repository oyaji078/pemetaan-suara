// node server/auth.check.ts
import assert from "node:assert/strict"
import { base32, cekTotp, rahasiaTotp, totp } from "./auth.ts"

// Vektor uji RFC 6238 (SHA-1), 6 angka terakhir.
const rfc = base32(Buffer.from("12345678901234567890"))
assert.equal(rfc, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
for (const [detik, kode] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) assert.equal(totp(rfc, Math.floor(detik / 30)), kode)
const s = rahasiaTotp()
assert.match(s, /^[A-Z2-7]{32}$/)
const kini = 1_700_000_000_000
const l = Math.floor(kini / 30_000)
assert.equal(cekTotp(s, totp(s, l), kini), l)
assert.equal(cekTotp(s, totp(s, l - 1), kini), l - 1)
assert.equal(cekTotp(s, totp(s, l - 3), kini), 0)
assert.equal(cekTotp(s, "", kini), 0)
console.log("OK — TOTP")
