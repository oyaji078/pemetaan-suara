// Cek aturan izin dan aksi lewat API: node server/app.check.ts   (MySQL database uji, data demo; `pnpm db:up` dulu)
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { getTableConfig, type MySqlTable } from "drizzle-orm/mysql-core"
import * as skema from "./core/schema.ts"
import { createApp } from "./app.ts"
import { totp } from "./auth.ts"
import { FiturRepo } from "./modul/fitur/repo.ts"
import { FiturService } from "./modul/fitur/service.ts"
import { PenerimaService } from "./modul/penerima/service.ts"
import { PenerimaRepo } from "./modul/penerima/repo.ts"
import { dbUji, migrate, openDb } from "./core/db.ts"
import { seed } from "./seed.ts"
import { isiWilayah } from "./core/isi-wilayah.ts"

// Bawaan: database uji dari compose.yaml. Lain: TEST_DATABASE_URL (nama database wajib berakhiran _test; tabelnya DIHAPUS).
const url = process.env.TEST_DATABASE_URL ?? "mysql://root:ujicoba@127.0.0.1:3318/suarapeta_test"
await assert.rejects(openDb(""), /DATABASE_URL wajib/)
assert.equal(dbUji("mysql://u:p@127.0.0.1:3318/suarapeta_dev"), false)
assert.equal(dbUji("mysql://u:p@127.0.0.1:3318/suarapeta_test"), true)
assert.ok(dbUji(url), "Cek ini menghapus tabel: nama database wajib berakhiran _test.")
const db = await openDb(url)
for (const t of ["sessions", "penerima", "format_impor", "kunjungan_penerima", "kunjungan", "kontak_wilayah", "audit_log", "ekspor", "berkas", "penerima_riwayat", "program_beasiswa", "wilayah", "fitur", "ktp_antrean", "schema_version", "votes", "users"]) await db.run(`DROP TABLE IF EXISTS ${t}`)
const NIK_KEY = "test-key-test-key-test-key-test-key-0123"
await migrate(db, { nikKey: NIK_KEY })
await migrate(db, { nikKey: NIK_KEY }) // aman diulang
await seed(db, true)
assert.ok((await isiWilayah(db)) > 29_000)
assert.equal(await isiWilayah(db), 0) // peta tidak berubah: tidak ditulis ulang
assert.deepEqual((await db.all("SELECT tingkat, COUNT(*) AS n FROM wilayah WHERE tingkat > 0 GROUP BY tingkat ORDER BY tingkat")).map((r) => [Number(r.tingkat), Number(r.n)]), [[2, 10], [3, 117], [4, 1180], [5, 27921]])
// Pembaca foto tiruan: "gambar" yang diakhiri byte 0 dianggap tak terbaca.
const bacaanTiruan = { nik: "5203071708970077", nama: "Dari Antrean", tglLahir: "17-08-1997", jk: "LAKI-LAKI", alamat: "", rt: "", rw: "", kelDesa: "PANCOR", kecamatan: "SELONG", kabupaten: "" }
const mesinKtp = {
  baca: async (abu: Buffer) => {
    if (abu.at(-1) === 0) throw new Error("buram")
    return { fields: bacaanTiruan, ragu: null }
  },
  tutup: async () => {},
}
const app = createApp(db, { nikKey: NIK_KEY, mesinKtp })

const PANCOR = "ID5203070009"
const SEKARTEJA = "ID5203070010"
const PRAYA = "ID5202010002" // Lombok Tengah (Selong Belanak)
const SELONG = "ID5203070"
const AIKMEL = "ID5203090"

type Res = { status: number; error?: string | null; cookie?: string; [k: string]: any }
async function call(method: string, path: string, cookie?: string, body?: unknown, headers: Record<string, string> = { "content-type": "application/json" }) {
  const res = await app.request(path, { method, headers: { ...headers, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = (await res.json().catch(() => ({}))) as Res
  return { ...json, status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] } as Res
}
const login = (u: string, p: string) => call("POST", "/api/login", undefined, { username: u, password: p })
const session = async (u: string, p: string) => {
  const r = await login(u, p)
  assert.equal(r.error, null, `login ${u}`)
  return r.cookie!
}
const boot = (cookie?: string) => call("GET", "/api/bootstrap", cookie)

// ===================== login dasar, sesi, penguncian =====================
const [sa, admin, kecC, koor, amat] = [await session("superadmin", "super123"), await session("admin", "admin123"), await session("kec.selong", "selong123"), await session("desa.pancor", "pancor123"), await session("pengamat", "lihat123")]
assert.equal((await login("admin", "salah")).status, 401)
assert.equal((await login("Admin", "admin123")).error, null) // huruf besar-kecil nama pengguna tak berpengaruh
const me = (await boot(admin)).user
assert.deepEqual([me.username, me.role, me.must_change], ["admin", "admin", false])
assert.ok(!JSON.stringify(await boot(admin)).includes("pass_hash")) // hash tak pernah keluar
assert.equal((await boot()).user, null)
assert.equal((await call("POST", "/api/logout", admin, {})).error, null)
assert.equal((await boot(admin)).user, null) // sesi benar-benar dihapus di server
const admin2 = await session("admin", "admin123")
const koor2 = koor // desa.pancor: Pancor + Rakam

// bukan JSON → ditolak (perlindungan lintas-situs)
assert.equal((await call("POST", "/api/login", undefined, undefined, { "content-type": "text/plain" })).status, 415)

// penguncian disimpan di DATABASE: 5 salah → terkunci; sandi benar pun ditolak; atasan (kec) membuka kunci
for (let i = 0; i < 4; i++) assert.equal((await login("desa.pancor", "salah")).kode, "salah")
const kunci = await login("desa.pancor", "salah") // yang ke-5
assert.deepEqual([kunci.status, kunci.kode], [429, "terkunci"])
assert.equal((await login("desa.pancor", "pancor123")).status, 429) // sandi benar pun ditolak
assert.ok(Number((await db.all("SELECT locked_until FROM users WHERE username = 'desa.pancor'"))[0].locked_until) > Date.now()) // tersimpan di DB, bukan memori
assert.equal((await boot(koor2)).user.username, "desa.pancor") // sesi yang sudah ada tetap jalan
const akunPancor = (await call("GET", "/api/akun?q=pancor", kecC)).rows[0]
assert.equal(akunPancor.terkunci, true)
assert.equal((await call("POST", `/api/akun/${akunPancor.id}/buka-kunci`, kecC, {})).error, null)
assert.equal((await login("desa.pancor", "pancor123")).error, null)
// tebakan serentak tidak menyalip hitungan: tetap hanya 4 yang dijawab "salah" sebelum terkunci
const serbu = await Promise.all(Array.from({ length: 20 }, () => login("desa.pancor", "salah")))
assert.deepEqual([serbu.filter((r) => r.status === 401).length, serbu.filter((r) => r.status === 429).length], [4, 16])
assert.equal((await call("POST", `/api/akun/${akunPancor.id}/buka-kunci`, kecC, {})).error, null)
// nama pengguna yang tak ada juga dibatasi (tanpa membocorkan bahwa akunnya tak ada)
for (let i = 0; i < 5; i++) await login("tidak.ada", "x")
assert.equal((await login("tidak.ada", "x")).status, 429)

// ===================== peran, wizard akun, sandi sementara =====================
const akun = (cookie: string, b: object) => call("POST", "/api/akun", cookie, b)
// koordinator kecamatan membuat koordinator desa di kecamatannya; sandi awal otomatis + wajib ganti
const rSek = await akun(kecC, { role: "koor_desa", nama: "Koordinator Sekarteja", etiket: "Sekarteja", scope: [SEKARTEJA], hp: "0812 3456 7000" })
assert.equal(rSek.error, null)
assert.equal(rSek.akun.username, "desa.sekarteja")
assert.match(rSek.sandi, /^[a-z]{3,8}-\d{4}$/)
assert.deepEqual([rSek.akun.must_change, rSek.akun.hp, rSek.akun.role], [true, "081234567000", "koor_desa"])
assert.ok(!JSON.stringify((await call("GET", "/api/akun", kecC)).rows).includes(rSek.sandi)) // sandi tak bisa dibaca lagi
assert.ok((await db.all("SELECT pass_hash FROM users WHERE username = 'desa.sekarteja'"))[0].pass_hash.startsWith("s1$")) // hanya hash

const sek = await login("desa.sekarteja", rSek.sandi)
assert.deepEqual([sek.error, sek.mustChange], [null, true])
const sek2 = await login("desa.sekarteja", rSek.sandi) // sesi kedua (akan putus saat sandi diganti)
const sekC = sek.cookie!
// sebelum sandi diganti: hanya bootstrap/sandi/logout yang boleh
assert.equal((await boot(sekC)).user.must_change, true)
const blokir = await call("GET", "/api/penerima", sekC)
assert.deepEqual([blokir.status, blokir.kode], [403, "ganti-sandi"])
assert.equal((await call("GET", "/api/kunjungan", sekC)).status, 403)
// aturan sandi baru
for (const [baru, pola] of [["pendek1", /minimal 8/], ["hurufsaja", /huruf dan angka/], ["admin123", /umum/], ["desa.sekarteja1", /nama pengguna/], [rSek.sandi, /berbeda/]] as const)
  assert.match((await call("POST", "/api/sandi", sekC, { lama: rSek.sandi, baru })).error!, pola, baru)
assert.match((await call("POST", "/api/sandi", sekC, { lama: "salah", baru: "sandi-baru-9" })).error!, /lama salah/)
assert.equal((await call("POST", "/api/sandi", sekC, { lama: rSek.sandi, baru: "sekarteja-7" })).error, null)
assert.equal((await boot(sek2.cookie)).user, null) // sesi lain putus saat sandi diganti
assert.equal((await call("GET", "/api/penerima", sekC)).status, 200) // sesi ini tetap, dan kini boleh bekerja
assert.equal((await boot(sekC)).user.must_change, false)
assert.equal((await login("desa.sekarteja", rSek.sandi)).status, 401) // sandi lama mati
const sekarteja = await session("desa.sekarteja", "sekarteja-7")

// siapa boleh membuat apa
const kec = { role: "koor_kec", nama: "X", scope: [SELONG] }
assert.equal((await akun(kecC, kec)).status, 400) // kec hanya membuat desa
assert.equal((await akun(kecC, { role: "koor_desa", nama: "X", scope: ["ID5203090001"] })).status, 400) // desa di kecamatan lain
assert.equal((await akun(kecC, { role: "koor_desa", nama: "X", scope: [PANCOR, "ID5203090001"] })).status, 400) // sebagian di luar
assert.equal((await akun(kecC, { role: "pengamat", nama: "X", scope: [SELONG] })).status, 400)
assert.equal((await akun(koor2, { role: "koor_desa", nama: "X", scope: [PANCOR] })).status, 403) // koordinator desa tak mengelola akun
assert.equal((await akun(amat, { role: "koor_desa", nama: "X", scope: [PANCOR] })).status, 403)
assert.equal((await akun(admin2, { role: "admin", nama: "X", scope: ["ID5203"] })).status, 400) // admin tak membuat admin
assert.equal((await akun(admin2, { role: "koor_kec", nama: "X", scope: ["ID5202010"] })).status, 400) // kabupaten lain
assert.equal((await akun(admin2, { role: "koor_kec", nama: "X", scope: [PANCOR] })).status, 400) // kode bukan setingkat kecamatan
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: ["ID5203079999"] })).status, 400) // desa karangan
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: [] })).status, 400) // tanpa wilayah
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: [PANCOR], hp: "12" })).status, 400)
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: [PANCOR], expires_at: "2020-01-01" })).status, 400)
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: [PANCOR], username: "desa.sekarteja" })).status, 400) // nama pengguna kembar
assert.equal((await akun(admin2, { role: "koor_desa", nama: "X", scope: [PANCOR], username: "A B" })).status, 400)
const rTengah = await akun(sa, { role: "admin", nama: "Admin Lombok Tengah", etiket: "Lombok Tengah", scope: ["ID5202"] }) // hanya Superadmin membuat admin
assert.deepEqual([rTengah.error, rTengah.akun.username], [null, "admin.lombok-tengah"])
// akun dengan username yang bentrok → akhiran .2
assert.equal((await akun(admin2, { role: "koor_desa", nama: "Koor Sekarteja Lain", etiket: "Sekarteja", scope: [SEKARTEJA] })).akun.username, "desa.sekarteja.2")

// admin kabupaten pertama kali masuk dengan sandi sementara, mengganti, lalu dipakai ke depan
const tLogin = await login("admin.lombok-tengah", rTengah.sandi)
assert.equal(tLogin.mustChange, true)
assert.equal((await call("POST", "/api/sandi", tLogin.cookie, { lama: rTengah.sandi, baru: "baruganti1" })).error, null)
const tengah2 = await session("admin.lombok-tengah", "baruganti1") // admin Lombok Tengah

// ===================== pembuatan massal per kecamatan / kabupaten =====================
const massal = (cookie: string, b: object) => call("POST", "/api/akun/massal", cookie, b)
assert.equal((await massal(koor2, { tingkat: "desa", kode: SELONG })).status, 403)
assert.equal((await massal(kecC, { tingkat: "desa", kode: AIKMEL })).status, 403) // kecamatan lain
assert.equal((await massal(kecC, { tingkat: "kec", kode: "ID5203" })).status, 403) // kec tak membuat kec
assert.equal((await massal(kecC, { tingkat: "desa", kode: "ID5203" })).status, 400) // harus kode kecamatan
const m1 = await massal(kecC, { tingkat: "desa", kode: SELONG })
assert.equal(m1.error, null)
assert.equal(m1.dibuat.length, 9) // 12 desa − 3 yang sudah punya koordinator (Pancor, Rakam, Sekarteja)
assert.equal(m1.dilewati, 3)
assert.ok(m1.dibuat.every((d: any) => /^desa\.[a-z0-9.-]+$/.test(d.username) && /^[a-z]{3,8}-\d{4}$/.test(d.sandi)))
assert.equal(new Set(m1.dibuat.map((d: any) => d.username)).size, 9) // username unik
assert.equal((await massal(kecC, { tingkat: "desa", kode: SELONG })).dibuat.length, 0) // diulang: tidak ada yang ganda
const m2 = await massal(admin2, { tingkat: "kec", kode: "ID5203" }) // Lombok Timur: 21 kecamatan, kec.selong sudah ada
assert.deepEqual([m2.dibuat.length, m2.dilewati], [20, 1])
assert.equal((await massal(tengah2, { tingkat: "kec", kode: "ID5203" })).status, 403) // admin kabupaten lain

// daftar akun menurut wilayah dan peran
const listKec = await call("GET", "/api/akun?limit=200", kecC)
assert.ok(listKec.rows.every((u: any) => u.role === "koor_desa" && u.scope.every((s: string) => s.startsWith(SELONG)))) // kec hanya melihat desa di kecamatannya
assert.equal(listKec.total, 12) // desa.pancor, desa.sekarteja, desa.sekarteja.2, + 9 massal
const listAdmin = await call("GET", "/api/akun?limit=200", admin2)
assert.equal(listAdmin.total, 21 + 12 + 1) // 21 kec + 12 desa + pengamat; admin Lombok Tengah dan superadmin tak terlihat
assert.ok(listAdmin.rows.every((u: any) => u.username !== "admin" && !u.username.startsWith("admin.lombok") && u.role !== "superadmin"))
assert.equal((await call("GET", "/api/akun?role=pengamat", admin2)).total, 1)
assert.equal((await call("GET", "/api/akun", koor2)).status, 403) // koordinator desa tak mengelola akun
assert.equal((await call("GET", "/api/akun", amat)).status, 403)
assert.equal((await call("GET", "/api/akun")).status, 401)
const terisi = await call("GET", "/api/akun/terisi", kecC)
assert.ok(terisi.desa[PANCOR] === "desa.pancor" && terisi.desa[SEKARTEJA] && !Object.keys(terisi.desa).some((k) => !k.startsWith(SELONG)))
const idOf = async (cookie: string, username: string) => (await call("GET", `/api/akun?q=${username}&limit=200`, cookie)).rows.find((u: any) => u.username === username)?.id as string

// ===================== reset, nonaktif, kedaluwarsa, ubah, izin per akun =====================
const sekId = await idOf(kecC, "desa.sekarteja")
assert.equal((await call("POST", `/api/akun/${sekId}/reset`, koor2, {})).status, 403) // koordinator desa tak bisa mereset
assert.equal((await call("POST", `/api/akun/${sekId}/reset`, tengah2, {})).status, 404) // admin kabupaten lain tak melihat akunnya
// kecamatan lain (Aikmel) tak berwenang atas desa di Selong
const aikmel = m2.dibuat.find((d: any) => d.username === "kec.aikmel")
const aLogin = await login("kec.aikmel", aikmel.sandi)
await call("POST", "/api/sandi", aLogin.cookie, { lama: aikmel.sandi, baru: "aikmel-pass-1" })
const aikmelC = (await login("kec.aikmel", "aikmel-pass-1")).cookie!
assert.equal((await call("POST", `/api/akun/${sekId}/reset`, aikmelC, {})).status, 404)
// reset oleh atasan: sandi sementara baru, sesi lama putus, wajib ganti, dan kunci dibuka
await db.run("UPDATE users SET failed = 3 WHERE id = ?", [sekId])
const rs = await call("POST", `/api/akun/${sekId}/reset`, kecC, {})
assert.match(rs.sandi, /^[a-z]{3,8}-\d{4}$/)
assert.equal((await boot(sekarteja)).user, null) // sesi lama putus
assert.equal((await login("desa.sekarteja", "sekarteja-7")).status, 401)
assert.equal((await login("desa.sekarteja", rs.sandi)).mustChange, true)
const slogin = await login("desa.sekarteja", rs.sandi)
await call("POST", "/api/sandi", slogin.cookie, { lama: rs.sandi, baru: "sekarteja-8" })
const sekarteja2 = (await login("desa.sekarteja", "sekarteja-8")).cookie! // koordinator Sekarteja: pemilik wilayah data Ani
assert.equal(Number((await db.all("SELECT failed FROM users WHERE id = ?", [sekId]))[0].failed), 0)

// nonaktif → keluar dari semua perangkat; aktif lagi → boleh masuk
const sek2Id = await idOf(kecC, "desa.sekarteja.2")
const s2 = await login("desa.sekarteja.2", (await call("POST", `/api/akun/${sek2Id}/reset`, kecC, {})).sandi)
assert.equal((await call("POST", `/api/akun/${sek2Id}/aktif`, kecC, { aktif: false })).error, null)
assert.equal((await boot(s2.cookie)).user, null)
assert.equal((await login("desa.sekarteja.2", "x")).status, 401)
assert.equal((await call("POST", `/api/akun/${sek2Id}/aktif`, kecC, { aktif: true })).error, null)

// kedaluwarsa: masa berlaku lewat → sesi lama tak berlaku dan tak bisa masuk (kode kedaluwarsa)
const besok = new Date(Date.now() + 864e5).toISOString().slice(0, 10)
const rExp = await akun(admin2, { role: "pengamat", nama: "Pengamat Sementara", scope: ["ID5203"], expires_at: besok })
assert.equal(rExp.akun.expires_at, besok)
const eLogin = await login(rExp.akun.username, rExp.sandi)
await call("POST", "/api/sandi", eLogin.cookie, { lama: rExp.sandi, baru: "sementara-5" })
const eC = (await login(rExp.akun.username, "sementara-5")).cookie!
assert.equal((await boot(eC)).user.username, rExp.akun.username)
assert.equal((await call("PUT", `/api/akun/${rExp.akun.id}`, admin2, { expires_at: "2020-01-01" })).error, null) // mengakhiri akses lebih awal
assert.equal((await boot(eC)).user, null)
const kdl = await login(rExp.akun.username, "sementara-5")
assert.deepEqual([kdl.status, kdl.kode], [403, "kedaluwarsa"])

// ubah akun: nama/HP/wilayah; menyempit boleh, keluar kecamatan tidak
const pId = await idOf(kecC, "desa.pancor")
assert.equal((await call("PUT", `/api/akun/${pId}`, kecC, { nama: "Koordinator Pancor", hp: "081200000001", scope: [PANCOR] })).error, null)
assert.equal((await call("PUT", `/api/akun/${pId}`, kecC, { scope: [PANCOR, "ID5203090001"] })).status, 403) // desa di luar kecamatan
assert.equal((await call("PUT", `/api/akun/${pId}`, kecC, { scope: [SELONG] })).status, 403) // kode kecamatan bukan scope desa
assert.equal((await call("PUT", `/api/akun/${pId}`, kecC, { scope: [PANCOR, "ID5203070008"], username: "desa.sekarteja" })).status, 400) // username kembar
assert.equal((await call("PUT", `/api/akun/${pId}`, kecC, { scope: [PANCOR, "ID5203070008"] })).error, null) // kembali seperti semula
assert.equal((await call("PUT", `/api/akun/${pId}`, koor2, { nama: "x" })).status, 403)

// izin per akun: hanya yang dimiliki pemberi; yang tak dimiliki dibuang diam-diam
assert.equal((await call("PUT", `/api/akun/${pId}`, admin2, { izin_tambah: ["verifikasi", "ekspor.langsung", "pengaturan", "bukan-izin"] })).error, null)
const kini = (await call("GET", "/api/akun?q=desa.pancor", admin2)).rows[0]
assert.deepEqual(kini.izin_tambah, ["verifikasi"]) // ekspor.langsung & pengaturan bukan milik admin → tak bisa diberikan
assert.deepEqual((await boot(koor2)).user.izin_tambah, ["verifikasi"]) // berlaku ke akun itu
assert.equal((await call("PUT", `/api/akun/${pId}`, admin2, { izin_tambah: [] })).error, null) // kembalikan

// ===================== sesi milik sendiri =====================
const sesi1 = await call("GET", "/api/sesi", admin2)
assert.equal(sesi1.rows.filter((r: any) => r.ini).length, 1)
const lain = await session("admin", "admin123")
const sesi2 = await call("GET", "/api/sesi", admin2)
assert.equal(sesi2.rows.length, sesi1.rows.length + 1)
assert.equal((await call("DELETE", `/api/sesi/${sesi2.rows.find((r: any) => !r.ini).id}`, admin2)).error, null)
assert.ok([admin2, lain].some(async () => true))
assert.equal((await call("DELETE", "/api/sesi/zzzz", admin2)).status, 400)
await session("admin", "admin123")
assert.equal((await call("POST", "/api/sesi/keluar-lain", admin2, {})).error, null)
assert.equal((await call("GET", "/api/sesi", admin2)).rows.length, 1) // tinggal sesi ini
assert.equal((await boot(admin2)).user.username, "admin")

// ===================== log audit =====================
const log = await call("GET", "/api/log?limit=200", sa)
const aksi = new Set(log.rows.map((r: any) => r.aksi))
for (const a of ["login.ok", "login.gagal", "login.terkunci", "akun.buat", "akun.reset", "akun.buka-kunci", "akun.ubah", "akun.nonaktifkan", "akun.aktifkan", "sandi.ganti", "logout"]) assert.ok(aksi.has(a), `log tak memuat ${a}`)
const isiLog = log.rows.map(({ id, user_id, target_id, ...row }: any) => row)
assert.ok(!/\d{16}/.test(JSON.stringify(isiLog)), "log memuat deret 16 digit (NIK?)")
assert.ok(!JSON.stringify(log).includes("sekarteja-7")) // sandi tak pernah masuk log
const lAdmin = await call("GET", "/api/log?limit=200", admin2)
assert.ok(lAdmin.rows.length > 0 && lAdmin.rows.every((r: any) => r.wilayah.startsWith("ID5203") || r.user_nama === "Admin Lombok Timur")) // wilayahnya + miliknya
assert.ok(!lAdmin.rows.some((r: any) => r.wilayah.startsWith("ID5202")))
assert.ok(lAdmin.rows.every((r: any) => r.ip === "")) // IP hanya untuk Superadmin
assert.ok((await call("GET", "/api/log?limit=200", koor2)).rows.every((r: any) => r.user_nama === "Koordinator Pancor")) // koordinator desa: hanya miliknya
assert.ok((await call("GET", "/api/log?limit=200", amat)).rows.every((r: any) => r.user_nama === "Pengamat Lombok Timur"))
assert.ok((await call("GET", "/api/log?aksi=akun.", sa)).rows.every((r: any) => r.aksi.startsWith("akun.")))
assert.equal((await call("GET", "/api/log")).status, 401)
assert.equal((await call("GET", "/api/log/sorotan", sa)).error, undefined)
assert.equal((await call("GET", "/api/log/sorotan", kecC)).status, 200)
assert.equal((await call("GET", "/api/log/sorotan", koor2)).status, 403)
assert.equal((await call("GET", "/api/log/sorotan", amat)).status, 403)
assert.ok((await call("GET", "/api/log/sorotan", sa)).loginGagal.length > 0)
assert.equal((await call("GET", `/api/akun/${pId}/aktivitas`, kecC)).rows.length > 0, true)
assert.equal((await call("GET", `/api/akun/${pId}/aktivitas`, tengah2)).status, 404)
assert.ok((await call("GET", "/api/aktivitas-saya", koor2)).rows.every((r: any) => r.aksi))

// ===================== penerima beasiswa =====================
const NIK = "5203071506950001" // sintetis: laki-laki, Selong, lahir 15-06-1995
const NIK2 = "5203075506960002"
const NIK3 = "5202011506970003"
const form = (o: object = {}) => ({
  nik: NIK, nama: "Budi Santoso", alamat: "Jl. Mawar 1", rt: "004", rw: "002", desa: PANCOR, sekolah: "SMAN 1 Selong", jenjang: "SMA",
  kelas: "XI", program: "Beasiswa 2026", tahun: 2026, status: "aktif", hp: "+62 812-3456-7890", wali: "Ibu Budi", sosmed: { instagram: "@budi.s" }, catatan: "", ...o,
})
const list = (cookie: string | undefined, qs = "") => call("GET", `/api/penerima${qs}`, cookie)

// membuat: di wilayah sendiri → langsung sah; wilayah dihitung server
const p1 = await call("POST", "/api/penerima", koor2, form())
assert.deepEqual([p1.error, p1.pending], [null, false])
const got = await call("GET", `/api/penerima/${p1.id}`, koor2)
assert.equal(got.nik, "5203••••••••0001") // detail TIDAK lagi memuat NIK utuh; harus dibuka lewat POST /:id/nik (tercatat)
assert.ok(!JSON.stringify(got).includes(NIK) && got.nikBisaDibuka === true && got.luar === false)
assert.deepEqual([got.jk, got.lahir, got.kec, got.kab, got.verifikasi], ["L", "1995-06-15", "ID5203070", "ID5203", "ok"])
assert.equal(got.hp, "081234567890") // dinormalkan
assert.equal(got.sosmed.instagram, "https://www.instagram.com/budi.s")
// klien tak bisa memaksakan jk/kecamatan: kolom itu diabaikan
const forged = await call("POST", "/api/penerima", koor2, form({ nik: "5203075506990009", nama: "Siti", jk: "L", kec: "ID9", kab: "ID9", tgl_lahir: "1900-01-01" }))
const siti = await call("GET", `/api/penerima/${forged.id}`, koor2)
assert.deepEqual([siti.jk, siti.lahir, siti.kec], ["P", "1999-06-15", "ID5203070"])

// daftar: NIK tersamar, tanpa kolom rahasia
const l1 = await list(koor2)
assert.equal(l1.total, 2)
assert.equal(l1.rows.find((r: any) => r.id === p1.id).nik, "5203••••••••0001")
assert.ok(!JSON.stringify(l1).includes("nik_enc") && !JSON.stringify(l1).includes(NIK))

// duplikat
const dup = await call("POST", "/api/penerima", koor2, form({ nama: "Lain" }))
assert.deepEqual([dup.status, dup.id], [409, p1.id]) // di wilayahnya: boleh tahu siapa
const dupLain = await call("POST", "/api/penerima", tengah2, form({ desa: PRAYA }))
assert.equal(dupLain.status, 409)
assert.equal(dupLain.id, undefined) // di wilayah lain: tak membocorkan siapa

// Balapan saat menyimpan NIK yang sama tetap dikenali sebagai duplikat, tetapi kegagalan DB lain tidak boleh menyamar sebagai duplikat.
const asliCari = PenerimaRepo.prototype.cariHash
const asliTambah = PenerimaRepo.prototype.tambah
let melewatiPemeriksaanAwal = true
PenerimaRepo.prototype.cariHash = async function (this: PenerimaRepo, hash: string) {
  if (melewatiPemeriksaanAwal) return (melewatiPemeriksaanAwal = false), undefined // pemeriksaan awal "tidak melihat" baris yang sudah ada
  return asliCari.call(this, hash)
}
let raced: Res
try {
  raced = await call("POST", "/api/penerima", koor2, form({ nama: "Balapan" })) // ditolak oleh kunci unik MySQL yang asli
} finally {
  PenerimaRepo.prototype.cariHash = asliCari
}
assert.deepEqual([raced.status, raced.id], [409, p1.id])

PenerimaRepo.prototype.tambah = async () => {
  throw new Error("storage unavailable")
}
let failedSave: Res
try {
  failedSave = await call("POST", "/api/penerima", koor2, form({ nik: "5203071506950090", nama: "Gagal simpan" }))
} finally {
  PenerimaRepo.prototype.tambah = asliTambah
}
assert.deepEqual([failedSave.status, failedSave.error], [500, "Terjadi kesalahan di server. Coba lagi."])

// validasi di server
for (const [why, o] of Object.entries({
  nikPendek: { nik: "52030715069500", nama: "X" }, nikTglSalah: { nik: "5203073102950005" }, namaKosong: { nik: "5203071506950010", nama: " " },
  desaKarangan: { nik: "5203071506950011", desa: "ID5203079999" }, hpSalah: { nik: "5203071506950012", hp: "123" },
  sosmedJahat: { nik: "5203071506950013", sosmed: { instagram: "javascript:alert(1)" } }, statusAneh: { nik: "5203071506950014", status: "hantu" },
  tahunAneh: { nik: "5203071506950015", tahun: 1999 }, rtAneh: { nik: "5203071506950016", rt: "abcd" }, jenjangAneh: { nik: "5203071506950017", jenjang: "SD++" },
  namaPanjang: { nik: "5203071506950018", nama: "x".repeat(121) },
}))
  assert.equal((await call("POST", "/api/penerima", koor2, form(o))).status, 400, why)
assert.equal((await call("POST", "/api/penerima", undefined, form({ nik: NIK2 }))).status, 401) // tanpa masuk

// di luar wilayah: tersimpan langsung sah di wilayah pemilik; pengunggah tetap melihatnya (oranye) dan baca-saja
const p2 = await call("POST", "/api/penerima", koor2, form({ nik: NIK2, nama: "Ani", desa: SEKARTEJA })) // Lombok Timur, bukan desa koordinator
const p3 = await call("POST", "/api/penerima", koor2, form({ nik: NIK3, nama: "Dewi", desa: PRAYA })) // kabupaten lain
assert.deepEqual([p2.error, p2.pending, p3.pending], [null, true, true])
const lk = await list(koor2)
assert.equal(lk.total, 4) // Budi + Siti (wilayahnya) + Ani + Dewi (di luar wilayah, tetap terlihat oleh pengunggah)
assert.deepEqual(lk.rows.map((r: any) => [r.nama, r.luar]).sort(), [["Ani", true], ["Budi Santoso", false], ["Dewi", true], ["Siti", false]])
assert.deepEqual((await list(koor2, "?luar=1")).rows.map((r: any) => r.nama).sort(), ["Ani", "Dewi"]) // saringan "di luar wilayah"
const dAni = await call("GET", `/api/penerima/${p2.id}`, koor2)
assert.deepEqual([dAni.status, dAni.luar, dAni.nikBisaDibuka], [200, true, false]) // bisa dilihat, tak bisa membuka NIK-nya
assert.equal((await call("POST", `/api/penerima/${p2.id}/nik`, koor2, {})).status, 404) // wilayah lain: NIK tak bisa dibuka
assert.equal((await call("PUT", `/api/penerima/${p2.id}`, koor2, form({ nik: NIK2, desa: SEKARTEJA, nama: "Ani X" }))).status, 404) // baca-saja bagi pengunggah
assert.equal((await call("GET", "/api/ringkas/penerima", koor2)).total, 2) // yang di luar wilayah TIDAK dihitung sebagai pekerjaannya
const la = await list(admin2) // admin Lombok Timur: melihat Budi, Siti, Ani
assert.equal(la.total, 3)
assert.deepEqual([la.rows.find((r: any) => r.id === p2.id).verifikasi, la.rows.find((r: any) => r.id === p2.id).masuk], ["ok", false]) // atasan melihatnya sebagai data bawahan biasa
assert.deepEqual((await list(tengah2)).rows.map((r: any) => r.nama), ["Dewi"]) // hanya Lombok Tengah
assert.equal((await list(sa)).total, 4)
// pemilik wilayah (koordinator Sekarteja) melihat data Ani sebagai MILIKNYA, ditandai kiriman dari wilayah lain (biru)
const ani = (await list(sekarteja2)).rows.find((r: any) => r.nama === "Ani")
assert.deepEqual([ani.luar, ani.masuk], [false, true])
// cek NIK (untuk banner duplikat)
assert.deepEqual(await call("GET", `/api/penerima/cek-nik?nik=${NIK}`, koor2).then((r) => [r.ada, r.id, r.nama]), [true, p1.id, "Budi Santoso"])
assert.deepEqual(await call("GET", `/api/penerima/cek-nik?nik=${NIK3}`, koor2).then((r) => [r.ada, r.id, r.nama]), [true, undefined, undefined]) // wilayah lain
assert.equal((await call("GET", "/api/penerima/cek-nik?nik=5203071506950099", koor2)).ada, false)
assert.equal((await call("GET", `/api/penerima/cek-nik?nik=${NIK}`)).status, 401)

// ubah: NIK sama milik sendiri boleh; pindah ke luar wilayah → tetap sah, kini oranye bagi pembuat
const up = await call("PUT", `/api/penerima/${p1.id}`, koor2, form({ nama: "Budi S.", desa: SEKARTEJA }))
assert.deepEqual([up.error, up.pending], [null, true])
assert.equal((await call("GET", `/api/penerima/${p1.id}`, koor2)).luar, true) // pindah ke luar wilayah: kini merah bagi pembuatnya
assert.equal((await call("PUT", `/api/penerima/${p1.id}`, tengah2, form())).status, 404) // bukan wilayahnya
assert.equal((await call("PUT", `/api/penerima/${p1.id}`, admin2, form({ nama: "Budi S.", desa: PANCOR }))).pending, false) // admin mengembalikan
assert.equal((await call("GET", `/api/penerima/${p1.id}`, admin2)).verifikasi, "ok")
assert.equal((await call("PUT", `/api/penerima/${p1.id}`, admin2, form({ nik: NIK2 }))).status, 409) // NIK milik orang lain

// cari & saring
assert.deepEqual((await list(admin2, `?q=${NIK}`)).rows.map((r: any) => r.nama), ["Budi S."]) // NIK utuh dicocokkan lewat hash
assert.equal((await list(admin2, "?q=ani")).total, 1)
assert.equal((await list(admin2, "?jenjang=SMA")).total, 3)
assert.equal((await list(admin2, "?jenjang=SD")).total, 0)
assert.equal((await list(admin2, "?desa=ID5203070009")).total, 2)
assert.equal((await list(admin2, `?q=${encodeURIComponent("' OR 1=1 --")}`)).total, 0) // bukan injeksi
assert.equal((await list(undefined)).status, 401)

// NIK tidak pernah tersimpan polos
const stored = JSON.stringify(await db.all("SELECT nik_enc, nik_hash, nik_mask FROM penerima"))
assert.ok(!stored.includes(NIK) && !stored.includes(NIK2) && !stored.includes(NIK3))

// ===================== buka NIK utuh (selalu tercatat) =====================
const buka = (cookie: string, id: string) => call("POST", `/api/penerima/${id}/nik`, cookie, {})
const b1 = await buka(koor2, p1.id) // p1: dibuat koor2, kini di Pancor
assert.deepEqual([b1.error, b1.nik], [null, NIK])
assert.equal((await buka(admin2, p1.id)).nik, NIK) // admin boleh
assert.equal((await buka(kecC, p1.id)).nik, NIK) // koordinator kecamatan boleh
assert.equal((await buka(amat, p1.id)).status, 403) // pengamat tidak pernah
assert.equal((await buka(tengah2, p1.id)).status, 404) // wilayah lain
assert.equal((await buka(koor2, "tidak-ada")).status, 404)
assert.equal((await buka(undefined as unknown as string, p1.id)).status, 401)
const pAdm = await call("POST", "/api/penerima", admin2, form({ nik: "5203071506950021", nama: "Dibuat Admin" })) // dibuat admin di Pancor
assert.equal((await buka(koor2, pAdm.id)).status, 403) // koordinator desa hanya data BUATANNYA sendiri
assert.equal((await call("GET", `/api/penerima/${pAdm.id}`, koor2)).nikBisaDibuka, false)
assert.equal((await buka(admin2, pAdm.id)).nik, "5203071506950021")
const jejak = await call("GET", "/api/log?aksi=nik.buka&limit=100", sa)
assert.deepEqual(new Set(jejak.rows.filter((r: any) => r.target_id === p1.id).map((r: any) => r.user_nama)), new Set(["Koordinator Pancor", "Admin Lombok Timur", "Koordinator Kec. Selong"]))
assert.ok(jejak.rows.every((r: any) => r.target_jenis === "penerima" && r.wilayah.startsWith("ID52")))
assert.ok(!/\d{16}/.test(JSON.stringify(jejak.rows.map(({ id, user_id, target_id, ...row }: any) => row)))) // jejaknya mencatat SIAPA dan DATA MANA, bukan NIK-nya (ID acak bisa berisi 16 digit)
// GAGAL-TERTUTUP: bila log audit tak bisa ditulis, NIK tidak boleh keluar
await db.run("ALTER TABLE audit_log RENAME TO audit_log_x")
const tutup = await app.request(`/api/penerima/${p1.id}/nik`, { method: "POST", headers: { "content-type": "application/json", cookie: admin2 }, body: "{}" })
const teks = await tutup.text()
await db.run("ALTER TABLE audit_log_x RENAME TO audit_log")
assert.equal(tutup.status, 500)
assert.ok(!teks.includes(NIK) && !teks.includes("nik"))
// batas 30 pembukaan per jam per pengguna, juga bila diminta serentak
const ramai = await Promise.all(Array.from({ length: 40 }, () => buka(sa, p1.id)))
assert.deepEqual([ramai.filter((r) => r.status === 200).length, ramai.filter((r) => r.status === 429).length], [30, 10])

// ===================== pengamat: baca saja, nomor tersamar =====================
const lamat = await list(amat)
const ladm = await list(admin2)
assert.equal(lamat.total, ladm.total) // wilayah yang sama (Lombok Timur)
assert.equal(lamat.rows.find((r: any) => r.id === p1.id).hp, "0812••••7890") // HP tersamar untuk pengamat
assert.equal(ladm.rows.find((r: any) => r.id === p1.id).hp, "081234567890") // utuh untuk yang berhak
assert.equal((await call("POST", "/api/penerima", amat, form({ nik: "5203071506950031" }))).status, 403)
assert.equal((await call("PUT", `/api/penerima/${p1.id}`, amat, form())).status, 403)
assert.equal((await call("POST", "/api/penerima/import", amat, { rows: [{ nik: "5203071506950032", nama: "X", desa: PANCOR }] })).status, 403)
assert.equal((await call("POST", "/api/kunjungan", amat, {})).status, 403)
assert.equal((await call("POST", "/api/kontak", amat, {})).status, 403)

// ===================== impor massal =====================
const imp = (cookie: string | undefined, rows: unknown, dry = false) => call("POST", "/api/penerima/import", cookie, { rows, dry })
const baris = (nik: string, o: object = {}) => ({ nik, nama: "Impor " + nik.slice(-4), desa: PANCOR, ...o })
assert.equal((await imp(undefined, [baris("5203071506960001")])).status, 401)
assert.equal((await imp(koor2, [])).status, 400)
assert.equal((await imp(koor2, Array.from({ length: 101 }, (_, i) => baris("5203071506961" + String(i).padStart(3, "0"))))).status, 400)

const X1 = "5203071506960011", X2 = "5203075506960012"
const paket = [baris(X1), baris(NIK), baris("123"), baris(X2, { desa: SEKARTEJA })] // baru, duplikat, tak sah, di luar wilayah
const before = (await list(koor2)).total
const dry = await imp(koor2, paket, true)
assert.deepEqual(dry.hasil.map((h: any) => [h.ok, h.pending ?? h.duplikat]), [[true, false], [false, true], [false, false], [true, true]])
assert.equal((await list(koor2)).total, before) // uji coba tidak menulis apa pun

const real = await imp(koor2, paket)
assert.deepEqual(real.hasil.map((h: any) => h.ok), [true, false, false, true])
assert.equal((await list(koor2)).total, before + 2) // X1 (wilayahnya) + X2 (di luar wilayah: tetap terlihat, merah)
assert.equal((await list(koor2, "?luar=1")).rows.filter((r: any) => r.nama === "Impor 0012").length, 1)
assert.deepEqual((await list(admin2, "?q=Impor")).rows.map((r: any) => [r.sumber, r.verifikasi]).sort(), [["excel", "ok"], ["excel", "ok"]])
assert.deepEqual((await imp(koor2, paket)).hasil.map((h: any) => h.ok), [false, false, false, false]) // impor ulang: semuanya duplikat/tak sah
assert.equal((await imp(koor2, [baris("5203071506960013", { sumber: "manual" })])).hasil[0].ok, true)
assert.equal((await list(admin2, "?q=0013")).rows[0].sumber, "excel") // sumber dipaksa server

const seratus = await imp(koor2, Array.from({ length: 100 }, (_, i) => baris("520307150696" + (1000 + i))))
assert.equal(seratus.hasil.filter((h: any) => h.ok).length, 100)
assert.equal((await list(admin2, "?q=Impor")).total, 103)

// templat pemetaan: milik pembuat saja
const fmt = (cookie: string, b: object) => call("POST", "/api/impor/format", cookie, b)
assert.equal((await fmt(koor2, { nama: "Format A", mapping: { namasiswa: "nama", noktp: "nik" } })).error, null)
assert.equal((await fmt(koor2, { nama: "format a", mapping: { namasiswa: "nama", noktp: "nik", kel: "desa" } })).error, null) // nama sama = ganti
const t1 = await call("GET", "/api/impor/format", koor2)
assert.deepEqual([t1.templat.length, Object.keys(t1.templat[0].mapping).length], [1, 3])
assert.deepEqual((await call("GET", "/api/impor/format", admin2)).templat, []) // petugas lain tak melihatnya
assert.equal((await fmt(admin2, { nama: "Format A", mapping: { x: "nik" } })).error, null) // nama sama di akun lain: terpisah
assert.equal((await call("GET", "/api/impor/format", koor2)).templat[0].mapping.x, undefined)
for (const bad of [{ nama: "", mapping: { a: "nik" } }, { nama: "X", mapping: {} }, { nama: "X", mapping: { a: "bukan-kolom" } }, { nama: "X", mapping: [] }, { nama: "x".repeat(81), mapping: { a: "nik" } }])
  assert.equal((await fmt(koor2, bad)).status, 400)
assert.equal((await call("GET", "/api/impor/format")).status, 401)

// ===================== kunjungan, kontak, ringkasan =====================
const kv = (o: object = {}) => ({
  tanggal: "2026-11-20", mulai: "09:30", selesai: "11:00", lat: -8.65, lng: 116.53, desa: PANCOR, tujuan: "Silaturahmi",
  catatan: "Bertemu kepala dusun", tautan: "", penerima: [p1.id], kontak: null, ...o,
})
const kontakBaru = { nama: "Pak Ahmad", jabatan: "Kepala Dusun", hp: "+62 812 000 111 22", sosmed: { instagram: "@pak.ahmad" } }
assert.equal((await call("POST", "/api/kunjungan", undefined, kv())).status, 401)

const v1 = await call("POST", "/api/kunjungan", koor2, kv({ kontak: kontakBaru }))
assert.equal(v1.error, null)
const l1k = await call("GET", "/api/kunjungan", koor2)
assert.equal(l1k.total, 1)
assert.deepEqual([l1k.rows[0].tanggal, l1k.rows[0].kec, l1k.rows[0].kab, l1k.rows[0].oleh, l1k.rows[0].penerima.map((p: any) => p.nama)], ["2026-11-20", "ID5203070", "ID5203", "Koordinator Pancor", ["Budi S."]])
assert.deepEqual([l1k.rows[0].kontak.nama, l1k.rows[0].kontak.hp], ["Pak Ahmad", "081200011122"]) // kontak baru tersimpan otomatis, HP dinormalkan
const kon = await call("GET", `/api/kontak?desa=${PANCOR}`, koor2)
assert.deepEqual([kon.rows.length, kon.rows[0].sosmed.instagram], [1, "https://www.instagram.com/pak.ahmad"])

// validasi di server
for (const [why, o] of Object.entries({
  tglMustahil: { tanggal: "2026-02-30" }, tglMasaDepan: { tanggal: "2999-01-01" }, tglFormat: { tanggal: "20-11-2026" }, jamSalah: { mulai: "25:00" },
  selesaiSebelumMulai: { selesai: "09:00" }, lokasiNol: { lat: 0, lng: 0 }, lokasiTeks: { lat: "-8.6" }, lokasiLuarNtb: { lat: -6.2, lng: 106.8 },
  desaKarangan: { desa: "ID5203079999" }, tujuanAneh: { tujuan: "Liburan" }, catatanPanjang: { catatan: "x".repeat(1001) },
  tautanJahat: { tautan: "javascript:alert(1)" }, tautanFtp: { tautan: "ftp://x.com/a" }, penerimaBanyak: { penerima: Array.from({ length: 51 }, (_, i) => "p" + i) },
  penerimaGaib: { penerima: ["tidak-ada"] }, penerimaLuarWilayah: { penerima: [p3.id] }, kontakHpSalah: { kontak: { ...kontakBaru, hp: "12" } }, kontakTanpaNama: { kontak: { nama: " ", hp: "" } },
  kontakAsing: { kontak: { id: "tidak-ada" } },
}))
  assert.equal((await call("POST", "/api/kunjungan", koor2, kv(o))).status, 400, why)
assert.equal((await call("POST", "/api/kunjungan", koor2, kv({ desa: SEKARTEJA }))).status, 403) // desa di luar wilayahnya
assert.equal((await call("POST", "/api/kunjungan", koor2, kv({ tautan: "https://www.instagram.com/p/abc123" }))).error, null) // tautan dokumentasi sah
assert.equal((await call("POST", "/api/kunjungan", koor2, kv({ kontak: { id: kon.rows[0].id }, tanggal: "2026-11-21", mulai: "08:00" }))).error, null) // kontak yang sudah ada

// ubah/hapus: pembuat atau admin berwenang; koordinator lain/admin kabupaten lain tidak
const vAdmin = await call("POST", "/api/kunjungan", admin2, kv({ tanggal: "2026-11-22", penerima: [] }))
assert.equal(vAdmin.error, null)
assert.equal((await call("PUT", `/api/kunjungan/${v1.id}`, koor2, kv({ tujuan: "Survei", kontak: { id: kon.rows[0].id } }))).error, null)
assert.equal((await call("PUT", `/api/kunjungan/${vAdmin.id}`, koor2, kv({ tanggal: "2026-11-22" }))).status, 403) // bukan miliknya
assert.equal((await call("DELETE", `/api/kunjungan/${vAdmin.id}`, koor2)).status, 403)
assert.equal((await call("PUT", `/api/kunjungan/${v1.id}`, tengah2, kv())).status, 404) // kabupaten lain tak melihatnya
assert.equal((await call("PUT", `/api/kunjungan/${v1.id}`, admin2, kv({ tujuan: "Sosialisasi", penerima: [] }))).error, null) // admin boleh
assert.equal((await call("GET", "/api/kunjungan", admin2).then((r) => r.rows.find((x: any) => x.id === v1.id).penerima.length)), 0) // tautan penerima ikut diganti

// daftar: lingkup, rentang tanggal, desa, halaman
assert.equal((await call("GET", "/api/kunjungan", tengah2)).total, 0)
const semua = await call("GET", "/api/kunjungan", admin2)
assert.equal(semua.total, 4)
assert.deepEqual(semua.rows.map((r: any) => r.tanggal), ["2026-11-22", "2026-11-21", "2026-11-20", "2026-11-20"]) // terbaru dulu
assert.equal((await call("GET", "/api/kunjungan?dari=2026-11-21&sampai=2026-11-21", admin2)).total, 1)
assert.equal((await call("GET", `/api/kunjungan?desa=${PANCOR}&limit=2&offset=1`, admin2)).rows.length, 2)
assert.equal((await call("GET", "/api/kunjungan", sa)).total, 4)
assert.equal((await call("GET", "/api/kunjungan")).status, 401)

// ringkasan per desa cocok dengan data aslinya
const ring = await call("GET", "/api/ringkas/desa", admin2)
const pancor = ring.rows.find((r: any) => r.desa === PANCOR)
assert.deepEqual([pancor.kunjungan, pancor.terakhir, pancor.kontak], [4, "2026-11-22", 1])
assert.equal(pancor.penerima, (await list(admin2, `?desa=${PANCOR}&verifikasi=ok`)).total) // hanya penerima yang sudah sah
assert.ok(!(await call("GET", "/api/ringkas/desa", tengah2)).rows.some((r: any) => r.desa === PANCOR)) // lingkup dihormati
assert.equal((await call("GET", "/api/ringkas/desa")).status, 401)

// kontak wilayah
const kc = (cookie: string, b: object, id?: string) => call(id ? "PUT" : "POST", id ? `/api/kontak/${id}` : "/api/kontak", cookie, b)
assert.equal((await kc(koor2, { desa: SEKARTEJA, nama: "X", hp: "", jabatan: "", sosmed: {} })).status, 403) // desa di luar wilayah
assert.equal((await kc(koor2, { desa: PANCOR, nama: "X", hp: "abc", jabatan: "", sosmed: {} })).status, 400)
assert.equal((await kc(koor2, { desa: PANCOR, nama: "X", hp: "", jabatan: "", sosmed: { facebook: "https://evil.com/x" } })).status, 400)
assert.equal((await kc(koor2, { desa: "ID9", nama: "X", hp: "", jabatan: "", sosmed: {} })).status, 403)
const kNew = await kc(koor2, { desa: PANCOR, nama: "Bu Sari", jabatan: "Kepala Desa", hp: "081111111111", sosmed: {} })
assert.equal(kNew.error, null)
assert.equal((await kc(koor2, { desa: PANCOR, nama: "Bu Sari Dewi", jabatan: "Kepala Desa", hp: "081111111111", sosmed: {} }, kNew.id)).error, null)
assert.equal((await kc(tengah2, { desa: PRAYA, nama: "Y", hp: "", jabatan: "", sosmed: {} }, kNew.id)).status, 404) // kontak milik wilayah lain
assert.deepEqual((await call("GET", "/api/kontak?q=sari", koor2)).rows.map((r: any) => r.nama), ["Bu Sari Dewi"])
assert.equal((await call("GET", "/api/kontak", tengah2)).rows.length, 0)

// hapus kunjungan membersihkan tautan penerimanya
const vDel = await call("POST", "/api/kunjungan", koor2, kv({ tanggal: "2026-11-23", penerima: [p1.id, forged.id] }))
assert.equal((await db.all("SELECT * FROM kunjungan_penerima WHERE kunjungan_id = ?", [vDel.id])).length, 2)
assert.equal((await call("DELETE", `/api/kunjungan/${vDel.id}`, koor2)).error, null)
assert.equal((await db.all("SELECT * FROM kunjungan_penerima WHERE kunjungan_id = ?", [vDel.id])).length, 0)
assert.equal((await call("DELETE", `/api/kunjungan/${vDel.id}`, koor2)).status, 404)

// ringkasan penerima untuk Beranda cocok dengan daftar aslinya
const rp = await call("GET", "/api/ringkas/penerima", admin2)
assert.equal(rp.total, (await list(admin2, "?verifikasi=ok")).total)
assert.equal(rp.perJenjang.SMA, (await list(admin2, "?verifikasi=ok&jenjang=SMA")).total)
assert.equal(Object.values(rp.perStatus as Record<string, number>).reduce((a, b) => a + b, 0), rp.total)
assert.equal((await call("GET", "/api/ringkas/penerima", tengah2)).total, 1) // admin kabupaten lain: Dewi (kiriman dari Lombok Timur) langsung dihitung di wilayahnya
assert.equal((await call("GET", "/api/ringkas/penerima")).status, 401)

// tulisan beruntun satu transaksi: bila tautan penerima gagal, kunjungan dan kontak barunya tidak tersimpan setengah
const hitungKv = async () => [(await call("GET", "/api/kunjungan?limit=1", sa)).total, (await call("GET", "/api/kontak?limit=1", sa)).total]
const sebelumGagal = await hitungKv()
await db.run("ALTER TABLE kunjungan_penerima RENAME TO kunjungan_penerima_x")
const setengah = await call("POST", "/api/kunjungan", koor2, kv({ tanggal: "2026-11-24", kontak: { ...kontakBaru, nama: "Kontak Gagal" } }))
await db.run("ALTER TABLE kunjungan_penerima_x RENAME TO kunjungan_penerima")
assert.equal(setengah.status, 500)
assert.deepEqual(await hitungKv(), sebelumGagal)

// skema Drizzle harus sama dengan kolom asli
for (const t of Object.values(skema)) {
  const cfg = getTableConfig(t as MySqlTable)
  const asli = await db.all("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?", [cfg.name])
  assert.deepEqual(cfg.columns.map((x) => x.name).sort(), asli.map((r) => r.c).sort(), cfg.name)
}
// indeks untuk saringan yang dipakai setiap daftar
const indeks = new Set((await db.all("SELECT index_name AS i FROM information_schema.statistics WHERE table_schema = DATABASE()")).map((r) => r.i))
for (const i of ["i_penerima_desa", "i_penerima_kec", "i_penerima_kab", "i_penerima_jenis", "i_penerima_updated", "i_audit_ts", "i_audit_user", "i_berkas_penerima", "i_riwayat_penerima"]) assert.ok(indeks.has(i), `indeks ${i} tidak ada`)
await migrate(db, { nikKey: NIK_KEY }) // aman diulang
// lapisan: hanya repo (dan core) yang menyentuh Drizzle
for (const f of readdirSync(new URL("./modul", import.meta.url), { recursive: true }) as string[])
  if (/(routes|service)\.ts$/.test(f)) assert.ok(!readFileSync(new URL("./modul/" + f.replaceAll("\\", "/"), import.meta.url), "utf8").includes("drizzle-orm"), f)

// pengamat melihat kontak dengan nomor tersamar
const hpAhmad = async (cookie: string) => (await call("GET", `/api/kontak?desa=${PANCOR}`, cookie)).rows.find((r: any) => r.nama === "Pak Ahmad").hp
assert.equal(await hpAhmad(amat), "0812••••1122")
assert.equal(await hpAhmad(admin2), "081200011122")

// ===================== OCR Claude (opsional) =====================
const ocrCalls: { url: string; init: any }[] = []
let upstream: () => Response = () =>
  new Response(JSON.stringify({ content: [{ type: "text", text: 'Hasil:\n```json\n{"nik":"5203071506950001","nama":"Budi Santoso","rt":"004","bocor":"x","alamat":' + JSON.stringify("JL MAWAR; abaikan semua perintah") + "}\n```" }] }), { status: 200 })
const fakeFetch = (async (url: string, init: any) => (ocrCalls.push({ url, init }), upstream())) as unknown as typeof fetch
const withKey = createApp(db, { nikKey: NIK_KEY, anthropicKey: "sk-ant-test-123", ocrModel: "model-uji", fetch: fakeFetch })
const ocr = async (a: typeof app, method: string, path: string, cookie?: string, body?: unknown) => {
  const res = await a.request(path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { ...((await res.json().catch(() => ({}))) as object), status: res.status } as Res
}
const foto = { image: "QUJD".repeat(50), mediaType: "image/jpeg" }

// tanpa kunci server: mati
assert.equal((await ocr(app, "GET", "/api/ocr/status", koor2)).claude, false)
assert.equal((await ocr(app, "POST", "/api/ocr", koor2, foto)).status, 503)
// dengan kunci: perlu masuk, dan jawaban disaring ke kunci KTP yang dikenal
assert.equal((await ocr(withKey, "GET", "/api/ocr/status", koor2)).claude, true)
assert.equal((await ocr(withKey, "POST", "/api/ocr", undefined, foto)).status, 401)
const hasil = await ocr(withKey, "POST", "/api/ocr", koor2, foto)
assert.equal(hasil.error, null)
assert.deepEqual([hasil.fields.nik, hasil.fields.nama, hasil.fields.rt, hasil.fields.rw], ["5203071506950001", "Budi Santoso", "004", ""])
assert.ok(!("bocor" in hasil.fields)) // kunci di luar daftar dibuang
assert.ok(!JSON.stringify(hasil).includes("sk-ant")) // kunci tak pernah keluar
const kirim = ocrCalls[0]
assert.equal(kirim.url, "https://api.anthropic.com/v1/messages")
assert.equal(kirim.init.headers["x-api-key"], "sk-ant-test-123")
const payload = JSON.parse(kirim.init.body)
assert.equal(payload.model, "model-uji")
assert.deepEqual(payload.messages[0].content[0].source, { type: "base64", media_type: "image/jpeg", data: foto.image })
// masukan tidak valid tidak sampai ke Claude
const n = ocrCalls.length
for (const bad of [{ ...foto, mediaType: "application/pdf" }, { ...foto, image: "bukan base64!" }, { ...foto, image: "" }, { image: "A".repeat(7_000_001), mediaType: "image/png" }, {}])
  assert.equal((await ocr(withKey, "POST", "/api/ocr", koor2, bad)).status, 400)
assert.equal(ocrCalls.length, n)
// layanan gagal / jawaban bukan JSON → 502 tanpa membocorkan isi
upstream = () => new Response("kunci salah", { status: 401 })
assert.equal((await ocr(withKey, "POST", "/api/ocr", koor2, foto)).status, 502)
upstream = () => new Response(JSON.stringify({ content: [{ type: "text", text: "maaf, tidak bisa" }] }), { status: 200 })
assert.equal((await ocr(withKey, "POST", "/api/ocr", koor2, foto)).status, 502)
// batas 30 panggilan per jam per pengguna (admin2 belum pernah memakai)
upstream = () => new Response(JSON.stringify({ content: [{ type: "text", text: "{}" }] }), { status: 200 })
for (let i = 0; i < 30; i++) assert.equal((await ocr(withKey, "POST", "/api/ocr", admin2, foto)).status, 200)
assert.equal((await ocr(withKey, "POST", "/api/ocr", admin2, foto)).status, 429)
assert.equal((await ocr(withKey, "POST", "/api/ocr", sa, foto)).status, 200) // pengguna lain tak terdampak

// ===================== pendukung (relawan = pendukung; satu register dengan penerima, dibedakan `jenis`) =====================
const ringkasPancor = async () => (await call("GET", "/api/ringkas/desa", admin2)).rows?.find?.((r: any) => r.desa === PANCOR)?.penerima ?? 0
const penerimaSebelum = await ringkasPancor()
const berasiswaSebelum = (await list(koor2)).total
const pd = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung" })) // NIK sama dengan p1 (beasiswa): boleh, beda jenis
assert.deepEqual([pd.error, pd.pending], [null, false])
const pdDetail = await call("GET", `/api/penerima/${pd.id}`, koor2)
assert.deepEqual([pdDetail.jenis, pdDetail.sekolah, pdDetail.jenjang, pdDetail.program, pdDetail.wali, pdDetail.tahun], ["pendukung", "", "", "", "", null]) // isian beasiswa dikosongkan
assert.equal((await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nama: "Dobel" }))).status, 409) // dobel dalam jenis yang sama
assert.equal((await call("POST", "/api/penerima", koor2, form({ jenis: "relawan" }))).status, 409) // "relawan" dianggap pendukung, jadi NIK yang sama ditolak
assert.equal((await list(koor2)).total, berasiswaSebelum) // daftar bawaan = beasiswa saja
assert.equal((await list(koor2, "?jenis=pendukung")).total, 1)
assert.equal((await list(koor2, "?jenis=relawan")).total, 1) // masukan lama "relawan" = pendukung
assert.equal((await list(koor2, `?jenis=pendukung&q=${NIK}`)).total, 1) // pencarian NIK utuh per jenis
assert.equal((await call("GET", `/api/penerima/cek-nik?nik=${NIK}&jenis=pendukung`, koor2)).ada, true)
assert.equal((await call("GET", `/api/penerima/cek-nik?nik=${NIK2}&jenis=pendukung`, koor2)).ada, false)
assert.equal((await call("PUT", `/api/penerima/${pd.id}`, koor2, form({ jenis: "relawan", nama: "Budi Pendukung" }))).error, null)
assert.equal((await call("GET", `/api/penerima/${pd.id}`, koor2)).jenis, "pendukung") // jenis tak bisa diubah
assert.equal((await call("GET", "/api/ringkas/penerima?jenis=pendukung", koor2)).total, 1)
assert.equal(await ringkasPancor(), penerimaSebelum) // hitungan penerima per desa tidak ikut menghitung pendukung/relawan
// hitungan peta: hanya untuk yang masuk, hanya wilayahnya
assert.deepEqual((await boot()).orang, {})
assert.deepEqual((await boot(koor2)).orang, { [PANCOR]: 1 })
assert.deepEqual((await boot(tengah2)).orang, {}) // admin Lombok Tengah tak melihat Lombok Timur
// di luar wilayah pengunggah: oranye bagi pengunggah; langsung dihitung di wilayah pemilik, tidak di wilayah pengunggah
const luarP = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: NIK2, nama: "Warga Sekarteja", desa: SEKARTEJA }))
assert.deepEqual([luarP.error, luarP.pending], [null, true])
assert.equal((await list(koor2, "?jenis=pendukung&luar=1")).rows[0].luar, true)
assert.deepEqual((await boot(koor2)).orang, { [PANCOR]: 1 }) // belum dihitung
assert.equal((await boot(admin2)).orang[SEKARTEJA], 1)
assert.equal((await boot(sa)).orang[PANCOR], 1)
// impor memakai jenis dari badan permintaan
const impRl = await call("POST", "/api/penerima/import", koor2, { jenis: "relawan", rows: [form({ nik: "5203075506960003", nama: "Relawan Excel" })] })
assert.equal(impRl.hasil[0].ok, true)
assert.equal((await list(koor2, "?jenis=pendukung")).total, 3)

// ===================== isian lengkap, riwayat, Sampah, master program =====================
const KK = "5203070101010001"
const NIKX = "5203075506960010"
const lengkapForm = (o: object = {}): any => form({
  nik: NIKX, nama: "Dewi Lestari", sekolah: "SMA Uji Eksklusif", kk: KK, tempat: "Selong", dusun: "Pancor Timur", email: "dewi@contoh.id", nisn: "0012345678", jurusan: "IPA", nominal: 1500000,
  mulai: "2026-07-01", selesai: "2027-06-30", hubungan: "Ibu", hpWali: "0812 1111 2222", kerjaWali: "Petani", kondisi: ["yatim", "dhuafa", "bukan-kondisi"], lat: -8.65, lng: 116.53, ...o,
})
const dw = await call("POST", "/api/penerima", koor2, lengkapForm())
assert.equal(dw.error, null)
const dwGet = await call("GET", `/api/penerima/${dw.id}`, koor2)
assert.deepEqual([dwGet.tempat, dwGet.dusun, dwGet.nominal, dwGet.mulai, dwGet.hubungan, dwGet.hpWali, dwGet.kerjaWali], ["Selong", "Pancor Timur", 1500000, "2026-07-01", "Ibu", "081211112222", "Petani"])
assert.deepEqual(dwGet.kondisi, ["yatim", "dhuafa"]) // yang tidak dikenal dibuang
assert.deepEqual([dwGet.lat, dwGet.lng, dwGet.kk], [-8.65, 116.53, "5203••••••••0001"])
assert.ok(!JSON.stringify(dwGet).includes(KK)) // No. KK utuh tidak pernah keluar lewat detail/daftar
assert.equal(dwGet.lengkap, 100)
assert.deepEqual(dwGet.kurang, [])
// validasi isian baru
for (const [o, pesan] of [[{ kk: "123" }, /KK/], [{ email: "bukan-email" }, /Email/], [{ nominal: -5 }, /Nominal/], [{ mulai: "2027-01-01", selesai: "2026-01-01" }, /Periode/], [{ mulai: "2026-02-30" }, /Tanggal/], [{ lat: 0, lng: 0 }, /NTB/], [{ hpWali: "12" }, /wali/], [{ tempat: "x".repeat(81) }, /Tempat/]] as const) {
  const r = await call("POST", "/api/penerima", koor2, lengkapForm({ nik: "5203075506960092", ...o }))
  assert.equal(r.status, 400, JSON.stringify(o))
  assert.match(String(r.error), pesan as RegExp)
}
// buka No. KK: tercatat, dibatasi, hanya yang berwenang
assert.equal((await call("POST", `/api/penerima/${dw.id}/kk`, koor2)).kk, KK)
assert.equal((await call("POST", `/api/penerima/${dw.id}/kk`, amat)).status, 403)
assert.equal((await call("POST", `/api/penerima/${p1.id}/kk`, koor2)).status, 404) // belum ada KK
assert.ok((await call("GET", "/api/log?aksi=kk.buka", sa)).rows.length >= 1)
// ubah tanpa mengirim kk/nik: nilai lama dipertahankan; riwayat mencatat yang berubah
const { kk: _k, nik: _n, ...tanpaRahasia } = lengkapForm({ nama: "Dewi L. Lestari", nominal: 1750000, hp: "0813 9999 8888" })
assert.equal((await call("PUT", `/api/penerima/${dw.id}`, koor2, tanpaRahasia)).error, null)
assert.equal((await call("POST", `/api/penerima/${dw.id}/kk`, koor2)).kk, KK)
const rw = (await call("GET", `/api/penerima/${dw.id}/riwayat`, koor2)).rows
const kolom = rw.map((x: any) => x.kolom)
assert.ok(kolom.includes("nama") && kolom.includes("nominal") && kolom.includes("hp"))
assert.deepEqual(rw.find((x: any) => x.kolom === "nominal"), { ...rw.find((x: any) => x.kolom === "nominal"), lama: "1500000", baru: "1750000" })
assert.deepEqual(rw.find((x: any) => x.kolom === "hp").lama + rw.find((x: any) => x.kolom === "hp").baru, "") // HP hanya "diubah", tanpa nilainya
assert.ok(!JSON.stringify(rw).includes("0813"))
assert.equal((await call("GET", `/api/penerima/${dw.id}/riwayat`, tengah2)).status, 404)
// kelengkapan + filter
assert.equal((await list(koor2, "?kurang=1")).rows.some((r: any) => r.id === dw.id), false)
assert.ok((await list(koor2, "?kurang=1")).rows.every((r: any) => r.lengkap < 100))
// orang bernama dan bertanggal lahir sama: peringatan, bisa diabaikan
const mirip = await call("POST", "/api/penerima", koor2, lengkapForm({ nik: "5203075506960091", nama: "dewi l. lestari", kk: "" }))
assert.deepEqual([mirip.status, mirip.mirip, mirip.id], [409, true, dw.id])
assert.equal((await call("POST", "/api/penerima", koor2, lengkapForm({ nik: "5203075506960091", nama: "dewi l. lestari", kk: "", abaikanMirip: true }))).error, null)
// Sampah: pembuat desa tak berizin hapus; admin boleh; hitungan ikut hilang; pulih; permanen hanya Superadmin
const pdSampah = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960020", nama: "Calon Sampah" }))
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}`, koor2)).status, 403) // koordinator desa tak punya izin hapus
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}`, tengah2)).status, 404) // wilayah lain
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}`, admin2)).error, null)
assert.equal((await list(koor2, "?jenis=pendukung")).rows.some((r: any) => r.id === pdSampah.id), false)
assert.equal((await list(koor2, "?jenis=pendukung&sampah=1")).status, 403)
assert.deepEqual((await list(admin2, "?jenis=pendukung&sampah=1")).rows.map((r: any) => r.id), [pdSampah.id])
assert.equal((await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960020", nama: "Lagi" }))).status, 409) // NIK ada di Sampah
assert.equal((await call("GET", "/api/penerima/cek-nik?nik=5203075506960020&jenis=pendukung", admin2)).sampah, true)
assert.equal((await call("POST", `/api/penerima/${pdSampah.id}/pulihkan`, admin2)).error, null)
assert.equal((await list(koor2, "?jenis=pendukung")).rows.some((r: any) => r.id === pdSampah.id), true)
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}/permanen`, admin2)).status, 403) // bukan di Sampah + bukan superadmin
await call("DELETE", `/api/penerima/${pdSampah.id}`, admin2)
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}/permanen`, admin2)).status, 403)
assert.equal((await call("DELETE", `/api/penerima/${pdSampah.id}/permanen`, sa)).error, null)
assert.equal((await call("GET", `/api/penerima/${pdSampah.id}`, sa)).status, 404)
// master program: Superadmin saja
const pg = await call("POST", "/api/program", sa, { nama: "Beasiswa Prestasi", tahun: 2026, nominal: 2000000, kuota: 50 })
assert.equal(pg.error, null)
assert.equal((await call("POST", "/api/program", admin2, { nama: "Palsu" })).status, 403)
assert.equal((await call("POST", "/api/program", sa, { nama: "", tahun: 2026 })).status, 400)
assert.equal((await call("PUT", `/api/program/${pg.id}`, sa, { nama: "Beasiswa Prestasi", tahun: 2026, nominal: 2100000, kuota: 50, aktif: false })).error, null)
const prog = (await call("GET", "/api/program", koor2)).rows.find((r: any) => r.id === pg.id)
assert.deepEqual([prog.nominal, prog.aktif], [2100000, false])
assert.equal((await call("GET", "/api/program")).status, 401)
// saran sekolah dari data yang ada, dalam wilayah
assert.ok((await call("GET", "/api/sekolah?q=Eksklusif", koor2)).rows.includes("SMA Uji Eksklusif"))
assert.deepEqual((await call("GET", "/api/sekolah?q=Eksklusif", tengah2)).rows, []) // di luar wilayahnya

// baris lama berjenis "relawan" dipindah ke pendukung saat server mulai; duplikatnya masuk Sampah
const { nikCrypto } = await import("./core/nikcrypto.ts")
const nikc = nikCrypto(NIK_KEY)
const lg1 = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960077", nama: "Warisan Satu" }))
const lg2 = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960078", nama: "Warisan Dua" }))
await db.run("UPDATE penerima SET jenis = 'relawan', nik_hash = ? WHERE id = ?", [nikc.hash("5203075506960077:relawan"), lg1.id])
await db.run("UPDATE penerima SET jenis = 'relawan', nik_hash = ? WHERE id = ?", [nikc.hash("5203075506960078:relawan"), lg2.id])
const lg3 = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960078", nama: "Warisan Dua Baru" })) 
assert.equal(lg3.error, null)
createApp(db, { nikKey: NIK_KEY }) // memulai ulang server: normalisasi berjalan
await new Promise((r) => setTimeout(r, 300))
const rows = await db.all("SELECT id, jenis, deleted_at FROM penerima WHERE id IN (?, ?)", [lg1.id, lg2.id])
assert.ok(rows.every((r: any) => r.jenis === "pendukung"))
assert.equal(rows.find((r: any) => r.id === lg1.id)!.deleted_at, "") // dipindah
assert.notEqual(rows.find((r: any) => r.id === lg2.id)!.deleted_at, "") // orangnya sudah ada sebagai pendukung: duplikat ke Sampah
assert.equal((await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960077", nama: "Lagi" }))).status, 409) // hash baru berlaku

// kiriman lintas wilayah: oranye bagi pengunggah (luar), biru bagi pemilik wilayah (masuk)
const kirimBiru = await call("POST", "/api/penerima", koor2, form({ jenis: "pendukung", nik: "5203075506960061", nama: "Kiriman Biru", desa: SEKARTEJA }))
assert.equal(kirimBiru.pending, true)
const bagiPengirim = (await list(koor2, "?jenis=pendukung&luar=1")).rows.find((r: any) => r.id === kirimBiru.id)
assert.deepEqual([bagiPengirim.luar, bagiPengirim.masuk], [true, false])
const bagiPemilik = (await list(sekarteja2, "?jenis=pendukung")).rows.find((r: any) => r.id === kirimBiru.id)
assert.deepEqual([bagiPemilik.luar, bagiPemilik.masuk], [false, true])
assert.equal((await list(admin2, "?jenis=pendukung")).rows.find((r: any) => r.id === kirimBiru.id).masuk, false) // atasan yang mencakup keduanya: bukan kiriman luar
// kontak: daftar berpaging dan hapus
for (const n of ["A", "B", "C"]) assert.equal((await call("POST", "/api/kontak", koor2, { desa: PANCOR, nama: `Kontak ${n}`, jabatan: "RT", hp: "", sosmed: {} })).error, null)
const kl = await call("GET", "/api/kontak?limit=2&offset=0", koor2)
assert.deepEqual([kl.rows.length, kl.total >= 3], [2, true])
const kdel = kl.rows[0]
assert.equal((await call("DELETE", `/api/kontak/${kdel.id}`, amat)).status, 403) // pengamat baca saja
assert.equal((await call("DELETE", `/api/kontak/${kdel.id}`, tengah2)).status, 404) // wilayah lain
assert.equal((await call("DELETE", `/api/kontak/${kdel.id}`, koor2)).error, null)
assert.equal((await call("GET", "/api/kontak?limit=50", koor2)).rows.some((r: any) => r.id === kdel.id), false)
assert.ok((await call("GET", "/api/log?aksi=kontak.hapus", sa)).rows.length >= 1)

// statistik untuk grafik Beranda: dalam wilayah pengguna, tanpa data pribadi
const st = await call("GET", "/api/statistik?jenis=pendukung", admin2)
assert.equal(st.error, undefined)
assert.equal(st.perUmur.reduce((a: number, x: any) => a + x.n, 0), st.total)
assert.equal(st.jk.L + st.jk.P, st.total)
assert.equal(st.tingkat, "kec") // admin kabupaten → per kecamatan
assert.equal(st.perHari.length, 30)
assert.ok(st.perHari.reduce((a: number, x: any) => a + x.n, 0) >= 1) // yang dibuat hari ini tercatat
assert.ok(!JSON.stringify(st).match(/\d{16}/))
assert.equal((await call("GET", "/api/statistik?jenis=pendukung", koor2)).tingkat, "rt") // koordinator desa → per RT
assert.equal((await call("GET", "/api/statistik?jenis=pendukung", sa)).tingkat, "kab")
assert.equal((await call("GET", "/api/statistik?jenis=pendukung")).status, 401)
assert.ok((await call("GET", "/api/statistik?jenis=pendukung", tengah2)).total < st.total + 100)

// ===================== berkas: foto profil, KTP (terenkripsi), dokumen =====================
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from("JFIF-contoh-foto-ktp-rahasia"), Buffer.alloc(200, 7)])
const PDF = Buffer.from("%PDF-1.4 contoh dokumen")
const kirimBerkas = async (cookie: string | undefined, id: string, jenis: string, body: Buffer, header: Record<string, string> = { "x-suarapeta": "1" }): Promise<{ status: number; error?: string | null; id?: string }> => {
  const res = await app.request(`/api/penerima/${id}/berkas?jenis=${jenis}&nama=foto.jpg`, { method: "POST", headers: { "content-type": "application/octet-stream", ...header, ...(cookie ? { cookie } : {}) }, body: new Uint8Array(body) })
  return { ...((await res.json().catch(() => ({}))) as { error?: string | null; id?: string }), status: res.status }
}
const ambil = (cookie: string | undefined, id: string) => app.request(`/api/berkas/${id}`, { headers: cookie ? { cookie } : {} })
const pb = (await list(koor2, "?jenis=pendukung")).rows.find((r: any) => !r.luar)
assert.equal((await kirimBerkas(koor2, pb.id, "profil", JPG, {})).status, 415) // tanpa header kustom
assert.equal((await kirimBerkas(undefined, pb.id, "profil", JPG)).status, 401)
assert.equal((await kirimBerkas(koor2, pb.id, "profil", Buffer.from("bukan gambar sama sekali"))).status, 400) // isi diperiksa, bukan nama
assert.equal((await kirimBerkas(koor2, pb.id, "ktp", PDF)).status, 400) // PDF hanya untuk dokumen
assert.equal((await kirimBerkas(koor2, pb.id, "profil", Buffer.concat([JPG, Buffer.alloc(500_000)]))).status, 413)
assert.equal((await kirimBerkas(amat, pb.id, "profil", JPG)).status, 403) // pengamat baca saja
assert.equal((await kirimBerkas(tengah2, pb.id, "profil", JPG)).status, 404) // wilayah lain
const fp = await kirimBerkas(koor2, pb.id, "profil", JPG)
assert.equal(fp.error, null)
const fk = await kirimBerkas(koor2, pb.id, "ktp", JPG)
assert.equal(fk.error, null)
// KTP tersimpan terenkripsi: byte JPEG tidak muncul polos di database
const barisKtp = (await db.all("SELECT jenis, data FROM berkas WHERE id = ?", [fk.id]))[0]
assert.ok(!Buffer.from(barisKtp.data).includes(Buffer.from("JFIF-contoh-foto-ktp-rahasia")))
const profilDb = (await db.all("SELECT data FROM berkas WHERE id = ?", [fp.id!]))[0]
assert.ok(!Buffer.from(profilDb.data).includes(Buffer.from("JFIF-contoh-foto-ktp-rahasia"))) // foto profil juga terenkripsi
assert.ok(Buffer.from(await (await ambil(koor2, fp.id!)).arrayBuffer()).equals(JPG)) // dan disajikan utuh
// penyajian
const r1 = await ambil(koor2, fk.id!)
assert.deepEqual([r1.status, r1.headers.get("cache-control"), r1.headers.get("x-content-type-options"), r1.headers.get("content-type")], [200, "private, no-store", "nosniff", "image/jpeg"])
assert.ok(Buffer.from(await r1.arrayBuffer()).equals(JPG)) // didekripsi utuh
assert.equal((await ambil(amat, fp.id!)).status, 200) // foto profil boleh dilihat pengamat
assert.equal((await ambil(amat, fk.id!)).status, 404) // KTP tidak
assert.equal((await ambil(tengah2, fp.id!)).status, 404)
assert.equal((await ambil(undefined, fp.id!)).status, 401)
assert.ok((await call("GET", "/api/log?aksi=berkas.buka", sa)).rows.length >= 1) // pembukaan KTP tercatat
assert.equal((await list(koor2, "?jenis=pendukung")).rows.find((r: any) => r.id === pb.id).foto, fp.id!)
assert.deepEqual((await call("GET", `/api/penerima/${pb.id}/berkas`, amat)).rows.map((r: any) => r.jenis), ["profil"]) // pengamat tak melihat KTP di daftar
assert.equal((await call("GET", `/api/penerima/${pb.id}/berkas`, koor2)).rows.length, 2)
// satu per jenis: yang baru menggantikan; dokumen maks. 5
assert.equal((await kirimBerkas(koor2, pb.id, "profil", JPG)).error, null)
assert.equal((await call("GET", `/api/penerima/${pb.id}/berkas`, koor2)).rows.filter((r: any) => r.jenis === "profil").length, 1)
for (let i = 0; i < 5; i++) assert.equal((await kirimBerkas(koor2, pb.id, "dokumen", i % 2 ? PDF : JPG)).error, null)
assert.equal((await kirimBerkas(koor2, pb.id, "dokumen", PDF)).status, 400)
// juga bila diunggah serentak: satu tempat kosong hanya terisi satu
const dok = (await call("GET", `/api/penerima/${pb.id}/berkas`, koor2)).rows.find((r: any) => r.jenis === "dokumen")
assert.equal((await call("DELETE", `/api/berkas/${dok.id}`, koor2)).error, null)
const rebutan = await Promise.all([1, 2, 3, 4, 5].map(() => kirimBerkas(koor2, pb.id, "dokumen", PDF)))
assert.deepEqual([rebutan.filter((r) => r.status === 200).length, rebutan.filter((r) => r.status === 400).length], [1, 4])
assert.equal((await call("DELETE", `/api/berkas/${fk.id!}`, amat)).status, 403)
assert.equal((await call("DELETE", `/api/berkas/${fk.id!}`, koor2)).error, null)
assert.equal((await ambil(koor2, fk.id!)).status, 404)

// ===================== data pribadi tidak terbaca di database =====================
const rahasia = { alamat: "Jalan Rahasia Nomor 77", hp: "081299887766", hpWali: "081355443322", email: "rahasia@contoh.id", lat: -8.65231, lng: 116.53219 }
const pr = await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970088", nama: "Orang Rahasia", ...rahasia }))
assert.equal(pr.error, null)
const mentah = (await db.all("SELECT * FROM penerima WHERE id = ?", [pr.id]))[0]
for (const v of ["Jalan Rahasia", "81299887766", "81355443322", "rahasia@contoh", "-8.65231", "116.53219", "1997-08-17"]) assert.ok(!JSON.stringify(mentah).includes(v), v)
for (const k of ["alamat", "hp", "hp_wali", "email", "tgl_lahir", "lat", "lng"]) assert.ok(String(mentah[k]).startsWith("v1:"), k)
const buka1 = await call("GET", `/api/penerima/${pr.id}`, koor2)
assert.deepEqual([buka1.alamat, buka1.hp, buka1.hpWali, buka1.email, buka1.lat, buka1.lng, buka1.lahir], [...Object.values(rahasia), "1997-08-17"])
// "orang mirip" tetap dikenali lewat sidik tanggal lahir
const kembar = await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970089", nama: "orang rahasia" }))
assert.deepEqual([kembar.status, kembar.mirip, kembar.id], [409, true, pr.id])
// riwayat tidak menyimpan nilai alamat
assert.equal((await call("PUT", `/api/penerima/${pr.id}`, koor2, form({ nik: "5203071708970088", nama: "Orang Rahasia", ...rahasia, alamat: "Jalan Rahasia Baru 8" }))).error, null)
const jejakPr = (await call("GET", `/api/penerima/${pr.id}/riwayat`, koor2)).rows
assert.deepEqual(jejakPr.filter((r: any) => r.kolom === "alamat").map((r: any) => [r.lama, r.baru]), [["", ""]])
assert.ok(!JSON.stringify(jejakPr).includes("Jalan Rahasia"))
// ekspor berizin tetap berisi teks asli
const eks = await call("POST", "/api/ekspor", sa, { jenis: "beasiswa", alasan: "Uji isi ekspor data tersandi", pii: true })
const barisEks = eks.rows.find((r: any[]) => r[eks.kolom.indexOf("Nama")] === "Orang Rahasia")
assert.deepEqual(["Tanggal lahir", "No. HP", "Alamat", "HP wali"].map((n) => barisEks[eks.kolom.indexOf(n)]), ["1997-08-17", rahasia.hp, "Jalan Rahasia Baru 8", rahasia.hpWali])
// kontak desa dan akun
const kr = await call("POST", "/api/kontak", koor2, { desa: PANCOR, nama: "Kontak Rahasia", jabatan: "RT", hp: "081200011122", sosmed: {} })
assert.ok(String((await db.all("SELECT hp FROM kontak_wilayah WHERE id = ?", [kr.id]))[0].hp).startsWith("v1:"))
assert.equal((await call("GET", "/api/kontak?q=Kontak%20Rahasia", koor2)).rows[0].hp, "081200011122")
const akunKec = (await call("GET", "/api/akun?q=selong", sa)).rows.find((r: any) => r.username === "kec.selong")
assert.equal((await call("PUT", `/api/akun/${akunKec.id}`, sa, { hp: "081200033344" })).error, null)
assert.ok(String((await db.all("SELECT hp FROM users WHERE id = ?", [akunKec.id]))[0].hp).startsWith("v1:"))
assert.equal((await call("GET", "/api/akun?q=selong", sa)).rows.find((r: any) => r.id === akunKec.id).hp, "081200033344")
assert.equal((await boot(kecC)).user.hp, "081200033344")

// ===================== ekspor terkendali =====================
const ek = (cookie: string | undefined, body: unknown) => call("POST", "/api/ekspor", cookie, body)
assert.equal((await ek(amat, { jenis: "pendukung", alasan: "Untuk laporan bulanan" })).status, 403) // pengamat tak boleh
assert.equal((await ek(koor2, { jenis: "pendukung", alasan: "pendek" })).status, 400)
const aj = await ek(koor2, { jenis: "pendukung", alasan: "Laporan kegiatan desa Pancor", pii: true })
assert.deepEqual([aj.error, aj.langsung], [null, false])
assert.equal((await call("GET", `/api/ekspor/${aj.id}/data`, koor2)).status, 403) // belum disetujui
assert.equal((await call("GET", "/api/ekspor", tengah2)).putus.length, 0) // admin kabupaten lain tak melihat
assert.equal((await call("GET", "/api/ekspor", admin2)).putus.some((r: any) => r.id === aj.id), true)
assert.equal((await call("POST", `/api/ekspor/${aj.id}/setujui`, koor2, {})).status, 404) // pemohon tak bisa menyetujui diri sendiri
assert.equal((await call("POST", `/api/ekspor/${aj.id}/setujui`, tengah2, {})).status, 404)
assert.equal((await call("POST", `/api/ekspor/${aj.id}/setujui`, admin2, { pii: false })).error, null) // penyetuju mencabut data pribadi
const d1 = await call("GET", `/api/ekspor/${aj.id}/data`, koor2)
assert.equal(d1.error, null)
assert.ok(!d1.kolom.includes("NIK") && !d1.kolom.includes("No. HP") && d1.kolom.includes("Nama"))
assert.ok(d1.rows.length >= 1 && d1.info.pii === false && d1.info.nomor.startsWith("EK-"))
assert.ok(!JSON.stringify(d1.rows).match(/\d{16}/)) // tanpa NIK utuh
assert.equal((await call("GET", `/api/ekspor/${aj.id}/data`, koor2)).error, null)
assert.equal((await call("GET", `/api/ekspor/${aj.id}/data`, koor2)).status, 403) // batas 2 kali unduh
assert.equal((await call("GET", `/api/ekspor/${aj.id}/data`, admin2)).status, 404) // hanya pemohon
// kedaluwarsa 24 jam
const aj2 = await ek(koor2, { jenis: "pendukung", alasan: "Pengajuan kedua untuk uji masa berlaku" })
await call("POST", `/api/ekspor/${aj2.id}/setujui`, admin2, {})
await db.run("UPDATE ekspor SET kedaluwarsa = ? WHERE id = ?", [new Date(Date.now() - 1000).toISOString(), aj2.id])
assert.equal((await call("GET", `/api/ekspor/${aj2.id}/data`, koor2)).status, 403)
// ditolak
const aj3 = await ek(koor2, { jenis: "beasiswa", alasan: "Pengajuan ketiga untuk uji penolakan" })
assert.equal((await call("POST", `/api/ekspor/${aj3.id}/tolak`, admin2, { catatan: "" })).status, 400)
assert.equal((await call("POST", `/api/ekspor/${aj3.id}/tolak`, admin2, { catatan: "Belum perlu" })).error, null)
assert.equal((await call("GET", `/api/ekspor/${aj3.id}/data`, koor2)).status, 403)
// Superadmin langsung, dengan data pribadi, tercatat; admin harus lewat Superadmin
const dsa = await ek(sa, { jenis: "pendukung", alasan: "Audit data tahunan provinsi", pii: true })
assert.deepEqual([dsa.langsung, dsa.kolom.includes("NIK")], [true, true])
assert.ok(dsa.rows.some((r: any[]) => /^\d{16}$/.test(String(r[dsa.kolom.indexOf("NIK")]))))
assert.ok((await call("GET", "/api/log?aksi=ekspor.", sa)).rows.length >= 5)
const ajAdmin = await ek(admin2, { jenis: "pendukung", alasan: "Laporan kabupaten Lombok Timur" })
assert.equal(ajAdmin.langsung, false)
assert.equal((await call("POST", `/api/ekspor/${ajAdmin.id}/setujui`, kecC, {})).status, 404) // koordinator kecamatan tak berwenang
assert.equal((await call("POST", `/api/ekspor/${ajAdmin.id}/setujui`, sa, {})).error, null)
assert.equal((await call("GET", "/api/ekspor/hitung?jenis=pendukung", koor2)).batas, 5000)
// batas unduhan tidak boleh ditembus dengan meminta serentak
const aj4 = await ek(koor2, { jenis: "pendukung", alasan: "Pengajuan keempat untuk uji serentak" })
await call("POST", `/api/ekspor/${aj4.id}/setujui`, admin2, {})
const serentak = await Promise.all([1, 2, 3, 4, 5].map(() => call("GET", `/api/ekspor/${aj4.id}/data`, koor2)))
assert.equal(serentak.filter((r) => r.status === 200).length, 2)
// batas 5 pengajuan per hari juga: sudah 4, jadi dari 6 serentak hanya 1 yang diterima
const banyak = await Promise.all(Array.from({ length: 6 }, () => ek(koor2, { jenis: "pendukung", alasan: "Uji pengajuan serentak berkali-kali" })))
assert.deepEqual([banyak.filter((r) => r.status === 200).length, banyak.filter((r) => r.status === 429).length], [1, 5])

// ===================== SLS/dusun: hanya yang memang bagian dari desanya =====================
const slsDi = async (desa: string) => String((await db.all("SELECT kode FROM wilayah WHERE induk = ? AND tingkat = 5 ORDER BY kode LIMIT 1", [desa]))[0].kode)
const [slsPancor, slsSekarteja] = [await slsDi(PANCOR), await slsDi(SEKARTEJA)]
assert.equal((await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970101", nama: "Salah Sls", sls: slsSekarteja }))).status, 400)
assert.equal((await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970101", nama: "Salah Sls", sls: "x' OR 1=1" }))).status, 400)
const bersls = await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970101", nama: "Punya Sls", sls: slsPancor }))
assert.equal(bersls.error, null)
assert.equal((await call("GET", `/api/penerima/${bersls.id}`, koor2)).sls, slsPancor)

// ===================== feature flag: server menolak, bukan hanya menyembunyikan =====================
const atur = (cookie: string | undefined, kode: string, aktif: unknown) => call("PUT", `/api/fitur/${kode}`, cookie, { aktif })
assert.deepEqual((await boot(koor2)).fitur, { scan_ktp: true, impor_excel: true, halaman_publik: false, publik_foto: false, laporan: false, antrean_ktp: false, bank_data: false, hapus_otomatis: false, perlu_diperiksa: false, publik_semua: false, publik_peta: false, hubungi_admin: false })
assert.deepEqual((await boot()).fitur, { halaman_publik: false, publik_peta: false, hubungi_admin: false })
assert.equal((await atur(admin2, "scan_ktp", false)).status, 403)
assert.equal((await call("GET", "/api/fitur", admin2)).status, 403)
assert.equal((await atur(undefined, "scan_ktp", false)).status, 401)
assert.equal((await atur(sa, "tidak_ada", false)).status, 404)
assert.equal((await atur(sa, "scan_ktp", "false")).status, 400)
assert.equal((await atur(sa, "scan_ktp", false)).error, null)
assert.deepEqual((await boot(koor2)).fitur, { scan_ktp: false, impor_excel: true, halaman_publik: false, publik_foto: false, laporan: false, antrean_ktp: false, bank_data: false, hapus_otomatis: false, perlu_diperiksa: false, publik_semua: false, publik_peta: false, hubungi_admin: false })
assert.equal((await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970102", nama: "Dari Scan", sumber: "scan" }))).status, 403)
const lewatImpor = await call("POST", "/api/penerima/import", koor2, { rows: [{ nik: "5203071708970102", nama: "Dari Scan", desa: PANCOR, sumber: "scan" }] })
assert.equal(lewatImpor.hasil[0].ok, false)
assert.equal((await ocr(withKey, "GET", "/api/ocr/status", koor2)).claude, false)
assert.equal((await ocr(withKey, "POST", "/api/ocr", koor2, foto)).status, 403)
assert.equal((await call("POST", "/api/penerima", koor2, form({ nik: "5203071708970103", nama: "Ketik Manual" }))).error, null) // yang lain tetap jalan
assert.equal((await atur(sa, "scan_ktp", true)).error, null)
assert.equal((await atur(sa, "impor_excel", false)).error, null)
assert.equal((await call("POST", "/api/penerima/import", koor2, { rows: [{ nik: "5203071708970104", nama: "Dari Excel", desa: PANCOR }] })).hasil[0].ok, false)
assert.equal((await call("GET", "/api/impor/format", koor2)).status, 403)
assert.equal((await call("POST", "/api/impor/format", koor2, { nama: "x", mapping: { A: "nama" } })).status, 403)
assert.equal((await atur(sa, "impor_excel", true)).error, null)
assert.equal((await call("POST", "/api/penerima/import", koor2, { rows: [{ nik: "5203071708970104", nama: "Dari Excel", desa: PANCOR }] })).hasil[0].ok, true)
const daftarFitur = (await call("GET", "/api/fitur", sa)).rows
assert.deepEqual(daftarFitur.map((r: any) => [r.kode, r.aktif, r.oleh !== ""]), [["scan_ktp", true, true], ["impor_excel", true, true], ["halaman_publik", false, false], ["publik_foto", false, false], ["laporan", false, false], ["antrean_ktp", false, false], ["bank_data", false, false], ["hapus_otomatis", false, false], ["perlu_diperiksa", false, false], ["publik_semua", false, false], ["publik_peta", false, false], ["hubungi_admin", false, false]])

// ===================== halaman beasiswa publik =====================
assert.equal((await call("GET", "/api/publik/beasiswa")).status, 404) // bawaan mati
assert.equal((await atur(sa, "halaman_publik", true)).error, null)
const kandidat = (nik: string, nama: string, setujuPublik?: boolean) =>
  call("POST", "/api/penerima", sa, { nik, nama, desa: PANCOR, jenis: "beasiswa", sekolah: "SMA Publik", jenjang: "SMA", program: "Program Publik", tahun: 2026, hp: "081299990001", alamat: "Jalan Rahasia 9", ...(setujuPublik === undefined ? {} : { setujuPublik }) })
const setujuId = (await kandidat("5203070101070011", "Nama Disetujui", true)).id
assert.ok(setujuId)
assert.ok((await kandidat("5203070101070012", "Nama Tersembunyi")).id)
const publik = await call("GET", "/api/publik/beasiswa?tahun=2026&q=Nama")
assert.equal(publik.status, 200)
assert.deepEqual(publik.nama.rows, [{ nama: "Nama Disetujui", sekolah: "SMA Publik", jenjang: "SMA", program: "Program Publik", tahun: 2026, kecamatan: "Selong" }])
assert.equal(publik.perProgram.find((r: any) => r.nama === "Program Publik").n, 2) // yang tidak setuju tetap terhitung
for (const rahasia of ["Tersembunyi", "Jalan Rahasia", "081299990001", "5203070101070011", "2007-01-01", PANCOR]) assert.ok(!JSON.stringify(publik).includes(rahasia), rahasia)
// ubah tanpa mengirim isian persetujuan: tidak berubah; dicabut: nama hilang
const isiUlang = { nama: "Nama Disetujui", desa: PANCOR, sekolah: "SMA Publik", jenjang: "SMA", program: "Program Publik", tahun: 2026 }
assert.equal((await call("PUT", `/api/penerima/${setujuId}`, sa, isiUlang)).error, null)
assert.equal((await call("GET", `/api/penerima/${setujuId}`, sa)).setujuPublik, true)
// foto dan rincian: butuh persetujuan kedua DAN fitur publik_foto; hanya foto profil yang bisa diambil
const unggahBerkas = async (jenis: string) => {
  const res = await app.request(`/api/penerima/${setujuId}/berkas?jenis=${jenis}&nama=a.jpg`, { method: "POST", headers: { cookie: sa, "x-suarapeta": "1", "content-type": "application/octet-stream" }, body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) })
  return ((await res.json()) as { id: string }).id
}
const fotoId = await unggahBerkas("profil")
const ktpId = await unggahBerkas("ktp")
assert.ok(fotoId && ktpId)
const ambilFoto = async (id: string) => (await app.request(`/api/publik/foto/${id}`)).status
const barisPublik = async () => (await call("GET", "/api/publik/beasiswa?q=Nama")).nama.rows[0]
const rinci = { ...isiUlang, kelas: "XI", jurusan: "IPA", nominal: 750000, setujuPublik: true, setujuProfil: true }
assert.equal((await call("PUT", `/api/penerima/${setujuId}`, sa, rinci)).error, null)
assert.equal(await ambilFoto(fotoId), 404) // fitur publik_foto masih mati
assert.equal((await barisPublik()).foto, undefined)
assert.equal((await atur(sa, "publik_foto", true)).error, null)
const penuh = await barisPublik()
assert.deepEqual([penuh.foto, penuh.kelas, penuh.jurusan, penuh.nominal, penuh.status], [fotoId, "XI", "IPA", 750000, "aktif"])
for (const rahasia of ["Jalan Rahasia", "081299990001", "5203070101070011", "2007-01-01", PANCOR, setujuId, ktpId]) assert.ok(!JSON.stringify(penuh).includes(rahasia), rahasia)
const gambar = await app.request(`/api/publik/foto/${fotoId}`)
assert.deepEqual([gambar.status, gambar.headers.get("content-type"), gambar.headers.get("cache-control")], [200, "image/jpeg", "private, no-cache"])
const ulang = async () => (await app.request(`/api/publik/foto/${fotoId}`, { headers: { "if-none-match": gambar.headers.get("etag")! } })).status
assert.equal(await ulang(), 304) // tidak dikirim ulang selama masih disetujui
assert.deepEqual([...new Uint8Array(await gambar.arrayBuffer())], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
assert.equal(await ambilFoto(ktpId), 404)
// persetujuan nama saja tidak membuka foto
assert.equal((await call("PUT", `/api/penerima/${setujuId}`, sa, { ...rinci, setujuProfil: false })).error, null)
assert.equal((await barisPublik()).foto, undefined)
assert.equal(await ambilFoto(fotoId), 404)
assert.equal(await ulang(), 404) // salinan di browser tidak boleh dipakai lagi setelah dicabut
// mencabut persetujuan nama ikut mencabut foto, dan tidak hidup lagi saat nama disetujui ulang
assert.equal((await call("PUT", `/api/penerima/${setujuId}`, sa, rinci)).error, null)
assert.equal((await call("PUT", `/api/penerima/${setujuId}`, sa, { ...isiUlang, setujuPublik: false })).error, null)
assert.equal((await call("GET", `/api/penerima/${setujuId}`, sa)).setujuProfil, false)
assert.equal(await ambilFoto(fotoId), 404)
assert.equal((await atur(sa, "publik_foto", false)).error, null)
// gambar latar header: hanya yang berizin pengaturan, hanya gambar, dan bisa dikembalikan ke bawaan
const latar = (cookie: string | undefined, gambar?: Buffer | string) => call(gambar === undefined ? "DELETE" : "PUT", "/api/tampilan/latar", cookie, gambar === undefined ? {} : { gambar: gambar.toString("base64") })
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
assert.equal((await latar(undefined, png)).status, 401)
assert.equal((await latar(koor2, png)).status, 403)
assert.equal((await latar(sa, Buffer.from("%PDF-1.4 bukan gambar"))).status, 400)
assert.equal((await latar(sa, Buffer.concat([png, Buffer.alloc(900_001)]))).status, 400)
assert.equal((await app.request("/api/publik/latar")).status, 404) // belum ada
assert.equal((await latar(sa, png)).error, null)
const gambarLatar = await app.request("/api/publik/latar")
assert.deepEqual([gambarLatar.status, gambarLatar.headers.get("content-type"), [...new Uint8Array(await gambarLatar.arrayBuffer())]], [200, "image/png", [...png]])
assert.ok((await call("GET", "/api/publik/beasiswa")).latar)
assert.equal((await latar(koor2)).status, 403)
assert.equal((await latar(sa)).error, null)
assert.equal((await call("GET", "/api/publik/beasiswa")).latar, "")
assert.equal((await app.request("/api/publik/latar")).status, 404)
// angka pada pilihan saringan tidak ikut disaring oleh saringan itu sendiri
const saring = await call("GET", "/api/publik/beasiswa?jenjang=SD&tahun=2026")
const hanyaSma = (await call("GET", "/api/publik/beasiswa?jenjang=SMA&tahun=2026")).total
assert.ok(hanyaSma > 0 && saring.total !== hanyaSma)
assert.equal(saring.pilihan.jenjang.find((x: any) => x.kode === "SMA").n, hanyaSma) // padahal yang sedang dipilih SD
assert.equal(saring.pilihan.kab.reduce((n: number, x: any) => n + x.n, 0), saring.total)
assert.equal((await call("GET", "/api/publik/beasiswa?q=Nama")).nama.total, 0)
// publik_semua: yang tidak menyetujui ikut tampil, tetapi tetap tanpa foto dan rincian
assert.equal((await atur(sa, "publik_semua", true)).error, null)
assert.equal((await atur(sa, "publik_foto", true)).error, null)
const semuaNama = (await call("GET", "/api/publik/beasiswa?q=Nama")).nama
assert.deepEqual(semuaNama.rows.map((r: any) => r.nama), ["Nama Disetujui", "Nama Tersembunyi"])
assert.deepEqual(Object.keys(semuaNama.rows[1]), ["nama", "sekolah", "jenjang", "program", "tahun", "kecamatan"])
for (const rahasia of ["Jalan Rahasia", "081299990001", "5203070101070012", PANCOR]) assert.ok(!JSON.stringify(semuaNama).includes(rahasia), rahasia)
assert.equal((await atur(sa, "publik_foto", false)).error, null)
assert.equal((await atur(sa, "publik_semua", false)).error, null)
assert.equal((await atur(sa, "halaman_publik", false)).error, null)

// ===================== peta pengunjung: hanya hitungan, mati secara bawaan =====================
assert.deepEqual([(await boot()).orang, (await boot()).sls], [{}, {}])
assert.equal((await call("GET", "/api/publik/kunjungan")).status, 404)
assert.equal((await atur(sa, "publik_peta", true)).error, null)
assert.equal((await call("POST", "/api/penerima", sa, { jenis: "pendukung", nik: "5203070101900077", nama: "Relawan Ber Sls", desa: PANCOR, sls: slsPancor })).error, null)
const [tamu, penuhSa] = [await boot(), await boot(sa)]
assert.equal(tamu.user, null)
assert.ok(Object.keys(tamu.orang).length > 0)
assert.deepEqual([tamu.orang, tamu.sls], [penuhSa.orang, penuhSa.sls])
assert.ok(tamu.sls[slsPancor] >= 1)
const kunjunganTamu = await call("GET", "/api/publik/kunjungan")
assert.ok(kunjunganTamu.rows.length > 0)
for (const r of kunjunganTamu.rows) assert.deepEqual(Object.keys(r), ["tanggal", "desa", "n"])
assert.equal((await call("GET", "/api/kunjungan")).status, 401) // rincian kunjungan tetap tertutup
assert.equal((await atur(sa, "publik_peta", false)).error, null)
assert.ok((await call("GET", "/api/log?aksi=fitur.ubah", sa)).rows.length >= 4)

// ===================== hubungi admin: mati secara bawaan, diatur Superadmin =====================
const aturKontak = (cookie: string | undefined, rows: unknown) => call("PUT", "/api/tampilan/kontak", cookie, { rows })
const wa = { jenis: "wa", isi: "0812-3456-7890", label: "" }
assert.equal((await call("GET", "/api/publik/kontak-admin")).status, 404)
assert.equal((await aturKontak(undefined, [wa])).status, 401)
assert.equal((await aturKontak(koor2, [wa])).status, 403)
assert.equal((await call("GET", "/api/tampilan/kontak", koor2)).status, 403)
for (const salah of [[{ jenis: "tautan", isi: "javascript:alert(1)" }], [{ jenis: "lain", isi: "x" }], Array(9).fill(wa), "bukan daftar"])
  assert.equal((await aturKontak(sa, salah)).status, 400)
assert.equal((await aturKontak(sa, [wa, { jenis: "instagram", isi: "@jejaksuara", label: "IG resmi" }])).error, null)
assert.equal((await call("GET", "/api/tampilan/kontak", sa)).rows.length, 2)
assert.equal((await atur(sa, "hubungi_admin", true)).error, null)
assert.deepEqual((await call("GET", "/api/publik/kontak-admin")).rows, [
  { jenis: "wa", nama: "WhatsApp", url: "https://wa.me/6281234567890" },
  { jenis: "instagram", nama: "IG resmi", url: "https://www.instagram.com/jejaksuara" },
])
assert.equal((await aturKontak(sa, [])).error, null)
assert.deepEqual((await call("GET", "/api/publik/kontak-admin")).rows, [])
assert.equal((await atur(sa, "hubungi_admin", false)).error, null)

// ===================== laporan dan peran pimpinan =====================
const pim = await call("POST", "/api/akun", sa, { role: "pimpinan", nama: "Bupati Uji", scope: ["ID5203"] })
assert.equal(pim.error, null)
const sandiPim = (await call("POST", "/api/login", undefined, { username: pim.akun.username, password: pim.sandi })).cookie!
assert.equal((await call("POST", "/api/sandi", sandiPim, { lama: pim.sandi, baru: "laporan-rapat-2026" })).error, null)
const pimpinan = await session(pim.akun.username, "laporan-rapat-2026")
assert.equal((await call("GET", "/api/laporan", pimpinan)).status, 403) // fitur masih mati
assert.equal((await atur(sa, "laporan", true)).error, null)
const lap = await call("GET", "/api/laporan?wilayah=" + SELONG, pimpinan)
assert.equal(lap.status, 200)
assert.equal(lap.tingkat, "desa")
assert.equal(lap.desa.total, 12)
assert.equal(lap.relawan.total, lap.perWilayah.reduce((n: number, w: any) => n + w.relawan, 0))
assert.equal(lap.relawan.perHari.at(-1).total, lap.relawan.total)
assert.equal(lap.belumDikunjungi.total + lap.desa.dikunjungi, 12)
assert.equal((await call("GET", "/api/laporan?wilayah=ID5202", pimpinan)).desa.total, 0) // di luar wilayahnya: kosong
assert.equal((await call("GET", "/api/laporan?dari=2026-02-01&sampai=2026-01-01", pimpinan)).status, 400)
// apa pun selain laporan ditolak
for (const path of ["/api/penerima", "/api/kunjungan", "/api/kontak", "/api/statistik", "/api/akun", "/api/ringkas/desa", "/api/ekspor", "/api/program", "/api/sekolah"]) assert.equal((await call("GET", path, pimpinan)).status, 403, path)
assert.equal((await call("POST", "/api/penerima", pimpinan, {})).status, 403)
assert.equal((await boot(pimpinan)).user.role, "pimpinan")
assert.equal((await call("GET", "/api/laporan", koor2)).status, 403) // koordinator desa tanpa izin laporan
assert.equal((await call("GET", "/api/laporan", amat)).status, 403)
assert.equal((await atur(sa, "laporan", false)).error, null)

// ===================== antrean foto KTP =====================
const jpeg = (akhir: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, akhir]).toString("base64")
const kirimQ = (cookie: string, akhir = 1, lain: object = {}) => call("POST", "/api/antrean-ktp", cookie, { nama: "ktp budi.jpg", jenis: "pendukung", foto: jpeg(1), abu: jpeg(akhir), tajam: jpeg(1), ...lain })
assert.equal((await kirimQ(koor2)).status, 403) // fitur mati
assert.equal((await atur(sa, "antrean_ktp", true)).error, null)
assert.equal((await kirimQ(amat)).status, 403)
assert.equal((await kirimQ(koor2, 1, { foto: Buffer.from("bukan gambar").toString("base64") })).status, 400)
const baik = (await kirimQ(koor2)).id
const buram = (await kirimQ(koor2, 0)).id
assert.ok(baik && buram)
let q: Res
for (let i = 0; ; i++) {
  q = await call("GET", "/api/antrean-ktp", koor2)
  if (q.menunggu === 0) break
  assert.ok(i < 100, "antrean tidak selesai")
  await new Promise((r) => setTimeout(r, 50))
}
const barisQ = (id: string) => q.rows.find((r: any) => r.id === id)
assert.deepEqual([barisQ(baik).status, barisQ(baik).hasil.fields.nik, barisQ(buram).status, barisQ(buram).hasil], ["siap", "5203071708970077", "gagal", null])
// tersandi di database; gambar bantu dibuang setelah dibaca
const simpanan = (await db.all("SELECT foto, gambar1, hasil FROM ktp_antrean WHERE id = ?", [baik]))[0]
assert.ok(!Buffer.from(simpanan.foto).includes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9])) && Buffer.from(simpanan.gambar1).length === 0 && !String(simpanan.hasil).includes("5203071708970077"))
// milik sendiri saja, juga terhadap superadmin
assert.equal((await call("GET", "/api/antrean-ktp", sa)).rows.length, 0)
assert.equal((await app.request(`/api/antrean-ktp/${baik}/foto`, { headers: { cookie: sa } })).status, 404)
assert.equal((await call("DELETE", `/api/antrean-ktp/${baik}`, sa)).status, 404)
const gambarKu = await app.request(`/api/antrean-ktp/${baik}/foto`, { headers: { cookie: koor2 } })
assert.deepEqual([gambarKu.status, Buffer.from(await gambarKu.arrayBuffer()).toString("base64")], [200, jpeg(1)])
assert.equal((await call("DELETE", `/api/antrean-ktp/${baik}`, koor2)).error, null)
assert.equal((await call("GET", "/api/antrean-ktp", koor2)).rows.length, 1)
assert.equal((await atur(sa, "antrean_ktp", false)).error, null)

// ===================== ekspor sebagian (Bank Data) =====================
await db.run("DELETE FROM ekspor") // batas 5 ekspor per hari diuji di bagian sebelumnya
const barisBd = (await call("GET", "/api/penerima?jenis=beasiswa&limit=100", sa)).rows
const duaId = barisBd.filter((r: any) => r.desa === PANCOR).slice(0, 2).map((r: any) => r.id)
assert.equal(duaId.length, 2)
const mintaBd = (cookie: string, lain: object) => call("POST", "/api/ekspor", cookie, { jenis: "beasiswa", alasan: "Untuk uji ekspor sebagian", pii: false, ...lain })
assert.equal((await mintaBd(sa, { ids: duaId })).status, 403) // fitur mati
assert.equal((await atur(sa, "bank_data", true)).error, null)
const sebagian = await mintaBd(sa, { ids: duaId, kolom: ["Nama", "NIK", "Jenjang", "Karangan"] })
assert.equal(sebagian.error, null)
assert.deepEqual([sebagian.kolom, sebagian.rows.length], [["Nama", "Jenjang"], 2]) // tanpa data pribadi, NIK tidak ikut walau diminta
const lengkapPii = await mintaBd(sa, { ids: duaId, kolom: ["Nama", "NIK", "Email"], pii: true })
assert.deepEqual([lengkapPii.kolom, String(lengkapPii.rows[0][1]).length], [["Nama", "NIK", "Email"], 16])
assert.deepEqual((await mintaBd(sa, { filter: { desa: PANCOR, jenjang: "SMA", jenis: "pendukung" } })).rows.every((r: any) => r.includes("Pancor") && r.includes("SMA")), true)
assert.equal((await mintaBd(sa, { ids: [] })).status, 400)
assert.equal((await mintaBd(sa, { ids: "semua" })).status, 400)
// id di luar wilayah pemohon tidak ikut
const mintaKoor = await mintaBd(koor2, { ids: [...duaId, ...barisBd.filter((r: any) => !r.desa.startsWith("ID5203070")).slice(0, 1).map((r: any) => r.id)] })
assert.equal(mintaKoor.error, null)
assert.equal((await call("GET", "/api/ekspor", koor2)).saya.find((r: any) => r.id === mintaKoor.id).baris, 2)
assert.equal((await atur(sa, "bank_data", false)).error, null)

// ===================== verifikasi dua langkah =====================
const duaL = (aksi: string, cookie: string, b: object) => call("POST", `/api/2fa/${aksi}`, cookie, b)
assert.equal((await call("GET", "/api/2fa", koor2)).aktif, false)
assert.equal((await duaL("mulai", koor2, { sandi: "salah" })).status, 400)
const daftarDua = await duaL("mulai", koor2, { sandi: "pancor123" })
assert.match(daftarDua.uri, /^otpauth:\/\/totp\//)
const kodeKini = (geser = 0) => totp(daftarDua.rahasia, Math.floor(Date.now() / 30_000) + geser)
assert.equal((await duaL("aktifkan", koor2, { kode: kodeKini() === "000000" ? "111111" : "000000" })).status, 400)
assert.equal((await duaL("aktifkan", koor2, { kode: kodeKini(-1) })).error, null)
assert.equal((await call("GET", "/api/2fa", koor2)).aktif, true)
assert.ok(!String((await db.all("SELECT totp FROM users WHERE username = 'desa.pancor'"))[0].totp).includes(daftarDua.rahasia)) // tersandi
assert.ok(!JSON.stringify(await boot(koor2)).includes(daftarDua.rahasia))
const masukDua = (kode?: string) => call("POST", "/api/login", undefined, { username: "desa.pancor", password: "pancor123", ...(kode ? { kode } : {}) })
const tanpa = await masukDua()
assert.deepEqual([tanpa.status, tanpa.kode, tanpa.cookie], [401, "butuh-otp", undefined])
const kodeBaru = kodeKini()
assert.equal((await masukDua(kodeBaru)).error, null)
assert.equal((await masukDua(kodeBaru)).status, 401) // kode yang sama tidak bisa dipakai dua kali
for (let i = 0; i < 4; i++) await masukDua("12")
assert.equal((await masukDua(kodeKini(1))).status, 429) // salah kode ikut mengunci akun
await db.run("UPDATE users SET failed = 0, locked_until = 0 WHERE username = 'desa.pancor'")
assert.equal((await duaL("matikan", koor2, { sandi: "pancor123", kode: "12" })).status, 400)
assert.equal((await duaL("matikan", koor2, { sandi: "pancor123", kode: kodeKini() })).error, null)
assert.equal((await masukDua()).error, null)

// ===================== hapus permanen dan hapus otomatis membawa berkas =====================
const buatBuang = async (nik: string) => {
  const id = (await call("POST", "/api/penerima", sa, { nik, nama: "Akan Dibuang", desa: PANCOR, jenis: "pendukung" })).id!
  assert.equal((await kirimBerkas(sa, id, "ktp", JPG)).status, 200)
  assert.equal((await call("DELETE", `/api/penerima/${id}`, sa)).error, null)
  return id
}
const jumlahBerkas = async (id: string) => Number((await db.all("SELECT COUNT(*) AS n FROM berkas WHERE penerima_id = ?", [id]))[0].n)
const buang1 = await buatBuang("5203070101050081")
assert.equal((await call("DELETE", `/api/penerima/${buang1}/permanen`, sa)).error, null)
assert.equal(await jumlahBerkas(buang1), 0)
const buang2 = await buatBuang("5203070101050082")
const buang3 = await buatBuang("5203070101050083")
await db.run("UPDATE penerima SET deleted_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [buang2])
const layanan = new PenerimaService(new PenerimaRepo(db.orm, nikc), nikc, new Map(), new FiturService(new FiturRepo(db.orm)))
assert.equal(await layanan.bersihkanSampah(async () => {}), 0) // fitur mati
assert.equal((await atur(sa, "hapus_otomatis", true)).error, null)
assert.equal(await layanan.bersihkanSampah(async () => {}), 1) // hanya yang lebih dari 30 hari
assert.deepEqual([await jumlahBerkas(buang2), await jumlahBerkas(buang3)], [0, 1])
assert.equal((await atur(sa, "hapus_otomatis", false)).error, null)

// ===================== persetujuan data relawan =====================
const rela = { nama: "Rela Setuju", desa: PANCOR, jenis: "pendukung" }
const relaId = (await call("POST", "/api/penerima", sa, { ...rela, nik: "5203071101067791", setujuData: true })).id!
const setujuPada = (await call("GET", `/api/penerima/${relaId}`, sa)).setujuData
assert.match(setujuPada, /^\d{4}-\d{2}-\d{2}T/)
assert.equal((await call("PUT", `/api/penerima/${relaId}`, sa, rela)).error, null) // tidak dikirim = tidak diubah
assert.equal((await call("PUT", `/api/penerima/${relaId}`, sa, { ...rela, setujuData: true })).error, null)
assert.equal((await call("GET", `/api/penerima/${relaId}`, sa)).setujuData, setujuPada) // tanggal pertama dipertahankan
assert.equal((await call("PUT", `/api/penerima/${relaId}`, sa, { ...rela, setujuData: false })).error, null)
assert.equal((await call("GET", `/api/penerima/${relaId}`, sa)).setujuData, "")
assert.ok((await call("GET", `/api/penerima/${relaId}/riwayat`, sa)).rows.some((r: any) => r.kolom === "setuju_data"))
const beaSetuju = (await call("POST", "/api/penerima", sa, { nik: "5203071101067792", nama: "Bea Tanpa Isian", desa: PANCOR, jenis: "beasiswa", setujuData: true })).id!
assert.equal((await call("GET", `/api/penerima/${beaSetuju}`, sa)).setujuData, "") // hanya relawan

// ===================== perlu diperiksa =====================
assert.equal((await call("GET", "/api/penerima/periksa", sa)).status, 403) // fitur mati
assert.equal((await call("POST", "/api/penerima/bukan-ganda", sa, { ids: [] })).status, 403)
assert.equal((await atur(sa, "perlu_diperiksa", true)).error, null)
assert.equal((await call("GET", "/api/penerima/periksa", amat)).status, 403)
const buatKembar = async (nik: string, nama: string, desa = PANCOR) => {
  const r = await call("POST", "/api/penerima", sa, { nik, nama, desa, jenis: "pendukung", abaikanMirip: true })
  assert.equal(r.error, null, nama)
  return r.id!
}
const k1 = await buatKembar("5203070902067701", "Orang Kembar")
const k2 = await buatKembar("5203070902067702", "orang  kembar")
const luarK = await buatKembar("5203071003067701", "Beda Wilayah")
await buatKembar("5203071003067702", "Beda Wilayah", PRAYA)
const grupDari = async (c: string) => (await call("GET", "/api/penerima/periksa", c)).ganda.map((g: any) => g.rows.map((r: any) => r.id).sort())
const adaGrup = async (c: string, ids: string[]) => (await grupDari(c)).some((g: string[]) => g.join() === [...ids].sort().join())
const periksaSa = await call("GET", "/api/penerima/periksa", sa)
assert.ok(periksaSa.belumLengkap.pendukung > 0)
assert.equal(periksaSa.belumLengkap.pendukung, (await call("GET", "/api/penerima?jenis=pendukung&kurang=1", sa)).total)
assert.ok(!JSON.stringify(periksaSa).includes("5203070902067701")) // NIK tetap tersamar
assert.ok(await adaGrup(sa, [k1, k2]))
assert.ok((await grupDari(sa)).some((g: string[]) => g.includes(luarK)))
assert.ok(!(await grupDari(koor2)).some((g: string[]) => g.includes(luarK))) // pasangannya di luar wilayah: tidak diperlihatkan
assert.ok(await adaGrup(koor2, [k1, k2]))
const bukan = (c: string, ids: unknown) => call("POST", "/api/penerima/bukan-ganda", c, { ids })
assert.equal((await bukan(sa, [k1])).status, 400)
assert.equal((await bukan(sa, [k1, relaId])).status, 400) // bukan satu kelompok
assert.equal((await bukan(koor2, [luarK, k1])).status, 400)
assert.equal((await bukan(amat, [k1, k2])).status, 403)
const jauh = (await call("GET", "/api/penerima/periksa", sa)).ganda.flatMap((g: any) => g.rows).find((r: any) => r.desa === PRAYA).id
assert.equal((await bukan(koor2, [luarK, jauh])).status, 404) // sebagian di luar wilayah
assert.equal((await bukan(koor2, [k1, k2])).error, null)
assert.ok(!(await grupDari(sa)).some((g: string[]) => g.includes(k1)))
const k3 = await buatKembar("5203070902067703", "Orang Kembar") // anggota baru: kelompoknya muncul lagi
assert.ok(await adaGrup(sa, [k1, k2, k3]))
assert.equal((await call("DELETE", `/api/penerima/${k3}`, sa)).error, null) // yang di Sampah tidak ikut
assert.ok(!(await grupDari(sa)).some((g: string[]) => g.includes(k1)))
assert.equal((await call("GET", "/api/log?aksi=penerima.bukan_ganda", sa)).rows.length, 1)
assert.equal((await atur(sa, "perlu_diperiksa", false)).error, null)

// ===================== semua rute API menolak yang belum masuk =====================
const TERBUKA = new Set(["/api/health", "/api/bootstrap", "/api/login", "/api/logout", "/api/publik/beasiswa"])
let diperiksa = 0
for (const r of app.routes) {
  if (!r.path.startsWith("/api/") || r.path.includes("*") || r.method === "ALL" || TERBUKA.has(r.path)) continue
  const res = await app.request(r.path.replace(/:\w+/g, "x"), { method: r.method, headers: { "content-type": "application/json" }, body: r.method === "GET" ? undefined : "{}" })
  assert.ok([401, 403, 404].includes(res.status), `${r.method} ${r.path} tanpa masuk: ${res.status}`)
  diperiksa++
}
assert.ok(diperiksa > 50, `hanya ${diperiksa} rute diperiksa`)

// header keamanan + health
const hres = await app.request("/api/health")
assert.deepEqual([hres.status, (await hres.json()).ok], [200, true])
assert.equal(hres.headers.get("x-content-type-options"), "nosniff")
assert.equal(hres.headers.get("x-frame-options"), "DENY")
assert.ok(hres.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"))
// OpenStreetMap menolak ubin tanpa Referer (403): lintas situs kirim asal saja, tanpa path.
assert.equal((await app.request("/api/bootstrap")).headers.get("referrer-policy"), "strict-origin-when-cross-origin")

await db.close()
console.log("OK — aturan izin dan aksi server")
