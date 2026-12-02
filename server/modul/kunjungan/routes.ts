// HTTP: siapa pemanggilnya, isi permintaan, jawaban, dan jejak audit.
import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { Gagal } from "../../core/hasil.ts"
import { KunjunganRepo } from "./repo.ts"
import { KunjunganService } from "./service.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; desa: Map<string, DesaInfo>; audit: Audit; nik: NikCrypto }

export function mountKunjungan(app: Hono, { db, actor, desa, audit, nik }: Deps) {
  const svc = new KunjunganService(new KunjunganRepo(db.orm, nik), desa)
  const tolak = (c: Context, g: Gagal) => c.json({ error: g.error }, g.status)
  const masuk = (c: Context) => c.json({ error: "Silakan masuk lagi." }, 401)
  const isi = async (c: Context): Promise<Record<string, any>> => {
    const b = await c.req.json().catch(() => null)
    return b && typeof b === "object" ? b : {}
  }

  app.get("/api/kontak", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.daftarKontak(me, c.req.query())) : masuk(c)
  })
  const simpanKontak = async (c: Context, id?: string) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const r = await svc.simpanKontak(me, await isi(c), id)
    return "error" in r ? tolak(c, r) : c.json({ error: null, id: r.id })
  }
  app.post("/api/kontak", (c) => simpanKontak(c))
  app.put("/api/kontak/:id", (c) => simpanKontak(c, c.req.param("id")))
  app.delete("/api/kontak/:id", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const r = await svc.hapusKontak(me, c.req.param("id"))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "kontak.hapus", { jenis: "kontak", id: r.id, wilayah: r.desa })
    return c.json({ error: null })
  })

  const simpan = async (c: Context, id?: string) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const r = await svc.simpan(me, () => isi(c), id)
    if ("error" in r) return tolak(c, r)
    await audit(c, me, r.baru ? "kunjungan.buat" : "kunjungan.ubah", { jenis: "kunjungan", id: r.id, wilayah: r.desa })
    return c.json({ error: null, id: r.id })
  }
  app.post("/api/kunjungan", (c) => simpan(c))
  app.put("/api/kunjungan/:id", (c) => simpan(c, c.req.param("id")))
  app.delete("/api/kunjungan/:id", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const r = await svc.hapus(me, c.req.param("id"))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "kunjungan.hapus", { jenis: "kunjungan", id: r.id, wilayah: r.desa })
    return c.json({ error: null })
  })
  app.get("/api/kunjungan", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.daftar(me, c.req.query())) : masuk(c)
  })
  app.get("/api/ringkas/desa", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.ringkasDesa(me)) : masuk(c)
  })
}
