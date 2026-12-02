// Adapter database tipis. Produksi: MySQL (DATABASE_URL=mysql://user:pass@127.0.0.1:3306/db).
// Pengembangan/uji: SQLite bawaan Node (DB_PATH atau ":memory:"). Semua SQL di server memakai
// subset yang sama untuk keduanya: placeholder `?`, REPLACE INTO, tanpa fitur khusus salah satu.
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2"
import * as schema from "./schema.ts"

export type Row = Record<string, any>
export type Db = {
  all(sql: string, params?: unknown[]): Promise<Row[]>
  run(sql: string, params?: unknown[]): Promise<void>
  close(): Promise<void>
  orm?: MySql2Database<typeof schema>
}

export async function openDb(url = process.env.DATABASE_URL, file = process.env.DB_PATH ?? "server/data.sqlite"): Promise<Db> {
  if (url) {
    // shortcut: jalur MySQL belum diuji otomatis (tak ada MySQL di mesin pengembangan); uji di staging sebelum dipakai.
    const mysql = await import("mysql2/promise")
    const pool = mysql.createPool({ uri: url, connectionLimit: 5 })
    const orm = drizzle(pool, { schema, mode: "default" })
    return {
      all: async (sql, params = []) => (await pool.query(sql, params))[0] as Row[],
      run: async (sql, params = []) => void (await pool.query(sql, params)),
      close: () => pool.end(),
      orm,
    }
  }
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(file)
  return {
    all: async (sql, params = []) => db.prepare(sql).all(...(params as any[])) as Row[],
    run: async (sql, params = []) => void db.prepare(sql).run(...(params as any[])),
    close: async () => db.close(),
  }
}

export { migrate } from "./migrate.ts"
