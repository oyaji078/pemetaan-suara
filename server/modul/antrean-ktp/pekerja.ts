// Membaca foto satu per satu di server, supaya tetap berjalan walau aplikasi di peramban ditutup.
// shortcut: satu pekerja di proses server; pindahkan ke proses/server terpisah bila antreannya mengganggu permintaan lain.
import { createWorker } from "tesseract.js"
import { parseKtpText, pilihBacaan, type KtpFields } from "../../../shared/ktp.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { AntreanKtpRepo } from "./repo.ts"

export type Bacaan = { fields: KtpFields; ragu: [string, string] | null }
export type Mesin = { baca: (abu: Buffer, tajam: Buffer) => Promise<Bacaan>; tutup: () => Promise<void> }

/** Mesin sungguhan. Data bahasa diunduh sekali ke `folder`. */
export function mesinTesseract(folder: string): Mesin {
  let w: Awaited<ReturnType<typeof createWorker>> | undefined
  return {
    async baca(abu, tajam) {
      if (!w) {
        await (await import("node:fs/promises")).mkdir(folder, { recursive: true })
        w = await createWorker("ind", 1, { cachePath: folder })
        await w.setParameters({ tessedit_pageseg_mode: "6" as never })
      }
      const satu = parseKtpText((await w.recognize(abu)).data.text)
      const dua = parseKtpText((await w.recognize(tajam)).data.text)
      return pilihBacaan(satu, dua)
    },
    async tutup() {
      const lama = w
      w = undefined
      await lama?.terminate()
    },
  }
}

export class PekerjaKtp {
  repo: AntreanKtpRepo
  kunci: NikCrypto
  mesin: Mesin
  private jalan?: Promise<void>
  private lagi = false
  constructor(repo: AntreanKtpRepo, kunci: NikCrypto, mesin: Mesin) {
    this.repo = repo
    this.kunci = kunci
    this.mesin = mesin
  }

  /** Bangunkan pekerja. Aman dipanggil berkali-kali. */
  kick() {
    this.lagi = true
    return (this.jalan ??= this.putar()
      .catch((e) => console.error("antrean KTP:", (e as Error).name)) // pesan bisa memuat isi data
      .finally(() => (this.jalan = undefined)))
  }

  private async putar() {
    while (this.lagi) {
      this.lagi = false
      await this.repo.buangSebelum(new Date(Date.now() - 30 * 86_400_000).toISOString())
      for (let job = await this.repo.ambil(); job; job = await this.repo.ambil()) {
        const mulai = Date.now()
        try {
          const hasil = await this.mesin.baca(this.kunci.decryptBytes(job.gambar1), this.kunci.decryptBytes(job.gambar2))
          await this.repo.selesai(job.id, "siap", this.kunci.segel(JSON.stringify(hasil)), "", Date.now() - mulai)
        } catch {
          await this.repo.selesai(job.id, "gagal", "", "Foto tidak terbaca. Coba foto yang lebih terang dan rata.", Date.now() - mulai)
        }
      }
    }
    await this.mesin.tutup()
  }
}
