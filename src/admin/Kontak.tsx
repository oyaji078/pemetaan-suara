import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Icon } from "../Icon"
import { api } from "../api"
import type { Kontak } from "../../shared/kunjungan.ts"
import { SOSMED_LABEL, type SosmedKind } from "../../shared/penerima.ts"
import { can, type User } from "../store"
import { DataTable, Drawer, Pager, Rincian, useConfirm } from "./ui"
import { unique, useKembaliMenutup, useMyDesa } from "./shared"

const SOSMED: SosmedKind[] = ["instagram", "facebook", "tiktok"]

/** Kontak person per desa: nomor, WhatsApp, dan tautan sosial media. */
export default function KontakPage({ user }: { user: User }) {
  const mine = useMyDesa(user)
  const [q, setQ] = useState("")
  const [dq, setDq] = useState("")
  const [rows, setRows] = useState<Kontak[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [per, setPer] = useState(25)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Kontak | "baru" | null>(null)
  const [reload, setReload] = useState(0)
  const places = useMemo(() => new Map((mine ?? []).map((d) => [d.code, d])), [mine])
  const { tanya, dialog } = useConfirm()
  const [detail, setDetail] = useState<Kontak | null>(null)
  useKembaliMenutup(editing ? "form" : "", () => (setEditing(null), setReload((n) => n + 1)))

  useEffect(() => {
    const t = setTimeout(() => (setDq(q.trim()), setPage(1)), 300)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => setPage(1), [per])
  useEffect(() => {
    let live = true
    setLoading(true)
    const p = new URLSearchParams({ offset: String((page - 1) * per), limit: String(per) })
    if (dq) p.set("q", dq)
    api<{ total: number; rows: Kontak[] }>("GET", `/api/kontak?${p}`).then(({ data }) => {
      if (!live) return
      data.error ? setError(data.error) : (setError(null), setRows(data.rows), setTotal(data.total))
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [dq, page, per, reload])

  if (mine === undefined) return <p className="ad-muted">Memuat…</p>
  if (mine === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>
  if (editing) return <KontakForm user={user} initial={editing === "baru" ? null : editing} onDone={() => (setEditing(null), setReload((n) => n + 1))} />

  const hapus = (k: Kontak) =>
    tanya(`Hapus kontak ${k.nama}?`, "Kunjungan yang pernah memakai kontak ini tetap ada, hanya tautan kontaknya yang hilang.", "Hapus kontak", async () => {
      const { data } = await api("DELETE", `/api/kontak/${k.id}`)
      data.error ? setError(data.error) : setReload((n) => n + 1)
    }, true)

  return (
    <>
      <div className="ad-toolbar">
        <label className="ad-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama atau jabatan" aria-label="Cari kontak" />
        </label>
        {can(user, "tulis") && <button className="ad-primary" onClick={() => setEditing("baru")}><Icon name="plus" size={16} /> Tambah kontak</button>}
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      <DataTable
        caption="Daftar kontak person"
        loading={loading}
        rows={rows}
        rowKey={(k) => k.id}
        onRowClick={setDetail}
        empty={dq ? "Tidak ada kontak yang cocok." : "Belum ada kontak. Kontak juga tersimpan otomatis saat Anda mencatat kunjungan."}
        cols={[
          { key: "nama", head: "Nama", cell: (k) => (<><strong>{k.nama}</strong>{k.jabatan && <small>{k.jabatan}</small>}</>) },
          { key: "wil", head: "Desa", cell: (k) => { const d = places.get(k.desa); return d ? (<>{d.name}<small>Kec. {d.kecName}</small></>) : k.desa } },
          { key: "hp", head: "Telepon", cell: (k) => (k.hp ? (<>{k.hp}{k.hp.startsWith("0") && !k.hp.includes("•") && <small><a href={`https://wa.me/62${k.hp.slice(1)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>WhatsApp</a></small>}</>) : <span className="ad-muted">–</span>) },
          { key: "sos", head: "Media sosial", cell: (k) => { const e = Object.entries(k.sosmed) as [SosmedKind, string][]; return e.length ? e.map(([s, url]) => <a key={s} href={url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)", marginRight: 10 }}>{SOSMED_LABEL[s]}</a>) : <span className="ad-muted">–</span> } },
          { key: "aksi", head: <span className="ad-sr">Aksi</span>, className: "aksi", cell: (k) => can(user, "tulis") && (
            <div className="ad-actions">
              <button className="ad-secondary ad-sm" onClick={() => setEditing(k)}><Icon name="edit" size={14} /> Ubah</button>
              <button className="ad-danger ad-sm" onClick={() => hapus(k)} aria-label={`Hapus ${k.nama}`}><Icon name="trash" size={14} /> Hapus</button>
            </div>
          ) },
        ]}
      />
      <Pager total={total} page={page} per={per} onPage={setPage} onPer={setPer} />
      {dialog}
      {detail && (
        <Drawer
          title={detail.nama}
          sub={detail.jabatan}
          onClose={() => setDetail(null)}
          footer={can(user, "tulis") && (
            <div className="ad-actions">
              <button className="ad-primary" onClick={() => (setDetail(null), setEditing(detail))}><Icon name="edit" size={16} /> Ubah</button>
              <button className="ad-danger" onClick={() => (setDetail(null), hapus(detail))}><Icon name="trash" size={16} /> Hapus</button>
              <button className="ad-secondary" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          )}
        >
          <Rincian judul="Kontak person" items={[
            ["Jabatan", detail.jabatan], ["Desa/kelurahan", places.get(detail.desa)?.name ?? detail.desa], ["Kecamatan", places.get(detail.desa)?.kecName ?? ""],
            ["Telepon", detail.hp], ...(Object.entries(detail.sosmed) as [SosmedKind, string][]).map(([s, url]): [string, React.ReactNode] => [SOSMED_LABEL[s], <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand)" }}>{url}</a>]),
          ]} />
        </Drawer>
      )}
    </>
  )
}

function KontakForm({ user, initial, onDone }: { user: User; initial: Kontak | null; onDone: () => void }) {
  const mine = useMyDesa(user) ?? []
  const first = mine.find((d) => d.code === initial?.desa)
  const [kab, setKab] = useState(first?.kab ?? (unique(mine, "kab").length === 1 ? mine[0]?.kab ?? "" : ""))
  const [kec, setKec] = useState(first?.kec ?? "")
  const [desa, setDesa] = useState(initial?.desa ?? "")
  const [v, setV] = useState({ nama: initial?.nama ?? "", jabatan: initial?.jabatan ?? "", hp: initial?.hp ?? "", instagram: initial?.sosmed.instagram ?? "", facebook: initial?.sosmed.facebook ?? "", tiktok: initial?.sosmed.tiktok ?? "" })
  const [error, setError] = useState<string | null>(null)
  const kabs = useMemo(() => unique(mine, "kab"), [mine])
  const kecs = useMemo(() => unique(mine.filter((d) => d.kab === kab), "kec"), [mine, kab])
  const desas = useMemo(() => mine.filter((d) => d.kec === kec), [mine, kec])
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const body = { desa, nama: v.nama, jabatan: v.jabatan, hp: v.hp, sosmed: { instagram: v.instagram, facebook: v.facebook, tiktok: v.tiktok } }
    const { data } = await api(initial ? "PUT" : "POST", initial ? `/api/kontak/${initial.id}` : "/api/kontak", body)
    data.error ? setError(data.error) : onDone()
  }

  return (
    <form className="ad-card ad-form" onSubmit={submit} noValidate>
      <button type="button" className="ad-back" onClick={onDone}>
        <Icon name="chevron" size={16} /> Kembali
      </button>
      <h2>{initial ? `Ubah ${initial.nama}` : "Tambah kontak person"}</h2>
      <div className="ad-formgrid">
      {kabs.length > 1 && (
        <label>Kabupaten/kota
          <select value={kab} onChange={(e) => (setKab(e.target.value), setKec(""), setDesa(""))}>
            <option value="">Pilih kabupaten/kota</option>
            {kabs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
          </select>
        </label>
      )}
      <label>Kecamatan
        <select value={kec} disabled={!kab} onChange={(e) => (setKec(e.target.value), setDesa(""))}>
          <option value="">Pilih kecamatan</option>
          {kecs.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
      </label>
      <label>Desa/kelurahan
        <select value={desa} disabled={!kec} onChange={(e) => setDesa(e.target.value)}>
          <option value="">Pilih desa/kelurahan</option>
          {desas.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
      </label>
      <label>Nama<input {...bind("nama")} autoComplete="off" /></label>
      <label>Jabatan<input {...bind("jabatan")} placeholder="mis. Kepala Dusun, Ketua RT" /></label>
      <label>No. HP / WhatsApp<input {...bind("hp")} inputMode="tel" placeholder="081234567890" /></label>
      {SOSMED.map((k) => (
        <label key={k}>{SOSMED_LABEL[k]}<input {...bind(k)} autoCapitalize="none" placeholder="@akun atau tautan profil" /></label>
      ))}
      </div>
      {error && <p className="ad-error" role="alert">{error}</p>}
      <div className="ad-actions">
        <button className="ad-primary" type="submit">Simpan</button>
        <button className="ad-secondary" type="button" onClick={onDone}>Batal</button>
      </div>
    </form>
  )
}
