import { createHash, randomBytes } from "node:crypto"
import type { Context, Hono } from "hono"
import { can, inScope, type User } from "../shared/perm.ts"
import type { Audit } from "./audit.ts"
import type { Db } from "./db.ts"
import type { NikCrypto } from "./nikcrypto.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; nik: NikCrypto; audit: Audit }

export const JENIS_BERKAS = ["profil", "ktp", "kk", "dokumen"] as const
type JenisBerkas = (typeof JENIS_BERKAS)[number]
/** Batas ukuran (byte) setelah klien memampatkan gambar. */
const BATAS: Record<JenisBerkas, number> = { profil: 400_000, ktp: 900_000, kk: 900_000, dokumen: 3_000_000 }
const MAKS_DOKUMEN = 5
const SENSITIF = new Set<JenisBerkas>(["ktp", "kk", "dokumen"])

/** Jenis berkas dari ISI-nya (magic bytes), bukan dari nama atau tipe yang dikirim klien. */
export function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" }
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" }
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" }
  if (b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" }
  return null
}

export function mountBerkas(app: Hono, { db, actor, nik, audit }: Deps) {
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 | 413 = 400) => c.json({ error }, status)
  type Pemilik = { id: string; desa: string; dibuat_oleh: string; deleted_at: string }
  const owner = async (id: string) => (await db.all("SELECT id, desa, dibuat_oleh, deleted_at FROM penerima WHERE id = ?", [id]))[0] as Pemilik | undefined
  /** Berkas sensitif (KTP/KK/dokumen): berizin, dalam wilayah; Koordinator Desa hanya untuk data buatannya sendiri. */
  const bolehLihat = (me: User, jenis: JenisBerkas, p: { desa: string; dibuat_oleh: string }) =>
    inScope(me, p.desa) && (!SENSITIF.has(jenis) || (can(me, "berkas.sensitif") && (me.role !== "koor_desa" || p.dibuat_oleh === me.id)))

  app.get("/api/penerima/:id/berkas", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const p = await owner(c.req.param("id"))
    if (!p || !inScope(me, p.desa)) return bad(c, "Data tidak ditemukan.", 404)
    const rows = await db.all("SELECT id, jenis, nama_asli, mime, bytes, dibuat_pada FROM berkas WHERE penerima_id = ? ORDER BY dibuat_pada", [p.id])
    return c.json({ rows: rows.filter((r) => bolehLihat(me, r.jenis, p)).map((r) => ({ id: r.id, jenis: r.jenis, nama: r.nama_asli, mime: r.mime, bytes: Number(r.bytes), dibuat: r.dibuat_pada })) })
  })

  /** Unggah satu berkas (isi mentah). Wajib header `x-suarapeta: 1` (menggantikan pemeriksaan JSON; tak bisa dikirim form lintas situs). */
  app.post("/api/penerima/:id/berkas", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const p = await owner(c.req.param("id"))
    if (!p || p.deleted_at || !inScope(me, p.desa)) return bad(c, "Data tidak ditemukan.", 404)
    if (!can(me, "tulis")) return bad(c, "Akun Anda tidak boleh mengubah data.", 403)
    const jenis = c.req.query("jenis") as JenisBerkas
    if (!(JENIS_BERKAS as readonly string[]).includes(jenis)) return bad(c, "Jenis berkas tidak dikenal.")
    if (SENSITIF.has(jenis) && !bolehLihat(me, jenis, p)) return bad(c, "Anda tidak berwenang mengelola berkas ini.", 403)
    const len = Number(c.req.header("content-length") ?? 0)
    if (len > BATAS[jenis] + 1024) return bad(c, `Berkas terlalu besar (maks. ${Math.round(BATAS[jenis] / 1000)} KB).`, 413)
    const buf = Buffer.from(await c.req.arrayBuffer())
    if (buf.length === 0) return bad(c, "Berkas kosong.")
    if (buf.length > BATAS[jenis]) return bad(c, `Berkas terlalu besar (maks. ${Math.round(BATAS[jenis] / 1000)} KB).`, 413)
    const tipe = sniff(buf)
    if (!tipe || (tipe.mime === "application/pdf" && jenis !== "dokumen")) return bad(c, jenis === "dokumen" ? "Hanya JPG, PNG, WebP, atau PDF." : "Hanya gambar JPG, PNG, atau WebP.")
    if (jenis === "dokumen") {
      const n = Number((await db.all("SELECT COUNT(*) AS n FROM berkas WHERE penerima_id = ? AND jenis = 'dokumen'", [p.id]))[0].n)
      if (n >= MAKS_DOKUMEN) return bad(c, `Maksimal ${MAKS_DOKUMEN} dokumen per data.`)
    } else await db.run("DELETE FROM berkas WHERE penerima_id = ? AND jenis = ?", [p.id, jenis]) // satu per jenis: yang baru menggantikan
    const id = `b${Date.now().toString(36)}${randomBytes(4).toString("hex")}`
    const nama = (c.req.query("nama") ?? "").replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 80) || `${jenis}.${tipe.ext}`
    await db.run("INSERT INTO berkas (id, penerima_id, jenis, nama_asli, mime, bytes, sha256, data, dibuat_oleh, dibuat_pada) VALUES (?,?,?,?,?,?,?,?,?,?)", [
      id, p.id, jenis, nama, tipe.mime, buf.length, createHash("sha256").update(buf).digest("hex"), SENSITIF.has(jenis) ? nik.encryptBytes(buf) : buf, me.id, new Date().toISOString(),
    ])
    await audit(c, me, "berkas.unggah", { jenis: "berkas", id, wilayah: p.desa, detail: { jenis } })
    return c.json({ error: null, id })
  })

  /** Sajikan satu berkas. Sensitif: terenkripsi di database, dibuka hanya untuk yang berwenang, dan setiap pembukaan tercatat. */
  app.get("/api/berkas/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT * FROM berkas WHERE id = ?", [c.req.param("id")]))[0]
    const p = r ? await owner(r.penerima_id) : undefined
    if (!r || !p || !bolehLihat(me, r.jenis, p)) return bad(c, "Berkas tidak ditemukan.", 404)
    const raw = Buffer.from(r.data)
    const out = SENSITIF.has(r.jenis) ? nik.decryptBytes(raw) : raw
    if (SENSITIF.has(r.jenis)) await audit(c, me, "berkas.buka", { jenis: "berkas", id: r.id, wilayah: p.desa, detail: { jenis: r.jenis } })
    return new Response(out, { headers: { "content-type": r.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": `inline; filename="${String(r.nama_asli).replace(/"/g, "")}"` } })
  })

  app.delete("/api/berkas/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT id, penerima_id, jenis FROM berkas WHERE id = ?", [c.req.param("id")]))[0]
    const p = r ? await owner(r.penerima_id) : undefined
    if (!r || !p || !inScope(me, p.desa)) return bad(c, "Berkas tidak ditemukan.", 404)
    if (!can(me, "tulis") || !bolehLihat(me, r.jenis, p)) return bad(c, "Anda tidak berwenang menghapus berkas ini.", 403)
    await db.run("DELETE FROM berkas WHERE id = ?", [r.id])
    await audit(c, me, "berkas.hapus", { jenis: "berkas", id: r.id, wilayah: p.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  })
}
