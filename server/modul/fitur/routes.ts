import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { FiturService } from "./service.ts"

export function mountFitur(app: Hono, { svc, actor, audit }: { svc: FiturService; actor: (c: Context) => Promise<User | null>; audit: Audit }) {
  const masuk = (c: Context) => c.json({ error: "Silakan masuk lagi." }, 401)

  app.get("/api/fitur", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    if (me.role !== "superadmin") return c.json({ error: "Hanya Superadmin yang boleh melihat daftar fitur." }, 403)
    return c.json({ rows: await svc.daftar() })
  })

  app.put("/api/fitur/:kode", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const b = await c.req.json().catch(() => null)
    const r = await svc.ubah(me, c.req.param("kode"), b?.aktif)
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "fitur.ubah", { jenis: "fitur", id: r.kode, wilayah: "", detail: { aktif: r.aktif } })
    return c.json({ error: null })
  })
}
