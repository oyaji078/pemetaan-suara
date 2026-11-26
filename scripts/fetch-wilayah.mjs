// Satu kali jalan: ambil batas kecamatan & desa/kelurahan TERBARU dari API Wilkerstat BPS publik, lalu tulis ulang
// public/geo/adm3/<kab>, adm4/<kec> dan desa-index.json. Mentah dicache di <cache-dir> (bisa dilanjutkan).
// Pakai: node scripts/fetch-wilayah.mjs <cache-dir> [periode]     (periode terbaru yang terbit: 2025_1)
// Setelah jalan: naikkan GEO_VERSION di src/data.ts dan jalankan scripts/build-nik-crosswalk.mjs lagi.
// shortcut: berurutan dengan jeda 400 ms (sopan ke server BPS); batas kabupaten (adm1/adm2) tidak diambil ulang.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const cache = process.argv[2]
const periode = process.argv[3] ?? "2025_1"
if (!cache) throw new Error("Pakai: node scripts/fetch-wilayah.mjs <cache-dir> [periode]")
mkdirSync(cache, { recursive: true })
mkdirSync("public/geo/adm3", { recursive: true })
mkdirSync("public/geo/adm4", { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// "KELAYU UTARA" -> "Kelayu Utara"; angka Romawi tetap kapital.
const title = (s) =>
  s.toLowerCase().replace(/(^|[\s'(-])(\p{L}+)/gu, (_, a, w) => a + (/^[ivx]{1,4}$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))

async function fetchLevel(level, kodeInduk) {
  const file = join(cache, `${level}_${kodeInduk}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const url = `https://sig.bps.go.id/api/v1/wilkerstat/child-regions/${level}/${periode}?kodeInduk=${kodeInduk}`
      const text = await (await fetch(url, { headers: { "User-Agent": "geo-fetch/1.0" } })).text()
      const json = JSON.parse(text) // XML/HTML galat -> throw -> ulang
      if (json.type !== "FeatureCollection") throw new Error("bukan FeatureCollection")
      writeFileSync(file, text)
      await sleep(400)
      return json
    } catch (e) {
      if (attempt === 4) throw new Error(`${level} ${kodeInduk}: ${e.message}`)
      await sleep(2000 * attempt)
    }
  }
}

// Douglas-Peucker: buang titik yang menyimpang kurang dari `tol` derajat (0.0001 ≈ 11 m) dari garis lurus.
function rdp(pts, tol) {
  const dist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
  }
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    let max = 0, at = -1
    for (let i = a + 1; i < b; i++) {
      const d = dist(pts[i], pts[a], pts[b])
      if (d > max) (max = d), (at = i)
    }
    if (max > tol) (keep[at] = 1), stack.push([a, at], [at, b])
  }
  return pts.filter((_, i) => keep[i])
}

// Buang titik kembar berurutan (banyak di data mentah), sederhanakan, dan buang cincin yang runtuh.
// shortcut: tiap poligon disederhanakan sendiri, jadi tepi bersama bisa meleset ≤ tol (tak terlihat); pakai topologi bila perlu.
const cleanRing = (ring, tol) => {
  const dedup = ring.filter((p, i) => i === 0 || p[0] !== ring[i - 1][0] || p[1] !== ring[i - 1][1])
  const simple = rdp(dedup, tol)
  return simple.length >= 4 ? simple : dedup // poligon sangat kecil: jangan sampai hilang
}
function cleanGeometry(g, tol) {
  const poly = (rings) => {
    const out = rings.map((r) => cleanRing(r, tol)).filter((r) => r.length >= 4)
    return out.length ? out : null
  }
  if (g.type === "Polygon") {
    const p = poly(g.coordinates)
    return p && { type: "Polygon", coordinates: p }
  }
  const ps = g.coordinates.map(poly).filter(Boolean)
  return ps.length ? { type: "MultiPolygon", coordinates: ps } : null
}

const oldIndex = existsSync("public/geo/desa-index.json") ? JSON.parse(readFileSync("public/geo/desa-index.json", "utf8")) : []
const kabs = JSON.parse(readFileSync("public/geo/adm2.geojson", "utf8")).features.map((f) => f.properties.code)

const index = []
const newKec = new Set()
for (const kab of kabs) {
  const kabName = title(JSON.parse(readFileSync("public/geo/adm2.geojson", "utf8")).features.find((f) => f.properties.code === kab).properties.name)
  const kecFc = await fetchLevel("kecamatan", kab.slice(2))
  const kecFeatures = []
  for (const f of kecFc.features) {
    const p = f.properties
    const kec = `ID${p.kdprov}${p.kdkab}${p.kdkec}`
    const geometry = cleanGeometry(f.geometry, 0.0002)
    if (!geometry || !kec.startsWith(kab)) continue
    newKec.add(kec)
    kecFeatures.push({ type: "Feature", properties: { code: kec, name: title(p.nmkec), parent: kab, level: 3 }, geometry })

    const desaFc = await fetchLevel("desa", kec.slice(2))
    const desaFeatures = []
    for (const d of desaFc.features) {
      const q = d.properties
      const code = `${kec}${q.kddesa}`
      const g = cleanGeometry(d.geometry, 0.00005)
      if (!g || !code.startsWith(kec) || desaFeatures.some((x) => x.properties.code === code)) continue
      desaFeatures.push({ type: "Feature", properties: { code, name: title(q.nmdesa), parent: kec, level: 4 }, geometry: g })
      index.push({ code, name: title(q.nmdesa), kec, kecName: title(p.nmkec), kab, kabName })
    }
    writeFileSync(`public/geo/adm4/${kec}.geojson`, JSON.stringify({ type: "FeatureCollection", features: desaFeatures }))
  }
  writeFileSync(`public/geo/adm3/${kab}.geojson`, JSON.stringify({ type: "FeatureCollection", features: kecFeatures }))
  console.log(kab, kabName, kecFeatures.length, "kecamatan")
}
index.sort((a, b) => a.code.localeCompare(b.code))
writeFileSync("public/geo/desa-index.json", JSON.stringify(index))

// berkas adm4 milik kecamatan yang sudah tidak ada: HANYA dilaporkan. Data peta tidak pernah dihapus otomatis;
// hapus sendiri (git rm) setelah memeriksa, lalu jalankan scripts/geo-manifest.mjs.
for (const f of readdirSync("public/geo/adm4"))
  if (!newKec.has(f.replace(".geojson", ""))) console.log("USANG (tidak dihapus):", f)

// laporan selisih kode lama -> baru
const was = new Map(oldIndex.map((d) => [d.code, d]))
const now = new Map(index.map((d) => [d.code, d]))
const added = index.filter((d) => !was.has(d.code))
const gone = oldIndex.filter((d) => !now.has(d.code))
const renamed = index.filter((d) => was.has(d.code) && was.get(d.code).name !== d.name)
console.log(`\ndesa: lama ${was.size}, baru ${now.size}; tambah ${added.length}, hilang ${gone.length}, ganti nama ${renamed.length}`)
for (const d of added.slice(0, 40)) console.log("  + ", d.code, d.name, `(Kec. ${d.kecName}, ${d.kabName})`)
for (const d of gone.slice(0, 40)) console.log("  - ", d.code, d.name, `(Kec. ${d.kecName}, ${d.kabName})`)
for (const d of renamed.slice(0, 40)) console.log("  ~ ", d.code, was.get(d.code).name, "->", d.name)
const noSls = index.filter((d) => !existsSync(`public/geo/adm5/${d.code}.geojson`))
console.log(`desa tanpa berkas SLS (adm5): ${noSls.length}`)
