// Satu kali jalan: ambil batas SLS (RT/RW/dusun/lingkungan) BPS per desa dari peta Wilkerstat publik
// dan tulis ke public/geo/adm5/<kodeDesa>.geojson. Hasil mentah dicache di folder arg ke-1 (bisa dilanjutkan).
// Pakai: node scripts/fetch-sls.mjs <cache-dir> [periode]
// shortcut: berurutan dengan jeda 400 ms (sopan ke server BPS); upgrade bila perlu paralel.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const cache = process.argv[2]
const periode = process.argv[3] ?? "2025_1"
if (!cache) throw new Error("Pakai: node scripts/fetch-sls.mjs <cache-dir> [periode]")
mkdirSync(cache, { recursive: true })
mkdirSync("public/geo/adm5", { recursive: true })

const desa = JSON.parse(readFileSync("public/geo/desa-index.json", "utf8"))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const report = { ok: 0, empty: 0, failed: [], total: 0, sls: 0 }

async function fetchDesa(code) {
  const file = join(cache, `${code}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const url = `https://sig.bps.go.id/api/v1/wilkerstat/child-regions/sls/${periode}?kodeInduk=${code.slice(2)}`
      const res = await fetch(url, { headers: { "User-Agent": "geo-fetch/1.0" } })
      const text = await res.text()
      const json = JSON.parse(text) // XML/HTML error → throws → retry
      if (json.type !== "FeatureCollection") throw new Error("bukan FeatureCollection")
      writeFileSync(file, text)
      await sleep(400)
      return json
    } catch (e) {
      if (attempt === 4) throw e
      await sleep(2000 * attempt)
    }
  }
}

for (const d of desa) {
  // --missing: lewati desa yang berkas SLS-nya sudah ada (dipakai setelah fetch-wilayah.mjs)
  if (process.argv[4] === "--missing" && existsSync(`public/geo/adm5/${d.code}.geojson`)) continue
  report.total++
  try {
    const fc = await fetchDesa(d.code)
    const seen = new Set()
    const features = []
    for (const f of fc.features) {
      const p = f.properties
      const code = `ID${p.kdprov}${p.kdkab}${p.kdkec}${p.kddesa}${p.kdsls}`
      if (!code.startsWith(d.code) || seen.has(code)) continue // lewati milik desa lain / ganda
      seen.add(code)
      features.push({
        type: "Feature",
        properties: { code, name: p.nmsls, parent: d.code, level: 5 },
        geometry: f.geometry,
      })
    }
    if (!features.length) report.empty++
    else {
      report.ok++
      report.sls += features.length
      writeFileSync(`public/geo/adm5/${d.code}.geojson`, JSON.stringify({ type: "FeatureCollection", features }))
    }
  } catch (e) {
    report.failed.push(`${d.code}: ${e.message}`)
  }
  if (report.total % 50 === 0) console.log(`${report.total}/${desa.length}`, JSON.stringify({ ...report, failed: report.failed.length }))
}
console.log(JSON.stringify(report, null, 1))
