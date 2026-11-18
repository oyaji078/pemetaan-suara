// Sekali jalan (bukan bagian build): memotong batas wilayah Nusa Tenggara Barat dari
// shapefile "Indonesia - Subnational Administrative Boundaries" (COD-AB, sumber BPS 2020,
// lisensi CC BY-IGO) yang diunduh dari https://data.humdata.org/dataset/cod-ab-idn
//
// Pemakaian:
//   node scripts/extract-ntb.mjs <folder berisi idn_admin1..4.shp/.dbf/.shx/.prj>
//
// Hasil di public/geo/ (properti seragam { code, name, parent, level }, `code` = pcode BPS):
//   adm1.geojson            provinsi
//   adm2.geojson            semua kabupaten/kota
//   adm3/<kab>.geojson      kecamatan per kabupaten/kota
//   adm4/<kec>.geojson      desa/kelurahan per kecamatan
//   desa-index.json         daftar desa/kelurahan tanpa geometri (untuk halaman admin)
// Dipecah per induk supaya peta hanya mengunduh yang sedang dilihat.
import { execSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"

const src = process.argv[2]
if (!src) throw new Error("Berikan folder shapefile sebagai argumen.")

for (const dir of ["adm3", "adm4"]) {
  rmSync(`public/geo/${dir}`, { recursive: true, force: true })
  mkdirSync(`public/geo/${dir}`, { recursive: true })
}
rmSync("public/geo/adm3.geojson", { force: true })

const PROVINCE = "ID52"
const mapshaper = (n, commands) =>
  execSync(
    [`npx -y -p mapshaper mapshaper-xl 8gb "${src}/idn_admin${n}.shp"`, `-filter "adm1_pcode == '${PROVINCE}'"`, ...commands].join(" "),
    { stdio: "inherit" },
  )
const props = (n, parent) =>
  `-each "code=adm${n}_pcode, name=adm${n}_name, parent=${parent}, level=${n}"`
// precision 0.0001 ≈ 11 m (cukup untuk tingkat kecamatan ke atas); desa 0.00001 ≈ 1 m
const geojson = (out, precision) => `-o ${out} format=geojson precision=${precision}`

// [tingkat, toleransi penyederhanaan garis dalam meter]
console.log("\n== Tingkat 1")
mapshaper(1, [`-simplify interval=200 keep-shapes`, props(1, "adm0_pcode"), `-filter-fields code,name,parent,level`, geojson("public/geo/adm1.geojson", 0.0001)])

console.log("\n== Tingkat 2")
mapshaper(2, [`-simplify interval=100 keep-shapes`, props(2, "adm1_pcode"), `-filter-fields code,name,parent,level`, geojson("public/geo/adm2.geojson", 0.0001)])

console.log("\n== Tingkat 3 (per kabupaten/kota)")
mapshaper(3, [
  `-simplify interval=40 keep-shapes`,
  props(3, "adm2_pcode"),
  `-filter-fields code,name,parent,level -split parent`,
  `-o public/geo/adm3/ format=geojson extension=geojson precision=0.0001`,
])

console.log("\n== Tingkat 4 (per kecamatan)")
mapshaper(4, [
  `-simplify interval=15 keep-shapes`,
  props(4, "adm3_pcode"),
  `-each "kec=adm3_pcode, kecName=adm3_name, kab=adm2_pcode, kabName=adm2_name"`,
  `-o public/geo/desa-index.json format=json`, // atribut saja, tanpa geometri; dirampingkan di bawah
  `-filter-fields code,name,parent,level -split parent`,
  `-o public/geo/adm4/ format=geojson extension=geojson precision=0.00001`,
])

const keep = ["code", "name", "kec", "kecName", "kab", "kabName"]
const index = JSON.parse(readFileSync("public/geo/desa-index.json", "utf8")).map((row) =>
  Object.fromEntries(keep.map((k) => [k, row[k]])),
)
index.sort((a, b) => a.code.localeCompare(b.code))
writeFileSync("public/geo/desa-index.json", JSON.stringify(index))
console.log(`desa-index.json: ${index.length} desa/kelurahan`)
