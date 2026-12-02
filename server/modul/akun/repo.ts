import { asc, desc, eq } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { auditLog, sessions, users } from "../../core/schema.ts"

export class AkunRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }

  semua() {
    return this.orm.select().from(users).orderBy(asc(users.nama))
  }
  async namaPengguna() {
    return new Set((await this.orm.select({ u: users.username }).from(users)).map((r) => r.u))
  }
  async tambah(baris: typeof users.$inferInsert) {
    await this.orm.insert(users).values(baris)
  }
  async ubah(id: string, isi: Partial<typeof users.$inferInsert>) {
    await this.orm.update(users).set(isi).where(eq(users.id, id))
  }
  /** Ubah akun dan putus semua sesinya sekaligus (reset sandi, nonaktifkan). */
  async ubahDanKeluarkan(id: string, isi: Partial<typeof users.$inferInsert>) {
    await this.orm.transaction(async (tx) => {
      await tx.update(users).set(isi).where(eq(users.id, id))
      await tx.delete(sessions).where(eq(sessions.userId, id))
    })
  }
  async aktivitas(userId: string) {
    const rows = await this.orm.select().from(auditLog).where(eq(auditLog.userId, userId)).orderBy(desc(auditLog.ts)).limit(50)
    return rows.map((r) => ({ ts: r.ts, aksi: r.aksi, target_jenis: r.targetJenis, target_id: r.targetId, detail: JSON.parse(r.detail || "{}") }))
  }
}
