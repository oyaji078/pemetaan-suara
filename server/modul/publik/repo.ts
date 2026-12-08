// Kueri halaman publik. Hanya kolom yang boleh dilihat siapa saja: jumlah, nama/sekolah milik yang sudah menyetujui,
// serta foto dan rincian beasiswa milik yang menyetujui itu juga.
import { and, asc, count, desc, eq, inArray, like, ne } from "drizzle-orm"
import type { MySqlColumn } from "drizzle-orm/mysql-core"
import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { berkas, kunjungan, penerima, tampilan } from "../../core/schema.ts"

import type { Saluran } from "../../../shared/kontak-admin.ts"

export type SaringPublik = { kab?: string; jenjang?: string; tahun?: number; q?: string }

const LATAR = "latar_beasiswa"
const KONTAK = "kontak_admin" // daftar saluran sebagai JSON di tabel tampilan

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
  /** `semua` (fitur publik_semua) = tanpa menunggu persetujuan nama. */
  async nama(f: SaringPublik, limit: number, offset: number, semua = false) {
    const syarat = and(this.syarat(f), semua ? undefined : ne(penerima.setujuPublik, ""), f.q ? like(penerima.nama, `%${f.q}%`) : undefined)
    const [{ n }] = await this.orm.select({ n: count() }).from(penerima).where(syarat)
    const rows = await this.orm
      .select({
        nama: penerima.nama, sekolah: penerima.sekolah, jenjang: penerima.jenjang, program: penerima.program, tahun: penerima.tahun, desa: penerima.desa,
        setujuProfil: penerima.setujuProfil, kelas: penerima.kelas, jurusan: penerima.jurusan, status: penerima.status, mulai: penerima.mulai, selesai: penerima.selesai, nominal: penerima.nominal,
        foto: berkas.id,
      })
      .from(penerima).leftJoin(berkas, and(eq(berkas.penerimaId, penerima.id), eq(berkas.jenis, "profil"))).where(syarat).orderBy(asc(penerima.nama), asc(penerima.id)).limit(limit).offset(offset)
    return { total: n, rows }
  }
  /** Untuk peta pengunjung: berapa kunjungan di desa mana pada tanggal apa. Tanpa titik, jam, tujuan, catatan, atau orang. */
  kunjunganPerHari() {
    return this.orm.select({ tanggal: kunjungan.tanggal, desa: kunjungan.desa, n: count() }).from(kunjungan)
      .groupBy(kunjungan.tanggal, kunjungan.desa).orderBy(desc(kunjungan.tanggal), asc(kunjungan.desa)).limit(2000)
  }
  async latar() {
    return (await this.orm.select().from(tampilan).where(eq(tampilan.kunci, LATAR)))[0]
  }
  async latarDiubah() {
    return (await this.orm.select({ diubah: tampilan.diubah }).from(tampilan).where(eq(tampilan.kunci, LATAR)))[0]?.diubah ?? ""
  }
  /** Tanpa `baru` = kembali ke latar bawaan. */
  async gantiLatar(baru?: { mime: string; data: Buffer; diubah: string }) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(tampilan).where(eq(tampilan.kunci, LATAR))
      if (baru) await tx.insert(tampilan).values({ kunci: LATAR, ...baru })
    })
  }
  async kontak(): Promise<Saluran[]> {
    const r = (await this.orm.select({ data: tampilan.data }).from(tampilan).where(eq(tampilan.kunci, KONTAK)))[0]
    return r ? JSON.parse(Buffer.from(r.data).toString("utf8")) : []
  }
  async gantiKontak(rows: Saluran[]) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(tampilan).where(eq(tampilan.kunci, KONTAK))
      await tx.insert(tampilan).values({ kunci: KONTAK, mime: "application/json", data: Buffer.from(JSON.stringify(rows)), diubah: new Date().toISOString() })
    })
  }
  /** Hanya foto PROFIL milik penerima yang masih tampil dan menyetujui keduanya; KTP/KK/dokumen tidak pernah cocok. */
  async foto(id: string) {
    return (
      await this.orm.select({ mime: berkas.mime, data: berkas.data }).from(berkas).innerJoin(penerima, eq(berkas.penerimaId, penerima.id))
        .where(and(eq(berkas.id, id), eq(berkas.jenis, "profil"), this.syarat({}), ne(penerima.setujuPublik, ""), ne(penerima.setujuProfil, "")))
    )[0]
  }
}
