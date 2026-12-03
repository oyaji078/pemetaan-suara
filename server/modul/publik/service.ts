// Apa yang boleh diketahui publik tentang penerima beasiswa. Banyak penerima masih anak-anak (UU 27/2022):
// tanpa persetujuan hanya masuk hitungan, kecuali pemilik menyalakan `publik_semua` (nama, sekolah, jenjang, program, tahun, kecamatan).
// Foto dan rincian beasiswa tetap butuh persetujuan kedua dan fitur `publik_foto`.
// NIK, No. KK, NISN, HP, email, alamat, desa, koordinat, tanggal lahir, wali, kondisi, dan berkas lain tidak pernah keluar.
import { JENJANG } from "../../../shared/penerima.ts"
import { can, type User } from "../../../shared/perm.ts"
import { gagal } from "../../core/hasil.ts"
import { sniff } from "../berkas/service.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { PublikRepo, SaringPublik } from "./repo.ts"
import { penerima } from "../../core/schema.ts"

const PER_HALAMAN = 24 // habis dibagi 2, 3, 4, dan 6 kolom kartu
/** Sama dengan batas pemampatan di klien. */
const MAKS_LATAR = 900_000

export class PublikService {
  repo: PublikRepo
  desa: Map<string, DesaInfo>
  constructor(repo: PublikRepo, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.desa = desa
  }

  /** Gambar latar header halaman publik. Kosong (`null`) = kembali ke bawaan. */
  async gantiLatar(me: User, base64: unknown) {
    if (!can(me, "pengaturan")) return gagal("Hanya Superadmin yang boleh mengganti gambar latar.", 403)
    if (base64 === null) return (await this.repo.gantiLatar(), { bytes: 0 })
    const data = Buffer.from(typeof base64 === "string" ? base64 : "", "base64")
    if (data.length > MAKS_LATAR) return gagal("Gambar terlalu besar (maks. 900 KB).")
    const tipe = sniff(data)
    if (!tipe?.mime.startsWith("image/")) return gagal("Hanya gambar JPG, PNG, atau WebP.")
    await this.repo.gantiLatar({ mime: tipe.mime, data, diubah: new Date().toISOString() })
    return { bytes: data.length }
  }

  async beasiswa(q: Record<string, string>, denganFoto = false, semua = false) {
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
    // Angka di tiap pilihan saringan mengabaikan saringan itu sendiri, supaya pilihan lain tidak tampak nol.
    const [perWilayah, perJenjang, perProgram, perTahun, semuaKab, semuaTahun, kabKini, jenjangKini, tahunKini, daftar, latar] = await Promise.all([
      f.kab ? hitung(f, penerima.kec, (k) => namaKec.get(k) ?? k) : hitung(f, penerima.kab, (k) => namaKab.get(k) ?? k),
      hitung(f, penerima.jenjang, apaAdanya), hitung(f, penerima.program, apaAdanya), hitung(f, penerima.tahun, apaAdanya),
      hitung({}, penerima.kab, (k) => namaKab.get(k) ?? k), hitung({}, penerima.tahun, apaAdanya), // pilihan saringan
      hitung({ ...f, kab: undefined }, penerima.kab, apaAdanya), hitung({ ...f, jenjang: undefined }, penerima.jenjang, apaAdanya), hitung({ ...f, tahun: undefined }, penerima.tahun, apaAdanya),
      this.repo.nama(f, PER_HALAMAN, Math.max(0, Math.floor(Number(q.offset)) || 0), semua),
      this.repo.latarDiubah(),
    ])
    const jumlah = (rows: { kode: string; n: number }[], kode: string) => rows.find((r) => r.kode === kode)?.n ?? 0
    const total = (await this.repo.hitungPer(f, penerima.jenis))[0]?.n ?? 0
    return {
      total, perWilayah, perJenjang, perProgram, perTahun,
      latar,
      pilihan: {
        kab: semuaKab.map((r) => ({ kode: r.kode, nama: r.nama, n: jumlah(kabKini, r.kode) })).sort((a, b) => a.nama.localeCompare(b.nama)),
        jenjang: JENJANG.map((j) => ({ kode: j, nama: j, n: jumlah(jenjangKini, j) })),
        tahun: semuaTahun.map((r) => r.kode).sort().reverse().map((t) => ({ kode: t, nama: t, n: jumlah(tahunKini, t) })),
      },
      nama: {
        total: daftar.total,
        perHalaman: PER_HALAMAN,
        rows: daftar.rows.map((r) => ({
          nama: r.nama, sekolah: r.sekolah, jenjang: r.jenjang, program: r.program, tahun: r.tahun, kecamatan: this.desa.get(r.desa)?.kecName ?? "",
          ...(denganFoto && r.setujuProfil
            ? { foto: r.foto ?? "", kelas: r.kelas, jurusan: r.jurusan, status: r.status, mulai: r.mulai, selesai: r.selesai, nominal: r.nominal, kabupaten: this.desa.get(r.desa)?.kabName ?? "" }
            : {}),
        })),
      },
    }
  }
}
