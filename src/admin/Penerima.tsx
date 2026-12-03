import { useEffect, useMemo, useRef, useState } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import { fmt, useDesaIndex, loadSls } from "../data"
import { JENIS_LABEL, JENJANG, STATUS, STATUS_LABEL, type Jenis, type Penerima as P } from "../../shared/penerima.ts"
import { can, type User, useStore } from "../store"
import type { Prefill } from "../../shared/ktp.ts"
import PenerimaForm from "./PenerimaForm"
import BerkasPanel, { Avatar } from "./berkas"
import ImporExcel from "./ImporExcel"
import ScanKtp, { type ScanItem } from "./ScanKtp"
import { Badge, DataTable, Drawer, Meter, Pager, Rincian, useConfirm } from "./ui"
import { unique, useKembaliMenutup, useMyDesa, waktuRelatif } from "./shared"

export default function Penerima({ user, jenis = "beasiswa" }: { user: User; jenis?: Jenis }) {
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [scanning, setScanning] = useState(false)
  const [importing, setImporting] = useState(false)
  const [prefill, setPrefill] = useState<Prefill | undefined>()
  const [notice, setNotice] = useState<string | null>(null)
  const [scanItems, setScanItems] = useState<ScanItem[]>([])
  const [fromScan, setFromScan] = useState<string | null>(null) // item scan yang sedang diperiksa di form
  const items = useRef(scanItems)
  items.current = scanItems
  useEffect(() => () => items.current.forEach((x) => URL.revokeObjectURL(x.url)), [])
  useKembaliMenutup(editing ? "form" : scanning ? "scan" : importing ? "impor" : "", () => {
    if (editing) (setEditing(null), setPrefill(undefined), setFromScan(null))
    else if (scanning) (setScanning(false), setScanItems([]))
    else setImporting(false)
  })

  if (importing) return <ImporExcel jenis={jenis} onBack={() => setImporting(false)} onDone={(msg) => (setImporting(false), setNotice(msg))} />
  if (scanning && !editing)
    return (
      <ScanKtp
        jenis={jenis}
        items={scanItems}
        setItems={setScanItems}
        onBack={() => (setScanning(false), setScanItems([]))}
        onManual={() => (setScanning(false), setEditing("new"))}
        onOpen={(item) => (setPrefill(item.prefill), setFromScan(item.id), setEditing("new"))}
        onSaved={(msg) => setNotice(msg)}
      />
    )
  if (editing)
    return (
      <PenerimaForm
        user={user}
        jenis={jenis}
        id={editing === "new" ? null : editing}
        prefill={editing === "new" ? prefill : undefined}
        onOpen={setEditing}
        onDone={(msg) => {
          if (fromScan && msg) setScanItems((prev) => prev.map((x) => (x.id === fromScan ? { ...x, status: "tersimpan", pesan: "Disimpan lewat form." } : x)))
          setEditing(null)
          setPrefill(undefined)
          setFromScan(null)
          if (!fromScan) setNotice(msg ?? null)
        }}
      />
    )
  return (
    <Daftar
      user={user}
      jenis={jenis}
      notice={notice}
      onNew={() => (setNotice(null), setEditing("new"))}
      onScan={() => (setNotice(null), setScanning(true))}
      onImport={() => (setNotice(null), setImporting(true))}
      onEdit={(id) => (setNotice(null), setEditing(id))}
    />
  )
}

type DaftarProps = { user: User; jenis: Jenis; notice: string | null; onNew: () => void; onScan: () => void; onImport: () => void; onEdit: (id: string) => void }

function Daftar({ user, jenis, notice, onNew, onScan, onImport, onEdit }: DaftarProps) {
  const mine = useMyDesa(user)
  const all = useDesaIndex()
  const { fitur } = useStore()
  const bisaImpor = !!fitur.impor_excel
  const bisaScan = jenis === "beasiswa" && !!fitur.scan_ktp
  const [q, setQ] = useState("")
  const [dq, setDq] = useState("")
  const [jenjang, setJenjang] = useState("")
  const [status, setStatus] = useState("")
  const [kab, setKab] = useState("")
  const [kec, setKec] = useState("")
  const [detail, setDetail] = useState<P | null>(null)
  const [luar, setLuar] = useState(false)
  const [kurang, setKurang] = useState(() => location.hash.endsWith("/kurang")) // dibuka dari "Perlu diperiksa"
  const [sampah, setSampah] = useState(false)
  const [rows, setRows] = useState<P[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [per, setPer] = useState(25)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const token = useRef(0)
  const { tanya, dialog: dlgKonfirm } = useConfirm()
  const beasiswa = jenis === "beasiswa"

  useEffect(() => {
    const t = setTimeout(() => (setDq(q.trim()), setPage(1)), 300)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => setPage(1), [jenjang, status, kab, kec, luar, kurang, sampah, per])

  useEffect(() => {
    const my = ++token.current
    setLoading(true)
    const p = new URLSearchParams({ offset: String((page - 1) * per), limit: String(per), jenis })
    for (const [k, v] of Object.entries({ q: dq, jenjang, status, kab, kec, luar: luar ? "1" : "", kurang: kurang ? "1" : "", sampah: sampah ? "1" : "" })) if (v) p.set(k, v)
    api<{ total: number; rows: P[] }>("GET", `/api/penerima?${p}`).then(({ data }) => {
      if (my !== token.current) return // jawaban basi: saringan sudah berganti
      if (data.error) setError(data.error)
      else (setError(null), setTotal(data.total), setRows(data.rows))
      setLoading(false)
    })
  }, [jenis, dq, jenjang, status, kab, kec, luar, kurang, sampah, page, per, reload])

  const places = useMemo(() => new Map((all ?? []).map((d) => [d.code, d])), [all])
  const kabs = useMemo(() => unique(mine ?? [], "kab"), [mine])
  const kecs = useMemo(() => unique((mine ?? []).filter((d) => !kab || d.kab === kab), "kec"), [mine, kab])
  const filtered = !!(dq || jenjang || status || kab || kec || luar || kurang || sampah)

  const aksi = async (id: string, path: string, method = "POST", body?: unknown) => {
    const { data } = await api(method, `/api/penerima/${id}${path}`, body ?? {})
    if (data.error) setError(data.error)
    else (setError(null), setDetail(null), setReload((n) => n + 1))
  }
  const hapus = (p: P) => tanya(`Pindahkan ${p.nama} ke Sampah?`, "Data tidak hilang: tidak lagi dihitung di peta dan ringkasan, dan bisa dipulihkan dari menu Sampah.", "Pindahkan ke Sampah", () => aksi(p.id, "", "DELETE"), true)
  const hapusPermanen = (p: P) => tanya(`Hapus permanen ${p.nama}?`, "Data dan riwayatnya dihapus selamanya dan tidak bisa dikembalikan.", "Hapus permanen", () => aksi(p.id, "/permanen", "DELETE"), true)

  const tone = (p: P) => (p.luar ? "orange" : p.masuk ? "blue" : undefined)
  const bolehHapus = (p: P) => !p.luar && can(user, "hapus") && (user.role !== "koor_kec" || p.oleh === user.nama)
  const nama = JENIS_LABEL[jenis].toLowerCase()

  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">{JENIS_LABEL[jenis]}</h1>
          <p className="ad-sub">{sampah ? "Data yang dipindahkan ke Sampah." : beasiswa ? "Daftar penerima beasiswa di wilayah Anda." : "Daftar relawan di wilayah Anda."}</p>
        </div>
        {can(user, "tulis") && (
          <div className="ad-actions">
            {bisaImpor && <button className="ad-secondary" onClick={onImport}><Icon name="upload" size={16} /> Impor Excel</button>}
            {bisaScan && <button className="ad-secondary" onClick={onScan}><Icon name="camera" size={16} /> Scan KTP</button>}
            <button className="ad-primary" onClick={onNew}><Icon name="plus" size={16} /> Tambah {beasiswa ? "penerima" : nama}</button>
          </div>
        )}
      </div>
      {notice && <p className="ad-info" role="status">{notice}</p>}

      <div className="ad-filters">
        <label className="ad-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={beasiswa ? "Cari nama, sekolah, atau NIK 16 digit" : "Cari nama atau NIK 16 digit"} aria-label="Cari" />
        </label>
        {beasiswa && (
          <>
            <select aria-label="Jenjang" value={jenjang} onChange={(e) => setJenjang(e.target.value)}>
              <option value="">Semua jenjang</option>
              {JENJANG.map((j) => <option key={j}>{j}</option>)}
            </select>
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Semua status</option>
              {STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </>
        )}
        {kabs.length > 1 && (
          <select aria-label="Kabupaten/kota" value={kab} onChange={(e) => (setKab(e.target.value), setKec(""))}>
            <option value="">Semua kabupaten/kota</option>
            {kabs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
          </select>
        )}
        {kecs.length > 1 && (
          <select aria-label="Kecamatan" value={kec} onChange={(e) => setKec(e.target.value)}>
            <option value="">Semua kecamatan</option>
            {kecs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
          </select>
        )}
      </div>
      <div className="ad-toolbar">
        <div className="ad-chips" role="group" aria-label="Saringan cepat">
          {can(user, "tulis") && <button className={luar ? "on" : ""} aria-pressed={luar} onClick={() => setLuar(!luar)}>Di luar wilayah saya</button>}
          <button className={kurang ? "on" : ""} aria-pressed={kurang} onClick={() => setKurang(!kurang)}>Belum lengkap</button>
          {can(user, "hapus") && <button className={sampah ? "on" : ""} aria-pressed={sampah} onClick={() => setSampah(!sampah)}><Icon name="trash" size={14} /> Sampah</button>}
        </div>
        <div className="ad-legend" aria-label="Arti warna baris">
          <span><i className="o" />Oranye: kiriman Anda ke wilayah lain</span>
          <span><i className="b" />Biru: kiriman wilayah lain untuk Anda</span>
        </div>
      </div>

      {error && <p className="ad-error" role="alert">{error}</p>}
      <DataTable
        caption={`Daftar ${nama}`}
        loading={loading}
        rows={rows}
        rowKey={(p) => p.id}
        rowTone={tone}
        onRowClick={setDetail}
        empty={filtered ? "Tidak ada data yang cocok dengan saringan ini." : <>{beasiswa ? "Belum ada data." : "Belum ada relawan."} Tekan <strong>{beasiswa ? "Tambah penerima" : `Tambah ${nama}`}</strong>{bisaScan && <>, <strong>Scan KTP</strong></>}{bisaImpor && <>, <strong>Impor Excel</strong></>} untuk memulai.</>}
        cols={[
          { key: "nama", head: "Nama", cell: (p) => (
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {beasiswa && <Avatar foto={p.foto} nama={p.nama} />}
              <div>
              <strong>{p.nama}</strong>
              <small className="mono">{p.nik}</small>
              {(p.luar || p.masuk) && (
                <span className="ad-chips-inline" style={{ marginTop: 4 }}>
                  {p.luar && <Badge tone="orange">Dikirim ke wilayah lain</Badge>}
                  {p.masuk && <Badge tone="blue">Kiriman wilayah lain</Badge>}
                </span>
              )}
              </div>
            </div>
          ) },
          { key: "wil", head: "Wilayah", cell: (p) => { const d = places.get(p.desa); return d ? (<>{d.name}<small>Kec. {d.kecName}, {d.kabName}</small></>) : p.desa } },
          beasiswa
            ? { key: "sek", head: "Sekolah", cell: (p) => (p.sekolah ? (<>{p.sekolah}<small>{[p.jenjang, p.kelas].filter(Boolean).join(" ")}</small></>) : <span className="ad-muted">Belum diisi</span>) }
            : { key: "alamat", head: "Alamat", cell: (p) => (p.alamat ? (<>{p.alamat}<small>{p.rt || p.rw ? `RT ${p.rt || "-"} / RW ${p.rw || "-"}` : ""}</small></>) : <span className="ad-muted">Belum diisi</span>) },
          { key: "hp", head: "Kontak", cell: (p) => p.hp ? (<>{p.hp}{p.hp.startsWith("0") && !p.hp.includes("•") && <small><a href={`https://wa.me/62${p.hp.slice(1)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>WhatsApp</a></small>}</>) : <span className="ad-muted">–</span> },
          { key: "leng", head: "Kelengkapan", cell: (p) => <Meter persen={p.lengkap} title={p.kurang.length ? `Belum diisi: ${p.kurang.join(", ")}` : "Lengkap"} /> },
          ...(beasiswa ? [{ key: "st", head: "Status", cell: (p: P) => <Badge tone={p.status === "aktif" ? "green" : undefined}>{STATUS_LABEL[p.status]}</Badge> }] : []),
          { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (p) =>
            sampah ? (
              <div className="ad-actions">
                <button className="ad-secondary ad-sm" onClick={() => aksi(p.id, "/pulihkan")}>Pulihkan</button>
                {user.role === "superadmin" && <button className="ad-danger ad-sm" onClick={() => hapusPermanen(p)}>Hapus permanen</button>}
              </div>
            ) : (
              <div className="ad-actions">
                {!p.luar && can(user, "tulis") && <button className="ad-secondary ad-sm" onClick={() => onEdit(p.id)}><Icon name="edit" size={14} /> Ubah</button>}
                {bolehHapus(p) && <button className="ad-danger ad-sm" onClick={() => hapus(p)} aria-label={`Hapus ${p.nama}`}><Icon name="trash" size={14} /> Hapus</button>}
              </div>
            ) },
        ]}
      />
      <Pager total={total} page={page} per={per} onPage={setPage} onPer={setPer} />
      <span className="ad-sr" aria-live="polite">{!loading && `${fmt(total)} data`}</span>
      {dlgKonfirm}
      {detail && (
        <DetailPenerima
          user={user}
          p={detail}
          place={places.get(detail.desa)}
          onClose={() => setDetail(null)}
          onEdit={!detail.luar && !sampah && can(user, "tulis") ? () => (setDetail(null), onEdit(detail.id)) : undefined}
          onDelete={!sampah && bolehHapus(detail) ? () => (setDetail(null), hapus(detail)) : undefined}
        />
      )}
    </>
  )
}

const JK = { L: "Laki-laki", P: "Perempuan" } as const
const tglID = (iso: string) => (iso ? iso.split("-").reverse().join("-") : "")
const umurDari = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  const n = new Date()
  return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0)
}

/** Rincian satu data. Tanggal lahir, jenis kelamin, dan umur dibaca dari NIK, jadi tidak pernah diisi manual. */
export function DetailPenerima({ user, p, place, onClose, onEdit, onDelete }: { user: User; p: P; place?: { name: string; kecName: string; kabName: string }; onClose: () => void; onEdit?: () => void; onDelete?: () => void }) {
  const [riwayat, setRiwayat] = useState<{ ts: string; oleh: string; kolom: string; lama: string; baru: string }[] | null>(null)
  useEffect(() => {
    if (p.luar) return setRiwayat([])
    api<{ rows: NonNullable<typeof riwayat> }>("GET", `/api/penerima/${p.id}/riwayat`).then(({ data }) => setRiwayat(data.rows ?? []))
  }, [p.id])
  const beasiswa = p.jenis === "beasiswa"
  const [namaSls, setNamaSls] = useState("")
  useEffect(() => {
    setNamaSls("")
    if (p.sls) loadSls(p.desa).then((d) => setNamaSls(d.find((s) => s.code === p.sls)?.name ?? p.sls))
  }, [p.desa, p.sls])
  return (
    <Drawer
      title={p.nama}
      sub={<>{JENIS_LABEL[p.jenis]} · <span className="mono">{p.nik}</span></>}
      onClose={onClose}
      footer={
        <div className="ad-actions">
          {onEdit && <button className="ad-primary" onClick={onEdit}><Icon name="edit" size={16} /> Ubah data</button>}
          {onDelete && <button className="ad-danger" onClick={onDelete}><Icon name="trash" size={16} /> Hapus</button>}
          <button className="ad-secondary" onClick={onClose}>Tutup</button>
        </div>
      }
    >
      {(p.luar || p.masuk) && (
        <p className={p.luar ? "ad-warn" : "ad-info"} style={p.masuk ? { background: "var(--blue-soft)", borderColor: "var(--blue-line)", color: "var(--blue)" } : undefined}>
          {p.luar ? "Data ini milik wilayah lain. Anda hanya bisa melihatnya; akun wilayah itu yang mengelola." : "Data ini dikirim dari akun wilayah lain untuk wilayah Anda."}
        </p>
      )}
      <Rincian judul="Identitas (dari NIK)" items={[
        ["Jenis kelamin", JK[p.jk]], ["Tanggal lahir", tglID(p.lahir)], ["Umur", `${umurDari(p.lahir)} tahun`], ["Tempat lahir", p.tempat], ["No. KK", p.kk],
      ]} />
      <Rincian judul="Alamat" items={[
        ["Alamat", p.alamat], ["Dusun", p.dusun], ["SLS", namaSls], ["RT / RW", p.rt || p.rw ? `${p.rt || "-"} / ${p.rw || "-"}` : ""],
        ["Desa/kelurahan", place?.name ?? p.desa], ["Kecamatan", place?.kecName ?? ""], ["Kabupaten/kota", place?.kabName ?? ""],
        ["Koordinat rumah", p.lat != null && p.lng != null ? `${p.lat}, ${p.lng}` : ""],
      ]} />
      {beasiswa && (
        <>
          <Rincian judul="Sekolah dan beasiswa" items={[
            ["Sekolah", p.sekolah], ["NISN / NIM", p.nisn], ["Jurusan", p.jurusan], ["Halaman publik", !p.setujuPublik ? "Nama tidak ditampilkan" : p.setujuProfil ? "Nama, foto, dan rincian boleh ditampilkan" : "Nama boleh ditampilkan, tanpa foto"], ["Jenjang / kelas", [p.jenjang, p.kelas].filter(Boolean).join(" ")], ["Program", p.program], ["Tahun", p.tahun ?? ""],
            ["Nominal", p.nominal != null ? `Rp ${p.nominal.toLocaleString("id-ID")}` : ""], ["Periode", p.mulai || p.selesai ? `${tglID(p.mulai) || "?"} s.d. ${tglID(p.selesai) || "?"}` : ""],
            ["Status", STATUS_LABEL[p.status] + (p.alasan ? ` (${p.alasan})` : "")],
          ]} />
          <Rincian judul="Keluarga" items={[["Wali", p.wali], ["Hubungan", p.hubungan], ["HP wali", p.hpWali], ["Pekerjaan wali", p.kerjaWali], ["Kondisi", p.kondisi.join(", ")]]} />
        </>
      )}
      <Rincian judul="Kontak" items={[
        ["Email", p.email],
        ["Telepon", p.hp ? <>{p.hp}{p.hp.startsWith("0") && !p.hp.includes("•") && <> · <a href={`https://wa.me/62${p.hp.slice(1)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>WhatsApp</a></>}</> : ""],
        ...(Object.entries(p.sosmed) as [string, string][]).map(([k, url]): [string, React.ReactNode] => [k, <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>{url}</a>]),
      ]} />
      <Rincian judul="Catatan data" items={[
        ["Kelengkapan", <Meter persen={p.lengkap} title={p.kurang.join(", ")} />], ...(beasiswa ? [] : [["Persetujuan data", p.setujuData ? `Setuju, dicatat ${tglID(p.setujuData.slice(0, 10))}` : "Belum dicatat"] as [string, string]]), ["Belum diisi", p.kurang.join(", ")], ["Catatan", p.catatan],
        ["Sumber", p.sumber === "scan" ? "Scan KTP" : p.sumber === "excel" ? "Impor Excel" : "Input manual"], ["Dibuat oleh", p.oleh], ["Terakhir diubah", waktuRelatif(p.diubah)],
      ]} />
      {beasiswa && <section className="ad-rincian">
        <h3>Foto dan berkas</h3>
        <BerkasPanel id={p.id} boleh={false} sensitif={can(user, "berkas.sensitif") && !p.luar && (user.role !== "koor_desa" || p.oleh === user.nama)} />
      </section>}
      {!p.luar && (
        <section className="ad-rincian">
          <h3>Riwayat perubahan</h3>
          {!riwayat ? <p className="ad-muted">Memuat…</p> : riwayat.length === 0 ? <p className="ad-muted">Belum ada perubahan sejak dibuat.</p> : (
            <ul className="ad-recent">
              {riwayat.slice(0, 12).map((r, i) => <li key={i}><strong>{r.kolom}</strong> {r.lama || r.baru ? `${r.lama || "kosong"} → ${r.baru || "kosong"}` : "diubah"} <small>· {r.oleh}, {waktuRelatif(r.ts)}</small></li>)}
            </ul>
          )}
        </section>
      )}
    </Drawer>
  )
}
