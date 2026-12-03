import { and, desc, eq, gt, like, lt, ne } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import * as skema from "../../core/schema.ts"
import { sessions, users } from "../../core/schema.ts"

export class SesiRepo {
  orm: MySql2Database<typeof skema>
  kunci: NikCrypto
  constructor(orm: MySql2Database<typeof skema>, kunci: NikCrypto) {
    this.orm = orm
    this.kunci = kunci
  }

  /** Pengguna aktif pemilik sesi yang belum habis, beserta waktu terakhir sesi dipakai. */
  async penggunaDariToken(tokenHash: string, sekarang: number) {
    const r = (
      await this.orm
        .select({ user: users, terakhir: sessions.lastSeen })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, sekarang), eq(users.aktif, 1)))
    )[0]
    return r && { ...r, user: { ...r.user, hp: this.kunci.buka(r.user.hp) } }
  }
  async sentuh(tokenHash: string, sekarang: number) {
    await this.orm.update(sessions).set({ lastSeen: sekarang }).where(eq(sessions.tokenHash, tokenHash))
  }
  async userByUsername(username: string) {
    return (await this.orm.select().from(users).where(eq(users.username, username)))[0]
  }
  async userById(id: string) {
    return (await this.orm.select().from(users).where(eq(users.id, id)))[0]
  }
  segel(teks: string) {
    return this.kunci.segel(teks)
  }
  bukaTeks(teks: string) {
    return this.kunci.buka(teks)
  }
  async ubahUser(id: string, isi: Partial<typeof users.$inferInsert>) {
    await this.orm.update(users).set(isi).where(eq(users.id, id))
  }
  async buka(sesi: typeof sessions.$inferInsert) {
    await this.orm.delete(sessions).where(lt(sessions.expiresAt, sesi.createdAt!))
    await this.orm.insert(sessions).values(sesi)
  }
  async tutup(tokenHash: string) {
    await this.orm.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
  }
  async tutupLain(userId: string, kecuali: string) {
    await this.orm.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, kecuali)))
  }
  async tutupBerawalan(userId: string, awalan: string) {
    await this.orm.delete(sessions).where(and(eq(sessions.userId, userId), like(sessions.tokenHash, `${awalan}%`)))
  }
  aktif(userId: string, sekarang: number) {
    return this.orm.select().from(sessions).where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, sekarang))).orderBy(desc(sessions.lastSeen))
  }
}
