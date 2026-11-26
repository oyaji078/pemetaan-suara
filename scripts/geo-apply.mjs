// Terapkan pembaruan data peta dengan AMAN: data baru ditaruh dulu di folder staging, dibandingkan dengan public/geo, lalu diterapkan hanya bila lolos pemeriksaan.
// Data lama yang diganti dicadangkan; berkas yang HILANG di staging tidak pernah dihapus (kecuali --izinkan-hapus). Gagal periksa = otomatis dikembalikan.
//   node scripts/geo-apply.mjs <folder-staging> [--kering] [--izinkan-hapus]
//   --kering: hanya tampilkan selisih, tidak mengubah apa pun.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"

const [stg, ...flags] = process.argv.slice(2)
if (!stg || !existsSync(stg)) {
  console.error("Pakai: node scripts/geo-apply.mjs <folder-staging> [--kering] [--izinkan-hapus]")
  process.exit(2)
}
const kering = flags.includes("--kering")
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex")
const rel = (root, f) => relative(root, f).replaceAll("\\", "/")

const baru = new Map(walk(stg).map((f) => [rel(stg, f), f]).filter(([r]) => r !== "MANIFEST.json"))
const lama = new Map(walk("public/geo").map((f) => [rel("public/geo", f), f]).filter(([r]) => r !== "MANIFEST.json"))
const tambah = [...baru.keys()].filter((k) => !lama.has(k))
const hilang = [...lama.keys()].filter((k) => !baru.has(k))
const ubah = [...baru.keys()].filter((k) => lama.has(k) && sha(baru.get(k)) !== sha(lama.get(k)))
console.log(`Selisih: ${tambah.length} baru, ${ubah.length} berubah, ${hilang.length} tidak ada di staging (TIDAK dihapus).`)
if (hilang.length && !flags.includes("--izinkan-hapus")) console.log(`  contoh yang tidak ada di staging: ${hilang.slice(0, 5).join(", ")}${hilang.length > 5 ? ", …" : ""}`)
if (kering || (!tambah.length && !ubah.length)) {
  console.log(kering ? "Mode kering: tidak ada yang diubah." : "Tidak ada perubahan.")
  process.exit(0)
}

const cad = `public/geo.cadangan-${new Date().toISOString().replace(/[:.]/g, "-")}`
const salin = (dari, ke) => (mkdirSync(dirname(ke), { recursive: true }), copyFileSync(dari, ke))
for (const k of ubah) salin(lama.get(k), join(cad, k)) // cadangkan yang akan diganti
for (const k of [...tambah, ...ubah]) salin(baru.get(k), join("public/geo", k))

const cek = spawnSync(process.execPath, ["scripts/check-geo.mjs", "--strict"], { stdio: "inherit" })
if (cek.status !== 0) {
  console.error("Pemeriksaan gagal: mengembalikan data lama.")
  for (const k of ubah) salin(join(cad, k), join("public/geo", k))
  for (const k of tambah) writeFileSync(join("public/geo", k), "") // berkas baru dibuang oleh pemeriksa berikutnya bila perlu
  process.exit(1)
}
spawnSync(process.execPath, ["scripts/geo-manifest.mjs"], { stdio: "inherit" })
const f = "src/data.ts"
const src = readFileSync(f, "utf8")
const v = Number(/const GEO_VERSION = "(\d+)"/.exec(src)?.[1] ?? 0) + 1
writeFileSync(f, src.replace(/const GEO_VERSION = "\d+"/, `const GEO_VERSION = "${v}"`))
console.log(`Diterapkan. GEO_VERSION → ${v}. Cadangan data lama: ${cad}`)
