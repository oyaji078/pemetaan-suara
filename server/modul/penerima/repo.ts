// Satu-satunya tempat modul penerima menyentuh database.
import { and, asc, count, desc, eq, getTableColumns, gt, inArray, like, lt, ne, not, or, sql } from "drizzle-orm"
import type { MySqlColumn } from "drizzle-orm/mysql-core"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { User } from "../../../shared/perm.ts"
import { dalamWilayah } from "../../core/scope.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import { bukaPenerima, segelPenerima, type BarisPenerima, type IsiPenerima } from "../../core/penerima-sandi.ts"
import * as skema from "../../core/schema.ts"
import { auditLog, berkas, formatImpor, kunjunganPenerima, penerima, penerimaRiwayat, programBeasiswa, wilayah } from "../../core/schema.ts"

export type { BarisPenerima }
export type BarisDenganFoto = BarisPenerima & { fotoId: string | null }
export type SaringPenerima = {
  jenis: string; luar?: boolean; sampah?: boolean; kurang?: boolean; kab?: string; kec?: string; desa?: string; jenjang?: string; status?: string; verifikasi?: string
  nikHash?: string; q?: string
}

// `penerima.id` ditulis harfiah: di daftar kolom satu tabel Drizzle menulis kolom tanpa nama tabel, sehingga subkueri akan membaca b.id.
const denganFoto = { ...getTableColumns(penerima), fotoId: sql<string | null>`(SELECT b.id FROM ${berkas} b WHERE b.penerima_id = penerima.id AND b.jenis = 'profil' LIMIT 1)` }

export class PenerimaRepo {
  orm: MySql2Database<typeof skema>
  kunci: NikCrypto
  constructor(orm: MySql2Database<typeof skema>, kunci: NikCrypto) {
    this.orm = orm
    this.kunci = kunci
  }

  async byId(id: string): Promise<BarisDenganFoto | undefined> {
    const r = (await this.orm.select(denganFoto).from(penerima).where(eq(penerima.id, id)))[0]
    return r && bukaPenerima(this.kunci, r)
  }
  async cariHash(hash: string): Promise<{ id: string; desa: string; nama: string; deletedAt: string } | undefined> {
    return (await this.orm.select({ id: penerima.id, desa: penerima.desa, nama: penerima.nama, deletedAt: penerima.deletedAt }).from(penerima).where(eq(penerima.nikHash, hash)))[0]
  }
  /** Orang lain berjenis sama dengan nama (huruf kecil) dan tanggal lahir yang sama. */
  async mirip(jenis: string, tglLahir: string, nama: string, kecuali: string) {
    return (
      await this.orm
        .select({ id: penerima.id, desa: penerima.desa, nama: penerima.nama })
        .from(penerima)
        .where(and(eq(penerima.jenis, jenis), eq(penerima.lahirSidik, this.kunci.sidik(tglLahir)), sql`LOWER(${penerima.nama}) = ${nama}`, eq(penerima.deletedAt, ""), ne(penerima.id, kecuali)))
    )[0]
  }
  /** Isian minimal untuk mencari yang mungkin ganda. shortcut: dikelompokkan di Node; pindahkan ke GROUP BY bila datanya ratusan ribu. */
  calonGanda(me: User) {
    return this.orm.select({ id: penerima.id, jenis: penerima.jenis, nama: penerima.nama, lahirSidik: penerima.lahirSidik, miripOk: penerima.miripOk }).from(penerima)
      .where(and(dalamWilayah(me, penerima.desa), eq(penerima.deletedAt, ""))).orderBy(asc(penerima.nama), asc(penerima.id))
  }
  async byIds(ids: string[]): Promise<BarisDenganFoto[]> {
    if (!ids.length) return []
    const rows = await this.orm.select(denganFoto).from(penerima).where(inArray(penerima.id, ids))
    return rows.map((r): BarisDenganFoto => bukaPenerima(this.kunci, r))
  }
  async tandaiBukanGanda(ids: string[], kunci: string) {
    await this.orm.update(penerima).set({ miripOk: kunci }).where(inArray(penerima.id, ids))
  }
  async tambah(baris: IsiPenerima) {
    await this.orm.insert(penerima).values(segelPenerima(this.kunci, baris) as typeof penerima.$inferInsert)
  }
  /** Perubahan data dan catatan riwayatnya ditulis sekaligus atau tidak sama sekali. */
  async ubahDenganRiwayat(id: string, isi: Partial<IsiPenerima>, riwayat: (typeof penerimaRiwayat.$inferInsert)[]) {
    await this.orm.transaction(async (tx) => {
      await tx.update(penerima).set(segelPenerima(this.kunci, isi)).where(eq(penerima.id, id))
      if (riwayat.length) await tx.insert(penerimaRiwayat).values(riwayat)
    })
  }
  async ubah(id: string, isi: Partial<IsiPenerima>) {
    await this.orm.update(penerima).set(segelPenerima(this.kunci, isi)).where(eq(penerima.id, id))
  }
  riwayat(penerimaId: string) {
    return this.orm.select().from(penerimaRiwayat).where(eq(penerimaRiwayat.penerimaId, penerimaId)).orderBy(desc(penerimaRiwayat.ts), asc(penerimaRiwayat.id)).limit(200)
  }
  async hapusPermanen(id: string) {
    await this.orm.transaction(async (tx) => {
      await tx.delete(penerimaRiwayat).where(eq(penerimaRiwayat.penerimaId, id))
      await tx.delete(kunjunganPenerima).where(eq(kunjunganPenerima.penerimaId, id))
      await tx.delete(berkas).where(eq(berkas.penerimaId, id)) // foto KTP dan dokumennya ikut hilang
      await tx.delete(penerima).where(eq(penerima.id, id))
    })
  }

  sampahSebelum(waktu: string) {
    return this.orm.select({ id: penerima.id, desa: penerima.desa }).from(penerima).where(and(ne(penerima.deletedAt, ""), lt(penerima.deletedAt, waktu))).limit(500)
  }

  async daftar(me: User, f: SaringPenerima, limit: number, offset: number) {
    const wilayah = dalamWilayah(me, penerima.desa)
    const sama = (kolom: MySqlColumn, v?: string) => (v ? eq(kolom, v) : undefined)
    const syarat = and(
      or(wilayah, eq(penerima.dibuatOleh, me.id)), // + yang diunggah sendiri walau di luar wilayah
      f.luar ? not(wilayah) : undefined,
      eq(penerima.jenis, f.jenis),
      f.sampah ? and(ne(penerima.deletedAt, ""), wilayah) : eq(penerima.deletedAt, ""),
      f.kurang ? lt(penerima.lengkap, 100) : undefined,
      sama(penerima.kab, f.kab), sama(penerima.kec, f.kec), sama(penerima.desa, f.desa), sama(penerima.jenjang, f.jenjang), sama(penerima.status, f.status), sama(penerima.verifikasi, f.verifikasi),
      f.nikHash ? eq(penerima.nikHash, f.nikHash) : undefined,
      f.q ? or(like(penerima.nama, `%${f.q}%`), like(penerima.sekolah, `%${f.q}%`)) : undefined,
    )
    const [{ n }] = await this.orm.select({ n: count() }).from(penerima).where(syarat)
    const rows = await this.orm.select(denganFoto).from(penerima).where(syarat)
      .orderBy(desc(f.sampah ? penerima.deletedAt : penerima.updatedAt), asc(penerima.id)).limit(limit).offset(offset)
    return { total: n, rows: rows.map((r): BarisDenganFoto => bukaPenerima(this.kunci, r)) }
  }

  /** Jumlah pembukaan NIK/KK oleh satu akun sejak `sejak` (dari log audit). */
  async jumlahBuka(userId: string, sejak: string) {
    return (await this.orm.select({ n: count() }).from(auditLog).where(and(eq(auditLog.userId, userId), inArray(auditLog.aksi, ["nik.buka", "kk.buka"]), gt(auditLog.ts, sejak))))[0].n
  }

  private sah(me: User, jenis: string) {
    return and(dalamWilayah(me, penerima.desa), eq(penerima.jenis, jenis), eq(penerima.deletedAt, ""))
  }
  async hitungPer(me: User, jenis: string, kolom: "jenjang" | "status") {
    return this.orm.select({ k: penerima[kolom], n: count() }).from(penerima).where(and(this.sah(me, jenis), eq(penerima.verifikasi, "ok"))).groupBy(penerima[kolom])
  }
  async statistik(me: User, jenis: string) {
    const rows = await this.orm.select({ tglLahir: penerima.tglLahir, jk: penerima.jk, desa: penerima.desa, rt: penerima.rt, createdAt: penerima.createdAt }).from(penerima).where(this.sah(me, jenis))
    return rows.map((r) => ({ ...r, tglLahir: this.kunci.buka(r.tglLahir) }))
  }
  /** Hitungan pendukung/relawan sah per desa (warna peta). */
  /** `me` kosong = pengunjung peta (fitur publik_peta): seluruh wilayah. Yang keluar hanya hitungan. */
  orangPerWilayah(me: User | null) {
    return this.orm.select({ desa: penerima.desa, sls: penerima.sls, n: count() }).from(penerima)
      .where(and(me ? dalamWilayah(me, penerima.desa) : undefined, eq(penerima.verifikasi, "ok"), eq(penerima.deletedAt, ""), ne(penerima.jenis, "beasiswa"))).groupBy(penerima.desa, penerima.sls)
  }
  sekolah(me: User, q: string) {
    return this.orm.select({ sekolah: penerima.sekolah }).from(penerima)
      .where(and(this.sah(me, "beasiswa"), ne(penerima.sekolah, ""), q ? like(penerima.sekolah, `%${q}%`) : undefined))
      .groupBy(penerima.sekolah).orderBy(desc(count()), asc(penerima.sekolah)).limit(20)
  }
  relawanLama() {
    return this.orm.select({ id: penerima.id, nikEnc: penerima.nikEnc }).from(penerima).where(eq(penerima.jenis, "relawan"))
  }

  /** SLS itu ada dan memang bagian dari desa tersebut. */
  async slsSah(kode: string, desa: string) {
    return !!(await this.orm.select({ kode: wilayah.kode }).from(wilayah).where(and(eq(wilayah.kode, kode), eq(wilayah.induk, desa), eq(wilayah.tingkat, 5))))[0]
  }

  // ---- templat impor (milik pembuatnya) ----
  templat(userId: string) {
    return this.orm.select().from(formatImpor).where(eq(formatImpor.userId, userId)).orderBy(desc(formatImpor.updatedAt)).limit(50)
  }
  async jumlahTemplatLain(userId: string, id: string) {
    return (await this.orm.select({ n: count() }).from(formatImpor).where(and(eq(formatImpor.userId, userId), ne(formatImpor.id, id))))[0].n
  }
  async simpanTemplat(baris: typeof formatImpor.$inferInsert) {
    await this.orm.insert(formatImpor).values(baris).onDuplicateKeyUpdate({ set: { nama: baris.nama, mapping: baris.mapping, updatedAt: baris.updatedAt } })
  }

  // ---- master program beasiswa ----
  program() {
    return this.orm.select().from(programBeasiswa).orderBy(desc(programBeasiswa.aktif), desc(programBeasiswa.tahun), asc(programBeasiswa.nama))
  }
  async adaProgram(id: string) {
    return !!(await this.orm.select({ id: programBeasiswa.id }).from(programBeasiswa).where(eq(programBeasiswa.id, id)))[0]
  }
  async simpanProgram(baris: typeof programBeasiswa.$inferInsert) {
    const { id: _id, ...isi } = baris
    await this.orm.insert(programBeasiswa).values(baris).onDuplicateKeyUpdate({ set: isi })
  }
}
