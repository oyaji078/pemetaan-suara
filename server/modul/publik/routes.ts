// Satu-satunya data yang bisa dibaca tanpa masuk (selain peta). Mati bila fitur `halaman_publik` mati.
import type { Hono } from "hono"
import type { Db } from "../../core/db.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { FiturService } from "../fitur/service.ts"
import { PublikRepo } from "./repo.ts"
import { PublikService } from "./service.ts"

export function mountPublik(app: Hono, { db, desa, fitur }: { db: Db; desa: Map<string, DesaInfo>; fitur: FiturService }) {
  const svc = new PublikService(new PublikRepo(db.orm), desa)
  app.get("/api/publik/beasiswa", async (c) => {
    if (!(await fitur.aktif("halaman_publik"))) return c.json({ error: "Halaman penerima beasiswa belum dibuka." }, 404)
    return c.json(await svc.beasiswa(c.req.query()))
  })
}
