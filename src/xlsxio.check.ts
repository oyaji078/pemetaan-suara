// node src/xlsxio.check.ts   (berkas Excel/CSV dibuat di memori; data sintetis)
import assert from "node:assert/strict"
import * as XLSX from "xlsx"
import { nikFromCell } from "../shared/nik.ts"
import { readWorkbook } from "./xlsxio.ts"

const bytes = (wb: XLSX.WorkBook) => (XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer)

// .xlsx dua lembar: NIK sebagai Teks vs NIK sebagai Angka (cara Excel merusaknya)
const wb = XLSX.utils.book_new()
const s1 = XLSX.utils.aoa_to_sheet([["Nama", "NIK"], ["Budi", "5203071506950001"]])
const s2 = XLSX.utils.aoa_to_sheet([["Nama", "NIK"], ["Ani", 5203075506960000]])
XLSX.utils.book_append_sheet(wb, s1, "Teks")
XLSX.utils.book_append_sheet(wb, s2, "Angka")
const sheets = await readWorkbook(bytes(wb))
assert.deepEqual(sheets.map((s) => s.name), ["Teks", "Angka"])
assert.equal(sheets[0].rows[1][1], "5203071506950001") // Teks tetap utuh
assert.deepEqual(nikFromCell(sheets[0].rows[1][1]), { nik: "5203071506950001" })
assert.equal(typeof sheets[1].rows[1][1], "number") // Angka: terdeteksi rusak
assert.deepEqual(nikFromCell(sheets[1].rows[1][1]), { rusak: true })

// CSV: NIK harus tetap teks (bukan angka), judul dan baris kosong aman
const csv = new TextEncoder().encode("Nama,NIK,HP\nBudi,5203071506950001,081234567890\n\nAni,5203075506960002,081298765432\n")
const [c] = await readWorkbook(csv.buffer as ArrayBuffer)
assert.equal(c.rows.length, 3) // baris kosong dibuang
assert.deepEqual(c.rows[1], ["Budi", "5203071506950001", "081234567890"])
assert.equal(typeof c.rows[1][1], "string")

console.log("OK — baca Excel/CSV")
