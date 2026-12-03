import { and, asc, count, desc, eq, gt, inArray, like, lt, or, sql } from "drizzle-orm"
import type { Saring } from "../../../shared/ekspor.ts"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { User } from "../../../shared/perm.ts"
import { dalamWilayah } from "../../core/scope.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import { bukaPenerima } from "../../core/penerima-sandi.ts"
import * as skema from "../../core/schema.ts"
import { ekspor, penerima, users, wilayah } from "../../core/schema.ts"

export type BarisEkspor = typeof ekspor.$inferSelect

export class EksporRepo {
  orm: MySql2Database<typeof skema>
  kunci: NikCrypto
  constructor(orm: MySql2Database<typeof skema>, kunci: NikCrypto) {
    this.orm = orm
    this.kunci = kunci
  }

  // Saringan hanya MEMPERSEMPIT: wilayah pemohon selalu ikut disyaratkan.
  private milik(pemohon: User, jenis: string, s: Saring) {
    const f = s.filter ?? {}
    return and(
      dalamWilayah(pemohon, penerima.desa), eq(penerima.jenis, jenis), eq(penerima.deletedAt, ""),
      s.ids ? inArray(penerima.id, s.ids) : undefined,
      f.kab ? eq(penerima.kab, f.kab) : undefined, f.kec ? eq(penerima.kec, f.kec) : undefined, f.desa ? eq(penerima.desa, f.desa) : undefined,
      f.jenjang ? eq(penerima.jenjang, f.jenjang) : undefined, f.status ? eq(penerima.status, f.status) : undefined,
      f.q ? or(like(penerima.nama, `%${f.q}%`), like(penerima.sekolah, `%${f.q}%`)) : undefined,
    )
  }
  async orang(pemohon: User, jenis: string, s: Saring = {}) {
    const rows = await this.orm.select().from(penerima).where(this.milik(pemohon, jenis, s)).orderBy(asc(penerima.nama))
    return rows.map((r) => bukaPenerima(this.kunci, r))
  }
  async jumlahOrang(pemohon: User, jenis: string, s: Saring = {}) {
    return (await this.orm.select({ n: count() }).from(penerima).where(this.milik(pemohon, jenis, s)))[0].n
  }
  async namaSls(kode: string[]) {
    return new Map(kode.length ? (await this.orm.select({ kode: wilayah.kode, nama: wilayah.nama }).from(wilayah).where(inArray(wilayah.kode, kode))).map((r) => [r.kode, r.nama]) : [])
  }
  async jumlahSejak(pemohonId: string, sejak: string) {
    return (await this.orm.select({ n: count() }).from(ekspor).where(and(eq(ekspor.pemohonId, pemohonId), gt(ekspor.dibuat, sejak))))[0].n
  }
  async tambah(baris: typeof ekspor.$inferInsert) {
    await this.orm.insert(ekspor).values(baris)
  }
  terbaru() {
    return this.orm.select().from(ekspor).orderBy(desc(ekspor.dibuat)).limit(300)
  }
  async byId(id: string) {
    return (await this.orm.select().from(ekspor).where(eq(ekspor.id, id)))[0]
  }
  async ubah(id: string, isi: Partial<typeof ekspor.$inferInsert>) {
    await this.orm.update(ekspor).set(isi).where(eq(ekspor.id, id))
  }
  /** Naikkan hitungan unduhan hanya bila masih di bawah batas; satu perintah, jadi permintaan serentak tak bisa menembusnya. */
  async pakaiUnduhan(id: string, maks: number) {
    const [r] = await this.orm.update(ekspor).set({ unduhan: sql`${ekspor.unduhan} + 1` }).where(and(eq(ekspor.id, id), lt(ekspor.unduhan, maks)))
    return r.affectedRows === 1
  }
  async userById(id: string) {
    return (await this.orm.select().from(users).where(eq(users.id, id)))[0]
  }
}
