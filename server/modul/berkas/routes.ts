import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import { BerkasRepo } from "./repo.ts"
import { BerkasService } from "./service.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; nik: NikCrypto; audit: Audit }

export function mountBerkas(app: Hono, { db, actor, nik, audit }: Deps) {
  const svc = new BerkasService(new BerkasRepo(db.orm), nik)
  const tolak = (c: Context, g: { error: string; status: 400 | 401 | 403 | 404 | 409 | 413 | 429 }) => c.json({ error: g.error }, g.status)
  const masukDulu = (f: (c: Context, me: User) => Promise<Response>) => async (c: Context) => {
    const me = await actor(c)
    return me ? f(c, me) : c.json({ error: "Silakan masuk lagi." }, 401)
  }
  const id = (c: Context) => c.req.param("id") as string

  app.get("/api/penerima/:id/berkas", masukDulu(async (c, me) => {
    const r = await svc.daftar(me, id(c))
    return "error" in r ? tolak(c, r) : c.json(r)
  }))

  /** Unggah satu berkas (isi mentah). Wajib header `x-suarapeta: 1` (menggantikan pemeriksaan JSON; tak bisa dikirim form lintas situs). */
  app.post("/api/penerima/:id/berkas", masukDulu(async (c, me) => {
    const r = await svc.unggah(me, id(c), c.req.query("jenis") ?? "", c.req.query("nama") ?? "", Number(c.req.header("content-length") ?? 0), async () => Buffer.from(await c.req.arrayBuffer()))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "berkas.unggah", { jenis: "berkas", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null, id: r.id })
  }))

  /** Sensitif: terenkripsi di database, dibuka hanya untuk yang berwenang, dan setiap pembukaan tercatat. */
  app.get("/api/berkas/:id", masukDulu(async (c, me) => {
    const r = await svc.buka(me, id(c))
    if ("error" in r) return tolak(c, r)
    if (r.sensitif) await audit(c, me, "berkas.buka", { jenis: "berkas", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return new Response(r.isi, { headers: { "content-type": r.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": `inline; filename="${r.nama.replace(/"/g, "")}"` } })
  }))

  app.delete("/api/berkas/:id", masukDulu(async (c, me) => {
    const r = await svc.hapus(me, id(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "berkas.hapus", { jenis: "berkas", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  }))
}
