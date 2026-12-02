// Menu log hanya membaca; aturannya cukup di repo (siapa melihat apa), jadi tanpa service.
import type { Context, Hono } from "hono"
import { can, type User } from "../../../shared/perm.ts"
import type { Db } from "../../core/db.ts"
import { LogRepo } from "./repo.ts"

export function mountLog(app: Hono, { db, actor }: { db: Db; actor: (c: Context) => Promise<User | null> }) {
  const repo = new LogRepo(db.orm)
  const masuk = (c: Context) => c.json({ error: "Silakan masuk lagi." }, 401)

  app.get("/api/log", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const q = c.req.query()
    const limit = Math.min(200, Math.max(1, Math.floor(Number(q.limit)) || 50))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    const { total, rows } = await repo.daftar(me, q, limit, offset)
    return c.json({
      total,
      rows: rows.map((r) => ({
        id: r.id, ts: r.ts, user_id: r.userId, user_nama: r.userNama, role: r.role, aksi: r.aksi, target_jenis: r.targetJenis, target_id: r.targetId,
        wilayah: r.wilayah, detail: JSON.parse(r.detail || "{}"), ip: me.role === "superadmin" ? r.ip : "", // alamat IP hanya untuk Superadmin
      })),
    })
  })

  /** Sorotan 24 jam terakhir untuk Beranda/menu Log: siapa paling sering membuka NIK, dan login gagal berulang. */
  app.get("/api/log/sorotan", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    if (me.role !== "superadmin" && !can(me, "log.lihat")) return c.json({ error: "Tidak berwenang." }, 403)
    const sehari = new Date(Date.now() - 24 * 3600_000).toISOString()
    const top = (aksi: string) => repo.teratas(me, aksi, sehari)
    return c.json({ nikBuka: await top("nik.buka"), loginGagal: await top("login.gagal"), terkunci: (await top("login.terkunci")).reduce((a, r) => a + r.n, 0) })
  })
}
