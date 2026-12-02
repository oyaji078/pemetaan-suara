import { asc, desc, eq } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import * as skema from "../../core/schema.ts"
import { auditLog, sessions, users } from "../../core/schema.ts"

export class AkunRepo {
  orm: MySql2Database<typeof skema>
  kunci: NikCrypto
  constructor(orm: MySql2Database<typeof skema>, kunci: NikCrypto) {
    this.orm = orm
    this.kunci = kunci
  }

  // nomor HP akun tersandi
  private segel<T extends { hp?: string }>(isi: T): T {
    return isi.hp === undefined ? isi : { ...isi, hp: this.kunci.segel(isi.hp) }
  }
  async semua() {
    return (await this.orm.select().from(users).orderBy(asc(users.nama))).map((r) => ({ ...r, hp: this.kunci.buka(r.hp) }))
  }
  async namaPengguna() {
    return new Set((await this.orm.select({ u: users.username }).from(users)).map((r) => r.u))
  }
  async tambah(baris: typeof users.$inferInsert) {
    await this.orm.insert(users).values(this.segel(baris))
  }
  async ubah(id: string, isi: Partial<typeof users.$inferInsert>) {
    await this.orm.update(users).set(this.segel(isi)).where(eq(users.id, id))
  }
  /** Ubah akun dan putus semua sesinya sekaligus (reset sandi, nonaktifkan). */
  async ubahDanKeluarkan(id: string, isi: Partial<typeof users.$inferInsert>) {
    await this.orm.transaction(async (tx) => {
      await tx.update(users).set(this.segel(isi)).where(eq(users.id, id))
      await tx.delete(sessions).where(eq(sessions.userId, id))
    })
  }
  async aktivitas(userId: string) {
    const rows = await this.orm.select().from(auditLog).where(eq(auditLog.userId, userId)).orderBy(desc(auditLog.ts)).limit(50)
    return rows.map((r) => ({ ts: r.ts, aksi: r.aksi, target_jenis: r.targetJenis, target_id: r.targetId, detail: JSON.parse(r.detail || "{}") }))
  }
}
