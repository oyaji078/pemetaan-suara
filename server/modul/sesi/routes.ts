import type { Context, Hono } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import type { User } from "../../../shared/perm.ts"
import { ipOf, type Audit } from "../../core/audit.ts"
import { WEEK, type SesiService } from "./service.ts"

/** Pengguna dari cookie sesi, dihitung satu kali per permintaan. */
export function pembacaSesi(svc: SesiService) {
  const cache = new WeakMap<Request, Promise<User | null>>()
  return (c: Context) => {
    let p = cache.get(c.req.raw)
    if (!p) cache.set(c.req.raw, (p = svc.pengguna(getCookie(c, "sid"))))
    return p
  }
}

export function mountSesi(app: Hono, { svc, actor, audit }: { svc: SesiService; actor: (c: Context) => Promise<User | null>; audit: Audit }) {
  const str = (v: unknown) => (typeof v === "string" ? v : "")
  const body = async (c: Context): Promise<Record<string, any>> => {
    const b = await c.req.json().catch(() => null)
    return b && typeof b === "object" && !Array.isArray(b) ? b : {}
  }
  const masuk = (c: Context) => c.json({ error: "Silakan masuk lagi." }, 401)
  const sid = (c: Context) => getCookie(c, "sid") ?? ""
  const akunSendiri = (me: User) => ({ jenis: "akun", id: me.id, wilayah: me.scope[0] ?? "" })

  app.post("/api/login", async (c) => {
    const b = await body(c)
    const klien = { ua: (c.req.header("user-agent") ?? "").slice(0, 200), ip: ipOf(c) }
    const r = await svc.masuk(str(b.username).trim().toLowerCase(), str(b.password), klien, (who, aksi, o) => audit(c, who, aksi, o), str(b.kode).replace(/\s/g, ""))
    if ("error" in r) return c.json({ error: r.error, ...r.extra }, r.status)
    setCookie(c, "sid", r.token, { httpOnly: true, sameSite: "Lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: WEEK })
    return c.json({ error: null, mustChange: r.mustChange })
  })

  app.post("/api/logout", async (c) => {
    const me = await actor(c)
    if (sid(c)) await svc.keluar(sid(c))
    deleteCookie(c, "sid", { path: "/" })
    if (me) await audit(c, me, "logout", akunSendiri(me))
    return c.json({ error: null })
  })

  app.post("/api/sandi", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const b = await body(c)
    const r = await svc.gantiSandi(me, str(b.lama), str(b.baru), sid(c))
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "sandi.ganti", akunSendiri(me))
    return c.json({ error: null })
  })

  // ---- verifikasi dua langkah ----
  app.get("/api/2fa", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.statusDua(me)) : masuk(c)
  })
  app.post("/api/2fa/:aksi", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const b = await body(c)
    const aksi = c.req.param("aksi")
    const kode = str(b.kode).replace(/\s/g, "")
    const r = aksi === "mulai" ? await svc.mulaiDua(me, str(b.sandi)) : aksi === "aktifkan" ? await svc.aktifkanDua(me, kode, sid(c)) : aksi === "matikan" ? await svc.matikanDua(me, str(b.sandi), kode) : null
    if (!r) return c.json({ error: "Tidak ditemukan." }, 404)
    if ("error" in r) return c.json({ error: r.error }, r.status)
    if (aksi !== "mulai") await audit(c, me, aksi === "aktifkan" ? "2fa.aktif" : "2fa.mati", akunSendiri(me))
    return c.json({ error: null, ...r })
  })

  // ---- sesi aktif milik sendiri ----
  app.get("/api/sesi", async (c) => {
    const me = await actor(c)
    return me ? c.json(await svc.daftar(me, sid(c))) : masuk(c)
  })
  app.delete("/api/sesi/:id", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    const r = await svc.cabut(me, c.req.param("id"))
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ error: null })
  })
  app.post("/api/sesi/keluar-lain", async (c) => {
    const me = await actor(c)
    if (!me) return masuk(c)
    await svc.keluarLain(me, sid(c))
    await audit(c, me, "sesi.keluar-lain", akunSendiri(me))
    return c.json({ error: null })
  })
}
