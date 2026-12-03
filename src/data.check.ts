// Cek cepat konsistensi statistik: node src/data.check.ts
import assert from "node:assert/strict"
import { statsFor, statusOf } from "./data.ts"
import { hydrate } from "./store.ts"

// Tiga kelurahan di Selong (ID5203070) dan satu desa di kecamatan lain (ID5203090).
hydrate({
  ID5203070001: 12,
  ID5203070002: 6,
  ID5203070003: 1,
  ID5203090001: 3,
})
const selong = statsFor("ID5203070")!
assert.equal(selong.total, 19)
assert.equal(selong.count, 3)
assert.equal(selong.total, ["ID5203070001", "ID5203070002", "ID5203070003"].reduce((n, c) => n + statsFor(c)!.total, 0)) // kecamatan = jumlah kelurahannya

// Skala relatif: yang terbanyak di antara saudaranya = 100, lainnya sebanding.
assert.equal(statsFor("ID5203070001")!.percent, 100)
assert.equal(statsFor("ID5203070002")!.percent, 50) // 6 dari 12
assert.equal(statsFor("ID5203070003")!.percent, 8) // 1 dari 12
assert.equal(statsFor("ID5203070")!.percent, 100) // 19 vs 3 di kecamatan lain
assert.equal(statsFor("ID5203090")!.percent, 16) // 3 dari 19

// Induk menjumlahkan anak, tanpa penjumlahan ganda.
assert.equal(statsFor("ID5203")!.total, 22)
assert.deepEqual(statsFor("ID52"), statsFor(""))

// Wilayah tanpa data → null, bukan nol.
assert.equal(statsFor("ID5271"), null)
assert.equal(statsFor("ID5203070001123"), null) // SLS: data hanya per desa

assert.equal(statusOf(34), "prioritas")
assert.equal(statusOf(35), "potensial")
assert.equal(statusOf(50), "kuat")

// SLS: warna dibandingkan dengan SLS lain di desa yang sama, dan tidak menambah hitungan desa
hydrate({ ID5203070009: 10 }, { ID52030700090001: 6, ID52030700090002: 3 })
assert.deepEqual(statsFor("ID52030700090001"), { total: 6, count: 1, percent: 100 })
assert.deepEqual(statsFor("ID52030700090002"), { total: 3, count: 1, percent: 50 })
assert.equal(statsFor("ID52030700090003"), null)
assert.equal(statsFor("ID5203070009")?.total, 10)

hydrate({}) // tanpa data sama sekali
assert.equal(statsFor(""), null)

console.log(`OK — Selong: ${selong.total} pendukung`)
