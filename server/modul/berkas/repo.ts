import { and, asc, count, eq } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { berkas, penerima } from "../../core/schema.ts"

export class BerkasRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }

  async pemilik(penerimaId: string) {
    return (await this.orm.select({ id: penerima.id, desa: penerima.desa, dibuatOleh: penerima.dibuatOleh, deletedAt: penerima.deletedAt }).from(penerima).where(eq(penerima.id, penerimaId)))[0]
  }
  daftar(penerimaId: string) {
    return this.orm
      .select({ id: berkas.id, jenis: berkas.jenis, nama: berkas.namaAsli, mime: berkas.mime, bytes: berkas.bytes, dibuat: berkas.dibuatPada })
      .from(berkas)
      .where(eq(berkas.penerimaId, penerimaId))
      .orderBy(asc(berkas.dibuatPada))
  }
  async jumlah(penerimaId: string, jenis: string) {
    return (await this.orm.select({ n: count() }).from(berkas).where(and(eq(berkas.penerimaId, penerimaId), eq(berkas.jenis, jenis))))[0].n
  }
  /** `ganti`: berkas lama sejenis dibuang dalam transaksi yang sama, jadi gagal menyimpan tidak menghilangkan yang lama. */
  async tambah(baris: typeof berkas.$inferInsert, ganti: boolean) {
    await this.orm.transaction(async (tx) => {
      if (ganti) await tx.delete(berkas).where(and(eq(berkas.penerimaId, baris.penerimaId), eq(berkas.jenis, baris.jenis)))
      await tx.insert(berkas).values(baris)
    })
  }
  async byId(id: string) {
    return (await this.orm.select().from(berkas).where(eq(berkas.id, id)))[0]
  }
  async info(id: string) {
    return (await this.orm.select({ id: berkas.id, penerimaId: berkas.penerimaId, jenis: berkas.jenis }).from(berkas).where(eq(berkas.id, id)))[0]
  }
  async hapus(id: string) {
    await this.orm.delete(berkas).where(eq(berkas.id, id))
  }
}
