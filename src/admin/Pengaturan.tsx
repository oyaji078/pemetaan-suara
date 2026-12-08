import { useCallback, useEffect, useState, type FormEvent } from "react"
import { api } from "../api"
import { kompres } from "./berkas"
import { fmt, loadDesaIndex } from "../data"
import { MAKS_SALURAN, SALURAN, type JenisSaluran, type Saluran } from "../../shared/kontak-admin.ts"

type Program = { id: string; nama: string; tahun: number | null; nominal: number | null; kuota: number | null; aktif: boolean }
const kosong = { nama: "", tahun: "", nominal: "", kuota: "" }

type GeoStatus = { dibuat: string; jumlah: { adm3: number; adm4: number; adm5: number; total: number }; tanpaSls: { kab: string; n: number }[]; totalDesa: number; totalKec: number }
function useGeoStatus() {
  const [st, setSt] = useState<GeoStatus | null>(null)
  useEffect(() => {
    Promise.all([fetch("/geo/MANIFEST.json").then((r) => r.json()), loadDesaIndex()]).then(([m, idx]) => {
      const ada = new Set(Object.keys(m.files as Record<string, unknown>).filter((k) => k.startsWith("adm5/")).map((k) => k.slice(5, -8)))
      const per = new Map<string, number>()
      for (const d of idx) if (!ada.has(d.code)) per.set(d.kabName, (per.get(d.kabName) ?? 0) + 1)
      setSt({ dibuat: m.dibuat, jumlah: m.jumlah, totalDesa: idx.length, totalKec: new Set(idx.map((d) => d.kec)).size, tanpaSls: [...per.entries()].map(([kab, n]) => ({ kab, n })).sort((a, b) => b.n - a.n) })
    }).catch(() => setSt(null))
  }, [])
  return st
}

/** Gambar latar header halaman beasiswa publik. Tanpa gambar, dipakai pola lengkung bawaan. */
function LatarBeasiswa() {
  const [diubah, setDiubah] = useState<string | null>(null)
  const [pesan, setPesan] = useState<{ galat?: boolean; teks: string } | null>(null)
  const [sibuk, setSibuk] = useState(false)
  const muat = useCallback(() => api<{ diubah: string }>("GET", "/api/tampilan/latar").then(({ data }) => setDiubah(data.diubah ?? "")), [])
  useEffect(() => void muat(), [muat])
  const kirim = async (metode: "PUT" | "DELETE", file?: File) => {
    setSibuk(true)
    setPesan(null)
    try {
      let gambar = ""
      if (file) {
        const blob = await kompres(file, "ktp") // sisi terpanjang 1280 px, di bawah 900 KB
        gambar = await new Promise<string>((ok, gagal) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result).split(",")[1])
          r.onerror = () => gagal(new Error("Gambar tidak bisa dibaca."))
          r.readAsDataURL(blob)
        })
      }
      const { data } = await api(metode, "/api/tampilan/latar", { gambar })
      if (data.error) setPesan({ galat: true, teks: data.error })
      else (setPesan({ teks: file ? "Gambar latar dipasang." : "Kembali ke latar bawaan." }), await muat())
    } catch (e) {
      setPesan({ galat: true, teks: e instanceof Error ? e.message : "Gambar tidak bisa dipakai." })
    }
    setSibuk(false)
  }
  return (
    <section className="ad-card">
      <h2>Gambar latar halaman beasiswa</h2>
      <p className="ad-muted">Tampil di belakang judul halaman publik. Pilih gambar melebar. Siapa pun bisa melihatnya, jadi jangan pakai foto orang tanpa persetujuan.</p>
      {diubah ? (
        <img src={`/api/publik/latar?v=${encodeURIComponent(diubah)}`} alt="Gambar latar yang sedang dipakai" style={{ width: "100%", maxWidth: 560, aspectRatio: "16 / 6", objectFit: "cover", borderRadius: 8 }} />
      ) : (
        <p>{diubah === null ? "Memuat…" : "Sedang memakai latar bawaan (pola lengkung)."}</p>
      )}
      <div className="ad-actions">
        <label style={{ display: "grid", gap: 6 }}>
          Pilih gambar (JPG, PNG, WebP)
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={sibuk} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) kirim("PUT", f) }} />
        </label>
        {diubah && <button className="ad-secondary" disabled={sibuk} onClick={() => kirim("DELETE")}>Pakai latar bawaan</button>}
      </div>
      {pesan && <p className={pesan.galat ? "ad-error" : "ad-info"} role="status">{pesan.teks}</p>}
    </section>
  )
}

/** Saluran pada tombol "Hubungi admin" di peta dan halaman beasiswa. */
function KontakAdmin() {
  const [rows, setRows] = useState<(Saluran & { key: string })[] | null>(null)
  const [pesan, setPesan] = useState<{ galat?: boolean; teks: string } | null>(null)
  const [sibuk, setSibuk] = useState(false)
  const baris = (s: Saluran) => ({ ...s, key: crypto.randomUUID() })
  useEffect(() => {
    api<{ rows: Saluran[] }>("GET", "/api/tampilan/kontak").then(({ data }) => (data.error ? setPesan({ galat: true, teks: data.error }) : setRows(data.rows.map(baris))))
  }, [])
  const ubah = (key: string, isian: Partial<Saluran>) => setRows((r) => r!.map((x) => (x.key === key ? { ...x, ...isian } : x)))
  const simpan = async (e: FormEvent) => {
    e.preventDefault()
    setSibuk(true)
    const { data } = await api("PUT", "/api/tampilan/kontak", { rows: rows!.map(({ jenis, isi, label }) => ({ jenis, isi, label })) })
    setPesan(data.error ? { galat: true, teks: data.error } : { teks: "Saluran kontak disimpan." })
    setSibuk(false)
  }
  return (
    <section className="ad-card">
      <h2>Hubungi admin</h2>
      <p className="ad-muted">Tampil untuk siapa saja, jadi pakai nomor atau akun layanan, bukan nomor pribadi. Tombolnya muncul di peta dan halaman beasiswa bila fitur "Tombol hubungi admin" menyala di menu Fitur.</p>
      {rows && (
        <form className="ad-form" onSubmit={simpan}>
          {rows.length === 0 && <p>Belum ada saluran.</p>}
          {rows.map((r, i) => (
            <div className="ad-formgrid ad-saluran" key={r.key}>
              <label>
                Saluran
                <select value={r.jenis} onChange={(e) => ubah(r.key, { jenis: e.target.value as JenisSaluran })}>
                  {Object.entries(SALURAN).map(([k, v]) => <option key={k} value={k}>{v.nama}</option>)}
                </select>
              </label>
              <label>Nomor, akun, atau alamat<input value={r.isi} required maxLength={200} placeholder={SALURAN[r.jenis].contoh} onChange={(e) => ubah(r.key, { isi: e.target.value })} /></label>
              <label>Nama tombol (boleh kosong)<input value={r.label} maxLength={40} placeholder={SALURAN[r.jenis].nama} onChange={(e) => ubah(r.key, { label: e.target.value })} /></label>
              <button type="button" className="ad-secondary" aria-label={`Hapus saluran ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Hapus</button>
            </div>
          ))}
          <div className="ad-actions">
            <button type="button" className="ad-secondary" disabled={rows.length >= MAKS_SALURAN} onClick={() => setRows([...rows, baris({ jenis: "wa", isi: "", label: "" })])}>Tambah saluran</button>
            <button type="submit" className="ad-primary" disabled={sibuk}>Simpan saluran</button>
          </div>
        </form>
      )}
      {pesan && <p className={pesan.galat ? "ad-error" : "ad-info"} role="status">{pesan.teks}</p>}
    </section>
  )
}

/** Pengaturan global (Superadmin). Sekarang: master program beasiswa, yang dipakai sebagai pilihan di form penerima (tahun dan nominal terisi otomatis). */
export default function Pengaturan() {
  const geo = useGeoStatus()
  const [rows, setRows] = useState<Program[] | null>(null)
  const [edit, setEdit] = useState<string | "baru" | null>(null)
  const [f, setF] = useState(kosong)
  const [error, setError] = useState<string | null>(null)
  const muat = useCallback(() => api<{ rows: Program[] }>("GET", "/api/program").then(({ data }) => setRows(data.rows ?? [])), [])
  useEffect(() => void muat(), [muat])

  const buka = (p?: Program) => {
    setError(null)
    setF(p ? { nama: p.nama, tahun: p.tahun?.toString() ?? "", nominal: p.nominal?.toString() ?? "", kuota: p.kuota?.toString() ?? "" } : kosong)
    setEdit(p?.id ?? "baru")
  }
  const simpan = async (e: FormEvent, aktif = true) => {
    e.preventDefault()
    const body = { nama: f.nama, tahun: f.tahun, nominal: f.nominal, kuota: f.kuota, aktif }
    const { data } = edit === "baru" ? await api("POST", "/api/program", body) : await api("PUT", `/api/program/${edit}`, body)
    if (data.error) return setError(data.error)
    setEdit(null)
    muat()
  }
  const ubahAktif = async (p: Program) => {
    await api("PUT", `/api/program/${p.id}`, { nama: p.nama, tahun: p.tahun, nominal: p.nominal, kuota: p.kuota, aktif: !p.aktif })
    muat()
  }

  return (
    <>
      <div className="ad-head">
        <h1 className="ad-title">Master data</h1>
        <button className="ad-primary" onClick={() => buka()}>Tambah program</button>
      </div>
      <p className="ad-muted">Master program beasiswa. Program yang nonaktif tidak muncul sebagai pilihan baru, tetapi data lama tetap utuh.</p>

      {edit && (
        <form className="ad-card glass ad-form" onSubmit={simpan}>
          <h2>{edit === "baru" ? "Program baru" : "Ubah program"}</h2>
          <label>Nama program<input value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} /></label>
          <div className="ad-grid2">
            <label>Tahun<input value={f.tahun} inputMode="numeric" onChange={(e) => setF({ ...f, tahun: e.target.value })} /></label>
            <label>Kuota<input value={f.kuota} inputMode="numeric" onChange={(e) => setF({ ...f, kuota: e.target.value })} /></label>
          </div>
          <label>Nominal per periode (Rp)<input value={f.nominal} inputMode="numeric" onChange={(e) => setF({ ...f, nominal: e.target.value })} /></label>
          {error && <p className="ad-error" role="alert">{error}</p>}
          <div className="ad-actions">
            <button className="ad-primary" type="submit">Simpan</button>
            <button className="ad-secondary" type="button" onClick={() => setEdit(null)}>Batal</button>
          </div>
        </form>
      )}

      <KontakAdmin />

      <LatarBeasiswa />

      <section className="ad-card">
        <h2>Data peta</h2>
        {!geo ? <p className="ad-muted">Memuat status…</p> : (
          <>
            <p className="ad-muted">Batas wilayah dijaga dengan daftar sidik jari berkas (MANIFEST): berkas hilang atau berubah diam-diam akan membuat pemeriksaan gagal. Dibuat {geo.dibuat}.</p>
            <div className="ad-kpis">
              <div className="ad-kpi"><span>Kecamatan</span><b>{fmt(geo.totalKec)}</b><small>{fmt(geo.jumlah.adm3)} berkas kabupaten/kota</small></div>
              <div className="ad-kpi"><span>Desa/kelurahan</span><b>{fmt(geo.totalDesa)}</b><small>{fmt(geo.jumlah.adm4)} berkas kecamatan</small></div>
              <div className="ad-kpi"><span>Batas RT/RW (SLS)</span><b>{fmt(geo.totalDesa - geo.tanpaSls.reduce((a, x) => a + x.n, 0))}</b><small>{fmt(geo.tanpaSls.reduce((a, x) => a + x.n, 0))} desa belum punya</small></div>
            </div>
            {geo.tanpaSls.length > 0 && <p className="ad-warn">Desa tanpa batas RT/RW: {geo.tanpaSls.map((x) => `${x.kab} (${x.n})`).join(", ")}. Data sumbernya (BPS) belum bisa diunduh; pengelola server bisa melengkapinya nanti.</p>}
          </>
        )}
      </section>

      {!rows ? <p className="ad-muted">Memuat…</p> : rows.length === 0 ? <p className="ad-empty">Belum ada program. Tekan "Tambah program".</p> : (
        <ul className="ad-list">
          {rows.map((p) => (
            <li key={p.id} className={`ad-user ${p.aktif ? "" : "off"}`}>
              <div>
                <strong>{p.nama}</strong>
                <small>{[p.tahun, p.nominal != null && `Rp ${fmt(p.nominal)}`, p.kuota != null && `kuota ${fmt(p.kuota)}`].filter(Boolean).join(" · ") || "Tanpa rincian"}{!p.aktif && " · nonaktif"}</small>
              </div>
              <div className="ad-actions">
                <button className="ad-secondary" onClick={() => buka(p)}>Ubah</button>
                <button className="ad-secondary" onClick={() => ubahAktif(p)}>{p.aktif ? "Nonaktifkan" : "Aktifkan"}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
