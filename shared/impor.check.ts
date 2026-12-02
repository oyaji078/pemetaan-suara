// node shared/impor.check.ts   (data di bawah sintetis, bukan data orang)
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { autoMap, detectHeaderRow, jenjangOf, matchTemplate, normalizeRow, templateOf, toRecords, type Cell, type FieldKey } from "./impor.ts"
import type { DesaLite } from "./ktp.ts"

const desa = JSON.parse(readFileSync(new URL("../public/geo/desa-index.json", import.meta.url), "utf8")) as DesaLite[]
const today = new Date(2026, 10, 26)
const PANCOR = "ID5203070009"
const fields = (g: { field: string }[]) => g.map((x) => x.field)

// --- Format A: judul rapi ---
const A: Cell[][] = [
  ["No", "Nama Lengkap", "NIK", "Jenis Kelamin", "Alamat", "RT/RW", "Desa/Kelurahan", "Kecamatan", "Asal Sekolah", "Jenjang", "No. HP", "Instagram"],
  [1, "BUDI SANTOSO", "5203071506950001", "L", "Jl. Mawar 1", "004/002", "Pancor", "Selong", "SMAN 1 Selong", "SMA", "081234567890", "@budi.s"],
  [2, "ANI LESTARI", "5203075506960002", "P", "Dusun Baru", "001/003", "Sekarteja", "Selong", "SMPN 2 Selong", "SMP", "081298765432", ""],
]
assert.equal(detectHeaderRow(A), 0)
assert.deepEqual(fields(autoMap(A[0], A.slice(1), desa)), ["", "nama", "nik", "", "alamat", "rtrw", "desa", "kec", "sekolah", "jenjang", "hp", "instagram"])

// --- Format B: dua baris judul di atas, singkatan, kolom RT dan RW terpisah, urutan acak, NIK ilmiah ---
const B: Cell[][] = [
  ["DAFTAR PENERIMA BEASISWA TAHUN 2026", "", "", ""],
  ["Dinas Pendidikan", "", "", ""],
  ["KEC", "KEL", "NO KTP", "NAMA SISWA", "SEKOLAH", "KELAS", "RT", "RW", "TELP", "KETERANGAN", "TEMPAT/TGL LAHIR"],
  ["Selong", "Pancor", "5203071506950001", "budi santoso", "SMK Negeri 1", "XI", "4", "2", 81234567890, "yatim", "Selong, 15-06-1995"],
]
assert.equal(detectHeaderRow(B), 2) // melompati judul dokumen yang hanya satu sel
assert.deepEqual(fields(autoMap(B[2], B.slice(3), desa)), ["kec", "desa", "nik", "nama", "sekolah", "kelas", "rt", "rw", "hp", "catatan", ""])

// --- Format C: judul tak berguna → ditebak dari isi kolom, termasuk nama (karena kolom NIK ketemu) ---
const C: Cell[][] = [
  ["A", "B", "C", "D", "E", "F", "G"],
  ["Budi", "5203071506950001", "081234567890", "004/002", "Pancor", 2026, "SMA"],
  ["Ani", "5203075506960002", "081298765432", "001/003", "Sekarteja", 2026, "SMP"],
  ["Dewi", "5203071506970003", "082111222333", "002/001", "Rakam", 2025, "SMK"],
]
assert.deepEqual(autoMap(C[0], C.slice(1), desa).map((g) => g.how), ["isi", "isi", "isi", "isi", "isi", "isi", "isi"])
assert.deepEqual(fields(autoMap(C[0], C.slice(1), desa)), ["nama", "nik", "hp", "rtrw", "desa", "tahun", "jenjang"])

// --- Berkas tanpa baris judul: orang pertama tidak boleh hilang dianggap judul ---
const D: Cell[][] = [
  ["Budi Santoso", "5203071506950001", "Pancor"],
  ["Siti Aminah", "5203075506960002", "Pancor"],
  ["Lalu Zaini", "5203071506970003", "Rakam"],
]
assert.equal(detectHeaderRow(D), -1)
assert.deepEqual(fields(autoMap(["", "", ""], D, desa)), ["nama", "nik", "desa"])
assert.equal(detectHeaderRow([["5203071506950001", "Budi Santoso"], ["5203075506960002", "Siti Aminah"]]), -1) // hanya NIK + nama
assert.equal(detectHeaderRow([["Nomor Induk Kependudukan", "Warga"], ["5203071506950001", "Budi Santoso"]]), 0) // judul dua kolom tetap judul
assert.deepEqual(fields(autoMap(["Nomor Induk Kependudukan", "Warga"], [["5203071506950001", "Budi Santoso"]], desa)), ["nik", "nama"])
assert.deepEqual(fields(autoMap(["X", "Y"], [["Budi Santoso", "Pancor"]], desa)), ["", "desa"]) // tanpa kolom NIK: nama tidak ditebak

// --- Kolom ganda yang cocok dengan satu data hanya dipakai sekali ---
assert.deepEqual(fields(autoMap(["Nama", "Nama Lengkap", "Nama Orang Tua"], [], desa)), ["nama", "", "wali"])

// --- jenjang dari teks bebas ---
assert.deepEqual(["SMA Negeri 1", "MTs Al-Ikhlas", "SDN 3 Selong", "SMK Pertanian", "Universitas Mataram", "S1 Hukum", "Taman Kanak"].map(jenjangOf), ["SMA", "SMP", "SD", "SMK", "Kuliah", "Kuliah", ""])

// --- toRecords + normalizeRow ---
const mapA = autoMap(A[0], A.slice(1), desa).map((g) => g.field)
const recs = toRecords(A.slice(1), mapA)
assert.equal(recs.length, 2)
const r1 = normalizeRow(recs[0].rec, { desa, today })
assert.deepEqual(r1.issues, [])
assert.deepEqual([r1.input!.nama, r1.input!.desa, r1.input!.rt, r1.input!.rw, r1.input!.jenjang, r1.input!.hp, r1.input!.sumber], ["Budi Santoso", PANCOR, "004", "002", "SMA", "081234567890", "excel"])
assert.equal(r1.input!.sosmed.instagram, "https://www.instagram.com/budi.s")

// format B: angka HP tanpa 0 di depan dipulihkan, RT/RW terpisah, jenjang disimpulkan dari nama sekolah
const mapB = autoMap(B[2], B.slice(3), desa).map((g) => g.field)
const rb = normalizeRow(toRecords(B.slice(3), mapB)[0].rec, { desa, today })
assert.deepEqual([rb.input!.hp, rb.input!.rt, rb.input!.rw, rb.input!.jenjang, rb.input!.desa, rb.input!.catatan], ["081234567890", "4", "2", "SMK", PANCOR, "yatim"])
assert.equal(rb.input!.nama, "Budi Santoso") // "budi santoso" (huruf kecil semua) juga dirapikan
assert.equal(normalizeRow({ nik: "5203071506950001", nama: "Siti binti Ahmad", desa: "Pancor", kab: "Lombok Timur" }, { desa, today }).input!.nama, "Siti binti Ahmad") // campuran: dibiarkan

// NIK rusak karena Excel
const dmg = (nik: Cell) => normalizeRow({ nik, nama: "X Y", desa: "Pancor", kab: "Lombok Timur" }, { desa, today })
for (const bad of [5203071506950000, "5.20307E+15", "5203071506950", "", "abcdefghijklmnop"]) {
  const r = dmg(bad)
  assert.equal(r.input, null, String(bad))
  assert.equal(r.issues[0].level, "error")
}
assert.match(dmg(5203071506950000).issues[0].msg, /Excel membulatkan/)

// desa: kosong → galat; dengan desa bawaan → dipakai; nama tak dikenal + bawaan → peringatan; nama dikenal tetap menang
const noDesa = { nik: "5203071506950001", nama: "X Y" }
assert.match(normalizeRow(noDesa, { desa, today }).issues[0].msg, /Desa belum diisi/)
const withDef = normalizeRow(noDesa, { desa, today, defaultDesa: PANCOR })
assert.deepEqual([withDef.input!.desa, withDef.issues.length], [PANCOR, 0])
const unknown = normalizeRow({ ...noDesa, desa: "Xqzvwk" }, { desa, today, defaultDesa: PANCOR })
assert.equal(unknown.issues[0].level, "warn")
assert.equal(normalizeRow({ ...noDesa, desa: "Sekarteja" }, { desa, today, defaultDesa: PANCOR }).input!.desa, "ID5203070010")

// NIK belum sah → pesan desa menjelaskan penyebabnya, bukan menyalahkan nama desa
assert.match(normalizeRow({ nik: 5203071506970000, nama: "X Y", desa: "Rakam", kec: "Selong" }, { desa, today }).issues.map((i) => i.msg).join(" "), /kabupaten belum diketahui/)

// tanpa NIK sah tetap bisa menemukan desa dari kabupaten + nama desa yang unik
const noNik = normalizeRow({ nik: "5203071506950001", nama: "X Y", kab: "LOMBOK TIMUR", desa: "Sekarteja" }, { desa, today })
assert.equal(noNik.input!.desa, "ID5203070010")

// sosmed jahat dibuang dengan peringatan, baris tetap sah; nilai aneh lain dibersihkan
const messy = normalizeRow({ ...noDesa, desa: "Pancor", kab: "Lombok Timur", instagram: "javascript:alert(1)", hp: "123", status: "Lulus 2024", tahun: "20x5", jenjang: "TK" }, { desa, today })
assert.equal(messy.input!.sosmed.instagram, undefined)
assert.deepEqual([messy.input!.hp, messy.input!.status, messy.input!.tahun, messy.input!.jenjang], ["", "lulus", null, ""])
assert.equal(messy.issues.filter((i) => i.level === "warn").length, 4) // sosmed, hp, tahun, jenjang

// --- templat: dikenali dari judul, bukan urutan ---
const tpl = { id: "t1", nama: "Format Dinas", mapping: templateOf(B[2], mapB as never) }
const acak = [...(B[2] as string[])].reverse()
const m = matchTemplate(acak, [tpl])
assert.equal(m?.tpl.nama, "Format Dinas")
assert.deepEqual(m!.mapping, [...mapB].reverse()) // pemetaan mengikuti judul meski kolom diacak
assert.equal(matchTemplate(A[0], [tpl]), null) // berkas lain tidak salah kenal

// baris kosong tidak ikut
assert.equal(toRecords([["", "", ""], [" ", null, undefined]], ["nik", "nama", "hp"] as FieldKey[]).length, 0)

console.log("OK — impor Excel (logika)")
