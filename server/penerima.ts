import { createHash } from "node:crypto"
import type { Context, Hono } from "hono"
import { FIELD_KEYS } from "../shared/impor.ts"
import { inNtb } from "../shared/kunjungan.ts"
import { maskNik, parseNik } from "../shared/nik.ts"
import { JENJANG, KONDISI, STATUS, kelengkapan, maskHp, normalizeHp, normalizeKk, normalizeSosmed, normalizeTanggal, toJenis, type Jenis, type Penerima, type SosmedKind } from "../shared/penerima.ts"
import { can, inScope, type User } from "../shared/perm.ts"
import type { Audit } from "./audit.ts"
import type { Db, Row } from "./db.ts"
import { newId } from "./id.ts"
import type { NikCrypto } from "./nikcrypto.ts"

export type DesaInfo = { kec: string; kab: string; name: string; kecName: string; kabName: string }
type Deps = { db: Db; actor: (c: Context) => Promise<User | null>; desa: Map<string, DesaInfo>; nik: NikCrypto; audit: Audit }

const PAGE = 40
const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
const MAX: Record<string, [number, string]> = {
  nama: [120, "Nama"], alamat: [255, "Alamat"], sekolah: [120, "Sekolah"], kelas: [20, "Kelas"], program: [80, "Program"], wali: [120, "Nama wali"], catatan: [1000, "Catatan"],
  tempat: [80, "Tempat lahir"], dusun: [80, "Dusun"], email: [120, "Email"], nisn: [20, "NISN/NIM"], jurusan: [80, "Jurusan"], alasan: [255, "Alasan status"],
  hubungan: [40, "Hubungan wali"], kerjaWali: [80, "Pekerjaan wali"],
}

function isUniqueConstraintError(error: unknown) {
  if (!(error instanceof Error)) return false
  const dbError = error as Error & { code?: unknown; errno?: unknown; errcode?: unknown }
  return dbError.code === "ER_DUP_ENTRY" || dbError.errno === 1062 || dbError.errcode === 1555 || dbError.errcode === 2067
}

// Kolom yang dicatat di riwayat. Yang berisi data pribadi (HP, email, koordinat) hanya dicatat "diubah", tanpa nilainya.
const RIWAYAT: [col: string, sensitif: boolean][] = [
  ["nama", false], ["alamat", false], ["rt", false], ["rw", false], ["dusun", false], ["desa", false], ["sekolah", false], ["jenjang", false], ["kelas", false], ["program", false],
  ["tahun", false], ["status", false], ["wali", false], ["catatan", false], ["tempat", false], ["nisn", false], ["jurusan", false], ["nominal", false], ["mulai", false], ["selesai", false],
  ["alasan", false], ["hubungan", false], ["kerja_wali", false], ["kondisi", false], ["lat", true], ["lng", true], ["hp", true], ["hp_wali", true], ["email", true], ["kk_mask", true], ["nik_mask", true],
]

const lengkapOf = (r: Row, jenis: Jenis) =>
  kelengkapan({ kk: r.kk_enc, tempat: r.tempat, alamat: r.alamat, rt: r.rt, rw: r.rw, hp: r.hp, sekolah: r.sekolah, jenjang: r.jenjang, kelas: r.kelas, program: r.program, tahun: r.tahun, wali: r.wali, hpWali: r.hp_wali }, jenis)

/** `luar`: data milik wilayah lain yang diunggah pengguna ini; ditampilkan merah, baca-saja, tidak dihitung sebagai pekerjaannya. */
const toPenerima = (r: Row, me: User): Penerima => {
  const lk = lengkapOf(r, r.jenis)
  const lihatHp = can(me, "nik.buka") // peran tanpa hak ini hanya melihat nomor tersamar
  return {
    id: r.id, nik: r.nik_mask, nama: r.nama, jk: r.jk, lahir: r.tgl_lahir, alamat: r.alamat, rt: r.rt, rw: r.rw,
    desa: r.desa, kec: r.kec, kab: r.kab, sekolah: r.sekolah, jenjang: r.jenjang, kelas: r.kelas, program: r.program,
    tahun: r.tahun, status: r.status, hp: lihatHp ? r.hp : maskHp(r.hp), wali: r.wali, sosmed: JSON.parse(r.sosmed), catatan: r.catatan,
    sumber: r.sumber, verifikasi: "ok", oleh: r.dibuat_nama, diubah: r.updated_at, luar: !inScope(me, r.desa), jenis: r.jenis,
    kk: r.kk_mask, tempat: r.tempat, dusun: r.dusun, email: lihatHp ? r.email : "", nisn: r.nisn, jurusan: r.jurusan,
    nominal: r.nominal === null ? null : Number(r.nominal), mulai: r.mulai, selesai: r.selesai, alasan: r.alasan, hubungan: r.hubungan,
    hpWali: lihatHp ? r.hp_wali : maskHp(r.hp_wali), kerjaWali: r.kerja_wali, kondisi: r.kondisi ? r.kondisi.split(",") : [],
    lat: r.lat === null ? null : Number(r.lat), lng: r.lng === null ? null : Number(r.lng), lengkap: lk.persen, kurang: lk.kurang, foto: r.foto_id ?? "", terhapus: !!r.deleted_at, masuk: inScope(me, r.desa) && r.dibuat_oleh !== me.id && !!r.asal && !r.asal.split(",").some((a: string) => inScope(me, a)),
  }
}

/** Baris dalam wilayah `me`. Wilayah = awalan kode untuk semua tingkat (kabupaten, kecamatan, desa). */
export function scopeSql(me: User, col = "desa"): [string, unknown[]] {
  if (me.role === "superadmin") return ["1=1", []]
  if (me.scope.length === 0) return ["1=0", []]
  return [`(${me.scope.map(() => `${col} LIKE ?`).join(" OR ")})`, me.scope.map((k) => k + "%")]
}

export function mountPenerima(app: Hono, { db, actor, desa, nik, audit }: Deps) {
  const bad = (c: Context, error: string, status: 400 | 401 | 403 | 404 | 409 | 429 = 400, extra: object = {}) => c.json({ error, ...extra }, status)
  /** Hash NIK per jenis: satu orang boleh tercatat sebagai beasiswa dan pendukung/relawan, tapi tidak dobel dalam satu jenis. Beasiswa memakai hash lama (data lama tetap cocok). */
  const hashFor = (n: string, jenis: Jenis) => nik.hash(jenis === "beasiswa" ? n : `${n}:${jenis}`)
  // Relawan = pendukung. Baris lama berjenis "relawan" dipindah ke pendukung (hash NIK dihitung ulang); bila orangnya sudah ada sebagai pendukung, duplikatnya masuk Sampah.
  void (async () => {
    for (const r of await db.all("SELECT id, nik_enc FROM penerima WHERE jenis = 'relawan'")) {
      const h = hashFor(nik.decrypt(r.nik_enc), "pendukung")
      if ((await db.all("SELECT id FROM penerima WHERE nik_hash = ?", [h])).length) await db.run("UPDATE penerima SET jenis = 'pendukung', deleted_at = ?, deleted_by = 'sistem' WHERE id = ?", [new Date().toISOString(), r.id])
      else await db.run("UPDATE penerima SET jenis = 'pendukung', nik_hash = ? WHERE id = ?", [h, r.id])
    }
  })().catch(() => console.error("galat server: normalisasi relawan"))
  const find = async (id: string) => (await db.all("SELECT *, (SELECT b.id FROM berkas b WHERE b.penerima_id = penerima.id AND b.jenis = 'profil' LIMIT 1) AS foto_id FROM penerima WHERE id = ?", [id]))[0] as Row | undefined
  /** Hapus/pulihkan: berizin `hapus`, dalam wilayah; Koordinator Kecamatan hanya data buatannya sendiri. */
  const bolehHapus = (me: User, r: Row) => can(me, "hapus") && inScope(me, r.desa) && (me.role !== "koor_kec" || r.dibuat_oleh === me.id)

  // Validasi + normalisasi di server; input klien tidak dipercaya.
  function clean(b: Record<string, any>) {
    const t = (k: string) => (typeof b[k] === "string" ? b[k].trim() : "")
    const info = parseNik(t("nik"))
    if (!info.ok) return { error: info.error }
    const jenis: Jenis = toJenis(b.jenis) ?? "beasiswa"
    // Isian sekolah/program/wali hanya untuk beasiswa; untuk pendukung/relawan dikosongkan.
    if (jenis !== "beasiswa")
      for (const k of ["sekolah", "jenjang", "kelas", "program", "tahun", "status", "wali", "nisn", "jurusan", "nominal", "mulai", "selesai", "alasan", "hubungan", "hpWali", "kerjaWali", "kondisi"])
        b = { ...b, [k]: k === "status" ? "aktif" : k === "kondisi" ? [] : "" }
    for (const [k, [max, label]] of Object.entries(MAX)) if (t(k).length > max) return { error: `${label} terlalu panjang (maks. ${max} karakter).` }
    if (!t("nama")) return { error: "Nama wajib diisi." }
    if (!/^\d{0,3}$/.test(t("rt")) || !/^\d{0,3}$/.test(t("rw"))) return { error: "RT/RW hanya angka (maks. 3 digit)." }
    if (!desa.has(t("desa"))) return { error: "Pilih desa/kelurahan." }
    if (t("jenjang") && !(JENJANG as readonly string[]).includes(t("jenjang"))) return { error: "Jenjang tidak dikenal." }
    const status = t("status") || "aktif"
    if (!(STATUS as readonly string[]).includes(status)) return { error: "Status tidak dikenal." }
    const tahun = b.tahun === null || b.tahun === undefined || b.tahun === "" ? null : Number(b.tahun)
    if (tahun !== null && !(Number.isInteger(tahun) && tahun >= 2000 && tahun <= 2100)) return { error: "Tahun tidak valid." }
    const hp = normalizeHp(t("hp"))
    if ("error" in hp) return hp
    const hpWali = normalizeHp(t("hpWali"))
    if ("error" in hpWali) return { error: "Nomor HP wali tidak valid (contoh 081234567890)." }
    if (t("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t("email"))) return { error: "Email tidak valid." }
    if (t("nisn") && !/^[0-9A-Za-z.-]{1,20}$/.test(t("nisn"))) return { error: "NISN/NIM hanya huruf, angka, titik, strip." }
    const nominal = b.nominal === null || b.nominal === undefined || b.nominal === "" ? null : Number(b.nominal)
    if (nominal !== null && !(Number.isInteger(nominal) && nominal >= 0 && nominal <= 1e10)) return { error: "Nominal harus bilangan bulat rupiah (0 atau lebih)." }
    const mulai = normalizeTanggal(t("mulai"))
    const selesai = normalizeTanggal(t("selesai"))
    if ("error" in mulai || "error" in selesai) return { error: "Tanggal periode tidak valid." }
    if (mulai.tgl && selesai.tgl && mulai.tgl > selesai.tgl) return { error: "Periode selesai tidak boleh sebelum mulai." }
    const kondisi: string[] = Array.isArray(b.kondisi) ? [...new Set<string>(b.kondisi.filter((x: unknown): x is string => (KONDISI as readonly unknown[]).includes(x)))] : []
    const geo = b.lat === null || b.lat === undefined || b.lat === "" ? null : [Number(b.lat), Number(b.lng)]
    if (geo && !(Number.isFinite(geo[0]) && Number.isFinite(geo[1]) && inNtb(geo[0], geo[1]))) return { error: "Koordinat rumah harus berada di wilayah NTB." }
    let kk: string | undefined
    if (typeof b.kk === "string" && b.kk.trim()) {
      const n = normalizeKk(b.kk)
      if ("error" in n) return n
      kk = n.kk
    }
    const sosmed: Partial<Record<SosmedKind, string>> = {}
    for (const k of SOSMED) {
      const n = normalizeSosmed(k, typeof b.sosmed?.[k] === "string" ? b.sosmed[k] : "")
      if ("error" in n) return n
      if (n.url) sosmed[k] = n.url
    }
    return {
      v: {
        info, jenis, nama: t("nama"), alamat: t("alamat"), rt: t("rt"), rw: t("rw"), desa: t("desa"), sekolah: t("sekolah"),
        jenjang: t("jenjang"), kelas: t("kelas"), program: t("program"), tahun, status, hp: hp.hp, wali: t("wali"), sosmed, catatan: t("catatan"),
        tempat: t("tempat"), dusun: t("dusun"), email: t("email"), nisn: t("nisn"), jurusan: t("jurusan"), nominal, mulai: mulai.tgl, selesai: selesai.tgl,
        alasan: t("alasan"), hubungan: t("hubungan"), hpWali: hpWali.hp, kerjaWali: t("kerjaWali"), kondisi, geo, kk,
        sumber: ["manual", "scan", "excel"].includes(b.sumber) ? (b.sumber as string) : "manual",
      },
    }
  }

  type Done = { id: string; pending: boolean; desa: string; baru: boolean; jenis: Jenis } | { error: string; status: 400 | 403 | 404 | 409; extra?: object }
  /** Simpan satu data (baru bila `id` kosong). `dry`: jalankan semua pemeriksaan tanpa menulis (pratinjau impor). `cekMirip`: tolak sementara bila ada orang bernama dan bertanggal lahir sama. */
  async function persist(me: User, b: Record<string, any>, id?: string, dry = false, cekMirip = false): Promise<Done> {
    if (!can(me, "tulis")) return { error: "Akun Anda tidak boleh mengubah data.", status: 403 }
    let old: Row | undefined
    if (id) {
      old = await find(id)
      if (!old || !inScope(me, old.desa) || old.deleted_at) return { error: "Data tidak ditemukan.", status: 404 }
      b = { ...b, jenis: old.jenis } // jenis tidak bisa diubah setelah dibuat
      if (b.nik === undefined) b = { ...b, nik: nik.decrypt(old.nik_enc) } // ubah tanpa membuka NIK: NIK lama dipakai apa adanya (tak pernah keluar dari server)
    }
    const cleaned = clean(b)
    if ("error" in cleaned) return { error: cleaned.error, status: 400 }
    const r = cleaned.v

    const hash = hashFor(r.info.nik, r.jenis)
    const dup = (await db.all("SELECT id, desa, nama, deleted_at FROM penerima WHERE nik_hash = ?", [hash]))[0]
    const duplicateResult = (row: Row) => {
      const own = inScope(me, row.desa)
      const msg = !own ? "NIK ini sudah terdata di wilayah lain." : row.deleted_at ? `NIK ini ada di Sampah atas nama ${row.nama}. Pulihkan dari Sampah.` : `NIK ini sudah terdata atas nama ${row.nama}.`
      return { error: msg, status: 409 as const, extra: own ? { id: row.id, sampah: !!row.deleted_at } : {} }
    }
    if (dup && dup.id !== id) return duplicateResult(dup)
    if (cekMirip && !b.abaikanMirip) {
      const m = (await db.all("SELECT id, desa, nama FROM penerima WHERE jenis = ? AND tgl_lahir = ? AND LOWER(nama) = ? AND deleted_at = '' AND id <> ?", [r.jenis, r.info.lahir, r.nama.toLowerCase(), id ?? ""]))[0]
      if (m) {
        const own = inScope(me, m.desa)
        return { error: own ? `Sudah ada ${m.nama} dengan tanggal lahir yang sama. Pastikan ini orang yang berbeda.` : "Sudah ada orang bernama dan bertanggal lahir sama di wilayah lain. Pastikan ini orang yang berbeda.", status: 409, extra: { mirip: true, ...(own ? { id: m.id } : {}) } }
      }
    }

    // Wilayah ditentukan dari KTP (desa yang dipilih), bukan dari akun. Di luar wilayah pengguna: tetap tersimpan, masuk ke wilayah
    // yang sesuai dan langsung sah; bagi pengunggah ia tampil oranye dan tidak dihitung sebagai pekerjaannya.
    const luar = !inScope(me, r.desa) // tanpa verifikasi: tetap sah; hanya ditandai (oranye bagi pengunggah, biru bagi pemilik wilayah)
    const d = desa.get(r.desa)!
    const f: Record<string, unknown> = {
      nik_hash: hash, nik_enc: nik.encrypt(r.info.nik), nik_mask: maskNik(r.info.nik), nama: r.nama, jk: r.info.jk, tgl_lahir: r.info.lahir,
      alamat: r.alamat, rt: r.rt, rw: r.rw, desa: r.desa, kec: d.kec, kab: d.kab, sekolah: r.sekolah, jenjang: r.jenjang,
      kelas: r.kelas, program: r.program, tahun: r.tahun, status: r.status, hp: r.hp, wali: r.wali, sosmed: JSON.stringify(r.sosmed),
      catatan: r.catatan, verifikasi: "ok", catatan_verif: "", updated_at: new Date().toISOString(),
      kk_enc: r.kk ? nik.encrypt(r.kk) : (old?.kk_enc ?? ""), kk_mask: r.kk ? maskNik(r.kk) : (old?.kk_mask ?? ""),
      tempat: r.tempat, dusun: r.dusun, email: r.email, nisn: r.nisn, jurusan: r.jurusan, nominal: r.nominal,
      mulai: r.mulai, selesai: r.selesai, alasan: r.alasan, hubungan: r.hubungan, hp_wali: r.hpWali, kerja_wali: r.kerjaWali, kondisi: r.kondisi.join(","),
      lat: r.geo ? r.geo[0] : null, lng: r.geo ? r.geo[1] : null,
    }
    f.lengkap = lengkapOf(f as Row, r.jenis).persen
    const keys = Object.keys(f) // nama kolom dari kode, bukan dari input
    if (dry) return { id: "", pending: luar, desa: r.desa, baru: !old, jenis: r.jenis }
    try {
      if (old) {
        await db.run(`UPDATE penerima SET ${keys.map((k) => k + " = ?").join(", ")} WHERE id = ?`, [...Object.values(f), old.id])
        // Riwayat: kolom yang berubah (data pribadi hanya dicatat "diubah").
        for (const [col, sensitif] of RIWAYAT) {
          const [a, z] = [String(old[col] ?? ""), String(f[col] ?? "")]
          if (a === z) continue
          await db.run("INSERT INTO penerima_riwayat (id, penerima_id, ts, user_id, user_nama, kolom, lama, baru) VALUES (?,?,?,?,?,?,?,?)", [
            newId("h"), old.id, f.updated_at, me.id, me.nama, col.replace("_mask", ""), sensitif ? "" : a.slice(0, 250), sensitif ? "" : z.slice(0, 250),
          ])
        }
      } else {
        id = newId("p")
        const all = [...keys, "id", "jenis", "sumber", "dibuat_oleh", "dibuat_nama", "created_at", "asal"]
        await db.run(`INSERT INTO penerima (${all.join(", ")}) VALUES (${all.map(() => "?").join(", ")})`, [...Object.values(f), id, r.jenis, r.sumber, me.id, me.nama, f.updated_at, me.role === "superadmin" ? "" : me.scope.join(",").slice(0, 250)])
      }
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error
      const duplicate = (await db.all("SELECT id, desa, nama, deleted_at FROM penerima WHERE nik_hash = ?", [hash]))[0]
      if (duplicate && duplicate.id !== id) return duplicateResult(duplicate)
      throw error
    }
    return { id: id ?? old!.id, pending: luar, desa: r.desa, baru: !old, jenis: r.jenis }
  }

  async function save(c: Context, id?: string) {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const b = await c.req.json().catch(() => null)
    const r = await persist(me, b && typeof b === "object" ? b : {}, id, false, true)
    if ("error" in r) return bad(c, r.error, r.status, r.extra)
    await audit(c, me, r.baru ? "penerima.buat" : "penerima.ubah", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis, ...(r.pending ? { diteruskan: true } : {}) } })
    return c.json({ error: null, id: r.id, pending: r.pending })
  }

  /** Impor massal: dipanggil klien per paket ≤100 baris. `dry:true` hanya memeriksa (duplikat, wilayah, validasi) tanpa menyimpan. */
  app.post("/api/penerima/import", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const b = await c.req.json().catch(() => null)
    const rows: unknown[] = Array.isArray(b?.rows) ? b.rows : []
    if (!can(me, "tulis")) return bad(c, "Akun Anda tidak boleh mengubah data.", 403)
    if (rows.length === 0 || rows.length > 100) return bad(c, "Kirim 1–100 baris per permintaan.")
    const hasil = []
    for (const row of rows) {
      const sumber = row && typeof row === "object" && ["scan", "excel"].includes((row as { sumber?: string }).sumber ?? "") ? (row as { sumber: string }).sumber : "excel"
      const r = await persist(me, { ...(row && typeof row === "object" ? row : {}), sumber, jenis: b.jenis }, undefined, b.dry === true)
      hasil.push("error" in r ? { ok: false, error: r.error, duplikat: r.status === 409 } : { ok: true, pending: r.pending, id: r.id })
    }
    if (b.dry !== true) await audit(c, me, "impor.jalan", { jenis: "penerima", detail: { jenis: toJenis(b.jenis) ?? "beasiswa", baris: rows.length, masuk: hasil.filter((h) => h.ok).length, gagal: hasil.filter((h) => !h.ok).length } })
    return c.json({ error: null, hasil })
  })

  app.get("/api/penerima/cek-nik", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const n = (c.req.query("nik") ?? "").replace(/\s/g, "")
    if (!/^\d{16}$/.test(n)) return c.json({ ada: false })
    const jenis = toJenis(c.req.query("jenis")) ?? "beasiswa"
    const r = (await db.all("SELECT id, desa, nama, deleted_at FROM penerima WHERE nik_hash = ?", [hashFor(n, jenis)]))[0]
    if (!r) return c.json({ ada: false })
    return c.json(inScope(me, r.desa) ? { ada: true, id: r.id, nama: r.nama, sampah: !!r.deleted_at } : { ada: true })
  })

  app.get("/api/penerima", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const q = c.req.query()
    const [sc, sp] = scopeSql(me)
    const where = [`(${sc} OR dibuat_oleh = ?)`] // + yang diunggah sendiri walau di luar wilayah (tampil merah)
    const params: unknown[] = [...sp, me.id]
    if (q.luar === "1") (where.push(`NOT ${sc}`), params.push(...sp))
    where.push("jenis = ?")
    params.push(toJenis(q.jenis) ?? "beasiswa")
    // Sampah: hanya yang berizin `hapus`, dan hanya data dalam wilayahnya.
    if (q.sampah === "1") {
      if (!can(me, "hapus")) return bad(c, "Akun Anda tidak boleh melihat Sampah.", 403)
      where.push("deleted_at <> ''", sc)
      params.push(...sp)
    } else where.push("deleted_at = ''")
    if (q.kurang === "1") where.push("lengkap < 100")
    for (const k of ["kab", "kec", "desa", "jenjang", "status", "verifikasi"])
      if (q[k]) (where.push(`${k} = ?`), params.push(q[k]))
    const needle = (q.q ?? "").trim()
    if (/^\d{16}$/.test(needle)) (where.push("nik_hash = ?"), params.push(hashFor(needle, toJenis(q.jenis) ?? "beasiswa")))
    else if (needle) (where.push("(nama LIKE ? OR sekolah LIKE ?)"), params.push(`%${needle}%`, `%${needle}%`))
    const w = where.join(" AND ")
    const total = Number((await db.all(`SELECT COUNT(*) AS n FROM penerima WHERE ${w}`, params))[0].n)
    const offset = Math.max(0, Math.floor(Number(q.offset)) || 0)
    const limit = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || PAGE))
    const rows = await db.all(`SELECT *, (SELECT b.id FROM berkas b WHERE b.penerima_id = penerima.id AND b.jenis = 'profil' LIMIT 1) AS foto_id FROM penerima WHERE ${w} ORDER BY ${q.sampah === "1" ? "deleted_at" : "updated_at"} DESC, id LIMIT ${limit} OFFSET ${offset}`, params)
    return c.json({ total, rows: rows.map((r) => toPenerima(r, me)) })
  })

  app.get("/api/penerima/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || (!inScope(me, r.desa) && r.dibuat_oleh !== me.id)) return bad(c, "Data tidak ditemukan.", 404)
    return c.json({ ...toPenerima(r, me), nikBisaDibuka: can(me, "nik.buka") && inScope(me, r.desa) && (me.role !== "koor_desa" || r.dibuat_oleh === me.id) })
  })

  /** Tampilkan NIK utuh. Selalu tercatat (siapa, kapan, data mana); bila pencatatan gagal, NIK tidak dikeluarkan. Maks. 30/jam/pengguna. */
  app.post("/api/penerima/:id/nik", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || !inScope(me, r.desa)) return bad(c, "Data tidak ditemukan.", 404)
    if (!can(me, "nik.buka") || (me.role === "koor_desa" && r.dibuat_oleh !== me.id)) return bad(c, "Anda tidak berwenang menampilkan NIK ini.", 403)
    const sejam = new Date(Date.now() - 3600_000).toISOString()
    const n = Number((await db.all("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND aksi IN ('nik.buka', 'kk.buka') AND ts > ?", [me.id, sejam]))[0].n)
    if (n >= 30) return c.json({ error: "Batas 30 pembukaan NIK per jam tercapai. Coba lagi nanti." }, 429)
    await audit(c, me, "nik.buka", { jenis: "penerima", id: r.id, wilayah: r.desa })
    return c.json({ error: null, nik: nik.decrypt(r.nik_enc) })
  })

  /** Tampilkan No. KK utuh: aturan, batas, dan pencatatan sama dengan NIK. */
  app.post("/api/penerima/:id/kk", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || !inScope(me, r.desa)) return bad(c, "Data tidak ditemukan.", 404)
    if (!can(me, "nik.buka") || (me.role === "koor_desa" && r.dibuat_oleh !== me.id)) return bad(c, "Anda tidak berwenang menampilkan No. KK ini.", 403)
    if (!r.kk_enc) return bad(c, "No. KK belum diisi.", 404)
    const sejam = new Date(Date.now() - 3600_000).toISOString()
    const n = Number((await db.all("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ? AND aksi IN ('nik.buka', 'kk.buka') AND ts > ?", [me.id, sejam]))[0].n)
    if (n >= 30) return bad(c, "Batas 30 pembukaan NIK/KK per jam tercapai. Coba lagi nanti.", 429)
    await audit(c, me, "kk.buka", { jenis: "penerima", id: r.id, wilayah: r.desa })
    return c.json({ error: null, kk: nik.decrypt(r.kk_enc) })
  })

  /** Riwayat perubahan satu data (siapa mengubah apa; HP/email/koordinat/NIK/KK hanya "diubah"). */
  app.get("/api/penerima/:id/riwayat", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || !inScope(me, r.desa)) return bad(c, "Data tidak ditemukan.", 404)
    const rows = await db.all("SELECT ts, user_nama, kolom, lama, baru FROM penerima_riwayat WHERE penerima_id = ? ORDER BY ts DESC, id LIMIT 200", [r.id])
    return c.json({ rows: rows.map((x) => ({ ts: x.ts, oleh: x.user_nama, kolom: x.kolom, lama: x.lama, baru: x.baru })) })
  })

  /** Hapus ke Sampah (tidak hilang: bisa dipulihkan). Tidak dihitung di peta/ringkasan. */
  app.delete("/api/penerima/:id", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || r.deleted_at || !inScope(me, r.desa)) return bad(c, "Data tidak ditemukan.", 404)
    if (!bolehHapus(me, r)) return bad(c, "Anda tidak berwenang menghapus data ini.", 403)
    await db.run("UPDATE penerima SET deleted_at = ?, deleted_by = ? WHERE id = ?", [new Date().toISOString(), me.id, r.id])
    await audit(c, me, "penerima.hapus", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  })
  app.post("/api/penerima/:id/pulihkan", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const r = await find(c.req.param("id"))
    if (!r || !r.deleted_at || !inScope(me, r.desa)) return bad(c, "Data tidak ditemukan di Sampah.", 404)
    if (!bolehHapus(me, r)) return bad(c, "Anda tidak berwenang memulihkan data ini.", 403)
    await db.run("UPDATE penerima SET deleted_at = '', deleted_by = '' WHERE id = ?", [r.id])
    await audit(c, me, "penerima.pulihkan", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  })
  /** Hapus permanen dari Sampah: hanya Superadmin. Tidak bisa dibatalkan. */
  app.delete("/api/penerima/:id/permanen", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    if (me.role !== "superadmin") return bad(c, "Hanya Superadmin yang boleh menghapus permanen.", 403)
    const r = await find(c.req.param("id"))
    if (!r || !r.deleted_at) return bad(c, "Data tidak ditemukan di Sampah.", 404)
    await db.run("DELETE FROM penerima_riwayat WHERE penerima_id = ?", [r.id])
    await db.run("DELETE FROM kunjungan_penerima WHERE penerima_id = ?", [r.id])
    await db.run("DELETE FROM penerima WHERE id = ?", [r.id])
    await audit(c, me, "penerima.permanen", { jenis: "penerima", id: r.id, wilayah: r.desa, detail: { jenis: r.jenis } })
    return c.json({ error: null })
  })

  app.post("/api/penerima", (c) => save(c))
  app.put("/api/penerima/:id", (c) => save(c, c.req.param("id")))

  /** Ringkasan untuk Beranda: jumlah menurut jenjang dan status (dalam wilayah pengguna). */
  app.get("/api/ringkas/penerima", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const [sc0, sp0] = scopeSql(me)
    const jenis = toJenis(c.req.query("jenis")) ?? "beasiswa"
    const [sc, sp] = [`${sc0} AND jenis = ? AND deleted_at = ''`, [...sp0, jenis]]
    const group = async (col: string) => {
      const out: Record<string, number> = {}
      for (const r of await db.all(`SELECT ${col} AS k, COUNT(*) AS n FROM penerima WHERE ${sc} AND verifikasi = 'ok' GROUP BY ${col}`, sp)) out[r.k || "-"] = Number(r.n)
      return out
    }
    const [jenjang, status] = [await group("jenjang"), await group("status")]
    return c.json({ total: Object.values(status).reduce((a, b) => a + b, 0), perJenjang: jenjang, perStatus: status })
  })

  // Templat pemetaan kolom Excel: milik pembuatnya saja (tidak ada tabrakan nama antar petugas).
  app.get("/api/impor/format", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const rows = await db.all("SELECT id, nama, mapping FROM format_impor WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50", [me.id])
    return c.json({ templat: rows.map((r) => ({ id: r.id, nama: r.nama, mapping: JSON.parse(r.mapping) })) })
  })
  app.post("/api/impor/format", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const b = await c.req.json().catch(() => null)
    const nama = typeof b?.nama === "string" ? b.nama.trim() : ""
    const entries = b?.mapping && typeof b.mapping === "object" && !Array.isArray(b.mapping) ? Object.entries(b.mapping) : []
    if (!nama || nama.length > 80) return bad(c, "Nama templat wajib diisi (maks. 80 karakter).")
    if (entries.length === 0 || entries.length > 60 || !entries.every(([k, v]) => k.length <= 80 && (FIELD_KEYS as string[]).includes(v as string)))
      return bad(c, "Pemetaan tidak valid.")
    const id = createHash("sha256").update(`${me.id}:${nama.toLowerCase()}`).digest("hex").slice(0, 32)
    const n = Number((await db.all("SELECT COUNT(*) AS n FROM format_impor WHERE user_id = ? AND id <> ?", [me.id, id]))[0].n)
    if (n >= 50) return bad(c, "Terlalu banyak templat (maks. 50). Hapus yang lama dulu.")
    await db.run("REPLACE INTO format_impor (id, user_id, nama, mapping, updated_at) VALUES (?,?,?,?,?)", [id, me.id, nama, JSON.stringify(Object.fromEntries(entries)), new Date().toISOString()])
    return c.json({ error: null })
  })

  /** Statistik untuk grafik Beranda, dalam wilayah pengguna: sebaran umur dan jenis kelamin (dari NIK), per wilayah, dan input per hari (30 hari). */
  app.get("/api/statistik", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const jenis = toJenis(c.req.query("jenis")) ?? "pendukung"
    const [sc, sp] = scopeSql(me)
    const rows = await db.all(`SELECT tgl_lahir, jk, desa, rt, created_at FROM penerima WHERE ${sc} AND jenis = ? AND deleted_at = ''`, [...sp, jenis])
    const now = new Date()
    const umur = (iso: string) => {
      const [y, m, d] = iso.split("-").map(Number)
      return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0)
    }
    const BATAS: [string, number, number][] = [["< 17", 0, 16], ["17–25", 17, 25], ["26–35", 26, 35], ["36–45", 36, 45], ["46–55", 46, 55], ["56–65", 56, 65], ["> 65", 66, 200]]
    const perUmur = BATAS.map(([label, lo, hi]) => ({ label, n: rows.filter((r) => { const u = umur(r.tgl_lahir); return u >= lo && u <= hi }).length }))
    const jk = { L: rows.filter((r) => r.jk === "L").length, P: rows.filter((r) => r.jk === "P").length }
    // Tingkat pengelompokan menurut cakupan: provinsi/banyak kabupaten → kabupaten; kabupaten → kecamatan; kecamatan → desa; desa → RT.
    const minLen = me.scope.length ? Math.min(...me.scope.map((x) => x.length)) : 0
    const banyakKab = me.role === "superadmin" || new Set(me.scope.map((x) => x.slice(0, 6))).size > 1
    const tingkat = banyakKab ? "kab" : minLen <= 6 ? "kec" : minLen <= 9 ? "desa" : "rt"
    const grup = new Map<string, { nama: string; n: number }>()
    for (const r of rows) {
      const d = desa.get(r.desa)
      if (!d) continue
      const [kode, nama] = tingkat === "kab" ? [d.kab, d.kabName] : tingkat === "kec" ? [d.kec, d.kecName] : tingkat === "desa" ? [r.desa, d.name] : [r.desa + ":" + r.rt, r.rt ? `RT ${r.rt}` : "Tanpa RT"]
      const g = grup.get(kode) ?? { nama, n: 0 }
      g.n++
      grup.set(kode, g)
    }
    const perWilayah = [...grup.entries()].map(([kode, g]) => ({ kode, ...g })).sort((a, b) => b.n - a.n).slice(0, 30)
    const hari = new Map<string, number>()
    for (const r of rows) if (r.created_at) hari.set(r.created_at.slice(0, 10), (hari.get(r.created_at.slice(0, 10)) ?? 0) + 1)
    const perHari: { tgl: string; n: number }[] = []
    for (let i = 29; i >= 0; i--) {
      const t = new Date(now.getTime() - i * 86_400_000)
      const k = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`
      perHari.push({ tgl: k, n: hari.get(k) ?? 0 })
    }
    return c.json({ total: rows.length, tingkat, perWilayah, perUmur, jk, perHari })
  })

  // Master program beasiswa (Superadmin yang mengubah) dan saran nama sekolah dari data yang sudah ada.
  app.get("/api/program", async (c) => {
    if (!(await actor(c))) return bad(c, "Silakan masuk lagi.", 401)
    const rows = await db.all("SELECT * FROM program_beasiswa ORDER BY aktif DESC, tahun DESC, nama")
    return c.json({ rows: rows.map((r) => ({ id: r.id, nama: r.nama, tahun: r.tahun, nominal: r.nominal === null ? null : Number(r.nominal), kuota: r.kuota, aktif: !!r.aktif })) })
  })
  const programBody = async (c: Context) => {
    const b = await c.req.json().catch(() => null)
    const nama = typeof b?.nama === "string" ? b.nama.trim() : ""
    const angka = (v: unknown, max: number) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Number(v) : NaN)
    const [tahun, nominal, kuota] = [angka(b?.tahun, 2100), angka(b?.nominal, 1e10), angka(b?.kuota, 1e7)]
    if (!nama || nama.length > 80) return { error: "Nama program wajib diisi (maks. 80 karakter)." }
    if ([tahun, nominal, kuota].some((v) => Number.isNaN(v))) return { error: "Tahun, nominal, dan kuota harus bilangan bulat 0 atau lebih." }
    return { v: { nama, tahun, nominal, kuota, aktif: b?.aktif === false ? 0 : 1 } }
  }
  for (const [method, path] of [["post", "/api/program"], ["put", "/api/program/:id"]] as const)
    app[method](path, async (c) => {
      const me = await actor(c)
      if (!me) return bad(c, "Silakan masuk lagi.", 401)
      if (!can(me, "pengaturan")) return bad(c, "Hanya Superadmin yang boleh mengubah master program.", 403)
      const p = await programBody(c)
      if (!p.v) return bad(c, p.error ?? "Input tidak valid.")
      const id: string = method === "post" ? newId("g") : (c.req.param("id") as string)
      if (method === "put" && !(await db.all("SELECT id FROM program_beasiswa WHERE id = ?", [id])).length) return bad(c, "Program tidak ditemukan.", 404)
      await db.run("REPLACE INTO program_beasiswa (id, nama, tahun, nominal, kuota, aktif, updated_at) VALUES (?,?,?,?,?,?,?)", [id, p.v.nama, p.v.tahun, p.v.nominal, p.v.kuota, p.v.aktif, new Date().toISOString()])
      await audit(c, me, "pengaturan.program", { jenis: "program", id, wilayah: "" })
      return c.json({ error: null, id })
    })
  app.get("/api/sekolah", async (c) => {
    const me = await actor(c)
    if (!me) return bad(c, "Silakan masuk lagi.", 401)
    const [sc, sp] = scopeSql(me)
    const needle = (c.req.query("q") ?? "").trim()
    const rows = await db.all(`SELECT sekolah, COUNT(*) AS n FROM penerima WHERE ${sc} AND jenis = 'beasiswa' AND deleted_at = '' AND sekolah <> '' ${needle ? "AND sekolah LIKE ?" : ""} GROUP BY sekolah ORDER BY n DESC, sekolah LIMIT 20`, needle ? [...sp, `%${needle}%`] : sp)
    return c.json({ rows: rows.map((r) => r.sekolah as string) })
  })
}
