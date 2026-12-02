import type { Context } from "hono"
import type { MySql2Database } from "drizzle-orm/mysql2"
import { newId } from "../id.ts"
import { auditLog } from "./schema.ts"
import type * as skema from "./schema.ts"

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
export function makeAudit(orm: MySql2Database<typeof skema>): Audit {
  return async (c, who, aksi, o = {}) => {
    await orm.insert(auditLog).values({
      id: newId("a"), ts: new Date().toISOString(), userId: who?.id ?? "", userNama: (who?.nama ?? "").slice(0, 120), role: who?.role ?? "",
      aksi, targetJenis: o.jenis ?? "", targetId: o.id ?? "", wilayah: o.wilayah ?? "", detail: JSON.stringify(o.detail ?? {}).slice(0, 500),
      ip: ipOf(c), ua: (c?.req.header("user-agent") ?? "").slice(0, 200),
    })
  }
}
