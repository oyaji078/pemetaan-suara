import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { FiturService } from "../fitur/service.ts"
import { PekerjaKtp, type Mesin } from "./pekerja.ts"
import { AntreanKtpRepo } from "./repo.ts"
import { AntreanKtpService } from "./service.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; nik: NikCrypto; audit: Audit; fitur: FiturService; mesin: Mesin }

export function mountAntreanKtp(app: Hono, { db, actor, nik, audit, fitur, mesin }: Deps) {
  const repo = new AntreanKtpRepo(db.orm)
  const pekerja = new PekerjaKtp(repo, nik, mesin)
  const svc = new AntreanKtpService(repo, nik, pekerja)
  // Foto yang sedang dibaca saat server berhenti diantrekan lagi.
  repo.kembalikan().then(() => pekerja.kick()).catch(() => {})

  const jaga = (f: (c: Context, me: User) => Promise<Response>) => async (c: Context) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (!(await fitur.aktif("antrean_ktp"))) return c.json({ error: "Fitur Antrean KTP sedang dimatikan." }, 403)
    return f(c, me)
  }
  const id = (c: Context) => c.req.param("id") as string

  app.get("/api/antrean-ktp", jaga(async (c, me) => {
    const r = await svc.daftar(me)
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json(r)
  }))
  app.post("/api/antrean-ktp", jaga(async (c, me) => {
    if (Number(c.req.header("content-length") ?? 0) > 4_000_000) return c.json({ error: "Foto terlalu besar." }, 413)
    const b = await c.req.json().catch(() => null)
    const r = await svc.tambah(me, b && typeof b === "object" ? b : {})
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "antrean.unggah", { jenis: "antrean", id: r.id, wilayah: me.scope[0] ?? "" })
    return c.json({ error: null, id: r.id })
  }))
  app.get("/api/antrean-ktp/:id/foto", jaga(async (c, me) => {
    const r = await svc.foto(me, id(c))
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "antrean.buka", { jenis: "antrean", id: id(c), wilayah: me.scope[0] ?? "" })
    return new Response(r.isi, { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } })
  }))
  app.delete("/api/antrean-ktp/:id", jaga(async (c, me) => {
    const r = await svc.hapus(me, id(c))
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ error: null })
  }))
  return pekerja
}
