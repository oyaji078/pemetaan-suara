// Data contoh untuk melihat tampilan. HANYA database *_dev / *_test.
//   node --env-file=server/dev.env scripts/data-dummy.mjs           (isi; aman diulang; database kosong juga mendapat superadmin dan admin demo)
//   node --env-file=server/dev.env scripts/data-dummy.mjs --hapus   (hapus semua yang dibuat skrip ini)
// Penanda: catatan diawali "[CONTOH]", jabatan kontak berakhiran "(contoh)", akun berawalan "contoh.".
// Semua orang di sini karangan; nomor urut NIK 9xxx.
import { existsSync, readFileSync } from "node:fs"
import { crc32, deflateSync } from "node:zlib"
import { hashPassword } from "../server/auth.ts"
import { migrate, openDb } from "../server/core/db.ts"
import { nikCrypto } from "../server/core/nikcrypto.ts"
import { users } from "../server/core/schema.ts"
import { seed } from "../server/seed.ts"
import { labelPoint } from "../shared/geo.ts"
import { FiturRepo } from "../server/modul/fitur/repo.ts"
import { FiturService } from "../server/modul/fitur/service.ts"
import { KunjunganRepo } from "../server/modul/kunjungan/repo.ts"
import { KunjunganService } from "../server/modul/kunjungan/service.ts"
import { PenerimaRepo } from "../server/modul/penerima/repo.ts"
import { PenerimaService } from "../server/modul/penerima/service.ts"
import { FITUR } from "../shared/fitur.ts"
import { BerkasRepo } from "../server/modul/berkas/repo.ts"
import { BerkasService } from "../server/modul/berkas/service.ts"

const url = process.env.DATABASE_URL ?? ""
const nikKey = process.env.NIK_KEY ?? ""
if (!/_(dev|test)$/.test(new URL(url).pathname)) throw new Error("Hanya untuk database yang namanya berakhiran _dev atau _test.")
const db = await openDb(url)
await migrate(db, { nikKey })
const SANDI = "contoh-1234"

if (process.argv.includes("--hapus")) {
  const ids = "SELECT id FROM penerima WHERE catatan LIKE '[CONTOH]%'"
  for (const t of ["penerima_riwayat", "berkas", "kunjungan_penerima"]) await db.run(`DELETE FROM ${t} WHERE penerima_id IN (${ids})`)
  await db.run("DELETE FROM penerima WHERE catatan LIKE '[CONTOH]%'")
  await db.run("DELETE FROM kunjungan WHERE catatan LIKE '[CONTOH]%'")
  await db.run("DELETE FROM kontak_wilayah WHERE jabatan LIKE '%(contoh)'")
  await db.run("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'contoh.%')")
  await db.run("DELETE FROM users WHERE username LIKE 'contoh.%'")
  console.log("Data dan akun contoh dihapus.")
  await db.close()
  process.exit(0)
}

const geo = new URL("../public/geo/", import.meta.url)
const daftarDesa = JSON.parse(readFileSync(new URL("desa-index.json", geo), "utf8"))
const desa = new Map(daftarDesa.map((d) => [d.code, { kec: d.kec, kab: d.kab, name: d.name, kecName: d.kecName, kabName: d.kabName }]))
const kemendagri = new Map(Object.entries(JSON.parse(readFileSync(new URL("../shared/nik-wilayah.json", import.meta.url), "utf8")).kec).map(([k, v]) => [v, k]))

const SELONG = "ID5203070"
const PANCOR = "ID5203070009"
const diSelong = daftarDesa.filter((d) => d.kec === SELONG).map((d) => d.code)
const lain = ["ID5203", "ID5271", "ID5202", "ID5201", "ID5204", "ID5272"].flatMap((kab) => daftarDesa.filter((d) => d.kab === kab && d.kec !== SELONG && kemendagri.has(d.kec)).filter((_, i) => i % (kab === "ID5203" ? 17 : 29) === 0).map((d) => d.code))

// Acak yang bisa diulang: menjalankan lagi menghasilkan orang yang sama, lalu ditolak sebagai duplikat.
let benih = 7
const acak = (n) => ((benih = (benih * 48271) % 2147483647), benih % n)
const pilih = (a) => a[acak(a.length)]
const L = ["Ahmad", "Lalu", "Muhammad", "Rizki", "Hendra", "Zulkifli", "Agus", "Dedi", "Fauzan", "Wahyu", "Ilham", "Taufik", "Sahrul", "Gede", "Yusuf"]
const P = ["Baiq", "Siti", "Nur", "Ratna", "Dewi", "Husnul", "Laila", "Putri", "Zakia", "Rina", "Maya", "Hikmah", "Ayu", "Fitriani", "Sri"]
const B = ["Hidayat", "Rahman", "Wirawan", "Aini", "Kurniawan", "Lestari", "Azhari", "Maulida", "Saputra", "Handayani", "Karim", "Safitri", "Ramdani", "Wahyuni", "Hakim", "Nuraini", "Pratama", "Zohri"]

const orm = db.orm
const kunci = nikCrypto(nikKey)
const fitur = new FiturService(new FiturRepo(orm))
const penerima = new PenerimaService(new PenerimaRepo(orm, kunci), kunci, desa, fitur)
const kunjungan = new KunjunganService(new KunjunganRepo(orm, kunci), desa)

// ---- database kosong: akun demo dulu (superadmin, admin, korcam, kordes, pengamat); yang sudah berisi tidak disentuh ----
const kosong = !(await db.all("SELECT id FROM users LIMIT 1")).length
await seed(db, true)
if (kosong) console.log("Akun demo dibuat: superadmin/super123, admin/admin123, kec.selong/selong123, desa.pancor/pancor123, pengamat/lihat123")

// ---- akun contoh (satu per peran yang berandanya berbeda) ----
const AKUN = [
  ["ucontohkec", "contoh.korcam", "Korcam Selong (contoh)", "koor_kec", [SELONG]],
  ["ucontohdesa", "contoh.kordes", "Kordes Pancor (contoh)", "koor_desa", [PANCOR, "ID5203070008"]],
  ["ucontohpim", "contoh.pimpinan", "Pimpinan (contoh)", "pimpinan", ["ID5203", "ID5271"]],
]
for (const [id, username, nama, role, scope] of AKUN)
  if (!(await db.all("SELECT id FROM users WHERE username = ?", [username])).length)
    await orm.insert(users).values({ id, nama, username, passHash: await hashPassword(SANDI), role, scope: JSON.stringify(scope), aktif: 1, mustChange: 0 })

const akunBaris = async (username) => (await db.all("SELECT id, nama, role, scope FROM users WHERE username = ?", [username]))[0]
const sebagai = (r) => ({ id: r.id, nama: r.nama, role: r.role, scope: JSON.parse(r.scope), izin_tambah: [], izin_cabut: [] })
const sa = sebagai((await db.all("SELECT id, nama, role, scope FROM users WHERE role = 'superadmin' LIMIT 1"))[0])
const korcam = sebagai(await akunBaris("contoh.korcam"))
const kordes = sebagai(await akunBaris("contoh.kordes"))

// ---- penerima beasiswa dan relawan ----
const PROGRAM = ["Beasiswa Prestasi", "Beasiswa Dhuafa", "Beasiswa Santri", "Beasiswa Kuliah"]
const SEKOLAH = { SD: "SDN", SMP: "SMPN", SMA: "SMAN", SMK: "SMKN", Kuliah: "Universitas" }
const hariLalu = (n) => new Date(Date.now() - n * 86_400_000 - acak(36_000) * 1000).toISOString()
let urut = 9000
let baru = 0
async function orang(jenis, kodeDesa, oleh) {
  const d = desa.get(kodeDesa)
  const kodeNik = kemendagri.get(d.kec)
  const perempuan = acak(2) === 1
  const jenjang = pilih(["SD", "SMP", "SMA", "SMA", "SMK", "Kuliah"])
  const umur = jenis === "beasiswa" ? { SD: 9, SMP: 13, SMA: 16, SMK: 17, Kuliah: 20 }[jenjang] + acak(2) : 18 + acak(45)
  const tahunLahir = new Date().getFullYear() - umur
  const dd = 1 + acak(28) + (perempuan ? 40 : 0)
  const nik = `${kodeNik}${String(dd).padStart(2, "0")}${String(1 + acak(12)).padStart(2, "0")}${String(tahunLahir % 100).padStart(2, "0")}${String(++urut)}`
  const nama = `${pilih(perempuan ? P : L)} ${pilih(B)}`
  const waktu = hariLalu(acak(75))
  const r = await penerima.simpan(oleh, {
    jenis, nik, nama, desa: kodeDesa, rt: String(1 + acak(6)), rw: String(1 + acak(3)), alamat: `Dusun ${pilih(["Barat", "Timur", "Utara", "Selatan"])}`,
    hp: acak(4) ? `0800${String(acak(100_000_000)).padStart(8, "0")}` : "", catatan: "[CONTOH] data karangan",
    setujuData: urut % 10 < 7, // tanpa acak(): urutan acak lama harus tetap, supaya menjalankan ulang tidak menambah orang baru
    ...(jenis === "beasiswa"
      ? { jenjang, sekolah: `${SEKOLAH[jenjang]} ${1 + acak(5)} ${d.kecName}`, program: jenjang === "Kuliah" ? "Beasiswa Kuliah" : pilih(PROGRAM.slice(0, 3)), tahun: 2024 + acak(3), status: acak(9) ? "aktif" : "lulus", wali: `${pilih(L)} ${pilih(B)}`, setujuPublik: acak(10) < 6 }
      : {}),
  })
  if ("error" in r) return
  baru++
  await db.run("UPDATE penerima SET created_at = ?, updated_at = ? WHERE id = ?", [waktu, waktu, r.id]) // tersebar 75 hari agar grafik terisi
}
for (let i = 0; i < 90; i++) await orang("pendukung", pilih(diSelong), i % 3 ? korcam : sa)
for (let i = 0; i < 60; i++) await orang("pendukung", pilih([PANCOR, PANCOR, "ID5203070008"]), kordes)
for (let i = 0; i < 160; i++) await orang("pendukung", pilih(lain), sa)
for (let i = 0; i < 70; i++) await orang("beasiswa", pilih(diSelong), korcam)
for (let i = 0; i < 90; i++) await orang("beasiswa", pilih(lain), sa)

// ---- RT/dusun (SLS) untuk relawan contoh, supaya warna tingkat RT kelihatan. Beberapa RT pertama lebih ramai agar warnanya beragam. ----
const slsDari = new Map()
const sls = (kode) => {
  if (!slsDari.has(kode)) {
    const f = new URL(`adm5/${kode}.geojson`, geo)
    slsDari.set(kode, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).features.map((x) => x.properties.code).sort().slice(0, 12) : [])
  }
  return slsDari.get(kode)
}
const tanpaSls = await db.all("SELECT id, desa FROM penerima WHERE catatan LIKE '[CONTOH]%' AND jenis = 'pendukung' AND sls = '' ORDER BY id")
for (const [i, r] of tanpaSls.entries()) {
  const pilihan = sls(r.desa)
  if (pilihan.length) await db.run("UPDATE penerima SET sls = ? WHERE id = ?", [pilihan[Math.floor((((i * 37) % 100) / 100) ** 2 * pilihan.length)], r.id])
}

// ---- foto karangan (siluet) untuk dua dari tiga yang namanya boleh tampil, beserta persetujuan keduanya ----
const siluet = (warna) => {
  const [w, h] = [240, 300]
  const raw = Buffer.alloc(h * (1 + w * 3)) // tiap baris diawali byte filter 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const orang = (x - 120) ** 2 + (y - 118) ** 2 < 56 ** 2 || ((x - 120) / 100) ** 2 + ((y - 300) / 108) ** 2 < 1
      raw.set(orang ? warna.map((c) => Math.round(c * 0.35 + 255 * 0.65)) : warna, y * (1 + w * 3) + 1 + x * 3)
    }
  const potong = (jenis, isi) => {
    const badan = Buffer.concat([Buffer.from(jenis), isi])
    const out = Buffer.alloc(badan.length + 8)
    out.writeUInt32BE(isi.length, 0)
    badan.copy(out, 4)
    out.writeUInt32BE(crc32(badan), badan.length + 4)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2], 8) // 8 bit, RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), potong("IHDR", ihdr), potong("IDAT", deflateSync(raw)), potong("IEND", Buffer.alloc(0))])
}
const WARNA = [[29, 105, 71], [58, 91, 160], [150, 84, 52], [112, 70, 130], [35, 110, 125]]
const berkas = new BerkasService(new BerkasRepo(orm), kunci)
const bolehNama = await db.all("SELECT id FROM penerima WHERE catatan LIKE '[CONTOH]%' AND jenis = 'beasiswa' AND setuju_publik <> '' AND deleted_at = '' ORDER BY id")
for (const [i, r] of bolehNama.entries()) {
  if (i % 3 === 2) continue // sebagian tetap tanpa foto, supaya bedanya kelihatan
  if ((await db.all("SELECT id FROM berkas WHERE penerima_id = ? AND jenis = 'profil'", [r.id])).length) continue
  const gambar = siluet(WARNA[i % WARNA.length])
  const hasil = await berkas.unggah(sa, r.id, "profil", "contoh.png", gambar.length, async () => gambar)
  if ("error" in hasil) console.log("foto dilewati:", hasil.error)
  else await db.run("UPDATE penerima SET setuju_profil = ?, nominal = COALESCE(nominal, ?) WHERE id = ?", [new Date().toISOString(), 500_000 * (1 + (i % 4)), r.id])
}

// ---- kunjungan (sebagian hari berisi beberapa titik, supaya rutenya terlihat) dan kontak ----
const titik = (kode) => {
  const f = JSON.parse(readFileSync(new URL(`adm4/${kode.slice(0, 9)}.geojson`, geo), "utf8")).features.find((x) => x.properties.code === kode)
  const [lng, lat] = labelPoint(f.geometry)
  return { lat, lng }
}
let jumlahKunjungan = 0
if (!(await db.all("SELECT id FROM kunjungan WHERE catatan LIKE '[CONTOH]%' LIMIT 1")).length) {
  const tujuan = ["Silaturahmi", "Sosialisasi", "Penyerahan beasiswa", "Survei"]
  const kontakDesa = new Set()
  const sasaran = [...diSelong.slice(0, 9), ...lain.slice(0, 10)]
  for (let hari = 0; hari < 14; hari++) {
    const tanggal = new Date(Date.now() - (hari * 3 + acak(2)) * 86_400_000).toISOString().slice(0, 10)
    const diKecamatan = hari % 3 !== 2
    const n = 1 + acak(4)
    for (let i = 0; i < n; i++) {
      const kode = diKecamatan ? pilih(diSelong.slice(0, 9)) : pilih(sasaran.slice(9))
      const jam = 8 + i * 2
      const kontak = kontakDesa.has(kode) ? null : { nama: `${pilih(L)} ${pilih(B)}`, jabatan: `${pilih(["Kepala dusun", "Tokoh pemuda", "Ketua RT"])} (contoh)`, hp: "" }
      const r = await kunjungan.simpan(diSelong.includes(kode) ? korcam : sa, async () => ({
        tanggal, mulai: `${String(jam).padStart(2, "0")}:00`, selesai: `${String(jam + 1).padStart(2, "0")}:15`, ...titik(kode), desa: kode,
        tujuan: pilih(tujuan), catatan: "[CONTOH] kunjungan karangan", kontak,
      }))
      if ("error" in r) console.log("kunjungan dilewati:", r.error)
      else (jumlahKunjungan++, kontakDesa.add(kode))
    }
  }
}

// ---- rute hari ini: Linimasa punya titik terbaru walau data contoh dibuat berhari-hari lalu ----
const hariIni = new Date().toLocaleDateString("sv-SE") // tanggal setempat, YYYY-MM-DD
if (!(await db.all("SELECT id FROM kunjungan WHERE catatan LIKE '[CONTOH]%' AND tanggal = ? LIMIT 1", [hariIni])).length)
  for (const [i, kode] of diSelong.slice(0, 4).entries()) {
    const jam = 8 + i * 2
    const r = await kunjungan.simpan(korcam, async () => ({
      tanggal: hariIni, mulai: `${String(jam).padStart(2, "0")}:00`, selesai: `${String(jam + 1).padStart(2, "0")}:00`, ...titik(kode), desa: kode,
      tujuan: "Silaturahmi", catatan: "[CONTOH] kunjungan karangan", kontak: null,
    }))
    if ("error" in r) console.log("kunjungan dilewati:", r.error)
    else jumlahKunjungan++
  }

// Fitur baru dinyalakan supaya bisa dilihat (bawaannya mati; matikan lagi di menu Fitur).
for (const f of FITUR.filter((f) => !f.bawaan && f.kode !== "hapus_otomatis")) await fitur.ubah(sa, f.kode, true) // jangan pernah menyalakan penghapusan permanen

console.log(`Ditambahkan: ${baru} orang, ${jumlahKunjungan} kunjungan.`)
console.log(`Akun contoh (sandi ${SANDI}): ${AKUN.map((a) => a[1]).join(", ")}`)
await db.close()
