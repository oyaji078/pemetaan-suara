// node shared/geo.check.ts   (memakai batas desa asli di public/geo)
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { labelPoint, pointInGeometry, type Geometry } from "./geo.ts"

type F = { properties: { code: string; name: string }; geometry: Geometry }
const read = (f: string) => (JSON.parse(readFileSync(new URL(`../public/geo/${f}`, import.meta.url), "utf8")) as { features: F[] }).features

// bentuk sederhana: persegi dengan lubang, dan huruf "C" (titik berat jatuh di luar)
const square: Geometry = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] }
assert.ok(pointInGeometry(1, 1, square) && !pointInGeometry(5, 5, square) && !pointInGeometry(11, 5, square)) // lubang bukan bagian wilayah
const C: Geometry = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 3], [3, 3], [3, 7], [10, 7], [10, 10], [0, 10], [0, 0]]] }
const [cx, cy] = labelPoint(C)
assert.ok(pointInGeometry(cx, cy, C), `titik tengah "C" harus di dalam (${cx},${cy})`)
assert.ok(pointInGeometry(...labelPoint(square), square))

// semua desa Kecamatan Selong: titik tengah berada di desanya sendiri dan di desa itu saja
const desa = read("adm4/ID5203070.geojson")
assert.equal(desa.length, 12)
for (const d of desa) {
  const [x, y] = labelPoint(d.geometry)
  assert.ok(pointInGeometry(x, y, d.geometry), d.properties.name)
  const hits = desa.filter((o) => pointInGeometry(x, y, o.geometry)).map((o) => o.properties.name)
  assert.ok(hits.includes(d.properties.name), `${d.properties.name} tidak memuat titik tengahnya sendiri`)
}

// kabupaten → kecamatan → desa dari satu koordinat (Pancor), dan titik di laut tidak cocok ke mana pun
const pancor = desa.find((d) => d.properties.code === "ID5203070009")!
const [px, py] = labelPoint(pancor.geometry)
const kab = read("adm2.geojson").filter((f) => pointInGeometry(px, py, f.geometry)).map((f) => f.properties.code)
assert.deepEqual(kab, ["ID5203"])
const kec = read("adm3/ID5203.geojson").filter((f) => pointInGeometry(px, py, f.geometry)).map((f) => f.properties.code)
assert.deepEqual(kec, ["ID5203070"])
assert.equal(read("adm2.geojson").filter((f) => pointInGeometry(115.0, -10.5, f.geometry)).length, 0)

// semua 117 kecamatan punya titik tengah di dalam wilayahnya
let n = 0
for (const kabFile of read("adm2.geojson")) for (const k of read(`adm3/${kabFile.properties.code}.geojson`)) {
  const [x, y] = labelPoint(k.geometry)
  assert.ok(pointInGeometry(x, y, k.geometry), k.properties.name)
  n++
}
assert.equal(n, 117)

console.log("OK — geometri (titik-dalam-poligon, titik tengah)")
