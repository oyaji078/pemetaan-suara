// Laporan untuk rapat: pertumbuhan, sebaran, desa belum dikunjungi, kinerja penginput. Hanya angka dan nama akun.
import { can, inScope, type User } from "../../../shared/perm.ts"
import { gagal } from "../../core/hasil.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { LaporanRepo } from "./repo.ts"

const HARI = 86_400_000
const tanggalSah = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s))
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function hitung<T>(rows: T[], kunci: (r: T) => string) {
  const m = new Map<string, number>()
  for (const r of rows) m.set(kunci(r), (m.get(kunci(r)) ?? 0) + 1)
  return [...m].map(([label, n]) => ({ label: label || "Belum diisi", n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
}

export class LaporanService {
  repo: LaporanRepo
  desa: Map<string, DesaInfo>
  constructor(repo: LaporanRepo, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.desa = desa
  }

  async laporan(me: User, q: Record<string, string>) {
    if (!can(me, "laporan.lihat")) return gagal("Akun Anda tidak boleh melihat laporan.", 403)
    const sampai = tanggalSah(q.sampai) ? q.sampai : iso(Date.now())
    const dari = tanggalSah(q.dari) ? q.dari : iso(Date.parse(sampai) - 89 * HARI)
    const lama = (Date.parse(sampai) - Date.parse(dari)) / HARI
    if (lama < 0 || lama > 1100) return gagal("Periode tidak valid (maksimal 3 tahun).")
    const wilayah = /^ID(\d{4}|\d{7}|\d{10})$/.test(q.wilayah ?? "") ? q.wilayah : ""

    const desaDilihat = [...this.desa].filter(([kode]) => kode.startsWith(wilayah) && inScope(me, kode))
    const [orang, kunjungan] = await Promise.all([this.repo.orang(me, wilayah), this.repo.kunjungan(me, wilayah, dari, sampai)])
    const hariBuat = (r: { createdAt: string }) => r.createdAt.slice(0, 10)
    const adaSampai = orang.filter((r) => hariBuat(r) <= sampai)
    const relawan = adaSampai.filter((r) => r.jenis !== "beasiswa")
    const beasiswa = adaSampai.filter((r) => r.jenis === "beasiswa")
    const baru = (r: { createdAt: string }) => hariBuat(r) >= dari

    const perTanggal = new Map<string, number>()
    for (const r of relawan) if (baru(r)) perTanggal.set(hariBuat(r), (perTanggal.get(hariBuat(r)) ?? 0) + 1)
    let total = relawan.filter((r) => !baru(r)).length
    const perHari: { tgl: string; baru: number; total: number }[] = []
    for (let t = Date.parse(dari); t <= Date.parse(sampai); t += HARI) {
      const tgl = iso(t)
      const n = perTanggal.get(tgl) ?? 0
      perHari.push({ tgl, baru: n, total: (total += n) })
    }

    // Tingkat sebaran: satu tingkat di bawah yang sedang dilihat.
    const panjang = wilayah.length || (me.role === "superadmin" || new Set(me.scope.map((s) => s.slice(0, 6))).size > 1 ? 0 : Math.min(...me.scope.map((s) => s.length)))
    const tingkat = panjang === 0 ? "kab" : panjang === 6 ? "kec" : "desa"
    const kunciWilayah = (kode: string, d: DesaInfo): [string, string] => (tingkat === "kab" ? [d.kab, d.kabName] : tingkat === "kec" ? [d.kec, d.kecName] : [kode, d.name])
    const grup = new Map<string, { kode: string; nama: string; relawan: number; baru: number; kunjungan: number; desa: number; desaDikunjungi: number }>()
    const dikunjungi = new Set(kunjungan.map((k) => k.desa))
    for (const [kode, d] of desaDilihat) {
      const [k, nama] = kunciWilayah(kode, d)
      const g = grup.get(k) ?? { kode: k, nama, relawan: 0, baru: 0, kunjungan: 0, desa: 0, desaDikunjungi: 0 }
      g.desa++
      if (dikunjungi.has(kode)) g.desaDikunjungi++
      grup.set(k, g)
    }
    const grupDari = (kode: string) => {
      const d = this.desa.get(kode)
      return d && grup.get(kunciWilayah(kode, d)[0])
    }
    for (const r of relawan) {
      const g = grupDari(r.desa)
      if (g) (g.relawan++, baru(r) && g.baru++)
    }
    for (const k of kunjungan) {
      const g = grupDari(k.desa)
      if (g) g.kunjungan++
    }

    const relawanDesa = new Map<string, number>()
    for (const r of relawan) relawanDesa.set(r.desa, (relawanDesa.get(r.desa) ?? 0) + 1)
    const belum = desaDilihat.filter(([kode]) => !dikunjungi.has(kode))
      .map(([kode, d]) => ({ desa: kode, nama: d.name, kecamatan: d.kecName, relawan: relawanDesa.get(kode) ?? 0 }))
      .sort((a, b) => b.relawan - a.relawan || a.nama.localeCompare(b.nama))

    const kinerja = new Map<string, { nama: string; relawan: number; beasiswa: number; kunjungan: number }>()
    const milik = (nama: string) => kinerja.get(nama) ?? (kinerja.set(nama, { nama, relawan: 0, beasiswa: 0, kunjungan: 0 }), kinerja.get(nama)!)
    for (const r of adaSampai) if (baru(r)) milik(r.oleh)[r.jenis === "beasiswa" ? "beasiswa" : "relawan"]++
    for (const k of kunjungan) milik(k.oleh).kunjungan++

    return {
      dari, sampai, wilayah, tingkat,
      desa: { total: desaDilihat.length, dikunjungi: desaDilihat.length - belum.length },
      relawan: { total: relawan.length, baru: relawan.filter(baru).length, perHari },
      perWilayah: [...grup.values()].sort((a, b) => b.relawan - a.relawan || a.nama.localeCompare(b.nama)),
      belumDikunjungi: { total: belum.length, rows: belum.slice(0, 100) },
      penginput: [...kinerja.values()].sort((a, b) => b.relawan + b.beasiswa + b.kunjungan - (a.relawan + a.beasiswa + a.kunjungan)).slice(0, 30),
      kunjungan: { total: kunjungan.length, perTujuan: hitung(kunjungan, (k) => k.tujuan) },
      beasiswa: { total: beasiswa.length, baru: beasiswa.filter(baru).length, perJenjang: hitung(beasiswa, (r) => r.jenjang), perStatus: hitung(beasiswa, (r) => r.status), perProgram: hitung(beasiswa, (r) => r.program) },
    }
  }
}
