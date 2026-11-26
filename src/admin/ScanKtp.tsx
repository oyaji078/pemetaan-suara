import { useEffect, useRef, useState, type DragEvent } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import { useDesaIndex } from "../data"
import { readKtp, type OcrEngine } from "../ocr"
import { maskNik } from "../../shared/nik.ts"
import { buildPrefill, type Prefill } from "../../shared/ktp.ts"
import { JENIS_LABEL, type Jenis, type PenerimaInput } from "../../shared/penerima.ts"
import { Badge, DataTable } from "./ui"
import { kompres, unggah } from "./berkas"

export type ScanStatus = "menunggu" | "membaca" | "siap" | "periksa" | "gagal" | "tersimpan" | "ganda"
export type ScanItem = {
  id: string
  file: File
  url: string
  status: ScanStatus
  fraction: number
  label: string
  prefill?: Prefill
  error?: string
  pesan?: string // catatan hasil simpan (mis. diteruskan ke wilayah lain)
}

const MAX_FILES = 100
const fid = (f: File) => `${f.name}:${f.size}:${f.lastModified}`
const ukuran = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`)
const waktu = (detik: number) => (detik < 60 ? `${Math.max(1, Math.round(detik))} detik` : `${Math.floor(detik / 60)} mnt ${Math.round(detik % 60)} dtk`)
const STATUS_LABEL: Record<ScanStatus, [string, "green" | "orange" | "blue" | "red" | undefined]> = {
  menunggu: ["Menunggu", undefined], membaca: ["Membaca…", "blue"], siap: ["Siap disimpan", "green"], periksa: ["Perlu diperiksa", "orange"],
  gagal: ["Gagal dibaca", "red"], tersimpan: ["Tersimpan", "green"], ganda: ["Sudah terdata", "red"],
}

/** Data siap simpan langsung hanya bila NIK, nama, dan desa terbaca yakin. Selain itu petugas memeriksa lewat form. */
export function inputFrom(p: Prefill, jenis: Jenis): PenerimaInput | null {
  if (p.conf.nik !== "ok" || p.conf.nama !== "ok" || !p.desa) return null
  return { nik: p.values.nik, nama: p.values.nama, alamat: p.values.alamat, rt: p.values.rt, rw: p.values.rw, desa: p.desa, sekolah: "", jenjang: "", kelas: "", program: "", tahun: null, status: "aktif", hp: "", wali: "", catatan: "", sosmed: {}, jenis, sumber: "scan" }
}

type Props = {
  jenis: Jenis
  items: ScanItem[]
  setItems: (fn: (prev: ScanItem[]) => ScanItem[]) => void
  onOpen: (item: ScanItem) => void
  onBack: () => void
  onManual: () => void
  onSaved: (msg: string) => void
}

/** Scan KTP massal: kotak unggah (banyak foto sekaligus), progres per foto + keseluruhan dengan perkiraan waktu, lalu tabel hasil untuk diperiksa dan disimpan. */
export default function ScanKtp({ jenis, items, setItems, onOpen, onBack, onManual, onSaved }: Props) {
  const all = useDesaIndex()
  const [claude, setClaude] = useState(false)
  const [engine, setEngine] = useState<OcrEngine>("browser")
  const [consent, setConsent] = useState(false)
  const [running, setRunning] = useState(false)
  const [over, setOver] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [simpanFoto, setSimpanFoto] = useState(true)
  const [started, setStarted] = useState(0)
  const [now, setNow] = useState(Date.now())
  const stop = useRef(false)
  const durations = useRef<number[]>([])
  const itemsRef = useRef(items)
  itemsRef.current = items
  const pick = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const places = new Map((all ?? []).map((d) => [d.code, d]))

  useEffect(() => {
    api<{ claude: boolean }>("GET", "/api/ocr/status").then(({ data }) => setClaude(!!data.claude))
  }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [running])

  const patch = (id: string, p: Partial<ScanItem>) => setItems((prev) => prev.map((x) => (x.id === id ? { ...x, ...p } : x)))

  const add = (files: FileList | File[]) => {
    const have = new Set(itemsRef.current.map((x) => fid(x.file)))
    const imgs = [...files].filter((f) => f.type.startsWith("image/"))
    const fresh = imgs.filter((f) => !have.has(fid(f)))
    const room = MAX_FILES - itemsRef.current.length
    const take = fresh.slice(0, Math.max(0, room))
    const skipped = files.length - take.length
    setNote(skipped > 0 ? `${skipped} berkas dilewati (bukan gambar, sudah dipilih, atau melebihi ${MAX_FILES} foto).` : null)
    setItems((prev) => [...prev, ...take.map((file): ScanItem => ({ id: `${fid(file)}:${Math.random().toString(36).slice(2, 6)}`, file, url: URL.createObjectURL(file), status: "menunggu", fraction: 0, label: "" }))])
  }
  const remove = (id: string) =>
    setItems((prev) => {
      const x = prev.find((i) => i.id === id)
      if (x) URL.revokeObjectURL(x.url)
      return prev.filter((i) => i.id !== id)
    })
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    add(e.dataTransfer.files)
  }

  async function run() {
    if (!all) return
    stop.current = false
    setRunning(true)
    setStarted(Date.now())
    durations.current = []
    for (;;) {
      const next = itemsRef.current.find((x) => x.status === "menunggu")
      if (!next || stop.current) break
      const t0 = Date.now()
      patch(next.id, { status: "membaca", fraction: 0, label: "Memulai" })
      try {
        const { fields, ragu } = await readKtp(next.file, engine, (fraction, label) => patch(next.id, { fraction, label }))
        const prefill = buildPrefill(fields, all)
        if (ragu) {
          prefill.conf.nik = "low"
          prefill.notes.unshift(`Dua pembacaan memberi NIK berbeda (${ragu[0]} dan ${ragu[1]}). Cocokkan dengan KTP.`)
        }
        patch(next.id, { prefill, fraction: 1, status: inputFrom(prefill, jenis) ? "siap" : "periksa" })
      } catch (e) {
        patch(next.id, { status: "gagal", error: e instanceof Error ? e.message : "Foto tidak terbaca. Coba foto yang lebih terang dan rata." })
      }
      durations.current.push(Date.now() - t0)
    }
    setRunning(false)
  }

  async function simpanSiap() {
    const siap = items.filter((x) => x.status === "siap" && x.prefill)
    if (!siap.length) return
    setSaving(true)
    let ok = 0
    const tersimpan: { x: ScanItem; id: string }[] = []
    for (let i = 0; i < siap.length; i += 50) {
      const part = siap.slice(i, i + 50)
      const { data } = await api<{ hasil: { ok: boolean; error?: string; duplikat?: boolean; pending?: boolean; id?: string }[] }>("POST", "/api/penerima/import", { jenis, rows: part.map((x) => inputFrom(x.prefill!, jenis)) })
      if (data.error || !data.hasil) {
        part.forEach((x) => patch(x.id, { status: "periksa", error: data.error ?? "Gagal menyimpan." }))
        continue
      }
      part.forEach((x, k) => {
        const h = data.hasil[k]
        if (h.ok) (ok++, h.id && tersimpan.push({ x, id: h.id }), patch(x.id, { status: "tersimpan", pesan: h.pending ? "Di luar wilayah Anda: tampil oranye di daftar Anda." : undefined }))
        else patch(x.id, { status: h.duplikat ? "ganda" : "periksa", error: h.error })
      })
    }
    // Foto KTP sebagai bukti (terenkripsi di server), satu per satu dengan progres.
    let fotoGagal = 0
    if (simpanFoto)
      for (const { x, id } of tersimpan) {
        patch(x.id, { pesan: "Mengunggah foto KTP… 0%" })
        try {
          const r = await unggah(id, "ktp", await kompres(x.file, "ktp"), x.file.name, (f) => patch(x.id, { pesan: `Mengunggah foto KTP… ${Math.round(f * 100)}%` }))
          if (r.error) (fotoGagal++, patch(x.id, { pesan: `Data tersimpan; foto KTP gagal: ${r.error}` }))
          else patch(x.id, { pesan: "Data dan foto KTP tersimpan." })
        } catch (e) {
          fotoGagal++
          patch(x.id, { pesan: `Data tersimpan; foto KTP gagal: ${e instanceof Error ? e.message : ""}` })
        }
      }
    setSaving(false)
    onSaved(`${ok} dari ${siap.length} data hasil scan tersimpan${simpanFoto ? (fotoGagal ? `; ${fotoGagal} foto gagal diunggah` : ", foto KTP ikut tersimpan") : ""}.`)
  }

  const count = (s: ScanStatus) => items.filter((x) => x.status === s).length
  const selesai = items.filter((x) => !["menunggu", "membaca"].includes(x.status)).length
  const sisa = items.filter((x) => x.status === "menunggu" || x.status === "membaca").length
  const avg = durations.current.slice(-5).reduce((a, b) => a + b, 0) / Math.max(1, durations.current.slice(-5).length)
  const eta = durations.current.length ? (sisa * avg) / 1000 : null
  const pct = items.length ? Math.round(((selesai + (items.find((x) => x.status === "membaca")?.fraction ?? 0)) * 100) / items.length) : 0
  const needConsent = engine === "claude" && !consent
  const adaBaru = count("menunggu") > 0
  const hasil = items.filter((x) => !["menunggu"].includes(x.status))
  void now

  return (
    <div className="ad-scan">
      <button type="button" className="ad-back" onClick={onBack}>
        <Icon name="chevron" size={16} /> Kembali ke daftar
      </button>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Scan KTP massal · {JENIS_LABEL[jenis].toLowerCase()}</h1>
          <p className="ad-sub">Unggah banyak foto KTP sekaligus. Foto dibaca di perangkat ini; Anda memeriksa hasilnya sebelum data masuk. Foto hanya diunggah bila Anda memilih menyimpannya.</p>
        </div>
        <button className="ad-secondary" onClick={onManual}>Isi manual tanpa foto</button>
      </div>

      <label className={`ad-drop ${over ? "over" : ""}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={onDrop}>
        <Icon name="upload" size={34} />
        <strong>Tarik foto KTP ke sini, atau klik untuk memilih</strong>
        <span className="ad-muted">JPG, PNG, atau WebP · sampai {MAX_FILES} foto sekaligus · {items.length} dipilih</span>
        <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files ?? []), (e.target.value = ""))} />
      </label>
      <div className="ad-actions">
        <button className="ad-secondary" type="button" onClick={() => camera.current?.click()}><Icon name="camera" size={16} /> Ambil foto dengan kamera</button>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (add(e.target.files ?? []), (e.target.value = ""))} />
        {claude && (
          <fieldset className="ad-chips" style={{ marginLeft: "auto" }}>
            <button type="button" className={engine === "browser" ? "on" : ""} onClick={() => setEngine("browser")}>Di perangkat ini (privat)</button>
            <button type="button" className={engine === "claude" ? "on" : ""} onClick={() => setEngine("claude")}>Claude (lebih akurat)</button>
          </fieldset>
        )}
      </div>
      <label className="ad-consent">
        <input type="checkbox" checked={simpanFoto} onChange={(e) => setSimpanFoto(e.target.checked)} />
        Simpan juga foto KTP sebagai bukti (terenkripsi di server, hanya bisa dibuka akun berwenang dan setiap pembukaan tercatat).
      </label>
      {engine === "claude" && (
        <label className="ad-consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          Saya paham foto KTP ini dikirim ke layanan pihak ketiga (Anthropic) untuk dibaca, dan saya berwenang mengirimkannya.
        </label>
      )}
      {note && <p className="ad-warn" role="status">{note}</p>}

      {items.length > 0 && (
        <>
          <div className="ad-overall" role="status" aria-live="polite">
            <div className="ad-meta">
              <strong>{running ? `Membaca foto ${Math.min(items.length, selesai + 1)} dari ${items.length}` : sisa === 0 ? `Selesai: ${selesai} foto dibaca` : `${items.length} foto dipilih`}</strong>
              <span>{running && eta !== null ? `± ${waktu(eta)} lagi · berjalan ${waktu((now - started) / 1000)}` : running ? "Menghitung perkiraan waktu…" : `${count("siap")} siap · ${count("periksa")} perlu diperiksa · ${count("gagal")} gagal`}</span>
            </div>
            <div className="ad-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Kemajuan pembacaan"><i style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="ad-actions">
            {!running ? (
              <button className="ad-primary" onClick={run} disabled={!adaBaru || !all || needConsent}>
                {adaBaru ? `Mulai baca ${count("menunggu")} foto` : "Semua foto sudah dibaca"}
              </button>
            ) : (
              <button className="ad-secondary" onClick={() => (stop.current = true)}>Jeda setelah foto ini</button>
            )}
            {count("siap") > 0 && !running && (
              <button className="ad-primary" onClick={simpanSiap} disabled={saving}>{saving ? "Menyimpan…" : `Simpan ${count("siap")} data yang siap`}</button>
            )}
          </div>

          <ul className="ad-files" aria-label="Foto yang dipilih">
            {items.filter((x) => x.status === "menunggu" || x.status === "membaca" || x.status === "gagal").map((x) => (
              <li key={x.id} className={`ad-file ${x.status === "gagal" ? "err" : ""}`}>
                <div className="ad-file-thumb">
                  <img src={x.url} alt={`Foto KTP ${x.file.name}`} />
                  {x.status !== "membaca" && <button type="button" className="ad-file-x" onClick={() => remove(x.id)} aria-label={`Buang ${x.file.name}`}><Icon name="x" size={14} /></button>}
                </div>
                <div className="ad-file-meta"><strong title={x.file.name}>{x.file.name}</strong><span>{ukuran(x.file.size)}</span></div>
                {x.status === "membaca" && <div className="ad-bar"><i style={{ width: `${Math.round(x.fraction * 100)}%` }} /></div>}
                <span className="ad-file-state">{x.status === "membaca" ? `${x.label || "Membaca"} · ${Math.round(x.fraction * 100)}%` : x.status === "gagal" ? x.error : "Menunggu giliran"}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {hasil.some((x) => x.prefill || x.status === "tersimpan" || x.status === "ganda") && (
        <section aria-label="Hasil bacaan" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 16 }}>Hasil bacaan</h2>
          <DataTable
            caption="Hasil pembacaan foto KTP"
            rows={hasil.filter((x) => x.prefill || x.status === "tersimpan" || x.status === "ganda")}
            rowKey={(x) => x.id}
            rowTone={(x) => (x.status === "ganda" ? "red" : x.status === "periksa" ? "orange" : undefined)}
            cols={[
              { key: "foto", head: "Foto", cell: (x) => <img src={x.url} alt="" style={{ width: 64, height: 40, objectFit: "cover", borderRadius: 4 }} /> },
              { key: "nama", head: "Nama dan NIK", cell: (x) => (<><strong>{x.prefill?.values.nama || "(nama tidak terbaca)"}</strong><small className="mono">{x.prefill?.values.nik ? maskNik(x.prefill.values.nik) : "NIK tidak terbaca"}</small></>) },
              { key: "wil", head: "Wilayah", cell: (x) => { const d = places.get(x.prefill?.desa ?? ""); return d ? (<>{d.name}<small>Kec. {d.kecName}</small></>) : <span className="ad-muted">Desa belum cocok</span> } },
              { key: "st", head: "Status", cell: (x) => (<><Badge tone={STATUS_LABEL[x.status][1]}>{STATUS_LABEL[x.status][0]}</Badge>{(x.error || x.pesan || x.prefill?.notes[0]) && <small>{x.error ?? x.pesan ?? x.prefill?.notes[0]}</small>}</>) },
              { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (x) => (
                <div className="ad-actions">
                  {x.prefill && x.status !== "tersimpan" && <button className="ad-secondary ad-sm" onClick={() => onOpen(x)}>Periksa</button>}
                  {x.status !== "tersimpan" && <button className="ad-secondary ad-sm" onClick={() => remove(x.id)} aria-label="Buang"><Icon name="trash" size={14} /></button>}
                </div>
              ) },
            ]}
          />
        </section>
      )}
    </div>
  )
}
