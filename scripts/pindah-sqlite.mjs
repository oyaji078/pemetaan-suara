// Sekali pakai: menyalin database SQLite lama ke MySQL yang masih kosong. Berkas SQLite hanya dibaca.
//   node --env-file=server/dev.env scripts/pindah-sqlite.mjs server/dev.sqlite
// Jalankan SEBELUM server pertama kali menyala di database tujuan (server mengisi akun awal).
import { resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import mysql from "mysql2/promise"
import { migrate, openDb } from "../server/core/db.ts"
import { nikCrypto } from "../server/core/nikcrypto.ts"

// Tujuan dimigrasi sampai versi sumber, baris disalin, lalu langkah sesudahnya dijalankan atas baris salinan.
const VERSI_SUMBER = 7

export async function pindah(berkasSqlite, url, nikKey) {
  if (!nikKey) throw new Error("NIK_KEY wajib: data yang disalin langsung disandikan.")
  nikCrypto(nikKey) // gagal di sini bila kuncinya tidak layak, sebelum apa pun disalin
  const asal = new DatabaseSync(berkasSqlite, { readOnly: true })
  try {
    const versi = asal.prepare("SELECT MAX(v) AS v FROM schema_version").get().v
    if (versi !== VERSI_SUMBER) throw new Error(`Skema sumber versi ${versi}; yang bisa dipindah hanya versi ${VERSI_SUMBER}.`)
    const db = await openDb(url)
    await migrate(db, { sampai: VERSI_SUMBER })
    await db.close()

    const conn = await mysql.createConnection(url)
    try {
      const [tabel] = await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'schema_version'")
      for (const { t } of tabel) {
        const [[{ n }]] = await conn.query("SELECT COUNT(*) AS n FROM ??", [t])
        if (Number(n)) throw new Error(`Tujuan tidak kosong (tabel ${t} berisi ${n} baris). Tidak ada yang disalin.`)
      }
      const [[{ v }]] = await conn.query("SELECT MAX(v) AS v FROM schema_version")
      if (Number(v) > VERSI_SUMBER) throw new Error(`Skema tujuan versi ${v}, lebih baru dari sumber (${VERSI_SUMBER}). Pakai database tujuan yang benar-benar baru.`)
      const ada = new Set(asal.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name))
      const jumlah = {}
      await conn.beginTransaction()
      for (const { t } of tabel) {
        if (!ada.has(t)) continue
        const rows = asal.prepare(`SELECT * FROM "${t}"`).all()
        if (!rows.length) continue
        try {
          for (const row of rows) {
            const nilai = Object.values(row).map((v) => (v instanceof Uint8Array ? Buffer.from(v) : v))
            await conn.query(`INSERT INTO ?? (??) VALUES (?)`, [t, Object.keys(row), nilai])
          }
        } catch (e) {
          // Pesan galat MySQL bisa memuat isi baris (data pribadi): hanya kode galatnya yang diteruskan.
          throw new Error(`Gagal menyalin tabel ${t} (${e.code}). Seluruh pemindahan dibatalkan.`)
        }
        const [[{ n }]] = await conn.query("SELECT COUNT(*) AS n FROM ??", [t])
        if (Number(n) !== rows.length) throw new Error(`Jumlah baris tabel ${t} berbeda (${n} dari ${rows.length}). Seluruh pemindahan dibatalkan.`)
        jumlah[t] = rows.length
      }
      await conn.commit()
      const lanjut = await openDb(url)
      try {
        await migrate(lanjut, { nikKey })
      } finally {
        await lanjut.close()
      }
      return jumlah
    } catch (e) {
      await conn.rollback()
      throw e
    } finally {
      await conn.end()
    }
  } finally {
    asal.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file || !process.env.DATABASE_URL) {
    console.error("Pakai: node --env-file=server/dev.env scripts/pindah-sqlite.mjs <berkas.sqlite>")
    process.exit(1)
  }
  try {
    console.table(await pindah(file, process.env.DATABASE_URL, process.env.NIK_KEY))
    console.log("Selesai. Berkas SQLite lama tidak diubah dan masih berisi data: hapus sendiri bila sudah yakin.")
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
