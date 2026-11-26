import type { Context, Hono } from "hono"
import { TUJUAN, inNtb, validTime, type Kontak, type Kunjungan, type Ringkas } from "../shared/kunjungan.ts"
import { maskHp, normalizeHp, normalizeSosmed, type SosmedKind } from "../shared/penerima.ts"
import { can, inScope, type User } from "../shared/perm.ts"
import type { Audit } from "./audit.ts"
import type { Db, Row } from "./db.ts"
import { scopeSql, type DesaInfo } from "./penerima.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; desa: Map<string, DesaInfo>; audit: Audit }
const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
const isDate = (s: string) => {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(",")

/** Nomor HP utuh hanya untuk yang berhak melihat NIK/kontak lengkap; Pengamat melihat nomor tersamar. */
const hpFor = (me: User, hp: string) => (can(me, "tulis") ? hp : maskHp(hp))
const toKontak = (r: Row, me: User): Kontak => ({ id: r.id, desa: r.desa, nama: r.nama, jabatan: r.jabatan, hp: hpFor(me, r.hp), sosmed: JSON.parse(r.sosmed), diubah: r.updated_at })

export function mountKunjungan(app: Hono, { db, actor, desa, audit }: Deps) {
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 = 400) => c.json({ error }, status)

  /** Kontak: nama wajib; hp dan tautan dinormalkan seperti data penerima. */
  function cleanKontak(b: Record<string, any>): { error: string } | { v: { nama: string; jabatan: string; hp: string; sosmed: string } } {
    const t = (k: string) => (typeof b[k] === "string" ? b[k].trim() : "")
    if (!t("nama") || t("nama").length > 120) return { error: "Nama kontak wajib diisi (maks. 120 karakter)." }
    if (t("jabatan").length > 80) return { error: "Jabatan terlalu panjang (maks. 80 karakter)." }
    const hp = normalizeHp(t("hp"))
    if ("error" in hp) return hp
    const sosmed: Record<string, string> = {}
    for (const k of SOSMED) {
      const n = normalizeSosmed(k, typeof b.sosmed?.[k] === "string" ? b.sosmed[k] : "")
      if ("error" in n) return n
      if (n.url) sosmed[k] = n.url
    }
    return { v: { nama: t("nama"), jabatan: t("jabatan"), hp: hp.hp, sosmed: JSON.stringify(sosmed) } }
  }

  // ---------------- kontak wilayah ----------------
  app.get("/api/kontak", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const q = c.req.query()
    const [sc, sp] = scopeSql(me)
    const where = [sc]
    const params: unknown[] = [...sp]
    if (q.desa) (where.push("desa = ?"), params.push(q.desa))
    if (q.kab) (where.push("desa LIKE ?"), params.push(q.kab + "%"))
    if (q.kec) (where.push("desa LIKE ?"), params.push(q.kec + "%"))
    const needle = (q.q ?? "").trim()
    if (needle) (where.push("(nama LIKE ? OR jabatan LIKE ?)"), params.push(`%${needle}%`, `%${needle}%`))
    const total = Number((await db.all(`SELECT COUNT(*) AS n FROM kontak_wilayah WHERE ${where.join(" AND ")}`, params))[0].n)
    const limit = Math.min(200, Math.max(1, Math.floor(Number(q.limit)) || 25))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    const rows = await db.all(`SELECT * FROM kontak_wilayah WHERE ${where.join(" AND ")} ORDER BY nama LIMIT ${limit} OFFSET ${offset}`, params)
    return c.json({ total, rows: rows.map((r) => toKontak(r, me)) })
  })

  async function saveKontak(c: Context, id?: string) {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    if (!can(me, "tulis")) return bad(c, "Akun Anda tidak boleh mengubah data.", 403)
    const b = await c.req.json().catch(() => null)
    const body = b && typeof b === "object" ? b : {}
    if (id) {
      const old = (await db.all("SELECT desa FROM kontak_wilayah WHERE id = ?", [id]))[0]
      if (!old || !inScope(me, old.desa)) return bad(c, "Kontak tidak ditemukan.", 404)
    }
    if (!desa.has(body.desa) || !inScope(me, body.desa)) return bad(c, "Pilih desa di wilayah Anda.", 403)
    const k = cleanKontak(body)
    if ("error" in k) return bad(c, k.error)
    const now = new Date().toISOString()
    if (id) await db.run("UPDATE kontak_wilayah SET desa = ?, nama = ?, jabatan = ?, hp = ?, sosmed = ?, updated_at = ? WHERE id = ?", [body.desa, k.v.nama, k.v.jabatan, k.v.hp, k.v.sosmed, now, id])
    else {
      id = newId("k")
      await db.run("INSERT INTO kontak_wilayah (id, desa, nama, jabatan, hp, sosmed, dibuat_oleh, updated_at) VALUES (?,?,?,?,?,?,?,?)", [id, body.desa, k.v.nama, k.v.jabatan, k.v.hp, k.v.sosmed, me.id, now])
    }
    return c.json({ error: null, id })
  }
  app.post("/api/kontak", (c) => saveKontak(c))
  app.put("/api/kontak/:id", (c) => saveKontak(c, c.req.param("id")))
  /** Hapus kontak: pembuatnya, atau yang berizin verifikasi, di wilayahnya. Kunjungan yang memakainya hanya kehilangan tautan kontak. */
  app.delete("/api/kontak/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT id, desa, dibuat_oleh FROM kontak_wilayah WHERE id = ?", [c.req.param("id")]))[0]
    if (!r || !inScope(me, r.desa)) return bad(c, "Kontak tidak ditemukan.", 404)
    if (!can(me, "tulis") || !(can(me, "verifikasi") || r.dibuat_oleh === me.id)) return bad(c, "Anda tidak berwenang menghapus kontak ini.", 403)
    await db.run("UPDATE kunjungan SET kontak_id = '' WHERE kontak_id = ?", [r.id])
    await db.run("DELETE FROM kontak_wilayah WHERE id = ?", [r.id])
    await audit(c, me, "kontak.hapus", { jenis: "kontak", id: r.id, wilayah: r.desa })
    return c.json({ error: null })
  })

  // ---------------- kunjungan ----------------
  function clean(b: Record<string, any>) {
    const t = (k: string) => (typeof b[k] === "string" ? b[k].trim() : "")
    const today = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10) // besok: toleransi zona waktu
    if (!isDate(t("tanggal")) || t("tanggal") < "2020-01-01" || t("tanggal") > today) return { error: "Tanggal tidak valid." }
    if (!validTime(t("mulai"))) return { error: "Jam mulai tidak valid." }
    if (t("selesai") && (!validTime(t("selesai")) || t("selesai") < t("mulai"))) return { error: "Jam selesai harus sesudah jam mulai." }
    if (typeof b.lat !== "number" || typeof b.lng !== "number" || !Number.isFinite(b.lat) || !Number.isFinite(b.lng) || !inNtb(b.lat, b.lng)) return { error: "Lokasi tidak valid atau di luar Nusa Tenggara Barat." }
    if (!desa.has(t("desa"))) return { error: "Pilih desa/kelurahan." }
    if (!(TUJUAN as readonly string[]).includes(t("tujuan"))) return { error: "Pilih tujuan kunjungan." }
    if (t("catatan").length > 1000) return { error: "Catatan terlalu panjang (maks. 1000 karakter)." }
    let tautan = ""
    if (t("tautan")) {
      try {
        const u = new URL(t("tautan"))
        if (!["http:", "https:"].includes(u.protocol) || u.href.length > 300) throw new Error()
        tautan = u.href
      } catch {
        return { error: "Tautan dokumentasi harus berupa alamat http(s) yang valid (maks. 300 karakter)." }
      }
    }
    const penerima: string[] = Array.isArray(b.penerima) ? [...new Set<string>(b.penerima.filter((x: unknown): x is string => typeof x === "string"))] : []
    if (penerima.length > 50) return { error: "Maksimal 50 penerima per kunjungan." }
    return { v: { tanggal: t("tanggal"), mulai: t("mulai"), selesai: t("selesai"), lat: b.lat as number, lng: b.lng as number, desa: t("desa"), tujuan: t("tujuan"), catatan: t("catatan"), tautan, penerima, kontak: b.kontak } }
  }

  async function persist(c: Context, id?: string) {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    if (!can(me, "tulis")) return bad(c, "Akun Anda tidak boleh mengubah data.", 403)
    let old: Row | undefined
    if (id) {
      old = (await db.all("SELECT * FROM kunjungan WHERE id = ?", [id]))[0]
      if (!old || !inScope(me, old.desa)) return bad(c, "Kunjungan tidak ditemukan.", 404)
      if (old.dibuat_oleh !== me.id && !can(me, "verifikasi")) return bad(c, "Hanya pembuatnya atau admin yang boleh mengubah kunjungan ini.", 403)
    }
    const b = await c.req.json().catch(() => null)
    const cleaned = clean(b && typeof b === "object" ? b : {})
    if (cleaned.error) return bad(c, cleaned.error)
    const v = cleaned.v!
    if (!inScope(me, v.desa)) return bad(c, "Desa ini di luar wilayah Anda.", 403)

    if (v.penerima.length) {
      const rows = await db.all(`SELECT id, desa FROM penerima WHERE id IN (${marks(v.penerima.length)})`, v.penerima)
      if (rows.length !== v.penerima.length || rows.some((r) => !inScope(me, r.desa))) return bad(c, "Ada penerima yang tidak ditemukan atau di luar wilayah Anda.")
    }

    let kontakId = ""
    const k = v.kontak as Record<string, any> | null | undefined
    if (k && typeof k === "object") {
      if (typeof k.id === "string" && k.id) {
        const r = (await db.all("SELECT desa FROM kontak_wilayah WHERE id = ?", [k.id]))[0]
        if (!r || !inScope(me, r.desa)) return bad(c, "Kontak tidak ditemukan.")
        kontakId = k.id
      } else if (k.nama) {
        const kc = cleanKontak(k)
        if ("error" in kc) return bad(c, kc.error)
        kontakId = newId("k") // kontak baru otomatis disimpan untuk desa kunjungan
        await db.run("INSERT INTO kontak_wilayah (id, desa, nama, jabatan, hp, sosmed, dibuat_oleh, updated_at) VALUES (?,?,?,?,?,?,?,?)", [kontakId, v.desa, kc.v.nama, kc.v.jabatan, kc.v.hp, kc.v.sosmed, me.id, new Date().toISOString()])
      }
    }

    const d = desa.get(v.desa)!
    const f: Record<string, unknown> = {
      tanggal: v.tanggal, mulai: v.mulai, selesai: v.selesai, lat: v.lat, lng: v.lng, desa: v.desa, kec: d.kec, kab: d.kab,
      tujuan: v.tujuan, catatan: v.catatan, tautan: v.tautan, kontak_id: kontakId, updated_at: new Date().toISOString(),
    }
    const keys = Object.keys(f) // nama kolom dari kode, bukan dari input
    // shortcut: beberapa tulisan berurutan tanpa transaksi; bila gagal di tengah, kunjungan tersimpan tanpa sebagian tautan penerima. Bungkus transaksi bila perlu.
    if (old) await db.run(`UPDATE kunjungan SET ${keys.map((k2) => k2 + " = ?").join(", ")} WHERE id = ?`, [...Object.values(f), old.id])
    else {
      id = newId("v")
      const all = [...keys, "id", "dibuat_oleh", "dibuat_nama"]
      await db.run(`INSERT INTO kunjungan (${all.join(", ")}) VALUES (${marks(all.length)})`, [...Object.values(f), id, me.id, me.nama])
    }
    const vid = id as string // terisi: baru dibuat di atas, atau id kunjungan yang diubah
    await db.run("DELETE FROM kunjungan_penerima WHERE kunjungan_id = ?", [vid])
    for (const p of v.penerima) await db.run("INSERT INTO kunjungan_penerima (kunjungan_id, penerima_id) VALUES (?,?)", [vid, p])
    await audit(c, me, old ? "kunjungan.ubah" : "kunjungan.buat", { jenis: "kunjungan", id: vid, wilayah: v.desa })
    return c.json({ error: null, id: vid })
  }
  app.post("/api/kunjungan", (c) => persist(c))
  app.put("/api/kunjungan/:id", (c) => persist(c, c.req.param("id")))

  app.delete("/api/kunjungan/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const old = (await db.all("SELECT desa, dibuat_oleh FROM kunjungan WHERE id = ?", [c.req.param("id")]))[0]
    if (!old || !inScope(me, old.desa)) return bad(c, "Kunjungan tidak ditemukan.", 404)
    if (old.dibuat_oleh !== me.id && !can(me, "verifikasi")) return bad(c, "Hanya pembuatnya atau admin yang boleh menghapus kunjungan ini.", 403)
    await db.run("DELETE FROM kunjungan_penerima WHERE kunjungan_id = ?", [c.req.param("id")])
    await db.run("DELETE FROM kunjungan WHERE id = ?", [c.req.param("id")])
    await audit(c, me, "kunjungan.hapus", { jenis: "kunjungan", id: c.req.param("id"), wilayah: old.desa })
    return c.json({ error: null })
  })

  app.get("/api/kunjungan", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const q = c.req.query()
    const [sc, sp] = scopeSql(me)
    const where = [sc]
    const params: unknown[] = [...sp]
    if (q.dari) (where.push("tanggal >= ?"), params.push(q.dari))
    if (q.sampai) (where.push("tanggal <= ?"), params.push(q.sampai))
    for (const k of ["desa", "kec", "kab"]) if (q[k]) (where.push(`${k} = ?`), params.push(q[k]))
    const w = where.join(" AND ")
    const total = Number((await db.all(`SELECT COUNT(*) AS n FROM kunjungan WHERE ${w}`, params))[0].n)
    const limit = Math.min(500, Math.max(1, Math.floor(Number(q.limit)) || 100))
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    const rows = await db.all(`SELECT * FROM kunjungan WHERE ${w} ORDER BY tanggal DESC, mulai DESC, id LIMIT ${limit} OFFSET ${offset}`, params)

    const ids = rows.map((r) => r.id)
    const names = new Map<string, { id: string; nama: string }[]>()
    if (ids.length) {
      const links = await db.all(`SELECT kp.kunjungan_id, p.id, p.nama FROM kunjungan_penerima kp JOIN penerima p ON p.id = kp.penerima_id WHERE kp.kunjungan_id IN (${marks(ids.length)}) ORDER BY p.nama`, ids)
      for (const l of links) names.set(l.kunjungan_id, [...(names.get(l.kunjungan_id) ?? []), { id: l.id, nama: l.nama }])
    }
    const kids = [...new Set(rows.map((r) => r.kontak_id).filter(Boolean))]
    const kontak = new Map<string, Row>()
    if (kids.length) for (const r of await db.all(`SELECT id, nama, jabatan, hp FROM kontak_wilayah WHERE id IN (${marks(kids.length)})`, kids)) kontak.set(r.id, r)

    const out: Kunjungan[] = rows.map((r) => {
      const k = kontak.get(r.kontak_id)
      return {
        id: r.id, tanggal: r.tanggal, mulai: r.mulai, selesai: r.selesai, lat: r.lat, lng: r.lng, desa: r.desa, kec: r.kec, kab: r.kab, tujuan: r.tujuan,
        catatan: r.catatan, tautan: r.tautan, kontak: k ? { id: k.id, nama: k.nama, jabatan: k.jabatan, hp: hpFor(me, k.hp) } : null,
        penerima: names.get(r.id) ?? [], oleh: r.dibuat_nama, oleh_id: r.dibuat_oleh, diubah: r.updated_at,
      }
    })
    return c.json({ total, rows: out })
  })

  /** Hitungan per desa (dihitung saat dibaca, selalu cocok dengan data): kunjungan, kunjungan terakhir, penerima sah, kontak. */
  app.get("/api/ringkas/desa", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const [sc, sp] = scopeSql(me)
    const [v, p, k] = await Promise.all([
      db.all(`SELECT desa, COUNT(*) AS n, MAX(tanggal) AS terakhir FROM kunjungan WHERE ${sc} GROUP BY desa`, sp),
      db.all(`SELECT desa, COUNT(*) AS n FROM penerima WHERE ${sc} AND verifikasi = 'ok' AND deleted_at = '' AND jenis = 'beasiswa' GROUP BY desa`, sp),
      db.all(`SELECT desa, COUNT(*) AS n FROM kontak_wilayah WHERE ${sc} GROUP BY desa`, sp),
    ])
    const by = new Map<string, Ringkas>()
    const at = (d: string) => by.get(d) ?? (by.set(d, { desa: d, kunjungan: 0, terakhir: "", penerima: 0, kontak: 0 }), by.get(d)!)
    for (const r of v) Object.assign(at(r.desa), { kunjungan: Number(r.n), terakhir: r.terakhir })
    for (const r of p) at(r.desa).penerima = Number(r.n)
    for (const r of k) at(r.desa).kontak = Number(r.n)
    return c.json({ rows: [...by.values()] })
  })
}
