import { api } from "./api"
import { parseKtpText, pilihBacaan, type KtpFields } from "../shared/ktp.ts"

export type OcrEngine = "browser" | "claude"
export type Progress = (fraction: number, label: string) => void

/** Foto -> kanvas, diperkecil (foto ponsel 12 MP membebani memori) dan orientasi EXIF diterapkan. */
async function toCanvas(file: File, maxSide: number) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" })
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas
}
const blobOf = async (c: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.9))
  if (!blob) throw new Error("Foto tidak bisa diproses.")
  return blob
}
function toGray(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d")!
  const img = ctx.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
  ctx.putImageData(img, 0, 0)
}

/** Untuk Claude: foto asli berwarna, hanya diperkecil. */
export async function prepareImage(file: File, maxSide: number, gray: boolean): Promise<Blob> {
  const c = await toCanvas(file, maxSide)
  if (gray) toGray(c)
  return blobOf(c)
}

/**
 * Perbaikan untuk foto sulit (bayangan, bintik, miring): haluskan bintik, ambang ADAPTIF (membandingkan tiap titik dengan rata-rata
 * sekitarnya, jadi bayangan dan gradasi cahaya hilang), lalu luruskan kemiringan. Dipakai hanya bila percobaan pertama gagal.
 * Masukan: kanvas abu-abu. shortcut: tanpa koreksi perspektif (kartu difoto dari samping); upgrade bila itu keluhan lapangan.
 */
function enhance(src: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = src
  const px = src.getContext("2d")!.getImageData(0, 0, w, h).data
  const g = new Float32Array(w * h)
  for (let i = 0; i < g.length; i++) g[i] = px[i * 4]

  // blur kotak 3×3 (dua arah): meredam bintik tanpa ctx.filter, yang tak ada di Safari lama
  const t = new Float32Array(w * h)
  const b = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = (g[y * w + Math.max(0, x - 1)] + g[y * w + x] + g[y * w + Math.min(w - 1, x + 1)]) / 3
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = (t[Math.max(0, y - 1) * w + x] + t[y * w + x] + t[Math.min(h - 1, y + 1) * w + x]) / 3

  // citra integral -> rata-rata jendela dalam waktu tetap
  const W = w + 1
  const I = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += b[y * w + x]
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row
    }
  }
  const r = Math.max(8, Math.round(w / 60))
  const out = document.createElement("canvas")
  out.width = w
  out.height = h
  const octx = out.getContext("2d", { willReadFrequently: true })!
  const img = octx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1)
      const mean = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0))
      const v = b[y * w + x] < mean * 0.88 ? 0 : 255
      const o = (y * w + x) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = v
      img.data[o + 3] = 255
    }
  }
  octx.putImageData(img, 0, 0)

  // pelurusan: cari sudut (±10°) yang membuat baris teks paling "bergelombang" pada profil proyeksi horizontal
  const sw = 480, sh = Math.max(1, Math.round((h * sw) / w))
  const probe = document.createElement("canvas")
  probe.width = sw
  probe.height = sh
  const pctx = probe.getContext("2d", { willReadFrequently: true })!
  let best = 0, bestVar = -1
  for (let a = -10; a <= 10; a += 1) {
    pctx.fillStyle = "#fff"
    pctx.fillRect(0, 0, sw, sh)
    pctx.save()
    pctx.translate(sw / 2, sh / 2)
    pctx.rotate((a * Math.PI) / 180)
    pctx.drawImage(out, -sw / 2, -sh / 2, sw, sh)
    pctx.restore()
    const d = pctx.getImageData(0, 0, sw, sh).data
    const rows = new Float64Array(sh)
    for (let y = 0; y < sh; y++) for (let i = y * sw * 4; i < (y + 1) * sw * 4; i += 4) if (d[i] < 128) rows[y]++
    const mean = rows.reduce((p, q) => p + q, 0) / sh
    const v = rows.reduce((p, q) => p + (q - mean) ** 2, 0)
    if (v > bestVar) (bestVar = v), (best = a)
  }
  if (best === 0) return out
  const straight = document.createElement("canvas")
  straight.width = w
  straight.height = h
  const sctx = straight.getContext("2d")!
  sctx.fillStyle = "#fff"
  sctx.fillRect(0, 0, w, h)
  sctx.translate(w / 2, h / 2)
  sctx.rotate((best * Math.PI) / 180)
  sctx.drawImage(out, -w / 2, -h / 2)
  return straight
}

/** Tiga gambar untuk antrean server (base64 JPEG): foto yang disimpan, abu-abu, dan versi diperbaiki. */
export async function siapkanFoto(file: File) {
  const warna = await toCanvas(file, 1600)
  const abu = await toCanvas(file, 1800)
  toGray(abu)
  const keciL = async (c: HTMLCanvasElement) => {
    for (const mutu of [0.85, 0.7, 0.55]) {
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", mutu))
      if (b && b.size <= 880_000) return toBase64(b)
    }
    throw new Error("Foto terlalu besar untuk diproses.")
  }
  return { foto: await keciL(warna), abu: await keciL(abu), tajam: await keciL(enhance(abu)) }
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(",")[1] ?? "")
    r.onerror = () => fail(new Error("Foto tidak bisa dibaca."))
    r.readAsDataURL(blob)
  })

/**
 * Foto KTP -> kolom teks. "browser": tesseract.js, foto tidak keluar dari perangkat (hanya data bahasa yang diunduh).
 * Selalu dua percobaan: (1) foto abu-abu biasa, (2) gambar yang diperbaiki. Skor lebih baik yang dipakai. Bila keduanya menghasilkan
 * NIK sah tetapi BERBEDA, salah satunya salah baca (mis. satu digit nomor urut, yang tak bisa ditangkap pemeriksaan tanggal): dilaporkan
 * lewat `ragu` supaya petugas memeriksa NIK dengan cermat. "claude": lewat server (kunci API hanya di server); pemanggil wajib sudah
 * meminta persetujuan petugas.
 */
export type KtpRead = { fields: KtpFields; /** NIK dari dua kali pembacaan yang berbeda (keduanya sah): salah satunya salah baca. */ ragu: [string, string] | null }

export async function readKtp(file: File, engine: OcrEngine, onProgress?: Progress): Promise<KtpRead> {
  if (engine === "claude") {
    onProgress?.(0.2, "Menyiapkan foto")
    const image = await toBase64(await prepareImage(file, 1568, false))
    onProgress?.(0.5, "Dibaca oleh Claude")
    const { data } = await api<{ fields: KtpFields }>("POST", "/api/ocr", { image, mediaType: "image/jpeg" })
    if (data.error || !data.fields) throw new Error(data.error ?? "Foto tidak terbaca.")
    return { fields: data.fields, ragu: null }
  }

  onProgress?.(0.05, "Menyiapkan foto")
  const gray = await toCanvas(file, 1800)
  toGray(gray)
  onProgress?.(0.1, "Memuat mesin baca (pertama kali agak lama)")
  const { createWorker } = await import("tesseract.js")
  let label = "Membaca teks"
  let base = 0.3
  const worker = await createWorker("ind", 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onProgress?.(base + m.progress * 0.35, label)
    },
  })
  try {
    // 6 = satu blok teks seragam; KTP berupa daftar "label : isi" per baris.
    await worker.setParameters({ tessedit_pageseg_mode: "6" as never })
    const first = parseKtpText((await worker.recognize(await blobOf(gray))).data.text)
    label = "Memeriksa ulang dengan perbaikan gambar"
    base = 0.65
    const second = parseKtpText((await worker.recognize(await blobOf(enhance(gray)))).data.text)
    return pilihBacaan(first, second)
  } finally {
    await worker.terminate()
  }
}
