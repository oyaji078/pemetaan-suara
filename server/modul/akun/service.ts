// Aturan pengelolaan akun bertingkat. Sandi awal/sementara dikembalikan SEKALI; hanya hash-nya yang tersimpan.
import { randomInt } from "node:crypto"
import { normalizeHp } from "../../../shared/penerima.ts"
import { canManage, grantable, inScope, rolesCreatableBy, scopeOk, type Izin, type Role, type User } from "../../../shared/perm.ts"
import { makePassword, usernameFor } from "../../../shared/username.ts"
import { hashPassword } from "../../auth.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import { newId } from "../../id.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import { todayIso, toUser } from "../../users.ts"
import type { AkunRepo } from "./repo.ts"

export type Input = { role: Role; nama: string; username?: string; etiket?: string; hp?: string; expires_at?: string; scope: string[]; catatan?: string; izin_tambah?: Izin[]; izin_cabut?: Izin[] }
const USERNAME_RE = /^[a-z0-9._-]{3,60}$/
const SALAH_NAMA = "Nama pengguna minimal 3 karakter: huruf kecil, angka, titik, strip."
const TAK_ADA = "Akun tidak ditemukan atau di luar kewenangan Anda."
const teks = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [])
/** Izin per akun: hanya yang dikenal dan yang boleh diberikan pembuatnya. */
const cleanIzin = (me: User, v: unknown): Izin[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is Izin => grantable(me).includes(x as Izin)))] : [])

export class AkunService {
  repo: AkunRepo
  desa: Map<string, DesaInfo>
  kabs = new Set<string>()
  kecs = new Map<string, { nama: string; kab: string }>()
  constructor(repo: AkunRepo, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.desa = desa
    for (const d of desa.values()) (this.kabs.add(d.kab), this.kecs.set(d.kec, { nama: d.kecName, kab: d.kab }))
  }

  private known(code: string) {
    return code.length === 6 ? this.kabs.has(code) : code.length === 9 ? this.kecs.has(code) : this.desa.has(code)
  }
  private async semua() {
    return (await this.repo.semua()).map(toUser)
  }
  /** Akun yang boleh dikelola `me`; null bila tak ada atau di luar kewenangan. */
  async sasaran(me: User, id: string) {
    const u = (await this.semua()).find((x) => x.id === id)
    return u && canManage(me, u) ? u : null
  }

  async daftar(me: User, q: Record<string, string>) {
    const needle = (q.q ?? "").trim().toLowerCase()
    let rows = (await this.semua()).filter((u) => canManage(me, u))
    if (q.role) rows = rows.filter((u) => u.role === q.role)
    if (q.aktif === "1" || q.aktif === "0") rows = rows.filter((u) => u.aktif === (q.aktif === "1"))
    if (needle) rows = rows.filter((u) => u.nama.toLowerCase().includes(needle) || u.username.includes(needle))
    const limit = Math.min(200, Math.max(1, Math.floor(Number(q.limit)) || 50))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    return { total: rows.length, rows: rows.slice(offset, offset + limit) }
  }

  /** Kecamatan/desa dalam wilayah `me` yang sudah punya koordinator aktif. */
  async terisi(me: User) {
    const kec: Record<string, string> = {}
    const desa: Record<string, string> = {}
    for (const u of await this.semua())
      if (u.aktif && (u.role === "koor_kec" || u.role === "koor_desa") && u.scope.every((s) => inScope(me, s)))
        for (const s of u.scope) (u.role === "koor_kec" ? kec : desa)[s] ??= u.username
    return { kec, desa }
  }

  /** Validasi + buat satu akun. */
  private async buatSatu(me: User, i: Input, taken: Set<string>): Promise<Gagal | { akun: User; sandi: string }> {
    if (!rolesCreatableBy(me).includes(i.role)) return gagal("Anda tidak boleh membuat akun dengan peran ini.")
    const nama = (i.nama ?? "").trim()
    if (!nama || nama.length > 120) return gagal("Nama wajib diisi (maks. 120 karakter).")
    const scope = [...new Set(i.scope ?? [])]
    if (!scopeOk(i.role, scope) || !scope.every((s) => this.known(s))) return gagal(i.role === "koor_kec" ? "Pilih kecamatan yang valid." : i.role === "koor_desa" ? "Pilih desa/kelurahan yang valid." : i.role === "admin" ? "Pilih kabupaten/kota yang valid." : "Wilayah tidak valid.")
    if (!canManage(me, { id: "", role: i.role, scope })) return gagal("Wilayah ini di luar kewenangan Anda.")
    const hp = normalizeHp(i.hp ?? "")
    if ("error" in hp) return gagal(hp.error)
    const expires = (i.expires_at ?? "").trim()
    if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires < todayIso())) return gagal("Masa berlaku harus tanggal yang belum lewat.")
    let username = (i.username ?? "").trim().toLowerCase()
    if (username) {
      if (!USERNAME_RE.test(username)) return gagal(SALAH_NAMA)
      if (taken.has(username)) return gagal(`Nama pengguna "${username}" sudah dipakai.`)
    } else username = usernameFor(i.role, i.etiket || nama, taken)
    const tambah = cleanIzin(me, i.izin_tambah)
    const cabut = cleanIzin(me, i.izin_cabut).filter((x) => !tambah.includes(x))
    const sandi = makePassword((n) => randomInt(n))
    const id = newId("u")
    await this.repo.tambah({
      id, nama, username, passHash: await hashPassword(sandi), role: i.role, scope: JSON.stringify(scope), aktif: 1, mustChange: 1, createdBy: me.id,
      expiresAt: expires, hp: hp.hp, catatan: (i.catatan ?? "").slice(0, 255), izinTambah: JSON.stringify(tambah), izinCabut: JSON.stringify(cabut),
    })
    taken.add(username)
    return { akun: { id, nama, username, role: i.role, scope, aktif: true, hp: hp.hp, expires_at: expires, must_change: true, last_login: "", izin_tambah: tambah, izin_cabut: cabut }, sandi }
  }

  async buat(me: User, b: Record<string, any>) {
    return this.buatSatu(me, { ...(b as Input), scope: teks(b.scope) }, await this.repo.namaPengguna())
  }

  /** Satu akun untuk setiap desa (di satu kecamatan) atau kecamatan (di satu kabupaten) yang belum punya koordinator aktif. */
  async massal(me: User, b: Record<string, any>, catat: (akun: User, kode: string) => Promise<void>) {
    const kode = typeof b.kode === "string" ? b.kode : ""
    const tingkat = b.tingkat === "kec" ? "kec" : b.tingkat === "desa" ? "desa" : ""
    if (!tingkat || !this.known(kode) || kode.length !== (tingkat === "desa" ? 9 : 6)) return gagal("Pilih kecamatan (untuk akun desa) atau kabupaten (untuk akun kecamatan).")
    const role: Role = tingkat === "desa" ? "koor_desa" : "koor_kec"
    if (!rolesCreatableBy(me).includes(role) || !inScope(me, kode)) return gagal("Wilayah ini di luar kewenangan Anda.", 403)
    const items = tingkat === "desa" ? [...this.desa].filter(([, d]) => d.kec === kode).map(([code, d]) => ({ code, nama: d.name })) : [...this.kecs].filter(([, k]) => k.kab === kode).map(([code, k]) => ({ code, nama: k.nama }))
    const ada = new Set<string>()
    for (const u of await this.semua()) if (u.aktif && u.role === role) for (const s of u.scope) ada.add(s)
    const todo = items.filter((i) => !ada.has(i.code)).slice(0, 300)
    const taken = await this.repo.namaPengguna()
    const dibuat: { nama: string; username: string; sandi: string; kode: string; wilayah: string }[] = []
    for (const i of todo) {
      const r = await this.buatSatu(me, { role, nama: `Koordinator ${tingkat === "kec" ? "Kec. " : ""}${i.nama}`, etiket: i.nama, scope: [i.code] }, taken)
      if ("error" in r) return r
      await catat(r.akun, i.code)
      dibuat.push({ nama: r.akun.nama, username: r.akun.username, sandi: r.sandi, kode: i.code, wilayah: i.nama })
    }
    return { dibuat, dilewati: items.length - todo.length }
  }

  async ubah(me: User, id: string, baca: () => Promise<Record<string, any>>): Promise<Gagal | { id: string; wilayah: string; diubah: string[] }> {
    const t = await this.sasaran(me, id)
    if (!t) return gagal(TAK_ADA, 404)
    const b = await baca()
    const nama = typeof b.nama === "string" ? b.nama.trim() : t.nama
    if (!nama || nama.length > 120) return gagal("Nama wajib diisi (maks. 120 karakter).")
    const hp = normalizeHp(typeof b.hp === "string" ? b.hp : t.hp)
    if ("error" in hp) return gagal(hp.error)
    const expires = typeof b.expires_at === "string" ? b.expires_at.trim() : t.expires_at
    if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return gagal("Masa berlaku harus tanggal.")
    let username = t.username
    if (typeof b.username === "string" && b.username.trim().toLowerCase() !== t.username) {
      username = b.username.trim().toLowerCase()
      if (!USERNAME_RE.test(username)) return gagal(SALAH_NAMA)
      if ((await this.repo.namaPengguna()).has(username)) return gagal(`Nama pengguna "${username}" sudah dipakai.`)
    }
    let scope = t.scope
    if (Array.isArray(b.scope)) {
      scope = [...new Set(teks(b.scope))]
      if (!scopeOk(t.role, scope) || !scope.every((s) => this.known(s)) || !canManage(me, { id: t.id, role: t.role, scope })) return gagal("Wilayah tidak valid atau di luar kewenangan Anda.", 403)
    }
    const tambah = Array.isArray(b.izin_tambah) ? cleanIzin(me, b.izin_tambah) : t.izin_tambah
    const cabut = (Array.isArray(b.izin_cabut) ? cleanIzin(me, b.izin_cabut) : t.izin_cabut).filter((x) => !tambah.includes(x))
    await this.repo.ubah(t.id, {
      nama, username, hp: hp.hp, expiresAt: expires, catatan: typeof b.catatan === "string" ? b.catatan.slice(0, 255) : "",
      scope: JSON.stringify(scope), izinTambah: JSON.stringify(tambah), izinCabut: JSON.stringify(cabut),
    })
    const diubah = [nama !== t.nama && "nama", username !== t.username && "username", scope.join() !== t.scope.join() && "wilayah", tambah.join() + cabut.join() !== t.izin_tambah.join() + t.izin_cabut.join() && "izin", expires !== t.expires_at && "masa-berlaku"].filter((x): x is string => !!x)
    return { id: t.id, wilayah: scope[0], diubah }
  }

  /** Sandi sementara baru: wajib diganti saat masuk, kunci dibuka, semua sesi diputus. */
  async reset(me: User, id: string) {
    const t = await this.sasaran(me, id)
    if (!t) return gagal(TAK_ADA, 404)
    const sandi = makePassword((n) => randomInt(n))
    await this.repo.ubahDanKeluarkan(t.id, { passHash: await hashPassword(sandi), mustChange: 1, failed: 0, lockedUntil: 0, totp: "", totpCalon: "" }) // juga jalan keluar bila ponsel autentikator hilang
    return { akun: t, sandi }
  }
  async bukaKunci(me: User, id: string) {
    const t = await this.sasaran(me, id)
    if (!t) return gagal(TAK_ADA, 404)
    await this.repo.ubah(t.id, { failed: 0, lockedUntil: 0 })
    return { akun: t }
  }
  /** Nonaktif = langsung keluar dari semua perangkat. */
  async setAktif(me: User, id: string, baca: () => Promise<Record<string, any>>) {
    const t = await this.sasaran(me, id)
    if (!t) return gagal(TAK_ADA, 404)
    const aktif = (await baca()).aktif === true
    if (aktif) await this.repo.ubah(t.id, { aktif: 1 })
    else await this.repo.ubahDanKeluarkan(t.id, { aktif: 0 })
    return { akun: t, aktif }
  }
  /** Aktivitas terakhir sebuah akun bawahan. */
  async aktivitas(me: User, id: string) {
    const t = await this.sasaran(me, id)
    if (!t) return gagal(TAK_ADA, 404)
    return { rows: await this.repo.aktivitas(t.id) }
  }
  async aktivitasSaya(me: User) {
    return { rows: await this.repo.aktivitas(me.id) }
  }
}
