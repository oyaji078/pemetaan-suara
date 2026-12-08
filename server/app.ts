import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Hono, type Context } from "hono"
import { makeAudit } from "./core/audit.ts"
import type { DesaInfo } from "./core/wilayah.ts"
import type { Db } from "./core/db.ts"
import { mountAkun } from "./modul/akun/routes.ts"
import { mesinTesseract, type Mesin } from "./modul/antrean-ktp/pekerja.ts"
import { mountAntreanKtp } from "./modul/antrean-ktp/routes.ts"
import { mountBerkas } from "./modul/berkas/routes.ts"
import { mountEkspor } from "./modul/ekspor/routes.ts"
import { FiturRepo } from "./modul/fitur/repo.ts"
import { mountFitur } from "./modul/fitur/routes.ts"
import { FiturService } from "./modul/fitur/service.ts"
import { mountKunjungan } from "./modul/kunjungan/routes.ts"
import { mountLog } from "./modul/log/routes.ts"
import { mountLaporan } from "./modul/laporan/routes.ts"
import { bolehPimpinan } from "../shared/perm.ts"
import { PenerimaRepo } from "./modul/penerima/repo.ts"
import { mountPenerima } from "./modul/penerima/routes.ts"
import { mountPublik } from "./modul/publik/routes.ts"
import { PenerimaService } from "./modul/penerima/service.ts"
import { SesiRepo } from "./modul/sesi/repo.ts"
import { mountSesi, pembacaSesi } from "./modul/sesi/routes.ts"
import { SesiService } from "./modul/sesi/service.ts"
import { nikCrypto } from "./core/nikcrypto.ts"
import { mountOcr } from "./ocr.ts"

// Selama sandi sementara belum diganti, hanya ini yang boleh dipanggil.
const BOLEH_GANTI_SANDI = new Set(["/api/bootstrap", "/api/login", "/api/logout", "/api/sandi"])

export type AppOptions = {
  nikKey: string
  geoIndexPath?: URL
  /** Kunci Claude untuk OCR cadangan. Kosong = fitur mati. */
  anthropicKey?: string
  ocrModel?: string
  fetch?: typeof fetch
  /** Pembaca foto untuk antrean KTP. Bawaan: tesseract.js di server (data bahasa di folder data/tessdata). */
  mesinKtp?: Mesin
}

export function createApp(db: Db, { nikKey, geoIndexPath = new URL("../public/geo/desa-index.json", import.meta.url), anthropicKey, ocrModel = "claude-sonnet-5-5", fetch: doFetch = fetch, mesinKtp }: AppOptions) {
  const desaList = JSON.parse(readFileSync(geoIndexPath, "utf8")) as { code: string; name: string; kec: string; kecName: string; kab: string; kabName: string }[]
  const desa = new Map<string, DesaInfo>(desaList.map((d) => [d.code, { kec: d.kec, kab: d.kab, name: d.name, kecName: d.kecName, kabName: d.kabName }]))
  const app = new Hono()
  const audit = makeAudit(db.orm)
  const nik = nikCrypto(nikKey)
  const sesi = new SesiService(new SesiRepo(db.orm, nik))
  const actor = pembacaSesi(sesi)
  const fitur = new FiturService(new FiturRepo(db.orm))
  const penerima = new PenerimaService(new PenerimaRepo(db.orm, nik), nik, desa, fitur)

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
    if (me?.must_change && !BOLEH_GANTI_SANDI.has(c.req.path) && !c.req.path.startsWith("/api/publik/")) return c.json({ error: "Ganti kata sandi Anda dulu sebelum melanjutkan.", kode: "ganti-sandi" }, 403)
    if (me?.role === "pimpinan" && !bolehPimpinan(c.req.path)) return c.json({ error: "Akun pimpinan hanya untuk laporan." }, 403)
    await next()
  })

  // Hitungan relawan per desa/SLS untuk warna peta, tanpa data pribadi. Yang sudah masuk: dalam wilayahnya. Pengunjung: hanya bila fitur `publik_peta` menyala.
  app.get("/api/bootstrap", async (c) => {
    const me = await actor(c)
    const petaPublik = !me && (await fitur.aktif("publik_peta"))
    const hitung = me || petaPublik ? await penerima.orangPerWilayah(me) : { orang: {}, sls: {} }
    return c.json({ user: me, ...hitung, fitur: me ? await fitur.status() : { halaman_publik: await fitur.aktif("halaman_publik"), publik_peta: petaPublik, hubungi_admin: await fitur.aktif("hubungi_admin") } })
  })
  mountSesi(app, { svc: sesi, actor, audit })

  // Galat tak terduga: jawaban umum, log hanya nama galat (pesan/SQL bisa memuat data pribadi).
  app.onError((e, c) => {
    console.error("galat server:", e.name)
    return c.json({ error: "Terjadi kesalahan di server. Coba lagi." }, 500)
  })

  mountPublik(app, { db, desa, fitur, nik, actor, audit })
  mountAntreanKtp(app, { db, actor, nik, audit, fitur, mesin: mesinKtp ?? mesinTesseract(fileURLToPath(new URL("../data/tessdata", import.meta.url))) })
  mountLaporan(app, { db, desa, actor, fitur })
  mountPenerima(app, { svc: penerima, actor, audit })
  // Sekali saat server mulai lalu tiap hari; tidak berbuat apa-apa selama fiturnya mati. unref: tidak menahan proses tetap hidup.
  const bersihkan = () => penerima.bersihkanSampah((id, d) => audit(null, { id: "", nama: "sistem", role: "" }, "penerima.hapus-otomatis", { jenis: "penerima", id, wilayah: d })).catch((e) => console.error("hapus otomatis:", (e as Error).name))
  setTimeout(bersihkan, 60_000).unref()
  setInterval(bersihkan, 86_400_000).unref()
  mountBerkas(app, { db, actor, nik, audit })
  mountEkspor(app, { db, actor, nik, audit, desa, fitur })
  mountKunjungan(app, { db, actor, desa, audit, nik })
  mountOcr(app, { actor, apiKey: anthropicKey, model: ocrModel, fetch: doFetch, aktif: () => fitur.aktif("scan_ktp") })
  mountAkun(app, { db, actor, desa, audit, nik })
  mountLog(app, { db, actor })
  mountFitur(app, { svc: fitur, actor, audit })
  return app
}
