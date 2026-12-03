import type { Context, Hono } from "hono"
import type { User } from "../../../shared/perm.ts"
import type { Db } from "../../core/db.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { FiturService } from "../fitur/service.ts"
import { LaporanRepo } from "./repo.ts"
import { LaporanService } from "./service.ts"

export function mountLaporan(app: Hono, { db, desa, actor, fitur }: { db: Db; desa: Map<string, DesaInfo>; actor: (c: Context) => Promise<User | null>; fitur: FiturService }) {
  const svc = new LaporanService(new LaporanRepo(db.orm), desa)
  app.get("/api/laporan", async (c) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (!(await fitur.aktif("laporan"))) return c.json({ error: "Fitur Laporan sedang dimatikan." }, 403)
    const r = await svc.laporan(me, c.req.query())
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json(r)
  })
}
