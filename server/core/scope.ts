import { like, or, sql, type SQL } from "drizzle-orm"
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core"
import type { User } from "../../shared/perm.ts"

/** Syarat "baris dalam wilayah `me`" (wilayah = awalan kode). Selalu mengembalikan syarat: `undefined` akan membuka semua data. */
export function dalamWilayah(me: User, kolom: AnyMySqlColumn): SQL {
  if (me.role === "superadmin") return sql`1=1`
  if (me.scope.length === 0) return sql`1=0`
  return or(...me.scope.map((k) => like(kolom, k + "%")))!
}
