// Impor Excel/CSV bebas-format: deteksi baris judul, pemetaan kolom otomatis, normalisasi per baris.
// Murni (tanpa pustaka xlsx, tanpa jaringan) supaya bisa diuji dengan data buatan. Pembacaan berkas ada di src/xlsxio.ts.
import { OK, buildPrefill, similarity, title, type DesaLite } from "./ktp.ts"
import { nikFromCell, parseNik } from "./nik.ts"
import { normalizeHp, normalizeSosmed, type PenerimaInput, type SosmedKind } from "./penerima.ts"

export type Cell = string | number | boolean | null | undefined
export const IMPORT_FIELDS = [
  { key: "nik", label: "NIK", syn: ["nik", "no ktp", "nomor ktp", "nomor induk kependudukan", "no induk", "ktp", "no nik"] },
  { key: "nama", label: "Nama", syn: ["nama", "nama lengkap", "nama siswa", "nama penerima", "nama mahasiswa", "nama siswi"] },
  { key: "alamat", label: "Alamat", syn: ["alamat", "alamat lengkap", "alamat ktp", "alamat rumah"] },
  { key: "rtrw", label: "RT/RW (gabungan)", syn: ["rt rw", "rtrw"] },
  { key: "rt", label: "RT", syn: ["rt"] },
  { key: "rw", label: "RW", syn: ["rw"] },
  { key: "desa", label: "Desa/Kelurahan", syn: ["desa", "kelurahan", "kel desa", "desa kelurahan", "nama desa", "kel"] },
  { key: "kec", label: "Kecamatan", syn: ["kecamatan", "kec", "nama kecamatan"] },
  { key: "kab", label: "Kabupaten/Kota", syn: ["kabupaten", "kab", "kabupaten kota", "kota", "kab kota"] },
  { key: "sekolah", label: "Sekolah/Kampus", syn: ["sekolah", "nama sekolah", "asal sekolah", "kampus", "universitas", "perguruan tinggi", "instansi", "lembaga pendidikan", "madrasah"] },
  { key: "jenjang", label: "Jenjang", syn: ["jenjang", "tingkat", "jenjang pendidikan", "pendidikan"] },
  { key: "kelas", label: "Kelas/Semester", syn: ["kelas", "semester", "tingkat kelas"] },
  { key: "program", label: "Program beasiswa", syn: ["program", "program beasiswa", "jenis beasiswa", "beasiswa", "nama beasiswa"] },
  { key: "tahun", label: "Tahun", syn: ["tahun", "tahun penerima", "tahun beasiswa", "thn", "tahun masuk"] },
  { key: "status", label: "Status", syn: ["status", "status beasiswa"] },
  { key: "hp", label: "No. HP/WA", syn: ["hp", "no hp", "nomor hp", "telepon", "telp", "no telp", "nomor telepon", "whatsapp", "wa", "no wa", "kontak"] },
  { key: "wali", label: "Nama wali", syn: ["wali", "nama wali", "orang tua", "nama orang tua", "nama ibu", "nama ayah"] },
  { key: "instagram", label: "Instagram", syn: ["instagram", "ig", "akun instagram"] },
  { key: "facebook", label: "Facebook", syn: ["facebook", "fb"] },
  { key: "tiktok", label: "TikTok", syn: ["tiktok"] },
  { key: "catatan", label: "Catatan", syn: ["catatan", "keterangan", "ket", "note"] },
] as const
export type FieldKey = (typeof IMPORT_FIELDS)[number]["key"]
export const FIELD_KEYS = IMPORT_FIELDS.map((f) => f.key) as FieldKey[]
export type Mapping = (FieldKey | "")[]
export type Guess = { field: FieldKey | ""; how: "judul" | "isi" | "" }
export type Issue = { level: "error" | "warn"; msg: string }

const key = (s: Cell) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")
const text = (c: Cell) => String(c ?? "").trim()

const isNikCell = (v: Cell) => (typeof v === "number" ? v >= 1e15 && v < 1e16 : !!nikFromCell(v).nik || !!nikFromCell(v).rusak)

/** Indeks baris judul; -1 = berkas tanpa judul (baris pertama sudah data). Pengguna bisa mengoreksinya. */
export function detectHeaderRow(rows: Cell[][]): number {
  let found = -1 // baris pertama dengan ≥3 sel yang hampir semuanya teks
  for (let i = 0; i < Math.min(rows.length - 1, 15) && found < 0; i++) {
    const cells = rows[i].filter((c) => text(c) !== "")
    const words = cells.filter((c) => typeof c === "string" && /[A-Za-z]/.test(c) && !/^\d+$/.test(c.trim()))
    if (cells.length >= 3 && words.length / cells.length >= 0.8) found = i
  }
  // Baris ber-NIK pasti data, jadi judul harus di atasnya: tanpa batas ini orang pertama hilang dianggap judul.
  const data = rows.slice(0, 16).findIndex((r) => r.some(isNikCell))
  if (data < 0) return Math.max(found, 0)
  return found >= 0 && found < data ? found : data - 1
}

export function jenjangOf(s: string): string {
  const t = " " + s.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " "
  if (/ (smk|smkn|smks) /.test(t)) return "SMK"
  if (/ (sma|sman|smas|ma|man|mas) /.test(t)) return "SMA"
  if (/ (smp|smpn|smps|mts|mtsn|mtss) /.test(t)) return "SMP"
  if (/ (sd|sdn|sds|mi|min|mis) /.test(t)) return "SD"
  if (/ (kuliah|mahasiswa|universitas|perguruan|s1|s2|d1|d3|d4|pt) /.test(t)) return "Kuliah"
  return ""
}

const SNIFF: [FieldKey, (v: Cell) => boolean][] = [
  ["nik", isNikCell],
  ["hp", (v) => /^(\+?62|0?8)\d{7,12}$/.test(text(v).replace(/[\s.-]/g, ""))],
  ["rtrw", (v) => /^\d{1,3}\s*[/-]\s*\d{1,3}$/.test(text(v))],
  ["tahun", (v) => /^(19|20)\d\d$/.test(text(v))],
  ["jenjang", (v) => jenjangOf(text(v)) !== ""],
]

/** Tebak kolom -> kolom data: dari judul dulu (cocok persis/mengandung/mirip), lalu dari isi kolom untuk yang tersisa. */
export function autoMap(headers: Cell[], sample: Cell[][], desa: DesaLite[]): Guess[] {
  const out: Guess[] = headers.map(() => ({ field: "", how: "" }))
  const taken = new Set<FieldKey>()

  const cand: { col: number; field: FieldKey; score: number }[] = []
  headers.forEach((h, col) => {
    const k = key(h)
    if (!k) return
    for (const f of IMPORT_FIELDS) {
      let score = 0
      for (const syn of f.syn) {
        const sk = key(syn)
        if (k === sk) score = 1
        else if (sk.length >= 4 && k.includes(sk)) score = Math.max(score, 0.85)
        else if (k.length >= 4 && sk.includes(k)) score = Math.max(score, 0.8)
        else if (k.length >= 4 && sk.length >= 4 && similarity(k, sk) >= 0.85) score = Math.max(score, 0.8)
      }
      if (score >= 0.8) cand.push({ col, field: f.key, score })
    }
  })
  for (const c of cand.sort((a, b) => b.score - a.score)) {
    if (out[c.col].field || taken.has(c.field)) continue
    out[c.col] = { field: c.field, how: "judul" }
    taken.add(c.field)
  }

  const desaKeys = new Set(desa.map((d) => key(d.name)))
  const kecKeys = new Set(desa.map((d) => key(d.kecName)))
  headers.forEach((_, col) => {
    if (out[col].field) return
    const vals = sample.map((r) => r[col]).filter((v) => text(v) !== "")
    if (!vals.length) return
    const share = (test: (v: Cell) => boolean) => vals.filter(test).length / vals.length
    const hits: [FieldKey, number][] = SNIFF.map(([f, t]) => [f, share(t)])
    hits.push(["kec", share((v) => kecKeys.has(key(v)))], ["desa", share((v) => desaKeys.has(key(v)))])
    const top = hits.filter(([f, s]) => s >= 0.8 && !taken.has(f)).sort((a, b) => b[1] - a[1])[0]
    if (top) {
      out[col] = { field: top[0], how: "isi" }
      taken.add(top[0])
    }
  })

  // Nama tak punya pola; hanya ditebak bila ada kolom NIK: kolom paling kiri berisi teks huruf yang hampir semuanya berbeda.
  if (taken.has("nik") && !taken.has("nama")) {
    const col = headers.findIndex((_, c) => {
      if (out[c].field) return false
      const vals = sample.map((r) => text(r[c])).filter(Boolean)
      const names = vals.filter((v) => /^\p{L}[\p{L} .,'’-]{2,}$/u.test(v) && !desaKeys.has(key(v)) && !kecKeys.has(key(v)))
      return vals.length > 0 && names.length / vals.length >= 0.8 && new Set(names.map(key)).size / names.length >= 0.8
    })
    if (col >= 0) out[col] = { field: "nama", how: "isi" }
  }
  return out
}

/** Baris mentah + pemetaan -> rekaman per kolom data. Baris yang semua kolom terpetakannya kosong dibuang. */
export function toRecords(rows: Cell[][], mapping: Mapping): { row: number; rec: Partial<Record<FieldKey, Cell>> }[] {
  const out: { row: number; rec: Partial<Record<FieldKey, Cell>> }[] = []
  rows.forEach((r, row) => {
    const rec: Partial<Record<FieldKey, Cell>> = {}
    mapping.forEach((f, col) => f && text(r[col]) !== "" && (rec[f] = rec[f] === undefined ? r[col] : rec[f]))
    if (Object.keys(rec).length) out.push({ row, rec })
  })
  return out
}

export type RowCtx = { desa: DesaLite[]; defaultDesa?: string; today?: Date }

/** Satu rekaman -> isian penerima siap kirim (input) + masalah. Ada galat = input null. Server tetap memvalidasi ulang. */
export function normalizeRow(rec: Partial<Record<FieldKey, Cell>>, { desa, defaultDesa = "", today }: RowCtx): { input: PenerimaInput | null; issues: Issue[] } {
  const issues: Issue[] = []
  const err = (msg: string) => issues.push({ level: "error", msg })
  const warn = (msg: string) => issues.push({ level: "warn", msg })
  const s = (k: FieldKey) => text(rec[k])

  let nik = ""
  const cell = nikFromCell(rec.nik ?? "")
  if (cell.rusak) err("NIK rusak: Excel membulatkan angka 16 digit. Ubah format kolom NIK jadi Teks, lalu isi ulang NIK-nya.")
  else if (!cell.nik) err(s("nik") ? "NIK harus 16 digit angka." : "NIK kosong.")
  else {
    const info = parseNik(cell.nik, today)
    if (!info.ok) err(info.error)
    else (nik = info.nik, info.warnings.forEach(warn))
  }

  let nama = s("nama").replace(/\s+/g, " ")
  if (/\p{L}/u.test(nama) && (nama === nama.toUpperCase() || nama === nama.toLowerCase())) nama = title(nama) // "BUDI" / "budi" -> "Budi"
  if (!nama) err("Nama kosong.")

  let rt = s("rt").replace(/\D/g, "").slice(0, 3)
  let rw = s("rw").replace(/\D/g, "").slice(0, 3)
  const g = s("rtrw").match(/(\d{1,3})\s*[/-]\s*(\d{1,3})/)
  if (g) (rt ||= g[1], rw ||= g[2])

  // Wilayah: sama seperti scan KTP (NIK -> kab/kec, teks -> kec/desa), lalu cadangan: nama desa unik di kabupaten, lalu desa bawaan.
  const pf = buildPrefill({ nik, nama, tglLahir: "", jk: "", alamat: s("alamat"), rt, rw, kelDesa: s("desa"), kecamatan: s("kec"), kabupaten: s("kab") }, desa, today)
  let kode = pf.desa
  const nameOf = (c: string) => desa.find((d) => d.code === c)?.name ?? c
  if (!kode && s("desa") && pf.kab) {
    const scored = desa.filter((d) => d.kab === pf.kab).map((d) => ({ d, sc: similarity(s("desa"), d.name) })).filter((x) => x.sc >= OK).sort((a, b) => b.sc - a.sc)
    if (scored.length && (scored.length === 1 || scored[0].sc > scored[1].sc)) kode = scored[0].d.code
  }
  if (!kode && defaultDesa) {
    kode = defaultDesa
    if (s("desa")) warn(`Desa "${s("desa")}" tidak dikenali; dipakai desa bawaan.`)
  } else if (!kode) {
    if (!s("desa")) err("Desa belum diisi. Pilih desa bawaan atau tambahkan kolom desa.")
    else if (!pf.kab) err(`Desa "${s("desa")}" belum bisa dicocokkan karena kabupaten belum diketahui (NIK belum sah). Perbaiki NIK, atau pilih desa bawaan.`)
    else err(`Desa "${s("desa")}" tidak dikenali. Pilih desa bawaan atau perbaiki namanya.`)
  }
  else if (pf.conf.desa === "low") warn(`Desa "${s("desa")}" dicocokkan ke "${nameOf(kode)}". Periksa.`)

  const rawJenjang = s("jenjang")
  let jenjang = jenjangOf(rawJenjang) || (rawJenjang ? "" : jenjangOf(s("sekolah")))
  if (rawJenjang && !jenjang) warn(`Jenjang "${rawJenjang}" tidak dikenal; dikosongkan.`)

  const st = s("status").toLowerCase()
  let status: PenerimaInput["status"] = "aktif"
  if (/lulus/.test(st)) status = "lulus"
  else if (/berhenti|non ?aktif|tidak aktif|putus/.test(st)) status = "berhenti"
  else if (st && !/aktif/.test(st)) warn(`Status "${s("status")}" tidak dikenal; dianggap aktif.`)

  const ty = s("tahun").match(/(19|20)\d\d/)
  if (s("tahun") && !ty) warn(`Tahun "${s("tahun")}" tidak valid; dikosongkan.`)

  let hpRaw = typeof rec.hp === "number" ? String(Math.trunc(rec.hp)) : s("hp")
  if (/^8\d{8,11}$/.test(hpRaw.replace(/[\s.-]/g, ""))) hpRaw = "0" + hpRaw.replace(/[\s.-]/g, "") // Excel membuang angka 0 di depan
  const hp = normalizeHp(hpRaw)
  if ("error" in hp) warn(`${hp.error} Dikosongkan.`)

  const sosmed: PenerimaInput["sosmed"] = {}
  for (const k of ["instagram", "facebook", "tiktok"] as SosmedKind[]) {
    const n = normalizeSosmed(k, s(k))
    if ("error" in n) warn(`${n.error} Dikosongkan.`)
    else if (n.url) sosmed[k] = n.url
  }

  if (issues.some((i) => i.level === "error")) return { input: null, issues }
  return {
    input: {
      nik, nama, alamat: s("alamat"), rt, rw, desa: kode, sekolah: s("sekolah"), jenjang, kelas: s("kelas"), program: s("program"),
      tahun: ty ? Number(ty[0]) : null, status, hp: "error" in hp ? "" : hp.hp, wali: s("wali"), catatan: s("catatan"), sosmed, sumber: "excel",
    },
    issues,
  }
}

// ---- templat pemetaan: dikenali dari kemiripan judul kolom, bukan urutan kolom ----
export type Template = { id: string; nama: string; mapping: Record<string, FieldKey> }
export const templateOf = (headers: Cell[], mapping: Mapping): Record<string, FieldKey> =>
  Object.fromEntries(headers.flatMap((h, i) => (mapping[i] && key(h) ? [[key(h), mapping[i] as FieldKey]] : [])))

/** Templat yang judul kolomnya ≥80% beririsan (Jaccard) dengan judul berkas; null bila tak ada. */
export function matchTemplate(headers: Cell[], templates: Template[]): { tpl: Template; mapping: Mapping } | null {
  const keys = new Set(headers.map(key).filter(Boolean))
  let top: { tpl: Template; sc: number } | null = null
  for (const tpl of templates) {
    const tk = new Set(Object.keys(tpl.mapping))
    const inter = [...tk].filter((k) => keys.has(k)).length
    const sc = inter / (tk.size + keys.size - inter || 1)
    if (sc >= 0.8 && (!top || sc > top.sc)) top = { tpl, sc }
  }
  return top && { tpl: top.tpl, mapping: headers.map((h) => top!.tpl.mapping[key(h)] ?? "") }
}
