// Baris mentah untuk laporan: tanpa nama warga, NIK, HP, atau alamat.
import { and, eq, gte, like, lte } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import type { User } from "../../../shared/perm.ts"
import * as skema from "../../core/schema.ts"
import { kunjungan, penerima } from "../../core/schema.ts"
import { dalamWilayah } from "../../core/scope.ts"

export class LaporanRepo {
  orm: MySql2Database<typeof skema>
  constructor(orm: MySql2Database<typeof skema>) {
    this.orm = orm
  }
  // shortcut: semua baris diagregasi di Node; pindahkan ke GROUP BY bila datanya ratusan ribu.
  orang(me: User, wilayah: string) {
    return this.orm
      .select({ desa: penerima.desa, jenis: penerima.jenis, createdAt: penerima.createdAt, oleh: penerima.dibuatNama, jenjang: penerima.jenjang, status: penerima.status, program: penerima.program })
      .from(penerima)
      .where(and(dalamWilayah(me, penerima.desa), like(penerima.desa, `${wilayah}%`), eq(penerima.deletedAt, "")))
  }
  kunjungan(me: User, wilayah: string, dari: string, sampai: string) {
    return this.orm
      .select({ desa: kunjungan.desa, tanggal: kunjungan.tanggal, tujuan: kunjungan.tujuan, oleh: kunjungan.dibuatNama })
      .from(kunjungan)
      .where(and(dalamWilayah(me, kunjungan.desa), like(kunjungan.desa, `${wilayah}%`), gte(kunjungan.tanggal, dari), lte(kunjungan.tanggal, sampai)))
  }
}
