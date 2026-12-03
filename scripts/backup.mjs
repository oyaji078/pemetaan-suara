// Cadangan database MySQL/MariaDB ke berkas .sql.gz.
//   node --env-file=<env> scripts/backup.mjs [folder-tujuan]             (memakai mysqldump yang terpasang)
//   node --env-file=<env> scripts/backup.mjs [folder-tujuan] --docker    (pengembangan: mysqldump di layanan `db` compose.yaml)
// Jadwalkan harian lewat cron (hosting) atau Task Scheduler (Windows); cadangan lama tidak dihapus otomatis.
// PENTING: cadangan memuat kolom nik_asli (NIK terbaca) dan nama; perlakukan sebagai rahasia. Data tersandi lain butuh NIK_KEY:
// simpan kuncinya TERPISAH dari cadangan, dan uji pemulihan ke database kosong secara berkala.
import { spawn } from "node:child_process"
import { createWriteStream, mkdirSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { pipeline } from "node:stream/promises"
import { createGzip } from "node:zlib"

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL wajib diisi.")
  process.exit(1)
}
const args = process.argv.slice(2)
const docker = args.includes("--docker")
const dir = args.find((a) => !a.startsWith("--")) ?? "cadangan"
const u = new URL(process.env.DATABASE_URL)
const db = u.pathname.slice(1)
mkdirSync(dir, { recursive: true })
const berkas = join(dir, `suarapeta-${new Date().toISOString().replace(/[:.]/g, "-")}.sql.gz`)

const opsi = ["--single-transaction", "--hex-blob", "--no-tablespaces", "-u", decodeURIComponent(u.username), db]
// Kata sandi lewat environment, tidak di baris perintah (terlihat di daftar proses).
const env = { ...process.env, MYSQL_PWD: decodeURIComponent(u.password) }
const proses = docker
  ? spawn("docker", ["compose", "exec", "-T", "-e", "MYSQL_PWD", "db", "mysqldump", ...opsi], { env })
  : spawn("mysqldump", ["-h", u.hostname, "-P", u.port || "3306", ...opsi], { env })
let galat = ""
proses.stderr.on("data", (d) => (galat += d))
const selesai = new Promise((ok) => {
  proses.on("error", (e) => ((galat += e.message), ok(1)))
  proses.on("close", ok)
})
await pipeline(proses.stdout, createGzip(), createWriteStream(berkas)).catch((e) => (galat += e.message))
if ((await selesai) !== 0) {
  rmSync(berkas, { force: true }) // jangan tinggalkan cadangan setengah jadi yang tampak sah
  console.error("Cadangan GAGAL.", galat.trim().slice(-400))
  process.exit(1)
}
console.log(`Cadangan tersimpan: ${berkas} (${Math.round(statSync(berkas).size / 1024)} KB)`)
