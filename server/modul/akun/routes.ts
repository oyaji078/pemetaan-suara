import type { Context, Hono } from "hono"
import { can, type User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Gagal } from "../../core/hasil.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import { AkunRepo } from "./repo.ts"
import { AkunService } from "./service.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; desa: Map<string, DesaInfo>; audit: Audit; nik: NikCrypto }

export function mountAkun(app: Hono, { db, actor, desa, audit, nik }: Deps) {
  const svc = new AkunService(new AkunRepo(db.orm, nik), desa)
  const tolak = (c: Context, g: Gagal) => c.json({ error: g.error }, g.status)
  const body = async (c: Context): Promise<Record<string, any>> => {
    const b = await c.req.json().catch(() => null)
    return b && typeof b === "object" && !Array.isArray(b) ? b : {}
  }
  /** Semua rute /api/akun: harus masuk dan berizin mengelola akun. */
  const kelola = (f: (c: Context, me: User) => Promise<Response>) => async (c: Context) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (!can(me, "akun.kelola")) return c.json({ error: "Akun Anda tidak boleh mengelola akun lain." }, 403)
    return f(c, me)
  }
  const id = (c: Context) => c.req.param("id") as string

  app.get("/api/akun", kelola(async (c, me) => c.json(await svc.daftar(me, c.req.query()))))
  app.get("/api/akun/terisi", kelola(async (c, me) => c.json(await svc.terisi(me))))

  app.post("/api/akun", kelola(async (c, me) => {
    const r = await svc.buat(me, await body(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "akun.buat", { jenis: "akun", id: r.akun.id, wilayah: r.akun.scope[0], detail: { role: r.akun.role, username: r.akun.username } })
    return c.json({ error: null, akun: r.akun, sandi: r.sandi })
  }))

  app.post("/api/akun/massal", kelola(async (c, me) => {
    const r = await svc.massal(me, await body(c), (akun, kode) => audit(c, me, "akun.buat", { jenis: "akun", id: akun.id, wilayah: kode, detail: { role: akun.role, username: akun.username, massal: true } }))
    return "error" in r ? tolak(c, r) : c.json({ error: null, ...r })
  }))

  app.put("/api/akun/:id", kelola(async (c, me) => {
    const r = await svc.ubah(me, id(c), () => body(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "akun.ubah", { jenis: "akun", id: r.id, wilayah: r.wilayah, detail: { diubah: r.diubah } })
    return c.json({ error: null })
  }))

  app.post("/api/akun/:id/reset", kelola(async (c, me) => {
    const r = await svc.reset(me, id(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "akun.reset", { jenis: "akun", id: r.akun.id, wilayah: r.akun.scope[0] })
    return c.json({ error: null, sandi: r.sandi, username: r.akun.username })
  }))

  app.post("/api/akun/:id/buka-kunci", kelola(async (c, me) => {
    const r = await svc.bukaKunci(me, id(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "akun.buka-kunci", { jenis: "akun", id: r.akun.id, wilayah: r.akun.scope[0] })
    return c.json({ error: null })
  }))

  app.post("/api/akun/:id/aktif", kelola(async (c, me) => {
    const r = await svc.setAktif(me, id(c), () => body(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, r.aktif ? "akun.aktifkan" : "akun.nonaktifkan", { jenis: "akun", id: r.akun.id, wilayah: r.akun.scope[0] })
    return c.json({ error: null })
  }))

  app.get("/api/akun/:id/aktivitas", kelola(async (c, me) => {
    const r = await svc.aktivitas(me, id(c))
    return "error" in r ? tolak(c, r) : c.json(r)
  }))

  /** Aktivitas saya sendiri (untuk halaman Akun saya). */
  app.get("/api/aktivitas-saya", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.aktivitasSaya(me)) : c.json({ error: "Silakan masuk lagi." }, 401)
  })
}
