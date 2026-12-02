// Adapter database tipis, hanya MySQL/MariaDB: DATABASE_URL=mysql://user:pass@127.0.0.1:3306/db.
// Pengembangan dan uji memakai compose.yaml (`pnpm db:up`).
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2"
import * as schema from "./schema.ts"

export type Row = Record<string, any>
export type Db = {
  all(sql: string, params?: unknown[]): Promise<Row[]>
  run(sql: string, params?: unknown[]): Promise<void>
  close(): Promise<void>
  orm: MySql2Database<typeof schema>
}

/** Database uji boleh dikosongkan tes: hanya yang namanya berakhiran `_test`. */
export const dbUji = (url: string) => new URL(url).pathname.endsWith("_test")

export async function openDb(url = process.env.DATABASE_URL): Promise<Db> {
  if (!url) throw new Error("DATABASE_URL wajib diisi, mis. mysql://root:ujicoba@127.0.0.1:3318/suarapeta_dev (jalankan dulu: pnpm db:up).")
  const mysql = await import("mysql2/promise")
  const pool = mysql.createPool({ uri: url, connectionLimit: 5 })
  return {
    all: async (sql, params = []) => (await pool.query(sql, params))[0] as Row[],
    run: async (sql, params = []) => void (await pool.query(sql, params)),
    close: () => pool.end(),
    orm: drizzle(pool, { schema, mode: "default" }),
  }
}

export { migrate } from "./migrate.ts"
