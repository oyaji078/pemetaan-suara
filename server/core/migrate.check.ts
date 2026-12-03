// Cek migrasi enkripsi atas data lama: node server/core/migrate.check.ts   (database uji; tabelnya DIHAPUS)
import assert from "node:assert/strict"
import { createApp } from "../app.ts"
import { hashPassword } from "../auth.ts"
import { dbUji, migrate, openDb } from "./db.ts"
import { nikCrypto } from "./nikcrypto.ts"

const url = process.env.TEST_DATABASE_URL ?? "mysql://root:ujicoba@127.0.0.1:3318/suarapeta_test"
assert.ok(dbUji(url), "Cek ini menghapus tabel: nama database wajib berakhiran _test.")
const KEY = "test-key-test-key-test-key-test-key-0123"
const k = nikCrypto(KEY)
const db = await openDb(url)
const satu = async (sql: string, p: unknown[] = []) => (await db.all(sql, p))[0]
const versi = async () => Number((await satu("SELECT MAX(v) AS v FROM schema_version")).v)
for (const r of await db.all("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()")) await db.run(`DROP TABLE IF EXISTS \`${r.t}\``)

// ---- keadaan sebelum enkripsi: skema v8 dengan teks biasa ----
await migrate(db, { sampai: 8 })
// Akun ditulis dengan SQL mentah: skema lama belum punya kolom-kolom yang ditambahkan sesudahnya.
for (const [id, nama, sandi] of [["u1", "superadmin", "super123"], ["u2", "admin", "admin123"]])
  await db.run("INSERT INTO users (id, nama, username, pass_hash, role, scope, aktif) VALUES (?,?,?,?,?,?,1)", [id, nama, nama, await hashPassword(sandi), nama, nama === "admin" ? '["ID5203"]' : "[]"])
const foto = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const ktp = k.encryptBytes(foto)
const tambah = (id: string, nik: string, isi: Record<string, unknown>) => {
  const baris: Record<string, unknown> = {
    id, nik_enc: k.encrypt(nik), nik_hash: k.hash(`${nik}:pendukung`), nik_mask: "5203••••0001", nama: id, jk: "L", tgl_lahir: "1997-08-17", alamat: "", rt: "", rw: "",
    desa: "ID5203070009", kec: "ID5203070", kab: "ID5203", sekolah: "", jenjang: "", kelas: "", program: "", status: "aktif", hp: "", wali: "", sosmed: "{}", catatan: "",
    sumber: "manual", verifikasi: "ok", dibuat_oleh: "x", dibuat_nama: "x", updated_at: "2026-01-01T00:00:00.000Z", jenis: "pendukung", ...isi,
  }
  const kolom = Object.keys(baris)
  return db.run(`INSERT INTO penerima (${kolom.join(",")}) VALUES (${kolom.map(() => "?").join(",")})`, Object.values(baris))
}
// "v1:" di awal teks ketikan lama tidak boleh dikira sudah tersegel
await tambah("p-isi", "5203071708970001", { alamat: "v1: Jalan Mawar 5", hp: "081234500001", hp_wali: "081234500002", email: "lama@contoh.id", lat: -8.65231, lng: 116.53219 })
await tambah("p-kosong", "5203071708970002", {})
await db.run("INSERT INTO kontak_wilayah (id, desa, nama, jabatan, hp, sosmed, dibuat_oleh, updated_at) VALUES ('k1','ID5203070009','Pak RT','RT','081234500003','{}','x','')")
await db.run("UPDATE users SET hp = '081234500004' WHERE username = 'admin'")
const berkas = (id: string, jenis: string, data: Buffer) =>
  db.run("INSERT INTO berkas (id, penerima_id, jenis, nama_asli, mime, bytes, sha256, data, dibuat_oleh, dibuat_pada) VALUES (?, 'p-isi', ?, 'f.jpg', 'image/jpeg', 8, 'x', ?, 'x', '')", [id, jenis, data])
await berkas("b-profil", "profil", foto)
await berkas("b-ktp", "ktp", ktp)
for (const [id, kolom] of [["h1", "alamat"], ["h2", "nama"]]) await db.run("INSERT INTO penerima_riwayat VALUES (?, 'p-isi', '', 'x', 'x', ?, 'isi lama', 'isi baru')", [id, kolom])

// ---- tanpa kunci: ditolak, versi tidak maju ----
await assert.rejects(migrate(db), /NIK_KEY/)
assert.equal(await versi(), 8)

const periksa = async () => {
  const p = await satu("SELECT * FROM penerima WHERE id = 'p-isi'")
  const asli: Record<string, string> = { alamat: "v1: Jalan Mawar 5", hp: "081234500001", hp_wali: "081234500002", email: "lama@contoh.id", tgl_lahir: "1997-08-17", lat: "-8.65231", lng: "116.53219" }
  for (const [kolom, nilai] of Object.entries(asli)) {
    assert.ok(String(p[kolom]).startsWith("v1:") && !String(p[kolom]).includes(nilai), kolom)
    assert.equal(k.buka(String(p[kolom])), nilai, kolom) // sekali dibuka langsung teks asli: tidak tersegel dua kali
  }
  assert.equal(p.lahir_sidik, k.sidik("1997-08-17"))
  const q = await satu("SELECT * FROM penerima WHERE id = 'p-kosong'")
  assert.deepEqual([q.alamat, q.hp, q.hp_wali, q.email, q.lat, q.lng], ["", "", "", "", null, null]) // kosong tetap kosong
  assert.equal(k.buka(String((await satu("SELECT hp FROM kontak_wilayah WHERE id = 'k1'")).hp)), "081234500003")
  assert.equal(k.buka(String((await satu("SELECT hp FROM users WHERE username = 'admin'")).hp)), "081234500004")
  assert.ok(k.decryptBytes(Buffer.from((await satu("SELECT data FROM berkas WHERE id = 'b-profil'")).data)).equals(foto))
  assert.ok(Buffer.from((await satu("SELECT data FROM berkas WHERE id = 'b-ktp'")).data).equals(ktp)) // sudah terenkripsi: tidak disentuh
  assert.deepEqual((await db.all("SELECT kolom, lama, baru FROM penerima_riwayat ORDER BY id")).map((r) => [r.kolom, r.lama, r.baru]), [["alamat", "", ""], ["nama", "isi lama", "isi baru"]])
}
await migrate(db, { nikKey: KEY })
await periksa()
// terputus sebelum versinya tercatat lalu diulang: hasilnya sama
await db.run("DELETE FROM schema_version WHERE v = 9")
await migrate(db, { nikKey: KEY })
await periksa()

// ---- NIK terbaca (jaga-jaga bila kunci hilang): terisi dari baris lama, tidak pernah dikirim lewat API ----
assert.equal((await satu("SELECT nik_asli FROM penerima WHERE id = 'p-isi'")).nik_asli, "5203071708970001")

// ---- API membaca teks asli ----
const app = createApp(db, { nikKey: KEY })
const masuk = await app.request("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "superadmin", password: "super123" }) })
const cookie = masuk.headers.get("set-cookie")!.split(";")[0]
const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json() as Promise<any>
const d = await get("/api/penerima/p-isi")
assert.deepEqual([d.alamat, d.hp, d.hpWali, d.email, d.lahir, d.lat, d.lng], ["v1: Jalan Mawar 5", "081234500001", "081234500002", "lama@contoh.id", "1997-08-17", -8.65231, 116.53219])
for (const path of ["/api/penerima/p-isi", "/api/penerima?jenis=pendukung"]) assert.ok(!JSON.stringify(await get(path)).includes("5203071708970001"), `NIK utuh bocor di ${path}`)
assert.equal((await get("/api/kontak")).rows[0].hp, "081234500003")
assert.equal((await get("/api/akun?q=admin")).rows.find((r: any) => r.username === "admin").hp, "081234500004")

await db.close()
console.log("OK — migrasi enkripsi data lama")
