// Berkas per data: foto profil, KTP, KK, dokumen. Siapa boleh melihat dan apa yang diterima.
import { createHash } from "node:crypto"
import { can, inScope, type User } from "../../../shared/perm.ts"
import { antrean } from "../../core/antre.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import { newId } from "../../id.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { BerkasRepo } from "./repo.ts"

export const JENIS_BERKAS = ["profil", "ktp", "kk", "dokumen"] as const
type JenisBerkas = (typeof JENIS_BERKAS)[number]
/** Batas ukuran (byte) setelah klien memampatkan gambar. */
const BATAS: Record<JenisBerkas, number> = { profil: 400_000, ktp: 900_000, kk: 900_000, dokumen: 3_000_000 }
const MAKS_DOKUMEN = 5
const SENSITIF = new Set<string>(["ktp", "kk", "dokumen"])
type Gagal413 = Gagal | { error: string; status: 413 }
const terlaluBesar = (jenis: JenisBerkas): Gagal413 => ({ error: `Berkas terlalu besar (maks. ${Math.round(BATAS[jenis] / 1000)} KB).`, status: 413 })

/** Jenis berkas dari ISI-nya (magic bytes), bukan dari nama atau tipe yang dikirim klien. */
export function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" }
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" }
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" }
  if (b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" }
  return null
}

/** Berkas sensitif: berizin, dalam wilayah; Koordinator Desa hanya untuk data buatannya sendiri. */
const bolehLihat = (me: User, jenis: string, p: { desa: string; dibuatOleh: string }) =>
  inScope(me, p.desa) && (!SENSITIF.has(jenis) || (can(me, "berkas.sensitif") && (me.role !== "koor_desa" || p.dibuatOleh === me.id)))

export class BerkasService {
  repo: BerkasRepo
  nik: NikCrypto
  antre = antrean()
  constructor(repo: BerkasRepo, nik: NikCrypto) {
    this.repo = repo
    this.nik = nik
  }

  async daftar(me: User, penerimaId: string) {
    const p = await this.repo.pemilik(penerimaId)
    if (!p || !inScope(me, p.desa)) return gagal("Data tidak ditemukan.", 404)
    const rows = await this.repo.daftar(p.id)
    return { rows: rows.filter((r) => bolehLihat(me, r.jenis, p)) }
  }

  /** `baca` dipanggil hanya setelah izin dan ukuran yang diumumkan lolos. */
  async unggah(me: User, penerimaId: string, jenisMentah: string, nama: string, panjang: number, baca: () => Promise<Buffer>): Promise<Gagal413 | { id: string; desa: string; jenis: JenisBerkas }> {
    const p = await this.repo.pemilik(penerimaId)
    if (!p || p.deletedAt || !inScope(me, p.desa)) return gagal("Data tidak ditemukan.", 404)
    if (!can(me, "tulis")) return gagal("Akun Anda tidak boleh mengubah data.", 403)
    const jenis = jenisMentah as JenisBerkas
    if (!(JENIS_BERKAS as readonly string[]).includes(jenis)) return gagal("Jenis berkas tidak dikenal.")
    if (SENSITIF.has(jenis) && !bolehLihat(me, jenis, p)) return gagal("Anda tidak berwenang mengelola berkas ini.", 403)
    if (panjang > BATAS[jenis] + 1024) return terlaluBesar(jenis)
    const buf = await baca()
    if (buf.length === 0) return gagal("Berkas kosong.")
    if (buf.length > BATAS[jenis]) return terlaluBesar(jenis)
    const tipe = sniff(buf)
    if (!tipe || (tipe.mime === "application/pdf" && jenis !== "dokumen")) return gagal(jenis === "dokumen" ? "Hanya JPG, PNG, WebP, atau PDF." : "Hanya gambar JPG, PNG, atau WebP.")
    return this.antre<Gagal413 | { id: string; desa: string; jenis: JenisBerkas }>(p.id, async () => { // batas dokumen dihitung satu per satu
      if (jenis === "dokumen" && (await this.repo.jumlah(p.id, "dokumen")) >= MAKS_DOKUMEN) return gagal(`Maksimal ${MAKS_DOKUMEN} dokumen per data.`)
      const id = newId("b")
      await this.repo.tambah(
        {
          id, penerimaId: p.id, jenis, namaAsli: nama.replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 80) || `${jenis}.${tipe.ext}`, mime: tipe.mime, bytes: buf.length,
          sha256: createHash("sha256").update(buf).digest("hex"), data: SENSITIF.has(jenis) ? this.nik.encryptBytes(buf) : buf, dibuatOleh: me.id, dibuatPada: new Date().toISOString(),
        },
        jenis !== "dokumen", // satu per jenis: yang baru menggantikan
      )
      return { id, desa: p.desa, jenis }
    })
  }

  /** Isi satu berkas. `sensitif` = pembukaannya wajib dicatat sebelum dikirim. */
  async buka(me: User, id: string) {
    const r = await this.repo.byId(id)
    const p = r ? await this.repo.pemilik(r.penerimaId) : undefined
    if (!r || !p || !bolehLihat(me, r.jenis, p)) return gagal("Berkas tidak ditemukan.", 404)
    const sensitif = SENSITIF.has(r.jenis)
    const raw = Buffer.from(r.data)
    return { id: r.id, desa: p.desa, jenis: r.jenis, mime: r.mime, nama: r.namaAsli, sensitif, isi: sensitif ? this.nik.decryptBytes(raw) : raw }
  }

  async hapus(me: User, id: string): Promise<Gagal | { id: string; desa: string; jenis: string }> {
    const r = await this.repo.info(id)
    const p = r ? await this.repo.pemilik(r.penerimaId) : undefined
    if (!r || !p || !inScope(me, p.desa)) return gagal("Berkas tidak ditemukan.", 404)
    if (!can(me, "tulis") || !bolehLihat(me, r.jenis, p)) return gagal("Anda tidak berwenang menghapus berkas ini.", 403)
    await this.repo.hapus(r.id)
    return { id: r.id, desa: p.desa, jenis: r.jenis }
  }
}
