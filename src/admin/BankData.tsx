// Bank Data: semua isian dalam satu tabel bergaya lembar kerja. Baris yang terlihat tetap dibatasi wilayah akun oleh server;
// unduhan lewat aturan ekspor yang sama dengan menu Ekspor (persetujuan, batas, log).
import { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { fmt, useDesaIndex } from "../data"
import { can, useStore, type User } from "../store"
import { KOLOM_PRIBADI, KOLOM_UMUM, MAKS_PILIH, PRIBADI_TAMBAHAN, UMUM_TAMBAHAN, berlakuUntuk, type Saring } from "../../shared/ekspor.ts"
import { JENJANG, STATUS, STATUS_LABEL, type Penerima } from "../../shared/penerima.ts"
import { unique } from "./shared"
import { simpanEkspor, type Format, type HasilEkspor } from "./unduh"
import "./peran.css"

type Jenis = "pendukung" | "beasiswa"
type Peta = Map<string, { name: string; kecName: string; kabName: string }>
// Nama dan NIK di depan; sisanya mengikuti urutan kelompoknya.
const SEMUA_KOLOM = [...new Set(["Nama", "NIK", ...KOLOM_UMUM, ...UMUM_TAMBAHAN, ...KOLOM_PRIBADI, ...PRIBADI_TAMBAHAN])]
const AWAL = ["Nama", "NIK", "Jenis kelamin", "Desa/kelurahan", "Kecamatan", "RT", "No. HP", "Sekolah", "Jenjang", "Program", "Status", "Kelengkapan (%)", "Diinput oleh"]
const PRIBADI = new Set([...KOLOM_PRIBADI, ...PRIBADI_TAMBAHAN])
const PER = 50

/** Nilai di layar mengikuti hak akun (NIK/KK tersamar, HP tersamar bagi yang tak berhak). */
function nilai(p: Penerima, kolom: string, desa: Peta): string | number {
  const d = desa.get(p.desa)
  const v: Record<string, string | number> = {
    Nama: p.nama, "Jenis kelamin": p.jk, "Desa/kelurahan": d?.name ?? p.desa, Kecamatan: d?.kecName ?? "", "Kabupaten/kota": d?.kabName ?? "", Sekolah: p.sekolah, Jenjang: p.jenjang,
    Program: p.program, Tahun: p.tahun ?? "", Status: STATUS_LABEL[p.status] ?? p.status, "Kelengkapan (%)": p.lengkap, SLS: p.sls, Kelas: p.kelas, "NISN/NIM": p.nisn, Jurusan: p.jurusan, Nominal: p.nominal ?? "",
    "Diinput oleh": p.oleh, "Tanggal input": p.diubah.slice(0, 10), "Persetujuan data": p.jenis === "beasiswa" ? "" : p.setujuData ? p.setujuData.slice(0, 10) : "Belum", NIK: p.nik, "No. KK": p.kk, "Tanggal lahir": p.lahir, "No. HP": p.hp, Alamat: p.alamat, RT: p.rt, RW: p.rw,
    "Nama wali": p.wali, "HP wali": p.hpWali, "Tempat lahir": p.tempat, Dusun: p.dusun, Email: p.email, Catatan: p.catatan,
  }
  return v[kolom] ?? ""
}

export default function BankData({ user }: { user: User }) {
  const { fitur } = useStore()
  const semuaDesa = useDesaIndex()
  const [jenis, setJenis] = useState<Jenis>("pendukung")
  const [f, setF] = useState({ kab: "", kec: "", desa: "", jenjang: "", status: "", q: "" })
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<{ total: number; rows: Penerima[] } | null>(null)
  const [kolom, setKolom] = useState<string[]>(AWAL)
  const [pilih, setPilih] = useState<Set<string>>(new Set())
  const [nik, setNik] = useState<Record<string, string>>({})
  const [alasan, setAlasan] = useState("")
  const [pii, setPii] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; teks: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const desa: Peta = useMemo(() => new Map((semuaDesa ?? []).map((d) => [d.code, d])), [semuaDesa])
  const kabs = useMemo(() => unique(semuaDesa ?? [], "kab"), [semuaDesa])
  const kecs = useMemo(() => unique((semuaDesa ?? []).filter((d) => d.kab === f.kab), "kec"), [semuaDesa, f.kab])
  const desas = useMemo(() => (semuaDesa ?? []).filter((d) => d.kec === f.kec), [semuaDesa, f.kec])
  const tersedia = berlakuUntuk(jenis, SEMUA_KOLOM)
  const tampil = tersedia.filter((k) => kolom.includes(k))
  const saringan = Object.fromEntries(Object.entries(f).filter(([, v]) => v))

  const ubah = (isi: Partial<typeof f>) => (setF((x) => ({ ...x, ...isi })), setOffset(0), setPilih(new Set()))
  useEffect(() => {
    let batal = false
    const t = setTimeout(() => {
      const q = new URLSearchParams({ jenis, offset: String(offset), limit: String(PER), ...saringan })
      api<{ total: number; rows: Penerima[] }>("GET", `/api/penerima?${q}`).then(({ data: d }) => {
        if (batal) return
        if (d.error) setMsg({ ok: false, teks: d.error })
        else setData(d)
      })
    }, f.q ? 300 : 0)
    return () => ((batal = true), clearTimeout(t))
  }, [jenis, f, offset])

  const halaman = data?.rows ?? []
  const semuaTercentang = halaman.length > 0 && halaman.every((p) => pilih.has(p.id))
  const centang = (ids: string[], on: boolean) => setPilih((lama) => {
    const s = new Set(lama)
    for (const id of ids) on ? s.add(id) : s.delete(id)
    return s
  })

  const bukaNik = async (id: string) => {
    const { data: d } = await api<{ nik?: string }>("POST", `/api/penerima/${id}/nik`, {})
    if (!d.nik) return setMsg({ ok: false, teks: d.error ?? "NIK gagal dibuka." })
    setNik((x) => ({ ...x, [id]: d.nik! }))
    setTimeout(() => setNik(({ [id]: _, ...sisa }) => sisa), 30_000)
  }
  const lihatKtp = async (id: string) => {
    const { data: d } = await api<{ rows: { id: string; jenis: string }[] }>("GET", `/api/penerima/${id}/berkas`)
    const ktp = d.rows?.find((b) => b.jenis === "ktp")
    if (ktp) window.open(`/api/berkas/${ktp.id}`, "_blank", "noopener")
    else setMsg({ ok: false, teks: d.error ?? "Data ini belum punya foto KTP (atau Anda tidak berhak melihatnya)." })
  }

  const unduh = async (format: Format) => {
    setBusy(true)
    setMsg(null)
    const bagian: Saring = { ...(pilih.size ? { ids: [...pilih] } : { filter: saringan }), kolom: tampil }
    const { data: d } = await api<HasilEkspor & { langsung: boolean }>("POST", "/api/ekspor", { jenis, alasan, pii, ...bagian })
    setBusy(false)
    if (d.error) return setMsg({ ok: false, teks: d.error })
    if (d.langsung) {
      await simpanEkspor(d, jenis, format)
      setMsg({ ok: true, teks: "Unduhan dibuat dan tercatat di log." })
    } else setMsg({ ok: true, teks: "Permintaan terkirim. Setelah atasan menyetujui, unduh dari menu Ekspor data (Excel atau PDF)." })
    setAlasan("")
  }

  if (!fitur.bank_data) return <p className="ad-empty">Fitur Bank Data sedang dimatikan.</p>
  const bolehUnduh = can(user, "ekspor.langsung") || can(user, "ekspor.ajukan")
  const jumlah = pilih.size || data?.total || 0

  return (
    <div className="bd">
      <div className="ad-head">
        <h1 className="ad-title">Bank Data</h1>
        <div className="ad-segment" role="group" aria-label="Jenis data">
          {(["pendukung", "beasiswa"] as const).map((j) => (
            <button key={j} aria-pressed={jenis === j} onClick={() => (setJenis(j), setData(null), ubah({ jenjang: "", status: "" }))}>{j === "pendukung" ? "Relawan" : "Penerima beasiswa"}</button>
          ))}
        </div>
      </div>
      {msg && <p className={msg.ok ? "ad-info" : "ad-error"} role="status">{msg.teks}</p>}

      <div className="bd-alat">
        <input type="search" value={f.q} onChange={(e) => ubah({ q: e.target.value })} placeholder="Cari nama atau sekolah" aria-label="Cari" />
        <select aria-label="Kabupaten/kota" value={f.kab} onChange={(e) => ubah({ kab: e.target.value, kec: "", desa: "" })}>
          <option value="">Semua kabupaten</option>
          {kabs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
        <select aria-label="Kecamatan" value={f.kec} disabled={!f.kab} onChange={(e) => ubah({ kec: e.target.value, desa: "" })}>
          <option value="">Semua kecamatan</option>
          {kecs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
        <select aria-label="Desa" value={f.desa} disabled={!f.kec} onChange={(e) => ubah({ desa: e.target.value })}>
          <option value="">Semua desa</option>
          {desas.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
        {jenis === "beasiswa" && (
          <>
            <select aria-label="Jenjang" value={f.jenjang} onChange={(e) => ubah({ jenjang: e.target.value })}>
              <option value="">Semua jenjang</option>
              {JENJANG.map((j) => <option key={j}>{j}</option>)}
            </select>
            <select aria-label="Status" value={f.status} onChange={(e) => ubah({ status: e.target.value })}>
              <option value="">Semua status</option>
              {STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </>
        )}
        <details className="bd-kolom">
          <summary>Pilih kolom ({tampil.length})</summary>
          <div>
            {tersedia.map((k) => (
              <label key={k}>
                <input type="checkbox" checked={kolom.includes(k)} onChange={(e) => setKolom(e.target.checked ? [...kolom, k] : kolom.filter((x) => x !== k))} />
                {k}{PRIBADI.has(k) && <small> pribadi</small>}
              </label>
            ))}
          </div>
        </details>
      </div>

      <div className="bd-lembar">
        <table>
          <thead>
            <tr>
              <th className="bd-no"><input type="checkbox" aria-label="Pilih semua baris di halaman ini" checked={semuaTercentang} onChange={(e) => centang(halaman.map((p) => p.id), e.target.checked)} /></th>
              {tampil.map((k) => <th key={k} scope="col">{k}</th>)}
              <th scope="col">KTP</th>
            </tr>
          </thead>
          <tbody>
            {!data && <tr><td colSpan={tampil.length + 2}>Memuat…</td></tr>}
            {data && halaman.length === 0 && <tr><td colSpan={tampil.length + 2}>Tidak ada data untuk saringan ini.</td></tr>}
            {halaman.map((p, i) => (
              <tr key={p.id} className={pilih.has(p.id) ? "on" : p.luar ? "luar" : p.masuk ? "masuk" : ""}>
                <td className="bd-no"><label><input type="checkbox" checked={pilih.has(p.id)} onChange={(e) => centang([p.id], e.target.checked)} /> {offset + i + 1}</label></td>
                {tampil.map((k) => (
                  <td key={k} title={String(nilai(p, k, desa))}>
                    {k === "NIK" ? (
                      <>
                        <span className="mono">{nik[p.id] ?? p.nik}</span>
                        {!nik[p.id] && can(user, "nik.buka") && !p.luar && <button className="ad-linkbtn" onClick={() => bukaNik(p.id)}> buka</button>}
                      </>
                    ) : nilai(p, k, desa)}
                  </td>
                ))}
                <td>{can(user, "berkas.sensitif") && !p.luar && <button className="ad-linkbtn" onClick={() => lihatKtp(p.id)}>lihat</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bd-bawah">
        <span>{data ? `${fmt(data.total)} baris` : ""}{pilih.size > 0 && `, ${fmt(pilih.size)} dipilih`}</span>
        {pilih.size > 0 && <button className="ad-linkbtn" onClick={() => setPilih(new Set())}>Batalkan pilihan</button>}
        <span className="ad-grow" />
        <button className="ad-secondary ad-sm" disabled={offset === 0} onClick={() => setOffset(offset - PER)}>Sebelumnya</button>
        <span>{data && data.total > 0 ? `${offset + 1}–${Math.min(data.total, offset + PER)}` : ""}</span>
        <button className="ad-secondary ad-sm" disabled={!data || offset + PER >= data.total} onClick={() => setOffset(offset + PER)}>Berikutnya</button>
      </div>

      {bolehUnduh && (
        <section className="ad-card ad-form">
          <h2>Unduh {pilih.size ? `${fmt(pilih.size)} baris terpilih` : "semua hasil saringan"} ({fmt(jumlah)} baris, {tampil.length} kolom)</h2>
          {pilih.size > MAKS_PILIH && <p className="ad-warn">Maksimal {fmt(MAKS_PILIH)} baris terpilih. Pakai saringan untuk jumlah yang lebih besar.</p>}
          <label className="ad-consent full">
            <input type="checkbox" checked={pii} onChange={(e) => setPii(e.target.checked)} />
            Sertakan kolom pribadi yang dicentang (NIK utuh, HP, alamat, dan lainnya). Bila tidak, kolom itu dibuang dari berkas.
          </label>
          <label>
            Alasan unduhan (wajib, minimal 10 karakter)
            <input value={alasan} maxLength={255} onChange={(e) => setAlasan(e.target.value)} />
          </label>
          <div className="ad-actions">
            {can(user, "ekspor.langsung") ? (
              <>
                <button className="ad-primary" disabled={busy || alasan.trim().length < 10 || !jumlah || !tampil.length || pilih.size > MAKS_PILIH} onClick={() => unduh("excel")}>Unduh Excel</button>
                <button className="ad-secondary" disabled={busy || alasan.trim().length < 10 || !jumlah || !tampil.length || pilih.size > MAKS_PILIH} onClick={() => unduh("pdf")}>Cetak / PDF</button>
              </>
            ) : (
              <button className="ad-primary" disabled={busy || alasan.trim().length < 10 || !jumlah || !tampil.length || pilih.size > MAKS_PILIH} onClick={() => unduh("excel")}>Ajukan unduhan</button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
