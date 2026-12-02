// Cadangan database MySQL/MariaDB: menampilkan perintah mysqldump yang dianjurkan.
//   node --env-file=<env> scripts/backup.mjs [folder-tujuan]
// PENTING: NIK, No. KK, dan berkas KTP terenkripsi dengan NIK_KEY. Cadangan tanpa NIK_KEY tidak bisa dibaca; simpan kuncinya TERPISAH dari cadangan.
import { join } from "node:path"

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL wajib diisi.")
  process.exit(1)
}
const dir = process.argv[2] ?? "cadangan"
const cap = new Date().toISOString().replace(/[:.]/g, "-")
const u = new URL(process.env.DATABASE_URL)
console.log("Jalankan di server (kata sandi dibaca dari env, jangan ditulis di baris perintah):")
console.log(`  MYSQL_PWD="$DB_PASSWORD" mysqldump --single-transaction --hex-blob -h ${u.hostname} -P ${u.port || 3306} -u ${u.username} ${u.pathname.slice(1)} | gzip > ${join(dir, `suarapeta-${cap}.sql.gz`)}`)
console.log("Jadwalkan harian lewat cron hosting, dan uji pemulihan ke database kosong secara berkala.")
