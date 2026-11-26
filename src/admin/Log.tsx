import { useEffect, useState } from "react"
import { api } from "../api"
import { AKSI_LABEL, AKSI_SENSITIF, aksiLabel } from "./aksi"
import { ROLE_LABEL, type Role, type User } from "../store"
import { DataTable, Pager } from "./ui"
import { fmtDate, useMyDesa, waktuRelatif, wilayahName } from "./shared"

type Baris = { id: number; ts: string; user_nama: string; role: Role; aksi: string; target_jenis: string; target_id: string; wilayah: string; detail: Record<string, unknown>; ip: string }
type Sorotan = { nikBuka: { nama: string; n: number }[]; loginGagal: { nama: string; n: number }[]; terkunci: number }

export default function Log({ user }: { user: User }) {
  const desa = useMyDesa(user)
  const [aksi, setAksi] = useState("")
  const [orang, setOrang] = useState("")
  const [dari, setDari] = useState("")
  const [sampai, setSampai] = useState("")
  const [page, setPage] = useState(1)
  const [per, setPer] = useState(50)
  const [data, setData] = useState<{ total: number; rows: Baris[] } | null>(null)
  const [sorot, setSorot] = useState<Sorotan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const semua = user.role === "superadmin"

  useEffect(() => {
    api<Sorotan>("GET", "/api/log/sorotan").then(({ status, data: d }) => status === 200 && setSorot(d as Sorotan))
  }, [])
  useEffect(() => setPage(1), [aksi, orang, dari, sampai, per])
  useEffect(() => {
    const p = new URLSearchParams({ aksi, user: orang, dari, sampai, limit: String(per), offset: String((page - 1) * per) })
    setLoading(true)
    const t = setTimeout(async () => {
      const { data: d } = await api<{ total: number; rows: Baris[] }>("GET", `/api/log?${p}`)
      if (d.error) setError(d.error)
      else (setError(null), setData(d as { total: number; rows: Baris[] }))
      setLoading(false)
    }, orang ? 250 : 0)
    return () => clearTimeout(t)
  }, [aksi, orang, dari, sampai, page, per])

  const top = (rows: { nama: string; n: number }[]) => (rows.length ? rows.map((r) => `${r.nama} (${r.n}×)`).join(", ") : "Tidak ada")
  return (
    <>
      <div className="ad-head">
        <div>
          <h1 className="ad-title">Log aktivitas</h1>
          <p className="ad-sub">{semua ? "Seluruh provinsi." : "Wilayah Anda dan aktivitas Anda sendiri."} Catatan hanya bertambah dan tidak bisa diubah atau dihapus. NIK tidak pernah dicatat, hanya siapa yang membukanya.</p>
        </div>
      </div>

      {sorot && (
        <div className="ad-kpis" aria-label="Sorotan 24 jam terakhir">
          <div className="ad-kpi"><span>Pembukaan NIK terbanyak (24 jam)</span><small style={{ marginTop: 4, color: "var(--ink)" }}>{top(sorot.nikBuka)}</small></div>
          <div className="ad-kpi"><span>Gagal masuk berulang (24 jam)</span><small style={{ marginTop: 4, color: "var(--ink)" }}>{top(sorot.loginGagal)}</small></div>
          <div className="ad-kpi"><span>Akun terkunci (24 jam)</span><b>{sorot.terkunci}</b></div>
        </div>
      )}

      <div className="ad-filters">
        <select aria-label="Jenis aksi" value={aksi} onChange={(e) => setAksi(e.target.value)}>
          <option value="">Semua aksi</option>
          {Object.entries(AKSI_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input type="search" placeholder="Nama pengguna" aria-label="Cari pengguna" value={orang} onChange={(e) => setOrang(e.target.value)} />
        <label className="ad-inline">Dari <input type="date" value={dari} onChange={(e) => setDari(e.target.value)} /></label>
        <label className="ad-inline">Sampai <input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} /></label>
      </div>

      {error && <p className="ad-error" role="alert">{error}</p>}
      <DataTable
        caption="Log aktivitas"
        loading={loading && !data}
        rows={data?.rows ?? []}
        rowKey={(r) => String(r.id)}
        rowTone={(r) => (AKSI_SENSITIF.has(r.aksi) ? "red" : undefined)}
        empty="Tidak ada catatan yang cocok."
        cols={[
          { key: "t", head: "Waktu", className: "nowrap", cell: (r) => <span title={fmtDate(r.ts)}>{waktuRelatif(r.ts)}</span> },
          { key: "u", head: "Pengguna", cell: (r) => (<>{r.user_nama || "—"}<small>{ROLE_LABEL[r.role] ?? ""}</small></>) },
          { key: "a", head: "Aksi", cell: (r) => (<>{aksiLabel(r.aksi)}{r.aksi === "login.gagal" && r.detail.username ? <small>Nama pengguna: {String(r.detail.username)}</small> : null}</>) },
          { key: "w", head: "Wilayah", cell: (r) => (r.wilayah && desa ? wilayahName(r.wilayah, desa) : "—") },
          ...(semua ? [{ key: "ip", head: "IP", className: "mono", cell: (r: Baris) => r.ip || "—" }] : []),
        ]}
      />
      <Pager total={data?.total ?? 0} page={page} per={per} onPage={setPage} onPer={setPer} pers={[25, 50, 100, 200]} />
    </>
  )
}
