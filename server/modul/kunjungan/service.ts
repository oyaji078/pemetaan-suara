// Aturan dan izin kunjungan serta kontak wilayah. Tidak mengenal HTTP maupun database.
import { TUJUAN, inNtb, validTime, type Kontak, type Kunjungan, type Ringkas } from "../../../shared/kunjungan.ts"
import { maskHp, normalizeHp, normalizeSosmed, type SosmedKind } from "../../../shared/penerima.ts"
import { can, inScope, type User } from "../../../shared/perm.ts"
import { gagal, type Gagal } from "../../core/hasil.ts"
import { newId } from "../../id.ts"
import type { DesaInfo } from "../../core/wilayah.ts"
import type { BarisKontak, KunjunganRepo, SaringKontak, SaringKunjungan } from "./repo.ts"

const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]
const isDate = (s: string) => {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** Nomor HP utuh hanya untuk yang berhak menulis; Pengamat melihat nomor tersamar. */
const hpFor = (me: User, hp: string) => (can(me, "tulis") ? hp : maskHp(hp))
const toKontak = (r: BarisKontak, me: User): Kontak => ({ id: r.id, desa: r.desa, nama: r.nama, jabatan: r.jabatan, hp: hpFor(me, r.hp), sosmed: JSON.parse(r.sosmed), diubah: r.updatedAt })
const batas = (v: unknown, bawaan: number, maks: number) => Math.min(maks, Math.max(1, Math.floor(Number(v)) || bawaan))
const mulaiDari = (v: unknown) => Math.max(0, Math.floor(Number(v)) || 0)

export class KunjunganService {
  repo: KunjunganRepo
  desa: Map<string, DesaInfo>
  constructor(repo: KunjunganRepo, desa: Map<string, DesaInfo>) {
    this.repo = repo
    this.desa = desa
  }

  /** Kontak: nama wajib; hp dan tautan dinormalkan seperti data penerima. */
  private cleanKontak(b: Record<string, any>): { error: string } | { v: { nama: string; jabatan: string; hp: string; sosmed: string } } {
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

  // ---- kontak ----
  async daftarKontak(me: User, q: Record<string, string>) {
    const f: SaringKontak = { desa: q.desa, kab: q.kab, kec: q.kec, q: (q.q ?? "").trim() }
    const { total, rows } = await this.repo.daftarKontak(me, f, batas(q.limit, 25, 200), mulaiDari(q.offset))
    return { total, rows: rows.map((r) => toKontak(r, me)) }
  }

  async simpanKontak(me: User, body: Record<string, any>, id?: string): Promise<Gagal | { id: string }> {
    if (!can(me, "tulis")) return gagal("Akun Anda tidak boleh mengubah data.", 403)
    if (id) {
      const old = await this.repo.kontakById(id)
      if (!old || !inScope(me, old.desa)) return gagal("Kontak tidak ditemukan.", 404)
    }
    if (!this.desa.has(body.desa) || !inScope(me, body.desa)) return gagal("Pilih desa di wilayah Anda.", 403)
    const k = this.cleanKontak(body)
    if ("error" in k) return gagal(k.error)
    const isi = { desa: body.desa as string, ...k.v, updatedAt: new Date().toISOString() }
    if (id) {
      await this.repo.ubahKontak(id, isi)
      return { id }
    }
    const baru = newId("k")
    await this.repo.tambahKontak({ id: baru, dibuatOleh: me.id, ...isi })
    return { id: baru }
  }

  /** Hapus kontak: pembuatnya, atau yang berizin verifikasi, di wilayahnya. */
  async hapusKontak(me: User, id: string): Promise<Gagal | { id: string; desa: string }> {
    const r = await this.repo.kontakById(id)
    if (!r || !inScope(me, r.desa)) return gagal("Kontak tidak ditemukan.", 404)
    if (!can(me, "tulis") || !(can(me, "verifikasi") || r.dibuatOleh === me.id)) return gagal("Anda tidak berwenang menghapus kontak ini.", 403)
    await this.repo.hapusKontak(r.id)
    return { id: r.id, desa: r.desa }
  }

  // ---- kunjungan ----
  private clean(b: Record<string, any>) {
    const t = (k: string) => (typeof b[k] === "string" ? b[k].trim() : "")
    const today = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10) // besok: toleransi zona waktu
    if (!isDate(t("tanggal")) || t("tanggal") < "2020-01-01" || t("tanggal") > today) return { error: "Tanggal tidak valid." }
    if (!validTime(t("mulai"))) return { error: "Jam mulai tidak valid." }
    if (t("selesai") && (!validTime(t("selesai")) || t("selesai") < t("mulai"))) return { error: "Jam selesai harus sesudah jam mulai." }
    if (typeof b.lat !== "number" || typeof b.lng !== "number" || !Number.isFinite(b.lat) || !Number.isFinite(b.lng) || !inNtb(b.lat, b.lng)) return { error: "Lokasi tidak valid atau di luar Nusa Tenggara Barat." }
    if (!this.desa.has(t("desa"))) return { error: "Pilih desa/kelurahan." }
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

  /** `baca` dipanggil setelah izin dan kepemilikan lolos, supaya urutan kode status sama: 403/404 sebelum 400. */
  async simpan(me: User, baca: () => Promise<Record<string, any>>, id?: string): Promise<Gagal | { id: string; desa: string; baru: boolean }> {
    if (!can(me, "tulis")) return gagal("Akun Anda tidak boleh mengubah data.", 403)
    if (id) {
      const old = await this.repo.byId(id)
      if (!old || !inScope(me, old.desa)) return gagal("Kunjungan tidak ditemukan.", 404)
      if (old.dibuatOleh !== me.id && !can(me, "verifikasi")) return gagal("Hanya pembuatnya atau admin yang boleh mengubah kunjungan ini.", 403)
    }
    const cleaned = this.clean(await baca())
    if (cleaned.error) return gagal(cleaned.error)
    const v = cleaned.v!
    if (!inScope(me, v.desa)) return gagal("Desa ini di luar wilayah Anda.", 403)

    if (v.penerima.length) {
      const rows = await this.repo.desaPenerima(v.penerima)
      if (rows.length !== v.penerima.length || rows.some((r) => !inScope(me, r.desa))) return gagal("Ada penerima yang tidak ditemukan atau di luar wilayah Anda.")
    }

    let kontakId = ""
    let kontakBaru = null
    const k = v.kontak as Record<string, any> | null | undefined
    if (k && typeof k === "object") {
      if (typeof k.id === "string" && k.id) {
        const r = await this.repo.kontakById(k.id)
        if (!r || !inScope(me, r.desa)) return gagal("Kontak tidak ditemukan.")
        kontakId = k.id
      } else if (k.nama) {
        const kc = this.cleanKontak(k)
        if ("error" in kc) return gagal(kc.error)
        kontakId = newId("k") // kontak baru otomatis disimpan untuk desa kunjungan
        kontakBaru = { id: kontakId, desa: v.desa, ...kc.v, dibuatOleh: me.id, updatedAt: new Date().toISOString() }
      }
    }

    const d = this.desa.get(v.desa)!
    const vid = id ?? newId("v")
    await this.repo.simpan(
      vid,
      { tanggal: v.tanggal, mulai: v.mulai, selesai: v.selesai, lat: v.lat, lng: v.lng, desa: v.desa, kec: d.kec, kab: d.kab, tujuan: v.tujuan, catatan: v.catatan, tautan: v.tautan, kontakId, updatedAt: new Date().toISOString() },
      v.penerima,
      id ? null : { id: me.id, nama: me.nama },
      kontakBaru,
    )
    return { id: vid, desa: v.desa, baru: !id }
  }

  async hapus(me: User, id: string): Promise<Gagal | { id: string; desa: string }> {
    const old = await this.repo.byId(id)
    if (!old || !inScope(me, old.desa)) return gagal("Kunjungan tidak ditemukan.", 404)
    if (old.dibuatOleh !== me.id && !can(me, "verifikasi")) return gagal("Hanya pembuatnya atau admin yang boleh menghapus kunjungan ini.", 403)
    await this.repo.hapus(id)
    return { id, desa: old.desa }
  }

  async daftar(me: User, q: Record<string, string>) {
    const f: SaringKunjungan = { dari: q.dari, sampai: q.sampai, desa: q.desa, kec: q.kec, kab: q.kab }
    const { total, rows } = await this.repo.daftar(me, f, batas(q.limit, 100, 500), mulaiDari(q.offset))

    const names = new Map<string, { id: string; nama: string }[]>()
    for (const l of await this.repo.namaPenerima(rows.map((r) => r.id))) names.set(l.kunjunganId, [...(names.get(l.kunjunganId) ?? []), { id: l.id, nama: l.nama }])
    const kontak = new Map((await this.repo.kontakByIds([...new Set(rows.map((r) => r.kontakId).filter(Boolean))])).map((k) => [k.id, k]))

    const out: Kunjungan[] = rows.map((r) => {
      const k = kontak.get(r.kontakId)
      return {
        id: r.id, tanggal: r.tanggal, mulai: r.mulai, selesai: r.selesai, lat: r.lat, lng: r.lng, desa: r.desa, kec: r.kec, kab: r.kab, tujuan: r.tujuan as Kunjungan["tujuan"],
        catatan: r.catatan, tautan: r.tautan, kontak: k ? { id: k.id, nama: k.nama, jabatan: k.jabatan, hp: hpFor(me, k.hp) } : null,
        penerima: names.get(r.id) ?? [], oleh: r.dibuatNama, oleh_id: r.dibuatOleh, diubah: r.updatedAt,
      }
    })
    return { total, rows: out }
  }

  /** Dihitung saat dibaca, jadi selalu cocok dengan data. */
  async ringkasDesa(me: User) {
    const [v, p, k] = await this.repo.ringkasDesa(me)
    const by = new Map<string, Ringkas>()
    const at = (d: string) => by.get(d) ?? (by.set(d, { desa: d, kunjungan: 0, terakhir: "", penerima: 0, kontak: 0 }), by.get(d)!)
    for (const r of v) Object.assign(at(r.desa), { kunjungan: r.n, terakhir: r.terakhir })
    for (const r of p) at(r.desa).penerima = r.n
    for (const r of k) at(r.desa).kontak = r.n
    return { rows: [...by.values()] }
  }
}
