import { randomInt } from "node:crypto"
import type { Context, Hono } from "hono"
import { normalizeHp } from "../shared/penerima.ts"
import { can, canManage, grantable, inScope, rolesCreatableBy, scopeOk, type Izin, type Role, type User } from "../shared/perm.ts"
import { makePassword, usernameFor } from "../shared/username.ts"
import type { Audit } from "./audit.ts"
import { hashPassword } from "./auth.ts"
import type { Db } from "./db.ts"
import type { DesaInfo } from "./penerima.ts"
import { toUser, todayIso } from "./users.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; desa: Map<string, DesaInfo>; audit: Audit }
type Input = { role: Role; nama: string; username?: string; etiket?: string; hp?: string; expires_at?: string; scope: string[]; catatan?: string; izin_tambah?: Izin[]; izin_cabut?: Izin[] }
const USERNAME_RE = /^[a-z0-9._-]{3,60}$/

export function mountAkun(app: Hono, { db, actor, desa, audit }: Deps) {
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 = 400) => c.json({ error }, status)
  const kabs = new Set<string>()
  const kecs = new Map<string, { nama: string; kab: string }>()
  for (const d of desa.values()) (kabs.add(d.kab), kecs.set(d.kec, { nama: d.kecName, kab: d.kab }))
  const known = (code: string) => (code.length === 6 ? kabs.has(code) : code.length === 9 ? kecs.has(code) : desa.has(code))

  const allUsers = async () => (await db.all("SELECT * FROM users ORDER BY nama")).map(toUser)
  const usernames = async () => new Set((await db.all("SELECT username FROM users")).map((r) => r.username as string))
  /** Izin per akun: hanya yang dikenal dan yang boleh diberikan pembuatnya; tidak boleh sekaligus ditambah dan dicabut. */
  const cleanIzin = (me: User, v: unknown): Izin[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is Izin => grantable(me).includes(x as Izin)))] : [])

  /** Validasi + buat satu akun. Mengembalikan sandi awal SEKALI; hanya hash-nya yang tersimpan. */
  async function buat(me: User, i: Input, taken: Set<string>): Promise<{ error: string } | { akun: User; sandi: string }> {
    if (!rolesCreatableBy(me).includes(i.role)) return { error: "Anda tidak boleh membuat akun dengan peran ini." }
    const nama = (i.nama ?? "").trim()
    if (!nama || nama.length > 120) return { error: "Nama wajib diisi (maks. 120 karakter)." }
    const scope = [...new Set(i.scope ?? [])]
    if (!scopeOk(i.role, scope) || !scope.every(known)) return { error: i.role === "koor_kec" ? "Pilih kecamatan yang valid." : i.role === "koor_desa" ? "Pilih desa/kelurahan yang valid." : i.role === "admin" ? "Pilih kabupaten/kota yang valid." : "Wilayah tidak valid." }
    if (!canManage(me, { id: "", role: i.role, scope })) return { error: "Wilayah ini di luar kewenangan Anda.", }
    const hp = normalizeHp(i.hp ?? "")
    if ("error" in hp) return hp
    const expires = (i.expires_at ?? "").trim()
    if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires < todayIso())) return { error: "Masa berlaku harus tanggal yang belum lewat." }
    let username = (i.username ?? "").trim().toLowerCase()
    if (username) {
      if (!USERNAME_RE.test(username)) return { error: "Nama pengguna minimal 3 karakter: huruf kecil, angka, titik, strip." }
      if (taken.has(username)) return { error: `Nama pengguna "${username}" sudah dipakai.` }
    } else username = usernameFor(i.role, i.etiket || nama, taken)
    const tambah = cleanIzin(me, i.izin_tambah)
    const cabut = cleanIzin(me, i.izin_cabut).filter((x) => !tambah.includes(x))
    const sandi = makePassword((n) => randomInt(n))
    const id = `u${Date.now().toString(36)}${randomInt(1e6).toString(36)}`
    await db.run(
      "INSERT INTO users (id, nama, username, pass_hash, role, scope, aktif, must_change, created_by, expires_at, hp, catatan, izin_tambah, izin_cabut) VALUES (?,?,?,?,?,?,1,1,?,?,?,?,?,?)",
      [id, nama, username, await hashPassword(sandi), i.role, JSON.stringify(scope), me.id, expires, hp.hp, (i.catatan ?? "").slice(0, 255), JSON.stringify(tambah), JSON.stringify(cabut)],
    )
    taken.add(username)
    return { akun: { id, nama, username, role: i.role, scope, aktif: true, hp: hp.hp, expires_at: expires, must_change: true, last_login: "", izin_tambah: tambah, izin_cabut: cabut }, sandi }
  }

  const perluKelola = async (c: Context) => {
    const me = await actor(c)
    if (!me) return { err: bad(c, "Silakan masuk lagi.", 401) }
    if (!can(me, "akun.kelola")) return { err: bad(c, "Akun Anda tidak boleh mengelola akun lain.", 403) }
    return { me }
  }
  const body = async (c: Context): Promise<Record<string, any>> => {
    const b = await c.req.json().catch(() => null)
    return b && typeof b === "object" && !Array.isArray(b) ? b : {}
  }
  const target = async (me: User, id: string) => {
    const u = (await allUsers()).find((x) => x.id === id)
    return u && canManage(me, u) ? u : null
  }

  app.get("/api/akun", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const q = c.req.query()
    const needle = (q.q ?? "").trim().toLowerCase()
    let rows = (await allUsers()).filter((u) => canManage(me, u))
    if (q.role) rows = rows.filter((u) => u.role === q.role)
    if (q.aktif === "1" || q.aktif === "0") rows = rows.filter((u) => u.aktif === (q.aktif === "1"))
    if (needle) rows = rows.filter((u) => u.nama.toLowerCase().includes(needle) || u.username.includes(needle))
    const limit = Math.min(200, Math.max(1, Math.floor(Number(q.limit)) || 50))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    return c.json({ total: rows.length, rows: rows.slice(offset, offset + limit) })
  })

  /** Kecamatan/desa dalam wilayah Anda yang sudah punya koordinator aktif, untuk wizard ("sudah punya akun"). */
  app.get("/api/akun/terisi", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const kec: Record<string, string> = {}
    const des: Record<string, string> = {}
    for (const u of await allUsers())
      if (u.aktif && (u.role === "koor_kec" || u.role === "koor_desa") && u.scope.every((s) => inScope(me, s)))
        for (const s of u.scope) (u.role === "koor_kec" ? kec : des)[s] ??= u.username
    return c.json({ kec, desa: des })
  })

  app.post("/api/akun", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const b = await body(c)
    const r = await buat(me, { ...(b as Input), scope: Array.isArray(b.scope) ? b.scope.filter((s: unknown): s is string => typeof s === "string") : [] }, await usernames())
    if ("error" in r) return bad(c, r.error)
    await audit(c, me, "akun.buat", { jenis: "akun", id: r.akun.id, wilayah: r.akun.scope[0], detail: { role: r.akun.role, username: r.akun.username } })
    return c.json({ error: null, akun: r.akun, sandi: r.sandi })
  })

  /** Satu akun untuk setiap desa (di satu kecamatan) atau kecamatan (di satu kabupaten) yang belum punya koordinator aktif. */
  app.post("/api/akun/massal", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const b = await body(c)
    const kode = typeof b.kode === "string" ? b.kode : ""
    const tingkat = b.tingkat === "kec" ? "kec" : b.tingkat === "desa" ? "desa" : ""
    if (!tingkat || !known(kode) || kode.length !== (tingkat === "desa" ? 9 : 6)) return bad(c, "Pilih kecamatan (untuk akun desa) atau kabupaten (untuk akun kecamatan).")
    const role: Role = tingkat === "desa" ? "koor_desa" : "koor_kec"
    if (!rolesCreatableBy(me).includes(role) || !inScope(me, kode)) return bad(c, "Wilayah ini di luar kewenangan Anda.", 403)
    const items = tingkat === "desa" ? [...desa].filter(([, d]) => d.kec === kode).map(([code, d]) => ({ code, nama: d.name })) : [...kecs].filter(([, k]) => k.kab === kode).map(([code, k]) => ({ code, nama: k.nama }))
    const ada = new Set<string>()
    for (const u of await allUsers()) if (u.aktif && u.role === role) for (const s of u.scope) ada.add(s)
    const todo = items.filter((i) => !ada.has(i.code)).slice(0, 300)
    const taken = await usernames()
    const dibuat = []
    for (const i of todo) {
      const r = await buat(me, { role, nama: `Koordinator ${tingkat === "kec" ? "Kec. " : ""}${i.nama}`, etiket: i.nama, scope: [i.code] }, taken)
      if ("error" in r) return bad(c, r.error)
      await audit(c, me, "akun.buat", { jenis: "akun", id: r.akun.id, wilayah: i.code, detail: { role, username: r.akun.username, massal: true } })
      dibuat.push({ nama: r.akun.nama, username: r.akun.username, sandi: r.sandi, kode: i.code, wilayah: i.nama })
    }
    return c.json({ error: null, dibuat, dilewati: items.length - todo.length })
  })

  app.put("/api/akun/:id", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const t = await target(me, c.req.param("id"))
    if (!t) return bad(c, "Akun tidak ditemukan atau di luar kewenangan Anda.", 404)
    const b = await body(c)
    const nama = typeof b.nama === "string" ? b.nama.trim() : t.nama
    if (!nama || nama.length > 120) return bad(c, "Nama wajib diisi (maks. 120 karakter).")
    const hp = normalizeHp(typeof b.hp === "string" ? b.hp : t.hp)
    if ("error" in hp) return bad(c, hp.error)
    const expires = typeof b.expires_at === "string" ? b.expires_at.trim() : t.expires_at
    if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return bad(c, "Masa berlaku harus tanggal.")
    let username = t.username
    if (typeof b.username === "string" && b.username.trim().toLowerCase() !== t.username) {
      username = b.username.trim().toLowerCase()
      if (!USERNAME_RE.test(username)) return bad(c, "Nama pengguna minimal 3 karakter: huruf kecil, angka, titik, strip.")
      if ((await usernames()).has(username)) return bad(c, `Nama pengguna "${username}" sudah dipakai.`)
    }
    let scope = t.scope
    if (Array.isArray(b.scope)) {
      scope = [...new Set<string>(b.scope.filter((s: unknown): s is string => typeof s === "string"))]
      if (!scopeOk(t.role, scope) || !scope.every(known) || !canManage(me, { id: t.id, role: t.role, scope })) return bad(c, "Wilayah tidak valid atau di luar kewenangan Anda.", 403)
    }
    const tambah = Array.isArray(b.izin_tambah) ? cleanIzin(me, b.izin_tambah) : t.izin_tambah
    const cabut = (Array.isArray(b.izin_cabut) ? cleanIzin(me, b.izin_cabut) : t.izin_cabut).filter((x) => !tambah.includes(x))
    await db.run("UPDATE users SET nama = ?, username = ?, hp = ?, expires_at = ?, catatan = ?, scope = ?, izin_tambah = ?, izin_cabut = ? WHERE id = ?", [
      nama, username, hp.hp, expires, typeof b.catatan === "string" ? b.catatan.slice(0, 255) : "", JSON.stringify(scope), JSON.stringify(tambah), JSON.stringify(cabut), t.id,
    ])
    const diubah = [nama !== t.nama && "nama", username !== t.username && "username", scope.join() !== t.scope.join() && "wilayah", tambah.join() + cabut.join() !== t.izin_tambah.join() + t.izin_cabut.join() && "izin", expires !== t.expires_at && "masa-berlaku"].filter(Boolean)
    await audit(c, me, "akun.ubah", { jenis: "akun", id: t.id, wilayah: scope[0], detail: { diubah } })
    return c.json({ error: null })
  })

  /** Sandi sementara baru: wajib diganti saat masuk, kunci dibuka, semua sesi diputus. Sandi hanya tampil di respons ini. */
  app.post("/api/akun/:id/reset", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const t = await target(me, c.req.param("id"))
    if (!t) return bad(c, "Akun tidak ditemukan atau di luar kewenangan Anda.", 404)
    const sandi = makePassword((n) => randomInt(n))
    await db.run("UPDATE users SET pass_hash = ?, must_change = 1, failed = 0, locked_until = 0 WHERE id = ?", [await hashPassword(sandi), t.id])
    await db.run("DELETE FROM sessions WHERE user_id = ?", [t.id])
    await audit(c, me, "akun.reset", { jenis: "akun", id: t.id, wilayah: t.scope[0] })
    return c.json({ error: null, sandi, username: t.username })
  })

  app.post("/api/akun/:id/buka-kunci", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const t = await target(me, c.req.param("id"))
    if (!t) return bad(c, "Akun tidak ditemukan atau di luar kewenangan Anda.", 404)
    await db.run("UPDATE users SET failed = 0, locked_until = 0 WHERE id = ?", [t.id])
    await audit(c, me, "akun.buka-kunci", { jenis: "akun", id: t.id, wilayah: t.scope[0] })
    return c.json({ error: null })
  })

  app.post("/api/akun/:id/aktif", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const t = await target(me, c.req.param("id"))
    if (!t) return bad(c, "Akun tidak ditemukan atau di luar kewenangan Anda.", 404)
    const aktif = (await body(c)).aktif === true
    await db.run("UPDATE users SET aktif = ? WHERE id = ?", [aktif ? 1 : 0, t.id])
    if (!aktif) await db.run("DELETE FROM sessions WHERE user_id = ?", [t.id]) // nonaktif = langsung keluar dari semua perangkat
    await audit(c, me, aktif ? "akun.aktifkan" : "akun.nonaktifkan", { jenis: "akun", id: t.id, wilayah: t.scope[0] })
    return c.json({ error: null })
  })

  /** Aktivitas terakhir sebuah akun bawahan (dari log audit). */
  app.get("/api/akun/:id/aktivitas", async (c) => {
    const { me, err } = await perluKelola(c)
    if (!me) return err
    const t = await target(me, c.req.param("id"))
    if (!t) return bad(c, "Akun tidak ditemukan atau di luar kewenangan Anda.", 404)
    const rows = await db.all("SELECT ts, aksi, target_jenis, target_id, detail FROM audit_log WHERE user_id = ? ORDER BY ts DESC LIMIT 50", [t.id])
    return c.json({ rows: rows.map((r) => ({ ts: r.ts, aksi: r.aksi, target_jenis: r.target_jenis, target_id: r.target_id, detail: JSON.parse(r.detail || "{}") })) })
  })

  /** Aktivitas saya sendiri (untuk halaman Akun saya). */
  app.get("/api/aktivitas-saya", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const rows = await db.all("SELECT ts, aksi, target_jenis, target_id, detail FROM audit_log WHERE user_id = ? ORDER BY ts DESC LIMIT 50", [me.id])
    return c.json({ rows: rows.map((r) => ({ ts: r.ts, aksi: r.aksi, target_jenis: r.target_jenis, target_id: r.target_id, detail: JSON.parse(r.detail || "{}") })) })
  })
}
