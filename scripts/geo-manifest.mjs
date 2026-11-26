// Tulis public/geo/MANIFEST.json: ukuran + sha256 tiap berkas peta. Jalankan SETELAH sengaja memperbarui data peta
// (dan setelah memeriksa laporannya); `node scripts/check-geo.mjs` lalu memastikan tidak ada berkas hilang/berubah diam-diam.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const root = "public/geo"
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))
const files = {}
for (const f of walk(root).sort()) {
  const rel = relative(root, f).replaceAll("\\", "/")
  if (rel === "MANIFEST.json") continue
  const buf = readFileSync(f)
  files[rel] = { bytes: buf.length, sha256: createHash("sha256").update(buf).digest("hex") }
}
const count = (p) => Object.keys(files).filter((k) => k.startsWith(p)).length
writeFileSync(
  `${root}/MANIFEST.json`,
  JSON.stringify({ dibuat: new Date().toISOString().slice(0, 10), jumlah: { adm3: count("adm3/"), adm4: count("adm4/"), adm5: count("adm5/"), total: Object.keys(files).length }, files }, null, 0) + "\n",
)
console.log(`MANIFEST.json: ${Object.keys(files).length} berkas (adm3 ${count("adm3/")}, adm4 ${count("adm4/")}, adm5 ${count("adm5/")})`)
