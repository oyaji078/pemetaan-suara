// Satu-satunya tempat modul kunjungan menyentuh database.
import { and, asc, count, desc, eq, gte, inArray, like, lte, max, or } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { User } from "../../../shared/perm.ts"
import { dalamWilayah } from "../../core/scope.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import * as skema from "../../core/schema.ts"
import { kontakWilayah as kontak, kunjungan, kunjunganPenerima as tautanPenerima, penerima } from "../../core/schema.ts"

export type BarisKontak = typeof kontak.$inferSelect
export type BarisKunjungan = typeof kunjungan.$inferSelect
export type IsiKontak = Pick<BarisKontak, "desa" | "nama" | "jabatan" | "hp" | "sosmed" | "updatedAt">
export type IsiKunjungan = Omit<BarisKunjungan, "id" | "dibuatOleh" | "dibuatNama">
export type SaringKontak = { desa?: string; kab?: string; kec?: string; q?: string }
export type SaringKunjungan = { dari?: string; sampai?: string; desa?: string; kec?: string; kab?: string }

export class KunjunganRepo {
  orm: MySql2Database<typeof skema>
  kunci: NikCrypto
  constructor(orm: MySql2Database<typeof skema>, kunci: NikCrypto) {
    this.orm = orm
    this.kunci = kunci
  }

  // ---- kontak (nomor HP tersandi) ----
  private buka(r: BarisKontak): BarisKontak {
    return { ...r, hp: this.kunci.buka(r.hp) }
  }
  private segel<T extends { hp: string }>(r: T): T {
    return { ...r, hp: this.kunci.segel(r.hp) }
  }
  async daftarKontak(me: User, f: SaringKontak, limit: number, offset: number) {
    const syarat = and(
      dalamWilayah(me, kontak.desa),
      f.desa ? eq(kontak.desa, f.desa) : undefined,
      f.kab ? like(kontak.desa, f.kab + "%") : undefined,
      f.kec ? like(kontak.desa, f.kec + "%") : undefined,
      f.q ? or(like(kontak.nama, `%${f.q}%`), like(kontak.jabatan, `%${f.q}%`)) : undefined,
    )
    const [{ n }] = await this.orm.select({ n: count() }).from(kontak).where(syarat)
    const rows = await this.orm.select().from(kontak).where(syarat).orderBy(asc(kontak.nama)).limit(limit).offset(offset)
    return { total: n, rows: rows.map((r) => this.buka(r)) }
  }
  async kontakById(id: string) {
    const r = (await this.orm.select().from(kontak).where(eq(kontak.id, id)))[0]
    return r && this.buka(r)
  }
  async kontakByIds(ids: string[]) {
    return ids.length ? (await this.orm.select().from(kontak).where(inArray(kontak.id, ids))).map((r) => this.buka(r)) : []
  }
  async tambahKontak(baris: typeof kontak.$inferInsert) {
    await this.orm.insert(kontak).values(this.segel(baris))
  }
  async ubahKontak(id: string, isi: IsiKontak) {
    await this.orm.update(kontak).set(this.segel(isi)).where(eq(kontak.id, id))
  }
  /** Kunjungan yang memakainya hanya kehilangan tautan kontak. */
  async hapusKontak(id: string) {
    await this.orm.transaction(async (tx) => {
      await tx.update(kunjungan).set({ kontakId: "" }).where(eq(kunjungan.kontakId, id))
      await tx.delete(kontak).where(eq(kontak.id, id))
    })
  }

  // ---- kunjungan ----
  async byId(id: string) {
    return (await this.orm.select().from(kunjungan).where(eq(kunjungan.id, id)))[0]
  }
  async desaPenerima(ids: string[]) {
    return ids.length ? this.orm.select({ id: penerima.id, desa: penerima.desa }).from(penerima).where(inArray(penerima.id, ids)) : []
  }
  /** Kunjungan, kontak barunya, dan tautan penerima ditulis sekaligus atau tidak sama sekali. */
  async simpan(id: string, isi: IsiKunjungan, penerimaIds: string[], pembuat: { id: string; nama: string } | null, kontakBaru: typeof kontak.$inferInsert | null) {
    await this.orm.transaction(async (tx) => {
      if (kontakBaru) await tx.insert(kontak).values(this.segel(kontakBaru))
      if (pembuat) await tx.insert(kunjungan).values({ ...isi, id, dibuatOleh: pembuat.id, dibuatNama: pembuat.nama })
      else await tx.update(kunjungan).set(isi).where(eq(kunjungan.id, id))
      await tx.delete(tautanPenerima).where(eq(tautanPenerima.kunjunganId, id))
      if (penerimaIds.length) await tx.insert(tautanPenerima).values(penerimaIds.map((penerimaId) => ({ kunjunganId: id, penerimaId })))
    })
  }
  async hapus(id: string) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(tautanPenerima).where(eq(tautanPenerima.kunjunganId, id))
      await tx.delete(kunjungan).where(eq(kunjungan.id, id))
    })
  }
  async daftar(me: User, f: SaringKunjungan, limit: number, offset: number) {
    const syarat = and(
      dalamWilayah(me, kunjungan.desa),
      f.dari ? gte(kunjungan.tanggal, f.dari) : undefined,
      f.sampai ? lte(kunjungan.tanggal, f.sampai) : undefined,
      f.desa ? eq(kunjungan.desa, f.desa) : undefined,
      f.kec ? eq(kunjungan.kec, f.kec) : undefined,
      f.kab ? eq(kunjungan.kab, f.kab) : undefined,
    )
    const [{ n }] = await this.orm.select({ n: count() }).from(kunjungan).where(syarat)
    const rows = await this.orm.select().from(kunjungan).where(syarat).orderBy(desc(kunjungan.tanggal), desc(kunjungan.mulai), asc(kunjungan.id)).limit(limit).offset(offset)
    return { total: n, rows }
  }
  async namaPenerima(kunjunganIds: string[]) {
    if (!kunjunganIds.length) return []
    return this.orm
      .select({ kunjunganId: tautanPenerima.kunjunganId, id: penerima.id, nama: penerima.nama })
      .from(tautanPenerima)
      .innerJoin(penerima, eq(penerima.id, tautanPenerima.penerimaId))
      .where(inArray(tautanPenerima.kunjunganId, kunjunganIds))
      .orderBy(asc(penerima.nama))
  }
  /** Hitungan per desa: kunjungan (dan yang terakhir), penerima beasiswa sah, kontak. */
  async ringkasDesa(me: User) {
    return Promise.all([
      this.orm.select({ desa: kunjungan.desa, n: count(), terakhir: max(kunjungan.tanggal) }).from(kunjungan).where(dalamWilayah(me, kunjungan.desa)).groupBy(kunjungan.desa),
      this.orm.select({ desa: penerima.desa, n: count() }).from(penerima).where(and(dalamWilayah(me, penerima.desa), eq(penerima.verifikasi, "ok"), eq(penerima.deletedAt, ""), eq(penerima.jenis, "beasiswa"))).groupBy(penerima.desa),
      this.orm.select({ desa: kontak.desa, n: count() }).from(kontak).where(dalamWilayah(me, kontak.desa)).groupBy(kontak.desa),
    ])
  }
}
