import { randomBytes } from "node:crypto"
import type { Context, Hono } from "hono"
import { can, type User } from "../shared/perm.ts"
import type { Db } from "./db.ts"
import { scopeSql } from "./penerima.ts"

export type Who = { id: string; nama: string; role: string }
export type AuditOpts = { jenis?: string; id?: string; wilayah?: string; detail?: Record<string, unknown> }
export type Audit = (c: Context | null, who: Who | null, aksi: string, o?: AuditOpts) => Promise<void>

/** shortcut: X-Forwarded-For hanya dipercaya bila TRUST_PROXY=1 (di belakang proxy hosting); bila tidak, bisa dipalsukan klien. */
export function ipOf(c: Context | null) {
  if (!c) return ""
  const fwd = process.env.TRUST_PROXY === "1" ? c.req.header("x-forwarded-for")?.split(",")[0].trim() : ""
  return (fwd || (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress || "").slice(0, 60)
}

/**
 * Pencatat log audit. Hanya-tambah. TANPA data pribadi: simpan id sasaran, bukan NIK/nama. Bila gagal menulis, melempar galat:
 * aksi yang membuka data sensitif (mis. nik.buka) memanggilnya SEBELUM mengembalikan data, jadi tak ada pembukaan tanpa jejak.
 */
export function makeAudit(db: Db): Audit {
  return async (c, who, aksi, o = {}) => {
    await db.run(
      "INSERT INTO audit_log (id, ts, user_id, user_nama, role, aksi, target_jenis, target_id, wilayah, detail, ip, ua) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        `a${Date.now().toString(36)}${randomBytes(4).toString("hex")}`, new Date().toISOString(), who?.id ?? "", (who?.nama ?? "").slice(0, 120), who?.role ?? "",
        aksi, o.jenis ?? "", o.id ?? "", o.wilayah ?? "", JSON.stringify(o.detail ?? {}).slice(0, 500), ipOf(c), (c?.req.header("user-agent") ?? "").slice(0, 200),
      ],
    )
  }
}

type Deps = { db: Db; actor: (c: Context) => Promise<User | null> }

export function mountLog(app: Hono, { db, actor }: Deps) {
  const bad = (c: Context, error: string, status: 401 | 403 = 401) => c.json({ error }, status)
  /** Baris yang boleh dilihat: Superadmin semua; yang berizin log.lihat = wilayahnya + miliknya; lainnya hanya miliknya. */
  const visible = (me: User): [string, unknown[]] => {
    if (me.role === "superadmin") return ["1=1", []]
    if (!can(me, "log.lihat")) return ["user_id = ?", [me.id]]
    const [sc, sp] = scopeSql(me, "wilayah")
    return [`(${sc} OR user_id = ?)`, [...sp, me.id]]
  }

  app.get("/api/log", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.")
    const q = c.req.query()
    const [vs, vp] = visible(me)
    const where = [vs]
    const params: unknown[] = [...vp]
    if (q.aksi) (where.push("aksi LIKE ?"), params.push(`${q.aksi}%`))
    if (q.user) (where.push("user_nama LIKE ?"), params.push(`%${q.user}%`))
    if (q.target) (where.push("target_id = ?"), params.push(q.target))
    if (q.dari) (where.push("ts >= ?"), params.push(q.dari))
    if (q.sampai) (where.push("ts <= ?"), params.push(q.sampai + "T23:59:59.999Z"))
    const w = where.join(" AND ")
    const total = Number((await db.all(`SELECT COUNT(*) AS n FROM audit_log WHERE ${w}`, params))[0].n)
    const limit = Math.min(200, Math.max(1, Math.floor(Number(q.limit)) || 50))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    const rows = await db.all(`SELECT * FROM audit_log WHERE ${w} ORDER BY ts DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params)
    return c.json({
      total,
      rows: rows.map((r) => ({
        id: r.id, ts: r.ts, user_id: r.user_id, user_nama: r.user_nama, role: r.role, aksi: r.aksi, target_jenis: r.target_jenis, target_id: r.target_id,
        wilayah: r.wilayah, detail: JSON.parse(r.detail || "{}"), ip: me.role === "superadmin" ? r.ip : "", // alamat IP hanya untuk Superadmin
      })),
    })
  })

  /** Sorotan 24 jam terakhir untuk Beranda/menu Log: siapa paling sering membuka NIK, dan login gagal berulang. */
  app.get("/api/log/sorotan", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.")
    if (me.role !== "superadmin" && !can(me, "log.lihat")) return bad(c, "Tidak berwenang.", 403)
    const [vs, vp] = visible(me)
    const sehari = new Date(Date.now() - 24 * 3600_000).toISOString()
    const top = async (aksi: string) =>
      (await db.all(`SELECT user_nama AS nama, COUNT(*) AS n FROM audit_log WHERE ${vs} AND aksi = ? AND ts > ? GROUP BY user_id, user_nama ORDER BY n DESC LIMIT 5`, [...vp, aksi, sehari])).map((r) => ({ nama: r.nama, n: Number(r.n) }))
    return c.json({ nikBuka: await top("nik.buka"), loginGagal: await top("login.gagal"), terkunci: (await top("login.terkunci")).reduce((a, r) => a + r.n, 0) })
  })
}
