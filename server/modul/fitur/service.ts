// Feature flag: bawaan dari shared/fitur.ts, ditimpa baris di tabel. Hanya Superadmin yang melihat daftar dan mengubah.
import { FITUR, type KodeFitur, type StatusFitur } from "../../../shared/fitur.ts"
import type { User } from "../../../shared/perm.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import type { FiturRepo } from "./repo.ts"

export class FiturService {
  repo: FiturRepo
  constructor(repo: FiturRepo) {
    this.repo = repo
  }

  async daftar() {
    const baris = new Map((await this.repo.semua()).map((r) => [r.kode, r]))
    return FITUR.map((f) => {
      const r = baris.get(f.kode)
      return { kode: f.kode, nama: f.nama, ket: f.ket, aktif: r ? !!r.aktif : f.bawaan, diubah: r?.diubah ?? "", oleh: r?.oleh ?? "" }
    })
  }
  async status() {
    return Object.fromEntries((await this.daftar()).map((f) => [f.kode, f.aktif])) as StatusFitur
  }
  async aktif(kode: KodeFitur) {
    return (await this.status())[kode]
  }

  async ubah(me: User, kode: string, aktif: unknown): Promise<Gagal | { kode: string; aktif: boolean }> {
    if (me.role !== "superadmin") return gagal("Hanya Superadmin yang boleh mengubah fitur.", 403)
    if (!FITUR.some((f) => f.kode === kode)) return gagal("Fitur tidak dikenal.", 404)
    if (typeof aktif !== "boolean") return gagal("Nilai aktif harus benar atau salah.")
    await this.repo.simpan({ kode, aktif: aktif ? 1 : 0, diubah: new Date().toISOString(), oleh: me.nama })
    return { kode, aktif }
  }
}
