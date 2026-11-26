// Pemeriksaan kesehatan data peta (public/geo): jumlah, hubungan induk-anak, kecocokan dengan desa-index.json, dan
// titik tengah tiap wilayah berada di dalam induknya. Hanya MEMBACA; tidak mengubah/menghapus apa pun.
// Pakai: node scripts/check-geo.mjs [--strict]   (--strict: keluar dengan kode 1 bila ada masalah)
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { labelPoint, pointInGeometry } from "../shared/geo.ts"

const read = (f) => JSON.parse(readFileSync(`public/geo/${f}`, "utf8"))
const problems = []
const warn = (m) => problems.push(m)

const index = read("desa-index.json")
const byDesa = new Map(index.map((d) => [d.code, d]))
if (byDesa.size !== index.length) warn("desa-index.json: ada kode desa ganda")

const prov = read("adm1.geojson").features
const kabs = read("adm2.geojson").features
if (prov.length !== 1) warn(`adm1: ${prov.length} fitur (seharusnya 1)`)

let kecCount = 0, desaCount = 0, outsideKab = 0, outsideKec = 0, badGeom = 0
const seenDesa = new Set()
for (const kab of kabs) {
  const kcode = kab.properties.code
  if (!existsSync(`public/geo/adm3/${kcode}.geojson`)) { warn(`adm3/${kcode}.geojson hilang`); continue }
  for (const kec of read(`adm3/${kcode}.geojson`).features) {
    kecCount++
    const p = kec.properties
    if (p.parent !== kcode) warn(`kecamatan ${p.code}: induk ${p.parent}, seharusnya ${kcode}`)
    if (!["Polygon", "MultiPolygon"].includes(kec.geometry?.type)) (badGeom++, warn(`kecamatan ${p.code}: geometri bukan poligon`))
    const [kx, ky] = labelPoint(kec.geometry)
    if (!pointInGeometry(kx, ky, kab.geometry)) (outsideKab++, warn(`kecamatan ${p.code} ${p.name}: titik tengahnya di luar poligon kabupaten ${kab.properties.name} (adm2 lebih tua/kasar?)`))
    if (!existsSync(`public/geo/adm4/${p.code}.geojson`)) { warn(`adm4/${p.code}.geojson hilang`); continue }
    for (const desa of read(`adm4/${p.code}.geojson`).features) {
      desaCount++
      const d = desa.properties
      seenDesa.add(d.code)
      if (d.parent !== p.code) warn(`desa ${d.code}: induk ${d.parent}, seharusnya ${p.code}`)
      if (!byDesa.has(d.code)) warn(`desa ${d.code} ${d.name}: ada di adm4 tetapi tidak di desa-index.json`)
      if (!["Polygon", "MultiPolygon"].includes(desa.geometry?.type)) (badGeom++, warn(`desa ${d.code}: geometri bukan poligon`))
      const [x, y] = labelPoint(desa.geometry)
      if (!pointInGeometry(x, y, desa.geometry)) warn(`desa ${d.code}: titik tengah di luar poligonnya sendiri`)
      if (!pointInGeometry(x, y, kec.geometry)) (outsideKec++, warn(`desa ${d.code} ${d.name}: titik tengah di luar poligon kecamatan ${p.name}`))
    }
  }
}
for (const d of index) if (!seenDesa.has(d.code)) warn(`desa ${d.code} ${d.name}: ada di desa-index.json tetapi tidak punya poligon di adm4`)

// SLS (RT/RW/dusun): bukan kesalahan bila kosong, tetapi dilaporkan sebagai celah data
const slsFiles = new Set(readdirSync("public/geo/adm5").map((f) => f.replace(".geojson", "")))
const noSls = index.filter((d) => !slsFiles.has(d.code))
const orphanSls = [...slsFiles].filter((c) => !byDesa.has(c))
for (const c of orphanSls) warn(`adm5/${c}.geojson: desanya tidak ada di desa-index.json (usang)`)

// manifest: tidak ada berkas hilang, berubah, atau tak tercatat
if (existsSync("public/geo/MANIFEST.json")) {
  const { createHash } = await import("node:crypto")
  const { statSync } = await import("node:fs")
  const manifest = JSON.parse(readFileSync("public/geo/MANIFEST.json", "utf8")).files
  const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(`${dir}/${f}`).isDirectory() ? walk(`${dir}/${f}`) : [`${dir}/${f}`]))
  const onDisk = new Set(walk("public/geo").map((f) => f.slice("public/geo/".length)).filter((f) => f !== "MANIFEST.json"))
  for (const [f, m] of Object.entries(manifest)) {
    if (!onDisk.has(f)) warn(`MANIFEST: ${f} HILANG dari disk`)
    else if (createHash("sha256").update(readFileSync(`public/geo/${f}`)).digest("hex") !== m.sha256) warn(`MANIFEST: ${f} berubah dari yang tercatat (jalankan scripts/geo-manifest.mjs bila disengaja)`)
  }
  for (const f of onDisk) if (!manifest[f]) warn(`MANIFEST: ${f} belum tercatat (jalankan scripts/geo-manifest.mjs)`)
} else warn("MANIFEST.json belum ada: jalankan node scripts/geo-manifest.mjs")

console.log(`kabupaten ${kabs.length} · kecamatan ${kecCount} · desa/kelurahan ${desaCount} (indeks ${index.length}) · SLS ${slsFiles.size - orphanSls.length}/${index.length} desa`)
console.log(`di luar induk: kecamatan→kabupaten ${outsideKab}, desa→kecamatan ${outsideKec}; geometri rusak ${badGeom}`)
console.log(`desa tanpa batas RT/RW (SLS): ${noSls.length}`)
const perKab = {}
for (const d of noSls) (perKab[d.kabName] ??= []).push(d.name)
for (const [k, v] of Object.entries(perKab)) console.log(`  ${k}: ${v.length} — ${v.slice(0, 6).join(", ")}${v.length > 6 ? ", …" : ""}`)
if (problems.length) {
  console.log(`\nMASALAH (${problems.length}):`)
  for (const m of problems.slice(0, 40)) console.log("  -", m)
  if (problems.length > 40) console.log(`  … dan ${problems.length - 40} lainnya`)
  if (process.argv.includes("--strict")) process.exit(1)
} else console.log("\nOK — hubungan induk-anak dan geometri konsisten")
