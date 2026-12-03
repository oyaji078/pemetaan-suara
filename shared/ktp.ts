// Teks KTP (hasil OCR atau JSON dari Claude) -> isian form + tingkat keyakinan per kolom.
// Murni, tanpa jaringan: dipakai browser (tesseract) dan diuji tanpa foto. Hasil SELALU ditinjau petugas.
import { parseNik } from "./nik.ts"

export type KtpFields = { nik: string; nama: string; tglLahir: string; jk: string; alamat: string; rt: string; rw: string; kelDesa: string; kecamatan: string; kabupaten: string }
export const KTP_KEYS = ["nik", "nama", "tglLahir", "jk", "alamat", "rt", "rw", "kelDesa", "kecamatan", "kabupaten"] as const
export type DesaLite = { code: string; name: string; kec: string; kecName: string; kab: string; kabName: string }
export type Conf = "ok" | "low" | "none"
export type Prefill = {
  values: { nik: string; nama: string; alamat: string; rt: string; rw: string }
  kab: string
  kec: string
  desa: string
  conf: { nik: Conf; nama: Conf; alamat: Conf; rt: Conf; wilayah: Conf; desa: Conf }
  notes: string[]
}

// Huruf yang sering salah dibaca OCR sebagai angka di dalam NIK.
const DIGIT_FIX: Record<string, string> = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", i: "1", "|": "1", "!": "1", B: "8", S: "5", s: "5", Z: "2", z: "2", G: "6", b: "6" }
const CONFUSABLE = "0-9OoDQIil|!BSsZzGb"

export const title = (s: string) => s.toLowerCase().replace(/(^|[\s'(.-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase())
const squash = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s:;.,_-]+|[\s_]+$/g, "")

function findNik(lines: string[]): string {
  const from = (rest: string) => {
    const t = rest.replace(/[\s:;.\-]/g, "")
    const g = t.match(new RegExp(`[${CONFUSABLE}]{14,18}`))
    return g ? g[0].replace(/[^0-9]/g, (c) => DIGIT_FIX[c] ?? c) : ""
  }
  let fallback = ""
  for (const line of lines) {
    const label = line.match(/N\s*[I1l|]\s*K\s*[:;.\-]?\s*(.+)$/i)
    const nik = from(label ? label[1] : line)
    if (/^\d{16}$/.test(nik)) return nik
    if (!fallback && label) fallback = nik // berlabel NIK tapi panjang salah: biarkan petugas memperbaiki
  }
  return fallback
}

/** Teks mentah KTP -> kolom. Kolom yang tak ketemu = "". */
export function parseKtpText(text: string): KtpFields {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const val = (re: RegExp) => {
    for (const l of lines) {
      const m = l.match(re)
      if (m && squash(m[1])) return squash(m[1])
    }
    return ""
  }
  const date = lines.map((l) => l.match(/(?:Tempat|Tgl|Lahir)[^\d]*(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})/i)).find(Boolean)
  const gender = lines.join("\n").match(/PEREMPUAN|LAK[I1l]-?\s?LAK[I1l]|LAK[I1l]/i)?.[0]
  const rtrw = lines.map((l) => l.match(/R\s*T\s*[/I]\s*R\s*W\s*[:;.]?\s*(\d{1,3})\s*[/\-]\s*(\d{1,3})/i) ?? l.match(/\b(\d{3})\s*\/\s*(\d{3})\b/)).find(Boolean)
  const kab = lines.map((l) => l.match(/^(?:KABUPATEN|KAB\.?|KOTA)\s+.+$/i)).find(Boolean)?.[0] ?? ""

  return {
    nik: findNik(lines),
    nama: title(squash(val(/^N\s*a\s*m\s*a\s*[:;.]?\s*(.+)$/i).replace(/[^\p{L}\s.'-]/gu, " "))),
    tglLahir: date ? `${date[1].padStart(2, "0")}-${date[2].padStart(2, "0")}-${date[3]}` : "",
    jk: gender ? (/^P/i.test(gender) ? "PEREMPUAN" : "LAKI-LAKI") : "",
    alamat: val(/^Alamat\s*[:;.]?\s*(.+)$/i),
    rt: rtrw ? rtrw[1].padStart(3, "0") : "",
    rw: rtrw ? rtrw[2].padStart(3, "0") : "",
    kelDesa: val(/^Kel\s*[/I]?\s*Desa\s*[:;.]?\s*(.+)$/i) || val(/^(?:Desa|Kelurahan)\s*[:;.]?\s*(.+)$/i),
    kecamatan: val(/^Kecamatan\s*[:;.]?\s*(.+)$/i),
    kabupaten: squash(kab),
  }
}

function lev(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]
}
const norm = (s: string) =>
  s.toUpperCase().replace(/\b(DESA|KELURAHAN|KEL|KECAMATAN|KEC|KABUPATEN|KAB)\b\.?/g, "").replace(/0/g, "O").replace(/1/g, "I").replace(/[^A-Z]/g, "")
/** 0..1; 1 = sama setelah dibersihkan (awalan desa/kel, tanda baca, 0↔O, 1↔I). */
export function similarity(a: string, b: string) {
  const x = norm(a), y = norm(b)
  return x && y ? 1 - lev(x, y) / Math.max(x.length, y.length) : 0
}
// Kota dibedakan dari kabupaten ("KOTA BIMA" vs "Bima"): awalan KABUPATEN dibuang, KOTA dipertahankan.
export const kabNorm = (s: string) => (/^\s*KOTA\b/i.test(s) ? "KOTA" + s.replace(/^\s*KOTA\b/i, "") : s.replace(/^\s*(KABUPATEN|KAB\.?)\s*/i, ""))

export function best<T>(query: string, items: T[], label: (t: T) => string): { item: T; score: number } | null {
  let top: { item: T; score: number } | null = null
  for (const item of items) {
    const score = similarity(query, label(item))
    if (!top || score > top.score) top = { item, score }
  }
  return top
}
export const OK = 0.85
export const MIN = 0.7

/** Kolom KTP -> isian form. Wilayah dicari dari NIK (kab+kec) lalu dipersempit dengan teks alamat; desa hanya dari teks. */
export function buildPrefill(f: KtpFields, desa: DesaLite[], today = new Date()): Prefill {
  const notes: string[] = []
  const info = parseNik(f.nik, today)
  const conf: Prefill["conf"] = { nik: "none", nama: "none", alamat: "none", rt: "none", wilayah: "none", desa: "none" }

  if (f.nik) conf.nik = info.ok ? "ok" : "low"
  if (info.ok && f.tglLahir) {
    const ocr = f.tglLahir.split("-").reverse().join("-")
    if (ocr !== info.lahir) {
      conf.nik = "low"
      notes.push(`Tanggal lahir di KTP (${f.tglLahir}) tidak cocok dengan NIK (${info.lahir.split("-").reverse().join("-")}). Periksa digit NIK.`)
    }
  }
  if (info.ok && f.jk && (f.jk === "PEREMPUAN") !== (info.jk === "P")) {
    conf.nik = "low"
    notes.push("Jenis kelamin di KTP tidak cocok dengan NIK. Periksa digit NIK.")
  }
  if (f.nik && !info.ok) notes.push(`NIK terbaca "${f.nik}" tetapi tidak sah: ${info.error}.`)

  const kabs = [...new Map(desa.map((d) => [d.kab, d.kabName])).entries()].map(([code, name]) => ({ code, name }))
  let kab = info.ok ? info.kab ?? "" : ""
  if (!kab && f.kabupaten) {
    const m = best(kabNorm(f.kabupaten), kabs, (k) => k.name)
    if (m && m.score >= OK) kab = m.item.code
  }

  let kec = ""
  if (kab) {
    const kecs = [...new Map(desa.filter((d) => d.kab === kab).map((d) => [d.kec, d.kecName])).entries()].map(([code, name]) => ({ code, name }))
    const m = f.kecamatan ? best(f.kecamatan, kecs, (k) => k.name) : null
    if (m && m.score >= MIN) {
      kec = m.item.code
      conf.wilayah = m.score >= OK ? "ok" : "low"
    } else if (info.ok && info.kec) {
      kec = info.kec
      conf.wilayah = "low" // hanya dari NIK: tempat NIK terbit, belum tentu alamat sekarang
    }
  }

  let kode = ""
  if (kec && f.kelDesa) {
    const m = best(f.kelDesa, desa.filter((d) => d.kec === kec), (d) => d.name)
    if (m && m.score >= MIN) {
      kode = m.item.code
      conf.desa = m.score >= OK ? "ok" : "low"
    }
  }

  const nama = f.nama
  // berakhir potongan 1-2 huruf ("Budi Santoso Nn") biasanya sampah OCR; tidak dihapus otomatis (bisa nama asli), cukup ditandai
  conf.nama = nama ? (nama.length >= 3 && !/\s\p{L}{1,2}$/u.test(nama) ? "ok" : "low") : "none"
  conf.alamat = f.alamat ? (f.alamat.length >= 5 ? "ok" : "low") : "none"
  conf.rt = f.rt && f.rw ? "ok" : "none"
  return { values: { nik: f.nik, nama, alamat: f.alamat, rt: f.rt, rw: f.rw }, kab, kec, desa: kode, conf, notes }
}

/**
 * Skor kasar sebuah hasil baca (maks. 11) untuk memilih antara dua percobaan OCR: NIK sah paling bernilai; tambah satu bila
 * tanggal lahir di NIK sama dengan yang tercetak di KTP (digit 7-12 terbaca benar) dan satu bila kode wilayahnya kecamatan NTB
 * yang dikenal (digit awal terbaca benar; salah baca "5" jadi "9" membuat NIK keluar dari NTB).
 */
export function ktpScore(f: KtpFields): number {
  const nik = parseNik(f.nik)
  const cocok = nik.ok && !!f.tglLahir && nik.lahir === f.tglLahir.split("-").reverse().join("-")
  return (nik.ok ? 4 + (cocok ? 1 : 0) + (nik.kec ? 1 : 0) : f.nik ? 1 : 0) + (f.nama.length >= 3 ? 1 : 0) + (f.rt && f.rw ? 1 : 0) + (f.kelDesa ? 1 : 0) + (f.kecamatan ? 1 : 0) + (f.tglLahir ? 1 : 0)
}

/** Pilih antara dua percobaan baca. `ragu`: keduanya memberi NIK sah tetapi berbeda, jadi salah satunya salah baca. */
export function pilihBacaan(satu: KtpFields, dua: KtpFields): { fields: KtpFields; ragu: [string, string] | null } {
  const beda = parseNik(satu.nik).ok && parseNik(dua.nik).ok && satu.nik !== dua.nik
  // seri -> percobaan 2: gambarnya sudah diluruskan, dan pada uji foto miring selalu dialah yang benar saat keduanya berbeda
  return { fields: ktpScore(dua) >= ktpScore(satu) ? dua : satu, ragu: beda ? [satu.nik, dua.nik] : null }
}
