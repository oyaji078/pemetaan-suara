// Aturan antrean foto KTP: hanya akun yang boleh menginput, hanya melihat unggahannya sendiri.
import { can, type User } from "../../../shared/perm.ts"
import { toJenis } from "../../../shared/penerima.ts"
import { antrean } from "../../core/antre.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import { newId } from "../../id.ts"
import { sniff } from "../berkas/service.ts"
import type { PekerjaKtp, Bacaan } from "./pekerja.ts"
import type { AntreanKtpRepo } from "./repo.ts"

const MAKS = 500 // foto tersimpan per akun
const BATAS = 900_000 // sama dengan batas foto KTP di berkas, supaya bisa dilampirkan apa adanya
const TAK_ADA = "Foto tidak ditemukan."

export class AntreanKtpService {
  repo: AntreanKtpRepo
  kunci: NikCrypto
  pekerja: PekerjaKtp
  antre = antrean()
  constructor(repo: AntreanKtpRepo, kunci: NikCrypto, pekerja: PekerjaKtp) {
    this.repo = repo
    this.kunci = kunci
    this.pekerja = pekerja
  }

  private boleh(me: User) {
    return can(me, "tulis") ? null : gagal("Akun Anda tidak boleh mengubah data.", 403)
  }

  async tambah(me: User, b: Record<string, unknown>): Promise<Gagal | { id: string }> {
    const tolak = this.boleh(me)
    if (tolak) return tolak
    const gambar = ["foto", "abu", "tajam"].map((k) => Buffer.from(typeof b[k] === "string" ? (b[k] as string) : "", "base64"))
    if (gambar.some((g) => sniff(g)?.mime !== "image/jpeg")) return gagal("Foto harus berupa JPEG.")
    if (gambar.some((g) => g.length > BATAS)) return gagal("Foto terlalu besar.")
    const nama = typeof b.nama === "string" ? b.nama.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 160) : ""
    const [foto, abu, tajam] = gambar.map((g) => this.kunci.encryptBytes(g))
    return this.antre<Gagal | { id: string }>(me.id, async () => {
      if ((await this.repo.jumlah(me.id)) >= MAKS) return gagal(`Antrean penuh (${MAKS} foto). Simpan atau hapus yang sudah dibaca dulu.`, 429)
      const id = newId("q")
      await this.repo.tambah({ id, userId: me.id, jenis: toJenis(b.jenis) ?? "beasiswa", namaBerkas: nama || "foto.jpg", status: "antre", hasil: "", galat: "", foto, gambar1: abu, gambar2: tajam, durasiMs: 0, dibuat: new Date().toISOString() })
      this.pekerja.kick()
      return { id }
    })
  }

  async daftar(me: User) {
    const tolak = this.boleh(me)
    if (tolak) return tolak
    const rows = await this.repo.daftar(me.id)
    const menunggu = rows.filter((r) => r.status === "antre" || r.status === "proses")
    const terakhir = menunggu.reduce((t, r) => (r.dibuat > t ? r.dibuat : t), "")
    if (menunggu.length) this.pekerja.kick() // mis. sesudah server dinyalakan ulang
    return {
      rows: rows.map((r) => ({ ...r, hasil: r.hasil ? (JSON.parse(this.kunci.buka(r.hasil)) as Bacaan) : null })),
      menunggu: menunggu.length,
      estimasiDetik: terakhir ? Math.ceil(((await this.repo.diDepan(terakhir)) * (await this.repo.rataDurasi())) / 1000) : 0,
    }
  }

  async foto(me: User, id: string): Promise<Gagal | { isi: Buffer<ArrayBuffer> }> {
    const f = this.boleh(me) ? undefined : await this.repo.foto(id, me.id)
    return f ? { isi: Buffer.from(this.kunci.decryptBytes(f)) } : gagal(TAK_ADA, 404)
  }

  async hapus(me: User, id: string): Promise<Gagal | { ok: true }> {
    return !this.boleh(me) && (await this.repo.hapus(id, me.id)) ? { ok: true } : gagal(TAK_ADA, 404)
  }
}
