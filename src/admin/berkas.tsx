import { useCallback, useEffect, useRef, useState } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import { refresh } from "../store"
import { useConfirm } from "./ui"

export type JenisBerkas = "profil" | "ktp" | "kk" | "dokumen"
export type BerkasInfo = { id: string; jenis: JenisBerkas; nama: string; mime: string; bytes: number; dibuat: string }
const BATAS: Record<JenisBerkas, number> = { profil: 400_000, ktp: 900_000, kk: 900_000, dokumen: 3_000_000 }
export const BERKAS_LABEL: Record<JenisBerkas, string> = { profil: "Foto profil", ktp: "Foto KTP", kk: "Kartu Keluarga", dokumen: "Dokumen pendukung" }

const kb = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`)

/** Perkecil dan mampatkan gambar di perangkat (JPEG) supaya muat batas server dan hemat kuota. Profil dipotong persegi. PDF tidak diubah. */
export async function kompres(file: File, jenis: JenisBerkas): Promise<Blob> {
  if (file.type === "application/pdf") {
    if (file.size > BATAS[jenis]) throw new Error(`PDF terlalu besar (maks. ${kb(BATAS[jenis])}).`)
    return file
  }
  if (!file.type.startsWith("image/")) throw new Error("Pilih berkas gambar (JPG, PNG, WebP)" + (jenis === "dokumen" ? " atau PDF." : "."))
  const bmp = await createImageBitmap(file)
  const side = jenis === "profil" ? 640 : jenis === "dokumen" ? 1600 : 1280
  const square = jenis === "profil"
  const scale = Math.min(1, side / (square ? Math.min(bmp.width, bmp.height) : Math.max(bmp.width, bmp.height)))
  const w = square ? Math.round(Math.min(bmp.width, bmp.height) * scale) : Math.round(bmp.width * scale)
  const h = square ? w : Math.round(bmp.height * scale)
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  const x = c.getContext("2d")!
  x.fillStyle = "#fff"
  x.fillRect(0, 0, w, h)
  if (square) {
    const m = Math.min(bmp.width, bmp.height)
    x.drawImage(bmp, (bmp.width - m) / 2, (bmp.height - m) / 2, m, m, 0, 0, w, h)
  } else x.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  for (const q of [0.85, 0.75, 0.65, 0.5, 0.4]) {
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", q))
    if (blob && blob.size <= BATAS[jenis]) return blob
  }
  throw new Error(`Gambar masih terlalu besar setelah dimampatkan (maks. ${kb(BATAS[jenis])}). Coba foto yang lebih sederhana.`)
}

/** Unggah dengan progres (XMLHttpRequest, karena fetch belum punya progres unggah). */
export function unggah(penerimaId: string, jenis: JenisBerkas, blob: Blob, nama: string, onProgress?: (fraksi: number) => void): Promise<{ id?: string; error?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `/api/penerima/${penerimaId}/berkas?jenis=${jenis}&nama=${encodeURIComponent(nama.slice(0, 60))}`)
    xhr.setRequestHeader("content-type", "application/octet-stream")
    xhr.setRequestHeader("x-suarapeta", "1")
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => {
      let j: { id?: string; error?: string } = {}
      try {
        j = JSON.parse(xhr.responseText)
      } catch {
        // jawaban bukan JSON
      }
      if (xhr.status === 401) refresh()
      resolve(xhr.status >= 200 && xhr.status < 300 ? { id: j.id } : { error: j.error ?? "Unggah gagal." })
    }
    xhr.onerror = () => resolve({ error: "Tidak bisa terhubung ke server." })
    xhr.send(blob)
  })
}

type Antre = { key: string; nama: string; jenis: JenisBerkas; fraksi: number; error?: string }

/** Panel berkas satu data: foto profil, foto KTP, KK, dan dokumen pendukung. Kotak unggah, progres tiap berkas, lihat, ganti, hapus. */
export default function BerkasPanel({ id, boleh, sensitif, onChanged }: { id: string; boleh: boolean; sensitif: boolean; onChanged?: () => void }) {
  const [rows, setRows] = useState<BerkasInfo[] | null>(null)
  const [antre, setAntre] = useState<Antre[]>([])
  const [versi, setVersi] = useState(0)
  const { tanya, dialog } = useConfirm()
  const muat = useCallback(() => api<{ rows: BerkasInfo[] }>("GET", `/api/penerima/${id}/berkas`).then(({ data }) => (setRows(data.rows ?? []), setVersi((v) => v + 1))), [id])
  useEffect(() => void muat(), [muat])

  async function kirim(jenis: JenisBerkas, files: File[]) {
    for (const f of files) {
      const key = `${f.name}:${Math.random().toString(36).slice(2, 6)}`
      const set = (p: Partial<Antre>) => setAntre((a) => a.map((x) => (x.key === key ? { ...x, ...p } : x)))
      setAntre((a) => [...a, { key, nama: f.name, jenis, fraksi: 0 }])
      try {
        const blob = await kompres(f, jenis)
        const r = await unggah(id, jenis, blob, f.name, (fraksi) => set({ fraksi }))
        if (r.error) set({ error: r.error })
        else (setAntre((a) => a.filter((x) => x.key !== key)), await muat(), onChanged?.())
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "Gagal memproses berkas." })
      }
    }
  }
  const hapus = (b: BerkasInfo) =>
    tanya(`Hapus ${BERKAS_LABEL[b.jenis].toLowerCase()}?`, `${b.nama} dihapus selamanya.`, "Hapus berkas", async () => {
      await api("DELETE", `/api/berkas/${b.id}`)
      await muat()
      onChanged?.()
    }, true)

  const slot = (jenis: Exclude<JenisBerkas, "dokumen">) => {
    const b = rows?.find((r) => r.jenis === jenis)
    if (!b && ((jenis !== "profil" && !sensitif) || !boleh)) return null // mode lihat: slot kosong tidak ditampilkan
    return (
      <div className="ad-slot" key={jenis}>
        <h3>{BERKAS_LABEL[jenis]}</h3>
        {b ? (
          <div className="ad-slot-have">
            {b.mime.startsWith("image/") ? <img src={`/api/berkas/${b.id}?v=${versi}`} alt={BERKAS_LABEL[jenis]} /> : <Icon name="doc" size={36} />}
            <div className="ad-file-meta"><strong>{b.nama}</strong><span>{kb(b.bytes)}</span></div>
            <div className="ad-actions">
              <a className="ad-secondary ad-sm" href={`/api/berkas/${b.id}`} target="_blank" rel="noopener noreferrer">Buka</a>
              {boleh && <label className="ad-secondary ad-sm ad-filebtn">Ganti<input type="file" accept="image/*" hidden onChange={(e) => (e.target.files && kirim(jenis, [...e.target.files]), (e.target.value = ""))} /></label>}
              {boleh && <button className="ad-danger ad-sm" onClick={() => hapus(b)} aria-label={`Hapus ${BERKAS_LABEL[jenis]}`}><Icon name="trash" size={14} /></button>}
            </div>
          </div>
        ) : boleh ? (
          <label className="ad-drop ad-drop-sm" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), kirim(jenis, [...e.dataTransfer.files].slice(0, 1)))}>
            <Icon name="image" size={26} />
            <strong>Tarik foto ke sini atau klik</strong>
            <span className="ad-muted">{jenis === "ktp" || jenis === "kk" ? "Disimpan terenkripsi" : "Dipotong persegi otomatis"}</span>
            <input type="file" accept="image/*" hidden onChange={(e) => (e.target.files && kirim(jenis, [...e.target.files]), (e.target.value = ""))} />
          </label>
        ) : <p className="ad-muted">Belum ada.</p>}
        {antre.filter((a) => a.jenis === jenis).map((a) => <Progres key={a.key} a={a} />)}
      </div>
    )
  }
  const dokumen = rows?.filter((r) => r.jenis === "dokumen") ?? []
  return (
    <div className="ad-berkas">
      {!rows ? <p className="ad-muted">Memuat…</p> : (
        <>
          {(boleh || rows.length > 0) ? <div className="ad-slots">{slot("profil")}{slot("ktp")}{slot("kk")}</div> : <p className="ad-muted">Belum ada foto atau berkas.</p>}
          {sensitif && (boleh || dokumen.length > 0) && (
            <div className="ad-slot">
              <h3>Dokumen pendukung <span className="ad-muted">({dokumen.length}/5)</span></h3>
              {dokumen.length > 0 && (
                <ul className="ad-recent">
                  {dokumen.map((d) => (
                    <li key={d.id} style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
                      <span><Icon name="doc" size={14} /> {d.nama} <small>{kb(d.bytes)}</small></span>
                      <span className="ad-actions">
                        <a className="ad-secondary ad-sm" href={`/api/berkas/${d.id}`} target="_blank" rel="noopener noreferrer">Buka</a>
                        {boleh && <button className="ad-danger ad-sm" onClick={() => hapus(d)} aria-label={`Hapus ${d.nama}`}><Icon name="trash" size={14} /></button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {boleh && dokumen.length < 5 && (
                <label className="ad-drop ad-drop-sm" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), kirim("dokumen", [...e.dataTransfer.files].slice(0, 5 - dokumen.length)))}>
                  <Icon name="upload" size={26} />
                  <strong>Tambah dokumen (JPG, PNG, PDF)</strong>
                  <span className="ad-muted">Boleh pilih beberapa sekaligus · disimpan terenkripsi</span>
                  <input type="file" multiple accept="image/*,application/pdf" hidden onChange={(e) => (e.target.files && kirim("dokumen", [...e.target.files].slice(0, 5 - dokumen.length)), (e.target.value = ""))} />
                </label>
              )}
              {antre.filter((a) => a.jenis === "dokumen").map((a) => <Progres key={a.key} a={a} />)}
            </div>
          )}
        </>
      )}
      {dialog}
    </div>
  )
}

function Progres({ a }: { a: Antre }) {
  return (
    <div className="ad-scan-progress" role="status">
      <div className="ad-file-meta"><strong>{a.nama}</strong><span>{a.error ? "Gagal" : `${Math.round(a.fraksi * 100)}%`}</span></div>
      {a.error ? <p className="ad-field-error">{a.error}</p> : <div className="ad-bar"><i style={{ width: `${Math.round(a.fraksi * 100)}%` }} /></div>}
    </div>
  )
}

/** Foto bulat kecil untuk tabel/rincian; inisial bila belum ada foto. */
export function Avatar({ foto, nama, size = 36 }: { foto: string; nama: string; size?: number }) {
  const [rusak, setRusak] = useState(false)
  const ref = useRef<HTMLImageElement>(null)
  return foto && !rusak ? (
    <img ref={ref} className="ad-avatar" style={{ width: size, height: size }} src={`/api/berkas/${foto}`} alt="" loading="lazy" onError={() => setRusak(true)} />
  ) : (
    <span className="ad-avatar" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">{nama.trim().slice(0, 1).toUpperCase()}</span>
  )
}
