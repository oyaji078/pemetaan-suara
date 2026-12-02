import { ALL_IZIN, type Izin, type User } from "../shared/perm.ts"
import type { users } from "./core/schema.ts"

export type BarisUser = typeof users.$inferSelect

const izinList = (s: unknown): Izin[] => {
  try {
    const a = JSON.parse(String(s || "[]"))
    return Array.isArray(a) ? a.filter((x): x is Izin => (ALL_IZIN as string[]).includes(x)) : []
  } catch {
    return []
  }
}

/** Baris users -> User untuk klien. Tidak pernah memuat passHash. */
export const toUser = (r: BarisUser): User => ({
  id: r.id, nama: r.nama, username: r.username, role: r.role as User["role"], scope: JSON.parse(r.scope), aktif: !!r.aktif, hp: r.hp,
  expires_at: r.expiresAt, must_change: !!r.mustChange, last_login: r.lastLogin,
  izin_tambah: izinList(r.izinTambah), izin_cabut: izinList(r.izinCabut), terkunci: Number(r.lockedUntil) > Date.now(),
})

export const todayIso = () => new Date().toISOString().slice(0, 10)
/** Akun kedaluwarsa bila masa berlakunya sudah lewat (hari ini masih berlaku). */
export const kedaluwarsa = (r: Pick<BarisUser, "expiresAt">) => !!r.expiresAt && r.expiresAt < todayIso()
