import type { Context, Hono } from "hono"
import { toJenis } from "../../../shared/penerima.ts"
import { can, type User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Gagal } from "../../core/hasil.ts"
import type { PenerimaService } from "./service.ts"

type Deps = { svc: PenerimaService; actor: (c: Context) => Promise<User | null>; audit: Audit }

export function mountPenerima(app: Hono, { svc, actor, audit }: Deps) {
  void svc.normalkanRelawan().catch(() => console.error("galat server: normalisasi relawan"))
  const tolak = (c: Context, g: Gagal & { extra?: object }) => c.json({ error: g.error, ...(g.extra ?? {}) }, g.status)
  const masukDulu = (f: (c: Context, me: User) => Promise<Response>) => async (c: Context) => {
    const me = await actor(c)
    return me ? f(c, me) : c.json({ error: "Silakan masuk lagi." }, 401)
  }
  const id = (c: Context) => c.req.param("id") as string
  const body = (c: Context) => c.req.json().catch(() => null)

  /** Impor massal: dipanggil klien per paket ≤100 baris. `dry:true` hanya memeriksa tanpa menyimpan. */
  app.post("/api/penerima/import", masukDulu(async (c, me) => {
    const b = await body(c)
    const rows: unknown[] = Array.isArray(b?.rows) ? b.rows : []
    if (!can(me, "tulis")) return c.json({ error: "Akun Anda tidak boleh mengubah data." }, 403)
    if (rows.length === 0 || rows.length > 100) return c.json({ error: "Kirim 1–100 baris per permintaan." }, 400)
    const hasil = []
    for (const row of rows) {
      const isi = (row && typeof row === "object" ? row : {}) as Record<string, any>
      const sumber = ["scan", "excel"].includes(isi.sumber ?? "") ? isi.sumber : "excel"
      const r = await svc.simpan(me, { ...isi, sumber, jenis: b.jenis }, undefined, b.dry === true)
      hasil.push("error" in r ? { ok: false, error: r.error, duplikat: r.status === 409 } : { ok: true, pending: r.pending, id: r.id })
    }
    if (b.dry !== true) await audit(c, me, "impor.jalan", { jenis: "penerima", detail: { jenis: toJenis(b.jenis) ?? "beasiswa", baris: rows.length, masuk: hasil.filter((h) => h.ok).length, gagal: hasil.filter((h) => !h.ok).length } })
    return c.json({ error: null, hasil })
  }))

  app.get("/api/penerima/cek-nik", masukDulu(async (c, me) => c.json(await svc.cekNik(me, c.req.query("nik") ?? "", c.req.query("jenis")))))

  // Didaftarkan sebelum "/api/penerima/:id" agar "periksa" tidak dibaca sebagai id.
  app.get("/api/penerima/periksa", masukDulu(async (c, me) => {
    const r = await svc.periksa(me)
    return "error" in r ? tolak(c, r) : c.json(r)
  }))
  app.post("/api/penerima/bukan-ganda", masukDulu(async (c, me) => {
    const r = await svc.bukanGanda(me, (await body(c))?.ids)
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "penerima.bukan_ganda", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis, jumlah: r.jumlah } })
    return c.json({ error: null })
  }))

  app.get("/api/penerima", masukDulu(async (c, me) => {
    const r = await svc.daftar(me, c.req.query())
    return "error" in r ? tolak(c, r) : c.json(r)
  }))
  app.get("/api/penerima/:id", masukDulu(async (c, me) => {
    const r = await svc.satu(me, id(c))
    return "error" in r ? tolak(c, r) : c.json(r.data)
  }))

  /** NIK dan No. KK utuh: aturan, batas, dan pencatatan sama. */
  for (const apa of ["nik", "kk"] as const)
    app.post(`/api/penerima/:id/${apa}`, masukDulu(async (c, me) => {
      const r = await svc.buka(me, id(c), apa, (pid, desa) => audit(c, me, `${apa}.buka`, { jenis: "penerima", id: pid, wilayah: desa }))
      return "error" in r ? tolak(c, r) : c.json({ error: null, [apa]: r.nilai })
    }))

  app.get("/api/penerima/:id/riwayat", masukDulu(async (c, me) => {
    const r = await svc.riwayat(me, id(c))
    return "error" in r ? tolak(c, r) : c.json(r)
  }))

  /** Sampah: hapus (bisa dipulihkan), pulihkan, hapus permanen. */
  const aksi = (kerja: "hapus" | "pulihkan" | "permanen") => masukDulu(async (c, me) => {
    const r = await svc[kerja](me, id(c))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, `penerima.${kerja}`, { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  })
  app.delete("/api/penerima/:id", aksi("hapus"))
  app.post("/api/penerima/:id/pulihkan", aksi("pulihkan"))
  app.delete("/api/penerima/:id/permanen", aksi("permanen"))

  const simpan = masukDulu(async (c, me) => {
    const b = await body(c)
    const r = await svc.simpan(me, b && typeof b === "object" ? b : {}, c.req.param("id"), false, true)
    if ("error" in r) return tolak(c, r)
    await audit(c, me, r.baru ? "penerima.buat" : "penerima.ubah", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis, ...(r.pending ? { diteruskan: true } : {}) } })
    return c.json({ error: null, id: r.id, pending: r.pending })
  })
  app.post("/api/penerima", simpan)
  app.put("/api/penerima/:id", simpan)

  app.get("/api/ringkas/penerima", masukDulu(async (c, me) => c.json(await svc.ringkas(me, c.req.query("jenis")))))
  app.get("/api/statistik", masukDulu(async (c, me) => c.json(await svc.statistik(me, c.req.query("jenis")))))

  const mati = (c: Context) => c.json({ error: "Fitur Impor Excel sedang dimatikan." }, 403)
  app.get("/api/impor/format", masukDulu(async (c, me) => ((await svc.fitur.aktif("impor_excel")) ? c.json(await svc.templat(me)) : mati(c))))
  app.post("/api/impor/format", masukDulu(async (c, me) => {
    if (!(await svc.fitur.aktif("impor_excel"))) return mati(c)
    const r = await svc.simpanTemplat(me, await body(c))
    return "error" in r ? tolak(c, r) : c.json({ error: null })
  }))

  // Master program beasiswa (Superadmin yang mengubah) dan saran nama sekolah.
  app.get("/api/program", masukDulu(async (c) => c.json(await svc.program())))
  const program = masukDulu(async (c, me) => {
    const r = await svc.simpanProgram(me, () => body(c), c.req.param("id"))
    if ("error" in r) return tolak(c, r)
    await audit(c, me, "pengaturan.program", { jenis: "program", id: r.id, wilayah: "" })
    return c.json({ error: null, id: r.id })
  })
  app.post("/api/program", program)
  app.put("/api/program/:id", program)
  app.get("/api/sekolah", masukDulu(async (c, me) => c.json(await svc.sekolah(me, c.req.query("q") ?? ""))))
}
