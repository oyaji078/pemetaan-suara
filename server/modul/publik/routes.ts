// Data yang bisa dibaca tanpa masuk (hitungan relawan untuk peta ada di /api/bootstrap). Beasiswa: mati bila `halaman_publik` mati;
// foto dan rincian tambahan juga butuh `publik_foto`. Kunjungan: hanya bila `publik_peta` menyala.
import type { Context, Hono } from "hono"
import { can, type User } from "../../../shared/perm.ts"
import type { Audit } from "../../core/audit.ts"
import type { Db } from "../../core/db.ts"
import type { NikCrypto } from "../../core/nikcrypto.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { FiturService } from "../fitur/service.ts"
import { PublikRepo } from "./repo.ts"
import { PublikService } from "./service.ts"

export function mountPublik(app: Hono, { db, desa, fitur, nik, actor, audit }: { db: Db; desa: Map<string, DesaInfo>; fitur: FiturService; nik: NikCrypto; actor: (c: Context) => Promise<User | null>; audit: Audit }) {
  const repo = new PublikRepo(db.orm)
  const svc = new PublikService(repo, desa)
  const adaFoto = async () => (await fitur.aktif("halaman_publik")) && (await fitur.aktif("publik_foto"))
  app.get("/api/publik/beasiswa", async (c) => {
    if (!(await fitur.aktif("halaman_publik"))) return c.json({ error: "Halaman penerima beasiswa belum dibuka." }, 404)
    return c.json(await svc.beasiswa(c.req.query(), await adaFoto(), await fitur.aktif("publik_semua")))
  })
  app.get("/api/publik/kunjungan", async (c) => {
    if (!(await fitur.aktif("publik_peta"))) return c.json({ error: "Data kunjungan tidak dibuka untuk umum." }, 404)
    return c.json({ rows: await repo.kunjunganPerHari() })
  })
  // Latar: dibaca publik bila halamannya dibuka (Superadmin selalu, untuk pratinjau); diganti hanya oleh yang berizin pengaturan.
  app.get("/api/publik/latar", async (c) => {
    const me = await actor(c)
    const boleh = (await fitur.aktif("halaman_publik")) || (!!me && can(me, "pengaturan"))
    const f = boleh ? await repo.latar() : undefined
    if (!f) return c.json({ error: "Tidak ada gambar latar." }, 404)
    return c.body(new Uint8Array(f.data), 200, { "content-type": f.mime, "cache-control": "public, max-age=86400" }) // URL berganti (?v=) tiap diunggah
  })
  app.get("/api/tampilan/latar", async (c) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (!can(me, "pengaturan")) return c.json({ error: "Hanya Superadmin." }, 403)
    return c.json({ diubah: await repo.latarDiubah() })
  })
  const ganti = async (c: Context, hapus: boolean) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (Number(c.req.header("content-length") ?? 0) > 1_300_000) return c.json({ error: "Gambar terlalu besar (maks. 900 KB)." }, 413)
    const r = await svc.gantiLatar(me, hapus ? null : ((await c.req.json().catch(() => null))?.gambar ?? ""))
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "tampilan.latar", { jenis: "tampilan", id: "latar_beasiswa", wilayah: "", detail: { bytes: r.bytes } })
    return c.json({ error: null })
  }
  app.put("/api/tampilan/latar", (c) => ganti(c, false))
  app.delete("/api/tampilan/latar", (c) => ganti(c, true))
  // Hubungi admin: dibaca siapa saja bila fiturnya menyala; diatur hanya oleh yang berizin pengaturan.
  app.get("/api/publik/kontak-admin", async (c) => {
    if (!(await fitur.aktif("hubungi_admin"))) return c.json({ error: "Hubungi admin belum dibuka." }, 404)
    return c.json({ rows: await svc.kontakPublik() })
  })
  app.get("/api/tampilan/kontak", async (c) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    const r = await svc.kontak(me)
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json(r)
  })
  app.put("/api/tampilan/kontak", async (c) => {
    const me = await actor(c)
    if (!me) return c.json({ error: "Silakan masuk lagi." }, 401)
    if (Number(c.req.header("content-length") ?? 0) > 20_000) return c.json({ error: "Isian terlalu besar." }, 413)
    const r = await svc.gantiKontak(me, (await c.req.json().catch(() => null))?.rows)
    if ("error" in r) return c.json({ error: r.error }, r.status)
    await audit(c, me, "tampilan.kontak", { jenis: "tampilan", id: "kontak_admin", wilayah: "", detail: { jumlah: r.jumlah } })
    return c.json({ error: null })
  })
  app.get("/api/publik/foto/:id", async (c) => {
    const f = (await adaFoto()) ? await repo.foto(c.req.param("id")) : undefined
    if (!f) return c.json({ error: "Foto tidak ditemukan." }, 404)
    // no-cache: browser boleh menyimpan, tapi wajib bertanya dulu tiap kali, jadi persetujuan yang dicabut langsung berlaku.
    // Isi satu id tidak pernah berubah (foto baru = id baru), maka id cukup sebagai ETag.
    const kepala = { "cache-control": "private, no-cache", etag: `"${c.req.param("id")}"` }
    if (c.req.header("if-none-match") === kepala.etag) return c.body(null, 304, kepala)
    return c.body(new Uint8Array(nik.decryptBytes(Buffer.from(f.data))), 200, { ...kepala, "content-type": f.mime })
  })
}
