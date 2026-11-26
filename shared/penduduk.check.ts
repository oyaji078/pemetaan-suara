// node shared/penduduk.check.ts   (menjaga salah ketik; angkanya sendiri berasal dari tabel BPS di penduduk.json)
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import data from "./penduduk.json" with { type: "json" }

const rows = Object.entries(data.kab)
assert.equal(rows.length, 10)
// jumlah kabupaten/kota = total NTB seperti tertulis di tabel BPS (SP2020 persis; proyeksi toleransi pembulatan ribuan)
assert.equal(rows.reduce((n, [, r]) => n + r.sp2020, 0), data.totalNtb.sp2020)
assert.ok(Math.abs(rows.reduce((n, [, r]) => n + r.proy2025, 0) - data.totalNtb.proy2025) <= 300, "jumlah proyeksi menyimpang dari total BPS")
// kode kabupaten sama dengan yang dipakai peta, dan semuanya tumbuh dari 2020 ke 2025 dalam batas wajar
const kabInMap = new Set((JSON.parse(readFileSync(new URL("../public/geo/desa-index.json", import.meta.url), "utf8")) as { kab: string }[]).map((d) => d.kab))
for (const [kode, r] of rows) {
  assert.ok(kabInMap.has(kode), kode)
  const growth = r.proy2025 / r.sp2020
  assert.ok(growth > 1 && growth < 1.1, `${r.nama}: pertumbuhan 2020→2025 tidak wajar (${growth})`)
  assert.equal(r.proy2025 % 100, 0) // satu desimal dalam ribuan
}
assert.equal(new Set(rows.map(([, r]) => r.nama)).size, 10)

console.log("OK — data penduduk BPS")
