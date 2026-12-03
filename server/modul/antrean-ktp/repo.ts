// Foto KTP yang menunggu dibaca. Foto dan hasilnya selalu tersandi (disandikan oleh service sebelum sampai ke sini).
import { and, asc, count, desc, eq, inArray, lt, lte } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import * as skema from "../../core/schema.ts"
import { ktpAntrean as t } from "../../core/schema.ts"

export class AntreanKtpRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }

  async tambah(baris: typeof t.$inferInsert) {
    await this.orm.insert(t).values(baris)
  }
  daftar(userId: string) {
    return this.orm
      .select({ id: t.id, jenis: t.jenis, nama: t.namaBerkas, status: t.status, hasil: t.hasil, galat: t.galat, dibuat: t.dibuat })
      .from(t).where(eq(t.userId, userId)).orderBy(desc(t.dibuat), asc(t.id)).limit(500)
  }
  async jumlah(userId: string) {
    return (await this.orm.select({ n: count() }).from(t).where(eq(t.userId, userId)))[0].n
  }
  async foto(id: string, userId: string) {
    return (await this.orm.select({ foto: t.foto }).from(t).where(and(eq(t.id, id), eq(t.userId, userId))))[0]?.foto
  }
  async hapus(id: string, userId: string) {
    return (await this.orm.delete(t).where(and(eq(t.id, id), eq(t.userId, userId))))[0].affectedRows > 0
  }
  async buangSebelum(waktu: string) {
    await this.orm.delete(t).where(lt(t.dibuat, waktu))
  }

  // ---- pekerja ----
  /** Yang terputus saat server berhenti diantrekan lagi. */
  async kembalikan() {
    await this.orm.update(t).set({ status: "antre" }).where(eq(t.status, "proses"))
  }
  async ambil() {
    for (;;) {
      const r = (await this.orm.select({ id: t.id, gambar1: t.gambar1, gambar2: t.gambar2 }).from(t).where(eq(t.status, "antre")).orderBy(asc(t.dibuat), asc(t.id)).limit(1))[0]
      if (!r) return
      if ((await this.orm.update(t).set({ status: "proses" }).where(and(eq(t.id, r.id), eq(t.status, "antre"))))[0].affectedRows) return r
    }
  }
  /** Setelah dibaca, kedua gambar bantu dibuang; hanya foto aslinya yang disimpan. */
  async selesai(id: string, status: "siap" | "gagal", hasil: string, galat: string, durasiMs: number) {
    await this.orm.update(t).set({ status, hasil, galat, durasiMs, gambar1: Buffer.alloc(0), gambar2: Buffer.alloc(0) }).where(eq(t.id, id))
  }

  // ---- perkiraan waktu ----
  async rataDurasi() {
    const r = await this.orm.select({ ms: t.durasiMs }).from(t).where(eq(t.status, "siap")).orderBy(desc(t.dibuat)).limit(20)
    return r.length ? r.reduce((n, x) => n + x.ms, 0) / r.length : 8000
  }
  async diDepan(sampai: string) {
    return (await this.orm.select({ n: count() }).from(t).where(and(inArray(t.status, ["antre", "proses"]), lte(t.dibuat, sampai))))[0].n
  }
}
