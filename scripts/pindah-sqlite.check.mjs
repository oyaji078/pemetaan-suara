// Cek pemindahan SQLite -> MySQL: node scripts/pindah-sqlite.check.mjs  (database uji; `pnpm db:up` dulu)
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { dbUji, openDb } from "../server/core/db.ts"
import { nikCrypto } from "../server/core/nikcrypto.ts"
import { STEPS } from "../server/core/migrate.ts"
import { pindah } from "./pindah-sqlite.mjs"

const url = process.env.TEST_DATABASE_URL ?? "mysql://root:ujicoba@127.0.0.1:3318/suarapeta_test"
assert.ok(dbUji(url), "Cek ini menghapus tabel: nama database wajib berakhiran _test.")
const db = await openDb(url)
const KEY = "test-key-test-key-test-key-test-key-0123"
const kosongkan = async () => {
  for (const r of await db.all("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()")) await db.run(`DROP TABLE IF EXISTS \`${r.t}\``)
}
const dir = mkdtempSync(join(tmpdir(), "pindah-"))
function sumber(nama, namaUser, versi = 7) {
  const file = join(dir, nama)
  const s = new DatabaseSync(file)
  s.exec(`CREATE TABLE schema_version (v INTEGER PRIMARY KEY, applied_at TEXT);
    CREATE TABLE users (id TEXT PRIMARY KEY, nama TEXT, username TEXT, pass_hash TEXT, role TEXT, scope TEXT);
    CREATE TABLE berkas (id TEXT, penerima_id TEXT, jenis TEXT, nama_asli TEXT, mime TEXT, bytes INTEGER, sha256 TEXT, data BLOB, dibuat_oleh TEXT, dibuat_pada TEXT);
    CREATE TABLE ekspor (id TEXT)`)
  s.prepare("INSERT INTO schema_version VALUES (?, '')").run(versi)
  s.prepare("INSERT INTO users VALUES ('u1', ?, 'a', 'h', 'superadmin', '[]')").run(namaUser)
  s.prepare("INSERT INTO berkas VALUES ('b1','p1','profil','f.jpg','image/jpeg',4,'x',?,'u1','')").run(new Uint8Array([0, 255, 16, 0]))
  s.close()
  return file
}

try {
  await kosongkan()
  const file = sumber("baik.sqlite", "Budi")
  await assert.rejects(pindah(file, url), /NIK_KEY/) // tanpa kunci tidak ada yang disalin
  assert.deepEqual(await pindah(file, url, KEY), { users: 1, berkas: 1 }) // tabel kosong tidak dilaporkan
  // foto profil salinan ikut dienkripsi oleh langkah sesudah versi 7, dan isinya utuh
  assert.deepEqual([...nikCrypto(KEY).decryptBytes((await db.all("SELECT data FROM berkas"))[0].data)], [0, 255, 16, 0])
  await assert.rejects(pindah(file, url, KEY), /tidak kosong/)
  assert.equal(Number((await db.all("SELECT COUNT(*) AS n FROM users"))[0].n), 1)
  // setelah disalin, tujuan dimigrasi sampai versi terbaru (langkah yang mengubah data ikut mengenai baris salinan)
  const versiKini = async () => Number((await db.all("SELECT MAX(v) AS v FROM schema_version"))[0].v)
  assert.equal(await versiKini(), STEPS.at(-1).v)
  // tujuan kosong tapi sudah lebih baru ditolak: baris salinan tidak akan pernah melewati langkah yang sudah lewat
  for (const t of ["users", "berkas"]) await db.run(`DELETE FROM ${t}`)
  await assert.rejects(pindah(file, url, KEY), /lebih baru/)

  await kosongkan()
  await assert.rejects(pindah(sumber("panjang.sqlite", "x".repeat(200)), url, KEY), /users/) // kolom VARCHAR(120)
  for (const t of ["users", "berkas"]) assert.equal(Number((await db.all(`SELECT COUNT(*) AS n FROM ${t}`))[0].n), 0) // dibatalkan seluruhnya

  await assert.rejects(pindah(sumber("lama.sqlite", "Budi", 5), url, KEY), /versi/)
  await assert.rejects(pindah(join(dir, "tidak-ada.sqlite"), url, KEY))
} finally {
  await kosongkan()
  await db.close()
  rmSync(dir, { recursive: true, force: true })
}
console.log("OK — pemindahan SQLite ke MySQL")
