// Aturan register orang (beasiswa, pendukung): validasi, wilayah, duplikat, Sampah, pembukaan NIK, statistik.
import { createHash } from "node:crypto"
import { FIELD_KEYS } from "../../../shared/impor.ts"
import { inNtb } from "../../../shared/kunjungan.ts"
import { maskNik, parseNik } from "../../../shared/nik.ts"
import { JENJANG, KONDISI, STATUS, kelengkapan, maskHp, normalizeHp, normalizeKk, normalizeSosmed, normalizeTanggal, toJenis, type Jenis, type Penerima, type Periksa, type SosmedKind } from "../../../shared/penerima.ts"
import { can, inScope, type User } from "../../../shared/perm.ts"
import { antrean } from "../../core/antre.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import { newId } from "../../id.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { FiturService } from "../fitur/service.ts"
import type { BarisDenganFoto, BarisPenerima, PenerimaRepo } from "./repo.ts"

const PAGE = 40
const BATAS_BUKA = 30 // pembukaan NIK/KK per jam per akun
const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
const MAX: Record<string, [number, string]> = {
  nama: [120, "Nama"], alamat: [255, "Alamat"], sekolah: [120, "Sekolah"], kelas: [20, "Kelas"], program: [80, "Program"], wali: [120, "Nama wali"], catatan: [1000, "Catatan"],
  tempat: [80, "Tempat lahir"], dusun: [80, "Dusun"], email: [120, "Email"], nisn: [20, "NISN/NIM"], jurusan: [80, "Jurusan"], alasan: [255, "Alasan status"],
  hubungan: [40, "Hubungan wali"], kerjaWali: [80, "Pekerjaan wali"],
}
// Kolom yang dicatat di riwayat: [field, nama di riwayat, sensitif]. Yang sensitif hanya dicatat "diubah", tanpa nilainya.
const RIWAYAT: [keyof BarisPenerima, string, boolean][] = [
  ...(["nama", "rt", "rw", "dusun", "desa", "sekolah", "jenjang", "kelas", "program", "tahun", "status", "wali", "catatan", "tempat", "nisn", "jurusan", "nominal", "mulai", "selesai", "alasan", "hubungan"] as const).map((k): [keyof BarisPenerima, string, boolean] => [k, k, false]),
  ["kerjaWali", "kerja_wali", false], ["setujuPublik", "setuju_publik", false], ["setujuProfil", "setuju_profil", false], ["setujuData", "setuju_data", false], ["sls", "sls", true], ["kondisi", "kondisi", false], ["alamat", "alamat", true], ["lat", "lat", true], ["lng", "lng", true], ["hp", "hp", true], ["hpWali", "hp_wali", true], ["email", "email", true], ["kkMask", "kk", true], ["nikMask", "nik", true],
]

/** Galat Drizzle membungkus galat MySQL di `cause`. */
const duplikatUnik = (e: unknown) => {
  const x = (e as { cause?: { errno?: number }; errno?: number } | null) ?? {}
  return x.cause?.errno === 1062 || x.errno === 1062
}

const lengkapOf = (r: Partial<BarisPenerima>, jenis: Jenis) =>
  kelengkapan({ kk: r.kkEnc, tempat: r.tempat, alamat: r.alamat, rt: r.rt, rw: r.rw, hp: r.hp, sekolah: r.sekolah, jenjang: r.jenjang, kelas: r.kelas, program: r.program, tahun: r.tahun, wali: r.wali, hpWali: r.hpWali }, jenis)

/** `luar`: data milik wilayah lain yang diunggah pengguna ini; baca-saja, tidak dihitung sebagai pekerjaannya. */
const toPenerima = (r: BarisDenganFoto, me: User): Penerima => {
  const jenis = r.jenis as Jenis
  const lk = lengkapOf(r, jenis)
  const lihatHp = can(me, "nik.buka") // peran tanpa hak ini hanya melihat nomor tersamar
  return {
    id: r.id, nik: r.nikMask, nama: r.nama, jk: r.jk as Penerima["jk"], lahir: r.tglLahir, alamat: r.alamat, rt: r.rt, rw: r.rw,
    desa: r.desa, sls: r.sls, setujuPublik: !!r.setujuPublik, setujuProfil: !!r.setujuProfil, setujuData: r.setujuData, kec: r.kec, kab: r.kab, sekolah: r.sekolah, jenjang: r.jenjang, kelas: r.kelas, program: r.program,
    tahun: r.tahun, status: r.status as Penerima["status"], hp: lihatHp ? r.hp : maskHp(r.hp), wali: r.wali, sosmed: JSON.parse(r.sosmed), catatan: r.catatan,
    sumber: r.sumber as Penerima["sumber"], verifikasi: "ok", oleh: r.dibuatNama, diubah: r.updatedAt, luar: !inScope(me, r.desa), jenis,
    kk: r.kkMask, tempat: r.tempat, dusun: r.dusun, email: lihatHp ? r.email : "", nisn: r.nisn, jurusan: r.jurusan,
    nominal: r.nominal, mulai: r.mulai, selesai: r.selesai, alasan: r.alasan, hubungan: r.hubungan,
    hpWali: lihatHp ? r.hpWali : maskHp(r.hpWali), kerjaWali: r.kerjaWali, kondisi: (r.kondisi ? r.kondisi.split(",") : []) as Penerima["kondisi"],
    lat: r.lat, lng: r.lng, lengkap: lk.persen, kurang: lk.kurang, foto: r.fotoId ?? "", terhapus: !!r.deletedAt,
    masuk: inScope(me, r.desa) && r.dibuatOleh !== me.id && !!r.asal && !r.asal.split(",").some((a) => inScope(me, a)),
  }
}

export type Simpan = { id: string; pending: boolean; desa: string; baru: boolean; jenis: Jenis }
export type GagalSimpan = Gagal & { extra?: object }
const TAK_ADA = "Data tidak ditemukan."

export class PenerimaService {
  repo: PenerimaRepo
  nik: NikCrypto
  desa: Map<string, DesaInfo>
  fitur: FiturService
  antre = antrean()
  constructor(repo: PenerimaRepo, nik: NikCrypto, desa: Map<string, DesaInfo>, fitur: FiturService) {
    this.fitur = fitur
    this.repo = repo
    this.nik = nik
    this.desa = desa
  }

  /** Hash NIK per jenis: satu orang boleh tercatat sebagai beasiswa dan pendukung, tapi tidak dobel dalam satu jenis. Beasiswa memakai hash lama. */
  hashFor(n: string, jenis: Jenis) {
    return this.nik.hash(jenis === "beasiswa" ? n : `${n}:${jenis}`)
  }

  /** Relawan = pendukung. Baris lama dipindah (hash dihitung ulang); bila orangnya sudah ada sebagai pendukung, duplikatnya masuk Sampah. */
  async normalkanRelawan() {
    for (const r of await this.repo.relawanLama()) {
      const h = this.hashFor(this.nik.decrypt(r.nikEnc), "pendukung")
      if (await this.repo.cariHash(h)) await this.repo.ubah(r.id, { jenis: "pendukung", deletedAt: new Date().toISOString(), deletedBy: "sistem" })
      else await this.repo.ubah(r.id, { jenis: "pendukung", nikHash: h })
    }
  }

  // Validasi + normalisasi di server; input klien tidak dipercaya.
  private clean(b: Record<string, any>) {
    const t = (k: string) => (typeof b[k] === "string" ? b[k].trim() : "")
    const info = parseNik(t("nik"))
    if (!info.ok) return { error: info.error }
    const jenis: Jenis = toJenis(b.jenis) ?? "beasiswa"
    // Isian sekolah/program/wali hanya untuk beasiswa; untuk pendukung dikosongkan.
    if (jenis !== "beasiswa")
      for (const k of ["sekolah", "jenjang", "kelas", "program", "tahun", "status", "wali", "nisn", "jurusan", "nominal", "mulai", "selesai", "alasan", "hubungan", "hpWali", "kerjaWali", "kondisi"])
        b = { ...b, [k]: k === "status" ? "aktif" : k === "kondisi" ? [] : "" }
    for (const [k, [max, label]] of Object.entries(MAX)) if (t(k).length > max) return { error: `${label} terlalu panjang (maks. ${max} karakter).` }
    if (!t("nama")) return { error: "Nama wajib diisi." }
    if (!/^\d{0,3}$/.test(t("rt")) || !/^\d{0,3}$/.test(t("rw"))) return { error: "RT/RW hanya angka (maks. 3 digit)." }
    if (!this.desa.has(t("desa"))) return { error: "Pilih desa/kelurahan." }
    if (t("jenjang") && !(JENJANG as readonly string[]).includes(t("jenjang"))) return { error: "Jenjang tidak dikenal." }
    const status = t("status") || "aktif"
    if (!(STATUS as readonly string[]).includes(status)) return { error: "Status tidak dikenal." }
    const tahun = b.tahun === null || b.tahun === undefined || b.tahun === "" ? null : Number(b.tahun)
    if (tahun !== null && !(Number.isInteger(tahun) && tahun >= 2000 && tahun <= 2100)) return { error: "Tahun tidak valid." }
    const hp = normalizeHp(t("hp"))
    if ("error" in hp) return { error: hp.error }
    const hpWali = normalizeHp(t("hpWali"))
    if ("error" in hpWali) return { error: "Nomor HP wali tidak valid (contoh 081234567890)." }
    if (t("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t("email"))) return { error: "Email tidak valid." }
    if (t("nisn") && !/^[0-9A-Za-z.-]{1,20}$/.test(t("nisn"))) return { error: "NISN/NIM hanya huruf, angka, titik, strip." }
    const nominal = b.nominal === null || b.nominal === undefined || b.nominal === "" ? null : Number(b.nominal)
    if (nominal !== null && !(Number.isInteger(nominal) && nominal >= 0 && nominal <= 1e10)) return { error: "Nominal harus bilangan bulat rupiah (0 atau lebih)." }
    const mulai = normalizeTanggal(t("mulai"))
    const selesai = normalizeTanggal(t("selesai"))
    if ("error" in mulai || "error" in selesai) return { error: "Tanggal periode tidak valid." }
    if (mulai.tgl && selesai.tgl && mulai.tgl > selesai.tgl) return { error: "Periode selesai tidak boleh sebelum mulai." }
    const kondisi: string[] = Array.isArray(b.kondisi) ? [...new Set<string>(b.kondisi.filter((x: unknown): x is string => (KONDISI as readonly unknown[]).includes(x)))] : []
    const geo = b.lat === null || b.lat === undefined || b.lat === "" ? null : [Number(b.lat), Number(b.lng)]
    if (geo && !(Number.isFinite(geo[0]) && Number.isFinite(geo[1]) && inNtb(geo[0], geo[1]))) return { error: "Koordinat rumah harus berada di wilayah NTB." }
    let kk: string | undefined
    if (typeof b.kk === "string" && b.kk.trim()) {
      const n = normalizeKk(b.kk)
      if ("error" in n) return { error: n.error }
      kk = n.kk
    }
    const sosmed: Partial<Record<SosmedKind, string>> = {}
    for (const k of SOSMED) {
      const n = normalizeSosmed(k, typeof b.sosmed?.[k] === "string" ? b.sosmed[k] : "")
      if ("error" in n) return { error: n.error }
      if (n.url) sosmed[k] = n.url
    }
    return {
      v: {
        info, jenis, setuju: b.setujuPublik === undefined ? undefined : jenis === "beasiswa" && b.setujuPublik === true, profil: b.setujuProfil === undefined ? undefined : jenis === "beasiswa" && b.setujuProfil === true, setujuData: b.setujuData === undefined ? undefined : jenis === "pendukung" && b.setujuData === true, nama: t("nama"), alamat: t("alamat"), rt: t("rt"), rw: t("rw"), desa: t("desa"), sls: t("sls"), sekolah: t("sekolah"),
        jenjang: t("jenjang"), kelas: t("kelas"), program: t("program"), tahun, status, hp: hp.hp, wali: t("wali"), sosmed, catatan: t("catatan"),
        tempat: t("tempat"), dusun: t("dusun"), email: t("email"), nisn: t("nisn"), jurusan: t("jurusan"), nominal, mulai: mulai.tgl, selesai: selesai.tgl,
        alasan: t("alasan"), hubungan: t("hubungan"), hpWali: hpWali.hp, kerjaWali: t("kerjaWali"), kondisi, geo, kk,
        sumber: ["manual", "scan", "excel"].includes(b.sumber) ? (b.sumber as string) : "manual",
      },
    }
  }

  private duplikat(me: User, row: { id: string; desa: string; nama: string; deletedAt: string }): GagalSimpan {
    const own = inScope(me, row.desa)
    const msg = !own ? "NIK ini sudah terdata di wilayah lain." : row.deletedAt ? `NIK ini ada di Sampah atas nama ${row.nama}. Pulihkan dari Sampah.` : `NIK ini sudah terdata atas nama ${row.nama}.`
    return { error: msg, status: 409, extra: own ? { id: row.id, sampah: !!row.deletedAt } : {} }
  }

  /** Simpan satu data (baru bila `id` kosong). `dry`: semua pemeriksaan tanpa menulis. `cekMirip`: tahan bila ada orang bernama dan bertanggal lahir sama. */
  async simpan(me: User, b: Record<string, any>, id?: string, dry = false, cekMirip = false): Promise<GagalSimpan | Simpan> {
    if (!can(me, "tulis")) return gagal("Akun Anda tidak boleh mengubah data.", 403)
    let old: BarisDenganFoto | undefined
    if (id) {
      old = await this.repo.byId(id)
      if (!old || !inScope(me, old.desa) || old.deletedAt) return gagal(TAK_ADA, 404)
      b = { ...b, jenis: old.jenis } // jenis tidak bisa diubah setelah dibuat
      if (b.nik === undefined) b = { ...b, nik: this.nik.decrypt(old.nikEnc) } // ubah tanpa membuka NIK: NIK lama tak pernah keluar dari server
    }
    const cleaned = this.clean(b)
    if (!cleaned.v) return gagal(cleaned.error ?? "Input tidak valid.")
    const r = cleaned.v
    // Asal data hanya berlaku untuk data baru; fitur yang dimatikan ditolak di sini, jalur apa pun yang memakainya.
    if (!old && r.sumber !== "manual" && !(await this.fitur.aktif(r.sumber === "scan" ? "scan_ktp" : "impor_excel")))
      return gagal(r.sumber === "scan" ? "Fitur Pindai KTP sedang dimatikan." : "Fitur Impor Excel sedang dimatikan.", 403)
    if (r.sls && !(await this.repo.slsSah(r.sls, r.desa))) return gagal("SLS/dusun tidak sesuai dengan desa yang dipilih.")

    const hash = this.hashFor(r.info.nik, r.jenis)
    const dup = await this.repo.cariHash(hash)
    if (dup && dup.id !== id) return this.duplikat(me, dup)
    if (cekMirip && !b.abaikanMirip) {
      const m = await this.repo.mirip(r.jenis, r.info.lahir, r.nama.toLowerCase(), id ?? "")
      if (m) {
        const own = inScope(me, m.desa)
        return { error: own ? `Sudah ada ${m.nama} dengan tanggal lahir yang sama. Pastikan ini orang yang berbeda.` : "Sudah ada orang bernama dan bertanggal lahir sama di wilayah lain. Pastikan ini orang yang berbeda.", status: 409, extra: { mirip: true, ...(own ? { id: m.id } : {}) } }
      }
    }

    // Wilayah ditentukan dari KTP (desa yang dipilih), bukan dari akun. Di luar wilayah pengguna: tetap tersimpan dan sah di wilayah
    // yang sesuai; bagi pengunggah tampil oranye dan tidak dihitung sebagai pekerjaannya.
    const luar = !inScope(me, r.desa)
    if (dry) return { id: "", pending: luar, desa: r.desa, baru: !old, jenis: r.jenis }
    const d = this.desa.get(r.desa)!
    const isi = {
      nikHash: hash, nikEnc: this.nik.encrypt(r.info.nik), nikMask: maskNik(r.info.nik), nama: r.nama, jk: r.info.jk, tglLahir: r.info.lahir,
      alamat: r.alamat, rt: r.rt, rw: r.rw, desa: r.desa, sls: r.sls, kec: d.kec, kab: d.kab, sekolah: r.sekolah, jenjang: r.jenjang,
      kelas: r.kelas, program: r.program, tahun: r.tahun, status: r.status, hp: r.hp, wali: r.wali, sosmed: JSON.stringify(r.sosmed),
      catatan: r.catatan, verifikasi: "ok", catatanVerif: "", updatedAt: new Date().toISOString(),
      kkEnc: r.kk ? this.nik.encrypt(r.kk) : (old?.kkEnc ?? ""), kkMask: r.kk ? maskNik(r.kk) : (old?.kkMask ?? ""),
      tempat: r.tempat, dusun: r.dusun, email: r.email, nisn: r.nisn, jurusan: r.jurusan, nominal: r.nominal,
      mulai: r.mulai, selesai: r.selesai, alasan: r.alasan, hubungan: r.hubungan, hpWali: r.hpWali, kerjaWali: r.kerjaWali, kondisi: r.kondisi.join(","),
      lat: r.geo ? r.geo[0] : null, lng: r.geo ? r.geo[1] : null,
      // Tidak dikirim (mis. impor, klien lama) = tidak diubah. Waktu persetujuan pertama dipertahankan.
      setujuPublik: r.setuju === undefined ? (old?.setujuPublik ?? "") : r.setuju ? old?.setujuPublik || new Date().toISOString() : "",
      setujuProfil: "",
      setujuData: r.setujuData === undefined ? (old?.setujuData ?? "") : r.setujuData ? old?.setujuData || new Date().toISOString() : "",
    }
    // Foto dan rincian tidak pernah tampil tanpa nama: mencabut persetujuan nama ikut mencabut yang ini.
    isi.setujuProfil = !isi.setujuPublik ? "" : r.profil === undefined ? (old?.setujuProfil ?? "") : r.profil ? old?.setujuProfil || new Date().toISOString() : ""
    const lengkap = lengkapOf(isi, r.jenis).persen
    const vid = id ?? newId("p")
    try {
      if (old) {
        const lama = old
        const riwayat = RIWAYAT.flatMap(([k, kolom, sensitif]) => {
          const [a, z] = [String(lama[k] ?? ""), String(isi[k as keyof typeof isi] ?? "")]
          return a === z ? [] : [{ id: newId("h"), penerimaId: lama.id, ts: isi.updatedAt, userId: me.id, userNama: me.nama, kolom, lama: sensitif ? "" : a.slice(0, 250), baru: sensitif ? "" : z.slice(0, 250) }]
        })
        await this.repo.ubahDenganRiwayat(old.id, { ...isi, lengkap }, riwayat)
      } else {
        await this.repo.tambah({ ...isi, lengkap, id: vid, jenis: r.jenis, sumber: r.sumber, dibuatOleh: me.id, dibuatNama: me.nama, createdAt: isi.updatedAt, asal: me.role === "superadmin" ? "" : me.scope.join(",").slice(0, 250) })
      }
    } catch (error) {
      if (!duplikatUnik(error)) throw error
      const kembar = await this.repo.cariHash(hash)
      if (kembar && kembar.id !== id) return this.duplikat(me, kembar)
      throw error
    }
    return { id: vid, pending: luar, desa: r.desa, baru: !old, jenis: r.jenis }
  }

  async cekNik(me: User, nikMentah: string, jenisMentah: unknown) {
    const n = nikMentah.replace(/\s/g, "")
    if (!/^\d{16}$/.test(n)) return { ada: false }
    const r = await this.repo.cariHash(this.hashFor(n, toJenis(jenisMentah) ?? "beasiswa"))
    if (!r) return { ada: false }
    return inScope(me, r.desa) ? { ada: true, id: r.id, nama: r.nama, sampah: !!r.deletedAt } : { ada: true }
  }

  async daftar(me: User, q: Record<string, string>) {
    if (q.sampah === "1" && !can(me, "hapus")) return gagal("Akun Anda tidak boleh melihat Sampah.", 403)
    const jenis = toJenis(q.jenis) ?? "beasiswa"
    const needle = (q.q ?? "").trim()
    const nik = /^\d{16}$/.test(needle)
    const { total, rows } = await this.repo.daftar(
      me,
      { jenis, luar: q.luar === "1", sampah: q.sampah === "1", kurang: q.kurang === "1", kab: q.kab, kec: q.kec, desa: q.desa, jenjang: q.jenjang, status: q.status, verifikasi: q.verifikasi, nikHash: nik ? this.hashFor(needle, jenis) : undefined, q: nik ? undefined : needle },
      Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || PAGE)),
      Math.max(0, Math.floor(Number(q.offset)) || 0),
    )
    return { total, rows: rows.map((r) => toPenerima(r, me)) }
  }

  async satu(me: User, id: string) {
    const r = await this.repo.byId(id)
    if (!r || (!inScope(me, r.desa) && r.dibuatOleh !== me.id)) return gagal(TAK_ADA, 404)
    return { data: { ...toPenerima(r, me), nikBisaDibuka: can(me, "nik.buka") && inScope(me, r.desa) && (me.role !== "koor_desa" || r.dibuatOleh === me.id) } }
  }

  /**
   * Tampilkan NIK atau No. KK utuh. `catat` dipanggil SEBELUM nilai dikembalikan: bila pencatatan gagal, tidak ada yang keluar.
   * Maks. 30 per jam per akun.
   */
  async buka(me: User, id: string, apa: "nik" | "kk", catat: (id: string, desa: string) => Promise<void>): Promise<Gagal | { nilai: string }> {
    const label = apa === "nik" ? "NIK" : "No. KK"
    const r = await this.repo.byId(id)
    if (!r || !inScope(me, r.desa)) return gagal(TAK_ADA, 404)
    if (!can(me, "nik.buka") || (me.role === "koor_desa" && r.dibuatOleh !== me.id)) return gagal(`Anda tidak berwenang menampilkan ${label} ini.`, 403)
    if (apa === "kk" && !r.kkEnc) return gagal("No. KK belum diisi.", 404)
    return this.antre<Gagal | { nilai: string }>(me.id, async () => {
      const sejam = new Date(Date.now() - 3600_000).toISOString()
      if ((await this.repo.jumlahBuka(me.id, sejam)) >= BATAS_BUKA) return gagal(apa === "nik" ? "Batas 30 pembukaan NIK per jam tercapai. Coba lagi nanti." : "Batas 30 pembukaan NIK/KK per jam tercapai. Coba lagi nanti.", 429)
      await catat(r.id, r.desa)
      return { nilai: this.nik.decrypt(apa === "nik" ? r.nikEnc : r.kkEnc) }
    })
  }

  async riwayat(me: User, id: string) {
    const r = await this.repo.byId(id)
    if (!r || !inScope(me, r.desa)) return gagal(TAK_ADA, 404)
    return { rows: (await this.repo.riwayat(r.id)).map((x) => ({ ts: x.ts, oleh: x.userNama, kolom: x.kolom, lama: x.lama, baru: x.baru })) }
  }

  /** Hapus/pulihkan: berizin `hapus`, dalam wilayah; Koordinator Kecamatan hanya data buatannya sendiri. */
  private bolehHapus(me: User, r: BarisPenerima) {
    return can(me, "hapus") && inScope(me, r.desa) && (me.role !== "koor_kec" || r.dibuatOleh === me.id)
  }
  async hapus(me: User, id: string): Promise<Gagal | { id: string; desa: string; jenis: string }> {
    const r = await this.repo.byId(id)
    if (!r || r.deletedAt || !inScope(me, r.desa)) return gagal(TAK_ADA, 404)
    if (!this.bolehHapus(me, r)) return gagal("Anda tidak berwenang menghapus data ini.", 403)
    await this.repo.ubah(r.id, { deletedAt: new Date().toISOString(), deletedBy: me.id })
    return { id: r.id, desa: r.desa, jenis: r.jenis }
  }
  async pulihkan(me: User, id: string): Promise<Gagal | { id: string; desa: string; jenis: string }> {
    const r = await this.repo.byId(id)
    if (!r || !r.deletedAt || !inScope(me, r.desa)) return gagal("Data tidak ditemukan di Sampah.", 404)
    if (!this.bolehHapus(me, r)) return gagal("Anda tidak berwenang memulihkan data ini.", 403)
    await this.repo.ubah(r.id, { deletedAt: "", deletedBy: "" })
    return { id: r.id, desa: r.desa, jenis: r.jenis }
  }
  /** Hapus permanen dari Sampah: hanya Superadmin. Tidak bisa dibatalkan. */
  async permanen(me: User, id: string): Promise<Gagal | { id: string; desa: string; jenis: string }> {
    if (me.role !== "superadmin") return gagal("Hanya Superadmin yang boleh menghapus permanen.", 403)
    const r = await this.repo.byId(id)
    if (!r || !r.deletedAt) return gagal("Data tidak ditemukan di Sampah.", 404)
    await this.repo.hapusPermanen(r.id)
    return { id: r.id, desa: r.desa, jenis: r.jenis }
  }

  /** Hapus permanen isi Sampah yang lebih dari 30 hari, hanya bila fiturnya dinyalakan. `catat` dipanggil sebelum tiap penghapusan. */
  async bersihkanSampah(catat: (id: string, desa: string) => Promise<void>) {
    if (!(await this.fitur.aktif("hapus_otomatis"))) return 0
    const rows = await this.repo.sampahSebelum(new Date(Date.now() - 30 * 86_400_000).toISOString())
    for (const r of rows) {
      await catat(r.id, r.desa)
      await this.repo.hapusPermanen(r.id)
    }
    return rows.length
  }

  // ---- Perlu diperiksa ----
  private async tolakPeriksa(me: User): Promise<Gagal | null> {
    if (!(await this.fitur.aktif("perlu_diperiksa"))) return gagal("Fitur Perlu diperiksa sedang dimatikan.", 403)
    return can(me, "tulis") ? null : gagal("Akun Anda tidak boleh mengubah data.", 403)
  }
  /** Kunci "mungkin ganda": jenis, nama (huruf kecil, spasi dirapikan), dan tanggal lahir. */
  private kunciGanda(r: { jenis: string; nama: string; lahirSidik: string }) {
    return this.nik.hash(`ganda:${r.jenis}:${r.nama.trim().toLowerCase().replace(/\s+/g, " ")}:${r.lahirSidik}`)
  }

  /** Hanya membandingkan data di dalam wilayah pengguna, supaya data wilayah lain tidak ikut terlihat. */
  async periksa(me: User): Promise<Gagal | Periksa> {
    const tolak = await this.tolakPeriksa(me)
    if (tolak) return tolak
    const grup = new Map<string, { id: string; jenis: string; miripOk: string }[]>()
    for (const r of await this.repo.calonGanda(me)) {
      const k = this.kunciGanda(r)
      if (!grup.has(k)) grup.set(k, [])
      grup.get(k)!.push(r)
    }
    // Tampil bila ada anggota yang belum dinyatakan bukan ganda: orang ketiga yang masuk belakangan memunculkan kelompoknya lagi.
    const terbuka = [...grup].filter(([k, g]) => g.length > 1 && g.some((r) => r.miripOk !== k)).map(([, g]) => g)
    const tampil = terbuka.slice(0, 20)
    const baris = new Map((await this.repo.byIds(tampil.flat().map((r) => r.id))).map((r) => [r.id, r]))
    const kurang = async (jenis: Jenis) => (await this.repo.daftar(me, { jenis, kurang: true }, 0, 0)).total // sama persis dengan saringan di daftar
    return {
      belumLengkap: { beasiswa: await kurang("beasiswa"), pendukung: await kurang("pendukung") },
      totalGanda: terbuka.length,
      ganda: tampil.map((g) => ({ jenis: g[0].jenis as Jenis, rows: g.map((r) => toPenerima(baris.get(r.id)!, me)) })),
    }
  }

  async bukanGanda(me: User, ids: unknown): Promise<Gagal | { id: string; desa: string; jenis: string; jumlah: number }> {
    const tolak = await this.tolakPeriksa(me)
    if (tolak) return tolak
    const unik = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string"))] : []
    if (unik.length < 2 || unik.length > 50) return gagal("Pilih 2 data atau lebih.")
    const rows = (await this.repo.byIds(unik)).filter((r) => !r.deletedAt && inScope(me, r.desa))
    if (rows.length !== unik.length) return gagal(TAK_ADA, 404)
    const kunci = this.kunciGanda(rows[0])
    if (rows.some((r) => this.kunciGanda(r) !== kunci)) return gagal("Data yang dipilih bukan satu kelompok mirip.")
    await this.repo.tandaiBukanGanda(unik, kunci)
    return { id: rows[0].id, desa: rows[0].desa, jenis: rows[0].jenis, jumlah: rows.length }
  }

  /** Ringkasan untuk Beranda: jumlah menurut jenjang dan status (dalam wilayah pengguna). */
  async ringkas(me: User, jenisMentah: unknown) {
    const jenis = toJenis(jenisMentah) ?? "beasiswa"
    const group = async (kolom: "jenjang" | "status") => Object.fromEntries((await this.repo.hitungPer(me, jenis, kolom)).map((r) => [r.k || "-", r.n]))
    const [jenjang, status] = [await group("jenjang"), await group("status")]
    return { total: Object.values(status).reduce((a, b) => a + b, 0), perJenjang: jenjang, perStatus: status }
  }

  /** Grafik Beranda: umur dan jenis kelamin (dari NIK), per wilayah, dan input per hari (30 hari). */
  async statistik(me: User, jenisMentah: unknown) {
    const rows = await this.repo.statistik(me, toJenis(jenisMentah) ?? "pendukung")
    const now = new Date()
    const umur = (iso: string) => {
      const [y, m, d] = iso.split("-").map(Number)
      return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0)
    }
    const BATAS: [string, number, number][] = [["< 17", 0, 16], ["17–25", 17, 25], ["26–35", 26, 35], ["36–45", 36, 45], ["46–55", 46, 55], ["56–65", 56, 65], ["> 65", 66, 200]]
    const perUmur = BATAS.map(([label, lo, hi]) => ({ label, n: rows.filter((r) => { const u = umur(r.tglLahir); return u >= lo && u <= hi }).length }))
    const jk = { L: rows.filter((r) => r.jk === "L").length, P: rows.filter((r) => r.jk === "P").length }
    // Tingkat pengelompokan menurut cakupan: provinsi/banyak kabupaten → kabupaten; kabupaten → kecamatan; kecamatan → desa; desa → RT.
    const minLen = me.scope.length ? Math.min(...me.scope.map((x) => x.length)) : 0
    const banyakKab = me.role === "superadmin" || new Set(me.scope.map((x) => x.slice(0, 6))).size > 1
    const tingkat = banyakKab ? "kab" : minLen <= 6 ? "kec" : minLen <= 9 ? "desa" : "rt"
    const grup = new Map<string, { nama: string; n: number }>()
    for (const r of rows) {
      const d = this.desa.get(r.desa)
      if (!d) continue
      const [kode, nama] = tingkat === "kab" ? [d.kab, d.kabName] : tingkat === "kec" ? [d.kec, d.kecName] : tingkat === "desa" ? [r.desa, d.name] : [r.desa + ":" + r.rt, r.rt ? `RT ${r.rt}` : "Tanpa RT"]
      const g = grup.get(kode) ?? { nama, n: 0 }
      g.n++
      grup.set(kode, g)
    }
    const perWilayah = [...grup.entries()].map(([kode, g]) => ({ kode, ...g })).sort((a, b) => b.n - a.n).slice(0, 30)
    const hari = new Map<string, number>()
    for (const r of rows) if (r.createdAt) hari.set(r.createdAt.slice(0, 10), (hari.get(r.createdAt.slice(0, 10)) ?? 0) + 1)
    const perHari: { tgl: string; n: number }[] = []
    for (let i = 29; i >= 0; i--) {
      const t = new Date(now.getTime() - i * 86_400_000)
      const k = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`
      perHari.push({ tgl: k, n: hari.get(k) ?? 0 })
    }
    return { total: rows.length, tingkat, perWilayah, perUmur, jk, perHari }
  }

  /** Hitungan relawan per desa, dan per SLS untuk yang SLS-nya diisi. */
  async orangPerWilayah(me: User | null) {
    const orang: Record<string, number> = {}
    const sls: Record<string, number> = {}
    for (const r of await this.repo.orangPerWilayah(me)) {
      orang[r.desa] = (orang[r.desa] ?? 0) + r.n
      if (r.sls) sls[r.sls] = (sls[r.sls] ?? 0) + r.n
    }
    return { orang, sls }
  }

  // ---- templat pemetaan kolom Excel: milik pembuatnya saja ----
  async templat(me: User) {
    return { templat: (await this.repo.templat(me.id)).map((r) => ({ id: r.id, nama: r.nama, mapping: JSON.parse(r.mapping) })) }
  }
  async simpanTemplat(me: User, b: any): Promise<Gagal | { ok: true }> {
    const nama = typeof b?.nama === "string" ? b.nama.trim() : ""
    const entries = b?.mapping && typeof b.mapping === "object" && !Array.isArray(b.mapping) ? Object.entries(b.mapping) : []
    if (!nama || nama.length > 80) return gagal("Nama templat wajib diisi (maks. 80 karakter).")
    if (entries.length === 0 || entries.length > 60 || !entries.every(([k, v]) => k.length <= 80 && (FIELD_KEYS as string[]).includes(v as string))) return gagal("Pemetaan tidak valid.")
    const id = createHash("sha256").update(`${me.id}:${nama.toLowerCase()}`).digest("hex").slice(0, 32)
    if ((await this.repo.jumlahTemplatLain(me.id, id)) >= 50) return gagal("Terlalu banyak templat (maks. 50). Hapus yang lama dulu.")
    await this.repo.simpanTemplat({ id, userId: me.id, nama, mapping: JSON.stringify(Object.fromEntries(entries)), updatedAt: new Date().toISOString() })
    return { ok: true }
  }

  // ---- master program dan saran sekolah ----
  async program() {
    return { rows: (await this.repo.program()).map((r) => ({ id: r.id, nama: r.nama, tahun: r.tahun, nominal: r.nominal, kuota: r.kuota, aktif: !!r.aktif })) }
  }
  async simpanProgram(me: User, baca: () => Promise<any>, id?: string): Promise<Gagal | { id: string }> {
    if (!can(me, "pengaturan")) return gagal("Hanya Superadmin yang boleh mengubah master program.", 403)
    const b = await baca()
    const nama = typeof b?.nama === "string" ? b.nama.trim() : ""
    const angka = (v: unknown, max: number) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Number(v) : NaN)
    const [tahun, nominal, kuota] = [angka(b?.tahun, 2100), angka(b?.nominal, 1e10), angka(b?.kuota, 1e7)]
    if (!nama || nama.length > 80) return gagal("Nama program wajib diisi (maks. 80 karakter).")
    if ([tahun, nominal, kuota].some((v) => Number.isNaN(v))) return gagal("Tahun, nominal, dan kuota harus bilangan bulat 0 atau lebih.")
    if (id !== undefined && !(await this.repo.adaProgram(id))) return gagal("Program tidak ditemukan.", 404)
    const pid = id ?? newId("g")
    await this.repo.simpanProgram({ id: pid, nama, tahun, nominal, kuota, aktif: b?.aktif === false ? 0 : 1, updatedAt: new Date().toISOString() })
    return { id: pid }
  }
  async sekolah(me: User, q: string) {
    return { rows: (await this.repo.sekolah(me, q.trim())).map((r) => r.sekolah) }
  }
}
