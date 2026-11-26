// node shared/ktp.check.ts   (teks KTP di bawah sintetis, bukan data orang)
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { buildPrefill, ktpScore, parseKtpText, similarity, type DesaLite } from "./ktp.ts"

const desa = JSON.parse(readFileSync(new URL("../public/geo/desa-index.json", import.meta.url), "utf8")) as DesaLite[]
const today = new Date(2026, 10, 26)
const run = (text: string) => buildPrefill(parseKtpText(text), desa, today)

// 1) KTP rapi, tapi OCR menukar angka 0 dengan huruf O di NIK dan di nama desa
const rapi = `PROVINSI NUSA TENGGARA BARAT
KABUPATEN LOMBOK TIMUR
NIK : 5203O71506950OO1
Nama : BUDI SANTOSO
Tempat/Tgl Lahir : SELONG, 15-06-1995
Jenis Kelamin : LAKI-LAKI Gol. Darah : O
Alamat : JL MAWAR NO 1
RT/RW : 004/002
Kel/Desa : PANC0R
Kecamatan : SELONG
Agama : ISLAM`
const f = parseKtpText(rapi)
assert.equal(f.nik, "5203071506950001")
assert.deepEqual([f.nama, f.tglLahir, f.jk, f.alamat, f.rt, f.rw, f.kelDesa, f.kecamatan, f.kabupaten], ["Budi Santoso", "15-06-1995", "LAKI-LAKI", "JL MAWAR NO 1", "004", "002", "PANC0R", "SELONG", "KABUPATEN LOMBOK TIMUR"])
const p = run(rapi)
assert.deepEqual([p.kab, p.kec, p.desa], ["ID5203", "ID5203070", "ID5203070009"]) // Pancor
assert.deepEqual(p.conf, { nik: "ok", nama: "ok", alamat: "ok", rt: "ok", wilayah: "ok", desa: "ok" })
assert.deepEqual(p.notes, [])

// 2) label rusak, tanpa titik dua, NIK dengan huruf l dan spasi
const rusak = `NlK 5203 0755 0696 0O02
Nama ANI LESTARI
Kelamin PEREMPUAN
Alamat DUSUN BARU
RT / RW 001/003
Desa Sekarteja
Kecamatan Selonq`
const r = run(rusak)
assert.equal(r.values.nik, "5203075506960002")
assert.equal(r.values.nama, "Ani Lestari")
assert.deepEqual([r.values.rt, r.values.rw], ["001", "003"])
assert.deepEqual([r.kec, r.desa], ["ID5203070", "ID5203070010"]) // "Selonq" dan "Sekarteja" tetap ketemu
assert.deepEqual([r.conf.wilayah, r.conf.desa], ["low", "ok"]) // "Selonq" hanya 83% mirip: tetap terisi tapi ditandai periksa

// 3) tanggal lahir di KTP tak cocok dengan NIK → NIK ditandai, ada catatan
const beda = run(rapi.replace("15-06-1995", "15-06-1996"))
assert.equal(beda.conf.nik, "low")
assert.match(beda.notes[0], /tidak cocok dengan NIK/)
assert.equal(run(rapi.replace("LAKI-LAKI", "PEREMPUAN")).conf.nik, "low") // jenis kelamin tak cocok

// 4) NIK salah baca (15 digit): ditandai, wilayah dari teks alamat saja
const pendek = run(rapi.replace("5203O71506950OO1", "520307150695001"))
assert.equal(pendek.conf.nik, "low")
assert.match(pendek.notes.join(" "), /tidak sah/)
// tanpa NIK sah, wilayah tetap terisi dari teks KTP ("KABUPATEN …", Kecamatan, Kel/Desa)
assert.deepEqual([pendek.kab, pendek.kec, pendek.desa], ["ID5203", "ID5203070", "ID5203070009"])
const tanpaNik = run(rapi.replace(/NIK.*\n/, ""))
assert.deepEqual([tanpaNik.kab, tanpaNik.kec, tanpaNik.desa, tanpaNik.conf.nik], ["ID5203", "ID5203070", "ID5203070009", "none"])

// 5) kota vs kabupaten: "KOTA BIMA" bukan "Bima"
const kota = run(`KOTA BIMA\nNama X YZ\nKecamatan RASANAE BARAT\nKel/Desa NAE`)
assert.equal(kota.kab, "ID5272")
const kab = run(`KABUPATEN BIMA\nKecamatan WOHA`)
assert.equal(kab.kab, "ID5206")

// 6) kecamatan di KTP beda dari NIK: alamat KTP menang
const pindah = run(rapi.replace("Kecamatan : SELONG", "Kecamatan : SUELA").replace("Kel/Desa : PANC0R", "Kel/Desa : SUELA"))
assert.equal(pindah.kec, "ID5203081")

// 7) desa tak dikenal → kosong, bukan asal tebak; kecamatan jatuh ke NIK dengan keyakinan rendah
const asing = run(rapi.replace("Kecamatan : SELONG", "").replace("PANC0R", "XQZVWK"))
assert.deepEqual([asing.desa, asing.kec, asing.conf.desa, asing.conf.wilayah], ["", "ID5203070", "none", "low"])

// 8) teks kosong/sampah tidak menghasilkan apa pun
const kosong = run("%%% ### \n\n 12 34")
assert.deepEqual([kosong.values.nik, kosong.kab, kosong.kec, kosong.desa], ["", "", "", ""])
assert.ok(Object.values(kosong.conf).every((c) => c === "none"))

// nama berakhir potongan 1-2 huruf ditandai periksa; nama biasa tetap ok
assert.equal(run(rapi.replace("BUDI SANTOSO", "BUDI SANTOSO NN")).conf.nama, "low")
assert.equal(run(rapi).conf.nama, "ok")
assert.equal(run(rapi.replace("BUDI SANTOSO", "I WAYAN SUDIARTA")).conf.nama, "ok") // "I" di awal bukan sampah

// kemiripan
assert.equal(similarity("PANC0R", "Pancor"), 1)
assert.equal(similarity("DESA PANCOR", "Pancor"), 1)
assert.ok(similarity("PANCER", "Pancor") >= 0.8)
assert.ok(similarity("ABCDEF", "Pancor") < 0.3)
assert.equal(similarity("", "Pancor"), 0)

// skor untuk memilih percobaan OCR terbaik: lengkap > sebagian > NIK salah baca > kosong
assert.equal(ktpScore(f), 11) // NIK sah + kecamatan NTB dikenal + tanggal lahir cocok + semua kolom
// digit awal salah baca (5→9) membuat NIK keluar dari NTB: skor lebih rendah daripada bacaan yang benar
assert.ok(ktpScore(parseKtpText(rapi.replace("5203O71506950OO1", "9203071506950001"))) < ktpScore(f))
// salah satu digit nomor urut tak terdeteksi skor (sama-sama sah): itulah gunanya pembacaan ganda di src/ocr.ts
assert.equal(ktpScore(parseKtpText(rapi.replace("5203O71506950OO1", "5203071506950007"))), ktpScore(f))
assert.ok(ktpScore(parseKtpText(rapi.replace("5203O71506950OO1", "203071506950007"))) < ktpScore(f)) // NIK 15 digit: kehilangan 3 poin
assert.ok(ktpScore(parseKtpText("Nama : BUDI SANTOSO")) < ktpScore(parseKtpText("NIK : 5203071506950001"))) // satu NIK sah lebih berharga daripada nama saja
assert.equal(ktpScore(parseKtpText("%%% ###")), 0)
// tanggal lahir tercetak berbeda dari NIK: skor lebih rendah daripada yang cocok
assert.ok(ktpScore(parseKtpText(rapi.replace("15-06-1995", "15-06-1996"))) < ktpScore(f))

console.log("OK — pembaca teks KTP")
