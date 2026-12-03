import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Gagal } from "../../core/hasil.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import { EksporRepo } from "./repo.ts"
import type { FiturService } from "../fitur/service.ts"
import { EksporService } from "./service.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; nik: NikCrypto; audit: Audit; desa: Map<string, DesaInfo>; fitur: FiturService }

export function mountEkspor(app: Hono, { db, actor, nik, audit, desa, fitur }: Deps) {
  const svc = new EksporService(new EksporRepo(db.orm, nik), nik, desa, fitur)
  const tolak = (c: Context, g: Gagal) => c.json({ error: g.error, ...(g.status === 429 ? { kode: "batas" } : {}) }, g.status)
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) ?? {}
  const masukDulu = (f: (c: Context, me: User) => Promise<Response>) => async (c: Context) => {
    const me = await actor(c)
    return me ? f(c, me) : c.json({ error: "Silakan masuk lagi." }, 401)
  }
  const id = (c: Context) => c.req.param("id") as string

  app.get("/api/ekspor/hitung", masukDulu(async (c, me) => c.json(await svc.hitung(me, c.req.query("jenis")))))

  app.post("/api/ekspor", masukDulu(async (c, me) => {
    const r = await svc.ajukan(me, await body(c), (aksi, eid, detail) => audit(c, me, aksi, { jenis: "ekspor", id: eid, wilayah: me.scope[0] ?? "", detail }))
    return "error" in r ? tolak(c, r) : c.json({ error: null, ...r })
  }))

  app.get("/api/ekspor", masukDulu(async (c, me) => c.json(await svc.daftar(me))))

  app.post("/api/ekspor/:id/setujui", masukDulu(async (c, me) => {
    const r = await svc.setujui(me, id(c), () => body(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "ekspor.setujui", { jenis: "ekspor", id: r.id, wilayah: r.wilayah, detail: { pii: r.pii } })
    return c.json({ error: null })
  }))

  app.post("/api/ekspor/:id/tolak", masukDulu(async (c, me) => {
    const r = await svc.tolak(me, id(c), () => body(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "ekspor.tolak", { jenis: "ekspor", id: r.id, wilayah: r.wilayah })
    return c.json({ error: null })
  }))

  app.get("/api/ekspor/:id/data", masukDulu(async (c, me) => {
    const r = await svc.unduh(me, id(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "ekspor.unduh", { jenis: "ekspor", id: r.id, wilayah: r.wilayah, detail: r.detail })
    return c.json({ error: null, ...r.data })
  }))
}
