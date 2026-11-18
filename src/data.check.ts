// Cek cepat konsistensi statistik: node src/data.check.ts
import assert from "node:assert/strict"
import { statsFor, statusOf } from "./data.ts"
import { getState } from "./store.ts"

const villages = Object.keys(getState().votes)
const sum = (pick: (code: string) => number) => villages.reduce((n, code) => n + pick(code), 0)

const selong = statsFor("ID5203070")!
assert.equal(villages.length, 12)
assert.equal(selong.kk, 36420) // total KK yang sejak awal ditampilkan proyek
assert.equal(selong.kk, sum((c) => statsFor(c)!.kk)) // kecamatan = jumlah kelurahannya
assert.equal(selong.votes, sum((c) => statsFor(c)!.votes))

// Induk tidak menambah apa pun di luar anak-anaknya (tidak ada penjumlahan ganda).
assert.deepEqual(statsFor("ID5203"), selong)
assert.deepEqual(statsFor("ID52"), selong)
assert.deepEqual(statsFor(""), selong)

// Wilayah tanpa data → null, bukan nol.
assert.equal(statsFor("ID5203090"), null)
assert.equal(statsFor("ID5271"), null)

assert.equal(statusOf(34), "prioritas")
assert.equal(statusOf(35), "potensial")
assert.equal(statusOf(50), "kuat")

console.log(`OK — Selong: ${selong.kk} KK, ${selong.votes} suara, ${selong.percent}%`)
