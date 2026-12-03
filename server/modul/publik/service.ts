// Apa yang boleh diketahui publik tentang penerima beasiswa. Banyak penerima masih anak-anak (UU 27/2022):
// tanpa persetujuan hanya masuk hitungan; NIK, HP, alamat, desa, tanggal lahir, dan foto tidak pernah keluar.
import { JENJANG } from "../../../shared/penerima.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { PublikRepo, SaringPublik } from "./repo.ts"
import { penerima } from "../../core/schema.ts"

const PER_HALAMAN = 25

export class PublikService {
  repo: PublikRepo
  desa: Map<string, DesaInfo>
  constructor(repo: PublikRepo, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.desa = desa
  }

  async beasiswa(q: Record<string, string>) {
    const f: SaringPublik = {
      kab: /^ID\d{4}$/.test(q.kab ?? "") ? q.kab : undefined,
      jenjang: (JENJANG as readonly string[]).includes(q.jenjang) ? q.jenjang : undefined,
      tahun: /^20\d\d$/.test(q.tahun ?? "") ? Number(q.tahun) : undefined,
      q: (q.q ?? "").trim().slice(0, 60) || undefined,
    }
    const namaKab = new Map<string, string>()
    const namaKec = new Map<string, string>()
    for (const d of this.desa.values()) namaKab.set(d.kab, d.kabName), namaKec.set(d.kec, d.kecName)
    const hitung = async (s: SaringPublik, kolom: Parameters<PublikRepo["hitungPer"]>[1], label: (k: string) => string) =>
      (await this.repo.hitungPer(s, kolom)).filter((r) => r.k !== null && r.k !== "").map((r) => ({ kode: String(r.k), nama: label(String(r.k)), n: r.n })).sort((a, b) => b.n - a.n || a.nama.localeCompare(b.nama))
    const apaAdanya = (k: string) => k
    const [perWilayah, perJenjang, perProgram, perTahun, semuaKab, semuaTahun, daftar] = await Promise.all([
      f.kab ? hitung(f, penerima.kec, (k) => namaKec.get(k) ?? k) : hitung(f, penerima.kab, (k) => namaKab.get(k) ?? k),
      hitung(f, penerima.jenjang, apaAdanya), hitung(f, penerima.program, apaAdanya), hitung(f, penerima.tahun, apaAdanya),
      hitung({}, penerima.kab, (k) => namaKab.get(k) ?? k), hitung({}, penerima.tahun, apaAdanya), // pilihan saringan
      this.repo.nama(f, PER_HALAMAN, Math.max(0, Math.floor(Number(q.offset)) || 0)),
    ])
    const total = (await this.repo.hitungPer(f, penerima.jenis))[0]?.n ?? 0
    return {
      total, perWilayah, perJenjang, perProgram, perTahun,
      pilihan: { kab: semuaKab.map((r) => ({ kode: r.kode, nama: r.nama })).sort((a, b) => a.nama.localeCompare(b.nama)), tahun: semuaTahun.map((r) => r.kode).sort().reverse() },
      nama: {
        total: daftar.total,
        perHalaman: PER_HALAMAN,
        rows: daftar.rows.map((r) => ({ nama: r.nama, sekolah: r.sekolah, jenjang: r.jenjang, program: r.program, tahun: r.tahun, kecamatan: this.desa.get(r.desa)?.kecName ?? "" })),
      },
    }
  }
}
