// Kueri halaman publik. Hanya kolom yang boleh dilihat siapa saja: jumlah, serta nama/sekolah milik yang sudah menyetujui.
import { and, asc, count, eq, inArray, like, ne } from "drizzle-orm"
import type { MySqlColumn } from "drizzle-orm/mysql-core"
import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { penerima } from "../../core/schema.ts"

export type SaringPublik = { kab?: string; jenjang?: string; tahun?: number; q?: string }

export class PublikRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }

  private syarat(f: SaringPublik) {
    return and(
      eq(penerima.jenis, "beasiswa"), eq(penerima.deletedAt, ""), inArray(penerima.status, ["aktif", "lulus"]),
      f.kab ? eq(penerima.kab, f.kab) : undefined,
      f.jenjang ? eq(penerima.jenjang, f.jenjang) : undefined,
      f.tahun ? eq(penerima.tahun, f.tahun) : undefined,
    )
  }
  hitungPer<K extends MySqlColumn>(f: SaringPublik, kolom: K) {
    return this.orm.select({ k: kolom, n: count() }).from(penerima).where(this.syarat(f)).groupBy(kolom)
  }
  async nama(f: SaringPublik, limit: number, offset: number) {
    const syarat = and(this.syarat(f), ne(penerima.setujuPublik, ""), f.q ? like(penerima.nama, `%${f.q}%`) : undefined)
    const [{ n }] = await this.orm.select({ n: count() }).from(penerima).where(syarat)
    const rows = await this.orm
      .select({ nama: penerima.nama, sekolah: penerima.sekolah, jenjang: penerima.jenjang, program: penerima.program, tahun: penerima.tahun, desa: penerima.desa })
      .from(penerima).where(syarat).orderBy(asc(penerima.nama), asc(penerima.id)).limit(limit).offset(offset)
    return { total: n, rows }
  }
}
