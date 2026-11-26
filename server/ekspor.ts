import { randomBytes } from "node:crypto"
import type { Context, Hono } from "hono"
import { toJenis, type Jenis } from "../shared/penerima.ts"
import { can, canManage, type User } from "../shared/perm.ts"
import type { Audit } from "./audit.ts"
import type { Db, Row } from "./db.ts"
import { scopeSql, type DesaInfo } from "./penerima.ts"
import type { NikCrypto } from "./nikcrypto.ts"
import { toUser } from "./users.ts"

type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; nik: NikCrypto; audit: Audit; desa: Map<string, DesaInfo> }

const BATAS_BIASA = 5000
const BATAS_SUPER = 50_000
const BERLAKU_MS = 24 * 3600_000
const MAKS_UNDUH = 2
const MAKS_PER_HARI = 5

const KOLOM_DASAR = ["Nama", "Jenis kelamin", "Desa/kelurahan", "Kecamatan", "Kabupaten/kota", "Sekolah", "Jenjang", "Program", "Tahun", "Status", "Kelengkapan (%)"]
const KOLOM_PII = ["NIK", "No. KK", "Tanggal lahir", "No. HP", "Alamat", "RT", "RW", "Nama wali", "HP wali"]

/**
 * Ekspor terkendali. Superadmin langsung (alasan tercatat); lainnya mengajukan dan disetujui atasan yang mencakup wilayahnya.
 * Data pribadi (NIK, KK, HP, alamat, tanggal lahir) hanya bila diizinkan; bila tidak, kolom itu dibuang dan nama tetap utuh.
 * Setujui = berlaku 24 jam, maksimal 2 kali unduh; setiap pembuatan, persetujuan, dan unduhan masuk log audit.
 */
export function mountEkspor(app: Hono, { db, actor, nik, audit, desa }: Deps) {
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 | 409 | 429 = 400) => c.json({ error, ...(status === 429 ? { kode: "batas" } : {}) }, status)
  const nomor = () => `EK-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`

  async function bangun(pemohon: Pick<User, "role" | "scope">, jenis: Jenis, pii: boolean) {
    const [sc, sp] = scopeSql(pemohon as User)
    const rows = await db.all(`SELECT * FROM penerima WHERE ${sc} AND jenis = ? AND deleted_at = '' ORDER BY nama`, [...sp, jenis])
    const kolom = [...KOLOM_DASAR.filter((k) => jenis === "beasiswa" || !["Sekolah", "Jenjang", "Program", "Tahun", "Status"].includes(k)), ...(pii ? KOLOM_PII.filter((k) => jenis === "beasiswa" || !["Nama wali", "HP wali"].includes(k)) : [])]
    const out = rows.map((r: Row) => {
      const d = desa.get(r.desa)
      const v: Record<string, string | number> = {
        Nama: r.nama, "Jenis kelamin": r.jk === "L" ? "Laki-laki" : "Perempuan", "Desa/kelurahan": d?.name ?? r.desa, Kecamatan: d?.kecName ?? "", "Kabupaten/kota": d?.kabName ?? "",
        Sekolah: r.sekolah, Jenjang: r.jenjang, Program: r.program, Tahun: r.tahun ?? "", Status: r.status, "Kelengkapan (%)": Number(r.lengkap),
        NIK: pii ? nik.decrypt(r.nik_enc) : r.nik_mask, "No. KK": r.kk_enc ? nik.decrypt(r.kk_enc) : "", "Tanggal lahir": r.tgl_lahir, "No. HP": r.hp, Alamat: r.alamat, RT: r.rt, RW: r.rw, "Nama wali": r.wali, "HP wali": r.hp_wali,
      }
      return kolom.map((k) => v[k] ?? "")
    })
    return { kolom, rows: out }
  }
  const hitung = async (pemohon: Pick<User, "role" | "scope">, jenis: Jenis) => {
    const [sc, sp] = scopeSql(pemohon as User)
    return Number((await db.all(`SELECT COUNT(*) AS n FROM penerima WHERE ${sc} AND jenis = ? AND deleted_at = ''`, [...sp, jenis]))[0].n)
  }
  const ringkas = (r: Row) => ({ id: r.id, nomor: r.nomor, pemohon: r.pemohon_nama, role: r.pemohon_role, jenis: r.jenis, pii: !!r.pii, alasan: r.alasan, status: r.status, catatan: r.catatan, penyetuju: r.penyetuju_nama, dibuat: r.dibuat, diputuskan: r.diputuskan, kedaluwarsa: r.kedaluwarsa, unduhan: Number(r.unduhan), baris: Number(r.baris) })
  const pemohonOf = (r: Row) => ({ id: r.pemohon_id, role: r.pemohon_role, scope: JSON.parse(r.wilayah) as string[] })
  const bolehPutus = (me: User, r: Row) => can(me, "ekspor.setujui") && canManage(me, pemohonOf(r))

  /** Hitung jumlah baris untuk form (agar pemohon tahu sebelum mengajukan). */
  app.get("/api/ekspor/hitung", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const jenis = toJenis(c.req.query("jenis")) ?? "pendukung"
    return c.json({ baris: await hitung(me, jenis), batas: can(me, "ekspor.langsung") ? BATAS_SUPER : BATAS_BIASA })
  })

  app.post("/api/ekspor", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const b = await c.req.json().catch(() => ({}))
    const jenis = toJenis(b?.jenis) ?? "pendukung"
    const alasan = typeof b?.alasan === "string" ? b.alasan.trim() : ""
    const pii = b?.pii === true
    if (alasan.length < 10 || alasan.length > 255) return bad(c, "Tulis alasan unduhan (10–255 karakter).")
    const langsung = can(me, "ekspor.langsung")
    if (!langsung && !can(me, "ekspor.ajukan")) return bad(c, "Akun Anda tidak boleh mengunduh data.", 403)
    const sehari = new Date(Date.now() - 86_400_000).toISOString()
    if (Number((await db.all("SELECT COUNT(*) AS n FROM ekspor WHERE pemohon_id = ? AND dibuat > ?", [me.id, sehari]))[0].n) >= MAKS_PER_HARI) return bad(c, `Batas ${MAKS_PER_HARI} ekspor per hari tercapai.`, 429)
    const baris = await hitung(me, jenis)
    if (baris === 0) return bad(c, "Tidak ada data di wilayah Anda untuk diekspor.")
    if (baris > (langsung ? BATAS_SUPER : BATAS_BIASA)) return bad(c, `Terlalu banyak baris (${baris}). Maksimal ${langsung ? BATAS_SUPER : BATAS_BIASA} per ekspor.`)
    const id = `e${Date.now().toString(36)}${randomBytes(3).toString("hex")}`
    const now = new Date().toISOString()
    const base = [id, nomor(), me.id, me.nama, me.role, JSON.stringify(me.scope), jenis, pii ? 1 : 0, alasan, baris, now]
    if (langsung) {
      await db.run("INSERT INTO ekspor (id, nomor, pemohon_id, pemohon_nama, pemohon_role, wilayah, jenis, pii, alasan, baris, dibuat, status, penyetuju_nama, diputuskan, kedaluwarsa, unduhan, catatan) VALUES (?,?,?,?,?,?,?,?,?,?,?,'langsung',?,?,?,1,'')", [...base, me.nama, now, now])
      await audit(c, me, "ekspor.unduh", { jenis: "ekspor", id, wilayah: me.scope[0] ?? "", detail: { jenis, baris, pii, langsung: true } })
      const d = await bangun(me, jenis, pii)
      return c.json({ error: null, langsung: true, ...d, info: { nomor: base[1], pemohon: me.nama, waktu: now, alasan, pii } })
    }
    await db.run("INSERT INTO ekspor (id, nomor, pemohon_id, pemohon_nama, pemohon_role, wilayah, jenis, pii, alasan, baris, dibuat, status, penyetuju_nama, diputuskan, kedaluwarsa, unduhan, catatan) VALUES (?,?,?,?,?,?,?,?,?,?,?,'menunggu','','','',0,'')", base)
    await audit(c, me, "ekspor.ajukan", { jenis: "ekspor", id, wilayah: me.scope[0] ?? "", detail: { jenis, baris, pii } })
    return c.json({ error: null, langsung: false, id })
  })

  /** Permintaan: milik saya, dan (bila berwenang) yang bisa saya putuskan. */
  app.get("/api/ekspor", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const all = await db.all("SELECT * FROM ekspor ORDER BY dibuat DESC LIMIT 300")
    const saya = all.filter((r) => r.pemohon_id === me.id)
    const putus = all.filter((r) => r.pemohon_id !== me.id && bolehPutus(me, r) && r.status !== "langsung")
    return c.json({ saya: saya.map(ringkas), putus: putus.map(ringkas) })
  })

  app.post("/api/ekspor/:id/setujui", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT * FROM ekspor WHERE id = ?", [c.req.param("id")]))[0]
    if (!r || !bolehPutus(me, r)) return bad(c, "Permintaan tidak ditemukan.", 404)
    if (r.status !== "menunggu") return bad(c, "Permintaan ini sudah diputuskan.", 409)
    const b = await c.req.json().catch(() => ({}))
    const pii = !!r.pii && b?.pii !== false // penyetuju boleh mencabut kolom data pribadi
    const now = Date.now()
    await db.run("UPDATE ekspor SET status = 'disetujui', pii = ?, penyetuju_nama = ?, diputuskan = ?, kedaluwarsa = ? WHERE id = ?", [pii ? 1 : 0, me.nama, new Date(now).toISOString(), new Date(now + BERLAKU_MS).toISOString(), r.id])
    await audit(c, me, "ekspor.setujui", { jenis: "ekspor", id: r.id, wilayah: JSON.parse(r.wilayah)[0] ?? "", detail: { pii } })
    return c.json({ error: null })
  })
  app.post("/api/ekspor/:id/tolak", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT * FROM ekspor WHERE id = ?", [c.req.param("id")]))[0]
    if (!r || !bolehPutus(me, r)) return bad(c, "Permintaan tidak ditemukan.", 404)
    if (r.status !== "menunggu") return bad(c, "Permintaan ini sudah diputuskan.", 409)
    const b = await c.req.json().catch(() => ({}))
    const catatan = typeof b?.catatan === "string" ? b.catatan.trim().slice(0, 255) : ""
    if (catatan.length < 3) return bad(c, "Tulis alasan penolakan.")
    await db.run("UPDATE ekspor SET status = 'ditolak', catatan = ?, penyetuju_nama = ?, diputuskan = ? WHERE id = ?", [catatan, me.nama, new Date().toISOString(), r.id])
    await audit(c, me, "ekspor.tolak", { jenis: "ekspor", id: r.id, wilayah: JSON.parse(r.wilayah)[0] ?? "" })
    return c.json({ error: null })
  })

  /** Unduh data permintaan yang disetujui: hanya pemohon, dalam 24 jam, maksimal 2 kali. Data dibangun saat diunduh (selalu terbaru). */
  app.get("/api/ekspor/:id/data", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = (await db.all("SELECT * FROM ekspor WHERE id = ?", [c.req.param("id")]))[0]
    if (!r || r.pemohon_id !== me.id) return bad(c, "Permintaan tidak ditemukan.", 404)
    if (r.status !== "disetujui") return bad(c, r.status === "menunggu" ? "Permintaan belum disetujui." : "Permintaan ini tidak bisa diunduh.", 403)
    if (new Date(r.kedaluwarsa).getTime() < Date.now()) {
      await db.run("UPDATE ekspor SET status = 'kedaluwarsa' WHERE id = ?", [r.id])
      return bad(c, "Masa berlaku unduhan (24 jam) sudah habis. Ajukan lagi.", 403)
    }
    if (Number(r.unduhan) >= MAKS_UNDUH) return bad(c, `Batas ${MAKS_UNDUH} kali unduh tercapai. Ajukan lagi.`, 403)
    const pemohon = toUser((await db.all("SELECT * FROM users WHERE id = ?", [me.id]))[0])
    const d = await bangun({ role: pemohon.role, scope: JSON.parse(r.wilayah) }, r.jenis, !!r.pii)
    await db.run("UPDATE ekspor SET unduhan = unduhan + 1 WHERE id = ?", [r.id])
    await audit(c, me, "ekspor.unduh", { jenis: "ekspor", id: r.id, wilayah: JSON.parse(r.wilayah)[0] ?? "", detail: { jenis: r.jenis, baris: d.rows.length, pii: !!r.pii } })
    return c.json({ error: null, ...d, info: { nomor: r.nomor, pemohon: me.nama, waktu: new Date().toISOString(), alasan: r.alasan, pii: !!r.pii } })
  })
}
