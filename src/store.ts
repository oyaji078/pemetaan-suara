import { useSyncExternalStore } from "react"

// ---------------------------------------------------------------------------
// PROTOTIPE TANPA SERVER. Semua data (pengguna, kata sandi, data suara) disimpan di
// localStorage browser ini. Siapa pun yang memegang browsernya bisa membaca atau
// mengubahnya, jadi ini TIDAK aman untuk data nyata. Saat ada server, ganti isi file
// ini dengan panggilan API; halaman yang memakainya tidak perlu berubah.
// ---------------------------------------------------------------------------

export type Role = "superadmin" | "admin" | "koordinator"
export const ROLE_LABEL: Record<Role, string> = {
  superadmin: "Superadmin",
  admin: "Admin",
  koordinator: "Koordinator",
}

export type User = {
  id: string
  nama: string
  username: string
  password: string
  role: Role
  /** admin: kode kabupaten/kota (mis. ID5203). koordinator: kode desa/kelurahan. superadmin: kosong. */
  scope: string[]
  aktif: boolean
}
export type Vote = { kk: number; votes: number; by: string; at: string }
type State = { users: User[]; votes: Record<string, Vote>; session: string | null; rev: number }

// Data DEMO: 12 kelurahan Kecamatan Selong. Bukan hasil resmi.
const demo = (kk: number, percent: number): Vote => ({
  kk,
  votes: Math.round((kk * percent) / 100),
  by: "demo",
  at: "2026-01-01T00:00:00.000Z",
})
const SEED_VOTES: Record<string, Vote> = {
  ID5203070001: demo(2940, 28), // Denggen
  ID5203070015: demo(2610, 35), // Denggen Timur
  ID5203070005: demo(2380, 41), // Kelayu Jorong
  ID5203070013: demo(3120, 64), // Kelayu Selatan
  ID5203070014: demo(2870, 39), // Kelayu Utara
  ID5203070006: demo(2140, 26), // Kembang Sari
  ID5203070012: demo(4260, 68), // Khusus Kota Selong
  ID5203070007: demo(2780, 45), // Majidi
  ID5203070009: demo(4580, 57), // Pancor
  ID5203070008: demo(2490, 31), // Rakam
  ID5203070011: demo(3240, 52), // Sandubaya
  ID5203070010: demo(3010, 43), // Sekarteja
}
const SEED_USERS: User[] = [
  { id: "u1", nama: "Super Admin", username: "superadmin", password: "super123", role: "superadmin", scope: [], aktif: true },
  { id: "u2", nama: "Admin Lombok Timur", username: "admin", password: "admin123", role: "admin", scope: ["ID5203"], aktif: true },
  { id: "u3", nama: "Koordinator Pancor", username: "koordinator", password: "koor123", role: "koordinator", scope: ["ID5203070009", "ID5203070008"], aktif: true },
]

const KEY = "suarapeta:v1"
const seed = (): State => ({ users: SEED_USERS, votes: SEED_VOTES, session: null, rev: 0 })

function load(): State {
  try {
    const raw = typeof window === "undefined" ? null : localStorage.getItem(KEY)
    if (raw) return { ...seed(), ...JSON.parse(raw) }
  } catch {
    // data rusak atau localStorage diblokir: mulai dari data awal
  }
  return seed()
}

let state = load()
const listeners = new Set<() => void>()

function commit(next: State) {
  state = { ...next, rev: state.rev + 1 }
  try {
    if (typeof window !== "undefined") localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // penyimpanan penuh/diblokir: data tetap tersimpan selama tab terbuka
  }
  listeners.forEach((l) => l())
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return // tab lain mengubah data
    state = load()
    listeners.forEach((l) => l())
  })

export const getState = () => state
export const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  )
export const currentUser = (s: State = state) => s.users.find((u) => u.id === s.session && u.aktif) ?? null
export const resetStore = () => commit(seed()) // untuk uji dan tombol "atur ulang data demo"

// ---------------------------------------------------------------------------
// IZIN — satu-satunya tempat aturan siapa boleh apa. Dipakai semua halaman.
// ---------------------------------------------------------------------------
export function inScope(user: User, desa: string) {
  if (user.role === "superadmin") return true
  if (user.role === "admin") return user.scope.some((kab) => desa.startsWith(kab))
  return user.scope.includes(desa)
}
/** Boleh membuat/mengubah/menonaktifkan akun `target`? */
export function canManage(actor: User, target: Pick<User, "role" | "scope" | "id">) {
  if (actor.id === target.id) return false // tidak ada yang mengelola dirinya sendiri
  if (actor.role === "superadmin") return target.role !== "superadmin"
  if (actor.role === "admin") return target.role === "koordinator" && target.scope.every((d) => inScope(actor, d))
  return false
}
export const rolesCreatableBy = (actor: User): Role[] =>
  actor.role === "superadmin" ? ["admin", "koordinator"] : actor.role === "admin" ? ["koordinator"] : []

// ---------------------------------------------------------------------------
// AKSI — mengembalikan pesan galat (string) atau null bila berhasil.
// ---------------------------------------------------------------------------
export function login(username: string, password: string) {
  const user = state.users.find((u) => u.username === username.trim().toLowerCase() && u.password === password)
  if (!user) return "Nama pengguna atau kata sandi salah."
  if (!user.aktif) return "Akun ini dinonaktifkan. Hubungi atasan Anda."
  commit({ ...state, session: user.id })
  return null
}
export const logout = () => commit({ ...state, session: null })

export type UserInput = { id?: string; nama: string; username: string; password: string; role: Role; scope: string[] }
export function saveUser(actor: User, input: UserInput) {
  const nama = input.nama.trim()
  const username = input.username.trim().toLowerCase()
  const old = input.id ? state.users.find((u) => u.id === input.id) : undefined
  if (!nama) return "Nama wajib diisi."
  if (!/^[a-z0-9._-]{3,}$/.test(username)) return "Nama pengguna minimal 3 huruf/angka tanpa spasi."
  if (!old && input.password.length < 6) return "Kata sandi minimal 6 karakter."
  if (input.password && input.password.length < 6) return "Kata sandi minimal 6 karakter."
  if (state.users.some((u) => u.username === username && u.id !== old?.id)) return "Nama pengguna sudah dipakai."
  if (!rolesCreatableBy(actor).includes(input.role)) return "Anda tidak boleh membuat akun dengan peran ini."
  if (old && old.role !== input.role) return "Peran tidak bisa diubah. Buat akun baru bila perlu."
  if (input.scope.length === 0) return input.role === "admin" ? "Pilih minimal satu kabupaten/kota." : "Pilih minimal satu desa/kelurahan."
  const next: User = { id: old?.id ?? `u${Date.now().toString(36)}`, nama, username, password: input.password || old!.password, role: input.role, scope: input.scope, aktif: old?.aktif ?? true }
  if (!canManage(actor, next) || (old && !canManage(actor, old))) return "Wilayah ini di luar kewenangan Anda."
  commit({ ...state, users: old ? state.users.map((u) => (u.id === old.id ? next : u)) : [...state.users, next] })
  return null
}

export function setActive(actor: User, id: string, aktif: boolean) {
  const target = state.users.find((u) => u.id === id)
  if (!target || !canManage(actor, target)) return "Anda tidak boleh mengubah akun ini."
  if (!aktif && target.role === "superadmin" && state.users.filter((u) => u.role === "superadmin" && u.aktif).length <= 1)
    return "Superadmin terakhir tidak boleh dinonaktifkan."
  commit({ ...state, users: state.users.map((u) => (u.id === id ? { ...u, aktif } : u)) })
  return null
}

const isCount = (n: number) => Number.isInteger(n) && n >= 0
export function saveVotes(actor: User, desa: string, kk: number, votes: number) {
  if (!inScope(actor, desa)) return "Desa ini di luar wilayah Anda."
  if (!isCount(kk) || !isCount(votes)) return "Isi dengan bilangan bulat 0 atau lebih."
  if (votes > kk) return "Jumlah suara tidak boleh melebihi jumlah KK."
  commit({ ...state, votes: { ...state.votes, [desa]: { kk, votes, by: actor.nama, at: new Date().toISOString() } } })
  return null
}
