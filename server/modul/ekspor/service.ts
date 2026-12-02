/**
 * Ekspor terkendali. Superadmin langsung (alasan tercatat); lainnya mengajukan dan disetujui atasan yang mencakup wilayahnya.
 * Data pribadi (NIK, KK, HP, alamat, tanggal lahir) hanya bila diizinkan; bila tidak, kolom itu dibuang dan nama tetap utuh.
 * Setujui = berlaku 24 jam, maksimal 2 kali unduh; setiap pembuatan, persetujuan, dan unduhan masuk log audit.
 */
import { randomBytes } from "node:crypto"
import { toJenis, type Jenis } from "../../../shared/penerima.ts"
import { can, canManage, type User } from "../../../shared/perm.ts"
import { antrean } from "../../core/antre.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import { newId } from "../../id.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import { toUser } from "../../users.ts"
import type { BarisEkspor, EksporRepo } from "./repo.ts"

const BATAS_BIASA = 5000
const BATAS_SUPER = 50_000
const BERLAKU_MS = 24 * 3600_000
const MAKS_UNDUH = 2
const MAKS_PER_HARI = 5
const KOLOM_DASAR = ["Nama", "Jenis kelamin", "Desa/kelurahan", "Kecamatan", "Kabupaten/kota", "Sekolah", "Jenjang", "Program", "Tahun", "Status", "Kelengkapan (%)"]
const KOLOM_PII = ["NIK", "No. KK", "Tanggal lahir", "No. HP", "Alamat", "RT", "RW", "Nama wali", "HP wali"]
const TAK_ADA = "Permintaan tidak ditemukan."

const ringkas = (r: BarisEkspor) => ({ id: r.id, nomor: r.nomor, pemohon: r.pemohonNama, role: r.pemohonRole, jenis: r.jenis, pii: !!r.pii, alasan: r.alasan, status: r.status, catatan: r.catatan, penyetuju: r.penyetujuNama, dibuat: r.dibuat, diputuskan: r.diputuskan, kedaluwarsa: r.kedaluwarsa, unduhan: r.unduhan, baris: r.baris })
const pemohonOf = (r: BarisEkspor) => ({ id: r.pemohonId, role: r.pemohonRole as User["role"], scope: JSON.parse(r.wilayah) as string[] })
const bolehPutus = (me: User, r: BarisEkspor) => can(me, "ekspor.setujui") && canManage(me, pemohonOf(r))
const wilayahPertama = (r: BarisEkspor): string => JSON.parse(r.wilayah)[0] ?? ""

export class EksporService {
  repo: EksporRepo
  nik: NikCrypto
  desa: Map<string, DesaInfo>
  antre = antrean()
  constructor(repo: EksporRepo, nik: NikCrypto, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.nik = nik
    this.desa = desa
  }

  private async bangun(pemohon: Pick<User, "role" | "scope">, jenis: Jenis, pii: boolean) {
    const rows = await this.repo.orang(pemohon as User, jenis)
    const kolom = [...KOLOM_DASAR.filter((k) => jenis === "beasiswa" || !["Sekolah", "Jenjang", "Program", "Tahun", "Status"].includes(k)), ...(pii ? KOLOM_PII.filter((k) => jenis === "beasiswa" || !["Nama wali", "HP wali"].includes(k)) : [])]
    const out = rows.map((r) => {
      const d = this.desa.get(r.desa)
      const v: Record<string, string | number> = {
        Nama: r.nama, "Jenis kelamin": r.jk === "L" ? "Laki-laki" : "Perempuan", "Desa/kelurahan": d?.name ?? r.desa, Kecamatan: d?.kecName ?? "", "Kabupaten/kota": d?.kabName ?? "",
        Sekolah: r.sekolah, Jenjang: r.jenjang, Program: r.program, Tahun: r.tahun ?? "", Status: r.status, "Kelengkapan (%)": r.lengkap,
        NIK: pii ? this.nik.decrypt(r.nikEnc) : r.nikMask, "No. KK": pii && r.kkEnc ? this.nik.decrypt(r.kkEnc) : "", "Tanggal lahir": r.tglLahir, "No. HP": r.hp, Alamat: r.alamat, RT: r.rt, RW: r.rw, "Nama wali": r.wali, "HP wali": r.hpWali,
      }
      return kolom.map((k) => v[k] ?? "")
    })
    return { kolom, rows: out }
  }

  async hitung(me: User, jenisMentah: unknown) {
    const jenis = toJenis(jenisMentah) ?? "pendukung"
    return { baris: await this.repo.jumlahOrang(me, jenis), batas: can(me, "ekspor.langsung") ? BATAS_SUPER : BATAS_BIASA }
  }

  /** `catat` dipanggil SEBELUM data dibangun, supaya tak ada unduhan tanpa jejak. */
  ajukan(me: User, b: Record<string, any>, catat: (aksi: string, id: string, detail: Record<string, unknown>) => Promise<void>) {
    return this.antre(me.id, () => this.cobaAjukan(me, b, catat)) // batas per hari dihitung satu per satu
  }

  private async cobaAjukan(me: User, b: Record<string, any>, catat: (aksi: string, id: string, detail: Record<string, unknown>) => Promise<void>) {
    const jenis = toJenis(b?.jenis) ?? "pendukung"
    const alasan = typeof b?.alasan === "string" ? b.alasan.trim() : ""
    const pii = b?.pii === true
    if (alasan.length < 10 || alasan.length > 255) return gagal("Tulis alasan unduhan (10–255 karakter).")
    const langsung = can(me, "ekspor.langsung")
    if (!langsung && !can(me, "ekspor.ajukan")) return gagal("Akun Anda tidak boleh mengunduh data.", 403)
    const sehari = new Date(Date.now() - 86_400_000).toISOString()
    if ((await this.repo.jumlahSejak(me.id, sehari)) >= MAKS_PER_HARI) return gagal(`Batas ${MAKS_PER_HARI} ekspor per hari tercapai.`, 429)
    const baris = await this.repo.jumlahOrang(me, jenis)
    if (baris === 0) return gagal("Tidak ada data di wilayah Anda untuk diekspor.")
    const batas = langsung ? BATAS_SUPER : BATAS_BIASA
    if (baris > batas) return gagal(`Terlalu banyak baris (${baris}). Maksimal ${batas} per ekspor.`)
    const id = newId("e")
    const now = new Date().toISOString()
    const nomor = `EK-${new Date().getFullYear()}-${randomBytes(6).toString("hex").toUpperCase()}`
    await this.repo.tambah({
      id, nomor, pemohonId: me.id, pemohonNama: me.nama, pemohonRole: me.role, wilayah: JSON.stringify(me.scope), jenis, pii: pii ? 1 : 0, alasan, baris, dibuat: now,
      status: langsung ? "langsung" : "menunggu", penyetujuNama: langsung ? me.nama : "", diputuskan: langsung ? now : "", kedaluwarsa: langsung ? now : "", unduhan: langsung ? 1 : 0, catatan: "",
    })
    if (!langsung) {
      await catat("ekspor.ajukan", id, { jenis, baris, pii })
      return { langsung: false as const, id }
    }
    await catat("ekspor.unduh", id, { jenis, baris, pii, langsung: true })
    return { langsung: true as const, ...(await this.bangun(me, jenis, pii)), info: { nomor, pemohon: me.nama, waktu: now, alasan, pii } }
  }

  /** Permintaan milik saya, dan (bila berwenang) yang bisa saya putuskan. */
  async daftar(me: User) {
    const all = await this.repo.terbaru()
    return {
      saya: all.filter((r) => r.pemohonId === me.id).map(ringkas),
      putus: all.filter((r) => r.pemohonId !== me.id && bolehPutus(me, r) && r.status !== "langsung").map(ringkas),
    }
  }

  private async menunggu(me: User, id: string): Promise<Gagal | { r: BarisEkspor }> {
    const r = await this.repo.byId(id)
    if (!r || !bolehPutus(me, r)) return gagal(TAK_ADA, 404)
    if (r.status !== "menunggu") return gagal("Permintaan ini sudah diputuskan.", 409)
    return { r }
  }

  async setujui(me: User, id: string, baca: () => Promise<Record<string, any>>) {
    const s = await this.menunggu(me, id)
    if ("error" in s) return s
    const pii = !!s.r.pii && (await baca())?.pii !== false // penyetuju boleh mencabut kolom data pribadi
    const now = Date.now()
    await this.repo.ubah(s.r.id, { status: "disetujui", pii: pii ? 1 : 0, penyetujuNama: me.nama, diputuskan: new Date(now).toISOString(), kedaluwarsa: new Date(now + BERLAKU_MS).toISOString() })
    return { id: s.r.id, wilayah: wilayahPertama(s.r), pii }
  }

  async tolak(me: User, id: string, baca: () => Promise<Record<string, any>>) {
    const s = await this.menunggu(me, id)
    if ("error" in s) return s
    const b = await baca()
    const catatan = typeof b?.catatan === "string" ? b.catatan.trim().slice(0, 255) : ""
    if (catatan.length < 3) return gagal("Tulis alasan penolakan.")
    await this.repo.ubah(s.r.id, { status: "ditolak", catatan, penyetujuNama: me.nama, diputuskan: new Date().toISOString() })
    return { id: s.r.id, wilayah: wilayahPertama(s.r) }
  }

  /** Unduh permintaan yang disetujui: hanya pemohon, dalam 24 jam, maksimal 2 kali. Data dibangun saat diunduh (selalu terbaru). */
  async unduh(me: User, id: string) {
    const r = await this.repo.byId(id)
    if (!r || r.pemohonId !== me.id) return gagal(TAK_ADA, 404)
    if (r.status !== "disetujui") return gagal(r.status === "menunggu" ? "Permintaan belum disetujui." : "Permintaan ini tidak bisa diunduh.", 403)
    if (new Date(r.kedaluwarsa).getTime() < Date.now()) {
      await this.repo.ubah(r.id, { status: "kedaluwarsa" })
      return gagal("Masa berlaku unduhan (24 jam) sudah habis. Ajukan lagi.", 403)
    }
    if (!(await this.repo.pakaiUnduhan(r.id, MAKS_UNDUH))) return gagal(`Batas ${MAKS_UNDUH} kali unduh tercapai. Ajukan lagi.`, 403)
    const pemohon = toUser(await this.repo.userById(me.id))
    const d = await this.bangun({ role: pemohon.role, scope: JSON.parse(r.wilayah) }, r.jenis as Jenis, !!r.pii)
    return {
      id: r.id, wilayah: wilayahPertama(r), detail: { jenis: r.jenis, baris: d.rows.length, pii: !!r.pii },
      data: { ...d, info: { nomor: r.nomor, pemohon: me.nama, waktu: new Date().toISOString(), alasan: r.alasan, pii: !!r.pii } },
    }
  }
}
