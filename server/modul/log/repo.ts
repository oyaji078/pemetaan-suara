// Pembacaan log audit. Penulisan ada di server/core/audit.ts (dipakai semua modul).
import { and, count, desc, eq, gt, gte, like, lte, or, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import { can, type User } from "../../../shared/perm.ts"
import { dalamWilayah } from "../../core/scope.ts"
import * as skema from "../../core/schema.ts"
import { auditLog } from "../../core/schema.ts"

export type SaringLog = { aksi?: string; user?: string; target?: string; dari?: string; sampai?: string }

/** Baris yang boleh dilihat: Superadmin semua; yang berizin log.lihat = wilayahnya + miliknya; lainnya hanya miliknya. */
function terlihat(me: User): SQL | undefined {
  if (me.role === "superadmin") return undefined
  const milik = eq(auditLog.userId, me.id)
  return can(me, "log.lihat") ? or(dalamWilayah(me, auditLog.wilayah), milik) : milik
}

export class LogRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }

  async daftar(me: User, f: SaringLog, limit: number, offset: number) {
    const syarat = and(
      terlihat(me),
      f.aksi ? like(auditLog.aksi, `${f.aksi}%`) : undefined,
      f.user ? like(auditLog.userNama, `%${f.user}%`) : undefined,
      f.target ? eq(auditLog.targetId, f.target) : undefined,
      f.dari ? gte(auditLog.ts, f.dari) : undefined,
      f.sampai ? lte(auditLog.ts, f.sampai + "T23:59:59.999Z") : undefined,
    )
    const [{ n }] = await this.orm.select({ n: count() }).from(auditLog).where(syarat)
    const rows = await this.orm.select().from(auditLog).where(syarat).orderBy(desc(auditLog.ts), desc(auditLog.id)).limit(limit).offset(offset)
    return { total: n, rows }
  }
  /** Lima akun teratas untuk satu aksi sejak `sejak`. */
  async teratas(me: User, aksi: string, sejak: string) {
    return this.orm
      .select({ nama: auditLog.userNama, n: count() })
      .from(auditLog)
      .where(and(terlihat(me), eq(auditLog.aksi, aksi), gt(auditLog.ts, sejak)))
      .groupBy(auditLog.userId, auditLog.userNama)
      .orderBy(desc(count()))
      .limit(5)
  }
}
