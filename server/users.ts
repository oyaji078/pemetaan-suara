import { ALL_IZIN, type Izin, type User } from "../shared/perm.ts"
import type { Row } from "./db.ts"

const izinList = (s: unknown): Izin[] => {
  try {
    const a = JSON.parse(String(s || "[]"))
    return Array.isArray(a) ? a.filter((x): x is Izin => (ALL_IZIN as string[]).includes(x)) : []
  } catch {
    return []
  }
}

/** Baris users -> User untuk klien. Tidak pernah memuat pass_hash. */
export const toUser = (r: Row): User => ({
  id: r.id, nama: r.nama, username: r.username, role: r.role, scope: JSON.parse(r.scope), aktif: !!r.aktif, hp: r.hp ?? "",
  expires_at: r.expires_at ?? "", must_change: !!r.must_change, last_login: r.last_login ?? "",
  izin_tambah: izinList(r.izin_tambah), izin_cabut: izinList(r.izin_cabut), terkunci: Number(r.locked_until ?? 0) > Date.now(),
})

export const todayIso = () => new Date().toISOString().slice(0, 10)
/** Akun kedaluwarsa bila masa berlakunya sudah lewat (hari ini masih berlaku). */
export const kedaluwarsa = (r: Row) => !!r.expires_at && r.expires_at < todayIso()
