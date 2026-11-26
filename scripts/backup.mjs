// Cadangan database. SQLite: salinan utuh yang konsisten (VACUUM INTO). MySQL: tampilkan perintah mysqldump yang dianjurkan.
//   node scripts/backup.mjs [folder-tujuan]
// PENTING: NIK, No. KK, dan berkas KTP terenkripsi dengan NIK_KEY. Cadangan tanpa NIK_KEY tidak bisa dibaca; simpan kuncinya TERPISAH dari cadangan.
import { mkdirSync } from "node:fs"
import { join } from "node:path"

const dir = process.argv[2] ?? "cadangan"
const cap = new Date().toISOString().replace(/[:.]/g, "-")
if (process.env.DATABASE_URL) {
  const u = new URL(process.env.DATABASE_URL)
  console.log("MySQL terdeteksi. Jalankan di server (kata sandi dibaca dari env, jangan ditulis di baris perintah):")
  console.log(`  MYSQL_PWD="$DB_PASSWORD" mysqldump --single-transaction -h ${u.hostname} -u ${u.username} ${u.pathname.slice(1)} | gzip > ${join(dir, `suarapeta-${cap}.sql.gz`)}`)
  console.log("Jadwalkan harian lewat cron hosting, dan uji pemulihan ke database kosong secara berkala.")
} else {
  const { DatabaseSync } = await import("node:sqlite")
  const src = process.env.DB_PATH ?? "server/data.sqlite"
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `suarapeta-${cap}.sqlite`)
  const db = new DatabaseSync(src)
  db.exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`)
  db.close()
  console.log(`Cadangan ditulis: ${out} (dari ${src}). Simpan NIK_KEY terpisah.`)
}
