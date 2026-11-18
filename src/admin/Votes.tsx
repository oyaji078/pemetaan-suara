import { useMemo, useState, type FormEvent } from "react"
import { Icon } from "../Icon"
import { fmt, type Desa } from "../data"
import { saveVotes, useStore, type User, type Vote } from "../store"
import { fmtDate, unique, useMyDesa } from "./shared"

type Filter = "semua" | "belum" | "sudah"
const PAGE = 40

export default function Votes({ user }: { user: User }) {
  const { votes } = useStore()
  const all = useMyDesa(user)
  const [kab, setKab] = useState("")
  const [kec, setKec] = useState("")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<Filter>("semua")
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const kabs = useMemo(() => (all ? unique(all, "kab") : []), [all])
  const kecs = useMemo(() => (all ? unique(all.filter((d) => !kab || d.kab === kab), "kec") : []), [all, kab])
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (all ?? []).filter(
      (d) =>
        (!kab || d.kab === kab) &&
        (!kec || d.kec === kec) &&
        (filter === "semua" || (filter === "sudah") === !!votes[d.code]) &&
        d.name.toLowerCase().includes(needle),
    )
  }, [all, kab, kec, q, filter, votes])

  if (all === undefined) return <p className="ad-muted">Memuat…</p>
  if (all === null) return <p className="ad-error">Daftar desa gagal dimuat. Muat ulang halaman.</p>

  const filled = all.filter((d) => votes[d.code]).length
  const narrow = (set: () => void) => () => (set(), setLimit(PAGE), setOpen(null))
  const manyAreas = all.length > 12

  return (
    <>
      <h1 className="ad-title">{user.role === "koordinator" ? "Desa Saya" : "Data Suara"}</h1>
      <p className="ad-muted">
        {fmt(filled)} dari {fmt(all.length)} desa/kelurahan sudah diisi. Ketuk sebuah desa untuk mengisi atau mengubah angkanya.
      </p>

      <div className="ad-filters">
        <div className="ad-chips" role="group" aria-label="Tampilkan">
          {(["semua", "belum", "sudah"] as const).map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={narrow(() => setFilter(f))}>
              {f === "semua" ? "Semua" : f === "belum" ? "Belum diisi" : "Sudah diisi"}
            </button>
          ))}
        </div>
        {manyAreas && (
          <>
            {kabs.length > 1 && (
              <select aria-label="Kabupaten/kota" value={kab} onChange={(e) => narrow(() => (setKab(e.target.value), setKec("")))()}>
                <option value="">Semua kabupaten/kota</option>
                {kabs.map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label}
                  </option>
                ))}
              </select>
            )}
            <select aria-label="Kecamatan" value={kec} onChange={(e) => narrow(() => setKec(e.target.value))()}>
              <option value="">Semua kecamatan</option>
              {kecs.map((k) => (
                <option key={k.code} value={k.code}>
                  {k.label}
                </option>
              ))}
            </select>
            <label className="ad-search">
              <Icon name="search" size={18} />
              <input value={q} onChange={(e) => narrow(() => setQ(e.target.value))()} placeholder="Cari nama desa…" />
            </label>
          </>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="ad-empty">
          {filter === "belum" ? "Semua desa di sini sudah diisi. 🎉" : "Tidak ada desa yang cocok."}
        </p>
      ) : (
        <ul className="ad-list">
          {rows.slice(0, limit).map((d) => (
            <li key={d.code}>
              <DesaRow
                desa={d}
                vote={votes[d.code]}
                user={user}
                open={open === d.code}
                justSaved={saved === d.code}
                onToggle={() => setOpen(open === d.code ? null : d.code)}
                onSaved={() => {
                  setOpen(null)
                  setSaved(d.code)
                  setTimeout(() => setSaved((s) => (s === d.code ? null : s)), 3000)
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {rows.length > limit && (
        <button className="ad-secondary" onClick={() => setLimit(limit + PAGE)}>
          Tampilkan {Math.min(PAGE, rows.length - limit)} lagi (sisa {rows.length - limit})
        </button>
      )}
    </>
  )
}

type RowProps = { desa: Desa; vote?: Vote; user: User; open: boolean; justSaved: boolean; onToggle: () => void; onSaved: () => void }

function DesaRow({ desa, vote, user, open, justSaved, onToggle, onSaved }: RowProps) {
  const [kk, setKk] = useState(vote ? String(vote.kk) : "")
  const [votes, setVotes] = useState(vote ? String(vote.votes) : "")
  const [error, setError] = useState<string | null>(null)
  const percent = vote && vote.kk ? Math.round((vote.votes / vote.kk) * 100) : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!kk.trim() || !votes.trim()) return setError("Isi kedua angka.")
    const message = saveVotes(user, desa.code, Number(kk), Number(votes))
    setError(message)
    if (!message) onSaved()
  }

  return (
    <div className={`ad-row ${open ? "open" : ""}`}>
      <button className="ad-row-head" onClick={onToggle} aria-expanded={open}>
        <span className="ad-row-name">
          <strong>{desa.name}</strong>
          <small>
            Kec. {desa.kecName} · {desa.kabName}
          </small>
        </span>
        {justSaved ? (
          <span className="ad-chip ok">
            <Icon name="check" size={14} /> Tersimpan
          </span>
        ) : vote ? (
          <span className="ad-chip done">Sudah diisi · {percent}%</span>
        ) : (
          <span className="ad-chip todo">Belum diisi</span>
        )}
      </button>

      {open && (
        <form className="ad-form" onSubmit={submit}>
          <label>
            Jumlah KK
            <input inputMode="numeric" value={kk} onChange={(e) => setKk(e.target.value)} autoFocus />
          </label>
          <label>
            Jumlah suara
            <input inputMode="numeric" value={votes} onChange={(e) => setVotes(e.target.value)} />
          </label>
          {error && <p className="ad-error" role="alert">{error}</p>}
          {vote && (
            <p className="ad-muted">
              Sekarang: {fmt(vote.kk)} KK, {fmt(vote.votes)} suara
              {vote.by === "demo" ? " (data DEMO)" : ` · diubah ${vote.by}, ${fmtDate(vote.at)}`}
            </p>
          )}
          <div className="ad-actions">
            <button className="ad-primary" type="submit">
              Simpan
            </button>
            <button className="ad-secondary" type="button" onClick={onToggle}>
              Batal
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
