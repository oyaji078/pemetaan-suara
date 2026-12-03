import { useSyncExternalStore } from "react"
import type { User } from "../shared/perm.ts"

// ---------------------------------------------------------------------------
// Salinan data dari server (server/): pengguna yang sedang masuk dan jumlah pendukung per desa. Pembacaan tetap sinkron
// (getState/useStore/currentUser/statsFor); hanya aksi tulis yang asinkron. Izin sebenarnya ditegakkan di server;
// can/canManage/inScope di sini hanya untuk menyembunyikan tombol.
// ---------------------------------------------------------------------------
export { ALL_IZIN, IZIN_LABEL, ROLES, ROLE_LABEL, can, canManage, grantable, inScope, levelOf, rolesCreatableBy, scopeOk } from "../shared/perm.ts"
export type { Izin, Role, User } from "../shared/perm.ts"

/** Jumlah pendukung sah per desa (hanya untuk yang sudah masuk, dalam wilayahnya). */
export type Orang = Record<string, number>
/** Fitur yang sedang menyala (diatur Superadmin). Server yang menegakkan; ini hanya untuk menyembunyikan tombol. */
type State = { user: User | null; orang: Orang; fitur: Record<string, boolean>; rev: number; ready: boolean }

let state: State = { user: null, orang: {}, fitur: {}, rev: 0, ready: false }
const listeners = new Set<() => void>()

function commit(next: Partial<State>) {
  state = { ...state, ...next, rev: state.rev + 1 }
  listeners.forEach((l) => l())
}

export const getState = () => state
export const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  )
export const currentUser = (s: State = state) => s.user

let last = ""
/** Muat ulang pengguna dan hitungan dari server. Tak berubah = tak ada render ulang (peta tak berkedip). */
export async function refresh() {
  try {
    const text = await (await fetch("/api/bootstrap")).text()
    if (text === last && state.ready) return
    last = text
    const b = JSON.parse(text)
    commit({ user: b.user, orang: b.orang ?? {}, fitur: b.fitur ?? {}, ready: true })
  } catch {
    commit({ ready: true }) // server tak terjangkau: tampilkan yang ada
  }
}
/** Untuk uji tanpa server. */
export const hydrate = (orang: Orang) => commit({ orang, ready: true })

if (typeof window !== "undefined") {
  refresh()
  window.addEventListener("focus", refresh) // data dari perangkat/tab lain ikut muncul
}

// ---------------------------------------------------------------------------
// AKSI
// ---------------------------------------------------------------------------
export type LoginResult = { error: string | null; kode?: string; mustChange?: boolean }

/** Masuk. `kode` balasan: salah | terkunci | nonaktif | kedaluwarsa | butuh-otp. */
export async function login(username: string, password: string, kode = ""): Promise<LoginResult> {
  try {
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password, kode }) })
    const json = await res.json().catch(() => ({}))
    if (json.error) return { error: json.error, kode: json.kode }
    if (!res.ok) return { error: "Terjadi kesalahan di server. Coba lagi." }
    await refresh()
    return { error: null, mustChange: !!json.mustChange }
  } catch {
    return { error: "Tidak bisa terhubung ke server." }
  }
}

export async function logout() {
  try {
    await fetch("/api/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
  } catch {
    // tetap bersihkan tampilan walau jaringan putus
  }
  last = ""
  commit({ user: null })
  await refresh()
}
