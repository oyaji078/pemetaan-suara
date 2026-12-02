import { readFileSync } from "node:fs"
import { Hono, type Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import type { User } from "../shared/perm.ts"
import { checkPassword } from "../shared/username.ts"
import { mountAkun } from "./akun.ts"
import { ipOf, makeAudit, mountLog } from "./audit.ts"
import { mountBerkas } from "./berkas.ts"
import { mountEkspor } from "./ekspor.ts"
import { hashPassword, newToken, tokenHash, verifyPassword } from "./auth.ts"
import type { Db } from "./db.ts"
import { mountKunjungan } from "./modul/kunjungan/routes.ts"
import { nikCrypto } from "./nikcrypto.ts"
import { mountOcr } from "./ocr.ts"
import { mountPenerima, scopeSql, type DesaInfo } from "./penerima.ts"
import { kedaluwarsa, toUser } from "./users.ts"

const WEEK = 7 * 24 * 3600
const IDLE_MS = 8 * 3600_000 // sesi mati bila 8 jam tanpa aktivitas (klien keluar sendiri setelah 30 menit)
const LOCK_AFTER = 5
const LOCK_MS = 15 * 60_000
const str = (v: unknown) => (typeof v === "string" ? v : "")
// Dibandingkan dengan ini saat nama pengguna tak ada, supaya waktu respons tak membocorkan akun yang ada.
const DUMMY_HASH = "s1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000"
// Selama sandi sementara belum diganti, hanya ini yang boleh dipanggil.
const BOLEH_GANTI_SANDI = new Set(["/api/bootstrap", "/api/login", "/api/logout", "/api/sandi"])

export type AppOptions = {
  nikKey: string
  geoIndexPath?: URL
  /** Kunci Claude untuk OCR cadangan. Kosong = fitur mati. */
  anthropicKey?: string
  ocrModel?: string
  fetch?: typeof fetch
}

export function createApp(db: Db, { nikKey, geoIndexPath = new URL("../public/geo/desa-index.json", import.meta.url), anthropicKey, ocrModel = "claude-sonnet-5-5", fetch: doFetch = fetch }: AppOptions) {
  const desaList = JSON.parse(readFileSync(geoIndexPath, "utf8")) as { code: string; name: string; kec: string; kecName: string; kab: string; kabName: string }[]
  const desa = new Map<string, DesaInfo>(desaList.map((d) => [d.code, { kec: d.kec, kab: d.kab, name: d.name, kecName: d.kecName, kabName: d.kabName }]))
  const app = new Hono()
  const audit = makeAudit(db)

  // shortcut: pembatas percobaan untuk nama pengguna yang TIDAK ada ada di memori satu proses (akun asli dikunci di database).
  const unknownFails = new Map<string, { n: number; until: number }>()

  /** Pengguna dari cookie sesi. Satu kali per permintaan (di-cache), dengan pemeriksaan masa berlaku akun dan sesi menganggur. */
  const cache = new WeakMap<Request, Promise<User | null>>()
  const actor = (c: Context) => {
    let p = cache.get(c.req.raw)
    if (!p) {
      p = (async () => {
        const token = getCookie(c, "sid")
        if (!token) return null
        const r = (
          await db.all(
            "SELECT u.*, s.last_seen AS ls FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.aktif = 1",
            [tokenHash(token), Date.now()],
          )
        )[0]
        if (!r || kedaluwarsa(r)) return null
        const now = Date.now()
        if (r.ls && now - Number(r.ls) > IDLE_MS) return null
        if (!r.ls || now - Number(r.ls) > 60_000) await db.run("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", [now, tokenHash(token)])
        return toUser(r)
      })()
      cache.set(c.req.raw, p)
    }
    return p
  }

  // Header keamanan untuk semua jawaban. CSP: skrip hanya dari sendiri; gambar/ubin peta dari OpenStreetMap; OCR di browser memakai worker blob + wasm.
  const prod = process.env.NODE_ENV === "production"
  app.use("*", async (c, next) => {
    await next()
    c.header("X-Content-Type-Options", "nosniff")
    c.header("X-Frame-Options", "DENY")
    c.header("Referrer-Policy", "strict-origin-when-cross-origin") // OSM menolak ubin tanpa Referer; lintas situs hanya asal yang terkirim
    c.header("Permissions-Policy", "geolocation=(self), camera=(self), microphone=()")
    c.header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net; worker-src 'self' blob:; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com https://*.projectnaptha.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    if (prod) c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  })
  app.get("/api/health", (c) => c.json({ ok: true }))

  // Cookie SameSite=Lax + wajib JSON: form lintas-situs tidak bisa mengirim permintaan tulis.
  app.use("/api/*", async (c, next) => {
    // Unggah berkas memakai isi mentah; sebagai gantinya wajib header kustom (tak bisa dikirim form lintas situs; fetch lintas situs memicu preflight).
    const unggah = c.req.method === "POST" && /^\/api\/penerima\/[^/]+\/berkas$/.test(c.req.path) && c.req.header("x-suarapeta") === "1" && c.req.header("content-type")?.includes("application/octet-stream")
    if (c.req.method !== "GET" && !unggah && !c.req.header("content-type")?.includes("application/json"))
      return c.json({ error: "Permintaan tidak valid." }, 415)
    const me = await actor(c)
    if (me?.must_change && !BOLEH_GANTI_SANDI.has(c.req.path)) return c.json({ error: "Ganti kata sandi Anda dulu sebelum melanjutkan.", kode: "ganti-sandi" }, 403)
    await next()
  })

  const body = async (c: Context): Promise<Record<string, any>> => {
    const b = await c.req.json().catch(() => null)
    return b && typeof b === "object" && !Array.isArray(b) ? b : {}
  }
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 | 429 = 400, extra: object = {}) => c.json({ error, ...extra }, status)

  app.get("/api/bootstrap", async (c) => {
    const me = await actor(c)
    // Hitungan pendukung sah per desa untuk warna peta: hanya untuk yang sudah masuk, hanya dalam wilayahnya, tanpa data pribadi.
    const orang: Record<string, number> = {}
    if (me) {
      const [sc, sp] = scopeSql(me)
      for (const r of await db.all(`SELECT desa, COUNT(*) AS n FROM penerima WHERE ${sc} AND verifikasi = 'ok' AND deleted_at = '' AND jenis <> 'beasiswa' GROUP BY desa`, sp))
        orang[r.desa] = Number(r.n)
    }
    return c.json({ user: me, orang })
  })

  app.post("/api/login", async (c) => {
    const b = await body(c)
    const username = str(b.username).trim().toLowerCase()
    const password = str(b.password)
    const row = (await db.all("SELECT * FROM users WHERE username = ?", [username]))[0]
    const wilayah = row ? (JSON.parse(row.scope)[0] ?? "") : ""
    const who = row ? { id: row.id, nama: row.nama, role: row.role } : { id: "", nama: username.slice(0, 60), role: "" }

    if (!row) {
      const lock = unknownFails.get(username)
      if (lock && lock.n >= LOCK_AFTER && lock.until > Date.now()) return bad(c, "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.", 429, { kode: "terkunci" })
      await verifyPassword(password, DUMMY_HASH)
      if (unknownFails.size > 10_000) unknownFails.clear()
      unknownFails.set(username, { n: (lock && lock.until > Date.now() ? lock.n : 0) + 1, until: Date.now() + LOCK_MS })
      await audit(c, who, "login.gagal", { jenis: "akun" })
      return bad(c, "Nama pengguna atau kata sandi salah.", 401, { kode: "salah" })
    }

    // Penguncian dicek SEBELUM sandi, jadi sandi yang benar pun tak membuka akun yang sedang dikunci.
    const now = Date.now()
    if (Number(row.locked_until) > now) {
      const menit = Math.ceil((Number(row.locked_until) - now) / 60_000)
      await audit(c, who, "login.terkunci", { jenis: "akun", id: row.id, wilayah })
      return bad(c, `Akun dikunci karena terlalu banyak salah sandi. Coba lagi dalam ${menit} menit, atau minta atasan membuka kuncinya.`, 429, { kode: "terkunci", menit })
    }
    const ok = await verifyPassword(password, row.pass_hash)
    if (!ok) {
      const gagal = (Number(row.locked_until) && Number(row.locked_until) <= now ? 0 : Number(row.failed)) + 1 // kunci yang sudah lewat = mulai hitung dari nol
      const kunci = gagal >= LOCK_AFTER
      await db.run("UPDATE users SET failed = ?, locked_until = ? WHERE id = ?", [kunci ? 0 : gagal, kunci ? now + LOCK_MS : 0, row.id])
      await audit(c, who, kunci ? "login.terkunci" : "login.gagal", { jenis: "akun", id: row.id, wilayah })
      return kunci
        ? bad(c, "Terlalu banyak salah sandi. Akun dikunci 15 menit.", 429, { kode: "terkunci", menit: 15 })
        : bad(c, "Nama pengguna atau kata sandi salah.", 401, { kode: "salah" })
    }
    if (!row.aktif) return bad(c, "Akun ini dinonaktifkan. Hubungi atasan Anda.", 403, { kode: "nonaktif" })
    if (kedaluwarsa(row)) return bad(c, "Masa berlaku akun ini sudah habis. Hubungi atasan Anda.", 403, { kode: "kedaluwarsa" })

    const token = newToken()
    await db.run("UPDATE users SET failed = 0, locked_until = 0, last_login = ? WHERE id = ?", [new Date().toISOString(), row.id])
    await db.run("DELETE FROM sessions WHERE expires_at < ?", [now])
    await db.run("INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen, ua, ip) VALUES (?,?,?,?,?,?,?)", [
      tokenHash(token), row.id, now + WEEK * 1000, now, now, (c.req.header("user-agent") ?? "").slice(0, 200), ipOf(c),
    ])
    setCookie(c, "sid", token, { httpOnly: true, sameSite: "Lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: WEEK })
    await audit(c, who, "login.ok", { jenis: "akun", id: row.id, wilayah })
    return c.json({ error: null, mustChange: !!row.must_change })
  })

  app.post("/api/logout", async (c) => {
    const me = await actor(c)
    const token = getCookie(c, "sid")
    if (token) await db.run("DELETE FROM sessions WHERE token_hash = ?", [tokenHash(token)])
    deleteCookie(c, "sid", { path: "/" })
    if (me) await audit(c, me, "logout", { jenis: "akun", id: me.id, wilayah: me.scope[0] ?? "" })
    return c.json({ error: null })
  })

  /** Ganti kata sandi sendiri (juga untuk sandi sementara). Sesi di perangkat lain diputus. */
  app.post("/api/sandi", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const b = await body(c)
    const row = (await db.all("SELECT pass_hash FROM users WHERE id = ?", [me.id]))[0]
    if (!(await verifyPassword(str(b.lama), row.pass_hash))) return bad(c, "Kata sandi lama salah.")
    const baru = str(b.baru)
    const salah = checkPassword(baru, me.username)
    if (salah) return bad(c, salah)
    if (baru === str(b.lama)) return bad(c, "Kata sandi baru harus berbeda dari yang lama.")
    await db.run("UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?", [await hashPassword(baru), me.id])
    await db.run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [me.id, tokenHash(getCookie(c, "sid") ?? "")])
    await audit(c, me, "sandi.ganti", { jenis: "akun", id: me.id, wilayah: me.scope[0] ?? "" })
    return c.json({ error: null })
  })

  // ---- sesi aktif milik sendiri ----
  app.get("/api/sesi", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const now = tokenHash(getCookie(c, "sid") ?? "")
    const rows = await db.all("SELECT token_hash, created_at, last_seen, ua, ip FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC", [me.id, Date.now()])
    return c.json({ rows: rows.map((r) => ({ id: String(r.token_hash).slice(0, 16), dibuat: Number(r.created_at), terakhir: Number(r.last_seen), ua: r.ua, ip: r.ip, ini: r.token_hash === now })) })
  })
  app.delete("/api/sesi/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const id = c.req.param("id")
    if (!/^[0-9a-f]{16}$/.test(id)) return bad(c, "Sesi tidak valid.")
    await db.run("DELETE FROM sessions WHERE user_id = ? AND token_hash LIKE ?", [me.id, `${id}%`])
    return c.json({ error: null })
  })
  app.post("/api/sesi/keluar-lain", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    await db.run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [me.id, tokenHash(getCookie(c, "sid") ?? "")])
    await audit(c, me, "sesi.keluar-lain", { jenis: "akun", id: me.id, wilayah: me.scope[0] ?? "" })
    return c.json({ error: null })
  })

  // Galat tak terduga: jawaban umum, log hanya nama galat (pesan/SQL bisa memuat data pribadi).
  app.onError((e, c) => {
    console.error("galat server:", e.name)
    return c.json({ error: "Terjadi kesalahan di server. Coba lagi." }, 500)
  })

  const nik = nikCrypto(nikKey)
  mountPenerima(app, { db, actor, desa, nik, audit })
  mountBerkas(app, { db, actor, nik, audit })
  mountEkspor(app, { db, actor, nik, audit, desa })
  mountKunjungan(app, { db, actor, desa, audit })
  mountOcr(app, { actor, apiKey: anthropicKey, model: ocrModel, fetch: doFetch })
  mountAkun(app, { db, actor, desa, audit })
  mountLog(app, { db, actor })
  return app
}
